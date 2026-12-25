// Pay ahead for tonight by card (docs/turnout-flow.md, section 7). The site's pay page (pay.js) sends who is paying, as
// they picked their name from the club's published player list or typed it as new, which fee they chose, and the date
// and amount the player saw. This file checks all of it, works out the price itself from the desk's fee rules, and asks
// Clover's Hosted Checkout for a checkout page; the answer is only that page's address. The player pays on Clover's own
// page, so no card number ever reaches the site or Google, and the desk's Clover reader (apps-script/CloverPayments.js)
// matches the payment to the player by the name on the checkout's one line (cloverPrepayOf_) and the amount.
//
// Script properties (set by the owner in the app's Project Settings, never in the repository): CLOVER_CHECKOUT_TOKEN, the
// Clover Ecommerce private token made for Hosted checkout, and CLOVER_MERCHANT_ID. The app also keeps, for tonight only, one
// counter, PREPAY_COUNT_<date>, for the daily cap, and PREPAY_PAID_<date>, the names whose checkouts were paid, so they
// count on the Tonight page before the desk opens (paidAhead_ in Code.js).
//
// Nothing here says whether a name is in the desk's directory or what a player's status is: the page is public, so a
// typed name is never looked up, and a wrong fee is left to the desk, where the payment waits for the organizer.

// The desk's fees (apps-script/NightFees.js NIGHT_FEES and SPECIAL_NIGHTS); check-turnout-app.cjs checks they match.
var PREPAY_FEES = { junior: 5, member: 10, visitor: 15, intro: 10 };
var PREPAY_SPECIAL_NIGHTS = [{ from: '2026-12-25', to: '2026-12-25', weekdays: [5], fee: 0, icon: '🎄', greeting: 'Merry Christmas!' }, { from: '2026-11-13', to: '2026-12-31', weekdays: [5, 6], fee: 5 }];
var PREPAY_KINDS = { member: 'Member', visitor: 'Visitor', intro: 'First visit', junior: 'Under 18' };
// Paying ahead closes at 8:30 PM on a round robin day (executive committee, November 2026), or when the night ends if
// that is sooner (Saturday's ends at 6 PM).
var PREPAY_CLOSES = 20 * 60 + 30;
// Fridays have open play and coaching, no round robin (index.html), so CTTCTurnout has no Friday night; paying ahead
// works then too, the same way and until the same 8:30 PM (open play is free after 9). pay.js OPEN_PLAY_DAYS is the same.
var PREPAY_OPEN_PLAY_DAYS = [5];
// At most this many checkouts a day, with a warning in the log first: each one is a call to Clover from the club's
// shared Google allowance (docs/google-limits.md), and a public page can be pressed by anyone.
var PREPAY_DAILY_CAP = 150;
var PREPAY_WARN_AT = 120;
var PREPAY_COUNT_PREFIX = 'PREPAY_COUNT_';
var PREPAY_PAID_PREFIX = 'PREPAY_PAID_';
// A checkout's name is kept this long under its random reference, waiting for Clover to send the player back paid.
var PREPAY_REF_SECONDS = 3 * 3600;
var PREPAY_CLOVER = 'https://api.clover.com/invoicingcheckoutservice/v1/checkouts';
var PREPAY_SORRY = {
  invalid: 'Something on the page was missing. Reload the page and try again.',
  closed: 'Paying ahead works on round robin days and Fridays until 8:30 PM. You can pay at the desk.',
  free: 'Everyone plays free today, so there is nothing to pay. Just check in at the desk.',
  changed: 'This page is out of date. Reload it and try again.',
  busy: 'Paying ahead is not available right now. You can pay at the desk.',
  unavailable: 'Card payment is not available right now. You can pay at the desk.'
};

