// Which nights the gym is closed, for the coaching app. The club site keeps the one list (data/closures.json: the home page,
// the volunteer app, the Tonight page and the automatic text answers read it), and the coaching app may not reach the web, but
// it reads this Sheet. So the desk copies the closed nights here, as it does the coaches (CoachList.js): the hidden GymClosures
// tab, a 'closed_date' heading and one date a row. Only a full closure counts: a night with fewer tables or a holiday the gym
// is open keeps its lessons. The coaching app then offers and books nothing on those dates, and cancels and tells everyone with
// a lesson on one (coaching-app/Code.js closedNights_).
var GYM_CLOSURES_URL_ = 'https://concordtabletennisclub.com/data/closures.json';
var GYM_CLOSURES_TAB_ = 'GymClosures';
var GYM_CLOSURES_HEADER_ = 'closed_date';
// One read of the site an hour at most: 24 web requests a day (docs/google-limits.md).
var GYM_CLOSURES_EVERY_SECONDS_ = 3600;

// Run by the mail job after each read. A quiet run is one cache read. Returns null when not due, else what it did. Never
// throws: if the site or the file cannot be read, the tab keeps the last list it had.
function publishGymClosures_() {
  var cache = CacheService.getScriptCache();
  if (cache.get('gym-closures-checked')) return null;
  cache.put('gym-closures-checked', '1', GYM_CLOSURES_EVERY_SECONDS_);
  try {
    var response = UrlFetchApp.fetch(GYM_CLOSURES_URL_, { muteHttpExceptions: true });
    if (response.getResponseCode() !== 200) return { skipped: 'site returned ' + response.getResponseCode() };
    var dates = closedGymDates_(JSON.parse(response.getContentText()));
    if (!dates) return { skipped: 'closures file unreadable' };
    var spreadsheet = SpreadsheetApp.getActive();
    var sheet = spreadsheet.getSheetByName(GYM_CLOSURES_TAB_);
    var lines = [GYM_CLOSURES_HEADER_].concat(dates);
    var current = sheet && sheet.getLastRow() >= 1 ? sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues().map(function (line) { return String(line[0]); }) : [];
    if (current.join('\n') === lines.join('\n')) return { unchanged: dates.length };
    if (!sheet) {
      sheet = spreadsheet.insertSheet(GYM_CLOSURES_TAB_);
      sheet.hideSheet();
    }
    sheet.clearContents();
    sheet.getRange(1, 1, lines.length, 1).setNumberFormat('@').setValues(lines.map(function (line) { return [line]; }));
    deskLog_('step', 'gym_closures_changed', '', '', 'closed: ' + (dates.join(', ') || 'none'));
    return { changed: dates.length };
  } catch (error) {
    console.warn('Gym closures not updated: ' + error);
    return { skipped: 'error' };
  }
}

// The dates listed as closed, in order, or null when the file does not look right (a broken file must never reopen a closed
// night, or close one).
function closedGymDates_(data) {
  var days = data && data.days;
  if (!days || typeof days !== 'object' || Array.isArray(days)) return null;
  return Object.keys(days).filter(function (date) { return /^\d{4}-\d{2}-\d{2}$/.test(date) && days[date] === 'full'; }).sort();
}
