const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { projectFinalizedSession } = require('../scripts/lib/finalized-session');

// Server: finalizeSession writes the ledger first, rolls back a failure, repairs an earlier run that could not be
// rolled back, and logs every failure with a reference the desk can quote.
const SESSION = 'session-2026-10-07';
let tables;
let writes;
let fail;
let down;
let lockBusy;
const reset = () => {
  tables = {
    Players: [
      { player_id: 'a', display_name: 'Ava', current_rating: 1500, updated_at: 'old' },
      { player_id: 'b', display_name: 'Ben', current_rating: 1400, updated_at: 'old' },
      { player_id: 'c', display_name: 'Cy', current_rating: 1300, updated_at: 'old' },
      { player_id: 'd', display_name: 'Dee', current_rating: 1200, updated_at: 'old' }
    ],
    Sessions: [{ session_id: SESSION, session_date: '2026-10-07', status: 'active', revision: 4, created_at: 'then', updated_at: 'then', finalized_at: '' }],
    SessionPlayers: ['a', 'b', 'c'].map(id => ({ session_id: SESSION, player_id: id, group_number: 1, starting_rating: { a: 1500, b: 1400, c: 1300 }[id], promotion_from_group: '' })),
    Matches: [['a', 'b'], ['a', 'c'], ['b', 'c']].map(([one, two]) => ({
      match_id: SESSION + ':' + one + '::' + two, session_id: SESSION, group_number: 1, player_one_id: one, player_two_id: two,
      player_one_games: 3, player_two_games: 1, forfeit: false, forfeited_by: '', won_by: ''
    })),
    RatingLedger: [{ event_id: 'older:a', session_id: 'older', player_id: 'a', rating_before: 1490, adjustment: 10, rating_after: 1500 }]
  };
  writes = [];
  fail = () => false;
  down = false;
  lockBusy = false;
};
reset();

