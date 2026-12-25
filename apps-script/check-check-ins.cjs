// The check-in list (CheckIns.js and the page): a click at the desk becomes one row with the time of the click, apart from
// the saves, through a dropped connection, a lost answer and a laptop whose clock is wrong. The real page and server on a
// simulated Google (scripts/lib/desk-sim.js). Synthetic players only.
const assert = require('node:assert/strict');
const sim = require('../scripts/lib/desk-sim');

const DATE = '2026-10-14';
(async () => {
  const world = sim.createWorld({ seed: 7 });
  const device = world.device();
  const tab = device.open();
  const run = ms => world.clock.run(ms);
  const rows = () => (world.server.spreadsheet.getSheetByName('CheckIns') ? world.server.rows('CheckIns') : []);
  const lines = () => world.server.rows('AuditLog').filter(row => row.action === 'check_ins').map(row => JSON.parse(row.details_json));
  const kept = () => JSON.parse(tab.window.localStorage.getItem('cttc-check-ins-v1') || '[]');
  const [a, b, c, d] = world.players.map(player => player.player_id);
  await run(15000);

  // Two signed in 20 seconds apart, one taken out: three rows, each at its click, and one line of counts.
  const first = world.clock.now();
  tab.addPlayer(a); await run(20000); tab.addPlayer(b); tab.removePlayer(a);
  assert.equal(rows().length, 0, 'nothing is sent with the click');
  await run(60000);
  assert.deepEqual(rows().map(row => [row.player_id, row.action, row.event, row.how]), [[a, 'in', 'rr', 'directory'], [b, 'in', 'rr', 'directory'], [a, 'out', 'rr', 'directory']]);
  const at = rows().map(row => new Date(row.at).getTime());
  assert.ok(Math.abs(at[0] - first) < 2000 && Math.abs(at[1] - at[0] - 20000) < 2000, 'the time is the click\'s, not the save\'s');
  assert.ok(rows().every(row => new Date(row.session_date).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }) === DATE));
  assert.equal(lines().length, 1);
  assert.deepEqual([lines()[0].signedIn, lines()[0].takenOut, lines()[0].directory], [2, 1, 2]);
  assert.doesNotMatch(JSON.stringify(lines()), /player-|Example/, 'the log has counts, never who');
  assert.deepEqual(kept(), [], 'and this computer forgets what Google has');

  // The same batch again (its answer was lost): written once.
  const { logCheckIns } = world.server.context;
  const batch = [{ id: 'again00001', date: DATE, playerId: c, action: 'in', event: 'open', how: 'text', at: world.clock.now() }];
  logCheckIns(batch, world.clock.now()); logCheckIns(batch, world.clock.now());
  assert.equal(rows().filter(row => row.id === 'again00001').length, 1);
  assert.equal(lines().length, 2);

  // A laptop an hour slow is put right; nonsense is left out and fails nothing.
  logCheckIns([{ id: 'slowclock1', date: DATE, playerId: d, action: 'in', event: 'rr', how: 'payment', at: world.clock.now() - 3600000 - 30000 }], world.clock.now() - 3600000);
  assert.ok(Math.abs(new Date(rows().pop().at).getTime() - (world.clock.now() - 30000)) < 1000);
  assert.equal(lines().pop().clockOffS, 3600);
  const before = rows().length;
  for (const bad of [null, 'x', [null], [{ id: '=1+1', date: DATE, playerId: a, action: 'in', event: 'rr', at: 1 }], [{ id: 'goodid0001', date: 'today', playerId: a, action: 'in', event: 'rr', at: 1 }]]) assert.equal(logCheckIns(bad, 0), true);
  assert.equal(rows().length, before);

  // A past night opened to correct it: adding someone there is not an arrival.
  tab.loadDate('2026-10-12'); await run(20000);
  assert.equal(kept().length, 0);
  assert.deepEqual(tab.errors, []);
  console.log('Check-in list checks passed');
})().catch(error => { console.error(error); process.exit(1); });
