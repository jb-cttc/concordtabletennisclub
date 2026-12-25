// Clover card payments (issue #87). The club's Clover POS takes only nightly desk fees, round robin or Open Play ($5
// Junior, $10 Member, $15 Visitor, $10 on a first visit: NightFees.js), so each card payment there is one night's fee for
// someone (or two). The desk reads those payments with a
// read-only Clover API token and works out who each one is for, so the organizer only handles the exceptions.
//
// The token and merchant ID are Script Properties (CLOVER_API_TOKEN, CLOVER_MERCHANT_ID), never in code: the repo is
// public. Until CLOVER_ENABLED is 'true' nothing here writes: the Clover page (?view=clover) only shows what the desk
// would match, checked against the payments recorded by hand.
//
// A payment is matched only when the evidence points to exactly one player, in this order:
//   1. a card, Clover customer, phone or email already linked to one player (CloverLinks; a key that has paid for two
//      different players stops matching);
//   2. the name on the card, or on the Clover customer, is exactly one player's name or saved alias;
//   3. the same last name and a first name, nickname or initial that fits exactly one active player ("J SMITH",
//      "Rob"/"Robert", "Bob"/"Robert").
// The amount then has to be that player's fee, or the fees of a payer and the players a NameLinks 'pays_for' row says
// they pay for. Anything else (a wrong amount, a Zeffy pass holder, a second payment, a method already chosen by hand)
// waits for the organizer with the likely payer shown.
var CLOVER_API_ = 'https://api.clover.com';
var CLOVER_TOKEN_KEY_ = 'CLOVER_API_TOKEN';
var CLOVER_MERCHANT_KEY_ = 'CLOVER_MERCHANT_ID';
var CLOVER_ENABLED_KEY_ = 'CLOVER_ENABLED';
var CLOVER_PAGE_SIZE_ = 1000;
var CLOVER_MAX_PAGES_ = 10;
var CLOVER_CUSTOMER_LOOKUPS_ = 80;
var CLOVER_CUSTOMER_CACHE_SECONDS_ = 6 * 3600;
// Clover limits how many requests a token may have open at once, and answers 429 when there are too many: requests go a
// few at a time, and a 429 is tried again after a pause.
var CLOVER_AT_ONCE_ = 3;
var CLOVER_RETRIES_ = 4;
var CLOVER_RETRY_PAUSE_MS_ = 1500;
// Clover answers at most 90 days of payments per request; the report asks for a little either side of the range.
var CLOVER_REPORT_MAX_DAYS_ = 85;
var CLOVER_LINK_HEADERS = ['link_key', 'player_id', 'source', 'updated_at'];
// Words Clover and the card networks put where a cardholder name would be.
var CLOVER_PLACEHOLDER_NAME_ = /\b(valued|cardholder|card holder|customer|guest|instant issue|apple pay|google pay)\b/;
var CLOVER_NAME_SUFFIXES_ = ['jr', 'sr', 'ii', 'iii', 'iv'];
// First names people use for one another, one name a line: a Venmo or bank account has the long one, the directory often
// the short one. Short forms that only cut the end off (Rob, Dan, Chris) fit without being here. A name may be on two lines.
var NICKNAMES_ = [
  'robert rob robbie robby bob bobby bobbie', 'william will willie bill billy', 'richard rich richie rick ricky dick', 'james jim jimmy jimmie jamie',
  'john johnny johnnie jack', 'jonathan jon jonny', 'joseph joe joey', 'michael mike mikey mick mickey', 'charles charlie charley chuck chip', 'edward ed eddie ted teddy ned',
  'theodore theo ted teddy', 'thomas tom tommy', 'anthony tony', 'david dave davy', 'daniel dan danny', 'andrew andy drew', 'steven stephen steve', 'peter pete', 'paul paulie',
  'lawrence laurence larry', 'raymond ray', 'ronald ron ronnie', 'donald don donnie', 'kenneth ken kenny', 'gerald jerry gerry', 'jerome jerry', 'jeffrey geoffrey jeff geoff',
  'gregory greg gregg', 'henry hank harry', 'harold hal harry', 'francis frank frankie', 'franklin frank frankie', 'frederick fred freddie freddy', 'george georgie', 'leonard len lenny leo',
  'matthew matt matty', 'nathaniel nathan nate', 'nicholas nick nicky nico', 'patrick pat paddy', 'phillip philip phil', 'samuel sam sammy', 'timothy tim timmy', 'walter walt wally',
  'vincent vince vinny vinnie', 'victor vic', 'alexander alex alec sasha', 'alfred al fred', 'albert al bert', 'arthur art artie', 'benjamin ben benny', 'christopher chris topher kit',
  'eugene gene', 'russell russ rusty', 'terence terrence terry', 'zachary zach zack', 'louis lou louie', 'lewis lou lew',
  'margaret maggie meg peggy peg marge', 'elizabeth liz lizzie beth betsy betty eliza', 'katherine catherine kathryn kate katie kathy cathy kat', 'patricia pat patty patti tricia trish',
  'susan suzanne sue susie suzy', 'deborah debra deb debbie', 'barbara barb barbie', 'jennifer jen jenny', 'christina christine chris tina chrissy', 'jacqueline jackie', 'rebecca becky becca',
  'victoria vicky vicki tori', 'theresa teresa terry tess', 'sandra sandy', 'cynthia cindy', 'pamela pam', 'nancy nan', 'dorothy dot dottie', 'judith judy', 'virginia ginny', 'samantha sam', 'alexandra alex sasha lexi'
].map(function (line) { return line.split(' '); });
var CLOVER_METHOD_NAMES_ = { cash: 'Cash', venmo: 'Venmo', zelle: 'Zelle', credit: 'Credit', zeffy: 'Zeffy' };
// Clover and Venmo payments go through the same rules (VenmoPayments.js). A source says where its matches and learned links
// are kept, the method a match records, what pays ("card": "their card paid"), and the functions the desk's changes use:
// live() is the source's settings, throwing while matching is off; find(config, date, id) is { payment, payments }.
var CLOVER_SOURCE_ = { key: 'clover', name: 'Clover', method: 'credit', matches: 'CloverMatches', links: 'CloverLinks', audit: 'clover_payment', its: 'card', view: 'clover',
  kinds: ['card'], notPaid: 'Not a completed card payment on Clover.', words: {}, live: function () { return cloverLive_(); }, find: function (config, date, id) { return cloverPaymentFor_(config, date, id); } };

function cloverConfig_() {
  var properties = PropertiesService.getScriptProperties();
  return {
    token: String(properties.getProperty(CLOVER_TOKEN_KEY_) || '').trim(),
    merchant: String(properties.getProperty(CLOVER_MERCHANT_KEY_) || '').trim(),
    enabled: properties.getProperty(CLOVER_ENABLED_KEY_) === 'true'
  };
}

// Says what is missing without ever repeating a value.
function cloverConfigProblem_(config) {
  if (!config.token && !config.merchant) return 'Add CLOVER_API_TOKEN and CLOVER_MERCHANT_ID in the script\'s Project Settings > Script Properties.';
  if (!config.token) return 'Add CLOVER_API_TOKEN in the script\'s Project Settings > Script Properties.';
  if (!config.merchant) return 'Add CLOVER_MERCHANT_ID in the script\'s Project Settings > Script Properties.';
  if (!/^[A-Za-z0-9]{6,32}$/.test(config.merchant)) return 'CLOVER_MERCHANT_ID does not look like a Clover merchant ID (letters and digits only, from the dashboard address after /m/).';
  return '';
}

function cloverRequest_(config, path, query) {
  return {
    url: CLOVER_API_ + '/v3/merchants/' + config.merchant + path + (query && query.length ? '?' + query.join('&') : ''),
    headers: { Authorization: 'Bearer ' + config.token, Accept: 'application/json' },
    muteHttpExceptions: true
  };
}

// Errors name the setting to fix; they never include the token or what Clover sent back.
function cloverResponse_(response) {
  var code = response.getResponseCode();
  if (code === 200) return JSON.parse(response.getContentText());
  if (code === 401) throw new Error('Clover did not accept CLOVER_API_TOKEN (401). Create a new token in the Clover dashboard and replace it in Script Properties.');
  if (code === 403) throw new Error('The Clover token is missing a permission (403). It needs Read for Payments, Orders and Customers.');
  if (code === 404) throw new Error('Clover does not know CLOVER_MERCHANT_ID (404). Check it in Script Properties.');
  if (code === 429) throw new Error('Clover asked the desk to slow down (429). Try again in a minute.');
  throw new Error('Clover did not answer as expected (' + code + '). Try again in a minute.');
}

// Sends the requests a few at a time and returns each one's parsed answer, in order.
function cloverFetchAll_(requests) {
  var answers = [];
  for (var start = 0; start < requests.length; start += CLOVER_AT_ONCE_) {
    var batch = requests.slice(start, start + CLOVER_AT_ONCE_);
    var responses = UrlFetchApp.fetchAll(batch);
    for (var attempt = 1; attempt < CLOVER_RETRIES_; attempt += 1) {
      var waiting = [];
      responses.forEach(function (response, index) { if (response.getResponseCode() === 429) waiting.push(index); });
      if (!waiting.length) break;
      Utilities.sleep(CLOVER_RETRY_PAUSE_MS_ * attempt);
      var retried = UrlFetchApp.fetchAll(waiting.map(function (index) { return batch[index]; }));
      waiting.forEach(function (index, position) { responses[index] = retried[position]; });
    }
    responses.forEach(function (response) { answers.push(cloverResponse_(response)); });
  }
  return answers;
}

function cloverList_(config, path, filters, expand) {
  var elements = [];
  for (var page = 0; page < CLOVER_MAX_PAGES_; page += 1) {
    var query = filters.map(function (filter) { return 'filter=' + encodeURIComponent(filter); });
    if (expand) query.push('expand=' + encodeURIComponent(expand));
    query.push('limit=' + CLOVER_PAGE_SIZE_, 'offset=' + page * CLOVER_PAGE_SIZE_);
    var batch = cloverFetchAll_([cloverRequest_(config, path, query)])[0].elements || [];
    elements = elements.concat(batch);
    if (batch.length < CLOVER_PAGE_SIZE_) return elements;
  }
  throw new Error('Clover returned more records than the desk reads at once; choose a shorter range.');
}

// Paying ahead on the site (turnout-app/Prepay.js, prepayCheckout_) puts one line on its Clover order: the name
// 'CTTC round robin, Mon Nov 23' (or 'CTTC open play, Fri Nov 27') and the note '<fee>: <name picked>', the name as the
// round robin results show it (or typed by a new player). check-turnout-app.cjs checks that what Prepay.js sends reads
// back here.
var CLOVER_PREPAY_LINE_ = /^CTTC (round robin|open play), /;
var CLOVER_PREPAY_NOTE_ = /^(Member|Visitor|First visit|Under 18): (.+)$/;
function cloverPrepayOf_(order) {
  var lines = (order && order.lineItems && order.lineItems.elements) || [];
  for (var i = 0; i < lines.length; i += 1) {
    var note = CLOVER_PREPAY_NOTE_.exec(String(lines[i].note || '').trim());
    if (CLOVER_PREPAY_LINE_.test(String(lines[i].name || '')) && note) return { kind: note[1], name: note[2].trim() };
  }
  return null;
}

