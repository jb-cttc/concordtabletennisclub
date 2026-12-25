// The desk's Clover section on the server (CloverPayments.js): the check that matches and records, matching by hand,
// undo, setting a payment aside, refunds, and the dry run before CLOVER_ENABLED. It runs the real payment, Zeffy,
// member status and Open Play code on an in-memory Sheet. All names, cards and amounts are made up.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const tz = 'America/Los_Angeles';
const formatDate = (date, timeZone, pattern) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit', hour12: true })
    .formatToParts(date).map(part => [part.type, part.value]));
  if (pattern === 'yyyy-MM-dd') return parts.year + '-' + parts.month + '-' + parts.day;
  if (pattern === 'h:mm a') return parts.hour + ':' + parts.minute + ' ' + parts.dayPeriod;
  throw new Error('unexpected pattern ' + pattern);
};

const tables = {};
const sheets = {};
function sheet(name) {
  return sheets[name] || (sheets[name] = { deleteRow: row => { tables[name].splice(row - 2, 1); } });
}
const properties = {};
let cache = {};
let clover = { payments: [] };
const audits = [];
const route = request => {
  const path = new URL(request.url).pathname.replace(/^\/v3\/merchants\/[^/]+/, '');
  const body = path === '/payments' ? { elements: clover.payments } : path === '/orders' ? { elements: [] } : {};
  return { getResponseCode: () => 200, getContentText: () => JSON.stringify(body) };
};
const context = {
  console,
  TABLES: {},
  SpreadsheetApp: { getActive: () => ({ getSheetByName: name => (tables[name] ? sheet(name) : null), insertSheet: name => { tables[name] = []; return sheet(name); } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, hasLock: () => false, releaseLock() {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: key => (key in properties ? properties[key] : null), setProperty() {} }) },
  CacheService: { getScriptCache: () => ({
    get: key => cache[key] || null, put: (key, value) => { cache[key] = value; },
    getAll: keys => Object.fromEntries(keys.filter(key => cache[key]).map(key => [key, cache[key]])), putAll: values => Object.assign(cache, values)
  }) },
  UrlFetchApp: { fetchAll: requests => requests.map(route) },
  GmailApp: { search: () => [] },
  Session: { getScriptTimeZone: () => tz, getActiveUser: () => ({ getEmail: () => 'desk@example.test' }) },
  Utilities: { formatDate, getUuid: () => String(Math.random()).slice(2), sleep() {} },
  ScriptApp: { getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/TEST/dev' }) },
  HtmlService: {}
};
// The desk's clock: matches are recorded by themselves only on tonight's date (or last night's).
let clock = Date.parse('2026-11-03T04:00:00Z');
context.Date = class extends Date {
  constructor(...args) { if (args.length) super(...args); else super(clock); }
  static now() { return clock; }
};
vm.createContext(context);
for (const file of ['Code.js', 'SessionIds.js', 'SessionService.js', 'LinkedNames.js', 'MemberStatus.js', 'PrivatePayments.js', 'ZeffyTracking.js', 'OpenPlay.js', 'CashFlow.js', 'NightFees.js', 'CloverPayments.js', 'PrepayWatch.js']) {
  vm.runInContext(fs.readFileSync(__dirname + '/' + file, 'utf8'), context, { filename: file });
}
context.rows_ = name => {
  if (!tables[name]) throw new Error('Missing database table: ' + name);
  return tables[name].map((row, index) => Object.assign({ __row: index + 2 }, row));
};
context.appendObjects_ = (name, objects) => { objects.forEach(object => tables[name].push(Object.assign({}, object))); };
context.updateRow_ = (name, row, changes) => { Object.assign(tables[name][row - 2], changes); };
context.ensureHeader_ = () => {};
context.formatTable_ = () => {};
context.appendAudit_ = (action, type, id, details) => { audits.push({ action, details }); return ''; };
const plain = value => JSON.parse(JSON.stringify(value));

const people = { p1: 'Avery Park', p2: 'Blake Stone', p3: 'Casey Stone', p4: 'Drew Lane', p5: 'Emery Wu', p6: 'Gray Ito' };
tables.Players = Object.keys(people).map(id => ({ player_id: id, display_name: people[id], current_rating: 1500, active: true }));
tables.Aliases = [];
tables.NameLinks = [{ kind: 'junior', name: 'Casey Stone', linked_name: 'Blake Stone' }];
tables.MemberStatus = [{ player_id: 'p1', status: 'member' }, { player_id: 'p2', status: 'member' }, { player_id: 'p4', status: 'member' }, { player_id: 'p6', status: 'member' }];
tables.ZeffyPasses = [{ player_id: 'p6', player_name: 'Gray Ito', active: true }];
tables.ZeffyPayments = [];
tables.SessionPayments = [];
tables.OpenPlay = [];
const DATE = '2026-11-02';
const NEXT = '2026-11-04';
tables.SessionPlayers = ['p1', 'p2', 'p3', 'p4', 'p6'].map(id => ({ session_id: 'session-' + DATE, player_id: id }))
  .concat(['p1', 'p4', 'p5'].map(id => ({ session_id: 'session-' + NEXT, player_id: id })));
properties.CLOVER_API_TOKEN = 'test-token';
properties.CLOVER_MERCHANT_ID = 'ABC123DEF4567';
// Paying ahead on the site is failing tonight (PrepayWatch.js): the section can say so, for that night only.
properties.CTTC_PREPAY_WATCH = JSON.stringify({ failing: { date: DATE, tries: 3, refs: ['P1', 'P2'] } });
assert.deepEqual(desk(DATE).prepayTrouble, { tries: 3, people: 2 });
delete properties.CTTC_PREPAY_WATCH;
assert.equal(desk(DATE).prepayTrouble, null);

const at = (date, minute) => Date.parse(date + 'T00:00:00Z') + 86400000 + 2 * 3600000 + minute * 60000;
const payment = (id, date, minute, dollars, card, extra) => Object.assign({
  id, amount: dollars * 100, result: 'SUCCESS', createdTime: at(date, minute), order: { id: 'O-' + id },
  cardTransaction: Object.assign({ cardType: 'VISA', first6: '411111', last4: '1234', cardholderName: '' }, card), tender: { label: 'Credit Card' }
}, extra);
const desk = date => { cache = {}; return plain(context.getCloverDesk(date)); };
const item = (state, id) => state.items.find(entry => entry.id === id);
const method = (date, playerId) => (tables.SessionPayments.find(row => row.session_id === 'session-' + date && row.player_id === playerId) || {}).method;

// Not connected yet: the section says what to add.
delete properties.CLOVER_MERCHANT_ID;
assert.equal(desk(DATE).connected, false);
assert.match(desk(DATE).problem, /CLOVER_MERCHANT_ID/);
properties.CLOVER_MERCHANT_ID = 'ABC123DEF4567';

// Dry run: the desk shows what it would do and writes nothing.
clover.payments = [
  payment('A', DATE, 1, 10, { cardholderName: 'PARK/AVERY', last4: '1111' }),
  payment('B', DATE, 4, 15, { last4: '2222', cardholderName: 'VISA CARDHOLDER' }),
  payment('C', DATE, 6, 10, { cardholderName: 'DREW LANE', last4: '3333' }, { refunds: { elements: [{ amount: 1000 }] } }),
  payment('D', DATE, 8, 10, { last4: '4444' }),
  payment('E', DATE, 9, 10, { cardholderName: 'GRAY ITO', last4: '5555' })
];
let state = desk(DATE);
assert.equal(state.enabled, false);
assert.deepEqual(state.items.map(entry => entry.id), ['E', 'D', 'C', 'B', 'A'], 'newest first');
assert.deepEqual([item(state, 'A').state, item(state, 'A').recorded, item(state, 'A').playerIds], ['matched', false, ['p1']], 'would match, not recorded');
assert.equal(item(state, 'C').state, 'ignored', 'a refund is left alone');
assert.equal(item(state, 'B').cardholder, '', 'no name on the card');
assert.equal(item(state, 'E').state, 'needs-action', 'a Zeffy pass holder paying is asked about');
assert.equal(state.names.p3, 'Casey Stone', 'names for every checked-in player, for choosing by hand');
assert.equal(state.fees.p3, 5, 'Casey is a junior');
assert.equal(state.pageUrl, 'https://script.google.com/macros/s/TEST/dev?view=clover');
assert.ok(!('CloverMatches' in tables) && !('CloverLinks' in tables), 'the dry run adds no tabs');
assert.equal(tables.SessionPayments.length, 0, 'and records no payments');
assert.throws(() => context.matchCloverPayment(DATE, 'D', ['p4'], true), /Clover matching is off/);
assert.throws(() => context.unmatchCloverPayment(DATE, 'A'), /Clover matching is off/);
assert.throws(() => context.setAsideCloverPayment(DATE, 'D'), /Clover matching is off/);
assert.throws(() => context.saveCloverCards([{ key: 'card:VISA|411111|9999', playerId: 'p5' }]), /Clover matching is off/, 'saving learned cards waits for CLOVER_ENABLED too');

// Switched on: the check records the match as Credit, once, and remembers the card it was matched by name.
properties.CLOVER_ENABLED = 'true';
state = desk(DATE);
assert.deepEqual([item(state, 'A').state, item(state, 'A').recorded, item(state, 'A').reason], ['matched', true, 'name']);
assert.equal(method(DATE, 'p1'), 'credit');
assert.equal(tables.CloverMatches.length, 1);
assert.deepEqual(plain(tables.CloverLinks.map(row => [row.link_key, row.player_id, row.source])), [['card:VISA|411111|1111', 'p1', 'name']]);
state = desk(DATE);
assert.equal(tables.CloverMatches.length, 1, 'checking again records nothing twice');
assert.equal(audits.filter(entry => entry.action === 'clover_payment_matched').length, 1);

// By hand: one payment for two players (Blake paid $15 for himself and his junior Casey). No card is linked.
state = plain(context.matchCloverPayment(DATE, 'B', ['p2', 'p3'], true));
assert.deepEqual([item(state, 'B').state, item(state, 'B').reason, item(state, 'B').playerIds], ['matched', 'hand', ['p2', 'p3']]);
assert.deepEqual([method(DATE, 'p2'), method(DATE, 'p3')], ['credit', 'credit']);
assert.equal(tables.CloverLinks.length, 1, 'which of two players owns the card is not known');
assert.throws(() => context.matchCloverPayment(DATE, 'B', ['p4'], true), /already matched/);
assert.throws(() => context.matchCloverPayment(DATE, 'D', ['p2'], true), /Already has a Clover payment tonight/);
assert.throws(() => context.matchCloverPayment(DATE, 'D', ['p6'], true), /Zeffy play pass covers/);
assert.throws(() => context.matchCloverPayment(DATE, 'C', ['p4'], true), /Not a completed card payment/);
assert.throws(() => context.matchCloverPayment(DATE, 'Z', ['p4'], true), /no such payment/);
assert.throws(() => context.matchCloverPayment(DATE, 'D', [], true), /Choose who/);

// By hand, remembered: Drew had been marked Cash by mistake; matching sets Credit and links the card.
tables.SessionPayments.push({ session_id: 'session-' + DATE, player_id: 'p4', method: 'cash' });
state = plain(context.matchCloverPayment(DATE, 'D', ['p4'], true));
assert.equal(method(DATE, 'p4'), 'credit', 'the organizer\'s match replaces the method chosen by hand');
assert.ok(tables.CloverLinks.some(row => row.link_key === 'card:VISA|411111|4444' && row.player_id === 'p4' && row.source === 'hand'));

// Not a desk fee: set aside, never matched; a matched payment has to be undone first.
state = plain(context.setAsideCloverPayment(DATE, 'E'));
assert.deepEqual([item(state, 'E').state, item(state, 'E').note], ['set-aside', 'Not a desk fee']);
assert.throws(() => context.setAsideCloverPayment(DATE, 'A'), /undo the match first/);

// Changed by hand afterwards: Avery is marked Venmo now. The desk shows it rather than changing it back.
tables.SessionPayments.find(row => row.player_id === 'p1').method = 'venmo';
state = desk(DATE);
assert.deepEqual(item(state, 'A').changed, [{ playerId: 'p1', method: 'Venmo' }]);
assert.equal(method(DATE, 'p1'), 'venmo');

// Undo: Credit goes back to unpaid unless changed by hand, the card no longer points to the player, and the payment
// waits for the organizer with the player as the suggestion, never matching by itself again.
state = plain(context.unmatchCloverPayment(DATE, 'D'));
assert.equal(method(DATE, 'p4'), '');
assert.ok(!tables.CloverLinks.some(row => row.link_key === 'card:VISA|411111|4444'), 'the card is forgotten');
assert.deepEqual([item(state, 'D').state, item(state, 'D').note], ['unmatched', 'Undone at the desk: choose who it is for']);
state = plain(context.unmatchCloverPayment(DATE, 'A'));
assert.equal(method(DATE, 'p1'), 'venmo', 'a method changed by hand is left alone');
assert.equal(item(state, 'A').state, 'unmatched', 'the name still fits Avery, but an undone payment waits for the organizer');
assert.deepEqual(item(state, 'A').suggestions.slice(0, 1), ['p1']);
state = plain(context.unmatchCloverPayment(DATE, 'E'));
assert.equal(item(state, 'E').state, 'unmatched', 'undoing a set-aside brings the payment back to the organizer');

// Next night: the card matched by hand matches by itself, even with no name and the player paying before check-in.
context.matchCloverPayment(DATE, 'D', ['p4'], true);
// An earlier night is never changed by itself: a match there waits, ticked, for the organizer to confirm.
const OLD = '2026-10-26';
tables.SessionPlayers.push({ session_id: 'session-' + OLD, player_id: 'p4' });
clover.payments = [payment('H', OLD, 1, 10, { last4: '4444' })];
clock = Date.parse('2026-11-05T04:00:00Z');
state = desk(OLD);
assert.deepEqual([item(state, 'H').state, item(state, 'H').playerIds], ['needs-action', ['p4']]);
assert.match(item(state, 'H').note, /^Matched by a card used before\. On an earlier night, confirm with Match\./);
assert.equal(method(OLD, 'p4'), undefined, 'nothing recorded on an earlier night');
assert.ok(!tables.CloverMatches.some(row => row.session_id === 'session-' + OLD));

clock = Date.parse('2026-11-05T04:00:00Z');
clover.payments = [payment('F', NEXT, 1, 10, { last4: '4444' }), payment('G', NEXT, 2, 10, { last4: '7777' })];
tables.SessionPlayers = tables.SessionPlayers.filter(row => !(row.session_id === 'session-' + NEXT && row.player_id === 'p4'));
state = desk(NEXT);
assert.deepEqual([item(state, 'F').state, item(state, 'F').reason, item(state, 'F').playerIds, item(state, 'F').notCheckedIn], ['matched', 'card', ['p4'], ['p4']]);
assert.ok(!state.onNight.includes('p4'), 'not on the night, so the section offers RR and Open for them');
assert.ok(state.onNight.includes('p1'), 'the night\'s saved lists go with the answer');
assert.equal(method(NEXT, 'p4'), 'credit', 'paid before checking in: Credit is waiting when they arrive');
assert.equal(item(state, 'G').state, 'unmatched');
assert.deepEqual(item(state, 'G').suggestions, ['p1'], 'checked-in players without a payment whose fee is $10 (Emery is a $15 visitor)');

// Refunded on Clover after it was matched: the Credit is taken back and the desk says so.
clover.payments[0].refunds = { elements: [{ amount: 1000 }] };
state = desk(NEXT);
assert.equal(method(NEXT, 'p4'), '');
assert.deepEqual([item(state, 'F').state, item(state, 'F').note], ['ignored', 'Refunded on Clover after it was matched: Credit taken back']);
assert.equal(audits.filter(entry => entry.action === 'clover_payment_refunded').length, 1);
state = desk(NEXT);
assert.equal(audits.filter(entry => entry.action === 'clover_payment_refunded').length, 1, 'taken back once');

// Cards learned from the records, checked and saved by the owner on the Clover page.
assert.equal(context.saveCloverCards([{ key: 'card:VISA|411111|9999', playerId: 'p5' }]), 1);
assert.equal(plain(context.cloverLinkRows_())['card:VISA|411111|9999'], 'p5');
assert.equal(tables.CloverLinks.find(row => row.link_key === 'card:VISA|411111|9999').source, 'records');
assert.throws(() => context.saveCloverCards([{ key: 'customer:C1', playerId: 'p5' }]), /Not a card the desk learned/);
assert.throws(() => context.saveCloverCards([{ key: 'card:VISA|411111|9998', playerId: 'nobody' }]), /Unknown or inactive player/);
assert.throws(() => context.saveCloverCards([]), /Choose the cards/);
context.saveCloverCards([{ key: 'card:VISA|411111|9999', playerId: 'p1' }]);
assert.equal(plain(context.cloverLinkRows_())['card:VISA|411111|9999'], null, 'saved for a second player, the card stops matching');

// ---- The organizer's Credit marks, whose card, and learning who pays for whom ----
const THIRD = '2026-11-09';
const FOURTH = '2026-11-11';
const FIFTH = '2026-11-16';
[[THIRD, ['p1', 'p2', 'p4', 'p5']], [FOURTH, ['p1', 'p4']], [FIFTH, ['p1', 'p4']]].forEach(([day, ids]) => ids.forEach(id => tables.SessionPlayers.push({ session_id: 'session-' + day, player_id: id })));
const markCredit = (day, playerId, minute) => tables.SessionPayments.push({ session_id: 'session-' + day, player_id: playerId, method: 'credit', updated_at: new Date(at(day, minute)) });
clock = at(THIRD, 40);
// A $10 payment no card fits, and Blake marked Credit a minute later: the only one of each, so matched by itself. No
// card is learned from it: only the organizer's own match teaches the desk a card.
clover.payments = [payment('P0', THIRD, 5, 10, { last4: '8888' }), payment('P1', THIRD, 20, 20, { last4: '7777' })];
markCredit(THIRD, 'p2', 6);
state = desk(THIRD);
assert.deepEqual([item(state, 'P0').state, item(state, 'P0').reason, item(state, 'P0').playerIds, item(state, 'P0').recorded], ['matched', 'credit', ['p2'], true]);
assert.ok(!tables.CloverLinks.some(row => row.link_key === 'card:VISA|411111|8888'));
// $20 from an unknown card: pairs whose fees add up; once Avery and Drew are marked Credit, they come first.
assert.equal(item(state, 'P1').state, 'unmatched');
assert.deepEqual(item(state, 'P1').pairs, [['p1', 'p4']], 'the one $20 pair still unpaid: Blake is matched to the $10, and Emery is a $15 visitor');
markCredit(THIRD, 'p1', 21);
markCredit(THIRD, 'p4', 21);
state = desk(THIRD);
assert.deepEqual(item(state, 'P1').pairs[0].slice().sort(), ['p1', 'p4']);
assert.equal(item(state, 'P1').likely, '', 'no single fee is $20');
// Matched by hand to both, with whose card it is: the card is remembered as Drew's.
assert.throws(() => context.matchCloverPayment(THIRD, 'P1', ['p4', 'p1'], true, 'nobody'), /Unknown or inactive player/);
state = plain(context.matchCloverPayment(THIRD, 'P1', ['p4', 'p1'], true, 'p4'));
assert.ok(tables.CloverLinks.some(row => row.link_key === 'card:VISA|411111|7777' && row.player_id === 'p4' && row.source === 'hand'));
assert.equal(item(state, 'P1').offer, undefined, 'once is not a habit');
// Another night: Drew's card pays $20 again. The desk knows the card, asks who else it covers, and after the second
// time offers to save that Drew pays for Avery.
clock = at(FOURTH, 40);
clover.payments = [payment('P2', FOURTH, 3, 20, { last4: '7777' })];
state = desk(FOURTH);
assert.deepEqual([item(state, 'P2').state, item(state, 'P2').payerId], ['needs-action', 'p4']);
state = plain(context.matchCloverPayment(FOURTH, 'P2', ['p4', 'p1'], true, 'p4'));
assert.deepEqual(item(state, 'P2').offer, { payerId: 'p4', playerIds: ['p1'], times: 2 });
assert.equal(state.names.p1, 'Avery Park');
// Saved after the organizer confirms: a pays_for row, checked like the pencil window's, and recorded.
assert.deepEqual(plain(context.addCloverPaysFor('p4', ['p1'])), { added: 1 });
assert.ok(tables.NameLinks.some(row => row.kind === 'pays_for' && row.name === 'Drew Lane' && row.linked_name === 'Avery Park'));
assert.equal(audits.filter(entry => entry.action === 'player_updated').pop().details.linksAdded, 1);
assert.deepEqual(plain(context.addCloverPaysFor('p4', ['p1'])), { added: 0 }, 'saving twice adds nothing');
assert.throws(() => context.addCloverPaysFor('p4', ['p4']), /cannot be linked to themselves/);
state = desk(FOURTH);
assert.equal(item(state, 'P2').offer, undefined, 'already saved');
// From then on, Drew's $20 matches both by itself.
clock = at(FIFTH, 40);
clover.payments = [payment('P3', FIFTH, 2, 20, { last4: '7777' })];
state = desk(FIFTH);
assert.deepEqual([item(state, 'P3').state, item(state, 'P3').reason, item(state, 'P3').playerIds.slice().sort()], ['matched', 'pays-for', ['p1', 'p4']]);

// A Zeffy pass holder's card paying for someone else (Gray holds a pass; Emery is a $15 visitor). The desk shows whose
// card it is but never ticks them, the card is remembered as Gray's, and after the second time Gray pays for Emery.
const NIGHTS = ['2026-11-18', '2026-11-23', '2026-11-25'];
NIGHTS.forEach(day => ['p5', 'p6'].forEach(id => tables.SessionPlayers.push({ session_id: 'session-' + day, player_id: id })));
clock = at(NIGHTS[0], 40);
clover.payments = [payment('Q1', NIGHTS[0], 3, 15, { cardholderName: 'GRAY ITO', last4: '9191' })];
state = desk(NIGHTS[0]);
assert.deepEqual([item(state, 'Q1').state, item(state, 'Q1').payerId, item(state, 'Q1').payerCovered, item(state, 'Q1').playerIds], ['needs-action', 'p6', true, []]);
assert.equal(item(state, 'Q1').note, '{player} has a Zeffy play pass, so their card paid for someone else. Who?');
assert.deepEqual(item(state, 'Q1').suggestions, ['p5'], 'checked-in players at that amount');
assert.throws(() => context.matchCloverPayment(NIGHTS[0], 'Q1', ['p6'], true), /Zeffy play pass covers/, 'Gray himself still cannot be given Credit');
context.matchCloverPayment(NIGHTS[0], 'Q1', ['p5'], true, 'p6');
assert.equal(method(NIGHTS[0], 'p5'), 'credit');
assert.equal(plain(context.cloverLinkRows_())['card:VISA|411111|9191'], 'p6', 'remembered as Gray\'s card, not Emery\'s');
clock = at(NIGHTS[1], 40);
clover.payments = [payment('Q2', NIGHTS[1], 3, 15, { last4: '9191' })];
state = desk(NIGHTS[1]);
assert.deepEqual([item(state, 'Q2').state, item(state, 'Q2').payerId, item(state, 'Q2').payerCovered], ['needs-action', 'p6', true], 'known by the card now');
state = plain(context.matchCloverPayment(NIGHTS[1], 'Q2', ['p5'], true, 'p6'));
assert.equal(plain(context.cloverLinkRows_())['card:VISA|411111|9191'], 'p6', 'still Gray\'s: never "paid for two players"');
assert.deepEqual(item(state, 'Q2').offer, { payerId: 'p6', playerIds: ['p5'], times: 2 });
context.addCloverPaysFor('p6', ['p5']);
clock = at(NIGHTS[2], 40);
clover.payments = [payment('Q3', NIGHTS[2], 3, 15, { last4: '9191' })];
state = desk(NIGHTS[2]);
assert.deepEqual([item(state, 'Q3').state, item(state, 'Q3').reason, item(state, 'Q3').playerIds], ['matched', 'pays-for', ['p5']], 'Gray\'s own fee never counts: his pass covers him');

// Earlier nights at the desk: the card Blake's Credit was matched to on 11/9 pays again with nothing else to go on, so
// Blake is ticked (never matched by itself); who pays for whom goes with the answer, for Whose card?.
const LATER = '2026-11-30';
['p1', 'p2', 'p4'].forEach(id => tables.SessionPlayers.push({ session_id: 'session-' + LATER, player_id: id }));
clock = at(LATER, 40);
clover.payments = [payment('R1', LATER, 3, 10, { last4: '8888' })];
state = desk(LATER);
assert.deepEqual([item(state, 'R1').state, item(state, 'R1').likely, item(state, 'R1').likelyWhy], ['unmatched', 'p2', 'history']);
assert.deepEqual(item(state, 'R1').history, [{ playerId: 'p2', dates: ['2026-11-09'] }]);
assert.deepEqual(state.payersOf.p3, ['p2'], 'Casey is Blake\'s junior');
assert.deepEqual(state.payersOf.p5, ['p6'], 'Gray pays for Emery');
assert.ok(Array.isArray(state.usualCard));

// ---- Unlinking a card from the Clover page: Drew's card 7777 turns out not to be Drew's ----
let linked = plain(context.getCloverLinks());
const drewCard = linked.links.find(link => link.playerId === 'p4' && link.card === 'VISA \u2022\u20227777');
assert.ok(drewCard, 'the card matched by hand as Drew\'s is listed');
assert.equal(drewCard.source, 'hand');
assert.deepEqual(drewCard.matches.map(entry => [entry.date, entry.paymentId, entry.players.slice().sort()]),
  [[THIRD, 'P1', ['p1', 'p4']], [FOURTH, 'P2', ['p1', 'p4']], [FIFTH, 'P3', ['p1', 'p4']]], 'every match recorded through it, oldest first');
assert.equal(linked.names.p4, 'Drew Lane');
assert.equal(linked.names.p1, 'Avery Park', 'names for everyone on those matches');
assert.ok(!linked.links.some(link => link.keys.includes('card:VISA|411111|9999')), 'a card that paid for two players matches no one, so it is not listed');
const unchanged = JSON.stringify([tables.CloverLinks, tables.CloverMatches, tables.SessionPayments]);
assert.throws(() => context.unlinkCloverCard('p4', [], []), /Choose the card/);
assert.throws(() => context.unlinkCloverCard('p1', drewCard.keys, []), /changed since the page opened/, 'the card must still point to that player');
assert.throws(() => context.unlinkCloverCard('p4', drewCard.keys, [{ date: THIRD, paymentId: 'P0' }]), /changed since the page opened/, 'a match to undo must include them');
assert.throws(() => context.unlinkCloverCard('p4', drewCard.keys, [{ date: 'Nov 9', paymentId: 'P1' }]), /YYYY-MM-DD/);
properties.CLOVER_ENABLED = 'false';
assert.throws(() => context.unlinkCloverCard('p4', drewCard.keys, []), /Clover matching is off/, 'unlinking waits for CLOVER_ENABLED, like saving');
properties.CLOVER_ENABLED = 'true';
assert.equal(JSON.stringify([tables.CloverLinks, tables.CloverMatches, tables.SessionPayments]), unchanged, 'a refused unlink changes nothing');

// Confirmed with two of the three matches ticked: the card is forgotten, those two go back to unpaid and wait for the
// organizer, and the untouched night keeps its Credit.
const auditsBefore = audits.length;
linked = plain(context.unlinkCloverCard('p4', drewCard.keys, [{ date: FOURTH, paymentId: 'P2' }, { date: FIFTH, paymentId: 'P3' }]));
assert.ok(!tables.CloverLinks.some(row => row.link_key === 'card:VISA|411111|7777'), 'the card is forgotten');
assert.ok(!linked.links.some(link => link.card === 'VISA \u2022\u20227777'), 'and no longer listed');
assert.deepEqual([method(FOURTH, 'p4'), method(FOURTH, 'p1'), method(FIFTH, 'p4'), method(FIFTH, 'p1')], ['', '', '', ''], 'Credit taken back from everyone on the undone payments');
assert.equal(method(THIRD, 'p4'), 'credit', 'an unticked match stays');
assert.deepEqual(plain(tables.CloverMatches.filter(row => row.payment_id === 'P3').map(row => [row.player_id, row.how])), [['', 'held']]);
const added = audits.slice(auditsBefore);
assert.deepEqual(added.map(entry => entry.action), ['clover_payment_unmatched', 'clover_payment_unmatched', 'clover_card_unlinked']);
const unlinked = plain(added[2].details);
assert.deepEqual([unlinked.playerId, unlinked.links, unlinked.undone, unlinked.before.map(entry => [entry.link, entry.source])], ['p4', 1, 2, [['VISA \u2022\u20227777', 'hand']]], 'recorded with what was unlinked');
clover.payments = [payment('P3', FIFTH, 2, 20, { last4: '7777' })];
assert.equal(item(desk(FIFTH), 'P3').state, 'unmatched', 'an undone payment waits for the organizer');
// The card pays again: the desk no longer marks Drew by itself.
clover.payments = [payment('R2', LATER, 9, 10, { last4: '7777' })];
state = desk(LATER);
assert.equal(item(state, 'R2').state, 'unmatched');
assert.equal(item(state, 'R2').payerId, '');

// The desk log only keeps codes and numbers from these audit entries ('before' is a list, which the desk log leaves out:
// the card stays in the private audit log).
assert.ok(audits.filter(entry => /^clover_/.test(entry.action)).every(entry => Object.keys(entry.details).every(key => ['playerId', 'players', 'how', 'remember', 'cards', 'links', 'undone', 'before'].indexOf(key) >= 0)));
assert.ok(audits.filter(entry => entry.details.before).every(entry => Array.isArray(entry.details.before)));

console.log('Clover desk checks passed');
