var PRIVATE_PAYMENT_TABLES = {
  ZeffyPasses: ['player_id', 'player_name', 'active', 'updated_at'],
  SessionPayments: ['session_id', 'player_id', 'method', 'updated_at'],
  ZeffyPayments: ['message_id', 'paid_on', 'kind', 'payer_name', 'payer_email', 'participant_name', 'created_at']
};
var PAYMENT_METHODS = ['venmo', 'zelle', 'cash', 'credit', 'zeffy'];

function ensurePrivatePaymentTables_() {
  var spreadsheet = SpreadsheetApp.getActive();
  Object.keys(PRIVATE_PAYMENT_TABLES).forEach(function (name) {
    var headers = PRIVATE_PAYMENT_TABLES[name];
    TABLES[name] = headers;
    var sheet = spreadsheet.getSheetByName(name);
    var created = !sheet;
    if (created) sheet = spreadsheet.insertSheet(name);
    ensureHeader_(sheet, headers);
    if (created) formatTable_(sheet, headers.length);
  });
}

// Zeffy is an optional monthly play pass; holders owe no per-session fee.
// Zeffy emails decide for anyone they mention; manual ZeffyPasses rows cover everyone else.
// skipMailbox: use the Zeffy emails already recorded, without reading Gmail (for callers holding the script lock).
function getZeffyPlayers(playerRows, sessionDate, skipMailbox) {
  ensurePrivatePaymentTables_();
  playerRows = playerRows || rows_('Players');
  sessionDate = sessionDate || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var names = {};
  playerRows.forEach(function (player) { names[String(player.player_id)] = String(player.display_name); });
  if (!skipMailbox) syncZeffyPayments_();
  var passes = zeffyPassesForDate_(zeffyPaymentRows_(), sessionDate, zeffyNameResolver_(playerRows, playerAliases_()));
  var tracked = {};
  passes.forEach(function (pass) { if (pass.playerId) tracked[pass.playerId] = true; });
  var seen = {};
  rows_('ZeffyPasses').filter(function (pass) { return asBoolean_(pass.active); }).forEach(function (pass) {
    var playerId = String(pass.player_id);
    if (seen[playerId]) throw new Error('Duplicate Zeffy pass for ' + playerId);
    seen[playerId] = true;
    if (!names[playerId]) throw new Error('Zeffy pass for unknown player ' + playerId);
    if (!tracked[playerId]) passes.push({ playerId: playerId, name: names[playerId], active: true, daysLeft: null, streak: 0, renewsOn: '' });
  });
  return passes.sort(function (left, right) { return left.name.localeCompare(right.name); });
}

function getZeffyCoveredPlayerIds(passes, players) {
  var covered = {};
  (passes || getZeffyPlayers()).forEach(function (player) { if (player.active && player.playerId) covered[player.playerId] = true; });
  confirmedNameLinks_(players || listPlayers()).resolved.forEach(function (link) {
    if (covered[link.left.playerId] || covered[link.right.playerId]) {
      covered[link.left.playerId] = true;
      covered[link.right.playerId] = true;
    }
  });
  return Object.keys(covered);
}

function setZeffyPass(playerId, active) {
  playerId = String(playerId || '');
  if (typeof active !== 'boolean') throw new Error('Valid player and active status required');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ensurePrivatePaymentTables_();
    var player = findRow_('Players', 'player_id', playerId);
    if (!player) throw new Error('Unknown player');
    var matches = rows_('ZeffyPasses').filter(function (pass) { return String(pass.player_id) === playerId; });
    if (matches.length > 1) throw new Error('Duplicate Zeffy pass for ' + playerId);
    if (matches.length) updateRow_('ZeffyPasses', matches[0].__row, { active: active, updated_at: new Date() });
    else if (active) appendObjects_('ZeffyPasses', [{ player_id: playerId, player_name: String(player.display_name), active: true, updated_at: new Date() }]);
    appendAudit_('zeffy_pass_updated', 'player', playerId, { active: active });
    touchDesk_('p');
  } finally {
    lock.releaseLock();
  }
  // The volunteer app's free spots pass over pass holders: tell it now rather than at the next hourly copy.
  publishFreeNightPasses_(true);
  return active;
}