// Customer records hold the name, phone and email a payer gave for a receipt. Orders say which customer, so the
// orders are read for the same window (from a few hours earlier, as a sale is opened before it is paid), then each
// customer once. The same read brings each order's lines, for paying ahead (cloverPrepayOf_): byOrder.prepays.
function cloverCustomersByOrder_(config, fromMs, toMs) {
  var orders = cloverList_(config, '/orders', ['createdTime>=' + (fromMs - 6 * 3600000), 'createdTime<' + toMs], 'customers,lineItems');
  var customerOfOrder = {};
  var wanted = {};
  var prepays = {};
  orders.forEach(function (order) {
    var prepay = cloverPrepayOf_(order);
    if (order.id && prepay) prepays[order.id] = prepay;
    var first = ((order.customers && order.customers.elements) || [])[0];
    if (!order.id || !first || !first.id) return;
    customerOfOrder[order.id] = first.id;
    wanted[first.id] = true;
  });
  var ids = Object.keys(wanted).slice(0, CLOVER_CUSTOMER_LOOKUPS_);
  // The desk checks every minute, so each customer is kept for a few hours rather than read again each time.
  var cache = null;
  try { cache = CacheService.getScriptCache(); } catch (error) { cache = null; }
  var customers = {};
  if (cache && ids.length) {
    var kept = cache.getAll(ids.map(function (id) { return 'clover-customer:' + id; }));
    ids.forEach(function (id) { if (kept['clover-customer:' + id]) customers[id] = JSON.parse(kept['clover-customer:' + id]); });
  }
  var missing = ids.filter(function (id) { return !customers[id]; });
  if (missing.length) {
    var requests = missing.map(function (id) { return cloverRequest_(config, '/customers/' + encodeURIComponent(id), ['expand=' + encodeURIComponent('phoneNumbers,emailAddresses')]); });
    var read = {};
    cloverFetchAll_(requests).forEach(function (customer, index) {
      var id = missing[index];
      customers[id] = {
        id: id,
        name: normalizeName_([customer.firstName, customer.lastName].filter(Boolean).join(' ')),
        phones: ((customer.phoneNumbers && customer.phoneNumbers.elements) || []).map(function (phone) { return String(phone.phoneNumber || '').trim(); }).filter(Boolean),
        emails: ((customer.emailAddresses && customer.emailAddresses.elements) || []).map(function (email) { return String(email.emailAddress || '').trim().toLowerCase(); }).filter(Boolean)
      };
      read['clover-customer:' + id] = JSON.stringify(customers[id]);
    });
    if (cache) { try { cache.putAll(read, CLOVER_CUSTOMER_CACHE_SECONDS_); } catch (error) { /* read again next time */ } }
  }
  var byOrder = {};
  Object.keys(customerOfOrder).forEach(function (orderId) { if (customers[customerOfOrder[orderId]]) byOrder[orderId] = customers[customerOfOrder[orderId]]; });
  Object.defineProperty(byOrder, 'prepays', { value: prepays, enumerable: false });
  return byOrder;
}

// Every payment from the start of fromDate to the end of toDate (club time), oldest first.
function cloverPaymentsBetween_(config, fromDate, toDate) {
  var timeZone = Session.getScriptTimeZone();
  // A day either side covers any time zone; payments are then kept by their date in club time.
  var fromMs = Date.parse(fromDate + 'T00:00:00Z') - 86400000;
  var toMs = Date.parse(toDate + 'T00:00:00Z') + 2 * 86400000;
  var raw = cloverList_(config, '/payments', ['createdTime>=' + fromMs, 'createdTime<' + toMs], 'cardTransaction,refunds');
  var customers = raw.length ? cloverCustomersByOrder_(config, fromMs, toMs) : {};
  return raw.map(function (payment) { return cloverPayment_(payment, customers, timeZone, customers.prepays); })
  .filter(function (payment) { return payment.date >= fromDate && payment.date <= toDate; })
  .sort(function (left, right) { return left.time - right.time; });
}

// The parts of a Clover payment the desk uses. Amounts stay in cents. prepaysByOrder: paid ahead on the site.
function cloverPayment_(raw, customersByOrder, timeZone, prepaysByOrder) {
  var card = raw.cardTransaction || null;
  var amount = Number(raw.amount) || 0;
  var refunded = ((raw.refunds && raw.refunds.elements) || []).reduce(function (sum, refund) { return sum + (Number(refund.amount) || 0); }, 0);
  var result = String(raw.result || '').toUpperCase();
  var state = result === 'SUCCESS' || result === 'AUTH_COMPLETED' || result === 'VOID_FAILED' ? (refunded >= amount ? 'refunded' : 'paid')
    : result === 'VOIDED' || result === 'VOIDING' ? 'voided'
    : result === 'FAIL' ? 'failed' : 'pending';
  var tender = String((raw.tender && raw.tender.label) || '');
  var time = Number(raw.createdTime) || 0;
  var digits = function (value) { return /^\d+$/.test(String(value || '')) ? String(value) : ''; };
  return {
    id: String(raw.id || ''),
    time: time,
    date: Utilities.formatDate(new Date(time), timeZone, 'yyyy-MM-dd'),
    clock: Utilities.formatDate(new Date(time), timeZone, 'h:mm a'),
    amount: amount,
    refunded: refunded,
    net: amount - refunded,
    state: state,
    kind: card ? 'card' : /cash/i.test(tender) ? 'cash' : 'other',
    brand: card ? String(card.cardType || '') : '',
    first6: card ? digits(card.first6) : '',
    last4: card ? digits(card.last4) : '',
    cardholder: card ? normalizeName_(card.cardholderName) : '',
    customer: (raw.order && raw.order.id && customersByOrder[raw.order.id]) || null,
    prepay: (raw.order && raw.order.id && prepaysByOrder && prepaysByOrder[raw.order.id]) || null
  };
}

// What can link a payment to a player once the organizer has matched it: the card (brand, first 6 and last 4
// digits), and the Clover customer with their phone and email.
function cloverPaymentKeys_(payment) {
  if (payment.linkKeys) return payment.linkKeys.slice();
  var keys = [];
  if (payment.brand && payment.first6 && payment.last4) keys.push('card:' + payment.brand.toUpperCase() + '|' + payment.first6 + '|' + payment.last4);
  var customer = payment.customer;
  if (customer) {
    keys.push('customer:' + customer.id);
    customer.phones.forEach(function (phone) { var digits = phone.replace(/\D/g, '').slice(-10); if (digits.length === 10) keys.push('phone:' + digits); });
    customer.emails.forEach(function (email) { keys.push('email:' + email); });
  }
  return keys;
}

// Cards print LAST/FIRST ("SMITH/JOHN A"); either order gives "john a smith".
function cloverNameKey_(name) {
  var text = String(name || '').trim();
  var slash = text.indexOf('/');
  if (slash > 0) text = text.slice(slash + 1) + ' ' + text.slice(0, slash);
  var key = linkedNameKey_(text);
  return CLOVER_PLACEHOLDER_NAME_.test(key) ? '' : key;
}

// First and last name with middle initials and suffixes left out: "john a smith jr" is ["john", "smith"].
function cloverNameTokens_(key) {
  var tokens = String(key || '').split(' ').filter(Boolean);
  while (tokens.length > 2 && CLOVER_NAME_SUFFIXES_.indexOf(tokens[tokens.length - 1]) >= 0) tokens.pop();
  if (tokens.length < 2) return [];
  return [tokens[0]].concat(tokens.slice(1, -1).filter(function (token) { return token.length > 1; }), [tokens[tokens.length - 1]]);
}

function cloverPlayerIndex_(players, aliases) {
  var exact = {};
  var people = [];
  var active = {};
  var add = function (name, playerId) {
    var key = cloverNameKey_(name);
    if (!key) return;
    [key, cloverNameTokens_(key).join(' ')].forEach(function (variant) {
      if (variant) (exact[variant] || (exact[variant] = {}))[playerId] = true;
    });
    var tokens = cloverNameTokens_(key);
    if (tokens.length) people.push({ playerId: playerId, first: tokens[0], last: tokens[tokens.length - 1] });
  };
  players.forEach(function (player) { active[player.playerId] = true; add(player.name, player.playerId); });
  Object.keys(aliases || {}).forEach(function (alias) { if (active[aliases[alias]]) add(alias, aliases[alias]); });
  return { exact: exact, people: people, active: active };
}

function cloverFirstNamesFit_(cardFirst, playerFirst) {
  if (cardFirst.length === 1 || playerFirst.length === 1) return cardFirst[0] === playerFirst[0];
  return cardFirst.indexOf(playerFirst) === 0 || playerFirst.indexOf(cardFirst) === 0;
}
function nicknamesFit_(one, other) {
  return NICKNAMES_.some(function (names) { return names.indexOf(one) >= 0 && names.indexOf(other) >= 0; });
}

// { playerId, reason } for exactly one player, or { candidates } when the name fits several.
function cloverByName_(name, index) {
  var key = cloverNameKey_(name);
  if (!key) return { candidates: [] };
  var tokens = cloverNameTokens_(key);
  var found = {};
  [key, tokens.join(' ')].forEach(function (variant) { Object.keys(index.exact[variant] || {}).forEach(function (id) { found[id] = true; }); });
  var ids = Object.keys(found);
  if (ids.length === 1) return { playerId: ids[0], reason: 'name' };
  if (ids.length > 1) return { candidates: ids };
  if (!tokens.length) return { candidates: [] };
  var first = tokens[0];
  var last = tokens[tokens.length - 1];
  // By an initial, a cut-short name or a nickname, all counted together: a Bob and a Rob are two people a Robert could be.
  found = {};
  index.people.forEach(function (person) {
    if (person.last !== last) return;
    if (cloverFirstNamesFit_(first, person.first)) found[person.playerId] = 'initial';
    else if (nicknamesFit_(first, person.first)) found[person.playerId] = found[person.playerId] || 'nickname';
  });
  ids = Object.keys(found);
  return ids.length === 1 ? { playerId: ids[0], reason: found[ids[0]] } : { candidates: ids };
}

function cloverIdentify_(payment, context) {
  // Paid ahead on the site: the player picked their name, so that name decides, before any card, and only an exact
  // name or alias counts.
  if (payment.prepay) {
    var picked = cloverByName_(payment.prepay.name, context.index);
    if (picked.playerId && picked.reason === 'name') return { playerId: picked.playerId, reason: 'prepay' };
    return { playerId: '', candidates: picked.playerId ? [picked.playerId] : picked.candidates, prepay: true };
  }
  var ambiguousLink = false;
  var keys = cloverPaymentKeys_(payment);
  for (var i = 0; i < keys.length; i += 1) {
    var linked = context.links[keys[i]];
    if (linked === null) ambiguousLink = true;
    else if (linked && context.index.active[linked]) return { playerId: linked, reason: keys[i].split(':')[0] };
  }
  var candidates = [];
  var names = [[payment.cardholder, ''], [payment.customer && payment.customer.name, 'customer-']];
  for (var j = 0; j < names.length; j += 1) {
    if (!names[j][0]) continue;
    var match = cloverByName_(names[j][0], context.index);
    if (match.playerId) return { playerId: match.playerId, reason: names[j][1] + match.reason };
    candidates = candidates.concat(match.candidates);
  }
  return { playerId: '', candidates: candidates.filter(function (id, index) { return candidates.indexOf(id) === index; }), ambiguousLink: ambiguousLink };
}

// context.date and context.free (the volunteers playing free that night) set the special-night fees (NightFees.js).
function cloverFee_(playerId, context) {
  return nightFee_(context.statuses[playerId], context.firstVisits && context.firstVisits[playerId], context.date, !!(context.free && context.free[playerId]));
}

// The players one payment covers: the payer alone, or with (or only) the players their 'pays_for' links name, when
// exactly one such group's fees add up to the amount. Several fitting groups narrow to those all checked in. A payer
// whose Zeffy play pass covers the night owes nothing, so their card can only be paying for someone else.
function cloverCoveredGroup_(payerId, dollars, context) {
  var others = (context.paysFor[payerId] || []).filter(function (id) { return id !== payerId && context.index.active[id]; });
  var people = (context.covered[payerId] ? [] : [payerId]).concat(others);
  if (!people.length) return null;
  var fits = [];
  for (var mask = 1; mask < (1 << people.length); mask += 1) {
    var group = people.filter(function (id, bit) { return mask & (1 << bit); });
    var total = group.reduce(function (sum, id) { return sum + cloverFee_(id, context); }, 0);
    if (total === dollars) fits.push(group);
  }
  if (fits.length > 1) fits = fits.filter(function (group) { return group.every(function (id) { return context.roster[id]; }); });
  return fits.length === 1 ? fits[0] : null;
}

function cloverMoney_(dollars) {
  return '$' + (Math.round(dollars * 100) % 100 ? dollars.toFixed(2) : String(Math.round(dollars)));
}

