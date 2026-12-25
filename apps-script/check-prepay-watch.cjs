// Watching paying ahead by card (PrepayWatch.js): a failure at Clover is in the desk log, on the desk and in one email a
// day; a checkout that works afterwards is said once. Fake Google, synthetic codes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

let clock = Date.parse('2026-12-26T21:00:00Z');
const rows = [['at', 'level', 'what', 'session', 'ref', 'detail']];
const emails = [], audits = [], notes = [], properties = {}, reads = [];
let cache = {}, mailDown = false;
const context = {
  JSON, Math, String, Object, Array, Number, Date,
  SpreadsheetApp: { getActive: () => ({ getSheetByName: name => (assert.equal(name, 'CTTC Turnout Logs'), {
    getLastRow: () => rows.length,
    getRange: (row, column, count, width) => ({ getValues: () => { reads.push(count); return rows.slice(row - 1, row - 1 + count).map(line => line.slice(column - 1, column - 1 + width)); } })
  }) }) },
  CacheService: { getScriptCache: () => ({ get: key => cache[key] || null, put: (key, value) => { cache[key] = value; } }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties[key] || null, setProperty: (key, value) => { properties[key] = value; } }) },
  Session: { getEffectiveUser: () => ({ getEmail: () => 'club@example.test' }) },
  GmailApp: { sendEmail: (to, subject, body) => { if (mailDown) throw new Error('Limit exceeded'); emails.push({ to, subject, body }); } },
  appendAudit_: (action, type, id, details) => audits.push([action, details]), safeAudit_: (action, type, id, details) => audits.push([action, details]),
  deskLog_: (...args) => notes.push(args), cleanDeskText_: text => String(text)
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(__dirname + '/PrepayWatch.js', 'utf8'), context);
const happens = (what, ref, detail) => { clock += 60000; rows.push([new Date(clock).toISOString(), what === 'prepay_failed' ? 'error' : 'step', what, '2026-12-26', ref || '', detail || '']); };
const look = later => { clock += later || 600000; cache = {}; const out = context.prepayWatch_(new Date(clock)); return out && JSON.parse(JSON.stringify(out)); };
const trouble = () => JSON.parse(JSON.stringify(context.prepayTrouble_('2026-12-26')));

// What failed before this was built is known: the first look only notes where the log is.
happens('prepay_failed', 'P111111', 'HTTP 404');
assert.equal(look(), null);
assert.deepEqual([emails.length, audits.length, trouble()], [0, 0, null]);
happens('text_counted', 'S1');
assert.equal(look(), null, 'other lines are not its business');

// Two people cannot pay: the log, the desk and one email say so, without who.
happens('prepay_failed', 'P222222', 'HTTP 404 Customer can\'t be null'); happens('prepay_failed', 'P222222', 'HTTP 404'); happens('prepay_failed', 'P333333', 'HTTP 404 Customer can\'t be null');
assert.deepEqual(look(), { failed: 3 });
assert.deepEqual(trouble(), { tries: 3, people: 2 });
assert.equal(context.prepayTrouble_('2026-12-28'), null, 'only for its own night');
assert.equal(audits.pop()[0], 'prepay_alert_failed');
assert.equal(emails.length, 1);
assert.equal(emails[0].to, 'club@example.test');
assert.match(emails[0].subject, /^\[CTTC desk\] Pay ahead by card is not working$/);
assert.match(emails[0].body, /3 times, by 2 people[\s\S]*Customer can't be null[\s\S]*Nobody was charged/);
assert.doesNotMatch(emails[0].body, /P222222/);

// Still failing: counted, not emailed again until the next day.
happens('prepay_failed', 'P444444', 'HTTP 404');
look();
assert.deepEqual([trouble().tries, emails.length], [4, 1]);
happens('prepay_failed', 'P444444', 'HTTP 404');
look(20 * 3600000);
assert.equal(emails.length, 2);

// Two checkouts open: working again, said once, and the desk's notice goes.
happens('prepay_started', 'P555555'); happens('prepay_paid', 'P555555');
assert.deepEqual(look(), { worked: true });
assert.equal(trouble(), null);
assert.equal(audits.pop()[0], 'prepay_working_again');
assert.match(emails.pop().subject, /works again$/);
happens('prepay_started', 'P666666');
look();
assert.equal(emails.length, 2, 'nothing more while it works');

// An email that cannot go out is tried at the next look; a problem here never reaches the mail reader.
mailDown = true; happens('prepay_failed', 'P777777', 'HTTP 500'); look();
assert.equal(audits.some(entry => entry[0] === 'prepay_email_failed'), true);
mailDown = false; happens('prepay_failed', 'P777777', 'HTTP 500'); look();
assert.equal(emails.length, 3);
// At most one look in 10 minutes, of the latest lines only.
const looks = reads.length;
context.prepayWatch_(new Date(clock)); context.prepayWatch_(new Date(clock));
assert.equal(reads.length, looks);
assert.ok(Math.max(...reads) <= 80);
context.SpreadsheetApp.getActive = () => { throw new Error('Service error'); };
assert.equal(look(), null);
assert.equal(notes[0][1], 'prepay_watch_problem');
console.log('Pay ahead watch checks passed');
