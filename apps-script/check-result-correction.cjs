// Correcting a result after finalizing (ResultCorrections.js): what Review shows, what Confirm writes, and every refusal.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const SESSION = 'session-2026-11-30';
const tables = {};
const writes = [];
let failOn = '';
let publishing = null;
let dispatchError = null;
const ratingPoints = (winner, loser) => vm.runInNewContext(fs.readFileSync(__dirname + '/RatingEngine.js', 'utf8') + '; ratingAdjustment_(' + winner + ', ' + loser + ', false)');
// Ann (1500) beat Ben (1400) 3-1 and Cal (1300) 3-0; Ben beat Cal 3-2. Ann then Ben then Cal.
const reset = () => {
  const annBen = ratingPoints(1500, 1400);
  const annCal = ratingPoints(1500, 1300);
  const benCal = ratingPoints(1400, 1300);
  tables.Players = [
    { player_id: 'ann', display_name: 'Ann', current_rating: 1500 + annBen + annCal, updated_at: 'then' },
    { player_id: 'ben', display_name: 'Ben', current_rating: 1400 - annBen + benCal, updated_at: 'then' },
    { player_id: 'cal', display_name: 'Cal', current_rating: 1300 - annCal - benCal, updated_at: 'then' }
  ];
  tables.Sessions = [
    { session_id: SESSION, session_date: '2026-11-30', status: 'finalized', revision: 128, finalized_at: '2026-11-30T23:00:00Z' },
    { session_id: 'session-2026-12-02', session_date: '2026-12-02', status: 'active', revision: 33, finalized_at: '' }
  ];
  tables.SessionPlayers = [
    { session_id: SESSION, player_id: 'ann', group_number: 1, starting_rating: 1500 },
    { session_id: SESSION, player_id: 'ben', group_number: 1, starting_rating: 1400 },
    { session_id: SESSION, player_id: 'cal', group_number: 1, starting_rating: 1300 },
    { session_id: 'session-2026-12-02', player_id: 'ben', group_number: 1, starting_rating: 1400 - annBen + benCal }
  ];
  tables.Matches = [
    { match_id: SESSION + ':ann::ben', session_id: SESSION, group_number: 1, player_one_id: 'ann', player_two_id: 'ben', player_one_games: 3, player_two_games: 1, forfeit: false, forfeited_by: '', won_by: '' },
    { match_id: SESSION + ':ann::cal', session_id: SESSION, group_number: 1, player_one_id: 'ann', player_two_id: 'cal', player_one_games: 3, player_two_games: 0, forfeit: false, forfeited_by: '', won_by: '' },
    { match_id: SESSION + ':ben::cal', session_id: SESSION, group_number: 1, player_one_id: 'ben', player_two_id: 'cal', player_one_games: 3, player_two_games: 2, forfeit: false, forfeited_by: '', won_by: '' }
  ];
  tables.RatingLedger = tables.Players.map(player => {
    const before = tables.SessionPlayers.find(row => row.player_id === player.player_id).starting_rating;
    return { event_id: SESSION + ':' + player.player_id, session_id: SESSION, player_id: player.player_id, rating_before: before, adjustment: player.current_rating - before, rating_after: player.current_rating, rule_version: 'cttc-access-v1', created_at: 'then' };
  }).concat({ event_id: 'older:ann', session_id: 'older', player_id: 'ann', rating_before: 1490, adjustment: 10, rating_after: 1500 });
  tables.ResultCorrections = [];
  failOn = '';
  publishing = null;
  dispatchError = null;
  writes.length = 0;
};
reset();