// One night's payments, oldest first, each with what the desk would do:
//   matched       playerIds are recorded as Credit (notCheckedIn lists any not on the roster yet);
//   needs-action  the organizer decides; payerId and playerIds are the suggestion;
//   unmatched     no single player fits; suggestions are checked-in players whose fee is the amount;
//   ignored       not a completed card payment (refunded, voided, declined, cash entered on Clover).
// context: index (cloverPlayerIndex_), links, paysFor, statuses, firstVisits (optional), covered (Zeffy), roster, hand
// (methods chosen by hand), claimed (optional), handAt and held (optional, the desk's: see cloverCreditClues_).
function cloverMatchNight_(payments, context) {
  var src = context.source || CLOVER_SOURCE_;
  // context.claimed: players another payment from this source already covers tonight (recorded earlier).
  var claimed = Object.assign({}, context.claimed || {});
  var rows = payments.slice().sort(function (left, right) { return left.time - right.time; }).map(function (payment) {
    var row = { payment: payment, state: '', reason: '', payerId: '', playerIds: [], note: '', suggestions: [], notCheckedIn: [] };
    var dollars = payment.net / 100;
    if (src.kinds.indexOf(payment.kind) < 0 && !payment.prepay) return Object.assign(row, { state: 'ignored', note: payment.kind === 'cash' ? 'Cash entered on Clover' : 'Not a card payment' });
    if (payment.state !== 'paid') return Object.assign(row, { state: 'ignored', note: { refunded: 'Refunded', voided: 'Voided', failed: 'Declined', pending: 'Not completed' }[payment.state] });
    var who = cloverIdentify_(payment, context);
    var ahead = payment.prepay ? 'Paid ahead online as \u201c' + payment.prepay.name + '\u201d (' + payment.prepay.kind + ')' : '';
    if (!who.playerId) {
      row.state = 'unmatched';
      row.note = ahead ? ahead + (who.candidates.length ? ': close to the name of the player suggested. Check who it is.' : ': no player has that name yet. Add them, then tick who it is for.')
        : who.candidates.length ? 'The name fits more than one player' : who.ambiguousLink ? 'This ' + (src.account || 'card') + ' has paid for more than one player' : src.unknown || 'No player found';
      row.suggestions = who.candidates.length ? who.candidates : [];
      return row;
    }
    row.payerId = who.playerId;
    row.reason = who.reason;
    // Paid ahead covers the player who picked their name, at their fee; anything else is the organizer's to decide.
    var group = who.reason === 'prepay' ? (cloverFee_(who.playerId, context) === dollars ? [who.playerId] : null) : cloverCoveredGroup_(who.playerId, dollars, context);
    // A Zeffy pass holder's own card, with no link that adds up: it paid for someone else. The card's owner is shown, never
    // ticked (Credit cannot be recorded for them), and the organizer chooses who it was for.
    if (!group && context.covered[who.playerId] && who.reason !== 'prepay') {
      return Object.assign(row, { state: 'needs-action', payerCovered: true, note: '{player} has a Zeffy play pass, so their ' + src.its + ' paid for someone else. Who?', notePlayerId: who.playerId });
    }
    if (!group) {
      var fee = cloverFee_(who.playerId, context);
      row.state = 'needs-action';
      row.playerIds = [who.playerId];
      row.note = ahead ? ahead + ': paid ' + cloverMoney_(dollars) + ', {player}\u2019s fee is ' + cloverMoney_(fee) + '. Check it, then Match.'
        : dollars > fee ? 'Paid ' + cloverMoney_(dollars) + ', fee is ' + cloverMoney_(fee) + ': ' + cloverMoney_(dollars - fee) + ' more. Who else does it cover?'
        : 'Paid ' + cloverMoney_(dollars) + ', fee is ' + cloverMoney_(fee);
      // A night free for everyone (NightFees.js): nothing was due, so the money is probably to give back.
      if ((specialNight_(context.date) || {}).fee === 0) row.note = (ahead ? ahead + ': paid ' : 'Paid ') + cloverMoney_(dollars) + ', but everyone plays free tonight. Refund it, or press Not a desk fee if it was for something else.';
      if (ahead) row.notePlayerId = who.playerId;
      return row;
    }
    row.playerIds = group;
    if (group.length > 1 || group[0] !== who.playerId) row.reason = 'pays-for';
    for (var i = 0; i < group.length; i += 1) {
      var id = group[i];
      var problem = context.covered[id] ? 'has a Zeffy play pass'
        : claimed[id] ? 'already has a ' + src.name + ' payment tonight'
        : context.hand[id] && context.hand[id] !== src.method ? 'is already marked ' + (CLOVER_METHOD_NAMES_[context.hand[id]] || context.hand[id]) + ' (paid twice?)' : '';
      // The page puts the player's name in place of {player}.
      if (problem) return Object.assign(row, { state: 'needs-action', note: '{player} ' + problem, notePlayerId: id });
    }
    group.forEach(function (id) { claimed[id] = payment.id; });
    row.state = 'matched';
    row.notCheckedIn = group.filter(function (id) { return !context.roster[id]; });
    return row;
  });
  // For payments no single player fits, suggest checked-in players still without a payment whose fee is the amount.
  var open = Object.keys(context.roster).filter(function (id) { return !claimed[id] && !context.hand[id] && !context.covered[id]; });
  rows.forEach(function (row) {
    if (row.state !== 'unmatched' && !row.payerCovered) return;
    var dollars = row.payment.net / 100;
    var fits = open.filter(function (id) { return cloverFee_(id, context) === dollars; });
    if (row.payerCovered) row.suggestions = (context.paysFor[row.payerId] || []).filter(function (id) { return context.roster[id] && !claimed[id]; });
    row.suggestions = row.suggestions.filter(function (id) { return context.roster[id]; }).concat(fits.filter(function (id) { return row.suggestions.indexOf(id) < 0; })).slice(0, 6);
  });
  if (context.handAt) cloverCreditClues_(rows, context, claimed, open);
  // A note with the payment (Venmo's): the players it names, offered first, and the one it names at the amount is likely.
  rows.forEach(function (row) {
    if (!row.payment.memo || row.state === 'ignored') return;
    row.named = cloverNamed_(row.payment.memo, context);
    if (row.state !== 'unmatched' && row.state !== 'needs-action') return;
    row.suggestions = row.named.filter(function (id) { return !claimed[id]; }).concat(row.suggestions.filter(function (id) { return row.named.indexOf(id) < 0; })).slice(0, 6);
    var fits = row.named.filter(function (id) { return !claimed[id] && !context.covered[id] && cloverFee_(id, context) === row.payment.net / 100; });
    if ((row.state === 'unmatched' || row.payerCovered) && !row.likely && fits.length === 1) {
      row.likely = fits[0];
      row.likelyWhy = 'memo';
    }
  });
  return rows;
}

// Players a payment's note names: a full name or saved alias anywhere in it, or a first name only one player on tonight's
// lists has. At most 4, in the order the note names them.
function cloverNamed_(memo, context) {
  var text = ' ' + linkedNameKey_(memo) + ' ';
  var found = [];
  var add = function (id, at) { if (at >= 0 && !found.some(function (entry) { return entry.id === id; })) found.push({ id: id, at: at }); };
  Object.keys(context.index.exact).forEach(function (key) {
    if (key.indexOf(' ') < 0) return;
    var at = text.indexOf(' ' + key + ' ');
    if (at >= 0) Object.keys(context.index.exact[key]).forEach(function (id) { if (context.index.active[id]) add(id, at); });
  });
  var firsts = {};
  context.index.people.forEach(function (person) {
    if (!context.roster[person.playerId] || person.first.length < 3) return;
    (firsts[person.first] || (firsts[person.first] = {}))[person.playerId] = true;
  });
  Object.keys(firsts).forEach(function (first) {
    var ids = Object.keys(firsts[first]);
    if (ids.length === 1) add(ids[0], text.indexOf(' ' + first + ' '));
  });
  return found.sort(function (left, right) { return left.at - right.at; }).slice(0, 4).map(function (entry) { return entry.id; });
}

// Minutes between a Credit marked by hand and a card payment within which, when each is the only one of its kind at that
// amount, the desk matches them by itself.
var CLOVER_CREDIT_MINUTES_ = 15;

// The organizer's own Credit marks are the best clue for a payment no card or name fits (then, at the desk, what the same
// card paid for on earlier nights, and who usually pays by card: context.cardHistory, context.cardShare): whoever was marked Credit by
// hand that no Clover payment covers yet, at that payment's amount, closest in time first (context.handAt: when each
// method was saved, in ms). Each such payment gets:
//   likely        the one Credit player paired with it, nearest first, each player and payment used once;
//   likelyAt      when that Credit was marked;
//   pairs         up to 3 pairs of checked-in players whose fees add up to the amount (one person paying for two), those
//                 marked Credit by hand or linked to pay for each other first;
// and is matched by itself (reason 'credit') only when it is the only such payment at its amount, the only Credit player
// at that fee is waiting, they are within CLOVER_CREDIT_MINUTES_, and the organizer never undid it (context.held).
function cloverCreditClues_(rows, context, claimed, open) {
  var held = context.held || {};
  var method = (context.source || CLOVER_SOURCE_).method;
  var waiting = Object.keys(context.hand).filter(function (id) { return context.hand[id] === method && !claimed[id] && !context.covered[id] && context.roster[id]; });
  var gap = function (id, row) { return context.handAt[id] ? Math.abs(context.handAt[id] - row.payment.time) : Infinity; };
  var fits = function (row) { var dollars = row.payment.net / 100; return waiting.filter(function (id) { return cloverFee_(id, context) === dollars; }); };
  var unplaced = rows.filter(function (row) { return row.state === 'unmatched' || row.payerCovered; });
  // One-to-one, nearest in time first.
  var options = [];
  unplaced.forEach(function (row) { fits(row).forEach(function (id) { options.push({ row: row, id: id, gap: gap(id, row) }); }); });
  options.sort(function (left, right) { return left.gap - right.gap; });
  var used = {};
  options.forEach(function (option) {
    if (option.row.likely || used[option.id]) return;
    option.row.likely = option.id;
    option.row.likelyAt = context.handAt[option.id] || 0;
    option.row.likelyWhy = 'credit';
    used[option.id] = true;
  });
  // Matched by itself: one waiting payment and one waiting Credit at that amount, close in time.
  unplaced.forEach(function (row) {
    if (!row.likely || row.likelyWhy !== 'credit' || held[row.payment.id] || row.state !== 'unmatched') return;
    var dollars = row.payment.net / 100;
    var sameAmount = unplaced.filter(function (other) { return other.payment.net / 100 === dollars; });
    if (sameAmount.length !== 1 || fits(row).length !== 1 || gap(row.likely, row) > CLOVER_CREDIT_MINUTES_ * 60000) return;
    Object.assign(row, { state: 'matched', reason: 'credit', payerId: row.likely, playerIds: [row.likely], note: '', suggestions: [], notCheckedIn: [] });
    claimed[row.likely] = row.payment.id;
  });
  waiting = waiting.filter(function (id) { return !claimed[id]; });
  var unpaid = open.concat(waiting).filter(function (id, index, all) { return all.indexOf(id) === index && !claimed[id]; });
  var linked = function (one, two) { return (context.paysFor[one] || []).indexOf(two) >= 0 || (context.paysFor[two] || []).indexOf(one) >= 0; };
  var share = function (id) { return (context.cardShare || {})[id] || 0; };
  unplaced.filter(function (row) { return row.state === 'unmatched' || row.payerCovered; }).forEach(function (row) {
    var dollars = row.payment.net / 100;
    var credit = fits(row).sort(function (left, right) { return gap(left, row) - gap(right, row); });
    // Who this card paid for on earlier nights, most nights first: tonight's checked-in players still unpaid.
    var paidBefore = (context.cardHistory || {})[cloverCardLabel_(row.payment)] || {};
    var before = Object.keys(paidBefore).filter(function (id) { return context.roster[id] && !claimed[id] && !context.covered[id] && (!context.hand[id] || context.hand[id] === method); })
      .sort(function (left, right) { return paidBefore[right].length - paidBefore[left].length; });
    row.history = before.slice(0, 3).map(function (id) { return { playerId: id, dates: paidBefore[id].slice().sort() }; });
    var beforeFits = before.filter(function (id) { return cloverFee_(id, context) === dollars; });
    // Then the rest, those who usually pay by card first (a tie-break, never a match by itself).
    var rest = row.suggestions.filter(function (id) { return credit.indexOf(id) < 0 && beforeFits.indexOf(id) < 0 && !claimed[id]; })
      .map(function (id, index) { return { id: id, index: index }; })
      .sort(function (left, right) { return share(right.id) - share(left.id) || left.index - right.index; }).map(function (entry) { return entry.id; });
    row.suggestions = credit.concat(beforeFits.filter(function (id) { return credit.indexOf(id) < 0; }), rest).slice(0, 6);
    // No Credit mark to go on: the one player this card paid for before, at this fee, still unpaid tonight.
    if (!row.likely && beforeFits.length === 1 && !used[beforeFits[0]]) {
      row.likely = beforeFits[0];
      row.likelyWhy = 'history';
      used[beforeFits[0]] = true;
    }
    if (row.likely) return;
    var pairs = [];
    for (var i = 0; i < unpaid.length; i += 1) {
      for (var j = i + 1; j < unpaid.length; j += 1) {
        var one = unpaid[i];
        var two = unpaid[j];
        if (cloverFee_(one, context) + cloverFee_(two, context) !== dollars) continue;
        var marked = (waiting.indexOf(one) >= 0 ? 1 : 0) + (waiting.indexOf(two) >= 0 ? 1 : 0);
        var paid = (paidBefore[one] ? 1 : 0) + (paidBefore[two] ? 1 : 0);
        pairs.push({ ids: [one, two], score: (linked(one, two) ? 4 : 0) + marked * 2 + paid * 2, gap: Math.min(gap(one, row), gap(two, row)) });
      }
    }
    pairs.sort(function (left, right) { return right.score - left.score || left.gap - right.gap; });
    // Without a Credit mark or a link, a pair is a guess among many: offered only when there are few.
    row.pairs = pairs.filter(function (pair) { return pair.score > 0 || pairs.length <= 3; }).slice(0, 3).map(function (pair) { return pair.ids; });
  });
}

