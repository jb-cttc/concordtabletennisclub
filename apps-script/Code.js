// App source and change requests: https://github.com/jb-cttc/concordtabletennisclub
// Propose changes there for review; a GitHub merge does not deploy this Google app.
var DATABASE_VERSION = '1';

var TABLES = {
  Players: ['player_id', 'display_name', 'current_rating', 'active', 'created_at', 'updated_at'],
  Aliases: ['alias', 'player_id', 'created_at'],
  Sessions: ['session_id', 'session_date', 'status', 'revision', 'created_at', 'updated_at', 'finalized_at'],
  SessionPlayers: ['session_id', 'player_id', 'group_number', 'starting_rating', 'promotion_from_group'],
  Matches: ['match_id', 'session_id', 'group_number', 'player_one_id', 'player_two_id', 'player_one_games', 'player_two_games', 'forfeit', 'updated_at', 'forfeited_by', 'won_by'],
  RecordArchive: ['player_id', 'record_year', 'club_wins', 'club_losses', 'year_wins', 'year_losses', 'through_date', 'source'],
  RecordArchiveEvents: ['event_date', 'player_id', 'wins', 'losses', 'source'],
  RatingLedger: ['event_id', 'session_id', 'player_id', 'rating_before', 'adjustment', 'rating_after', 'rule_version', 'created_at'],
  AuditLog: ['event_id', 'event_time', 'actor', 'action', 'entity_type', 'entity_id', 'details_json'],
  Subscribers: ['email', 'added_at'],
  // The Equalizer (EqualizerService.js): one row per event (the organizer's choices and the saved draw), and one row
  // per match result. Made by the first Equalizer save; the event's roster is in SessionPlayers like a round robin's.
  Brackets: ['session_id', 'rule_version', 'format', 'play', 'best_of', 'odd_player', 'sit_out_id', 'draw_json', 'drawn_at', 'updated_at'],
  // Each player's Equalizer rating (EqualizerService.js): a copy of their round robin rating the first time an Equalizer
  // they played is finalized, then moved only by Equalizers. Made by that first finalize; no row means no EQ rating yet.
  EqualizerRatings: ['player_id', 'eq_rating', 'updated_at'],
  BracketMatches: ['match_id', 'session_id', 'stage', 'side_one_id', 'side_two_id', 'head_start_side_id', 'head_start_points', 'best_of', 'side_one_games', 'side_two_games', 'won_by', 'forfeited_by', 'table_number', 'called_at', 'finished_at', 'updated_at']
};

// Trailing columns that older Sheets lack, in order; ensureHeader_ appends what is missing and never reorders.
var ADDED_COLUMNS = { Matches: ['forfeited_by', 'won_by'] };

function onOpen() {
  SpreadsheetApp.getUi()
  .createMenu('CTTC Database')
  .addItem('Initialize / verify database', 'setupDatabase')
  .addItem('Show database status', 'showDatabaseStatus')
  .addItem('Request an app change', 'showChangeGuide')
  .addToUi();
}

function showChangeGuide() {
  var html = HtmlService.createHtmlOutput(
    '<div style="font:14px/1.5 Figtree,system-ui,Arial,sans-serif;padding:16px;color:#14213a">' +
    '<h2 style="margin:0 0 10px">Request a change</h2>' +
    '<p>The club keeps its app and website code on GitHub so changes can be reviewed, tested, and recovered. You do not need to edit code.</p>' +
    '<p>Open <a href="https://github.com/jb-cttc/concordtabletennisclub/issues/new" target="_blank" rel="noopener">New issue in the CTTC repository</a>, sign in to GitHub, and describe what you want or what went wrong in everyday language. A maintainer will handle review and deployment to Google.</p>' +
    '<p>Please do not include private member, contact, or payment details in a public issue.</p>' +
    '<p>Changes here are not live just because they were merged on GitHub; a maintainer tests and deploys the Google app separately.</p>' +
    '</div>'
  ).setWidth(460).setHeight(350);
  SpreadsheetApp.getUi().showModalDialog(html, 'CTTC app changes');
}