const context = {
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  Utilities: { getUuid: () => 'c0ffee00-0000-4000-8000-000000000000' },
  Session: { getActiveUser: () => ({ getEmail: () => 'club@example.org' }) },
  appendAudit_: (...args) => { writes.push(['audit', ...args]); return '3f2a9c1d-0000-4000-8000-000000000000'; },
  pendingPublish_: () => publishing,
  dispatchWorkflow_: () => { if (dispatchError) throw new Error(dispatchError); writes.push(['dispatch']); },
  touchDeskSession_: () => {},
  TABLES: { RatingLedger: ['event_id', 'session_id', 'player_id', 'rating_before', 'adjustment', 'rating_after', 'rule_version', 'created_at'] }
};
vm.createContext(context);
for (const file of ['SessionIds.js', 'RatingEngine.js', 'SessionService.js', 'ResultCorrections.js']) vm.runInContext(fs.readFileSync(__dirname + '/' + file, 'utf8'), context);
const copy = row => { const { __row, ...rest } = row; return rest; };
Object.assign(context, {
  ensureResultCorrectionsTable_: () => {},
  rows_: name => tables[name].map((row, index) => ({ ...row, __row: index + 2 })),
  updateRow_: (name, rowNumber, changes) => {
    if (failOn === name) { failOn = ''; throw new Error('Service Spreadsheets timed out'); }
    writes.push([name, rowNumber, changes]);
    Object.assign(tables[name][rowNumber - 2], changes);
  },
  replaceSessionRows_: (name, sessionId, rows) => {
    writes.push(['replace', name, sessionId]);
    const at = tables[name].findIndex(row => row.session_id === sessionId);
    const kept = tables[name].filter(row => row.session_id !== sessionId);
    if (at < 0) tables[name] = kept.concat(rows.map(copy));
    else tables[name] = kept.slice(0, at).concat(rows.map(copy), kept.slice(at));
  },
  appendObjects_: (name, rows) => { if (failOn === 'record') { failOn = ''; throw new Error('Service Spreadsheets timed out'); } writes.push(['append', name]); tables[name] = tables[name].concat(rows); },
  writeSessionRow_: (session, changes) => { if (failOn === 'session') { failOn = ''; throw new Error('Service Spreadsheets timed out'); } writes.push(['Sessions', session.__row, changes]); Object.assign(tables.Sessions[session.__row - 2], changes); if (failOn === 'session-reply') { failOn = ''; throw new Error('Service Spreadsheets timed out'); } },
  flushSheets_: () => {},
  displayDate_: value => String(value),
  getSession: id => ({ sessionId: id, status: tables.Sessions[0].status, revision: tables.Sessions[0].revision })
});
const plain = value => JSON.parse(JSON.stringify(value));
const rating = id => tables.Players.find(player => player.player_id === id).current_rating;
const swap = { matchId: SESSION + ':ann::ben', games: { ann: 1, ben: 3 } };
const confirmedFor = review => ({ ratings: Object.fromEntries(review.ratings.map(entry => [entry.playerId, entry.after])) });
const snapshot = () => JSON.stringify([tables.Players, tables.Sessions, tables.Matches, tables.RatingLedger, tables.ResultCorrections]);

// Review shows the match, the new winner and both ratings, and changes nothing.
const before = snapshot();
const review = plain(context.previewResultCorrection(SESSION, 128, swap));
assert.equal(snapshot(), before, 'Review writes nothing');
assert.deepEqual([review.winnerBefore, review.winnerAfter], ['Ann', 'Ben']);
assert.deepEqual(review.players.map(p => [p.name, p.gamesBefore, p.gamesAfter]), [['Ann', 3, 1], ['Ben', 1, 3]]);
// The swing for each is both the points Ann won and the points Ben now wins, from their starting ratings (1500 and 1400).
const annWon = ratingPoints(1500, 1400);
const benWins = ratingPoints(1400, 1500);
assert.deepEqual(review.ratings.map(r => [r.playerId, r.after - r.before]), [['ann', -annWon - benWins], ['ben', annWon + benWins]]);
assert.ok(!review.ratings.some(r => r.playerId === 'cal'), 'a player in no corrected match keeps the same rating');
assert.deepEqual(review.openLater, ['2026-12-02'], 'the open next night with Ben is named');