// A key learned for one player links to them; a key that turns up for a second player stops linking (null).
function cloverRemember_(links, keys, playerId) {
  keys.forEach(function (key) {
    if (links[key] === undefined) links[key] = playerId;
    else if (links[key] !== playerId) links[key] = null;
  });
}

function cloverLinkRows_(src) {
  src = src || CLOVER_SOURCE_;
  if (!SpreadsheetApp.getActive().getSheetByName(src.links)) return {};
  TABLES[src.links] = CLOVER_LINK_HEADERS;
  var links = {};
  rows_(src.links).forEach(function (row) {
    var key = String(row.link_key || '').trim();
    if (key) links[key] = String(row.player_id || '') || null;
  });
  return links;
}

// { payerId: [playerIds] }: 'pays_for' links, and a member's juniors (a parent paying for their child), each once.
function cloverPaysFor_(players, linkRows) {
  var paysFor = {};
  var add = function (payerId, playerId) {
    var list = paysFor[payerId] || (paysFor[payerId] = []);
    if (list.indexOf(playerId) < 0) list.push(playerId);
  };
  resolveLinks_(nameLinks_('pays_for', true, linkRows), players).resolved.forEach(function (link) { add(link.left.playerId, link.right.playerId); });
  juniorLinks_(players, linkRows).forEach(function (link) { add(link.member.playerId, link.junior.playerId); });
  return paysFor;
}

// Learning cards from the payments recorded by hand. Clover payments rarely carry a name (tap to pay), so a card is
// linked to the player the desk's own records point to, and only when they point to exactly one:
//   - each night the card paid once, at one player's fee, is a clue: the payer is among the players marked Credit at
//     that fee that night (nights where nothing was marked Credit, or the card paid twice, say nothing);
//   - the payer is a player who fits every clue for that card;
//   - a player already linked to another card that paid the same night is not this card's payer.
// A card is linked when one player is left, unless another card that paid on one of the same nights is also left with
// only that player: then the records cannot say which card is theirs, and neither is linked. This repeats until nothing
// changes, so the result never depends on which card is looked at first. A card no player fits on every night (a
// Credit record missing, or a shared card) is never linked, and neither is one several players still fit. Timing is
// not used to decide: people arrive together.
// known: cards already linked (matched at the desk or saved), which count as settled from the start. A night may carry
// its own statuses and firstVisits, for the fees that night; statuses is used otherwise.
// Returns { links: { key: playerId }, cards: [ { key, payments, nights, candidates, why, conflict, almost } ] }.
function cloverLearnCards_(nights, statuses, known) {
  var fee = function (id, night) { return nightFee_((night.statuses || statuses)[id], night.firstVisits && night.firstVisits[id], night.date, !!(night.free && night.free[id])); };
  var cards = {};
  nights.forEach(function (night) {
    var used = {};
    night.payments.forEach(function (payment) {
      var key = cloverPaymentKeys_(payment)[0];
      if (payment.kind !== 'card' || payment.state !== 'paid' || !key || key.indexOf('card:') !== 0) return;
      (used[key] || (used[key] = [])).push(payment);
    });
    Object.keys(used).forEach(function (key) {
      var card = cards[key] || (cards[key] = { key: key, payments: 0, clues: [] });
      card.payments += used[key].length;
      if (!night.credit.length || used[key].length !== 1) return;
      var dollars = used[key][0].net / 100;
      card.clues.push({ date: night.date, payment: used[key][0], options: night.credit.filter(function (id) { return fee(id, night) === dollars; }) });
    });
  });
  var links = {};
  var takenOn = {};
  var list = Object.keys(cards).map(function (key) { return cards[key]; });
  list.forEach(function (card) {
    if (!known || !known[card.key]) return;
    links[card.key] = known[card.key];
    card.known = true;
    card.clues.forEach(function (clue) { (takenOn[clue.date] || (takenOn[clue.date] = {}))[known[card.key]] = card.key; });
  });
  var fitting = function (card) {
    if (!card.clues.length) return null;
    return card.clues.reduce(function (left, clue) {
      return left.filter(function (id) { return clue.options.indexOf(id) >= 0 && !(takenOn[clue.date] && takenOn[clue.date][id] && takenOn[clue.date][id] !== card.key); });
    }, card.clues[0].options.slice());
  };
  var sharesNight = function (one, two) {
    return one.clues.some(function (clue) { return two.clues.some(function (other) { return other.date === clue.date; }); });
  };
  for (var changed = true; changed;) {
    changed = false;
    var forced = list.filter(function (card) {
      if (links[card.key]) return false;
      var left = fitting(card);
      card.only = left && left.length === 1 ? left[0] : '';
      return !!card.only;
    });
    forced.forEach(function (card) {
      var rivals = forced.filter(function (other) { return other !== card && other.only === card.only && sharesNight(card, other); });
      card.conflict = rivals.length ? { playerId: card.only, cards: rivals.map(function (other) { return other.key; }) } : null;
    });
    forced.filter(function (card) { return !card.conflict; }).forEach(function (card) {
      links[card.key] = card.only;
      card.clues.forEach(function (clue) { (takenOn[clue.date] || (takenOn[clue.date] = {}))[card.only] = card.key; });
      changed = true;
    });
  }
  list.forEach(function (card) {
    var left = fitting(card);
    card.nights = card.clues.length;
    card.candidates = links[card.key] ? [links[card.key]] : left || [];
    if (links[card.key]) card.conflict = null;
    // Why a learned card is that player: each night's Credit players at the card's amount, and why every other one of
    // them is not the payer (not marked Credit at that amount on another of the card's nights, or their own card paid
    // that night).
    if (links[card.key] && !card.known) {
      var chosen = links[card.key];
      var others = [];
      card.clues.forEach(function (clue) { clue.options.forEach(function (id) { if (id !== chosen && others.indexOf(id) < 0) others.push(id); }); });
      card.why = {
        nights: card.clues.map(function (clue) { return { date: clue.date, amount: clue.payment.net / 100, credit: clue.options.slice() }; }),
        ruledOut: others.map(function (id) {
          var missing = card.clues.filter(function (clue) { return clue.options.indexOf(id) < 0; })[0];
          if (missing) return { playerId: id, reason: 'not-credit', date: missing.date };
          var taken = card.clues.filter(function (clue) { return takenOn[clue.date] && takenOn[clue.date][id] && takenOn[clue.date][id] !== card.key; })[0];
          return { playerId: id, reason: 'other-card', date: taken.date, card: takenOn[taken.date][id] };
        })
      };
    }
    // Not learned, but one player fits every night but one: a record to check (a payment marked another way, or the card
    // paying for someone else that night), never a link.
    if (links[card.key] || card.clues.length < 3) return;
    var counts = {};
    card.clues.forEach(function (clue) { clue.options.forEach(function (id) { counts[id] = (counts[id] || 0) + 1; }); });
    var close = Object.keys(counts).filter(function (id) { return counts[id] === card.clues.length - 1; });
    if (close.length === 1) card.almost = { playerId: close[0], dates: card.clues.filter(function (clue) { return clue.options.indexOf(close[0]) < 0; }).map(function (clue) { return clue.date; }) };
  });
  return { links: links, cards: list };
}

// Compares each matched payment with the method chosen by hand that night; returns the players marked Credit by hand
// whom no Clover payment matched.
function cloverReviewNight_(rows, context) {
  var claimed = {};
  rows.forEach(function (row) {
    if (row.state !== 'matched') return;
    row.playerIds.forEach(function (id) { claimed[id] = true; });
    row.verdicts = row.playerIds.map(function (id) {
      var hand = context.hand[id] || '';
      return { playerId: id, hand: hand, verdict: hand === 'credit' ? 'agrees' : hand ? 'conflict' : context.roster[id] ? 'missing' : 'not-checked-in' };
    });
  });
  return Object.keys(context.hand).filter(function (id) { return context.hand[id] === 'credit' && !claimed[id]; });
}

// The desk. getCloverDesk is the Clover section's check, about once a minute on the open night: it reads that day's
// Clover payments, matches the new ones, and (once CLOVER_ENABLED is 'true') records each match as Credit. The
// organizer then matches the rest by hand, sets aside a payment that is not a desk fee, or undoes a match.
//
// CloverMatches holds one row per payment and player matched, with how ('hand' for the organizer, or the rule that
// matched it), and one row with no player for a payment the organizer decides ('held': a match was undone, so it never
// matches by itself again) or set aside ('ignored': not a desk fee). A matched payment Clover later refunds or voids
// keeps its rows as 'refunded', and its Credit goes back to unpaid. CloverLinks holds what the desk has learned: a card,
// Clover customer, phone or email and its player, or no player once it has paid for two different people.
var CLOVER_MATCH_HEADERS = ['payment_id', 'session_id', 'player_id', 'how', 'amount', 'card', 'paid_at', 'updated_at'];
// A day's Clover payments are kept this long, so two desk tabs or a check right after a match do not ask Clover again.
var CLOVER_DAY_CACHE_SECONDS_ = 20;

function cloverTable_(name, headers) {
  TABLES[name] = headers;
  var spreadsheet = SpreadsheetApp.getActive();
  var sheet = spreadsheet.getSheetByName(name);
  var created = !sheet;
  if (created) sheet = spreadsheet.insertSheet(name);
  ensureHeader_(sheet, headers);
  if (created) formatTable_(sheet, headers.length);
  return sheet;
}

// Reading never adds the tab: before the first match it simply has no rows. Without sessionId, every night's rows.
function cloverMatchRows_(sessionId, src) {
  src = src || CLOVER_SOURCE_;
  if (!SpreadsheetApp.getActive().getSheetByName(src.matches)) return [];
  TABLES[src.matches] = CLOVER_MATCH_HEADERS;
  return rows_(src.matches).filter(function (row) { return !sessionId || String(row.session_id) === sessionId; });
}

// How many of a player's latest nights with a payment recorded count, and the share of them by card, for "usually pays
// by card".
var CLOVER_USUAL_NIGHTS_ = 10;
var CLOVER_USUAL_MIN_ = 3;
var CLOVER_USUAL_SHARE_ = 2 / 3;

// From the rows the desk already reads: { cardHistory: { 'VISA ••1234': { playerId: [dates] } }, usualCard: { id: true },
// cardShare: { id: 0..1 } }, from nights before sessionDate only. A payment matched to a player (by the desk, by hand or
// by a rule) is that card paying for them; refunded, undone and set-aside payments say nothing.
function cloverHistory_(sessionDate, matchRows, paymentRows, method) {
  method = method || 'credit';
  var cardHistory = {};
  matchRows.forEach(function (row) {
    var date = sessionDateOf_(row.session_id);
    var id = String(row.player_id || '');
    var card = String(row.card || '');
    if (!id || !card || !date || date >= sessionDate || row.how === 'refunded' || row.how === 'held' || row.how === 'ignored') return;
    var byPlayer = cardHistory[card] || (cardHistory[card] = {});
    var dates = byPlayer[id] || (byPlayer[id] = []);
    if (dates.indexOf(date) < 0) dates.push(date);
  });
  var nights = {};
  paymentRows.forEach(function (row) {
    var date = sessionDateOf_(row.session_id);
    if (!date || date >= sessionDate || !row.method) return;
    (nights[String(row.player_id)] || (nights[String(row.player_id)] = [])).push({ date: date, credit: String(row.method) === method });
  });
  var usualCard = {};
  var cardShare = {};
  Object.keys(nights).forEach(function (id) {
    var latest = nights[id].sort(function (left, right) { return left.date < right.date ? 1 : -1; }).slice(0, CLOVER_USUAL_NIGHTS_);
    cardShare[id] = latest.filter(function (night) { return night.credit; }).length / latest.length;
    if (latest.length >= CLOVER_USUAL_MIN_ && cardShare[id] >= CLOVER_USUAL_SHARE_) usualCard[id] = true;
  });
  return { cardHistory: cardHistory, usualCard: usualCard, cardShare: cardShare };
}