// The page's request: {prepay, name, kind, date, amount}. Answers {ok: true, href, amount} or {ok: false, reason, error}.
function prepay_(params, now) {
  var name = prepayName_(params.name);
  var kind = String(params.kind || '');
  if (!name || !PREPAY_KINDS[kind] || !/^\d{4}-\d{2}-\d{2}$/.test(String(params.date || ''))) return prepayNo_('invalid');
  var clock = {
    date: Utilities.formatDate(now, TZ, 'yyyy-MM-dd'),
    minutes: Number(Utilities.formatDate(now, TZ, 'H')) * 60 + Number(Utilities.formatDate(now, TZ, 'm'))
  };
  if (String(params.date) !== clock.date) return prepayNo_('changed');
  if (!prepayOpen_(clock)) return prepayNo_('closed');
  var dollars = prepayFee_(kind, clock.date);
  // A night free for everyone: a page left open from before never starts a payment.
  if (dollars === 0) return prepayNo_('free');
  if (String(params.amount) !== String(dollars)) return prepayNo_('changed', dollars);

  var properties = PropertiesService.getScriptProperties();
  var token = String(properties.getProperty('CLOVER_CHECKOUT_TOKEN') || '').trim();
  var merchant = String(properties.getProperty('CLOVER_MERCHANT_ID') || '').trim();
  if (!token || !/^[A-Za-z0-9]{6,32}$/.test(merchant)) {
    logOnce_('prepay:setup', LOG_FAILURE_SECONDS, 'error', 'prepay_not_set_up', clock.date, '', 'Set CLOVER_CHECKOUT_TOKEN and CLOVER_MERCHANT_ID in the turnout app\'s Script Properties.');
    return prepayNo_('unavailable');
  }
  var count = prepayCount_(clock.date);
  if (!count) {
    logOnce_('prepay:cap:' + clock.date, LOG_REPEAT_SECONDS, 'error', 'prepay_cap_reached', clock.date, '', 'cap=' + PREPAY_DAILY_CAP);
    return prepayNo_('busy');
  }
  if (count === PREPAY_WARN_AT) log_('warn', 'prepay_cap_near', clock.date, '', 'count=' + count + ' cap=' + PREPAY_DAILY_CAP);

  var ref = 'P' + code_(CTTCTurnout.nameKey(name));
  var paidRef = Utilities.getUuid().replace(/-/g, '');
  var reply;
  var asked = Date.now();
  try {
    reply = prepayAsk_(token, merchant, prepayCheckout_(name, kind, clock.date, dollars, paidRef));
    // Refused as asked (not the token, not too many): once more with the name, as the checkouts of November 23 had it.
    if (reply.code === 400 || reply.code === 404 || reply.code === 422) {
      log_('warn', 'prepay_name_sent', clock.date, ref, 'HTTP ' + reply.code + ' ' + reply.message);
      reply = prepayAsk_(token, merchant, prepayCheckout_(name, kind, clock.date, dollars, paidRef, true));
    }
  } catch (error) {
    log_('error', 'prepay_failed', clock.date, ref, clean_(error && error.message || error));
    return prepayNo_('unavailable');
  }
  var href = reply.href;
  if (reply.code < 200 || reply.code >= 300 || !/^https:\/\/([a-z0-9-]+\.)*clover\.com\//i.test(href)) {
    log_('error', 'prepay_failed', clock.date, ref, 'HTTP ' + reply.code + ' ' + reply.message);
    return prepayNo_('unavailable');
  }
  try {
    CacheService.getScriptCache().put('prepay-ref:' + paidRef, JSON.stringify({ date: clock.date, key: CTTCTurnout.nameKey(name) }), PREPAY_REF_SECONDS);
  } catch (error) { /* the payment still works; it counts on the Tonight page once the desk adds the player */ }
  log_('step', 'prepay_started', clock.date, ref, 'kind=' + kind + ' amount=$' + dollars + ' count=' + count + ' ms=' + (Date.now() - asked));
  return { ok: true, href: href, amount: dollars };
}

// Asks Clover for one checkout page: {code, href, message}.
function prepayAsk_(token, merchant, checkout) {
  var response = UrlFetchApp.fetch(PREPAY_CLOVER, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token, 'X-Clover-Merchant-Id': merchant },
    payload: JSON.stringify(checkout),
    muteHttpExceptions: true
  });
  var answer = {};
  try { answer = JSON.parse(response.getContentText()) || {}; } catch (error) { answer = {}; }
  return { code: response.getResponseCode(), href: String(answer.href || ''), message: clean_(answer.message || answer.error && answer.error.message || '') };
}

// The pay page, when Clover sends the player back paid (?paid=<date>&ref=<reference>): {prepaid, ref}. Only the app and
// Clover's paid address hold the reference, so a page someone types up counts nobody. Answers {ok, counted}, never a name.
// Counted before the round robin's sign-up closes; an open play Friday has no Tonight page to count on. A reload counts once.
function prepaid_(params, now) {
  var ref = String(params.ref || '');
  var no = { ok: true, counted: false };
  if (!/^[0-9a-f]{32}$/.test(ref)) return no;
  var cache = CacheService.getScriptCache();
  var kept = null;
  try { kept = JSON.parse(cache.get('prepay-ref:' + ref) || 'null'); } catch (error) { kept = null; }
  var clock = {
    date: Utilities.formatDate(now, TZ, 'yyyy-MM-dd'),
    minutes: Number(Utilities.formatDate(now, TZ, 'H')) * 60 + Number(Utilities.formatDate(now, TZ, 'm'))
  };
  var hours = CTTCTurnout.night(clock.date);
  // Paid: the last line of a checkout that worked, once (PrepayWatch.js on the desk reads it too).
  if (kept && kept.key && kept.date === clock.date) logOnce_('prepay-paid:' + ref, LOG_REPEAT_SECONDS, 'step', 'prepay_paid', clock.date, 'P' + code_(kept.key), '');
  if (!kept || !kept.key || kept.date !== clock.date || !hours || clock.minutes >= hours.closes) return no;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return no;
  try {
    var paid = prepayPaid_(clock.date);
    if (paid.indexOf(kept.key) < 0) {
      var properties = PropertiesService.getScriptProperties();
      properties.setProperty(PREPAY_PAID_PREFIX + clock.date, JSON.stringify(paid.concat(kept.key)));
      Object.keys(properties.getProperties()).forEach(function (name) {
        if (name.indexOf(PREPAY_PAID_PREFIX) === 0 && name !== PREPAY_PAID_PREFIX + clock.date) properties.deleteProperty(name);
      });
      // The next look at the Tonight page works the counts out again.
      cache.remove('turnout');
    }
  } finally {
    lock.releaseLock();
  }
  return { ok: true, counted: true };
}

