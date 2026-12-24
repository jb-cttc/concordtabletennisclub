// Venmo payments (docs/venmo-payments.md). Venmo emails the club account each time someone pays the club's Venmo. The
// desk's one mail reader (MailReader.js) records each such email in the private VenmoPayments tab, with no extra Gmail
// search, and the desk's Venmo section matches them to players with the rules the Clover section uses
// (CloverPayments.js), under its own tabs (VenmoMatches, VenmoLinks) and recording Venmo on the payment button.
//
// A Venmo payment carries the payer's Venmo name and the note they typed. A payment is matched by itself only when:
//   1. the payer's Venmo name is linked to one player (VenmoLinks, learned from a match the organizer made with Remember
//      on, or from an earlier match by name); or
//   2. the payer's name is exactly one player's name or saved alias, or the same last name and a first name, nickname or
//      initial that fits one active player;
// and the amount is that player's fee, or the fees of a payer and the players a 'pays_for' link says they pay for.
// Everything else waits in the section for the organizer, with the note shown and the players it names offered first:
// the desk never matches on the note alone.
//
// Until VENMO_ENABLED is 'true' the section only shows what it would do. It is switched on and off from the section itself
// (setVenmoMatching, with a Review and Confirm step), and each switch is recorded in the desk log.
var VENMO_PAYMENTS_TAB = 'VenmoPayments';
var VENMO_PAYMENT_HEADERS = ['message_id', 'payment_id', 'paid_at', 'kind', 'payer', 'amount', 'memo', 'text', 'created_at'];
var VENMO_ENABLED_KEY_ = 'VENMO_ENABLED';
// Raised whenever the reader learns a new email format: the next desk check reads the last VENMO_CATCH_UP_DAYS_ of Venmo
// email again, so emails it could not read before are picked up. Emails already recorded are skipped.
var VENMO_READER_ = 'CTTC_VENMO_READER';
var VENMO_READER_VERSION_ = '1';
var VENMO_CATCH_UP_DAYS_ = 14;
var VENMO_QUERY_ = 'in:anywhere from:venmo.com';
// Lines that end the note in Venmo's email: its buttons, the transaction details and the footer.
var VENMO_STOP_ = /^(see (the )?transaction|view (the )?(transaction|payment|in|on)|open (in )?venmo|like$|comment$|transaction (id|details)|payment id|date( and amount)?:?$|sent to|paid to|money (credited|available)|completed|payment method|funding source|privacy|help center|download|\u00a9|copyright|this (e-?mail|message)|you('|\u2019)re receiving|you received this|unsubscribe|get the venmo|questions\?|reply|venmo is a service|paypal)/i;
var VENMO_AMOUNT_LINE_ = /^[+\-]?\s*\$\s?[\d,]+(\.\d{1,2})?$/;

var VENMO_SOURCE_ = { key: 'venmo', name: 'Venmo', method: 'venmo', matches: 'VenmoMatches', links: 'VenmoLinks', audit: 'venmo_payment', its: 'Venmo', view: '',
  kinds: ['venmo'], notPaid: 'Not a completed Venmo payment.', account: 'Venmo account', unknown: 'No player has this Venmo name',
  words: { name: 'the name on the Venmo account', initial: 'the initial and last name on the Venmo account', nickname: 'a nickname and the last name on the Venmo account' },
  live: function () { return venmoLive_(); }, find: function (config, date, id) { return venmoPaymentFor_(date, id); } };

function venmoConfig_() {
  return { enabled: PropertiesService.getScriptProperties().getProperty(VENMO_ENABLED_KEY_) === 'true' };
}

function venmoLive_() {
  var config = venmoConfig_();
  if (!config.enabled) throw new Error('Venmo matching is off: turn it on in the Venmo section first.');
  return config;
}

// The plain text of Venmo's email as lines: links, image stand-ins and invisible characters taken out.
function venmoLines_(body) {
  return String(body || '').replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, '').split(/\r?\n/).map(function (line) {
    return line.replace(/<(https?:|mailto:)[^>]*>/gi, ' ').replace(/\[(image|cid):[^\]]*\]/gi, ' ').replace(/\s+/g, ' ').trim();
  }).filter(function (line) { return line && !/^https?:\/\/\S+$/i.test(line); });
}

function venmoDollars_(text) {
  var dollars = Number(String(text || '').replace(/,/g, ''));
  return dollars > 0 && dollars < 10000 ? Math.round(dollars * 100) / 100 : 0;
}