function cloverDayPayments_(config, sessionDate, fresh) {
  var cache = null;
  try { cache = CacheService.getScriptCache(); } catch (error) { cache = null; }
  var key = 'clover-day:' + sessionDate;
  if (cache && !fresh) {
    var kept = cache.get(key);
    if (kept) return JSON.parse(kept);
  }
  var payments = cloverPaymentsBetween_(config, sessionDate, sessionDate);
  if (cache) { try { cache.put(key, JSON.stringify(payments), CLOVER_DAY_CACHE_SECONDS_); } catch (error) { /* read again next time */ } }
  return payments;
}

// Changes need Clover connected and switched on; until then the desk only shows what it would do.
function cloverLive_() {
  var config = cloverConfig_();
  var problem = cloverConfigProblem_(config);
  if (problem) throw new Error(problem);
  if (!config.enabled) throw new Error('Clover matching is off: set CLOVER_ENABLED to true in Script Properties to record matches.');
  return config;
}

// Everything the desk's rules need about one night, read once.
function cloverNight_(sessionDate, src) {
  src = src || CLOVER_SOURCE_;
  var sessionId = 'session-' + sessionDate;
  var playerRows = rows_('Players');
  var players = listPlayers(playerRows);
  var names = {};
  playerRows.forEach(function (player) { names[String(player.player_id)] = String(player.display_name); });
  var linkRows = nameLinkRows_();
  var covered = {};
  getZeffyCoveredPlayerIds(getZeffyPlayers(playerRows, sessionDate, true), players).forEach(function (id) { covered[id] = true; });
  var roster = {};
  var sessionRows = rows_('SessionPlayers');
  var openRows = cashRows_('OpenPlay');
  // Everyone in the day's round robin or Equalizer (SessionIds.js); payments stay keyed by the day.
  sessionRows.forEach(function (row) { if (sessionDateOf_(row.session_id) === sessionDate) roster[String(row.player_id)] = true; });
  openRows.forEach(function (row) { if (displayDate_(row.session_date).slice(0, 10) === sessionDate) roster[String(row.player_id)] = true; });
  var hand = {};
  var handAt = {};
  var paymentRows = cashRows_('SessionPayments');
  var matchRows = cloverMatchRows_('', src);
  var history = cloverHistory_(sessionDate, matchRows, paymentRows, src.method);
  paymentRows.forEach(function (row) {
    if (String(row.session_id) !== sessionId || !row.method) return;
    hand[String(row.player_id)] = String(row.method);
    handAt[String(row.player_id)] = new Date(row.updated_at).getTime() || 0;
  });
  return {
    sessionId: sessionId,
    names: names,
    index: cloverPlayerIndex_(players, playerAliases_()),
    statuses: getMemberStatuses().statuses,
    firstVisits: firstVisitFinder_(playerRows, sessionRows, openRows)(sessionDate),
    date: sessionDate,
    free: specialNight_(sessionDate) ? freeVolunteerFinder_()(sessionDate) : {},
    covered: covered,
    roster: roster,
    hand: hand,
    handAt: handAt,
    links: cloverLinkRows_(src),
    paysFor: cloverPaysFor_(players, linkRows),
    matches: matchRows.filter(function (row) { return String(row.session_id) === sessionId; }),
    allMatches: matchRows,
    cardHistory: history.cardHistory,
    usualCard: history.usualCard,
    cardShare: history.cardShare
  };
}

// Records the night's new matches as Credit. A payment recorded meanwhile (another tab) is skipped, and a method chosen
// by hand meanwhile is left as it is: the next check shows the difference.
function cloverRecord_(sessionDate, rows, src) {
  src = src || CLOVER_SOURCE_;
  var sessionId = 'session-' + sessionDate;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ensurePrivatePaymentTables_();
    cloverTable_(src.matches, CLOVER_MATCH_HEADERS);
    var recorded = {};
    rows_(src.matches).forEach(function (row) { if (String(row.session_id) === sessionId) recorded[String(row.payment_id)] = true; });
    var payments = rows_('SessionPayments').filter(function (row) { return String(row.session_id) === sessionId; });
    var now = new Date();
    var added = [];
    rows.forEach(function (row) {
      if (recorded[row.payment.id]) return;
      row.playerIds.forEach(function (id) {
        added.push({ payment_id: row.payment.id, session_id: sessionId, player_id: id, how: row.reason, amount: row.payment.net / 100, card: cloverCardLabel_(row.payment), paid_at: new Date(row.payment.time), updated_at: now });
        var existing = payments.filter(function (payment) { return String(payment.player_id) === id; });
        if (existing.length > 1) throw new Error('Duplicate payment for ' + id);
        if (!existing.length) appendObjects_('SessionPayments', [{ session_id: sessionId, player_id: id, method: src.method, updated_at: now }]);
        else if (!existing[0].method) updateRow_('SessionPayments', existing[0].__row, { method: src.method, updated_at: now });
      });
      // A card first matched by its name is remembered, so it matches when Clover sends no name next time.
      if (row.payerId && row.playerIds[0] === row.payerId && /name|initial/.test(row.reason)) cloverLearnKeys_(cloverPaymentKeys_(row.payment), row.payerId, 'name', src);
      row.recorded = true;
      appendAudit_(src.audit + '_matched', 'session', sessionId, { playerId: row.playerIds[0], players: row.playerIds.length, how: row.reason });
    });
    if (added.length) appendObjects_(src.matches, added);
  } finally {
    lock.releaseLock();
  }
}

// Links each key to the player; a key already linked to someone else stops linking (no player). Hold the script lock.
function cloverLearnKeys_(keys, playerId, source, src) {
  src = src || CLOVER_SOURCE_;
  if (!keys.length) return;
  cloverTable_(src.links, CLOVER_LINK_HEADERS);
  var rows = rows_(src.links);
  var now = new Date();
  keys.forEach(function (key) {
    var existing = rows.filter(function (row) { return String(row.link_key) === key; })[0];
    if (!existing) {
      appendObjects_(src.links, [{ link_key: key, player_id: playerId, source: source, updated_at: now }]);
      rows.push({ link_key: key, player_id: playerId });
    } else if (String(existing.player_id) !== playerId) {
      if (existing.__row && String(existing.player_id)) updateRow_(src.links, existing.__row, { player_id: '', source: 'paid for two players', updated_at: now });
    }
  });
}

// Forgets what linked these keys to these players (after a match is undone). Hold the script lock.
function cloverForgetKeys_(keys, playerIds, src) {
  src = src || CLOVER_SOURCE_;
  if (!keys.length || !SpreadsheetApp.getActive().getSheetByName(src.links)) return;
  TABLES[src.links] = CLOVER_LINK_HEADERS;
  var sheet = SpreadsheetApp.getActive().getSheetByName(src.links);
  rows_(src.links).filter(function (row) { return keys.indexOf(String(row.link_key)) >= 0 && playerIds.indexOf(String(row.player_id)) >= 0; })
  .map(function (row) { return row.__row; }).sort(function (a, b) { return b - a; })
  .forEach(function (row) { sheet.deleteRow(row); });
}

// Removes this payment's rows for the night, bottom up so the row numbers stay right. Hold the script lock.
function cloverClearPayment_(sessionId, paymentId, src) {
  src = src || CLOVER_SOURCE_;
  var sheet = SpreadsheetApp.getActive().getSheetByName(src.matches);
  rows_(src.matches).filter(function (row) { return String(row.session_id) === sessionId && String(row.payment_id) === paymentId; })
  .map(function (row) { return row.__row; }).sort(function (a, b) { return b - a; })
  .forEach(function (row) { sheet.deleteRow(row); });
}