// The name keys whose card checkouts for date were paid.
function prepayPaid_(date) {
  try {
    var keys = JSON.parse(PropertiesService.getScriptProperties().getProperty(PREPAY_PAID_PREFIX + date) || '[]');
    return Array.isArray(keys) ? keys.map(String) : [];
  } catch (error) {
    return [];
  }
}

function prepayNo_(reason, amount) {
  var answer = { ok: false, reason: reason, error: PREPAY_SORRY[reason] };
  if (amount !== undefined) {
    answer.amount = amount;
    answer.error = 'Tonight\'s price is $' + amount + '. Reload the page and try again.';
  }
  return answer;
}

// A name as the player picked or typed it: 2 to 60 characters with a letter, no digits, no @ or markup.
function prepayName_(value) {
  var name = String(value || '').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 60 || /[0-9@<>{}\[\]\\\/"|=]/.test(name) || !/[A-Za-zÀ-ɏ]/.test(name)) return '';
  return name;
}

// Open on a round robin day or a Friday the gym is not closed, until 8:30 PM or the round robin's end.
function prepayOpen_(clock) {
  var closures = siteJson_('/data/closures.json');
  if (prepayOpenPlay_(clock.date)) return ((closures && closures.days) || {})[clock.date] !== 'full' && clock.minutes < PREPAY_CLOSES;
  var night = CTTCTurnout.sessionNight(clock, closures);
  return !!night && night.date === clock.date && clock.minutes < PREPAY_CLOSES;
}

// Whether date ('YYYY-MM-DD') is an open play night (PREPAY_OPEN_PLAY_DAYS) rather than a round robin.
function prepayOpenPlay_(date) {
  return PREPAY_OPEN_PLAY_DAYS.indexOf(new Date(date + 'T12:00:00Z').getUTCDay()) >= 0;
}

function prepayFee_(kind, date) {
  var weekday = new Date(date + 'T12:00:00Z').getUTCDay();
  var special = PREPAY_SPECIAL_NIGHTS.filter(function (night) {
    return date >= night.from && date <= night.to && night.weekdays.indexOf(weekday) >= 0;
  })[0];
  return special ? special.fee : PREPAY_FEES[kind];
}

// What Clover is asked for: one line with the night ('CTTC round robin, Mon Nov 23', or 'CTTC open play, Fri Nov 27'),
// the fee and the name picked, which is what the desk matches on.
// The customer is there but empty. Clover's page locks a customer name it is given, and the name the desk knows a player
// by can differ from the name on their card, so the player fills in their own details on Clover's page. With no customer at
// all Clover refuses the checkout ("Customer can't be null"): that is why none worked from November 28 to December 21, 2026.
// named: the name after all, for when Clover refuses an empty customer.
function prepayCheckout_(name, kind, date, dollars, ref, named) {
  var parts = name.split(' ');
  var noon = new Date(date + 'T12:00:00Z');
  var day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][noon.getUTCDay()] + ' ' +
    ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][noon.getUTCMonth()] + ' ' + noon.getUTCDate();
  return {
    customer: !named ? {} : parts.length > 1 ? { firstName: parts[0], lastName: parts.slice(1).join(' ') } : { firstName: name },
    shoppingCart: { lineItems: [{ name: (prepayOpenPlay_(date) ? 'CTTC open play, ' : 'CTTC round robin, ') + day, price: dollars * 100, unitQty: 1, note: PREPAY_KINDS[kind] + ': ' + name }] },
    redirectUrls: { success: SITE + '/pay.html?paid=' + date + (ref ? '&ref=' + ref : ''), failure: SITE + '/pay.html?prepay=failed', cancel: SITE + '/pay.html?prepay=cancelled' }
  };
}

// Counts tonight's checkout and answers its number, or 0 once the cap is reached. Earlier days' counters are removed.
function prepayCount_(date) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return 0;
  try {
    var properties = PropertiesService.getScriptProperties();
    var key = PREPAY_COUNT_PREFIX + date;
    var count = Number(properties.getProperty(key) || 0) + 1;
    if (count > PREPAY_DAILY_CAP) return 0;
    properties.setProperty(key, String(count));
    Object.keys(properties.getProperties()).forEach(function (name) {
      if (name.indexOf(PREPAY_COUNT_PREFIX) === 0 && name !== key) properties.deleteProperty(name);
    });
    return count;
  } finally {
    lock.releaseLock();
  }
}
