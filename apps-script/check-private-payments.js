const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const tables = {
  Players: [
    { player_id: 'a', display_name: 'Avery Park', active: true },
    { player_id: 'b', display_name: 'Dana Chen', active: true },
    { player_id: 'ron', display_name: 'Old Member', active: false },
    { player_id: 'll', display_name: 'Mei Tan', active: true },
    { player_id: 'ml', display_name: 'May Tan', active: true }
  ],
  ZeffyPasses: [],
  SessionPayments: [],
  ZeffyPayments: [],
  NameLinks: [{ kind: 'same_person', name: 'Mei Tan', linked_name: 'May Tan' }]
};
const reads = {};
const properties = {};
let inbox = [];
let searches = [];
let lockHeld = false;
const mail = (id, date, subject, body, from = 'Concord Table Tennis Club <contact@communication.mailer.zeffy.com>') => ({
  getId: () => id, getDate: () => new Date(date + 'T18:00:00Z'), getFrom: () => from, getSubject: () => subject, getPlainBody: () => body
});
const PASS = 'New purchase with automatic renewal for CTTC Monthly Pre-pay Playpass (for Members only)';
const purchase = (buyer, email, participants) => 'Organization: *Concord Table Tennis Club* New $65.00 payment received! ' + buyer + ' ' + email +
  ' California, US Payment method: Card ORDER SUMMARY ' + participants.map((name, index) => 'Participant ' + (index + 1) + ': Monthly Playpass / $65.00\nName: ' + name + '\nEmail: ' + email).join(' ') + ' View payment <https://example.invalid/x>';
const renewal = (buyer, email) => 'New $65.00 payment received! ' + buyer + ' <' + email + '> California, US ORDER SUMMARY Participant 1: Monthly Playpass / $65.00 View payment';
// The mail reader's own tabs (MailReader.js), as a grid.
const grids = {};
const fakeSheet = name => {
  const grid = grids[name] = grids[name] || [];
  const range = (row, column, rows, columns) => {
    const handle = {
      getValues: () => Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_, c) => (grid[row - 1 + r] || [])[column - 1 + c] ?? '')),
      setValues: values => { values.forEach((line, r) => line.forEach((value, c) => { (grid[row - 1 + r] = grid[row - 1 + r] || [])[column - 1 + c] = value; })); return handle; },
      setNumberFormat: () => handle
    };
    return handle;
  };
  return { getDataRange: () => ({ getValues: () => grid.map(line => line.slice()) }), getLastRow: () => grid.length, getMaxRows: () => 1000, insertRowsAfter() {}, getRange: range, deleteRows: (row, count) => grid.splice(row - 1, count) };
};
const mailSheets = {};
const staleReader = () => { grids.MailReader[1][0] = String(Date.now() - 11 * 60000); };
const context = {
  TABLES: {},
  CacheService: { getScriptCache: () => ({ get: () => null, put() {}, remove() {} }) },
  ScriptApp: { getProjectTriggers: () => [{ getHandlerFunction: () => 'readMail' }] },
  deskLog_() {}, guardDesk_: (name, work) => work(),
  PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties[key] || null, setProperty: (key, value) => { properties[key] = value; } }) },
  GmailApp: {
    search: (query, start) => { assert.equal(lockHeld, false, 'Gmail is never read while holding the script lock that saves wait on'); searches.push(query); return start ? [] : [{ getMessages: () => inbox }]; },
    getMessagesForThreads: threads => threads.map(thread => thread.getMessages())
  },
  Utilities: { formatDate: value => value.toISOString().slice(0, 10) },
  Session: { getScriptTimeZone: () => 'UTC' },
  SpreadsheetApp: { getActive: () => ({ getSheetByName: name => /^(VoiceTexts|MailReader|VenmoPayments)$/.test(name) ? mailSheets[name] || null : {}, insertSheet: name => (mailSheets[name] = fakeSheet(name)) }) },
  LockService: { getScriptLock: () => ({ waitLock() { lockHeld = true; }, releaseLock() { lockHeld = false; }, hasLock: () => lockHeld, tryLock: () => (lockHeld = true) }) },
  ensureHeader_: (sheet, headers) => { if (!sheet.getLastRow || sheet.getLastRow()) return; sheet.getRange(1, 1, 1, headers.length).setValues([headers]); },
  formatTable_() {}, appendAudit_() {},
  playerAliases_: () => ({ 'danielle chen': 'b' }),
  // The Friday and Saturday special is checked in check-night-fees.cjs; these dates are ordinary nights.
  specialNight_: () => null,
  // The volunteer app's copy of who holds a pass (FreeNightPasses.js) is checked in check-volunteers.cjs.
  publishFreeNightPasses_: () => null,
  firstVisitIdsOn_: (sessionDate, playerRows) => { assert.ok(Array.isArray(playerRows), 'first visits reuse the Players rows already read'); return ['b']; },
  displayDate_: value => String(value),
  validateSessionDate_: date => { if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid date'); },
  asBoolean_: value => value === true || String(value).toLowerCase() === 'true',
  rows_: name => {
    reads[name] = (reads[name] || 0) + 1;
    return tables[name].map((row, index) => ({ ...row, __row: index + 2 }));
  },
  findRow_: (name, key, value) => context.rows_(name).find(row => String(row[key]) === String(value)) || null,
  appendObjects_: (name, rows) => tables[name].push(...rows),
  updateRow_: (name, rowNumber, changes) => Object.assign(tables[name][rowNumber - 2], changes),
  listPlayers: () => tables.Players.filter(p => p.active).map(p => ({ playerId: p.player_id, name: p.display_name }))
};
context.normalizeName_ = value => String(value || '').trim().replace(/\s+/g, ' ');
vm.createContext(context);
for (const file of ['SessionIds.js', 'LinkedNames.js', 'PrivatePayments.js', 'ZeffyTracking.js', 'MailReader.js', 'VenmoPayments.js']) vm.runInContext(fs.readFileSync(__dirname + '/' + file, 'utf8'), context);
const date = '2026-09-23';
const names = () => context.getZeffyPlayers(null, date).map(p => p.name).join(',');