// Matches are recorded by themselves only on tonight's date, or last night's (a desk still open after midnight).
function cloverRecent_(sessionDate) {
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var yesterday = Utilities.formatDate(new Date(Date.now() - 86400000), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return sessionDate === today || sessionDate === yesterday;
}
var CLOVER_REASON_WORDS_ = { credit: 'a Credit marked by hand at the same time', card: 'a card used before', customer: 'a Clover customer seen before', phone: 'a phone used before', email: 'an email used before', name: 'the name on the card',
  prepay: 'the name picked when paying ahead online', initial: 'the initial and last name on the card', nickname: 'a nickname and the last name on the card', 'customer-nickname': 'the Clover customer\'s nickname and last name', 'customer-name': 'the Clover customer name', 'customer-initial': 'the Clover customer\'s initial and last name', 'pays-for': 'a pays_for link',
  venmo: 'a Venmo account matched before' };

// What the Clover section shows for the night, newest payment first. Each item's state:
//   matched     recorded as Credit (or, before CLOVER_ENABLED, would be); changed lists players since marked otherwise;
//   needs-action / unmatched   waiting for the organizer, with the likely players;
//   ignored     not a completed card payment (refunded, voided, declined, cash entered on Clover);
//   set-aside   the organizer said it is not a desk fee.
function cloverDeskState_(sessionDate, payments, config, src) {
  src = src || CLOVER_SOURCE_;
  var night = cloverNight_(sessionDate, src);
  var decided = {};
  night.matches.forEach(function (row) { (decided[String(row.payment_id)] || (decided[String(row.payment_id)] = [])).push(row); });
  var matchedPlayers = function (id) {
    return (decided[id] || []).filter(function (row) { return String(row.player_id) && row.how !== 'refunded'; }).map(function (row) { return String(row.player_id); });
  };
  // Refunded or voided on Clover after it was recorded: its Credit is taken back, then the night is read again.
  var refunded = payments.filter(function (payment) { return payment.state !== 'paid' && matchedPlayers(payment.id).length; });
  if (config.enabled && refunded.length) {
    cloverRefunded_(night.sessionId, refunded, src);
    return cloverDeskState_(sessionDate, payments, config, src);
  }
  var claimed = {};
  Object.keys(decided).forEach(function (id) { matchedPlayers(id).forEach(function (playerId) { claimed[playerId] = id; }); });
  // Credit a Clover match recorded is that match's, not a choice by hand (Venmo for a Venmo match).
  var hand = {};
  Object.keys(night.hand).forEach(function (id) { if (!(claimed[id] && night.hand[id] === src.method)) hand[id] = night.hand[id]; });
  var held = function (id) { return (decided[id] || []).some(function (row) { return row.how === 'held'; }); };
  var heldIds = {};
  Object.keys(decided).forEach(function (id) { if (held(id)) heldIds[id] = true; });
  var context = { index: night.index, links: night.links, paysFor: night.paysFor, statuses: night.statuses, firstVisits: night.firstVisits, date: night.date, free: night.free, covered: night.covered, roster: night.roster, hand: hand, claimed: claimed,
    handAt: night.handAt, held: heldIds, cardHistory: night.cardHistory, cardShare: night.cardShare, source: src };
  var open = payments.filter(function (payment) { return !decided[payment.id] || held(payment.id); });
  var rows = cloverMatchNight_(open, context);
  rows.forEach(function (row) {
    // A match the organizer undid is never made again by itself: its players become the suggestion.
    if (!held(row.payment.id)) return;
    if (row.state === 'matched' || row.state === 'needs-action') row.suggestions = row.playerIds.concat(row.suggestions.filter(function (id) { return row.playerIds.indexOf(id) < 0; }));
    if (row.state !== 'ignored') Object.assign(row, { state: 'unmatched', note: 'Undone at the desk: choose who it is for', playerIds: [], notCheckedIn: [] });
  });
  if (config.enabled && cloverRecent_(sessionDate)) {
    var fresh = rows.filter(function (row) { return row.state === 'matched'; });
    if (fresh.length) { cloverRecord_(sessionDate, fresh, src); touchDesk_('p', sessionDate); }
  } else if (config.enabled) {
    // An earlier night is never changed by itself: its matches wait, ticked, for the organizer to confirm.
    rows.forEach(function (row) {
      if (row.state === 'matched') Object.assign(row, { state: 'needs-action', note: 'Matched by ' + (src.words[row.reason] || CLOVER_REASON_WORDS_[row.reason] || row.reason) + '. On an earlier night, confirm with Match.' });
    });
  }
  var byPayment = {};
  rows.forEach(function (row) { byPayment[row.payment.id] = row; });
  var referenced = {};
  var items = payments.slice().sort(function (left, right) { return right.time - left.time; }).map(function (payment) {
    var stored = decided[payment.id] && !held(payment.id) ? decided[payment.id] : null;
    var takenBack = stored && stored.some(function (row) { return row.how === 'refunded'; });
    var item = cloverReportRow_(byPayment[payment.id] || { payment: payment, state: '', reason: '', payerId: '', playerIds: [], note: '', suggestions: [], notCheckedIn: [] });
    item.time = payment.time;
    item.recorded = !!(byPayment[payment.id] && byPayment[payment.id].recorded);
    if (takenBack) {
      item.state = 'ignored';
      item.playerIds = stored.map(function (row) { return String(row.player_id); }).filter(Boolean);
      item.note = (payment.state === 'voided' ? 'Voided' : 'Refunded') + ' on ' + src.name + ' after it was matched: ' + CLOVER_METHOD_NAMES_[src.method] + ' taken back';
    } else if (stored) {
      var players = matchedPlayers(payment.id);
      if (players.length) {
        item.state = 'matched';
        item.playerIds = players;
        item.reason = String(stored[0].how || '');
        item.recorded = true;
        item.notCheckedIn = players.filter(function (id) { return !night.roster[id]; });
      } else {
        item.state = 'set-aside';
        item.note = 'Not a desk fee';
      }
    }
    // Recorded as Credit, then changed by hand: the organizer sees it and can undo the match.
    item.changed = item.recorded ? item.playerIds.filter(function (id) { return night.hand[id] && night.hand[id] !== src.method; }).map(function (id) {
      return { playerId: id, method: CLOVER_METHOD_NAMES_[night.hand[id]] || night.hand[id] };
    }) : [];
    [item.payerId, item.notePlayerId, item.likely].concat(item.playerIds, item.suggestions, item.named).forEach(function (id) { if (id) referenced[id] = true; });
    return item;
  });
  cloverPaysForOffers_(items, payments, night);
  // Who pays for each player (pays-for links and a junior's member), offered under Whose card? when that player is ticked.
  var payersOf = {};
  Object.keys(night.paysFor).forEach(function (payerId) {
    night.paysFor[payerId].forEach(function (id) { (payersOf[id] || (payersOf[id] = [])).push(payerId); referenced[payerId] = true; });
  });
  items.forEach(function (item) { (item.history || []).forEach(function (entry) { referenced[entry.playerId] = true; }); });
  items.forEach(function (item) { if (item.offer) [item.offer.payerId].concat(item.offer.playerIds).forEach(function (id) { referenced[id] = true; }); });
  Object.keys(night.roster).forEach(function (id) { referenced[id] = true; });
  var names = {};
  var fees = {};
  Object.keys(referenced).forEach(function (id) {
    names[id] = night.names[id] || 'Unknown player';
    fees[id] = cloverFee_(id, context);
  });
  var pageUrl = '';
  try { pageUrl = String(ScriptApp.getService().getUrl() || ''); } catch (error) { pageUrl = ''; }
  // onNight: everyone saved in the day's RR, Equalizer or Open Play, so the section suggests adding a card payer only once
  // it knows the night's lists, not in the moment before the desk has drawn them.
  var usualCard = Object.keys(night.roster).filter(function (id) { return night.usualCard[id]; });
  return { connected: true, enabled: config.enabled, date: sessionDate, checkedAt: Date.now(), items: items, names: names, fees: fees, onNight: Object.keys(night.roster), usualCard: usualCard, payersOf: payersOf, pageUrl: pageUrl && src.view ? pageUrl + '?view=' + src.view : '' };
}

// The Clover section's check for the open night. Reads Clover (without the script lock: score saves never wait on it),
// then matches and, when switched on, records.
function getCloverDesk(sessionDate) {
  validateSessionDate_(sessionDate);
  var config = cloverConfig_();
  var problem = cloverConfigProblem_(config);
  // Players whose try to pay ahead by card failed tonight (PrepayWatch.js), for the notice in Cashless payments.
  var trouble = prepayTrouble_(sessionDate);
  if (problem) return { connected: false, enabled: config.enabled, problem: problem, date: sessionDate, prepayTrouble: trouble };
  return Object.assign(cloverDeskState_(sessionDate, cloverDayPayments_(config, sessionDate), config), { prepayTrouble: trouble });
}

// A matched payment from a card the desk knows (CloverLinks) as someone's, covering anyone else (with or without its owner,
// who may hold a Zeffy pass): when that card has covered the same other player on another payment before, the desk offers to save that its owner pays for them, so
// the next one matches by itself. item.offer: { payerId, playerIds, times }. Reads CloverMatches only when needed.
function cloverPaysForOffers_(items, payments, night) {
  var byPaymentId = {};
  payments.forEach(function (payment) { byPaymentId[payment.id] = payment; });
  // The card's owner, for matched payments that covered someone other than them.
  var candidates = items.filter(function (item) { return item.state === 'matched' && item.playerIds.length && item.card && byPaymentId[item.id]; }).map(function (item) {
    var payerId = '';
    cloverPaymentKeys_(byPaymentId[item.id]).some(function (key) { if (night.links[key]) payerId = night.links[key]; return !!payerId; });
    var already = payerId ? night.paysFor[payerId] || [] : [];
    var others = item.playerIds.filter(function (id) { return id !== payerId && already.indexOf(id) < 0; });
    return payerId && others.length ? { item: item, payerId: payerId, others: others } : null;
  }).filter(Boolean);
  if (!candidates.length) return;
  var history = {};
  night.allMatches.forEach(function (row) {
    if (!String(row.player_id) || row.how === 'refunded' || row.how === 'held' || row.how === 'ignored') return;
    var entry = history[row.payment_id] || (history[row.payment_id] = { card: String(row.card || ''), players: [] });
    entry.players.push(String(row.player_id));
  });
  candidates.forEach(function (candidate) {
    // Payments on this card (the same card label) for anyone but its owner: the owner paying for them.
    var times = {};
    Object.keys(history).forEach(function (paymentId) {
      var entry = history[paymentId];
      if (entry.card !== candidate.item.card) return;
      entry.players.forEach(function (id) { if (id !== candidate.payerId) times[id] = (times[id] || 0) + 1; });
    });
    var others = candidate.others.filter(function (id) { return (times[id] || 0) >= 2; });
    if (others.length) candidate.item.offer = { payerId: candidate.payerId, playerIds: others, times: Math.min.apply(null, others.map(function (id) { return times[id]; })) };
  });
}

// The desk's "Save: X pays for Y" from a Clover payment (the offer above), after the organizer confirms: adds the links,
// with the same checks as the pencil window's Pays for (LinkedNames.js), and records it.
function addCloverPaysFor(payerId, playerIds) {
  payerId = String(payerId || '');
  playerIds = (Array.isArray(playerIds) ? playerIds : []).map(String).filter(Boolean);
  if (!payerId || !playerIds.length) throw new Error('Choose who pays and who they pay for.');
  return withDeskLock_(function () {
    var players = listPlayers();
    var linkRows = nameLinkRows_();
    var current = playerLinks_(payerId, players, linkRows);
    var wanted = { junior: current.junior, memberId: current.memberId, juniors: current.juniors, paysFor: current.paysFor.concat(playerIds.filter(function (id) { return current.paysFor.indexOf(id) < 0; })) };
    var plan = linkPlan_(payerId, wanted, players, rows_('NameLinks'));
    if (!plan.adds.length) return { added: 0 };
    applyLinkPlan_(plan, new Date());
    appendAudit_('player_updated', 'player', payerId, { linksAdded: plan.adds.length, linksRemoved: plan.removes.length, from: 'clover',
      links: { added: plan.adds.map(function (row) { return [row.kind, row.name, row.linked]; }), removed: plan.removes.map(function (row) { return [row.kind, row.name, row.linked]; }) } });
    touchDesk_('d');
    return { added: plan.adds.length };
  });
}

function cloverPaymentFor_(config, sessionDate, paymentId) {
  var find = function (payments) { return payments.filter(function (payment) { return payment.id === paymentId; })[0]; };
  var payments = cloverDayPayments_(config, sessionDate);
  var payment = find(payments);
  if (!payment) {
    payments = cloverDayPayments_(config, sessionDate, true);
    payment = find(payments);
  }
  if (!payment) throw new Error('Clover has no such payment on this date.');
  return { payment: payment, payments: payments };
}

// The organizer's match: the payment is for these players (several when one person paid for others). Recorded as Credit
// for each, replacing any method chosen by hand, and with remember the card (or Clover customer) is linked to whose card
// it is (payerId: one of them, or someone else whose card paid, such as a Zeffy pass holder; else the one player ticked)
// so it matches by itself next time.
function matchCloverPayment(sessionDate, paymentId, playerIds, remember, payerId) {
  return paymentMatch_(CLOVER_SOURCE_, sessionDate, paymentId, playerIds, remember, payerId);
}

function paymentMatch_(src, sessionDate, paymentId, playerIds, remember, payerId) {
  validateSessionDate_(sessionDate);
  paymentId = String(paymentId || '');
  playerIds = (Array.isArray(playerIds) ? playerIds : []).map(String).filter(function (id, index, all) { return id && all.indexOf(id) === index; });
  payerId = String(payerId || '');
  if (!paymentId || !playerIds.length || playerIds.length > 6) throw new Error('Choose who this ' + src.name + ' payment is for.');

  var config = src.live();
  var found = src.find(config, sessionDate, paymentId);
  if (src.kinds.indexOf(found.payment.kind) < 0 || found.payment.state !== 'paid') throw new Error(src.notPaid);
  var sessionId = 'session-' + sessionDate;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ensurePrivatePaymentTables_();
    cloverTable_(src.matches, CLOVER_MATCH_HEADERS);
    var tonight = rows_(src.matches).filter(function (row) { return String(row.session_id) === sessionId; });
    var matched = tonight.filter(function (row) { return String(row.player_id) && row.how !== 'refunded'; });
    if (matched.some(function (row) { return String(row.payment_id) === paymentId; })) throw new Error('This ' + src.name + ' payment is already matched.');
    if (matched.some(function (row) { return playerIds.indexOf(String(row.player_id)) >= 0; })) throw new Error('Already has a ' + src.name + ' payment tonight: undo that match first.');
    var players = rows_('Players');
    var covered = getZeffyCoveredPlayerIds(getZeffyPlayers(players, sessionDate, true));
    playerIds.forEach(function (id) {
      var player = players.filter(function (row) { return String(row.player_id) === id; })[0];
      if (!player || !asBoolean_(player.active)) throw new Error('Unknown or inactive player');
      if (covered.indexOf(id) >= 0) throw new Error('Zeffy play pass covers this session');
    });
    // Whose card it is may be someone not ticked: a Zeffy pass holder paying for someone else gets no Credit.
    if (payerId && !players.some(function (row) { return String(row.player_id) === payerId && asBoolean_(row.active); })) throw new Error('Unknown or inactive player');
    cloverClearPayment_(sessionId, paymentId, src);
    var now = new Date();
    var payment = found.payment;
    appendObjects_(src.matches, playerIds.map(function (id) {
      return { payment_id: paymentId, session_id: sessionId, player_id: id, how: 'hand', amount: payment.net / 100, card: cloverCardLabel_(payment), paid_at: new Date(payment.time), updated_at: now };
    }));
    var methods = rows_('SessionPayments').filter(function (row) { return String(row.session_id) === sessionId; });
    playerIds.forEach(function (id) {
      var existing = methods.filter(function (row) { return String(row.player_id) === id; });
      if (existing.length > 1) throw new Error('Duplicate payment for ' + id);
      if (existing.length) updateRow_('SessionPayments', existing[0].__row, { method: src.method, updated_at: now });
      else appendObjects_('SessionPayments', [{ session_id: sessionId, player_id: id, method: src.method, updated_at: now }]);
    });
    var cardOwner = payerId || (playerIds.length === 1 ? playerIds[0] : '');
    if (remember === true && cardOwner) cloverLearnKeys_(cloverPaymentKeys_(payment), cardOwner, 'hand', src);
    appendAudit_(src.audit + '_matched', 'session', sessionId, { playerId: cardOwner || playerIds[0], players: playerIds.length, how: 'hand', remember: remember === true && !!cardOwner });
  } finally {
    lock.releaseLock();
  }
  return cloverDeskState_(sessionDate, found.payments, config, src);
}

// Credit taken back from matched payments Clover has since refunded or voided; the rows stay, marked 'refunded'.
function cloverRefunded_(sessionId, payments, src) {
  src = src || CLOVER_SOURCE_;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ensurePrivatePaymentTables_();
    cloverTable_(src.matches, CLOVER_MATCH_HEADERS);
    var ids = payments.map(function (payment) { return payment.id; });
    var rows = rows_(src.matches).filter(function (row) { return String(row.session_id) === sessionId && ids.indexOf(String(row.payment_id)) >= 0 && String(row.player_id) && row.how !== 'refunded'; });
    var players = rows.map(function (row) { return String(row.player_id); });
    var now = new Date();
    rows_('SessionPayments').forEach(function (row) {
      if (String(row.session_id) === sessionId && players.indexOf(String(row.player_id)) >= 0 && String(row.method) === src.method) updateRow_('SessionPayments', row.__row, { method: '', updated_at: now });
    });
    rows.forEach(function (row) { updateRow_(src.matches, row.__row, { how: 'refunded', updated_at: now }); });
    rows.forEach(function (row) { appendAudit_(src.audit + '_refunded', 'session', sessionId, { playerId: String(row.player_id) }); });
  } finally {
    lock.releaseLock();
  }
}