// A write fails when `fail` says so, and every write fails while Google is `down`.
const guard = (...entry) => {
  if (down || fail(...entry)) { down = down || !!fail.takesGoogleDown; throw new Error('Service Spreadsheets timed out'); }
  writes.push(entry);
};
// A failure that happens once, like a timeout.
const once = test => { let spent = false; return (...entry) => !spent && test(...entry) && (spent = true); };
const context = {
  LockService: { getScriptLock: () => ({ waitLock() { if (lockBusy) throw new Error('Lock timeout'); }, releaseLock() {} }) },
  appendAudit_: (...args) => { writes.push(['audit', ...args]); return '9b1c2d3e-aaaa-4bbb-8ccc-000000000000'; },
  schedulePublish_: id => writes.push(['publish', id]),
  ratingsSyncedThrough_: () => '2026-10-05',
  TABLES: {}
};
vm.createContext(context);
for (const file of ['RatingEngine.js', 'SessionIds.js', 'SessionService.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), context);
Object.assign(context, {
  rows_: name => tables[name].map((row, index) => ({ ...row, __row: index + 2 })),
  updateRow_: (name, rowNumber, changes) => { guard(name, rowNumber, changes); Object.assign(tables[name][rowNumber - 2], changes); },
  appendObjects_: (name, objects) => { guard('append', name, objects.length); tables[name] = tables[name].concat(objects.map(row => ({ ...row }))); },
  replaceSessionRows_: (name, sessionId, rows) => {
    guard('replace', name, rows.length);
    tables[name] = tables[name].filter(row => row.session_id !== sessionId).concat(rows.map(({ __row, ...row }) => row));
  },
  writeSessionRow_: (session, changes) => {
    guard('Sessions', session.__row, changes);
    const { __row, ...original } = session;
    tables.Sessions[session.__row - 2] = { ...original, ...changes };
  },
  flushSheets_: () => {},
  displayDate_: value => String(value),
  getSession: id => ({ sessionId: id, status: tables.Sessions[0].status, revision: tables.Sessions[0].revision })
});
const ratings = () => Object.fromEntries(tables.Players.map(player => [player.player_id, player.current_rating]));
const ledger = () => tables.RatingLedger.filter(row => row.session_id === SESSION);
const audits = action => writes.filter(entry => entry[0] === 'audit' && entry[1] === action);
// What the publication step will check: participants, scores and ledger all agree.
const publishable = () => projectFinalizedSession(tables.Sessions[0], tables.SessionPlayers, tables.Matches, ledger(), tables.Players);
const FINAL = { a: 1505, b: 1400, c: 1295, d: 1200 };

// The normal path: ledger, then ratings, then the session; only changed ratings are written.
let result = context.finalizeSession(SESSION, 4);
assert.equal(result.status, 'finalized');
assert.deepEqual(ratings(), FINAL);
assert.deepEqual(tables.Sessions[0].revision, 5);
const order = writes.filter(entry => entry[0] !== 'audit').map(entry => entry[0] === 'append' ? 'ledger' : entry[0]);
assert.deepEqual(order, ['ledger', 'Players', 'Players', 'Sessions', 'publish'], 'ledger first, session last; Ben is unchanged and not rewritten');
assert.equal(audits('finalize_started').length, 1);
assert.equal(audits('session_finalized').length, 1);
assert.equal(publishable().groups[0].players.length, 3);

// The same finalize again (its reply was lost): the result, not an error, and nothing written.
writes = [];
assert.equal(context.finalizeSession(SESSION, 4).status, 'finalized');
assert.equal(writes.length, 0);
assert.throws(() => context.finalizeSession(SESSION, 3), /already finalized\. Reload the page/);

// Refusals change nothing, are logged, and end with the AuditLog reference.
const refuses = (pattern, setup, revision) => {
  reset();
  setup();
  assert.throws(() => context.finalizeSession(SESSION, revision === undefined ? tables.Sessions[0].revision : revision), pattern);
  assert.deepEqual(writes.filter(entry => entry[0] !== 'audit'), [], 'nothing is written on a refusal');
  assert.equal(audits('finalize_failed').length, 1);
};
refuses(/changed on another device or tab.*\(Reference 9B1C2D3E\)$/, () => {}, 3);
refuses(/Ben's rating is 1410 now but was 1400 when this session was last saved.*Click Save to Sheets/, () => { tables.Players[1].current_rating = 1410; });
refuses(/Missing 1 round-robin match/, () => { tables.Matches.pop(); });
refuses(/already has results through 2026-10-07.*twice/, () => { context.ratingsSyncedThrough_ = () => '2026-10-07'; });
context.ratingsSyncedThrough_ = () => '2026-10-05';
refuses(/still finishing another change/, () => { lockBusy = true; });

// Google stops while writing ratings: everything is put back and the desk is told nothing changed.
reset();
fail = once((name, row) => name === 'Players' && row === 4);
assert.throws(() => context.finalizeSession(SESSION, 4), /stopped partway through finalizing \(Service Spreadsheets timed out\)\. Nothing was changed and the session is still open\..*\(Reference 9B1C2D3E\)$/);
assert.deepEqual(ratings(), { a: 1500, b: 1400, c: 1300, d: 1200 });
assert.equal(tables.Players[0].updated_at, 'old', 'the rollback restores updated_at too');
assert.equal(ledger().length, 0);
assert.deepEqual([tables.Sessions[0].status, tables.Sessions[0].revision], ['active', 4]);
let logged = audits('finalize_failed')[0][4];
assert.deepEqual([logged.step, logged.rolledBack, logged.error], ['player ratings', true, 'Service Spreadsheets timed out']);
fail = () => false;
assert.deepEqual(context.finalizeSession(SESSION, 4).status, 'finalized', 'trying again works');
assert.deepEqual(ratings(), FINAL);

// Google stops on the session write: the ratings and ledger are put back as well.
reset();
fail = once(name => name === 'Sessions');
assert.throws(() => context.finalizeSession(SESSION, 4), /Nothing was changed/);
assert.deepEqual([ratings(), ledger().length, tables.Sessions[0].status], [{ a: 1500, b: 1400, c: 1300, d: 1200 }, 0, 'active']);

// The Sessions row keeps refusing writes: Google confirms it is still open, so the rest is still undone.
reset();
fail = name => name === 'Sessions';
assert.throws(() => context.finalizeSession(SESSION, 4), /Nothing was changed/);
assert.deepEqual([ratings(), ledger().length, tables.Sessions[0].status], [{ a: 1500, b: 1400, c: 1300, d: 1200 }, 0, 'active']);

// The Sessions write went through but its reply failed, and the row cannot be put back: the finalized session keeps
// its ratings and ledger, so it stays consistent and publishable.
reset();
let flushes = 0;
context.flushSheets_ = () => { if (tables.Sessions[0].status === 'finalized' && !flushes++) throw new Error('Service Spreadsheets timed out'); };
fail = (name, row, changes) => name === 'Sessions' && !Object.keys(changes).length;
assert.throws(() => context.finalizeSession(SESSION, 4), /stopped at the last step of finalizing.*if the session shows the lock, it is finalized/);
assert.match(audits('finalize_failed')[0][4].rollbackError, /kept the ratings and ledger because the session may already be finalized/);
assert.deepEqual([ratings(), ledger().length, tables.Sessions[0].status], [FINAL, 3, 'finalized']);
assert.ok(publishable());
context.flushSheets_ = () => {};

// Google goes down mid-run and the rollback fails too. The ledger rows stay behind, so the next attempt repairs
// the run instead of applying the ratings twice, even after a save copied the half-applied ratings as starting ones.
reset();
fail = (name, row) => name === 'Players' && row === 4;
fail.takesGoogleDown = true;
assert.throws(() => context.finalizeSession(SESSION, 4), /some changes could not be undone\. Keep the paper sheets, reload the page, and click Finalize RR Results again: the next attempt repairs this one\./);
logged = audits('finalize_failed')[0][4];
assert.equal(logged.rolledBack, false);
assert.match(logged.rollbackError, /timed out/);
assert.deepEqual([ratings().a, ratings().c, ledger().length, tables.Sessions[0].status], [1505, 1300, 3, 'active'], 'half applied');
down = false;
fail = () => false;
tables.SessionPlayers.forEach(row => { row.starting_rating = ratings()[row.player_id]; });
tables.Sessions[0].revision = 5;
writes = [];
assert.equal(context.finalizeSession(SESSION, 5).status, 'finalized');
assert.deepEqual(ratings(), FINAL, 'each rating change is applied once');
assert.deepEqual(tables.SessionPlayers.map(row => row.starting_rating), [1500, 1400, 1300], 'the real starting ratings are put back');
assert.equal(ledger().length, 3);
assert.equal(audits('finalize_started')[0][4].repairing, 3);
assert.equal(publishable().groups[0].players.find(player => player.name === 'Ava').ratingAfter, 1505);
assert.equal(tables.RatingLedger.filter(row => row.session_id === 'older').length, 1, 'other sessions\' ledger rows are kept');

// An older run that applied every rating but never marked the session finalized (the case that blocked the desk).
// A player dropped from the session since then goes back to their rating before it.
reset();
tables.RatingLedger.push(
  { event_id: SESSION + ':a', session_id: SESSION, player_id: 'a', rating_before: 1500, adjustment: 5, rating_after: 1505 },
  { event_id: SESSION + ':b', session_id: SESSION, player_id: 'b', rating_before: 1400, adjustment: 0, rating_after: 1400 },
  { event_id: SESSION + ':c', session_id: SESSION, player_id: 'c', rating_before: 1300, adjustment: -5, rating_after: 1295 },
  { event_id: SESSION + ':d', session_id: SESSION, player_id: 'd', rating_before: 1200, adjustment: 9, rating_after: 1209 }
);
Object.assign(tables.Players[0], { current_rating: 1505 });
Object.assign(tables.Players[2], { current_rating: 1295 });
Object.assign(tables.Players[3], { current_rating: 1209 });
tables.SessionPlayers.forEach(row => { row.starting_rating = ratings()[row.player_id]; });
assert.equal(context.finalizeSession(SESSION, 4).status, 'finalized');
assert.deepEqual(ratings(), FINAL);
assert.deepEqual(ledger().map(row => row.player_id).sort(), ['a', 'b', 'c']);
assert.ok(publishable());

// If a rating moved since the interrupted run, an automatic repair could double-count, so it stops.
refuses(/earlier finalize of this session did not finish, and the rating of Ava has changed since \(1500 before, 1505 after, 1520 now\)/, () => {
  tables.RatingLedger.push({ event_id: SESSION + ':a', session_id: SESSION, player_id: 'a', rating_before: 1500, adjustment: 5, rating_after: 1505 });
  tables.Players[0].current_rating = 1520;
});

// A logging failure never hides the real error or turns a success into a failure.
reset();
context.appendAudit_ = () => { throw new Error('AuditLog is full'); };
assert.equal(context.finalizeSession(SESSION, 4).status, 'finalized');
reset();
tables.Matches.pop();
assert.throws(() => context.finalizeSession(SESSION, 4), error => /Missing 1 round-robin match/.test(error.message) && !/Reference/.test(error.message));
// replaceSessionRows_ is one write: rows that moved up never stay twice, and a failure leaves the table as it was.
const sheet = {
  rows: [['x-1', 'other'], ['s-1', 's'], ['s-2', 's'], ['x-2', 'other']],
  writes: 0,
  failNext: false,
  getLastRow: () => sheet.rows.filter(row => row.some(cell => cell !== '')).length + 1,
  getRange: (row, column, count) => ({
    setValues: values => {
      if (sheet.failNext) { sheet.failNext = false; throw new Error('Service Spreadsheets timed out'); }
      sheet.writes += 1;
      assert.equal(values.length, count);
      values.forEach((value, index) => { sheet.rows[row - 2 + index] = value; });
    },
    clearContent: () => { throw new Error('a rewrite never clears separately'); }
  })
};
const tableContext = { TABLES: { T: ['event_id', 'session_id'] }, SpreadsheetApp: { getActive: () => ({ getSheetByName: () => sheet }) } };
vm.createContext(tableContext);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'SessionService.js'), 'utf8'), tableContext);
tableContext.rows_ = () => sheet.rows.map(([event_id, session_id], index) => ({ event_id, session_id, __row: index + 2 })).filter(row => row.event_id !== '');
sheet.failNext = true;
assert.throws(() => tableContext.replaceSessionRows_('T', 's', [{ event_id: 's-1', session_id: 's' }]), /timed out/);
assert.deepEqual(sheet.rows.map(row => row[0]), ['x-1', 's-1', 's-2', 'x-2'], 'a failed rewrite changes nothing');
tableContext.replaceSessionRows_('T', 's', [{ event_id: 's-1', session_id: 's' }]);
assert.equal(sheet.writes, 1, 'one write');
assert.deepEqual(sheet.rows.map(row => row[0]), ['x-1', 'x-2', 's-1', ''], 'the table shrinks with no row left twice');
tableContext.replaceSessionRows_('T', 's', []);
assert.deepEqual(sheet.rows.map(row => row[0]), ['x-1', 'x-2', '', '']);
// Saves during a session write only that session's rows, so they stay quick as the tables grow.
const written = [];
const realGetRange = sheet.getRange;
sheet.getRange = (row, column, count) => { written.push([row, count]); return realGetRange(row, column, count); };
sheet.rows = [['x-1', 'other'], ['x-2', 'other']];
tableContext.replaceSessionRows_('T', 'n', [{ event_id: 'n-1', session_id: 'n' }, { event_id: 'n-2', session_id: 'n' }]);
assert.deepEqual(written.pop(), [4, 2], 'a new session is added at the end');
tableContext.replaceSessionRows_('T', 'n', [{ event_id: 'n-1', session_id: 'n' }, { event_id: 'n-2b', session_id: 'n' }]);
assert.deepEqual(written.pop(), [4, 2], 'a score change rewrites only that session\'s rows');
tableContext.replaceSessionRows_('T', 'n', [{ event_id: 'n-1', session_id: 'n' }, { event_id: 'n-2b', session_id: 'n' }, { event_id: 'n-3', session_id: 'n' }]);
assert.deepEqual(written.pop(), [4, 3], 'a session at the end of the table can grow in place');
tableContext.replaceSessionRows_('T', 'n', [{ event_id: 'n-1', session_id: 'n' }]);
assert.deepEqual(written.pop(), [4, 3], 'and shrink in place, blanking what it no longer needs');
assert.deepEqual(sheet.rows.map(row => row[0]), ['x-1', 'x-2', 'n-1', '', '']);
tableContext.replaceSessionRows_('T', 'other', [{ event_id: 'x-1', session_id: 'other' }]);
assert.deepEqual(written.pop(), [2, 3], 'an earlier session that changes size rewrites the table');
assert.deepEqual(sheet.rows.map(row => row[0]).slice(0, 3), ['n-1', 'x-1', ''], 'with no row left twice');
sheet.getRange = realGetRange;
// On load, ledger rows for an open session mean a finalize stopped partway; the desk is told.
reset();
context.listPlayers = () => [];
context.ratingsCheckedAt_ = () => '';
context.latestFinalizedSessionDate_ = () => '2026-10-05';
context.getSessionByDate = () => ({ sessionId: SESSION, status: tables.Sessions[0].status });
assert.equal(context.getAppState('2026-10-07').interruptedFinalize, false);
assert.equal(context.getAppState('2026-10-07').ratingsFinalizedThrough, '2026-10-05', 'the desk is told its own latest finalized session');
tables.RatingLedger.push({ event_id: SESSION + ':a', session_id: SESSION, player_id: 'a', rating_before: 1500, adjustment: 5, rating_after: 1505 });
assert.equal(context.getAppState('2026-10-07').interruptedFinalize, true);
tables.Sessions[0].status = 'finalized';
assert.equal(context.getAppState('2026-10-07').interruptedFinalize, false, 'a finalized session is expected to have ledger rows');
console.log('Finalize session checks passed');