function setupDatabase() {
  var spreadsheet = SpreadsheetApp.getActive();
  var names = Object.keys(TABLES);
  names.forEach(function (name, index) {
    var sheet = spreadsheet.getSheetByName(name);
    if (!sheet) {
      var firstSheet = spreadsheet.getSheets()[0];
      if (index === 0 && spreadsheet.getSheets().length === 1 && firstSheet.getName() === 'Sheet1' && firstSheet.getLastRow() === 0) {
        sheet = firstSheet.setName(name);
      } else {
        sheet = spreadsheet.insertSheet(name);
      }
    }
    ensureHeader_(sheet, TABLES[name]);
    formatTable_(sheet, TABLES[name].length);
  });
  PropertiesService.getDocumentProperties().setProperty('CTTC_DATABASE_VERSION', DATABASE_VERSION);
  appendAudit_('database_initialized', 'database', spreadsheet.getId(), { version: DATABASE_VERSION });
  return databaseStatus();
}

function ensureHeader_(sheet, headers) {
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    return;
  }
  if (sheet.getMaxColumns() < headers.length) sheet.insertColumnsAfter(sheet.getMaxColumns(), headers.length - sheet.getMaxColumns());
  var existing = sheet.getRange(1, 1, 1, headers.length).getDisplayValues()[0];
  if (existing.join('|') !== headers.join('|')) {
    var added = ADDED_COLUMNS[sheet.getName()] || [];
    for (var missing = 1; missing <= added.length; missing += 1) {
      var keep = headers.length - missing;
      var tail = headers.slice(keep);
      if (tail.join('|') === added.slice(added.length - missing).join('|') &&
          existing.slice(0, keep).join('|') === headers.slice(0, keep).join('|') &&
          existing.slice(keep).every(function (cell) { return cell === ''; })) {
        tail.forEach(function (name, index) { sheet.getRange(1, keep + index + 1).setValue(name); });
        return;
      }
    }
    throw new Error('Unexpected header structure in ' + sheet.getName() + '. No changes were made to that sheet.');
  }
}

function formatTable_(sheet, columnCount) {
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, columnCount)
  .setBackground('#1f4e78')
  .setFontColor('#ffffff')
  .setFontWeight('bold')
  .setWrap(true);
  sheet.autoResizeColumns(1, columnCount);
  for (var column = 1; column <= columnCount; column += 1) {
    sheet.setColumnWidth(column, Math.max(110, Math.min(220, sheet.getColumnWidth(column))));
  }
}

function databaseStatus() {
  var spreadsheet = SpreadsheetApp.getActive();
  var tables = {};
  Object.keys(TABLES).forEach(function (name) {
    var sheet = spreadsheet.getSheetByName(name);
    tables[name] = sheet ? Math.max(0, sheet.getLastRow() - 1) : null;
  });
  return {
    spreadsheetId: spreadsheet.getId(),
    version: PropertiesService.getDocumentProperties().getProperty('CTTC_DATABASE_VERSION'),
    tables: tables
  };
}

function showDatabaseStatus() {
  SpreadsheetApp.getUi().alert(JSON.stringify(databaseStatus(), null, 2));
}

// Returns the new row's event_id, or '' when there is no AuditLog sheet. Every entry is also copied, without personal
// details, to the CTTC Desk Logs tab (DeskLog.js).
function appendAudit_(action, entityType, entityId, details) {
  var sheet = SpreadsheetApp.getActive().getSheetByName('AuditLog');
  var eventId = sheet ? Utilities.getUuid() : '';
  deskLogFromAudit_(action, entityType, entityId, details, eventId);
  if (!sheet) return '';
  sheet.appendRow([
    eventId,
    new Date(),
    Session.getActiveUser().getEmail() || 'club-account',
    action,
    entityType,
    entityId,
    JSON.stringify(details || {})
  ]);
  return eventId;
}

