// How many times each page of the club site is opened in a day, and nothing about who: to see which pages people use, so the
// site can be improved. The page (navtoggle.js) sends its own name, once per opening, without cookies, a referrer or
// anything else. Google hands this app no address or device, and nothing here asks for one. What is kept is one number per
// page per day, in the desk Sheet's Site Visits tab: no visitor, no time of day, no order of pages.
//
// Today's numbers wait in one script property; the first opening of the next day writes them to the tab and starts again.
// Cost: docs/google-limits.md.
var VISIT_TAB = 'Site Visits';
var VISIT_HEADERS = ['date', 'page', 'opened'];
var VISIT_KEY = 'SITE_VISITS';
// The pages counted (navtoggle.js sends each its name; a page marked data-uncounted sends none); check-turnout-app.cjs checks the list against the site's files.
var VISIT_PAGES = ['about', 'coaching', 'contact', 'firstvisit', 'halloffame', 'index', 'leaderboard', 'membership', 'pictures', 'player',
  'roundrobins', 'rules', 'storyboard', 'text', 'tonight'];
// A public address can be called by anyone: past this many a day nothing more is counted, and the log says so.
var VISIT_DAILY_CAP = 5000;

// The page's request, its name as the body. The answer is the same whatever came in.
function doPost(event) {
  try {
    visit_(String(event && event.postData && event.postData.contents || ''), new Date());
  } catch (error) {
    logOnce_('visits-failed', LOG_REPEAT_SECONDS, 'warn', 'visits_failed', '', '', clean_(error && error.message || error));
  }
  return ContentService.createTextOutput('ok');
}

function visit_(page, now) {
  if (VISIT_PAGES.indexOf(page) < 0) return false;
  var lock = LockService.getScriptLock();
  // Busy: one opening goes uncounted rather than anything waiting on it.
  if (!lock.tryLock(3000)) return false;
  try {
    var properties = PropertiesService.getScriptProperties();
    var date = Utilities.formatDate(now, TZ, 'yyyy-MM-dd');
    var today = null;
    try { today = JSON.parse(properties.getProperty(VISIT_KEY) || 'null'); } catch (error) { today = null; }
    if (!today || today.date !== date) {
      if (today && today.date < date) keepVisits_(today);
      today = { date: date, total: 0, pages: {} };
    }
    if (today.total >= VISIT_DAILY_CAP) {
      logOnce_('visits-cap:' + date, 86400, 'warn', 'visits_cap_reached', date, '', 'cap=' + VISIT_DAILY_CAP);
      return false;
    }
    today.total += 1;
    today.pages[page] = (today.pages[page] || 0) + 1;
    properties.setProperty(VISIT_KEY, JSON.stringify(today));
    return true;
  } finally {
    lock.releaseLock();
  }
}

// A finished day: one row a page, and one line in the log. A day that cannot be written is dropped, never the visits after it.
function keepVisits_(day) {
  try {
    var book = desk_();
    var sheet = book.getSheetByName(VISIT_TAB);
    if (!sheet) {
      sheet = book.insertSheet(VISIT_TAB);
      sheet.getRange(1, 1, 1, VISIT_HEADERS.length).setValues([VISIT_HEADERS]).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
    var rows = Object.keys(day.pages).sort().map(function (page) { return ["'" + day.date, page, day.pages[page]]; });
    if (rows.length) sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, VISIT_HEADERS.length).setValues(rows);
    log_('step', 'site_visits_day', day.date, '', 'opened=' + day.total + ' pages=' + rows.length);
  } catch (error) {
    log_('warn', 'visits_failed', day.date, '', clean_(error && error.message || error));
  }
}