// One Venmo email: { kind: 'paid', payer, amount, memo, payment_id, text } for a payment to the club, { kind:
// 'unreadable', ... } for an email that says someone paid but whose payer or amount cannot be read (the section says so),
// or null for anything else Venmo sends (payments the club made, requests, sign-ins, statements).
function parseVenmoEmail_(from, subject, body) {
  var address = ((String(from || '').match(/<([^>]+)>/) || [null, from])[1] || '').trim().toLowerCase();
  if (!/@([a-z0-9-]+\.)*venmo\.com$/.test(address)) return null;
  subject = String(subject || '').replace(/^\s*(fwd?|fw)\s*:\s*/i, '').replace(/\s+/g, ' ').trim();
  var lines = venmoLines_(body);
  var text = lines.join('\n');
  var payer = '';
  var amount = 0;
  var match = subject.match(/^(.+?) paid (?:you|your) \$\s?([\d,]+(?:\.\d{1,2})?)\b/i);
  if (match) { payer = match[1]; amount = venmoDollars_(match[2]); }
  match = !payer && subject.match(/^you (?:received|got) \$\s?([\d,]+(?:\.\d{1,2})?) from (.+?)\.?$/i);
  if (match) { payer = match[2]; amount = venmoDollars_(match[1]); }
  var says = /\bpaid (you|your)\b/i;
  if (!payer) {
    // A reworded subject: the body's own "X paid you $N".
    var inBody = text.replace(/\n/g, ' ').match(/(?:^|\s)([^\s$][^$\n]{0,60}?) paid (?:you|your)\s+(?:\$\s?([\d,]+(?:\.\d{1,2})?))?/i);
    if (inBody) { payer = inBody[1]; amount = venmoDollars_(inBody[2]); }
    else if (!says.test(subject)) return null;
  }
  payer = normalizeName_(payer);
  if (!amount) {
    var line = lines.filter(function (entry) { return VENMO_AMOUNT_LINE_.test(entry) || /\u00b7\s*\+?\s*\$\s?[\d,]+\.\d\d\s*$/.test(entry); })[0];
    if (line) amount = venmoDollars_((line.match(/\$\s?([\d,]+(?:\.\d{1,2})?)\s*$/) || [])[1]);
  }
  var id = venmoPaymentId_(text);
  if (!payer || !amount || /^you$/i.test(payer)) return { kind: 'unreadable', payer: payer, amount: amount || '', memo: '', payment_id: id, text: text.slice(0, 1000) };
  return { kind: 'paid', payer: payer, amount: amount, memo: venmoMemo_(lines, payer), payment_id: id, text: text.slice(0, 1000) };
}