// ?view=cash opens the daily cash flow page (CashFlow.js), ?view=clover the Clover payments page (CloverPayments.js),
// ?view=volunteers the Volunteer Admin page (VolunteerAdmin.js), ?view=coaches the Coach Admin page (CoachAdmin.js); every
// other request opens the desk.
function doGet(event) {
  return guardDesk_('page_load', function () {
    var view = event && event.parameter && event.parameter.view;
    return view === 'cash' ? cashPage_(event) : view === 'clover' ? cloverPage_(event) : view === 'volunteers' ? volunteerAdminPage_() : view === 'coaches' ? coachAdminPage_() : view === 'subscribers' ? emailListPage_() : deskPage_(event);
  });
}

function deskPage_(event) {
  var template = HtmlService.createTemplateFromFile('Index');
  var requestedDate = event && event.parameter && event.parameter.date;
  template.initialDate = /^\d{4}-\d{2}-\d{2}$/.test(requestedDate || '') ? requestedDate : '';
  template.deskMode = deskMode_();
  template.deskBuild = deskBuild_(template);
  return template.evaluate()
  .setTitle(template.deskMode === 'dev' ? 'DEV - CTTC Desk' : template.deskMode === 'live' ? 'LIVE - CTTC Desk' : 'CTTC Round Robin Manager')
  .addMetaTag('viewport', 'width=device-width, initial-scale=1')
  .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// Only the /dev and /exec URLs are recognised; anything else shows as unknown rather than guessing.
function deskMode_() {
  var deployedUrl = '';
  try { deployedUrl = String(ScriptApp.getService().getUrl() || ''); } catch (error) { deployedUrl = ''; }
  return /\/dev$/.test(deployedUrl) ? 'dev' : /\/exec$/.test(deployedUrl) ? 'live' : 'unknown';
}

// A short fingerprint of the desk page's code (Index and every file it includes): a laptop in follow mode compares
// its own with the main desk's when Refresh projector is clicked, to tell when it is running older code.
function deskBuild_(template) {
  try {
    var raw = template.getRawContent();
    var names = [];
    raw.replace(/include\('(\w+)'\)/g, function (match, name) { if (names.indexOf(name) < 0) names.push(name); return match; });
    var text = raw + names.map(function (name) { return HtmlService.createHtmlOutputFromFile(name).getContent(); }).join('');
    return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, text, Utilities.Charset.UTF_8).slice(0, 6).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
  } catch (error) { return ''; }
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

function checkDeskConnection() {
  return true;
}

// The desk page reports problems it saw (a save Google did not confirm, a device copy it could not restore, a failed
// finalize) so they can be found later in the AuditLog sheet. The entries come from the page, so only a bounded
// summary of plain values is kept.
function logDeskEvents(entries) {
  if (!Array.isArray(entries)) return false;
  var cache = null;
  try { cache = CacheService.getScriptCache(); } catch (error) { cache = null; }
  entries.slice(0, 20).forEach(function (entry) {
    if (!entry || typeof entry !== 'object') return;
    // A report Google kept but whose reply was lost comes again with the same id; it is recorded once.
    var seen = entry.id ? 'desk-event:' + String(entry.id).slice(0, 40) : '';
    try {
      if (seen && cache && cache.get(seen)) return;
      if (seen && cache) cache.put(seen, '1', 21600);
    } catch (error) { /* without the cache a repeat is recorded twice; harmless */ }
    var sessionDate = /^\d{4}-\d{2}-\d{2}$/.test(String(entry.date || '')) ? String(entry.date) : '';
    var details = {};
    Object.keys(entry).slice(0, 30).forEach(function (key) {
      var value = entry[key];
      details[String(key).slice(0, 40)] = typeof value === 'number' || typeof value === 'boolean' || value === null ? value : String(value).slice(0, 500);
    });
    appendAudit_('desk_problem', 'session', sessionDate ? 'session-' + sessionDate : '', details);
  });
  return true;
}