assert.equal(context.zeffyDaysLater_('2026-01-31', 31), '2026-03-03', 'a pass lasts 31 days, even across February');
assert.equal(context.zeffyDaysLater_('2028-02-01', 31), '2028-03-03', 'leap years count February 29');
assert.equal(context.zeffyDaysLater_('2026-12-15', 31), '2027-01-15');
assert.equal(context.zeffyDaysLater_('2026-03-07', 31), '2026-04-07', 'daylight saving does not shift the date');
assert.equal(context.parseZeffyEmail_('x <someone@example.com>', PASS, purchase('Avery Park', 'a@example.com', ['Avery Park']), date).length, 0, 'only Zeffy can report payments');
assert.deepEqual(JSON.parse(JSON.stringify(context.parseZeffyEmail_('<contact@communication.mailer.zeffy.com>', PASS, purchase('Avery Park', 'A@example.com', ['Avery Park', 'Kid Park']), date))), [
  { paid_on: date, kind: 'purchase', payer_name: 'Avery Park', payer_email: 'a@example.com', participant_name: 'Avery Park' },
  { paid_on: date, kind: 'purchase', payer_name: 'Avery Park', payer_email: 'a@example.com', participant_name: 'Kid Park' }
]);
assert.equal(context.parseZeffyEmail_('<contact@communication.mailer.zeffy.com>', PASS + ' (recurring payment)', renewal('AVERY PARK', 'a@example.com'), date)[0].kind, 'renewal');
assert.equal(context.parseZeffyEmail_('<contact@communication.mailer.zeffy.com>', 'The recurring donation by Avery Park has been cancelled', 'contact them at a@example.com for more details', date)[0].kind, 'cancel');

