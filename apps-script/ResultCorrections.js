// Correcting one result of a finalized round robin, including one the club site already shows: the desk's "Correct a
// result" window (ResultCorrection.html). Only the most recent finalized night can be corrected, so no later night's
// ratings ever started from the wrong result: once the next night is finalized, it must be reopened first (its lock,
// only until it publishes), and once it is on the club site, the earlier night is settled for good.
//
// A correction keeps the session finalized. It rescores the one match, rewrites the session's rating ledger from the
// same starting ratings, moves the two players' ratings by the difference, records the change in ResultCorrections
// (who, when, the score and ratings before and after), and starts publishing. The publisher
// (scripts/publish-finalized-sessions.js) accepts a changed published night only when ResultCorrections explains it.
var RESULT_CORRECTION_HEADERS = ['correction_id', 'session_id', 'match_id', 'revision_before', 'revision_after', 'score_before', 'score_after', 'ratings_json', 'corrected_by', 'corrected_at'];

function ensureResultCorrectionsTable_() {
  var spreadsheet = SpreadsheetApp.getActive();
  TABLES.ResultCorrections = RESULT_CORRECTION_HEADERS;
  var sheet = spreadsheet.getSheetByName('ResultCorrections');
  var created = !sheet;
  if (created) sheet = spreadsheet.insertSheet('ResultCorrections');
  ensureHeader_(sheet, RESULT_CORRECTION_HEADERS);
  if (created) formatTable_(sheet, RESULT_CORRECTION_HEADERS.length);
}

// Review: what the correction would change, without changing anything.
// change: { matchId, games: { playerId: games won } } for the two players in the match.
function previewResultCorrection(sessionId, expectedRevision, change) {
  return correctionSummary_(resultCorrectionPlan_(String(sessionId || ''), expectedRevision, change));
}

// Confirm: applies the correction the person reviewed. confirmed: { ratings: { playerId: rating after } } from the
// review; if anything would now come out differently, nothing is changed and the person reviews again.
function correctResult(sessionId, expectedRevision, change, confirmed) {
  sessionId = String(sessionId || '');
  return loggedDeskAction_('correction', sessionId, function () {
    return withDeskLock_(function () { return correctResultLocked_(sessionId, expectedRevision, change, confirmed); });
  });
}

function correctResultLocked_(sessionId, expectedRevision, change, confirmed) {
  var plan = resultCorrectionPlan_(sessionId, expectedRevision, change);
  var reviewed = confirmed && confirmed.ratings || {};
  var same = Object.keys(reviewed).length === plan.ratings.length && plan.ratings.every(function (entry) {
    return Number(reviewed[entry.playerId]) === entry.after;
  });
  if (!same) throw new Error('Something changed since this correction was reviewed. Review it again before confirming.');

  var session = plan.session;
  var revision = Number(session.revision);
  var now = new Date();
  ensureResultCorrectionsTable_();
  var earlierRecords = rows_('ResultCorrections').filter(function (row) { return String(row.session_id) === sessionId; });
  var record = {
    correction_id: Utilities.getUuid(),
    session_id: sessionId,
    match_id: String(plan.match.match_id),
    revision_before: revision,
    revision_after: revision + 1,
    score_before: JSON.stringify(plan.before),
    score_after: JSON.stringify(plan.after),
    ratings_json: JSON.stringify(plan.ratings.map(function (entry) { return [entry.playerId, entry.before, entry.after]; })),
    corrected_by: Session.getActiveUser().getEmail() || 'club-account',
    corrected_at: now
  };
  var oldMatch = { player_one_games: plan.match.player_one_games, player_two_games: plan.match.player_two_games, won_by: plan.match.won_by || '', updated_at: plan.match.updated_at };
  var step = 'rating ledger';
  var attempted = { ledger: false, match: false, ratings: [], record: false };
  try {
    attempted.ledger = true;
    replaceSessionRows_('RatingLedger', sessionId, plan.ledger);
    step = 'match score';
    attempted.match = true;
    updateRow_('Matches', plan.match.__row, Object.assign({ updated_at: now }, plan.score));
    step = 'player ratings';
    plan.ratings.forEach(function (entry) {
      var player = plan.players[entry.playerId];
      attempted.ratings.push({ row: player.__row, from: player.current_rating, fromUpdatedAt: player.updated_at });
      writeRating_(RR_RATINGS_, player.__row, entry.after, now);
    });
    flushSheets_();
    // The record before the new revision: the publisher accepts the changed night only when a record leads to it.
    step = 'correction record';
    attempted.record = true;
    appendObjects_('ResultCorrections', [record]);
    flushSheets_();
    step = 'session revision';
    writeSessionRow_(session, { revision: revision + 1, updated_at: now });
    flushSheets_();
  } catch (error) {
    if (step === 'session revision' && sessionRevisionIs_(sessionId, revision + 1)) {
      // Only the reply to the last write was lost: the correction is complete.
    } else {
      throw rollBackCorrection_(error, step, attempted, plan, oldMatch, earlierRecords, sessionId);
    }
  }
  safeAudit_('result_corrected', 'session', sessionId, {
    revision: revision + 1,
    matchId: String(plan.match.match_id),
    before: plan.before,
    after: plan.after,
    ratings: plan.ratings.map(function (entry) { return [entry.playerId, entry.before, entry.after]; })
  });
  return {
    session: getSession(sessionId),
    ratings: plan.ratings,
    openLater: plan.openLater,
    publish: publishCorrection_(sessionId)
  };
}