// Page: the button cannot start a second finalize, and after an error the page asks Google what really happened.
const html = fs.readFileSync(path.join(__dirname, 'Index.html'), 'utf8');
const slice = (from, to) => html.slice(html.indexOf(from), html.indexOf(to, html.indexOf(from)));
const page = {
  state: { session: { sessionId: SESSION, status: 'active', revision: 4 }, matches: [] },
  loadedDate: '2026-10-07',
  lockBusy: '',
  O: { matchState: () => 'complete' },
  ask: async question => { page.asked.push(question.title); return page.answer(); },
  asked: [],
  answer: () => true,
  printState: () => JSON.stringify(page.state.matches),
  render: () => {},
  refreshPublish: () => {},
  renderFinalizeButton: () => { page.buttonStates.push(page.lockBusy); },
  load: async () => { page.loads += 1; },
  setStatus: (message, type) => { page.status = message; page.statusType = type || ''; },
  busyStatus: () => () => {},
  reportDeskProblem: (kind, message) => { page.reports.push(kind + ': ' + message); },
  document: { activeElement: null },
  save: async () => ({ sessionId: SESSION, revision: 4 })
};
vm.createContext(page);
vm.runInContext(slice('  async function finalize() {', '  window.cttcDesk = {'), page);
const run = async (finalizeReply, appStateReply) => {
  Object.assign(page, { calls: [], reports: [], buttonStates: [], asked: [], loads: 0, status: '', statusType: '' });
  page.call = (name, ...args) => {
    page.calls.push(name);
    if (name === 'finalizeSession' || name === 'reopenSession') return finalizeReply(args);
    if (name === 'getAppState') return appStateReply();
    throw new Error('unexpected ' + name);
  };
};
const deferred = () => { let resolve; let reject; const promise = new Promise((ok, bad) => { resolve = ok; reject = bad; }); return { promise, resolve, reject }; };