const overview = context.getPrivatePaymentOverview(date);
assert.equal(overview.methods.a, '');
assert.equal(overview.passes.length, 0);
assert.equal(overview.coveredIds.length, 0);
assert.deepEqual([...overview.firstVisitIds], ['b'], 'the overview names tonight\'s first visits (NightFees.js)');
assert.equal(reads.Players, 1, 'payment overview should read Players once');
assert.equal(reads.ZeffyPasses, 1, 'payment overview should read Zeffy passes once');
assert.equal(reads.SessionPayments, 1, 'payment overview should read payments once');
assert.equal(reads.NameLinks, 1, 'payment overview should resolve links once');
assert.equal(searches.length, 1, 'the first sync reads all Zeffy mail');
assert.doesNotMatch(searches[0], /newer_than/);

assert.equal(context.getPrivatePaymentState(date).a, '');
assert.equal(context.setSessionPayment(date, 'a', 'venmo'), 'venmo');
assert.equal(context.getPrivatePaymentState(date).a, 'venmo');
assert.equal(context.setSessionPayment(date, 'a', 'credit'), 'credit');
assert.equal(context.getPrivatePaymentState(date).a, 'credit', 'Credit is a recordable method');
assert.equal(context.setSessionPayment(date, 'a', 'venmo'), 'venmo');
assert.equal(context.getPrivatePaymentState('2026-09-24').a, '', 'per-session fees are per date');
assert.equal(context.setSessionPayment(date, 'a', ''), '');
assert.equal(context.getPrivatePaymentState(date).a, '');
assert.equal(tables.SessionPayments.length, 1);
assert.throws(() => context.setSessionPayment(date, 'a', 'check'), /Invalid/);
assert.throws(() => context.setSessionPayment(date, 'missing', 'cash'), /Unknown/);

assert.equal(context.setZeffyPass('b', true), true);
assert.equal(names(), 'Dana Chen');
assert.equal(context.getPrivatePaymentState(date).b, 'zeffy', 'Zeffy covers every session');
assert.equal(context.getPrivatePaymentState('2026-10-07').b, 'zeffy');
assert.throws(() => context.setSessionPayment(date, 'b', 'cash'), /Zeffy play pass covers/);
context.setZeffyPass('b', false);
assert.equal(names(), '');
assert.equal(context.getPrivatePaymentState(date).b, '');
assert.equal(tables.ZeffyPasses.length, 1, 'turning a pass off keeps its row');

context.setZeffyPass('ron', true);
assert.equal(names(), 'Old Member', 'archived players stay on the Zeffy list');
assert.equal(context.getPrivatePaymentState(date).ron, undefined, 'only active players get payment state');

context.setZeffyPass('ml', true);
assert.equal(context.getPrivatePaymentState(date).ll, 'zeffy', 'a confirmed linked name shares the pass');
const linkedOverview = context.getPrivatePaymentOverview(date);
assert.equal(linkedOverview.methods.ll, 'zeffy');
assert.equal(linkedOverview.passes.some(pass => pass.playerId === 'ml'), true);
assert.equal(linkedOverview.coveredIds.includes('ll'), true);
assert.equal(context.setSessionPayment(date, 'a', 'zeffy'), 'zeffy', 'Zeffy can be recorded for a single session');
assert.equal(context.getPrivatePaymentState(date).a, 'zeffy');