// Undoes a match (or a set-aside): the players' Credit goes back to unpaid unless it was changed by hand since, the card
// stops pointing to them, and the payment waits for the organizer; it never matches by itself again.
function unmatchCloverPayment(sessionDate, paymentId) {
  return paymentUnmatch_(CLOVER_SOURCE_, sessionDate, paymentId);
}

function paymentUnmatch_(src, sessionDate, paymentId) {
  validateSessionDate_(sessionDate);
  paymentId = String(paymentId || '');
  var config = src.live();
  var found = src.find(config, sessionDate, paymentId);
  var sessionId = 'session-' + sessionDate;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ensurePrivatePaymentTables_();
    cloverTable_(src.matches, CLOVER_MATCH_HEADERS);
    var players = rows_(src.matches).filter(function (row) { return String(row.session_id) === sessionId && String(row.payment_id) === paymentId; })
    .map(function (row) { return String(row.player_id); }).filter(Boolean);
    cloverForgetKeys_(cloverPaymentKeys_(found.payment), players, src);
    cloverHold_(sessionId, paymentId, { amount: found.payment.net / 100, card: cloverCardLabel_(found.payment), paidAt: new Date(found.payment.time) }, new Date(), src);
  } finally {
    lock.releaseLock();
  }
  return cloverDeskState_(sessionDate, found.payments, config, src);
}

// Puts a payment back in the organizer's list: the players it was matched to go back to unpaid unless their method was
// changed by hand since, and it waits as 'held', never matching by itself again. info: { amount, card, paidAt }, from
// Clover, or else from the payment's own rows. Records the undo and returns the players. Hold the script lock.
function cloverHold_(sessionId, paymentId, info, now, src) {
  src = src || CLOVER_SOURCE_;
  var rows = rows_(src.matches).filter(function (row) { return String(row.session_id) === sessionId && String(row.payment_id) === paymentId; });
  var players = rows.map(function (row) { return String(row.player_id); }).filter(Boolean);
  var first = rows[0] || {};
  info = info || { amount: first.amount, card: first.card, paidAt: first.paid_at };
  rows_('SessionPayments').forEach(function (row) {
    if (String(row.session_id) === sessionId && players.indexOf(String(row.player_id)) >= 0 && String(row.method) === src.method) updateRow_('SessionPayments', row.__row, { method: '', updated_at: now });
  });
  cloverClearPayment_(sessionId, paymentId, src);
  appendObjects_(src.matches, [{ payment_id: paymentId, session_id: sessionId, player_id: '', how: 'held', amount: info.amount, card: info.card, paid_at: info.paidAt, updated_at: now }]);
  appendAudit_(src.audit + '_unmatched', 'session', sessionId, { playerId: players[0] || '', players: players.length });
  return players;
}

// Not a desk fee (a payment for something else): it leaves the list and is never matched.
function setAsideCloverPayment(sessionDate, paymentId) {
  return paymentSetAside_(CLOVER_SOURCE_, sessionDate, paymentId);
}

function paymentSetAside_(src, sessionDate, paymentId) {
  validateSessionDate_(sessionDate);
  paymentId = String(paymentId || '');
  var config = src.live();
  var found = src.find(config, sessionDate, paymentId);
  var sessionId = 'session-' + sessionDate;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    cloverTable_(src.matches, CLOVER_MATCH_HEADERS);
    var rows = rows_(src.matches).filter(function (row) { return String(row.session_id) === sessionId && String(row.payment_id) === paymentId; });
    if (rows.some(function (row) { return String(row.player_id) && row.how !== 'refunded'; })) throw new Error('This ' + src.name + ' payment is matched: undo the match first.');
    cloverClearPayment_(sessionId, paymentId, src);
    appendObjects_(src.matches, [{ payment_id: paymentId, session_id: sessionId, player_id: '', how: 'ignored', amount: found.payment.net / 100, card: cloverCardLabel_(found.payment), paid_at: new Date(found.payment.time), updated_at: new Date() }]);
    appendAudit_(src.audit + '_set_aside', 'session', sessionId, {});
  } finally {
    lock.releaseLock();
  }
  return cloverDeskState_(sessionDate, found.payments, config, src);
}

function cloverPage_(event) {
  var template = HtmlService.createTemplateFromFile('Clover');
  template.deskMode = deskMode_();
  var deskUrl = '';
  try { deskUrl = String(ScriptApp.getService().getUrl() || ''); } catch (error) { deskUrl = ''; }
  template.deskUrl = deskUrl;
  return template.evaluate()
  .setTitle(template.deskMode === 'dev' ? 'DEV - CTTC Clover payments' : 'CTTC Clover payments')
  .addMetaTag('viewport', 'width=device-width, initial-scale=1')
  .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// The Clover page: the cards the desk can learn from the payments recorded by hand, and every night from fromDate to
// toDate with its Clover payments and what the desk would do with each once those cards are linked, compared with what
// was recorded. Only reads, from Clover and the Sheet.
function getCloverReport(fromDate, toDate) {
  var fromTime = cashDate_(fromDate, 'Start date');
  var toTime = cashDate_(toDate, 'End date');
  if (fromTime > toTime) throw new Error('The start date must be on or before the end date.');
  if ((toTime - fromTime) / 86400000 + 1 > CLOVER_REPORT_MAX_DAYS_) throw new Error('Choose at most ' + CLOVER_REPORT_MAX_DAYS_ + ' days at a time.');
  var config = cloverConfig_();
  var problem = cloverConfigProblem_(config);
  if (problem) return { connected: false, problem: problem, enabled: config.enabled };

  var payments = cloverPaymentsBetween_(config, fromDate, toDate);
  var playerRows = rows_('Players');
  var players = listPlayers(playerRows);
  var names = {};
  playerRows.forEach(function (player) { names[String(player.player_id)] = String(player.display_name); });
  var linkRows = nameLinkRows_();
  var index = cloverPlayerIndex_(players, playerAliases_());
  var auditRows = cashRows_('AuditLog');
  var statusesOn = memberStatusFinder_(getMemberStatuses().statuses, players, linkRows, auditRows);
  var coveredOn = cashZeffyCoverage_(playerRows, players, linkRows);
  var paysFor = cloverPaysFor_(players, linkRows);
  var stored = cloverLinkRows_();
  var dateOfSession = function (sessionId) { var match = /^session-(\d{4}-\d{2}-\d{2})$/.exec(String(sessionId)); return match ? match[1] : ''; };
  var inRange = function (date) { return date >= fromDate && date <= toDate; };
  var rosters = {};
  var hands = {};
  var sessionRows = rows_('SessionPlayers');
  var openRows = cashRows_('OpenPlay');
  var firstVisitsOn = firstVisitFinder_(playerRows, sessionRows, openRows);
  var freeOn = function (date) { return specialNight_(date) ? (freeOn.finder || (freeOn.finder = freeVolunteerFinder_()))(date) : {}; };
  sessionRows.forEach(function (row) {
    var date = sessionDateOf_(row.session_id);
    if (inRange(date)) (rosters[date] || (rosters[date] = {}))[String(row.player_id)] = true;
  });
  openRows.forEach(function (row) {
    var date = displayDate_(row.session_date).slice(0, 10);
    if (inRange(date)) (rosters[date] || (rosters[date] = {}))[String(row.player_id)] = true;
  });
  // When each player was marked Credit (the payment row's last update, and every such change in the AuditLog): shown
  // beside a learned card as supporting evidence, never used to decide.
  var marks = {};
  var mark = function (date, playerId, at) {
    var time = at instanceof Date ? at.getTime() : Date.parse(at);
    if (!isFinite(time)) return;
    var night = marks[date] || (marks[date] = {});
    (night[playerId] || (night[playerId] = [])).push(time);
  };
  cashRows_('SessionPayments').forEach(function (row) {
    var date = dateOfSession(row.session_id);
    if (!inRange(date) || !row.method) return;
    (hands[date] || (hands[date] = {}))[String(row.player_id)] = String(row.method);
    if (String(row.method) === 'credit') mark(date, String(row.player_id), row.updated_at);
  });
  auditRows.forEach(function (row) {
    if (row.action !== 'session_payment_updated') return;
    var date = dateOfSession(row.entity_id);
    if (!inRange(date)) return;
    var details;
    try { details = JSON.parse(row.details_json || '{}'); } catch (error) { return; }
    if (details && details.method === 'credit' && details.playerId) mark(date, String(details.playerId), row.event_time);
  });
  var byDate = {};
  payments.forEach(function (payment) { (byDate[payment.date] || (byDate[payment.date] = [])).push(payment); });
  var dates = Object.keys(rosters).concat(Object.keys(byDate)).filter(function (date, i, all) { return all.indexOf(date) === i; }).sort();

  var known = {};
  Object.keys(stored).forEach(function (key) { if (stored[key]) known[key] = stored[key]; });
  var learned = cloverLearnCards_(dates.map(function (date) {
    var hand = hands[date] || {};
    return { date: date, payments: byDate[date] || [], credit: Object.keys(hand).filter(function (id) { return hand[id] === 'credit'; }), statuses: statusesOn(date), firstVisits: firstVisitsOn(date), free: freeOn(date) };
  }), {}, known);
  var links = {};
  Object.keys(learned.links).forEach(function (key) { links[key] = learned.links[key]; });
  Object.keys(stored).forEach(function (key) { links[key] = stored[key]; });
  var cards = learned.cards.map(function (card) {
    var minutes = card.clues.map(function (clue) {
      var at = (marks[clue.date] || {})[learned.links[card.key]] || [];
      return at.length ? Math.round(Math.min.apply(null, at.map(function (time) { return Math.abs(time - clue.payment.time); })) / 60000) : null;
    }).filter(function (value) { return value !== null; });
    var sample = card.clues.length ? card.clues[0].payment : null;
    var labelOf = function (key) {
      var other = learned.cards.filter(function (entry) { return entry.key === key; })[0];
      return other && other.clues.length ? cloverCardLabel_(other.clues[0].payment) : key.split('|').pop();
    };
    return {
      key: card.key,
      card: sample ? cloverCardLabel_(sample) : card.key.split('|').pop(),
      why: card.why ? { nights: card.why.nights, ruledOut: card.why.ruledOut.map(function (out) { return out.card ? Object.assign({}, out, { card: labelOf(out.card) }) : out; }) } : null,
      // Not learned because another card that paid on one of the same nights also points only to this player.
      conflict: card.conflict ? { playerId: card.conflict.playerId, cards: card.conflict.cards.map(labelOf) } : null,
      playerId: learned.links[card.key] || '',
      saved: !!learned.links[card.key] && stored[card.key] === learned.links[card.key],
      // The night the record disagrees: what was chosen by hand for that player, and whether they were checked in.
      almost: card.almost ? { playerId: card.almost.playerId, nights: card.nights - card.almost.dates.length, odd: card.almost.dates.map(function (date) {
        var payment = card.clues.filter(function (clue) { return clue.date === date; })[0].payment;
        return { date: date, clock: payment.clock, amount: payment.net / 100, method: (hands[date] || {})[card.almost.playerId] || '', checkedIn: !!(rosters[date] || {})[card.almost.playerId] };
      }) } : null,
      payments: card.payments,
      nights: card.nights,
      candidates: card.candidates.length,
      minutes: minutes
    };
  });

  var totals = { cardPayments: 0, matched: 0, agrees: 0, conflict: 0, missing: 0, notCheckedIn: 0, needsAction: 0, unmatched: 0, ignored: 0, creditWithoutPayment: 0, withName: 0, withCustomer: 0 };
  // Payments from a card seen on an earlier night: once each card is matched the first time, these match by themselves.
  var firstNight = {};
  var repeat = { cards: 0, payments: 0 };
  var nights = dates.map(function (date) {
    var context = { index: index, links: links, paysFor: paysFor, statuses: statusesOn(date), firstVisits: firstVisitsOn(date), date: date, free: freeOn(date), covered: coveredOn(date), roster: rosters[date] || {}, hand: hands[date] || {} };
    var rows = cloverMatchNight_(byDate[date] || [], context);
    var creditWithoutPayment = cloverReviewNight_(rows, context);
    rows.forEach(function (row) {
      if (row.state === 'ignored') { totals.ignored += 1; return; }
      var key = cloverPaymentKeys_(row.payment)[0];
      if (key && key.indexOf('card:') === 0) {
        if (!firstNight[key]) { firstNight[key] = date; repeat.cards += 1; } else if (firstNight[key] < date) repeat.payments += 1;
      }
      totals.cardPayments += 1;
      if (cloverNameKey_(row.payment.cardholder)) totals.withName += 1;
      if (row.payment.customer) totals.withCustomer += 1;
      if (row.state === 'matched') {
        totals.matched += 1;
        row.verdicts.forEach(function (verdict) { totals[{ agrees: 'agrees', conflict: 'conflict', missing: 'missing', 'not-checked-in': 'notCheckedIn' }[verdict.verdict]] += 1; });
      } else if (row.state === 'needs-action') totals.needsAction += 1;
      else totals.unmatched += 1;
    });
    totals.creditWithoutPayment += creditWithoutPayment.length;
    return { date: date, rosterCount: Object.keys(context.roster).length, rows: rows.map(cloverReportRow_), creditWithoutPayment: creditWithoutPayment };
  });
  return {
    connected: true,
    enabled: config.enabled,
    from: fromDate,
    to: toDate,
    names: names,
    totals: totals,
    storedLinks: Object.keys(stored).length,
    cards: cards,
    repeat: repeat,
    nights: nights.reverse()
  };
}

// The cards the owner checked on the Clover page, saved so the desk matches them by themselves: [{ key, playerId }].
function saveCloverCards(cards) {
  if (!Array.isArray(cards) || !cards.length || cards.length > 200) throw new Error('Choose the cards to save.');
  cards = cards.map(function (card) { return { key: String(card && card.key || ''), playerId: String(card && card.playerId || '') }; });
  cards.forEach(function (card) { if (!/^card:[A-Z_ ]*\|\d{6}\|\d{4}$/.test(card.key) || !card.playerId) throw new Error('Not a card the desk learned.'); });
  cloverLive_();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var active = {};
    listPlayers().forEach(function (player) { active[player.playerId] = true; });
    cards.forEach(function (card) {
      if (!active[card.playerId]) throw new Error('Unknown or inactive player');
      cloverLearnKeys_([card.key], card.playerId, 'records');
    });
    appendAudit_('clover_cards_saved', 'database', 'CloverLinks', { cards: cards.length });
  } finally {
    lock.releaseLock();
  }
  return cards.length;
}