// Confirm writes the score, the ledger, both ratings, a record and the new revision, and starts publishing.
const result = plain(context.correctResult(SESSION, 128, swap, confirmedFor(review)));
assert.deepEqual([rating('ann'), rating('ben')], review.ratings.map(r => r.after));
const match = tables.Matches[0];
assert.deepEqual([match.player_one_games, match.player_two_games, match.won_by], [1, 3, '']);
const ledger = Object.fromEntries(tables.RatingLedger.filter(row => row.session_id === SESSION).map(row => [row.player_id, row]));
for (const id of ['ann', 'ben', 'cal']) {
  assert.equal(ledger[id].rating_after, rating(id), 'the ledger ends at each rating: ' + id);
  assert.equal(ledger[id].rating_after - ledger[id].rating_before, ledger[id].adjustment);
}
assert.equal(tables.RatingLedger.find(row => row.session_id === 'older').rating_after, 1500, 'other sessions\' ledger rows are untouched');
assert.deepEqual([tables.Sessions[0].status, tables.Sessions[0].revision, tables.Sessions[0].finalized_at], ['finalized', 129, '2026-11-30T23:00:00Z']);
assert.equal(tables.ResultCorrections.length, 1);
const record = tables.ResultCorrections[0];
assert.deepEqual([record.session_id, record.revision_before, record.revision_after, record.corrected_by], [SESSION, 128, 129, 'club@example.org']);
assert.deepEqual(JSON.parse(record.score_before), { games: { ann: 3, ben: 1 }, winner: 'ann', wonBy: '' });
assert.deepEqual(JSON.parse(record.score_after), { games: { ann: 1, ben: 3 }, winner: 'ben', wonBy: '' });
assert.deepEqual(JSON.parse(record.ratings_json), review.ratings.map(r => [r.playerId, r.before, r.after]));
const order = writes.filter(entry => entry[0] !== 'audit').map(entry => entry[0] === 'replace' || entry[0] === 'append' ? entry[0] + ' ' + entry[1] : entry[0]);
assert.deepEqual(order, ['replace RatingLedger', 'Matches', 'Players', 'Players', 'append ResultCorrections', 'Sessions', 'dispatch'], 'the record is written before the new revision');
assert.ok(writes.some(entry => entry[0] === 'audit' && entry[1] === 'result_corrected'), 'the correction is audited');
assert.equal(result.publish.started, true);
assert.equal(result.session.revision, 129);

// A second correction of the same night starts from the corrected one.
const again = context.previewResultCorrection(SESSION, 129, { matchId: SESSION + ':ann::ben', games: { ann: 3, ben: 2 } });
assert.deepEqual([again.winnerBefore, again.winnerAfter], ['Ben', 'Ann']);

// Best of 3: 2 games to 0 or 1 is a finished match, recorded with who won it.
reset();
const short = context.previewResultCorrection(SESSION, 128, { matchId: SESSION + ':ann::ben', games: { ann: 1, ben: 2 } });
context.correctResult(SESSION, 128, { matchId: SESSION + ':ann::ben', games: { ann: 1, ben: 2 } }, confirmedFor(short));
assert.equal(tables.Matches[0].won_by, 'ben');