// Venmo's transaction id: all digits, or digits and letters (both seen in December 2026).
function venmoPaymentId_(text) {
  return (String(text || '').match(/(?:transaction|payment) id\s*[:#]?\s*((?=[0-9a-z]*\d)[0-9a-z]{6,})\b/i) || [])[1] || '';
}

// The note: the lines after "X paid you" (and the amount and date Venmo prints with it), up to the transaction details.
// Venmo's December 2026 email prints the amount over four lines ("$", "5", ".", "00") before the note.
function venmoMemo_(lines, payer) {
  var start = -1;
  for (var i = 0; i < lines.length; i += 1) { if (/\bpaid (you|your)\b/i.test(lines[i])) { start = i; break; } }
  var memo = [];
  var payerKey = linkedNameKey_(payer);
  for (var j = start + 1; j < lines.length && memo.length < 3; j += 1) {
    var line = lines[j];
    if (VENMO_STOP_.test(line)) break;
    if (!memo.length && /^[+\-$.,\d\s]+$/.test(line)) continue;
    if (VENMO_AMOUNT_LINE_.test(line) || /\bpaid (you|your)\b/i.test(line) || /^transfer date and amount/i.test(line) || linkedNameKey_(line) === payerKey) continue;
    if (/^(mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}\b/i.test(line) && /\d{4}|\$|[ap]m\b/i.test(line)) continue;
    if (/^\d{1,2}:\d{2}\s*[ap]m/i.test(line) || /^(private|public|friends)$/i.test(line)) continue;
    memo.push(line);
  }
  return memo.join(' ').slice(0, 300);
}

// The tab, made the first time a Venmo email is recorded.
function venmoTable_() {
  TABLES[VENMO_PAYMENTS_TAB] = VENMO_PAYMENT_HEADERS;
  var spreadsheet = SpreadsheetApp.getActive();
  var sheet = spreadsheet.getSheetByName(VENMO_PAYMENTS_TAB);
  if (sheet) return sheet;
  sheet = spreadsheet.insertSheet(VENMO_PAYMENTS_TAB);
  ensureHeader_(sheet, VENMO_PAYMENT_HEADERS);
  formatTable_(sheet, VENMO_PAYMENT_HEADERS.length);
  return sheet;
}

function venmoRows_() {
  if (!SpreadsheetApp.getActive().getSheetByName(VENMO_PAYMENTS_TAB)) return [];
  TABLES[VENMO_PAYMENTS_TAB] = VENMO_PAYMENT_HEADERS;
  return rows_(VENMO_PAYMENTS_TAB);
}

// Message ids already recorded, and those recorded as unreadable (read again, and kept only once they can be read).
function venmoKnown_() {
  var known = {};
  var unreadable = {};
  venmoRows_().forEach(function (row) { (row.kind === 'unreadable' ? unreadable : known)[String(row.message_id)] = true; });
  return { known: known, unreadable: unreadable };
}

// Called with the script lock held: adds the emails no other run has recorded meanwhile. Returns how many.
function recordVenmoRows_(found) {
  if (!found.length) return 0;
  venmoTable_();
  var recorded = venmoKnown_().known;
  var fresh = found.filter(function (row) { return !recorded[String(row.message_id)] && (recorded[String(row.message_id)] = true); });
  if (fresh.length) appendObjects_(VENMO_PAYMENTS_TAB, fresh);
  return fresh.length;
}

// A row for the tab from one message, or null when Venmo's email is not about a payment to the club.
function venmoRowOf_(message, at, unreadable) {
  var parsed = parseVenmoEmail_(message.getFrom(), message.getSubject(), message.getPlainBody());
  if (!parsed || (parsed.kind === 'unreadable' && unreadable[String(message.getId())])) return null;
  return Object.assign(parsed, { message_id: String(message.getId()), paid_at: new Date(at), created_at: new Date() });
}

// New Venmo email comes in with the desk's one mail reader. The first check after a new reader version reads the last
// VENMO_CATCH_UP_DAYS_ again, once (as Zeffy's does), without the script lock; then the section's check asks the reader to
// read when it has not in the last minute, as the Voice signups do. Never call this while holding the lock.
function syncVenmoPayments_() {
  var properties = PropertiesService.getScriptProperties();
  if (properties.getProperty(VENMO_READER_) === VENMO_READER_VERSION_) return readMailIfStale_(MAIL_FRESH_MS_);
  var lock = LockService.getScriptLock();
  if (lock.hasLock()) return;
  var seen = venmoKnown_();
  var found = [];
  for (var start = 0; ; start += 100) {
    var threads = GmailApp.search(VENMO_QUERY_ + ' newer_than:' + VENMO_CATCH_UP_DAYS_ + 'd', start, 100);
    threads.forEach(function (thread) {
      thread.getMessages().forEach(function (message) {
        if (seen.known[String(message.getId())]) return;
        var row = venmoRowOf_(message, message.getDate().getTime(), seen.unreadable);
        if (row) found.push(row);
      });
    });
    if (threads.length < 100) break;
  }
  if (!lock.tryLock(10000)) return;
  try {
    if (recordVenmoRows_(found)) touchDesk_('p');
    properties.setProperty(VENMO_READER_, VENMO_READER_VERSION_);
  } finally {
    lock.releaseLock();
  }
}

// A recorded payment's note, read again from the email text kept with it, so a reader that learns a layout corrects the
// notes it recorded before, without rewriting the tab. The id is never read again: matches are recorded under it.
function venmoRowMemo_(row, payer) {
  var text = String(row.text || '');
  return text ? venmoMemo_(text.split('\n'), payer) : String(row.memo || '');
}

// The payment as the matching rules see it (cloverPayment_'s shape). The Venmo name is its link key: once the organizer
// matches it with Remember on, that name's next payment matches by itself.
function venmoPayment_(row, timeZone) {
  var time = new Date(row.paid_at).getTime() || 0;
  var cents = Math.round((Number(row.amount) || 0) * 100);
  var payer = normalizeName_(row.payer);
  var key = cloverNameKey_(payer);
  return {
    id: 'venmo-' + (String(row.payment_id || '') || String(row.message_id || '')),
    time: time,
    date: Utilities.formatDate(new Date(time), timeZone, 'yyyy-MM-dd'),
    clock: Utilities.formatDate(new Date(time), timeZone, 'h:mm a'),
    amount: cents,
    refunded: 0,
    net: cents,
    state: 'paid',
    kind: 'venmo',
    brand: '',
    first6: '',
    last4: '',
    cardholder: payer,
    customer: null,
    prepay: null,
    memo: venmoRowMemo_(row, payer),
    linkKeys: key ? ['venmo:' + key] : []
  };
}

// The date's Venmo payments, oldest first, each once, and how many Venmo emails that day could not be read.
function venmoDay_(sessionDate) {
  var zone = Session.getScriptTimeZone();
  var payments = [];
  var seen = {};
  var unreadable = 0;
  var rows = venmoRows_();
  // An email a newer reader could read is counted once, as the payment.
  var readable = {};
  rows.forEach(function (row) { if (row.kind === 'paid') readable[String(row.message_id)] = true; });
  rows.forEach(function (row) {
    var at = new Date(row.paid_at).getTime();
    if (!at || Utilities.formatDate(new Date(at), zone, 'yyyy-MM-dd') !== sessionDate) return;
    if (row.kind === 'unreadable') { if (!readable[String(row.message_id)]) unreadable += 1; return; }
    if (row.kind !== 'paid') return;
    var payment = venmoPayment_(row, zone);
    if (!payment.net || seen[payment.id]) return;
    seen[payment.id] = true;
    payments.push(payment);
  });
  return { payments: payments.sort(function (left, right) { return left.time - right.time; }), unreadable: unreadable };
}

function venmoPaymentFor_(sessionDate, paymentId) {
  var payments = venmoDay_(sessionDate).payments;
  var payment = payments.filter(function (entry) { return entry.id === paymentId; })[0];
  if (!payment) throw new Error('Venmo has no such payment on this date.');
  return { payment: payment, payments: payments };
}

// The Venmo section's check for the open night: reads new Venmo email when tonight (or last night) is open, then matches
// and, when switched on, records, as getCloverDesk does.
function getVenmoDesk(sessionDate) {
  validateSessionDate_(sessionDate);
  if (cloverRecent_(sessionDate)) {
    try { syncVenmoPayments_(); } catch (error) { console.warn('Venmo email not read: ' + error); }
  }
  var day = venmoDay_(sessionDate);
  var config = venmoConfig_();
  // No Venmo payment that day: nothing to match, so the night's tabs are not read.
  if (!day.payments.length) {
    return { connected: true, enabled: config.enabled, date: sessionDate, checkedAt: Date.now(), items: [], names: {}, fees: {}, onNight: [], usualCard: [], payersOf: {}, pageUrl: '', unreadable: day.unreadable };
  }
  var state = cloverDeskState_(sessionDate, day.payments, config, VENMO_SOURCE_);
  state.unreadable = day.unreadable;
  return state;
}

function matchVenmoPayment(sessionDate, paymentId, playerIds, remember, payerId) {
  return venmoDeskAfter_(sessionDate, paymentMatch_(VENMO_SOURCE_, sessionDate, paymentId, playerIds, remember, payerId));
}

function unmatchVenmoPayment(sessionDate, paymentId) {
  return venmoDeskAfter_(sessionDate, paymentUnmatch_(VENMO_SOURCE_, sessionDate, paymentId));
}

function setAsideVenmoPayment(sessionDate, paymentId) {
  return venmoDeskAfter_(sessionDate, paymentSetAside_(VENMO_SOURCE_, sessionDate, paymentId));
}

function venmoDeskAfter_(sessionDate, state) {
  state.unreadable = venmoDay_(sessionDate).unreadable;
  return state;
}

// The section's switch, after the organizer confirms: on, matches are recorded as Venmo (by themselves when the desk is
// sure, by hand otherwise); off, the section goes back to showing what it would do. Recorded in the desk log.
function setVenmoMatching(on, sessionDate) {
  validateSessionDate_(sessionDate);
  if (typeof on !== 'boolean') throw new Error('Choose on or off.');
  var properties = PropertiesService.getScriptProperties();
  var was = properties.getProperty(VENMO_ENABLED_KEY_) === 'true';
  if (was !== on) {
    properties.setProperty(VENMO_ENABLED_KEY_, on ? 'true' : 'false');
    appendAudit_(on ? 'venmo_matching_on' : 'venmo_matching_off', 'database', VENMO_ENABLED_KEY_, { before: was, after: on });
  }
  return getVenmoDesk(sessionDate);
}
