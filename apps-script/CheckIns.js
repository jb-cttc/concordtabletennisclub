// The CheckIns tab: when each player was signed in at the desk, to the second, and how (the page's check-in list in
// Index.html). The night's saves say who played, but not when they arrived: a save rewrites the whole night, a few seconds
// or, offline, many minutes later. One row per click: in or out, the round robin, the Equalizer or open play, and where
// the organizer clicked (their text, their payment, the volunteer list, the directory, or as a new player).
//
// The page sends a batch about 45 seconds after the first click, apart from the saves, so a check-in can never slow down or
// fail a save. A batch whose answer was lost comes again with the same ids and is written once. It waits on the document
// lock, not the script lock score saves use. The desk log gets one line per batch, with counts only; the rows stay in this
// private Sheet, and the public Club Night Guide shows totals by time of night (scripts/build-activity.js).
var CHECK_IN_HEADERS = ['id', 'session_date', 'player_id', 'action', 'event', 'how', 'at', 'recorded_at'];
var CHECK_IN_EVENTS = ['rr', 'equalizer', 'open'];
var CHECK_IN_HOW = ['directory', 'text', 'payment', 'volunteer', 'new player'];
// A batch sent again is looked for among this many of the latest rows.
var CHECK_IN_LOOK_BACK = 400;

function ensureCheckInsTable_() {
  TABLES.CheckIns = CHECK_IN_HEADERS;
  var spreadsheet = SpreadsheetApp.getActive();
  var sheet = spreadsheet.getSheetByName('CheckIns');
  if (sheet) return sheet;
  sheet = spreadsheet.insertSheet('CheckIns');
  ensureHeader_(sheet, CHECK_IN_HEADERS);
  formatTable_(sheet, CHECK_IN_HEADERS.length);
  return sheet;
}

// entries: [{ id, date, playerId, action: 'in'|'out', event, how, at }], times in ms on the page's clock; sentAt: that
// clock when the batch left. A laptop whose clock is wrong is put right by the difference to Google's.
function logCheckIns(entries, sentAt) {
  var now = Date.now();
  var ahead = Number(sentAt) > 0 ? now - Number(sentAt) : 0;
  if (Math.abs(ahead) < 15000) ahead = 0;
  var clean = (Array.isArray(entries) ? entries : []).slice(0, 200).filter(function (entry) {
    return entry && /^[a-z0-9]{6,40}$/.test(String(entry.id)) && /^\d{4}-\d{2}-\d{2}$/.test(String(entry.date)) && /^[\w-]{1,60}$/.test(String(entry.playerId)) &&
      (entry.action === 'in' || entry.action === 'out') && CHECK_IN_EVENTS.indexOf(entry.event) >= 0 && Number(entry.at) > 0;
  });
  if (!clean.length) return true;
  var lock = LockService.getDocumentLock() || LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('The check-in list is busy. It is sent again.');
  var fresh;
  try {
    var sheet = ensureCheckInsTable_();
    var last = sheet.getLastRow();
    var from = Math.max(2, last - CHECK_IN_LOOK_BACK + 1);
    var known = {};
    if (last >= from) sheet.getRange(from, 1, last - from + 1, 1).getValues().forEach(function (row) { known[String(row[0])] = true; });
    fresh = clean.filter(function (entry) { if (known[entry.id]) return false; known[entry.id] = true; return true; });
    appendObjects_('CheckIns', fresh.map(function (entry) {
      return {
        id: String(entry.id), session_date: String(entry.date), player_id: String(entry.playerId), action: entry.action, event: entry.event,
        how: CHECK_IN_HOW.indexOf(entry.how) >= 0 ? entry.how : 'directory',
        at: new Date(Math.min(now, Number(entry.at) + ahead)), recorded_at: new Date(now)
      };
    }));
  } finally {
    lock.releaseLock();
  }
  checkInLines_(fresh, now, ahead);
  return true;
}

// One line per night in the batch: how many in and out, how they were signed in, how long the oldest waited to be sent
// (minutes means the laptop was offline), and how far its clock was off.
function checkInLines_(entries, now, ahead) {
  var nights = {};
  entries.forEach(function (entry) {
    var line = nights[entry.date] = nights[entry.date] || { signedIn: 0, takenOut: 0, waitedS: 0 };
    line[entry.action === 'in' ? 'signedIn' : 'takenOut'] += 1;
    if (entry.action === 'in') {
      var how = CHECK_IN_HOW.indexOf(entry.how) >= 0 ? entry.how.replace(' ', '') : 'directory';
      line[how] = (line[how] || 0) + 1;
      if (entry.event !== 'rr') line[entry.event] = (line[entry.event] || 0) + 1;
    }
    line.waitedS = Math.max(line.waitedS, Math.round((now - Number(entry.at) - ahead) / 1000));
    if (ahead) line.clockOffS = Math.round(ahead / 1000);
  });
  Object.keys(nights).forEach(function (date) { appendAudit_('check_ins', 'session', 'session-' + date, nights[date]); });
}