// Refusals change nothing.
const refuses = (pattern, setup, args) => {
  reset();
  if (setup) setup();
  const was = snapshot();
  writes.length = 0;
  const call = args || [SESSION, 128, swap, confirmedFor(context.previewResultCorrection.apply(null, args || [SESSION, 128, swap]))];
  assert.throws(() => context.correctResult.apply(null, call), pattern);
  assert.equal(snapshot(), was, 'nothing is written on a refusal: ' + pattern);
  assert.ok(!writes.some(entry => entry[0] === 'dispatch'), 'nothing is published on a refusal');
};
refuses(/changed since this correction was reviewed/, null, [SESSION, 128, swap, { ratings: { ann: 1, ben: 2 } }]);
refuses(/changed on another device/, null, [SESSION, 127, swap, { ratings: {} }]);
refuses(/2026-12-02 session is already finalized.*reopen it with its lock/, () => { tables.Sessions[1].status = 'finalized'; }, [SESSION, 128, swap, { ratings: {} }]);
refuses(/2026-11-30 Equalizer is already finalized/, () => {
  tables.Sessions[1] = { session_id: SESSION + '-equalizer', session_date: '2026-11-30', status: 'finalized', revision: 9, finalized_at: '2026-12-01T00:00:00Z' };
}, [SESSION, 128, swap, { ratings: {} }]);
refuses(/Ben's rating changed after this session was finalized/, () => { tables.Players[1].current_rating += 5; }, [SESSION, 128, swap, { ratings: {} }]);
refuses(/forfeit cannot be corrected/, () => { tables.Matches[0].forfeit = true; tables.Matches[0].forfeited_by = 'ben'; }, [SESSION, 128, swap, { ratings: {} }]);
refuses(/already recorded/, null, [SESSION, 128, { matchId: swap.matchId, games: { ann: 3, ben: 1 } }, { ratings: {} }]);
refuses(/finished match/, null, [SESSION, 128, { matchId: swap.matchId, games: { ann: 2, ben: 2 } }, { ratings: {} }]);
refuses(/from 0 to 3/, null, [SESSION, 128, { matchId: swap.matchId, games: { ann: 4, ben: 1 } }, { ratings: {} }]);
refuses(/not in this session/, null, [SESSION, 128, { matchId: 'nope', games: {} }, { ratings: {} }]);
refuses(/not finalized/, () => { tables.Sessions[0].status = 'active'; }, [SESSION, 128, swap, { ratings: {} }]);
refuses(/Equalizer results cannot be corrected/, null, [SESSION + '-equalizer', 1, swap, { ratings: {} }]);
refuses(/being published to the club site right now/, () => { publishing = { sessionId: SESSION, state: 'dispatched', dispatchedAt: Date.now() }; }, [SESSION, 128, swap, { ratings: {} }]);
refuses(/ledger does not match/, () => { tables.RatingLedger[0].rating_before = 1; }, [SESSION, 128, swap, { ratings: {} }]);

// A failure partway (each write fails once, as a timeout does) puts everything back, the record included, and says
// nothing was changed.
for (const step of ['record', 'session', 'Players', 'Matches']) {
  reset();
  const was = snapshot();
  const plan = context.previewResultCorrection(SESSION, 128, swap);
  failOn = step;
  assert.throws(() => context.correctResult(SESSION, 128, swap, confirmedFor(plan)), /Nothing was changed\. Try again/);
  failOn = '';
  assert.equal(snapshot(), was, 'a failure at ' + step + ' is rolled back');
  assert.ok(!writes.some(entry => entry[0] === 'dispatch'), 'nothing is published after a failure');
  assert.ok(writes.some(entry => entry[0] === 'audit' && entry[1] === 'correction_failed'), 'the failure is audited');
}

// The last write went through and only Google's reply was lost: the correction is complete, not rolled back.
reset();
failOn = 'session-reply';
const lost = context.correctResult(SESSION, 128, swap, confirmedFor(context.previewResultCorrection(SESSION, 128, swap)));
assert.equal(lost.session.revision, 129);
assert.equal(tables.ResultCorrections.length, 1);
assert.ok(writes.some(entry => entry[0] === 'dispatch'), 'a completed correction is published');

// While the night's own first publication is still on hold, that publication carries the correction.
reset();
publishing = { sessionId: SESSION, state: 'pending', dueAt: Date.now() + 60000 };
const held = context.correctResult(SESSION, 128, swap, confirmedFor(context.previewResultCorrection(SESSION, 128, swap)));
assert.equal(held.publish.started, false);
assert.match(held.publish.message, /still waiting/);
assert.ok(!writes.some(entry => entry[0] === 'dispatch'));

// If GitHub refuses, the correction stands and the desk says the next scheduled update publishes it.
reset();
dispatchError = 'GitHub rejected the token (expired or wrong).';
const unsent = context.correctResult(SESSION, 128, swap, confirmedFor(context.previewResultCorrection(SESSION, 128, swap)));
assert.equal(tables.Sessions[0].revision, 129);
assert.match(unsent.publish.message, /next scheduled update/);

console.log('Result correction checks passed');