// Everything a correction would write, checked against what the Sheet holds now. Throws, changing nothing, when the
// correction is not allowed or not safe.
function resultCorrectionPlan_(sessionId, expectedRevision, change) {
  if (isEqualizerSessionId_(sessionId)) throw new Error('Equalizer results cannot be corrected here yet; only round robin results.');
  if (!/^session-\d{4}-\d{2}-\d{2}$/.test(sessionId)) throw new Error('Unknown session: ' + sessionId);
  var session = findRow_('Sessions', 'session_id', sessionId);
  if (!session) throw new Error('Session not found: ' + sessionId);
  if (String(session.status) !== 'finalized') throw new Error('This session is not finalized. Change the score on the desk, then finalize it.');
  if (Number(session.revision) !== Number(expectedRevision)) throw new Error(CHANGED_ELSEWHERE_MESSAGE);
  var sessionDate = displayDate_(session.session_date);
  var later = laterFinalizedSessions_(session);
  if (later.length) {
    var label = laterSessionLabel_(later[0]);
    throw new Error('The ' + label + ' is already finalized, and its ratings started from this night\'s results, so a result from ' + sessionDate + ' can no longer be corrected on its own. If the club site does not list the ' + label + ' yet, reopen it with its lock, correct this result, then finalize it again. Once it is on the club site, ' + sessionDate + ' is settled.');
  }
  var pending = pendingPublish_();
  if (pending && pending.sessionId === sessionId && pending.state === 'dispatched' && Date.now() - (Number(pending.dispatchedAt) || 0) < REOPEN_PUBLISH_WAIT_MS_) {
    throw new Error('This night is being published to the club site right now. Wait a few minutes until the site lists it, then correct the result.');
  }

  var sessionPlayers = rows_('SessionPlayers').filter(function (row) { return String(row.session_id) === sessionId; });
  var matches = rows_('Matches').filter(function (row) { return String(row.session_id) === sessionId; });
  var ledger = rows_('RatingLedger').filter(function (row) { return String(row.session_id) === sessionId; });
  var matchId = String(change && change.matchId || '');
  var match = matches.filter(function (row) { return String(row.match_id) === matchId; })[0];
  if (!match) throw new Error('That match is not in this session. Reload the page and try again.');
  if (asBoolean_(match.forfeit) || String(match.forfeited_by || '')) throw new Error('A forfeit cannot be corrected here, only the score of a match that was played.');
  var first = String(match.player_one_id);
  var second = String(match.player_two_id);
  var score = correctedScore_(first, second, change.games || {});
  var before = scoreOf_(match);
  var after = scoreOf_(score, first, second);
  if (before.games[first] === after.games[first] && before.games[second] === after.games[second] && before.wonBy === after.wonBy) {
    throw new Error('That is the score already recorded.');
  }
  var corrected = matches.map(function (row) { return row === match ? Object.assign({}, row, score) : row; });
  validateCompleteRoundRobin_(sessionPlayers, corrected);

  var players = indexBy_(rows_('Players'), 'player_id');
  var ledgerById = indexBy_(ledger, 'player_id');
  if (ledger.length !== sessionPlayers.length) throw new Error('This session\'s rating ledger does not list every player, so it cannot be corrected safely. Nothing was changed.');
  var starts = {};
  var adjustments = {};
  sessionPlayers.forEach(function (entry) {
    var playerId = String(entry.player_id);
    var row = ledgerById[playerId];
    var player = players[playerId];
    if (!row || Number(row.rating_before) !== Number(entry.starting_rating)) throw new Error('This session\'s rating ledger does not match its starting ratings, so it cannot be corrected safely. Nothing was changed.');
    if (!player) throw new Error('Player no longer exists: ' + playerId);
    if (Number(player.current_rating) !== Number(row.rating_after)) {
      throw new Error(player.display_name + '\'s rating changed after this session was finalized (' + Number(row.rating_after) + ' then, ' + Number(player.current_rating) + ' now), so the correction cannot be applied safely. Nothing was changed.');
    }
    starts[playerId] = Number(entry.starting_rating);
    adjustments[playerId] = 0;
  });
  addMatchAdjustments_(corrected, starts, adjustments);
  var ratings = [];
  var copy = function (row) {
    var out = {};
    TABLES.RatingLedger.forEach(function (header) { out[header] = row[header]; });
    return out;
  };
  var newLedger = ledger.map(function (row) {
    var playerId = String(row.player_id);
    var rewritten = copy(row);
    var ratingAfter = projectedRating_(starts[playerId], adjustments[playerId]);
    rewritten.adjustment = ratingAfter - starts[playerId];
    rewritten.rating_after = ratingAfter;
    rewritten.rule_version = RATING_RULE_VERSION;
    if (ratingAfter !== Number(row.rating_after)) ratings.push({ playerId: playerId, name: String(players[playerId].display_name), before: Number(row.rating_after), after: ratingAfter });
    return rewritten;
  });
  return {
    session: session,
    sessionDate: sessionDate,
    match: match,
    score: score,
    before: before,
    after: after,
    names: [first, second].reduce(function (names, id) { names[id] = players[id] ? String(players[id].display_name) : id; return names; }, {}),
    ledger: newLedger,
    oldLedger: ledger.map(copy),
    ratings: ratings,
    players: players,
    openLater: openLaterSessions_(sessionDate, ratings)
  };
}