context.setZeffyPass('ml', false);
context.setZeffyPass('ron', false);
// The whole mailbox is read again only for a new reader version.
delete properties.CTTC_ZEFFY_READER;
inbox = [
  mail('m1', '2026-07-12', PASS, purchase('Danielle Chen', 'd@example.com', ['Danielle Chen'])),
  mail('m2', '2026-08-12', PASS + ' (recurring payment)', renewal('Danielle Chen', 'd@example.com')),
  mail('m3', '2026-09-12', PASS + ' (recurring payment)', renewal('Danielle Chen', 'd@example.com')),
  mail('m4', '2026-08-01', PASS, purchase('Avery Park', 'a@example.com', ['Avery Park'])),
  mail('m5', '2026-09-12', 'The recurring donation by Avery Park has been cancelled', 'contact them at a@example.com for more details'),
  mail('m6', '2026-09-20', PASS, purchase('Kim Tan', 'k@example.com', ['Kim Tan'])),
  mail('m7', '2026-09-20', PASS, purchase('Kim Tan', 'k@example.com', ['Mei Tan'])),
  mail('m8', '2026-10-20', PASS + ' (recurring payment)', renewal('Kim Tan', 'k@example.com')),
  mail('m9', '2026-09-01', PASS, purchase('Pat Lee', 'p@example.com', ['Pat Lee']), 'Pat Lee <p@example.com>')
];
const tracked = context.getZeffyPlayers(null, date);
assert.deepEqual(JSON.parse(JSON.stringify(tracked)), [
  { playerId: 'a', name: 'Avery Park', active: false, daysLeft: null, streak: 1, renewsOn: '2026-09-01' },
  { playerId: 'b', name: 'Dana Chen', active: true, daysLeft: 20, streak: 3, renewsOn: '2026-10-13' },
  { playerId: '', name: 'Kim Tan', active: true, daysLeft: 28, streak: 1, renewsOn: '2026-10-21' },
  { playerId: 'll', name: 'Mei Tan', active: true, daysLeft: 28, streak: 1, renewsOn: '2026-10-21' }
], 'aliases, unlisted buyers, expired passes and streaks come from Zeffy mail');
assert.equal(tables.ZeffyPayments.length, 8, 'one row per covered person, cancellations included');
assert.equal(context.getPrivatePaymentState(date).a, 'zeffy', 'an expired pass leaves a recorded session payment alone');
assert.equal(context.getPrivatePaymentState(date).b, 'zeffy');
assert.equal(context.getPrivatePaymentState(date).ml, 'zeffy', 'linked names still share a pass');
assert.equal(context.getPrivatePaymentOverview('2026-10-13').methods.b, 'zeffy', 'day 31 after the last payment is still covered');
assert.equal(context.getPrivatePaymentOverview('2026-10-14').methods.b, '', 'a missed renewal expires the pass');
assert.equal(context.getZeffyPlayers(null, '2026-11-01').find(pass => pass.name === 'Mei Tan').streak, 2, 'renewals cover everyone the buyer bought for');
const fullSearches = searches.length;
context.getZeffyPlayers(null, date);
assert.equal(searches.length, fullSearches, 'mail read in the last 10 minutes is not read again');
staleReader();
context.getZeffyPlayers(null, date);
assert.equal(searches.length, fullSearches + 1);
assert.match(searches[searches.length - 1], /^in:anywhere \(from:txt\.voice\.google\.com OR from:communication\.mailer\.zeffy\.com OR from:venmo\.com OR subject:"CTTC ref" OR subject:"CTTC shift"\) after:\d+$/, 'later syncs are the one mail reader, reading only new mail');
// A payment reads the mailbox before it takes the lock (the search mock fails the check otherwise).
staleReader();
const beforePayment = searches.length;
context.setSessionPayment(date, 'a', 'cash');
assert.equal(searches.length, beforePayment + 1, 'a payment still brings in new Zeffy mail first');
assert.equal(lockHeld, false);
assert.equal(tables.ZeffyPayments.length, 8, 'messages are recorded once');
// A pass bought a minute ago comes in with the next read.
inbox.push({ getId: () => 'm10', getDate: () => new Date(Date.now() - 60000), getFrom: () => 'Zeffy <contact@communication.mailer.zeffy.com>', getSubject: () => PASS, getPlainBody: () => purchase('Avery Park', 'a@example.com', ['Avery Park']) });
staleReader();
context.getZeffyPlayers(null, date);
assert.equal(tables.ZeffyPayments.length, 9, 'a new purchase is recorded by the mail reader');
tables.ZeffyPayments.length = 0;
inbox = [];

