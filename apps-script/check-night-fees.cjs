// What a night costs (NightFees.js): the $10 first visit, the organizer's choice on the desk, and each night's member
// status, through the cash flow, the payment overview, Clover matching and the real desk page, on the whole-desk
// simulator (scripts/lib/desk-sim.js). Synthetic players only.
process.env.TZ = 'America/Los_Angeles';
const assert = require('node:assert/strict');
const sim = require('../scripts/lib/desk-sim');

const DATE = '2026-10-14';
const EARLIER = '2026-10-07';
const LATER = '2026-10-21';
const plain = value => JSON.parse(JSON.stringify(value));

(async () => {
  // ---------------------------------------------------------------------------------------------------------------
  // The fee for one night.
  const world = sim.createWorld({ seed: 77, players: 8 });
  const server = world.server;
  const ctx = server.context;
  const run = (name, ...args) => server.run(name, ...args);
  const runPlain = (name, ...args) => plain(run(name, ...args));
  assert.equal(run('nightFee_', 'visitor', false), 15);
  assert.equal(run('nightFee_', 'visitor', true), 10, 'a first visit is $10');
  assert.equal(run('nightFee_', 'member', true), 10);
  assert.equal(run('nightFee_', 'member', false), 10);
  assert.equal(run('nightFee_', 'junior', true), 5, 'a junior pays $5 on any night');
  assert.equal(run('nightFee_', undefined, false), 15, 'an archived player counts as a visitor');

  // ---------------------------------------------------------------------------------------------------------------
  // A player added tonight is on a first visit; players from the older records (created on another day) are not.
  const [ava, ben, cy, dee] = world.players.map(player => player.player_id);
  const added = run('addPlayer', 'New Example', 800);
  const roster = (date, ids) => ctx.appendObjects_('SessionPlayers', ids.map(id => ({ session_id: 'session-' + date, player_id: id, group_number: 1, starting_rating: 1500, promotion_from_group: '' })));
  roster(EARLIER, [ben]);
  roster(DATE, [added.playerId, ava, ben, cy, dee]);
  roster(LATER, [added.playerId, ben, cy]);
  const hasTab = () => !!server.spreadsheet.getSheetByName('FirstVisits');
  assert.deepEqual(runPlain('getPrivatePaymentOverview', DATE).firstVisitIds, [added.playerId], 'the payment overview names tonight\'s first visits');
  assert.deepEqual(runPlain('getPrivatePaymentOverview', LATER).firstVisitIds, [], 'the next night is not a first visit');
  assert.equal(hasTab(), false, 'reading never adds the FirstVisits tab');

  const day = (flow, date, id) => flow.days.find(item => item.date === date).playerList.find(player => player.name === ctx.findRow_('Players', 'player_id', id).display_name);
  let flow = plain(run('getCashFlow', EARLIER, LATER));
  assert.deepEqual(flow.fees, { junior: 5, member: 10, visitor: 15, intro: 10 });
  assert.deepEqual(day(flow, DATE, added.playerId), { name: 'New Example', status: 'visitor', firstVisit: true, kind: 'rr', method: '', owed: 10, collected: 0 });
  assert.equal(day(flow, LATER, added.playerId).owed, 15, 'after the first visit, the visitor fee');
  assert.equal(day(flow, LATER, added.playerId).firstVisit, false);
  assert.equal(day(flow, DATE, ava).owed, 15, 'a player from the older records with no earlier desk night pays the visitor fee');
  assert.equal(hasTab(), false);

  // ---------------------------------------------------------------------------------------------------------------
  // The organizer's choice wins, for that night only.
  assert.deepEqual(runPlain('setFirstVisit', DATE, added.playerId, false), []);
  assert.deepEqual(runPlain('setFirstVisit', DATE, ava, true), [ava]);
  assert.deepEqual(runPlain('setFirstVisit', DATE, ava, true), [ava], 'choosing again changes the same row');
  assert.equal(server.rows('FirstVisits').length, 2);
  assert.deepEqual(runPlain('getPrivatePaymentOverview', DATE).firstVisitIds, [ava]);
  flow = plain(run('getCashFlow', EARLIER, LATER));
  assert.equal(day(flow, DATE, added.playerId).owed, 15);
  assert.equal(day(flow, DATE, ava).owed, 10);
  assert.deepEqual(plain(server.audit.filter(entry => entry.action === 'first_visit_updated').map(entry => entry.details)), [
    { playerId: added.playerId, firstVisit: false }, { playerId: ava, firstVisit: true }, { playerId: ava, firstVisit: true }
  ]);
  assert.throws(() => run('setFirstVisit', DATE, ava, 'yes'), /Valid player and first visit required/);
  assert.throws(() => run('setFirstVisit', DATE, 'player-nobody', true), /Unknown or inactive player/);
  assert.throws(() => run('setFirstVisit', 'tonight', ava, true), /date/i);
  run('setFirstVisit', DATE, added.playerId, true);
  run('setFirstVisit', DATE, ava, false);

  // ---------------------------------------------------------------------------------------------------------------
  // Each night's status. Ben joined on 10/18 (between DATE and LATER); Cy has been a member since before the desk kept a
  // record of changes; Dee is a junior.
  run('nameLinkRows_');
  ctx.appendObjects_('NameLinks', [{ kind: 'junior', name: 'Dee Example', linked_name: '' }]);
  run('ensureMemberStatusTable_');
  ctx.appendObjects_('MemberStatus', [{ player_id: ben, status: 'member', updated_at: new Date() }, { player_id: cy, status: 'member', updated_at: new Date() }]);
  ctx.appendObjects_('AuditLog', [{ event_id: 'sim-join', event_time: new Date('2026-10-18T19:10:00-07:00'), actor: 'sim', action: 'member_status_updated', entity_type: 'player', entity_id: ben, details_json: JSON.stringify({ status: 'member', linked: [] }) }]);
  flow = plain(run('getCashFlow', EARLIER, LATER));
  assert.deepEqual([EARLIER, DATE, LATER].map(date => [day(flow, date, ben).status, day(flow, date, ben).owed]), [['visitor', 15], ['visitor', 15], ['member', 10]], 'a visitor who joined later is a visitor on the nights before');
  assert.deepEqual([DATE, LATER].map(date => day(flow, date, cy).owed), [10, 10]);
  assert.deepEqual([day(flow, DATE, dee).status, day(flow, DATE, dee).owed], ['junior', 5]);
  const statusesOn = run('memberStatusFinder_', { [ben]: 'visitor' }, [], [], [
    { action: 'member_status_updated', entity_id: ben, event_time: new Date('2026-10-10T19:00:00-07:00'), details_json: '{"status":"member"}' },
    { action: 'member_status_updated', entity_id: ben, event_time: new Date('2026-10-17T19:00:00-07:00'), details_json: '{"status":"unclassified"}' }
  ]);
  assert.deepEqual([EARLIER, DATE, LATER].map(date => String(statusesOn(date)[ben])), ['visitor', 'member', 'visitor'], 'the last change by the end of each night');

  // ---------------------------------------------------------------------------------------------------------------
  // Clover: a first visit's $10 card payment fits the newcomer, and a card learns from it.
  assert.equal(run('cloverFee_', added.playerId, { statuses: { [added.playerId]: 'visitor' }, firstVisits: { [added.playerId]: true } }), 10);
  assert.equal(run('cloverFee_', added.playerId, { statuses: { [added.playerId]: 'visitor' } }), 15);
  const card = { kind: 'card', state: 'paid', net: 1000, brand: 'VISA', first6: '411111', last4: '1234', customer: null, time: 1 };
  const learned = plain(run('cloverLearnCards_', [{ date: DATE, payments: [card], credit: [added.playerId, ava], statuses: { [added.playerId]: 'visitor', [ava]: 'visitor' }, firstVisits: { [added.playerId]: true } }], {}, {}));
  assert.deepEqual(learned.links, { 'card:VISA|411111|1234': added.playerId }, 'the $10 card is the newcomer\'s, not the $15 visitor\'s');

  // ---------------------------------------------------------------------------------------------------------------
  // The desk page: a player added at the desk shows 1st, and the payment menu changes it for the night.
  const desk = sim.createWorld({ seed: 78, players: 6 });
  desk.server.run('nameLinkRows_');
  desk.server.context.appendObjects_('NameLinks', [{ kind: 'junior', name: 'Cy Example', linked_name: '' }]);
  const device = desk.device();
  const tab = device.open();
  await desk.clock.run(15000);
  desk.players.slice(0, 3).forEach(player => tab.addPlayer(player.player_id));
  await desk.clock.run(20000);
  const doc = tab.window.document;
  doc.getElementById('new-name').value = 'Newer Example';
  doc.getElementById('new-rating').value = '700';
  doc.getElementById('new-player').dispatchEvent(new tab.window.Event('submit', { bubbles: true, cancelable: true }));
  await desk.clock.run(15000);
  tab.click(doc.querySelector('.new-player-choice [data-place="rr"]'));
  await desk.clock.run(15000);
  const newer = desk.server.rows('Players').find(row => row.display_name === 'Newer Example').player_id;
  const row = (page, id) => page.window.document.querySelector('[data-payment-player="' + id + '"]').parentNode;
  const badge = (page, id) => row(page, id).querySelector('.member-badge');
  const firstButton = (page, id) => row(page, id).querySelector('.payment-options .first-visit');
  assert.equal(badge(tab, newer).textContent, '1st', 'a player added tonight shows 1st');
  assert.match(badge(tab, newer).getAttribute('data-tip'), /first visit: \$10 tonight/);
  assert.equal(firstButton(tab, newer).getAttribute('aria-pressed'), 'true');
  assert.equal(firstButton(tab, newer).textContent, 'First visit $10 ✓');
  assert.match(row(tab, newer).querySelector('.payment-trigger').title, /first visit, \$10/);
  const old = desk.players[0].player_id;
  assert.equal(badge(tab, old).textContent, 'V');
  assert.equal(firstButton(tab, old).getAttribute('aria-pressed'), 'false');
  const junior = desk.players[2].player_id;
  assert.equal(badge(tab, junior).textContent, 'J');
  assert.equal(firstButton(tab, junior).hidden, true, 'a junior pays $5 on any night: no first-visit choice');

  firstButton(tab, newer).dispatchEvent(new tab.window.MouseEvent('click', { bubbles: true, detail: 1 }));
  firstButton(tab, old).dispatchEvent(new tab.window.MouseEvent('click', { bubbles: true, detail: 1 }));
  assert.equal(badge(tab, newer).textContent, 'V', 'the badge changes at once');
  assert.equal(badge(tab, old).textContent, '1st');
  await desk.clock.run(30000);
  assert.deepEqual(plain(desk.server.rows('FirstVisits').map(entry => [entry.player_id, entry.first_visit])), [[newer, false], [old, true]]);
  assert.equal(firstButton(tab, old).getAttribute('aria-pressed'), 'true', 'Google\'s answer agrees with the page');
  assert.deepEqual(tab.errors, []);

  // A page opened afresh shows what Google holds.
  const fresh = desk.device().open();
  await desk.clock.run(30000);
  assert.equal(badge(fresh, newer).textContent, 'V');
  assert.equal(badge(fresh, old).textContent, '1st');
  assert.equal(firstButton(fresh, old).getAttribute('aria-pressed'), 'true');
  assert.deepEqual(fresh.errors, []);

  // ---------------------------------------------------------------------------------------------------------------
  // The Friday and Saturday special on the desk page: everyone pays $5, no first-visit fee to choose, and the confirmed
  // volunteers in the free spots (the volunteer app's Signups tab) show FREE on their payment button and pay nothing.
  const FRIDAY = '2026-11-20';
  const club = sim.createWorld({ seed: 79, players: 6, date: FRIDAY });
  const [opener, closer, waiting, paying] = club.players.map(player => player.player_id);
  const nameOf = id => club.players.find(player => player.player_id === id).display_name;
  const signup = (n, id, position, status, minutes) => ['s' + n, 'b', FRIDAY, position, '', id, nameOf(id), 'v' + n + '@example.com', status,
    new Date(Date.parse('2026-11-01T10:00:00Z') + minutes * 60000).toISOString(), status === 'pending' ? String(Date.parse('2026-11-30T00:00:00Z')) : '', ''];
  const staffing = [['signup_id', 'batch_id', 'date', 'position', 'finalize', 'player_id', 'name', 'email', 'status', 'created_at', 'expires_at', 'confirmed_at'],
    signup(1, opener, 'desk', 'confirmed', 1), signup(2, waiting, 'tables', 'pending', 2), signup(3, paying, 'tables', 'confirmed', 3), signup(4, closer, 'lockup', 'confirmed', 4)];
  club.server.properties.CTTC_STAFFING_DB_ID = 'staffing-sheet';
  club.server.context.SpreadsheetApp.openById = id => {
    assert.equal(id, 'staffing-sheet');
    return { getSheetByName: name => (name === 'Signups' ? { getDataRange: () => ({ getValues: () => staffing.map(line => line.slice()) }) } : null) };
  };
  const overview = plain(club.server.run('getPrivatePaymentOverview', FRIDAY));
  assert.deepEqual(overview.special, { fee: 5 });
  assert.deepEqual(overview.freeVolunteers, { [opener]: 'open', [closer]: 'close' }, 'the waiting volunteer is not free until they confirm');
  const page = club.device().open();
  await club.clock.run(15000);
  [opener, closer, waiting, paying].forEach(id => page.addPlayer(id));
  await club.clock.run(30000);
  const pageRow = id => page.window.document.querySelector('[data-payment-player="' + id + '"]').parentNode;
  const trigger = id => pageRow(id).querySelector('.payment-trigger');
  assert.equal(trigger(opener).textContent, '★ FREE', 'a free volunteer\'s button says so');
  assert.equal(pageRow(opener).querySelector('.free-star').hidden, false, 'a gold star by the name');
  assert.equal(pageRow(paying).querySelector('.free-star'), null, 'no star for anyone else');
  assert.ok(pageRow(opener).querySelector('.payment-control').classList.contains('free'));
  assert.match(trigger(opener).title, /Plays free tonight: one of the first 2 volunteers to open\. Nothing to collect\./);
  assert.match(trigger(closer).title, /first 2 volunteers to close/);
  assert.equal(trigger(paying).textContent, 'Payment');
  assert.match(trigger(paying).title, /\$5 tonight \(Friday and Saturday special\)/);
  assert.equal(pageRow(paying).querySelector('.payment-options .first-visit').hidden, true, 'no first-visit fee on a special night');
  assert.equal(page.window.cttcPayments.status(opener).paid, true, 'the player board counts a free volunteer as settled');
  const section = page.window.document.querySelector('.volunteer-signups');
  assert.match(section.querySelector('.special-note').textContent, /everyone pays \$5 tonight\. The first 2 volunteers to open and the first 2 to close play free, passing over Zeffy pass holders \(2 tonight, marked ★ here, by their name and on their payment button\)/);
  const tags = [...section.querySelectorAll('li')].map(item => [item.querySelector('strong').firstChild.textContent, (item.querySelector('.free-tag') || {}).textContent || '']);
  assert.deepEqual(tags.sort(), [[nameOf(closer), '★ PLAYS FREE'], [nameOf(opener), '★ PLAYS FREE'], [nameOf(paying), ''], [nameOf(waiting), '★ FREE if confirmed']].sort());
  assert.deepEqual(page.errors, []);
  // The cash flow page: $5 each, nothing from the free volunteers.
  const fridayFlow = plain(club.server.run('getCashFlow', FRIDAY, FRIDAY));
  const owed = {};
  fridayFlow.days[0].playerList.forEach(player => { owed[player.name] = [player.owed, !!player.volunteer]; });
  assert.deepEqual(owed, { [nameOf(opener)]: [0, true], [nameOf(closer)]: [0, true], [nameOf(waiting)]: [5, false], [nameOf(paying)]: [5, false] });

  // A night free for everyone (Christmas Day 2026, fee 0): every button says so and opens nothing, a banner says it once,
  // nobody owes or counts as unpaid, a volunteer needs no free spot, and the $5 special is back the day after.
  const CHRISTMAS = '2026-12-25';
  assert.deepEqual(['2026-12-24', CHRISTMAS, '2026-12-26'].map(date => ['visitor', 'member', 'junior'].map(status => ctx.nightFee_(status, false, date))), [[15, 10, 5], [0, 0, 0], [5, 5, 5]]);
  assert.equal(ctx.nightFee_('visitor', true, CHRISTMAS), 0, 'a first visit too');
  // At 7 PM Pacific, when it is already December 26 in UTC (start is in daylight time, an hour ahead of December's).
  const party = sim.createWorld({ seed: 80, players: 5, date: CHRISTMAS, start: '20:00' });
  assert.equal(new Date(party.clock.now()).toISOString(), '2026-12-26T03:00:00.000Z');
  const [guest, volunteer, payer] = party.players.map(player => player.player_id);
  party.server.properties.CTTC_STAFFING_DB_ID = 'staffing-sheet';
  const xmasRow = signup(9, volunteer, 'desk', 'confirmed', 1);
  xmasRow[2] = CHRISTMAS;
  party.server.context.SpreadsheetApp.openById = () => ({ getSheetByName: name => (name === 'Signups' ? { getDataRange: () => ({ getValues: () => [staffing[0].slice(), xmasRow.slice()] }) } : null) });
  const gift = plain(party.server.run('getPrivatePaymentOverview', CHRISTMAS));
  assert.deepEqual(gift.special, { fee: 0, icon: '🎄', greeting: 'Merry Christmas!' });
  assert.deepEqual(gift.freeVolunteers, {}, 'no free spots to earn: everyone is free');
  const tree = party.device().open();
  await party.clock.run(15000);
  [guest, volunteer, payer].forEach(id => tree.addPlayer(id));
  await party.clock.run(30000);
  const xdoc = tree.window.document;
  const control = id => xdoc.querySelector('[data-payment-player="' + id + '"]');
  [guest, volunteer, payer].forEach(id => {
    const button = control(id).querySelector('.payment-trigger');
    assert.equal(button.textContent, '🎄 Free!');
    assert.equal(button.disabled, true, 'no list to record a payment from');
    assert.equal(button.title, 'Everyone plays free tonight. Nothing to collect.');
    button.click();
    assert.ok(!control(id).classList.contains('open'));
    assert.equal(tree.window.cttcPayments.status(id).paid, true, 'the Player board shows nobody as unpaid');
  });
  assert.equal(xdoc.querySelector('.free-star:not([hidden])'), null);
  assert.equal(xdoc.querySelector('#free-night').hidden, false);
  assert.match(xdoc.querySelector('#free-night').textContent, /🎄Merry Christmas! Everyone plays free tonight\.Nothing to collect: just check people in\. Coaches still charge/);
  assert.match(xdoc.querySelector('.volunteer-signups .special-note').textContent, /^🎄 Merry Christmas! Everyone plays free tonight, volunteers included\.$/);
  assert.ok(!/\$5 tonight|\$0/.test(xdoc.body.textContent + [...xdoc.querySelectorAll('[title],[data-tip]')].map(el => el.title + el.getAttribute('data-tip')).join(' ')), 'no price anywhere on the page');
  let xday = plain(party.server.run('getCashFlow', CHRISTMAS, CHRISTMAS)).days[0];
  assert.deepEqual([xday.players, xday.free.count, xday.unpaid.count, xday.outstanding, xday.due], [3, 3, 0, 0, 0], 'attendance counts, nobody owes');
  // Money recorded anyway stays in view, so it can be put right.
  party.server.run('setSessionPayment', CHRISTMAS, payer, 'cash');
  tree.window.cttcPayments.refresh();
  await party.clock.run(20000);
  assert.equal(control(payer).querySelector('.payment-trigger').textContent, 'Cash ✓');
  assert.equal(control(payer).querySelector('.payment-trigger').disabled, false, 'its list opens, to set it back to Unpaid');
  assert.equal(control(guest).querySelector('.payment-trigger').textContent, '🎄 Free!');
  assert.deepEqual(tree.errors, []);
  assert.equal(page.window.document.querySelector('#free-night').hidden, true, 'no banner on a $5 night');
  // The desk opens on the club's date (Pacific) on a laptop set to any time zone: Friday until midnight, then Saturday.
  const todayCode = / {2}function today\(\) \{\n[\s\S]*?\n {2}\}/.exec(require('node:fs').readFileSync(__dirname + '/Index.html', 'utf8'))[0];
  for (const zone of ['UTC', 'Asia/Tokyo', 'America/Los_Angeles']) {
    process.env.TZ = zone;
    for (const [instant, date] of [['2026-12-25T00:01:00-08:00', CHRISTMAS], ['2026-12-25T19:00:00-08:00', CHRISTMAS], ['2026-12-25T23:59:00-08:00', CHRISTMAS], ['2026-12-26T00:01:00-08:00', '2026-12-26']]) {
      const At = class extends Date { constructor(...args) { super(...(args.length ? args : [instant])); } };
      assert.equal(new Function('Date', todayCode + '; return today();')(At), date, instant + ' on a laptop in ' + zone);
    }
  }

  console.log('Night fee checks passed: first visits, the organizer\'s choice, each night\'s status, Clover, the desk page, the Friday and Saturday special');
})().catch(error => { console.error(error); process.exit(1); });