// The row values for a corrected score, or an error naming what a finished match looks like. games: { playerId: n }.
function correctedScore_(first, second, games) {
  var one = Number(games[first]);
  var two = Number(games[second]);
  var valid = function (value) { return Number.isInteger(value) && value >= 0 && value <= 3; };
  if (!valid(one) || !valid(two)) throw new Error('Enter the games each player won, from 0 to 3.');
  var wonBy;
  if ((one === 3 && two <= 2) || (two === 3 && one <= 2)) wonBy = '';
  else if (one === 2 && two <= 1) wonBy = first;
  else if (two === 2 && one <= 1) wonBy = second;
  else throw new Error('Enter a finished match: 3 games to 0, 1 or 2 (best of 5), or 2 games to 0 or 1 (best of 3).');
  return { player_one_games: one, player_two_games: two, won_by: wonBy };
}

// { games: { playerId: n }, winner, wonBy } for a Matches row, or for corrected values with the two player ids.
function scoreOf_(row, first, second) {
  first = first || String(row.player_one_id);
  second = second || String(row.player_two_id);
  var games = {};
  games[first] = Number(row.player_one_games);
  games[second] = Number(row.player_two_games);
  return { games: games, winner: games[first] > games[second] ? first : second, wonBy: String(row.won_by || '') };
}

