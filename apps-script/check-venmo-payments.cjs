// Venmo payments (VenmoPayments.js): reading Venmo's emails, the one-time catch-up read, and the desk's Venmo section on
// the server: matching with the Clover rules, the note's names offered first, the switch with its record, matching by
// hand with Remember, undo and setting aside. It runs the real payment, Zeffy, member status and Open Play code on an
// in-memory Sheet. All names, notes and amounts are made up.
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
const audits = [];
// Gmail for the catch-up read: threads of messages; every search is kept.
let threads = [];
const searches = [];
let mailReads = 0;
const context = {
  console: { warn() {}, log() {} },
  TABLES: {},
  SpreadsheetApp: { getActive: () => ({ getSheetByName: name => (tables[name] ? sheet(name) : null), insertSheet: name => { tables[name] = []; return sheet(name); } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, hasLock: () => false, releaseLock() {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: key => (key in properties ? properties[key] : null), setProperty: (key, value) => { properties[key] = String(value); } }) },
  CacheService: { getScriptCache: () => ({
    get: key => cache[key] || null, put: (key, value) => { cache[key] = value; },
    getAll: keys => Object.fromEntries(keys.filter(key => cache[key]).map(key => [key, cache[key]])), putAll: values => Object.assign(cache, values)
  }) },
  GmailApp: { search: (query, start, max) => { searches.push(query); return threads.slice(start, start + max); } },
  Session: { getScriptTimeZone: () => tz, getActiveUser: () => ({ getEmail: () => 'desk@example.test' }) },
  Utilities: { formatDate, getUuid: () => String(Math.random()).slice(2), sleep() {} },
  ScriptApp: { getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/TEST/dev' }) },
  HtmlService: {},
  UrlFetchApp: {}
};
let clock = Date.parse('2026-11-03T04:00:00Z');
context.Date = class extends Date {
  constructor(...args) { if (args.length) super(...args); else super(clock); }
  static now() { return clock; }
};
vm.createContext(context);
for (const file of ['Code.js', 'SessionIds.js', 'SessionService.js', 'LinkedNames.js', 'MemberStatus.js', 'PrivatePayments.js', 'ZeffyTracking.js', 'OpenPlay.js', 'CashFlow.js', 'NightFees.js', 'CloverPayments.js', 'VenmoPayments.js']) {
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
// The one mail reader (MailReader.js, checked in check-mail-reader.cjs): here only counted.
context.MAIL_FRESH_MS_ = 60000;
context.readMailIfStale_ = () => { mailReads += 1; };
const plain = value => JSON.parse(JSON.stringify(value));

// Reading Venmo's emails.
const parse = (subject, body, from) => plain(context.parseVenmoEmail_(from || 'Venmo <venmo@venmo.com>', subject, body));
let parsed = parse('Avery Park paid you $10.00', [
  'Avery Park paid You', '<https://venmo.com/u/x>', '$10.00', 'RR tonight \u{1F3D3}', 'See transaction <https://venmo.com/t/1>',
  'Transaction ID', '4000000000000000001', 'Date', 'Nov 2, 2026'].join('\n'));
assert.deepEqual([parsed.kind, parsed.payer, parsed.amount, parsed.memo, parsed.payment_id], ['paid', 'Avery Park', 10, 'RR tonight \u{1F3D3}', '4000000000000000001'], 'payer and amount from the subject, the note from the body');
parsed = parse('Fwd: Morgan Stone paid your $5.00 request', 'Morgan Stone paid your request\n$5.00\nfor Casey\nPayment ID: 4000000000000000002');
assert.deepEqual([parsed.kind, parsed.payer, parsed.amount, parsed.memo, parsed.payment_id], ['paid', 'Morgan Stone', 5, 'for Casey', '4000000000000000002'], 'a paid request, forwarded, counts too');
parsed = parse('Drew Lane paid you $1,015.50', 'Drew Lane paid You\nTransfer Date and Amount:\nNov 2, 2026 PST \u00b7 + $1,015.50\nCoaching block\nLike\nComment');
assert.deepEqual([parsed.amount, parsed.memo], [1015.5, 'Coaching block'], 'the older layout: date and amount on one line, then the note');
// The December 2026 layout: the amount over four lines, then the note, and an id with letters in it.
const december = (name, dollars, memo, txn) => [name + ' paid you $' + dollars + '.00 ' + name + ' paid you $' + dollars + '.00', name + ' paid you',
  '$', String(dollars), '.', '00', memo, 'See transaction', 'Money credited to your Venmo account.', 'Transaction detailsDate', 'Dec 21, 2026',
  'Transaction ID', txn, 'Sent to', '@club-handle'].filter(line => line !== null).join('\n');
parsed = parse('Avery Park paid you $20.00', december('Avery Park', 20, 'RR+snacks - for Casey too', '1a23456b789012345'));
assert.deepEqual([parsed.kind, parsed.payer, parsed.amount, parsed.memo, parsed.payment_id], ['paid', 'Avery Park', 20, 'RR+snacks - for Casey too', '1a23456b789012345'], 'the amount over four lines is not the note');
parsed = parse('Avery Park paid you $5.00', december('Avery Park', 5, 'RR 12/21', '4000000000000000009'));
assert.deepEqual([parsed.memo, parsed.payment_id], ['RR 12/21', '4000000000000000009'], 'a note with a date in it, and an all-digit id');
assert.equal(parse('Avery Park paid you $5.00', december('Avery Park', 5, null, '4000000000000000010')).memo, '', 'no note in the December layout');
// A row recorded by the first reader, whose note was the amount's pieces, shows the note read again from its text.
assert.equal(context.venmoRowMemo_({ memo: '$ 5 .', text: december('Avery Park', 5, 'Pong', '4000000000000000011') }, 'Avery Park'), 'Pong', 'an old row\'s note is read again');
assert.equal(context.venmoRowMemo_({ memo: 'kept', text: '' }, 'Avery Park'), 'kept', 'a row without text keeps its note');
parsed = parse('Blake Stone paid you $15.00', 'Blake Stone paid You\n$15.00\nSee transaction');
assert.equal(parsed.memo, '', 'no note');
parsed = parse('You have a new payment', 'Kai Park paid you $10.00 for RR\nTransaction ID 4000000000000000003');
assert.deepEqual([parsed.kind, parsed.payer, parsed.amount], ['paid', 'Kai Park', 10], 'a reworded subject: the body says who paid');
assert.equal(parse('You paid Lee Ray $5.00', 'You paid Lee Ray\n$5.00'), null, 'a payment the club made is not one to the club');
assert.equal(parse('Lee Ray requests $20.00', 'Lee Ray requests $20.00 from you'), null, 'nor a request');
assert.equal(parse('Sign-in from a new device', 'We noticed a new sign-in'), null, 'nor anything else Venmo sends');
assert.equal(parse('Avery Park paid you $10.00', 'Avery Park paid You\n$10.00', 'Someone <someone@example.com>'), null, 'only from Venmo');
assert.equal(parse('Someone paid you', 'Someone paid you').kind, 'unreadable', 'says someone paid, but no amount: the section says so');

// The people and the night (Monday, November 2).
const people = { p1: 'Avery Park', p2: 'Blake Stone', p3: 'Casey Stone', p4: 'Drew Lane', p5: 'Emery Wu', p6: 'Gray Ito' };
tables.Players = Object.keys(people).map(id => ({ player_id: id, display_name: people[id], current_rating: 1500, active: true }));
tables.Aliases = [];
tables.NameLinks = [{ kind: 'junior', name: 'Casey Stone', linked_name: 'Blake Stone' }];
tables.MemberStatus = [{ player_id: 'p1', status: 'member' }, { player_id: 'p2', status: 'member' }, { player_id: 'p4', status: 'member' }, { player_id: 'p6', status: 'member' }];
tables.ZeffyPasses = [{ player_id: 'p6', player_name: 'Gray Ito', active: true }];
tables.ZeffyPayments = [];
tables.OpenPlay = [];
const DATE = '2026-11-02';
const NEXT = '2026-11-04';
tables.SessionPlayers = ['p1', 'p2', 'p3', 'p4', 'p6'].map(id => ({ session_id: 'session-' + DATE, player_id: id }))
  .concat(['p1', 'p2'].map(id => ({ session_id: 'session-' + NEXT, player_id: id })));
// Drew was marked Credit at the desk (a Clover card): a Venmo from Drew too is a second payment.
tables.SessionPayments = [{ session_id: 'session-' + DATE, player_id: 'p4', method: 'credit', updated_at: new Date(clock) }];

const at = (date, minute) => Date.parse(date + 'T00:00:00Z') + 86400000 + 2 * 3600000 + minute * 60000;
let nextId = 0;
const email = (subject, body, when) => {
  const id = 'm' + nextId++;
  return { getId: () => id, getFrom: () => 'Venmo <venmo@venmo.com>', getSubject: () => subject, getPlainBody: () => body, getDate: () => new Date(when) };
};
const paid = (name, dollars, memo, when, txn) => email(name + ' paid you $' + dollars.toFixed(2), name + ' paid You\n$' + dollars.toFixed(2) + '\n' + memo + '\nTransaction ID\n' + txn, when);
threads = [
  { getMessages: () => [paid('Avery Park', 10, 'RR', at(DATE, 1), '410000')] },
  { getMessages: () => [paid('Morgan Stone', 5, 'for Casey tonight', at(DATE, 3), '410100')] },
  { getMessages: () => [paid('Drew Lane', 10, 'RR', at(DATE, 5), '410200')] },
  { getMessages: () => [paid('Emery Wu', 15, '', at(DATE, 7), '410300'), email('Someone paid you', 'Someone paid you', at(DATE, 8))] },
  { getMessages: () => [paid('Pat Doe', 40, 'membership dues', at(DATE, 9), '410400')] },
  { getMessages: () => [email('You paid Lee Ray $5.00', 'You paid Lee Ray\n$5.00', at(DATE, 10))] }
];
const desk = date => { cache = {}; return plain(context.getVenmoDesk(date)); };
const item = (state, id) => state.items.find(entry => entry.id === id);
const method = (date, playerId) => (tables.SessionPayments.find(row => row.session_id === 'session-' + date && row.player_id === playerId) || {}).method;

// The first check reads the last two weeks of Venmo email once, then leaves it to the one mail reader.
let state = desk(DATE);
assert.deepEqual(searches, ['in:anywhere from:venmo.com newer_than:14d']);
assert.equal(properties.CTTC_VENMO_READER, '1');
assert.deepEqual(tables.VenmoPayments.map(row => row.kind), ['paid', 'paid', 'paid', 'paid', 'unreadable', 'paid'], 'payments to the club, and the unreadable one; not the club\'s own payment');
state = desk(DATE);
assert.equal(searches.length, 1, 'read once');
assert.equal(mailReads, 1, 'then the mail reader is asked, as the Voice signups do');

// Dry run: what it would do, writing nothing.
assert.equal(state.enabled, false);
assert.equal(state.unreadable, 1, 'the email that could not be read is counted for the section');
assert.deepEqual(state.items.map(entry => entry.id), ['venmo-410400', 'venmo-410300', 'venmo-410200', 'venmo-410100', 'venmo-410000'], 'newest first');
assert.deepEqual([item(state, 'venmo-410000').state, item(state, 'venmo-410000').reason, item(state, 'venmo-410000').playerIds, item(state, 'venmo-410000').recorded], ['matched', 'name', ['p1'], false], 'the payer\'s name is a player at their fee');
assert.equal(item(state, 'venmo-410000').memo, 'RR');
assert.equal(item(state, 'venmo-410000').card, 'Venmo Avery Park');
const morgan = item(state, 'venmo-410100');
assert.deepEqual([morgan.state, morgan.named, morgan.likely, morgan.likelyWhy, morgan.suggestions[0]], ['unmatched', ['p3'], 'p3', 'memo', 'p3'], 'a payer who is not a player: the junior the note names, at the junior fee, is likely');
assert.equal(morgan.note, 'No player has this Venmo name');
assert.equal(morgan.cardholder, 'Morgan Stone');
assert.equal(item(state, 'venmo-410200').state, 'needs-action');
assert.equal(item(state, 'venmo-410200').note, '{player} is already marked Credit (paid twice?)', 'Drew already paid by card');
assert.deepEqual([item(state, 'venmo-410300').state, item(state, 'venmo-410300').notCheckedIn], ['matched', ['p5']], 'paid, not checked in: flagged for RR or Open');
assert.equal(item(state, 'venmo-410400').state, 'unmatched', 'dues: not a desk fee, waits to be set aside');
assert.equal(state.pageUrl, '', 'no Venmo page');
assert.ok(!('VenmoMatches' in tables) && !('VenmoLinks' in tables), 'the dry run adds no tabs');
assert.deepEqual(tables.SessionPayments.map(row => row.method), ['credit'], 'and records no payments');
assert.throws(() => context.matchVenmoPayment(DATE, 'venmo-410100', ['p3'], true), /Venmo matching is off/);
assert.throws(() => context.setAsideVenmoPayment(DATE, 'venmo-410400'), /Venmo matching is off/);

// Turned on from the section: recorded, with who did it in the desk log, and the night's sure matches recorded as Venmo.
state = plain(context.setVenmoMatching(true, DATE));
assert.equal(properties.VENMO_ENABLED, 'true');
assert.deepEqual(plain(audits.filter(entry => /^venmo_matching/.test(entry.action))), [{ action: 'venmo_matching_on', details: { before: false, after: true } }]);
assert.deepEqual([method(DATE, 'p1'), method(DATE, 'p5')], ['venmo', 'venmo']);
assert.equal(item(state, 'venmo-410000').recorded, true);
assert.deepEqual(plain(tables.VenmoMatches.map(row => [row.payment_id, row.player_id, row.how, row.card])), [['venmo-410000', 'p1', 'name', 'Venmo Avery Park'], ['venmo-410300', 'p5', 'name', 'Venmo Emery Wu']]);
assert.deepEqual(plain(tables.VenmoLinks.map(row => [row.link_key, row.player_id, row.source])), [['venmo:avery park', 'p1', 'name'], ['venmo:emery wu', 'p5', 'name']], 'a Venmo name matched is remembered');
assert.ok(!('CloverMatches' in tables) && !('CloverLinks' in tables), 'Venmo keeps to its own tabs');
assert.equal(audits.filter(entry => entry.action === 'venmo_payment_matched').length, 2);
context.setVenmoMatching(true, DATE);
assert.equal(audits.filter(entry => /^venmo_matching/.test(entry.action)).length, 1, 'switching on again changes nothing');

// By hand, remembered: Morgan's Venmo is for Casey.
state = plain(context.matchVenmoPayment(DATE, 'venmo-410100', ['p3'], true));
assert.deepEqual([item(state, 'venmo-410100').state, item(state, 'venmo-410100').reason], ['matched', 'hand']);
assert.equal(method(DATE, 'p3'), 'venmo');
assert.ok(tables.VenmoLinks.some(row => row.link_key === 'venmo:morgan stone' && row.player_id === 'p3' && row.source === 'hand'));
assert.throws(() => context.matchVenmoPayment(DATE, 'venmo-410400', ['p3'], true), /Already has a Venmo payment tonight/);
assert.throws(() => context.matchVenmoPayment(DATE, 'venmo-410400', ['p6'], true), /Zeffy play pass covers/);
assert.throws(() => context.matchVenmoPayment(DATE, 'venmo-999900', ['p2'], true), /no such payment/);

// Dues: not a desk fee. Undo brings it back.
state = plain(context.setAsideVenmoPayment(DATE, 'venmo-410400'));
assert.deepEqual([item(state, 'venmo-410400').state, item(state, 'venmo-410400').note], ['set-aside', 'Not a desk fee']);
assert.throws(() => context.setAsideVenmoPayment(DATE, 'venmo-410000'), /This Venmo payment is matched: undo the match first/);

// Undo: Venmo goes back to unpaid, the Venmo name is forgotten for that player, and it waits for the organizer.
state = plain(context.unmatchVenmoPayment(DATE, 'venmo-410000'));
assert.equal(method(DATE, 'p1'), '');
assert.ok(!tables.VenmoLinks.some(row => row.link_key === 'venmo:avery park'));
assert.deepEqual([item(state, 'venmo-410000').state, item(state, 'venmo-410000').suggestions[0]], ['unmatched', 'p1']);
context.matchVenmoPayment(DATE, 'venmo-410000', ['p1'], true);
assert.equal(method(DATE, 'p1'), 'venmo');

// Next night: Morgan's Venmo matches Casey by itself, remembered from the match by hand, before Casey checks in.
clock = Date.parse('2026-11-05T04:00:00Z');
tables.VenmoPayments.push({ message_id: 'm-next', payment_id: '420000', paid_at: new Date(at(NEXT, 2)), kind: 'paid', payer: 'Morgan Stone', amount: 5, memo: 'Casey', text: '', created_at: new Date(clock) });
state = desk(NEXT);
assert.deepEqual([item(state, 'venmo-420000').state, item(state, 'venmo-420000').reason, item(state, 'venmo-420000').playerIds, item(state, 'venmo-420000').notCheckedIn], ['matched', 'venmo', ['p3'], ['p3']]);
assert.equal(method(NEXT, 'p3'), 'venmo', 'paid before checking in: Venmo is waiting when they arrive');
assert.ok(!state.onNight.includes('p3'), 'not on the night, so the section offers RR and Open for them');

// Turned off: recorded, and nothing more is written.
context.setVenmoMatching(false, NEXT);
assert.equal(properties.VENMO_ENABLED, 'false');
assert.equal(audits.filter(entry => entry.action === 'venmo_matching_off').length, 1);
assert.throws(() => context.unmatchVenmoPayment(NEXT, 'venmo-420000'), /Venmo matching is off/);
assert.throws(() => context.setVenmoMatching('yes', NEXT), /Choose on or off/);

console.log('Venmo payment checks passed');
