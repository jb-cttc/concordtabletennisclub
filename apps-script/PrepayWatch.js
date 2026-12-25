// Watches paying ahead by card (turnout-app/Prepay.js, a public app that may not send email). It writes what happened to the
// CTTC Turnout Logs tab in this Sheet; from November 28 to December 21, 2026 every checkout failed there and nobody was
// told. So the desk's mail reader looks at the new lines, inside a run it makes anyway (no timer of its own):
//   a checkout failed: an error in the desk log, a notice in the desk's Cashless payments, and one email to the club
//   account a day while it lasts;
//   a checkout worked after that: a line in the desk log and one email saying so.
// Nothing here names a player: the log has only codes. Cost: docs/google-limits.md.
var PREPAY_WATCH_KEY_ = 'CTTC_PREPAY_WATCH';
var PREPAY_WATCH_SECONDS_ = 600;
var PREPAY_WATCH_ROWS_ = 80;
var PREPAY_TELL_AGAIN_MS_ = 20 * 3600000;
var PREPAY_LOG_TAB_ = 'CTTC Turnout Logs';
var PREPAY_BROKEN_ = ['prepay_failed', 'prepay_not_set_up', 'prepay_cap_reached'];
var PREPAY_WORKED_ = ['prepay_started', 'prepay_paid'];

function prepayWatchState_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(PREPAY_WATCH_KEY_) || 'null') || null; } catch (error) { return null; }
}

// At most every 10 minutes. Never fails the mail reader: a problem here is a warning in the desk log at most once a day.
function prepayWatch_(now) {
  var cache = CacheService.getScriptCache();
  try {
    if (cache.get('prepay-watch')) return null;
    cache.put('prepay-watch', '1', PREPAY_WATCH_SECONDS_);
    return prepayLook_(now);
  } catch (error) {
    if (!cache.get('prepay-watch-failed')) {
      cache.put('prepay-watch-failed', '1', 21600);
      deskLog_('warn', 'prepay_watch_problem', '', '', cleanDeskText_(error && error.message || error));
    }
    return null;
  }
}

function prepayLook_(now) {
  var state = prepayWatchState_();
  var sheet = SpreadsheetApp.getActive().getSheetByName(PREPAY_LOG_TAB_);
  var last = sheet ? sheet.getLastRow() : 0;
  var rows = last < 2 ? [] : sheet.getRange(Math.max(2, last - PREPAY_WATCH_ROWS_ + 1), 1, Math.min(PREPAY_WATCH_ROWS_, last - 1), 6).getValues().map(function (row) {
    return { at: String(row[0]), what: String(row[2]), date: String(row[3]), ref: String(row[4]), detail: String(row[5]) };
  }).filter(function (row) { return PREPAY_BROKEN_.indexOf(row.what) >= 0 || PREPAY_WORKED_.indexOf(row.what) >= 0; });
  // The first look only notes where the log is now: what failed before this was built is known.
  if (!state) {
    savePrepayWatch_({ seen: rows.length ? rows[rows.length - 1].at : new Date(now.getTime()).toISOString() });
    return null;
  }
  var news = rows.filter(function (row) { return row.at > state.seen; });
  if (!news.length) return null;
  news.forEach(function (row) {
    if (PREPAY_WORKED_.indexOf(row.what) >= 0) { if (state.failing) state.worked = row.at; state.failing = null; return; }
    state.worked = '';
    // Counted per night, for the desk's notice.
    var failing = state.failing && state.failing.date === row.date ? state.failing : { date: row.date, since: state.failing ? state.failing.since : row.at, tries: 0, refs: [] };
    failing.tries += 1;
    if (row.ref && failing.refs.indexOf(row.ref) < 0) failing.refs.push(row.ref);
    failing.reason = cleanDeskText_(row.what === 'prepay_failed' ? row.detail : row.what === 'prepay_cap_reached' ? 'today\u2019s limit of checkouts was reached' : 'the app\u2019s Clover settings are missing');
    state.failing = failing;
  });
  state.seen = news[news.length - 1].at;
  var result = {};
  if (state.failing) {
    result.failed = state.failing.tries;
    appendAudit_('prepay_alert_failed', 'database', 'prepay', { sessionDate: state.failing.date, message: 'Paying ahead by card: ' + state.failing.reason, tries: state.failing.tries, people: state.failing.refs.length });
    if (!state.toldAt || now.getTime() - state.toldAt >= PREPAY_TELL_AGAIN_MS_) {
      if (prepayEmail_('Pay ahead by card is not working', [
        'Players who try to pay ahead by card on the site cannot reach Clover\u2019s checkout page.',
        'Tried so far on ' + state.failing.date + ': ' + state.failing.tries + (state.failing.tries === 1 ? ' time' : ' times') + (state.failing.refs.length ? ', by ' + state.failing.refs.length + (state.failing.refs.length === 1 ? ' person' : ' people') : '') + '.',
        'What Clover answered: ' + state.failing.reason,
        'Nobody was charged. The page tells them: \u201cYou can pay at the desk.\u201d Take their payment at the desk as usual.',
        'Forward this email to whoever looks after the club\u2019s code. Another email follows when a checkout works again.'
      ])) state.toldAt = now.getTime();
    }
  } else if (state.worked) {
    result.worked = true;
    appendAudit_('prepay_working_again', 'database', 'prepay', {});
    if (state.toldAt) prepayEmail_('Pay ahead by card works again', ['A checkout opened as it should, so paying ahead by card on the site works again. There is nothing to do.']);
    state.toldAt = 0;
    state.worked = '';
  }
  savePrepayWatch_(state);
  return result;
}

function savePrepayWatch_(state) {
  PropertiesService.getScriptProperties().setProperty(PREPAY_WATCH_KEY_, JSON.stringify(state));
}

// To the club account itself, through Gmail (the desk already may use it, so no new permission): at most one a day, and
// one when it works again. Says true once sent.
function prepayEmail_(subject, lines) {
  try {
    GmailApp.sendEmail(Session.getEffectiveUser().getEmail(), '[CTTC desk] ' + subject, lines.join('\n\n') + '\n\nSent by the club desk.', { name: 'CTTC desk' });
    return true;
  } catch (error) {
    safeAudit_('prepay_email_failed', 'database', 'prepay', { message: error && error.message || String(error) });
    return false;
  }
}

// For the desk's Cashless payments (getCloverDesk): how many tries failed for this night, or null.
function prepayTrouble_(sessionDate) {
  var state = prepayWatchState_();
  return state && state.failing && state.failing.date === sessionDate ? { tries: state.failing.tries, people: state.failing.refs.length } : null;
}