// Open (not finalized) round robins after this night with a player whose rating the correction changes. Each picks up
// the corrected rating at its next save, and the desk always saves before it finalizes.
function openLaterSessions_(sessionDate, ratings) {
  if (!ratings.length) return [];
  var changed = {};
  ratings.forEach(function (entry) { changed[entry.playerId] = true; });
  var open = {};
  rows_('Sessions').forEach(function (row) {
    var date = displayDate_(row.session_date);
    if (String(row.status) !== 'finalized' && date > sessionDate && !isEqualizerSessionId_(row.session_id)) open[String(row.session_id)] = date;
  });
  var dates = {};
  rows_('SessionPlayers').forEach(function (row) {
    if (open[String(row.session_id)] && changed[String(row.player_id)]) dates[open[String(row.session_id)]] = true;
  });
  return Object.keys(dates).sort();
}

function correctionSummary_(plan) {
  var first = String(plan.match.player_one_id);
  var second = String(plan.match.player_two_id);
  return {
    sessionId: String(plan.session.session_id),
    sessionDate: plan.sessionDate,
    revision: Number(plan.session.revision),
    matchId: String(plan.match.match_id),
    groupNumber: Number(plan.match.group_number),
    players: [first, second].map(function (id) {
      return { playerId: id, name: plan.names[id], gamesBefore: plan.before.games[id], gamesAfter: plan.after.games[id] };
    }),
    winnerBefore: plan.names[plan.before.winner],
    winnerAfter: plan.names[plan.after.winner],
    ratings: plan.ratings,
    openLater: plan.openLater
  };
}

function sessionRevisionIs_(sessionId, revision) {
  try {
    var row = findRow_('Sessions', 'session_id', sessionId);
    return !!row && Number(row.revision) === revision;
  } catch (error) {
    return false;
  }
}

// Puts back everything a failed correction wrote, newest first, and returns the error to show.
function rollBackCorrection_(error, step, attempted, plan, oldMatch, earlierRecords, sessionId) {
  var problems = [];
  function undo(label, work) {
    try {
      work();
      flushSheets_();
    } catch (undoError) {
      problems.push(label + ': ' + (undoError && undoError.message || String(undoError)));
    }
  }
  if (attempted.record) undo('correction record', function () { replaceSessionRows_('ResultCorrections', sessionId, earlierRecords); });
  undo('player ratings', function () {
    attempted.ratings.slice().reverse().forEach(function (write) { writeRating_(RR_RATINGS_, write.row, write.from, write.fromUpdatedAt); });
  });
  if (attempted.match) undo('match score', function () { updateRow_('Matches', plan.match.__row, oldMatch); });
  if (attempted.ledger) undo('rating ledger', function () { replaceSessionRows_('RatingLedger', sessionId, plan.oldLedger); });
  var reason = error && error.message || String(error);
  var rollbackError = problems.join('; ');
  var wrapped = new Error(rollbackError
    ? 'Google Sheets stopped partway through the correction (' + reason + '), and some changes could not be undone. Do not finalize or correct anything else: reload the page and send the Reference below to the desk maintainer.'
    : 'Google Sheets stopped partway through the correction (' + reason + '). Nothing was changed. Try again.');
  wrapped.details = { step: step, error: reason, rolledBack: !rollbackError, rollbackError: rollbackError };
  return wrapped;
}

// Publishing the corrected night. While its first publication is still on hold, that publication carries the
// correction; otherwise the desk starts the workflow now. The results email is not sent again.
function publishCorrection_(sessionId) {
  var pending = pendingPublish_();
  if (pending && pending.sessionId === sessionId && pending.state === 'pending') {
    return { started: false, message: 'It goes to the club site with this night\'s publication, which is still waiting.' };
  }
  try {
    dispatchWorkflow_(false);
    safeAudit_('correction_publish_dispatched', 'session', sessionId, {});
    return { started: true, message: 'The club site shows the correction in a few minutes.' };
  } catch (error) {
    safeAudit_('correction_publish_failed', 'session', sessionId, { message: error && error.message || String(error) });
    return { started: false, message: 'Publishing could not start (' + (error && error.message || String(error)) + ') The next scheduled update of the club site publishes it.' };
  }
}