// Zeffy changes its wording: a renamed form or a reworded "Payment received" still counts, a play pass email the desk
// cannot read is counted for the sidebar (never guessed at), and other Zeffy mail is left alone.
const ZEFFY = '<contact@communication.mailer.zeffy.com>';
const RENAMED = 'New purchase with automatic renewal for CTTC Monthly Playpass';
const reworded = purchase('Avery Park', 'a@example.com', ['Avery Park']).replace('payment received!', 'Payment received:');
assert.equal(context.parseZeffyEmail_(ZEFFY, RENAMED, reworded, date)[0].participant_name, 'Avery Park', 'a renamed form and reworded body');
assert.equal(context.parseZeffyEmail_(ZEFFY, 'Your payment receipt', reworded, date)[0].kind, 'purchase', 'the order summary names the play pass');
assert.equal(context.parseZeffyEmail_(ZEFFY, RENAMED + ' - recurring payment', renewal('Avery Park', 'a@example.com'), date)[0].kind, 'renewal');
assert.equal(context.parseZeffyEmail_(ZEFFY, 'New donation', 'New $20.00 payment received! Kim Tan k@example.com Donation', date).length, 0, 'a donation is not a pass');
const garbled = 'Thank you for buying the CTTC Monthly Playpass. View payment';
assert.deepEqual(JSON.parse(JSON.stringify(context.parseZeffyEmail_(ZEFFY, RENAMED, garbled, date).map(row => [row.kind, row.payer_name, row.payer_email]))), [['unreadable', '', '']]);

// A new reader reads the whole mailbox once, so emails the old one skipped are picked up.
delete properties.CTTC_ZEFFY_READER;
inbox = [
  mail('n1', '2026-09-20', RENAMED, reworded),
  mail('n2', '2026-09-21', RENAMED, garbled),
  mail('n3', '2026-09-21', 'New donation', 'New $20.00 payment received! Kim Tan k@example.com Donation')
];
assert.equal(names(), 'Avery Park');
assert.doesNotMatch(searches[searches.length - 1], /newer_than/, 'a new reader reads all Zeffy mail');
assert.equal(properties.CTTC_ZEFFY_READER, '2');
assert.equal(context.getPrivatePaymentOverview(date).unreadable, 1, 'the sidebar hears about the unreadable email');
assert.equal(context.getPrivatePaymentOverview('2027-01-01').unreadable, 0, 'only for 90 days');
properties.CTTC_ZEFFY_READER = '1';
context.getZeffyPlayers(null, date);
assert.equal(tables.ZeffyPayments.filter(row => row.kind === 'unreadable').length, 1, 'an unreadable email is recorded once');
// Once a reader can read it, its buyer is listed and the notice goes away.
inbox[1] = mail('n2', '2026-09-21', RENAMED, purchase('Kim Tan', 'k@example.com', ['Kim Tan']));
properties.CTTC_ZEFFY_READER = '1';
assert.equal(names(), 'Avery Park,Kim Tan');
assert.equal(context.getPrivatePaymentOverview(date).unreadable, 0);
assert.equal(tables.ZeffyPayments.length, 3, 'n1, the unreadable n2, and n2 read');
tables.ZeffyPayments.length = 0;
inbox = [];
assert.throws(() => context.setZeffyPass('missing', true), /Unknown/);
tables.ZeffyPasses.push({ player_id: 'ron', player_name: 'Old Member', active: true }, { player_id: 'ron', player_name: 'Old Member', active: true });
assert.throws(() => context.getZeffyPlayers(), /Duplicate Zeffy pass/);
tables.ZeffyPasses.splice(-2);
tables.SessionPayments.push({ session_id: 'session-' + date, player_id: 'a', method: 'cash' });
assert.throws(() => context.getPrivatePaymentState(date), /Duplicate payment/);
const resolve = context.zeffyNameResolver_(tables.Players.concat([{ player_id: 'jy', display_name: 'Jin Yu' }]), { 'avery (jun) park': 'a', 'dana (jin) yu': 'b' });
assert.equal(resolve('Jun Park').playerId, 'a', 'the name in parentheses with the last name matches the alias player');
assert.equal(resolve('AVERY PARK').playerId, 'a');
assert.equal(resolve('Dana Yu').playerId, 'b', 'the first and last name match too');
assert.equal(resolve('Jin Yu').playerId, 'jy', 'a directory name keeps its own player');
assert.equal(context.zeffyNameResolver_(tables.Players, { 'jun park': 'b', 'avery (jun) park': 'a' })('Jun Park').playerId, 'b', 'a written alias outranks a parenthesis one');
console.log('Payment and Zeffy pass checks passed');