function getPrivatePaymentState(sessionDate) {
  return getPrivatePaymentOverview(sessionDate).methods;
}

// options.skipMailbox: the Zeffy emails already recorded, without checking Gmail (a following desk: the main desk reads
// the mail, and each of its changes would otherwise send the follower to Gmail too).
function getPrivatePaymentOverview(sessionDate, options) {
  validateSessionDate_(sessionDate);
  var playerRows = rows_('Players');
  var players = listPlayers(playerRows);
  var passes = getZeffyPlayers(playerRows, sessionDate, !!(options && options.skipMailbox));
  var unreadable = zeffyUnreadableCount_(zeffyPaymentRows_(), sessionDate);
  var coveredIds = getZeffyCoveredPlayerIds(passes, players);
  var covered = {};
  coveredIds.forEach(function (playerId) { covered[playerId] = true; });
  var sessionId = 'session-' + sessionDate;
  var paid = {};
  rows_('SessionPayments').forEach(function (row) {
    if (String(row.session_id) !== sessionId) return;
    var playerId = String(row.player_id);
    if (paid[playerId] !== undefined) throw new Error('Duplicate payment for ' + playerId);
    var method = String(row.method || '');
    if (method && PAYMENT_METHODS.indexOf(method) < 0) throw new Error('Unknown payment method: ' + method);
    paid[playerId] = method;
  });
  var byPlayer = {};
  players.forEach(function (player) {
    byPlayer[player.playerId] = covered[player.playerId] ? 'zeffy' : paid[player.playerId] || '';
  });
  // Players on their first visit tonight pay the $10 first-visit fee (NightFees.js). On a special night everyone pays the
  // special's fee and the volunteers in its free spots (Volunteers.js) pay nothing: freeVolunteers is { playerId: 'open' |
  // 'close' }, confirmed volunteers only.
  var overview = { methods: byPlayer, coveredIds: coveredIds, passes: passes, unreadable: unreadable, firstVisitIds: firstVisitIdsOn_(sessionDate, playerRows) };
  var special = specialNight_(sessionDate);
  if (special) {
    overview.special = specialView_(special);
    overview.freeVolunteers = freeVolunteerFinder_()(sessionDate);
  }
  return overview;
}

function setSessionPayment(sessionDate, playerId, method) {
  validateSessionDate_(sessionDate);
  playerId = String(playerId || '');
  method = String(method || '').toLowerCase();
  if (method && PAYMENT_METHODS.indexOf(method) < 0) throw new Error('Invalid payment method');
  ensurePrivatePaymentTables_();
  try { syncZeffyPayments_(); } catch (error) { /* recorded Zeffy emails still decide below */ }
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var player = findRow_('Players', 'player_id', playerId);
    if (!player || !asBoolean_(player.active)) throw new Error('Unknown or inactive player');
    if (getZeffyCoveredPlayerIds(getZeffyPlayers(null, sessionDate, true)).indexOf(playerId) >= 0) throw new Error('Zeffy play pass covers this session');
    var sessionId = 'session-' + sessionDate;
    var matches = rows_('SessionPayments').filter(function (row) {
      return String(row.session_id) === sessionId && String(row.player_id) === playerId;
    });
    if (matches.length > 1) throw new Error('Duplicate payment for ' + playerId);
    if (matches.length) {
      updateRow_('SessionPayments', matches[0].__row, { method: method, updated_at: new Date() });
    } else if (method) {
      appendObjects_('SessionPayments', [{ session_id: sessionId, player_id: playerId, method: method, updated_at: new Date() }]);
    }
    appendAudit_('session_payment_updated', 'session', sessionId, { playerId: playerId, method: method || 'unpaid' });
    var recorded = method;
  } finally {
    lock.releaseLock();
  }
  touchDesk_('p', sessionDate);
  return recorded;
}