// What a learned key is, for people: "VISA ••1234" for a card, else which part of a Clover customer record it is.
function cloverLinkLabel_(key) {
  var card = /^card:([^|]*)\|\d*\|(\d{4})$/.exec(key);
  if (card) return cloverCardLabel_({ brand: card[1], last4: card[2] });
  return { customer: 'Clover customer', phone: 'Clover customer phone', email: 'Clover customer email' }[key.split(':')[0]] || 'Clover record';
}

// The Clover page's "Cards linked to players": each card (or Clover customer) the desk matches by itself, whom it points
// to, how it was learned, and the matches recorded through it, so a wrong link can be found and unlinked. A card and the
// Clover customer remembered with it in the same match are one entry. Only reads the Sheet. Keys pointing to nobody
// (a card that paid for two players) are not listed: they match no one.
function getCloverLinks() {
  return Object.assign({ enabled: cloverConfig_().enabled }, cloverLinkGroups_(''));
}

// One player's linked cards, for the pencil window on the desk: { enabled, names, links }, or null when they have none,
// so the window shows its Clover cards section only for a player with one. Reads only CloverLinks when there are none.
function cloverLinksFor_(playerId) {
  var found = cloverLinkGroups_(String(playerId || ''));
  return found.links.length ? Object.assign({ enabled: cloverConfig_().enabled }, found) : null;
}

// { names, links } for every player, or for one (playerId).
function cloverLinkGroups_(playerId) {
  var book = SpreadsheetApp.getActive();
  if (!book.getSheetByName('CloverLinks')) return { names: {}, links: [] };
  TABLES.CloverLinks = CLOVER_LINK_HEADERS;
  var timeZone = Session.getScriptTimeZone();
  var timeOf = function (value) { var time = value instanceof Date ? value.getTime() : Date.parse(value); return isFinite(time) ? time : 0; };
  var groups = [];
  var byStamp = {};
  var rows = rows_('CloverLinks').filter(function (row) { return String(row.link_key || '').trim() && String(row.player_id || '') && (!playerId || String(row.player_id) === playerId); });
  if (!rows.length) return { names: {}, links: [] };
  // Cards first, so a Clover customer remembered in the same match joins its card.
  rows.sort(function (a, b) { return (String(b.link_key).indexOf('card:') === 0) - (String(a.link_key).indexOf('card:') === 0); }).forEach(function (row) {
    var key = String(row.link_key).trim();
    var playerId = String(row.player_id);
    var stamp = playerId + '|' + timeOf(row.updated_at);
    var isCard = key.indexOf('card:') === 0;
    var group = !isCard && byStamp[stamp];
    if (!group) {
      group = { playerId: playerId, keys: [], card: isCard ? cloverLinkLabel_(key) : '', parts: [], source: String(row.source || ''), linkedAt: timeOf(row.updated_at) ? Utilities.formatDate(new Date(timeOf(row.updated_at)), timeZone, 'yyyy-MM-dd') : '', matches: [] };
      groups.push(group);
      if (!byStamp[stamp]) byStamp[stamp] = group;
    }
    group.keys.push(key);
    if (!isCard) group.parts.push(cloverLinkLabel_(key));
  });

  // The matches recorded for each entry's player: by the card's brand and last 4 digits, or (a Clover customer with no
  // card) the matches made by that customer. Each payment once, with everyone it was matched to.
  var payments = {};
  var order = [];
  if (book.getSheetByName('CloverMatches')) {
    TABLES.CloverMatches = CLOVER_MATCH_HEADERS;
    rows_('CloverMatches').forEach(function (row) {
      var date = (/^session-(\d{4}-\d{2}-\d{2})$/.exec(String(row.session_id)) || [])[1];
      if (!date || !String(row.player_id) || row.how === 'refunded') return;
      var id = date + '|' + String(row.payment_id);
      var entry = payments[id];
      if (!entry) {
        var paidAt = timeOf(row.paid_at);
        entry = payments[id] = { date: date, paymentId: String(row.payment_id), clock: paidAt ? Utilities.formatDate(new Date(paidAt), timeZone, 'h:mm a') : '', amount: Number(row.amount) || 0, card: String(row.card || ''), players: [], how: String(row.how || ''), time: paidAt };
        order.push(entry);
      }
      if (entry.players.indexOf(String(row.player_id)) < 0) entry.players.push(String(row.player_id));
    });
  }
  order.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.time - b.time; });
  var names = {};
  var players = {};
  rows_('Players').forEach(function (row) { players[String(row.player_id)] = String(row.display_name || ''); });
  groups.forEach(function (group) {
    var card = group.card.toUpperCase();
    group.matches = order.filter(function (entry) {
      if (entry.players.indexOf(group.playerId) < 0) return false;
      return card ? entry.card.toUpperCase() === card : /^(customer|phone|email)$/.test(entry.how);
    }).map(function (entry) { return { date: entry.date, paymentId: entry.paymentId, clock: entry.clock, amount: entry.amount, players: entry.players, how: entry.how }; });
    var ids = [group.playerId];
    group.matches.forEach(function (entry) { ids = ids.concat(entry.players); });
    ids.forEach(function (id) { names[id] = players[id] || 'Unknown player'; });
  });
  groups.sort(function (a, b) { return names[a.playerId].localeCompare(names[b.playerId]) || (a.linkedAt < b.linkedAt ? -1 : a.linkedAt > b.linkedAt ? 1 : 0); });
  return { names: names, links: groups };
}

// Unlinks a card (and the Clover customer remembered with it) from a player, after the organizer reviews it on the
// Clover page or in the player's pencil window on the desk: the desk stops matching it by itself, and its next payment waits for the organizer. undo: matches recorded
// through it, [{ date, paymentId }], each put back in the organizer's list as the desk's Undo does. Every key must still
// point to the player, and every match still include them, or nothing changes. Recorded with what was unlinked.
function unlinkCloverCard(playerId, keys, undo) {
  playerId = String(playerId || '');
  keys = (Array.isArray(keys) ? keys : []).map(String).filter(function (key, index, all) { return key && all.indexOf(key) === index; });
  undo = (Array.isArray(undo) ? undo : []).map(function (entry) { return { date: String(entry && entry.date || ''), paymentId: String(entry && entry.paymentId || '') }; })
  .filter(function (entry, index, all) { return all.findIndex(function (other) { return other.date === entry.date && other.paymentId === entry.paymentId; }) === index; });
  if (!playerId || !keys.length || keys.length > 20 || undo.length > 100) throw new Error('Choose the card to unlink.');
  undo.forEach(function (entry) {
    validateSessionDate_(entry.date);
    if (!entry.paymentId) throw new Error('Choose the matches to undo.');
  });
  cloverLive_();
  var changed = 'This changed since the page opened: show the linked cards again.';
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sheet = SpreadsheetApp.getActive().getSheetByName('CloverLinks');
    if (!sheet) throw new Error(changed);
    TABLES.CloverLinks = CLOVER_LINK_HEADERS;
    var rows = rows_('CloverLinks');
    var before = keys.map(function (key) {
      var row = rows.filter(function (entry) { return String(entry.link_key).trim() === key; })[0];
      if (!row || String(row.player_id) !== playerId) throw new Error(changed);
      return row;
    });
    if (undo.length) {
      cloverTable_('CloverMatches', CLOVER_MATCH_HEADERS);
      ensurePrivatePaymentTables_();
      var matches = rows_('CloverMatches');
      undo.forEach(function (entry) {
        var sessionId = 'session-' + entry.date;
        if (!matches.some(function (row) { return String(row.session_id) === sessionId && String(row.payment_id) === entry.paymentId && String(row.player_id) === playerId && row.how !== 'refunded'; })) throw new Error(changed);
      });
    }
    before.map(function (row) { return row.__row; }).sort(function (a, b) { return b - a; }).forEach(function (row) { sheet.deleteRow(row); });
    var now = new Date();
    undo.forEach(function (entry) { cloverHold_('session-' + entry.date, entry.paymentId, null, now); });
    // The private audit log keeps what was unlinked; the public desk log gets only the player's code and the counts.
    appendAudit_('clover_card_unlinked', 'player', playerId, { playerId: playerId, links: keys.length, undone: undo.length,
      before: before.map(function (row) { return { link: cloverLinkLabel_(String(row.link_key).trim()), source: String(row.source || ''), linkedAt: row.updated_at }; }) });
  } finally {
    lock.releaseLock();
  }
  undo.map(function (entry) { return entry.date; }).filter(function (date, index, all) { return all.indexOf(date) === index; })
  .forEach(function (date) { touchDesk_('p', date); });
  return getCloverLinks();
}

function cloverCardLabel_(payment) {
  if (payment.kind === 'venmo') return 'Venmo ' + payment.cardholder;
  return [payment.brand, payment.last4 ? '••' + payment.last4 : ''].filter(Boolean).join(' ');
}

// What the page shows for one payment. google.script.run cannot send null fields, so empty values are ''.
function cloverReportRow_(row) {
  var payment = row.payment;
  var customer = payment.customer;
  return {
    id: payment.id,
    clock: payment.clock,
    amount: payment.amount / 100,
    net: payment.net / 100,
    kind: payment.kind,
    state: row.state,
    card: payment.kind === 'card' || payment.kind === 'venmo' ? cloverCardLabel_(payment) : '',
    // The note sent with a Venmo payment, and the players it names.
    memo: payment.memo || '',
    named: row.named || [],
    // Clover's stand-ins for a missing name ("VISA CARDHOLDER") are not shown as names.
    cardholder: cloverNameKey_(payment.cardholder) ? payment.cardholder : '',
    customer: customer ? [customer.name].concat(customer.phones, customer.emails).filter(Boolean).join(' · ') || 'no name or contact saved' : '',
    reason: row.reason,
    payerId: row.payerId,
    playerIds: row.playerIds,
    note: row.note,
    notePlayerId: row.notePlayerId || '',
    suggestions: row.suggestions,
    likely: row.likely || '',
    likelyWhy: row.likelyWhy || '',
    history: row.history || [],
    payerCovered: !!row.payerCovered,
    likelyAt: row.likelyAt || 0,
    pairs: row.pairs || [],
    notCheckedIn: row.notCheckedIn,
    verdicts: row.verdicts || [],
    // Paid ahead on the site: the fee and name the player picked.
    prepay: payment.prepay || null
  };
}