async function checkPage() {
  // A second click while the first is waiting on Google does nothing.
  const reply = deferred();
  await run(() => reply.promise);
  const first = page.finalize();
  await page.finalize();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(page.calls, ['finalizeSession'], 'only one finalize reaches Google');
  assert.equal(page.lockBusy, 'finalize');
  reply.resolve({ sessionId: SESSION, status: 'finalized', revision: 5 });
  await first;
  assert.equal(page.lockBusy, '');
  assert.deepEqual(page.buttonStates, ['finalize', '']);
  assert.match(page.status, /^Session finalized\./);

  // The reply was lost but Google finished: reported as success.
  page.state.session = { sessionId: SESSION, status: 'active', revision: 4 };
  await run(() => Promise.reject(new Error('NetworkError: Connection failure due to HTTP 0')), async () => ({ session: { sessionId: SESSION, status: 'finalized', revision: 5 } }));
  await page.finalize();
  assert.deepEqual(page.calls, ['finalizeSession', 'getAppState']);
  assert.match(page.status, /Session finalized\. Google Sheets confirmed it after a slow reply/);
  assert.equal(page.state.session.status, 'finalized');
  assert.deepEqual(page.reports, []);

  // Google shows the session finalized, but not from this page's revision (another device won the race).
  page.state.session = { sessionId: SESSION, status: 'active', revision: 4 };
  await run(() => Promise.reject(new Error('This session was changed on another device or tab after this page loaded it.')), async () => ({ session: { sessionId: SESSION, status: 'finalized', revision: 9 } }));
  await page.finalize();
  assert.match(page.status, /finalized from another device or tab, not from this page\. Reload/);
  assert.equal(page.state.session.revision, 4, 'the page does not pretend it finalized its own version');

  // A server refusal already carries its AuditLog reference: shown as is and not reported twice.
  page.state.session = { sessionId: SESSION, status: 'active', revision: 4 };
  await run(() => Promise.reject(new Error('Missing 1 round-robin match. (Reference 9B1C2D3E)')), async () => ({ session: { status: 'active' } }));
  await page.finalize();
  assert.equal(page.status, 'Not finalized: Missing 1 round-robin match. (Reference 9B1C2D3E)');
  assert.equal(page.statusType, 'error');
  assert.deepEqual(page.reports, []);
  assert.equal(page.lockBusy, '');

  // Google cannot be reached at all: the desk is told to reload before trying again, and the page reports it.
  await run(() => Promise.reject(new Error('Google did not respond')), () => Promise.reject(new Error('offline')));
  await page.finalize();
  assert.match(page.status, /^Not finalized: Google did not respond\. Google Sheets could not be reached to double-check, so reload the page before trying again\.$/);
  assert.deepEqual(page.reports, ['finalize failed: Google did not respond']);

  // What is finalized is what was on screen when the question was asked: the page keeps running while it is open.
  page.state.session = { sessionId: SESSION, status: 'active', revision: 4 };
  await run(() => Promise.reject(new Error('must not be asked')));
  page.answer = () => { page.state.matches = [{ playerOneGames: 3 }]; return true; };
  await page.finalize();
  assert.deepEqual(page.asked, ['Finalize this session?']);
  assert.deepEqual(page.calls, [], 'a score changed while the question was open: nothing reaches Google');
  assert.match(page.status, /^Not finalized: the groups or scores changed while the question was open/);
  assert.equal(page.lockBusy, '');
  page.state.matches = [];

  // Cancel changes nothing, for finalizing and for reopening, and leaves the button working.
  page.answer = () => false;
  await page.finalize();
  await page.reopen();
  assert.deepEqual(page.asked.slice(1), ['Finalize this session?', 'Reopen this session?']);
  assert.deepEqual(page.calls, []);
  assert.equal(page.lockBusy, '');
  page.answer = () => true;

  // Reopening has the same guard and the same check.
  page.state.session = { sessionId: SESSION, status: 'finalized', revision: 5 };
  const reopenReply = deferred();
  await run(() => reopenReply.promise);
  const reopening = page.reopen();
  await page.reopen();
  assert.deepEqual(page.calls, ['reopenSession']);
  reopenReply.reject(new Error('Service Spreadsheets timed out'));
  page.call = name => { page.calls.push(name); return Promise.resolve({ session: { sessionId: SESSION, status: 'active', revision: 6 } }); };
  await reopening;
  assert.equal(page.loads, 1);
  assert.match(page.status, /Session reopened and ratings restored \(Google Sheets confirmed it after a slow reply\)/);
  assert.equal(page.lockBusy, '');
  console.log('Finalize button and error recovery checks passed');
}
checkPage().catch(error => { console.error(error); process.exitCode = 1; });
