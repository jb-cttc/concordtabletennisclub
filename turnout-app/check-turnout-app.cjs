const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// The public turnout app against a fake Google: the desk Sheet, forwarded Voice texts, the cache and the site's files.
// Synthetic people only (made-up names and 555 numbers).
const manifest = JSON.parse(fs.readFileSync(__dirname + '/appsscript.json', 'utf8'));
assert.deepEqual(manifest.oauthScopes, [
  'https://www.googleapis.com/auth/spreadsheets',
  // To read the site's session-roster.json and closures.json, and to start Clover checkouts (Prepay.js).
  'https://www.googleapis.com/auth/script.external_request',
  'https://www.googleapis.com/auth/userinfo.email'
]);
assert.equal(manifest.webapp.access, 'ANYONE_ANONYMOUS');
assert.equal(manifest.webapp.executeAs, 'USER_DEPLOYING', 'visitors never need Google access: the app acts as the owner');
assert.equal(manifest.timeZone, 'America/Los_Angeles');
assert.equal(fs.readFileSync(__dirname + '/.claspignore', 'utf8').trim(), 'check-*', 'the test is never pushed to Google');

const source = fs.readFileSync(__dirname + '/Code.js', 'utf8');
const prepaySource = fs.readFileSync(__dirname + '/Prepay.js', 'utf8');
const visitsSource = fs.readFileSync(__dirname + '/Visits.js', 'utf8');
const globals = [...(source + prepaySource + visitsSource).matchAll(/^function ([A-Za-z0-9_]+)\(/gm)].map(match => match[1]);
assert.deepEqual(globals.filter(name => !name.endsWith('_')).sort(), ['doGet', 'doPost', 'setup', 'turnout'], 'a public web app exposes every non-private function: only these may exist');
assert.doesNotMatch(prepaySource + visitsSource, /=>|`|^\s*(let|const|class)\s/m, 'Prepay.js and Visits.js are ES5 style too');
assert.doesNotMatch(visitsSource, /getUserAgent|getTemporaryActiveUserKey|getActiveUser|parameter|queryString|headers|getUuid/, 'counting page visits never looks at who');
assert.doesNotMatch(prepaySource, /HtmlService|\.setValue|\.appendRow|insertSheet|sendEmail|deleteRow|table_\(/, 'paying ahead never reads the directory or writes the Sheet (its log lines go through log_)');
assert.doesNotMatch(source, /=>|`|^\s*(let|const|class)\s/m, 'Code.js is ES5 style, like the other Apps Script projects');
// The one write is the log (log_ appends to LOG_TAB in the desk Sheet); nothing else in the app writes, replies or sends.
const logWriter = /\nfunction log_\([\s\S]*?\n}\n/.exec(source)[0];
assert.doesNotMatch(source.replace(logWriter, ''), /HtmlService|getActiveSpreadsheet|\.setValue|\.appendRow|insertSheet|\.reply\(|sendEmail|deleteRow/, 'it only reads: no page, no writes, no replies');
assert.match(logWriter, /getSheetByName\(LOG_TAB\)/);
assert.doesNotMatch(source, /GmailApp/, 'texts come from the desk Sheet, where the desk\'s one mail reader collects them: the app never reads Gmail');
assert.match(source, /var LOG_TAB = 'CTTC Turnout Logs';/);

// ---- Fakes ----
let clock = Date.parse('2026-10-26T17:00:00Z'); // Monday October 26, 2026, 10:00 AM Pacific
class FakeDate extends Date {
  constructor(...args) { super(...(args.length ? args : [clock])); }
  static now() { return clock; }
}
// Pacific wall clock as a Date whose UTC fields read as Pacific time: the real America/Los_Angeles rules, so PDT in
// summer, PST in winter and the switch between them are all what Google would give.
const pacificParts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const pacific = ms => {
  const p = {};
  pacificParts.formatToParts(new Date(ms)).forEach(part => { p[part.type] = Number(part.value); });
  return new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second));
};
const pad = n => String(n).padStart(2, '0');
const Utilities = {
  formatDate(date, zone, pattern) {
    const d = zone === 'UTC' ? new Date(date.getTime()) : pacific(date.getTime());
    return pattern.replace('yyyy', d.getUTCFullYear()).replace('MM', pad(d.getUTCMonth() + 1)).replace('dd', pad(d.getUTCDate()))
      .replace(/^H$/, String(d.getUTCHours())).replace(/^m$/, String(d.getUTCMinutes()));
  },
  getUuid: () => require('node:crypto').randomUUID(),
  DigestAlgorithm: { SHA_256: 'sha256' },
  computeDigest: (algorithm, value) => Array.from(require('node:crypto').createHash(algorithm).update(String(value)).digest()).map(byte => (byte > 127 ? byte - 256 : byte))
};

const tabs = {
  Players: [['player_id', 'display_name', 'current_rating', 'active', 'created_at', 'updated_at'],
    ['p-ada', 'Ada Every', 1250, true, '', ''],
    ['p-bo', 'Bo Mondays', 640, true, '', ''],
    ['p-cy', 'Cy Desk', 1080, true, '', ''],
    ['p-dee', 'Dee Texter', 1710, true, '', ''],
    ['p-eli1', 'Eli Twin', 900, true, '', ''],
    ['p-eli2', 'Eli Twin', 1300, false, '', ''],
    ['p-fay', 'Fay Alias-Name', 980, true, '', ''],
    ['p-gus', 'Gus Unrated', '', true, '', '']],
  Aliases: [['alias', 'player_id', 'created_at'], ['Faye A', 'p-fay', '']],
  Sessions: [['session_id', 'session_date', 'status', 'revision', 'created_at', 'updated_at', 'finalized_at'],
    ['s-old', new FakeDate('2026-10-21T19:00:00Z'), 'finalized', 3, '', '', ''],
    ['s-now', new FakeDate('2026-10-26T19:00:00Z'), 'draft', 1, '', '', ''],
    // The same night's Equalizer: Cy signed in there only, Ada in both (counted once).
    ['s-now-equalizer', new FakeDate('2026-10-26T19:00:00Z'), 'draft', 1, '', '', '']],
  SessionPlayers: [['session_id', 'player_id', 'group_number', 'starting_rating', 'promotion_from_group'],
    ['s-old', 'p-bo', 1, 640, ''],
    ['s-now-equalizer', 'p-cy', 1, 1080, ''],
    ['s-now', 'p-ada', 1, 1240, ''],
    ['s-now-equalizer', 'p-ada', 1, 1240, '']]
};
const opened = [];
const SpreadsheetApp = {
  openById(id) {
    opened.push(id);
    const sheet = name => ({
      getDataRange: () => ({ getValues: () => tabs[name].map(row => row.slice()) }),
      getLastRow: () => tabs[name].length,
      appendRow: row => { tabs[name].push(row); },
      deleteRows: (start, count) => { tabs[name].splice(start - 1, count); },
      getRange: (row = 1) => ({ setValues: values => { values.forEach((line, i) => { tabs[name][row - 1 + i] = line; }); return { setFontWeight() {} }; } }),
      setFrozenRows() {}
    });
    return {
      getSheetByName: name => tabs[name] ? sheet(name) : null,
      insertSheet: name => { tabs[name] = [[]]; return sheet(name); }
    };
  }
};

// Forwarded Voice texts, as the desk's mail reader records them in its VoiceTexts tab (apps-script/MailReader.js).
let messages = [];
let searches = [];
let readerStopped = false;
Object.defineProperty(tabs, 'VoiceTexts', { enumerable: true, get: () => {
  searches.push('VoiceTexts');
  return [['message_id', 'received_at', 'from', 'subject', 'text']].concat(messages.map(m => [m.getId(), String(m.getDate().getTime()), m.getFrom(), m.getSubject(), m.getPlainBody()]));
} });
Object.defineProperty(tabs, 'MailReader', { enumerable: true, get: () => [['read_at', 'cursor', 'day', 'gmail_calls'], [String(readerStopped ? clock - 46 * 60000 : clock - 30 * 60000), '', '', '']] });
const text = (sender, body, at, from = 'x@txt.voice.google.com') => ({
  getId: () => sender + at,
  getFrom: () => '"' + sender + '" <' + from + '>',
  getSubject: () => 'New text message from ' + sender,
  getPlainBody: () => body + '\n\nTo respond to this text message, reply to this email or visit Google Voice.\nYOUR ACCOUNT',
  getDate: () => new FakeDate(at)
});
const GmailApp = { search() { throw new Error('the turnout app never reads Gmail'); } };

let cache = {};
const CacheService = {
  getScriptCache: () => ({
    get: key => cache[key] === undefined ? null : cache[key],
    getAll: keys => Object.fromEntries(keys.filter(key => cache[key] !== undefined).map(key => [key, cache[key]])),
    put: (key, value) => { cache[key] = value; },
    putAll: values => Object.assign(cache, values),
    remove: key => { delete cache[key]; }
  })
};

const mondays = ['2026-08-31', '2026-09-07', '2026-09-14', '2026-09-21', '2026-09-28', '2026-10-05', '2026-10-12', '2026-10-19'];
const siteRoster = {};
// A usual Monday is 20: these three plus 17 others the desk doesn't know, so 20 is the forecast total.
const others = Array.from({ length: 17 }, (_, i) => 'Other Player ' + i);
mondays.forEach(d => { siteRoster[d] = ['Ada Every', 'Bo Mondays', 'Hal Unknown'].concat(others); });
mondays.map(d => new Date(Date.parse(d) + 2 * 86400000).toISOString().slice(0, 10)).forEach(d => { siteRoster[d] = ['Ada Every', 'Hal Unknown']; });
// Big enough to need more than one cache part.
siteRoster['2024-01-01'] = Array.from({ length: 4000 }, (_, i) => 'Long Ago Player ' + i);
const fetched = [];
let siteDown = false;
let closures = { days: {} };
// Clover's Hosted Checkout: each request kept, and the next reply as set.
const CLOVER_URL = 'https://api.clover.com/invoicingcheckoutservice/v1/checkouts';
const checkouts = [];
let cloverReply = { code: 200, body: { href: 'https://checkout.clover.com/pay/abc123', checkoutSessionId: 'abc123' } };
const UrlFetchApp = {
  fetch(url, options) {
    if (url === CLOVER_URL) {
      const payload = JSON.parse(options.payload);
      checkouts.push({ options, payload });
      // As Clover answered in December 2026.
      if (!payload.customer) return { getResponseCode: () => 404, getContentText: () => JSON.stringify({ message: 'Customer can\'t be null' }) };
      if (cloverReply.refuseEmpty && !Object.keys(payload.customer).length) return { getResponseCode: () => cloverReply.refuseEmpty, getContentText: () => JSON.stringify({ message: 'First name is required' }) };
      if (cloverReply.code === 'throw') throw new Error('Address unavailable: ' + url);
      return { getResponseCode: () => cloverReply.code, getContentText: () => JSON.stringify(cloverReply.body) };
    }
    fetched.push(url);
    const body = url.endsWith('/data/session-roster.json') ? siteRoster : url.endsWith('/data/closures.json') ? closures : null;
    return { getResponseCode: () => (siteDown || !body ? 503 : 200), getContentText: () => JSON.stringify(body) };
  }
};
let properties = { DESK_SHEET_ID: 'desk-sheet' };
const context = {
  Date: FakeDate, JSON, Math, Object, Array, String, Number, RegExp, Error, isFinite, console: { error() {}, warn() {}, log() {} },
  Utilities, SpreadsheetApp, GmailApp, CacheService, UrlFetchApp,
  PropertiesService: { getScriptProperties: () => ({
    getProperty: key => properties[key] === undefined ? null : properties[key],
    getProperties: () => Object.assign({}, properties),
    setProperty: (key, value) => { properties[key] = String(value); },
    deleteProperty: key => { delete properties[key]; }
  }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: body => ({ body, setMimeType() { return this; } }) },
  Session: { getActiveUser: () => ({ getEmail: () => '' }), getEffectiveUser: () => ({ getEmail: () => 'club@example.com' }) }
};
context.globalThis = context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(__dirname + '/Turnout.js', 'utf8'), context);
vm.runInContext(source, context);
vm.runInContext(prepaySource, context);
vm.runInContext(visitsSource, context);
// Answers cross from the script's realm as JSON, the way the page receives them.
const call = (name, ...args) => JSON.parse(JSON.stringify(context[name](...args)));

const at = (time) => Date.parse('2026-10-26T' + time + ':00Z') + 7 * 3600000; // Pacific wall clock on October 26
messages = [
  text('Dee Texter', 'Coming tonight!', at('09:30')),
  text('Cy Desk', 'See you at 7', at('08:00')),
  text('Faye A', 'in', at('09:00')),
  text('Eli Twin', 'Running late, save me a spot', at('09:10')),
  text('Ivy Nobody', 'Coming', at('09:15')),
  text('(925) 555-0142', 'Is there RR tonight? I will come', at('09:20')),
  text('Jo Changed', 'Coming tonight', at('08:00')),
  text('Jo Changed', 'Sorry, can\'t make it after all', at('09:40')),
  text('Kim Student', 'STUDENT Mon 5pm', at('09:00')),
  text('Pat Asks', 'What time does the round robin start?', at('09:05')),
  text('Quinn Asks', 'Can I come tonight?', at('09:06')),
  text('Lou Staff', 'STAFF', at('09:00')),
  text('Mo Yesterday', 'Coming', Date.parse('2026-10-25T20:00:00Z')),
  text('Not Voice', 'Coming', at('09:00'), 'someone@example.com')
];

const answer = call('turnout');
assert.equal(answer.ok, true);
assert.equal(answer.date, '2026-10-26');
assert.equal(answer.phase, 'signup');
assert.equal(answer.today, true);
assert.equal(answer.updatedAt, clock);
const zone = label => answer.brackets.find(b => b.label === label);
assert.deepEqual(zone('1200–1399'), { label: '1200–1399', min: 1200, max: 1400, here: 1, texted: 0, likely: 0, expected: 1 }, 'Ada signed in at her starting rating; signed in beats likely');
assert.equal(zone('1000–1199').here, 1, 'Cy signed in and also texted: counted once, as here');
assert.equal(zone('1000–1199').texted, 0);
assert.equal(zone('1600+').texted, 1, 'Dee texted');
assert.equal(zone('800–999').texted, 1, 'Fay texted under her alias');
assert.equal(zone('600–799').likely, 0, 'Bo comes Mondays only: probable, not likely');
assert.equal(zone('600–799').expected, 1, 'but Bo is in the forecast');
assert.deepEqual(answer.unrated, { here: 0, texted: 3, expected: 3 }, 'two Eli Twins, Ivy (no player) and a number with no contact name');
assert.equal(answer.brackets.reduce((sum, b) => sum + b.here + b.texted, 0), 4);

const said = JSON.stringify(answer);
['Ada', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay', 'Ivy', 'Jo', 'Hal', 'Pat', 'Quinn', '555', '0142', 'p-', 'tonight', 'Coming'].forEach(word => {
  assert.ok(!said.includes(word), 'the public answer never carries a name, number, id or text: ' + word);
});
assert.equal(opened[0], 'desk-sheet');
assert.ok(searches.length > 0, 'texts are read from the desk Sheet');
assert.deepEqual(fetched, ['https://concordtabletennisclub.com/data/closures.json', 'https://concordtabletennisclub.com/data/session-roster.json']);
assert.ok(Object.keys(cache).filter(key => key.startsWith('site:/data/session-roster.json:')).length >= 2, 'the roster is cached in parts');

// CTTC Turnout Logs: one row per text counted or left out, and one for the counts, with codes in place of people.
const LOG = 'CTTC Turnout Logs';
const logRows = () => tabs[LOG].slice(1).map(row => row.map(value => String(value).replace(/^'/, '')));
const rowsOf = what => logRows().filter(row => row[2] === what);
assert.deepEqual(JSON.parse(JSON.stringify(tabs[LOG][0])), ['at', 'level', 'what', 'session', 'ref', 'detail'], 'the desk log\'s columns');
assert.deepEqual(rowsOf('text_counted').map(row => row[5]).sort(), [
  'front desk: contact name is not exactly one player', 'front desk: contact name is not exactly one player',
  'front desk: no contact name', 'zone=1000–1199', 'zone=1600+', 'zone=800–999'
], 'Eli Twin and Ivy, the number, Cy, Dee and Faye A');
assert.deepEqual(rowsOf('text_skipped').map(row => row[5]).sort(), [
  'latest text only asks a question', 'latest text only asks a question', 'latest text says not coming',
  'only commands for the coaching or volunteer apps', 'only commands for the coaching or volunteer apps'
], 'Pat and Quinn ask, Jo cannot make it, Kim and Lou only sent commands');
assert.deepEqual(rowsOf('turnout_counts').map(row => row[5]), ['phase=signup playing=7 here=2 texted=5 likely=0 expected=' + answer.brackets.reduce((sum, b) => sum + b.expected, 3)]);
logRows().forEach(row => {
  assert.equal(row[1], 'step');
  if (/^text_/.test(row[2])) assert.match(row[4], /^S[0-9A-F]{6}$/, 'a texter is a code');
  if (/^text_/.test(row[2]) || row[2] === 'turnout_counts') assert.equal(row[3], '2026-10-26');
});
const logText = JSON.stringify(tabs[LOG]);
['Ada', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay', 'Ivy', 'Jo', 'Kim', 'Lou', 'Pat', 'Quinn', '555', '0142', 'p-', 'Coming', 'STUDENT', 'STAFF'].forEach(word => {
  assert.ok(!logText.includes(word), 'the log never holds a name, number, id or text: ' + word);
});
assert.equal(new Set(rowsOf('text_counted').concat(rowsOf('text_skipped')).map(row => row[4])).size, 11, 'one code per sender');
const firstLog = logRows().length;

// The same minute is served from the cache: no Sheet.
const before = { opened: opened.length, searches: searches.length };
assert.deepEqual(call('turnout'), answer);
assert.deepEqual({ opened: opened.length, searches: searches.length }, before);
const served = JSON.parse(context.doGet().body);
assert.deepEqual(served, answer, 'doGet answers the same as turnout');

// A minute later the answer is worked out again, but the site's files come from the cache.
delete cache.turnout;
const fetchedBefore = fetched.length;
tabs.SessionPlayers.push(['s-now', 'p-dee', 2, 1710, '']);
const next = call('turnout');
assert.equal(fetched.length, fetchedBefore, 'site files are cached for an hour');
assert.equal(next.brackets[6].here, 1, 'Dee is now signed in');
assert.equal(next.brackets[6].texted, 0);
assert.equal(logRows().length, firstLog + 1, 'a minute later only the changed counts are logged: no text is logged twice');
assert.match(rowsOf('turnout_counts')[1][5], /playing=7 here=3 texted=4/);
call('turnout');
delete cache.turnout;
call('turnout');
assert.equal(logRows().length, firstLog + 1, 'nothing changed, nothing logged');

// After 7:15 PM: no forecast, only who is playing.
cache = {};
clock = at('19:20');
const late = call('turnout');
assert.equal(late.phase, 'underway');
assert.equal(late.brackets.reduce((sum, b) => sum + b.likely, 0), 0);
assert.equal(late.brackets[1].expected, 0, 'Bo did not come');
assert.equal(late.brackets[4].expected, 1, 'expected is who is playing');

// On Friday it is about Monday: no texts or desk yet, only the forecast.
cache = {};
clock = Date.parse('2026-10-23T17:00:00Z');
searches = [];
const friday = call('turnout');
assert.equal(friday.date, '2026-10-26');
assert.equal(friday.phase, 'ahead');
assert.equal(friday.today, false);
assert.equal(searches.length, 0, 'texts are only read on the night itself');
assert.equal(friday.brackets[4].here, 1, 'a session already started for Monday still counts: Ada is on it');
assert.equal(friday.brackets[4].likely, 0, 'so she is not also likely');
assert.equal(friday.brackets[1].expected, 1, 'Bo is in the forecast');

// Trouble: a short public message, and nothing cached.
cache = {};
siteDown = true;
assert.deepEqual(call('turnout'), { ok: false, error: 'Live turnout is not available right now.' });
assert.equal(cache.turnout, undefined);
assert.deepEqual(rowsOf('turnout_failed').map(row => [row[1], row[5]]), [['error', 'The site answered 503 for /data/closures.json']], 'a failure is logged as an error');
call('turnout');
assert.equal(rowsOf('turnout_failed').length, 1, 'the same failure is logged once in ten minutes, however often the page asks');
siteDown = false;
properties = {};
assert.equal(call('turnout').ok, false, 'no desk Sheet set');
properties = { DESK_SHEET_ID: 'desk-sheet' };

// setup only works for the owner in the editor.
assert.match(call('setup'), /signed in as the owner/);
context.Session.getActiveUser = () => ({ getEmail: () => 'club@example.com' });
const logged = [];
context.console.log = line => logged.push(line);
assert.match(call('setup'), /^Ready: 8 players in the desk Sheet, \d+ published nights\.$/);
assert.match(rowsOf('turnout_setup')[0][5], /^players=8 nights=\d+$/);
assert.deepEqual(logged.map(line => /^Ready: /.test(line)), [true], 'the editor shows the result: Run displays only the log');

// A desk whose mail reader stopped: the page still answers, and the log says texts are not being collected, once.
cache = {};
clock = at('10:00');
readerStopped = true;
assert.equal(call('turnout').ok, true);
delete cache.turnout;
call('turnout');
assert.deepEqual(rowsOf('texts_not_collected').map(row => row[1]), ['error'], 'logged once, as an error');
readerStopped = false;

// Which day a text counts for is the Pacific day it arrived, never the UTC day: a 5:30 PM text is already "tomorrow"
// in UTC, and a text just before midnight on Sunday is already Monday in UTC. Checked in daylight time (PDT, UTC-7),
// in standard time (PST, UTC-8), and across the November 1 change.
const desk = SpreadsheetApp.openById('desk-sheet');
const countsOn = (date, iso) => {
  messages = [text('Tess Timing', 'Coming', Date.parse(iso))];
  return context.voiceSenders_(desk, date).length;
};
[
  ['2026-10-26', '2026-10-27T00:30:00Z', 1, 'PDT: Monday 5:30 PM counts for Monday, though UTC says Tuesday'],
  ['2026-10-26', '2026-10-27T06:59:00Z', 1, 'PDT: Monday 11:59 PM counts for Monday'],
  ['2026-10-26', '2026-10-27T07:00:00Z', 0, 'PDT: Tuesday 12:00 AM is not Monday'],
  ['2026-10-26', '2026-10-26T06:30:00Z', 0, 'PDT: Sunday 11:30 PM is not Monday, though UTC says Monday'],
  ['2026-10-26', '2026-10-26T07:00:00Z', 1, 'PDT: Monday 12:00 AM is Monday'],
  ['2026-11-09', '2026-11-10T01:30:00Z', 1, 'PST: Monday 5:30 PM counts for Monday, though UTC says Tuesday'],
  ['2026-11-09', '2026-11-10T07:30:00Z', 1, 'PST: Monday 11:30 PM counts for Monday (in PDT this would be Tuesday)'],
  ['2026-11-09', '2026-11-10T08:00:00Z', 0, 'PST: Tuesday 12:00 AM is not Monday'],
  ['2026-11-09', '2026-11-09T07:30:00Z', 0, 'PST: Sunday 11:30 PM is not Monday (in PDT this would be Monday)'],
  ['2026-11-02', '2026-11-02T07:30:00Z', 0, 'the day after the change: Sunday 11:30 PM PST is not Monday'],
  ['2026-11-02', '2026-11-02T08:00:00Z', 1, 'and Monday 12:00 AM PST is']
].forEach(([date, iso, count, why]) => assert.equal(countsOn(date, iso), count, why));
messages = [];

// ---- Paying ahead by card (Prepay.js) ----
// The fees are the desk's (apps-script/NightFees.js).
const fees = {};
vm.runInNewContext(fs.readFileSync(__dirname + '/../apps-script/NightFees.js', 'utf8'), fees);
assert.deepEqual({ ...context.PREPAY_FEES }, { ...fees.NIGHT_FEES }, 'Prepay.js PREPAY_FEES match NIGHT_FEES');
assert.deepEqual(JSON.parse(JSON.stringify(context.PREPAY_SPECIAL_NIGHTS)), JSON.parse(JSON.stringify(fees.SPECIAL_NIGHTS)), 'Prepay.js PREPAY_SPECIAL_NIGHTS match the desk');

properties = { DESK_SHEET_ID: 'desk-sheet', CLOVER_CHECKOUT_TOKEN: 'tok-secret-123', CLOVER_MERCHANT_ID: 'MERCHANT123' };
cache = {};
clock = at('10:00');
const prepay = params => JSON.parse(context.doGet({ parameter: Object.assign({ prepay: '1' }, params) }).body);
const ada = { name: 'Ada Every', kind: 'member', date: '2026-10-26', amount: '10' };
const logsBefore = logRows().length;
const started = prepay(ada);
assert.deepEqual(started, { ok: true, href: 'https://checkout.clover.com/pay/abc123', amount: 10 });
assert.equal(checkouts.length, 1);
const sent = checkouts[0];
const paidRef = /&ref=([0-9a-f]{32})$/.exec(sent.payload.redirectUrls.success)[1];
assert.ok(!JSON.stringify(started).includes(paidRef), 'the page is not told the reference: only Clover\'s paid address carries it');
assert.equal(sent.options.method, 'post');
assert.equal(sent.options.headers.Authorization, 'Bearer tok-secret-123');
assert.equal(sent.options.headers['X-Clover-Merchant-Id'], 'MERCHANT123');
assert.deepEqual(sent.payload, {
  customer: {},
  shoppingCart: { lineItems: [{ name: 'CTTC round robin, Mon Oct 26', price: 1000, unitQty: 1, note: 'Member: Ada Every' }] },
  redirectUrls: {
    success: 'https://concordtabletennisclub.com/pay.html?paid=2026-10-26&ref=' + paidRef,
    failure: 'https://concordtabletennisclub.com/pay.html?prepay=failed',
    cancel: 'https://concordtabletennisclub.com/pay.html?prepay=cancelled'
  }
}, 'an empty customer (with none Clover refuses, and it locks a name it is given); the line has the name the desk matches on, the night, and the price in cents');
assert.equal(properties['PREPAY_COUNT_2026-10-26'], '1');
const startedRow = rowsOf('prepay_started')[0];
assert.equal(startedRow[3], '2026-10-26');
assert.match(startedRow[4], /^P[0-9A-F]{6}$/);
assert.match(startedRow[5], /^kind=member amount=\$10 count=1 ms=\d+$/);
assert.equal(logRows().length, logsBefore + 1);

// The price is the app's own: a page that shows another amount, or another day, is told to reload, and nothing is
// started.
assert.deepEqual(prepay(Object.assign({}, ada, { amount: '15' })), { ok: false, reason: 'changed', error: 'Tonight\'s price is $10. Reload the page and try again.', amount: 10 });
assert.equal(prepay(Object.assign({}, ada, { date: '2026-10-25' })).reason, 'changed', 'a page left open from yesterday');
['visitor', 'intro', 'junior'].forEach(kind => assert.equal(prepay(Object.assign({}, ada, { kind, amount: String(fees.NIGHT_FEES[kind]) })).ok, true, kind));
assert.equal(checkouts[checkouts.length - 1].payload.shoppingCart.lineItems[0].price, 500, 'Under 18 is $5');
assert.equal(checkouts[checkouts.length - 1].payload.shoppingCart.lineItems[0].note, 'Under 18: Ada Every');
// What the page sends is checked before anything else.
[{ name: '' }, { name: 'A' }, { name: 'R2D2 Droid' }, { name: 'x@y.com' }, { name: '<b>Ada</b>' }, { name: 'Ada'.repeat(21) }, { kind: 'volunteer' }, { date: 'today' }]
  .forEach(bad => assert.equal(prepay(Object.assign({}, ada, bad)).reason, 'invalid', JSON.stringify(bad)));
const one = prepay(Object.assign({}, ada, { name: '  José   Núñez ' }));
assert.equal(one.ok, true, 'accented names are names');
assert.equal(checkouts[checkouts.length - 1].payload.shoppingCart.lineItems[0].note, 'Member: José Núñez', 'spaces tidied');
prepay(Object.assign({}, ada, { name: 'Prince' }));
assert.equal(checkouts[checkouts.length - 1].payload.shoppingCart.lineItems[0].note, 'Member: Prince', 'one name is a name');

// Open on round robin days only, until 8:30 PM, and never on a day the gym is closed.
const startedCount = () => checkouts.length;
let n = startedCount();
clock = at('20:29');
assert.equal(prepay(ada).ok, true, '8:29 PM is still open');
clock = at('20:30');
assert.deepEqual(prepay(ada), { ok: false, reason: 'closed', error: 'Paying ahead works on round robin days and Fridays until 8:30 PM. You can pay at the desk.' });
clock = Date.parse('2026-10-27T17:00:00Z');
assert.equal(prepay(Object.assign({}, ada, { date: '2026-10-27' })).reason, 'closed', 'Tuesday has no round robin');
clock = at('10:00');
cache = {};
closures = { days: { '2026-10-26': 'full' } };
assert.equal(prepay(ada).reason, 'closed', 'a closed night');
closures = { days: {} };
cache = {};
assert.equal(startedCount(), n + 1, 'only the open one reached Clover');
// A Saturday special: $5 for everyone, and Saturday's round robin ends at 6 PM.
clock = Date.parse('2026-11-14T18:00:00Z');
const saturday = Object.assign({}, ada, { kind: 'visitor', date: '2026-11-14' });
assert.equal(prepay(Object.assign({}, saturday, { amount: '15' })).amount, 5);
assert.equal(prepay(Object.assign({}, saturday, { amount: '5' })).ok, true);
assert.equal(checkouts[checkouts.length - 1].payload.shoppingCart.lineItems[0].price, 500);
assert.equal(checkouts[checkouts.length - 1].payload.shoppingCart.lineItems[0].name, 'CTTC round robin, Sat Nov 14');
assert.deepEqual(Object.keys(properties).filter(key => /^PREPAY_COUNT_/.test(key)), ['PREPAY_COUNT_2026-11-14'], 'yesterday\'s counter is removed');
clock = Date.parse('2026-11-15T02:05:00Z'); // Saturday 6:05 PM Pacific
assert.equal(prepay(Object.assign({}, saturday, { amount: '5' })).reason, 'closed', 'after Saturday\'s round robin has ended');
// A Friday: open play, no round robin, and paying ahead works the same, until 8:30 PM, unless the gym is closed.
clock = Date.parse('2026-11-27T18:00:00Z'); // Friday 10:00 AM Pacific, a special night
const openPlayFriday = Object.assign({}, ada, { date: '2026-11-27', amount: '5' });
assert.equal(prepay(openPlayFriday).ok, true, 'Friday morning is open');
assert.equal(checkouts[checkouts.length - 1].payload.shoppingCart.lineItems[0].name, 'CTTC open play, Fri Nov 27');
clock = Date.parse('2026-11-28T04:29:00Z'); // Friday 8:29 PM
assert.equal(prepay(openPlayFriday).ok, true, 'Friday 8:29 PM is still open');
clock = Date.parse('2026-11-28T04:30:00Z'); // Friday 8:30 PM
assert.equal(prepay(openPlayFriday).reason, 'closed', 'Friday 8:30 PM');
clock = Date.parse('2026-11-27T18:00:00Z');
cache = {};
closures = { days: { '2026-11-27': 'full' } };
assert.equal(prepay(openPlayFriday).reason, 'closed', 'a closed Friday');
closures = { days: {} };
cache = {};
// Christmas Day is free for everyone: no checkout starts, whatever amount an old page shows.
clock = Date.parse('2026-12-25T18:00:00Z');
const beforeChristmas = checkouts.length;
for (const amount of ['0', '5', '10']) {
  const answer = prepay(Object.assign({}, ada, { date: '2026-12-25', amount }));
  assert.deepEqual([answer.ok, answer.reason], [false, 'free']);
  assert.match(answer.error, /Everyone plays free today/);
}
// By Pacific time: refused all through Friday evening, when it is already the 26th in UTC, from midnight to midnight.
for (const [instant, date, free] of [['2026-12-24T23:59:00-08:00', '2026-12-24', false], ['2026-12-25T00:01:00-08:00', '2026-12-25', true], ['2026-12-25T16:01:00-08:00', '2026-12-25', true],
  ['2026-12-25T19:00:00-08:00', '2026-12-25', true], ['2026-12-26T00:01:00-08:00', '2026-12-26', false]]) {
  clock = Date.parse(instant);
  assert.equal(prepay(Object.assign({}, ada, { date, amount: '999' })).reason === 'free', free, instant);
}
assert.equal(checkouts.length, beforeChristmas, 'nothing reached Clover');
clock = Date.parse('2027-01-08T18:00:00Z'); // a Friday after the special: the usual fees
assert.equal(prepay(Object.assign({}, ada, { kind: 'visitor', date: '2027-01-08', amount: '15' })).ok, true, 'a Friday at the usual fee');
assert.equal(checkouts[checkouts.length - 1].payload.shoppingCart.lineItems[0].price, 1500);

// Trouble with Clover or the setup: a short message for the page, an error in the log, and no address.
clock = at('11:00');
cache = {};
cloverReply = { code: 401, body: { message: 'Unauthorized for merchant MERCHANT123' } };
assert.deepEqual(prepay(ada), { ok: false, reason: 'unavailable', error: 'Card payment is not available right now. You can pay at the desk.' });
assert.match(rowsOf('prepay_failed').slice(-1)[0][5], /^HTTP 401 /);
assert.equal(rowsOf('prepay_name_sent').length, 0, 'a bad token is not asked twice');
// Clover refusing an empty customer: asked once more with the name, and the player still gets the page.
for (const [name, customer] of [['Ada Every', { firstName: 'Ada', lastName: 'Every' }], ['Prince', { firstName: 'Prince' }]]) {
  const before = startedCount();
  cloverReply = { code: 200, refuseEmpty: 400, body: { href: 'https://checkout.clover.com/pay/abc123' } };
  assert.equal(prepay(Object.assign({}, ada, { name })).ok, true, name);
  assert.equal(startedCount(), before + 2);
  const [first, second] = checkouts.slice(-2).map(one => one.payload);
  assert.deepEqual(second, Object.assign({}, first, { customer }), 'the same checkout, with the name');
  const warned = rowsOf('prepay_name_sent').slice(-1)[0];
  assert.equal(warned[5], 'HTTP 400 First name is required');
  assert.ok(!JSON.stringify(warned).includes(name), 'no name in the log');
}
cloverReply = { code: 404, body: { message: 'Not found' } };
n = startedCount();
assert.equal(prepay(ada).reason, 'unavailable');
assert.equal(startedCount(), n + 2, 'twice at most');
cloverReply = { code: 200, body: { href: 'https://evil.example.com/clover.com/' } };
assert.equal(prepay(ada).reason, 'unavailable', 'only a Clover address is passed on');
cloverReply = { code: 'throw' };
assert.equal(prepay(ada).reason, 'unavailable');
cloverReply = { code: 200, body: { href: 'https://checkout.clover.com/pay/abc123' } };
delete properties.CLOVER_CHECKOUT_TOKEN;
n = startedCount();
assert.equal(prepay(ada).reason, 'unavailable');
prepay(ada);
assert.equal(startedCount(), n, 'nothing sent without a token');
assert.equal(rowsOf('prepay_not_set_up').length, 1, 'logged once');
properties.CLOVER_CHECKOUT_TOKEN = 'tok-secret-123';

// The daily cap: a warning at 120, and nothing more after 150.
properties['PREPAY_COUNT_2026-10-26'] = '119';
assert.equal(prepay(ada).ok, true);
assert.equal(rowsOf('prepay_cap_near').length, 1);
properties['PREPAY_COUNT_2026-10-26'] = '149';
assert.equal(prepay(ada).ok, true, 'the 150th');
n = startedCount();
assert.deepEqual(prepay(ada), { ok: false, reason: 'busy', error: 'Paying ahead is not available right now. You can pay at the desk.' });
assert.equal(startedCount(), n);
assert.equal(rowsOf('prepay_cap_reached').length, 1);

// What the checkout writes on Clover's order is what the desk reads back (apps-script/CloverPayments.js, cloverPrepayOf_):
// every fee, and names as players pick or type them.
const deskSource = fs.readFileSync(__dirname + '/../apps-script/CloverPayments.js', 'utf8');
const deskReader = {};
vm.runInNewContext(/var CLOVER_PREPAY_LINE_ = [^\n]+\nvar CLOVER_PREPAY_NOTE_ = [^\n]+\nfunction cloverPrepayOf_\([\s\S]*?\n}\n/.exec(deskSource)[0], deskReader);
Object.keys(context.PREPAY_KINDS).forEach(kind => {
  ['Ada Every', 'José Núñez', "Mary-Kate O'Neil", 'Prince'].forEach(name => {
    // A round robin Monday and an open play Friday.
    ['2026-11-23', '2026-11-27'].forEach(date => {
      const line = JSON.parse(JSON.stringify(context.prepayCheckout_(name, kind, date, 10))).shoppingCart.lineItems[0];
      assert.deepEqual(JSON.parse(JSON.stringify(deskReader.cloverPrepayOf_({ lineItems: { elements: [line] } }))), { kind: context.PREPAY_KINDS[kind], name }, kind + ' ' + name + ' on ' + date + ' reads back at the desk');
    });
  });
});

// ---- Paid ahead counts on the Tonight page, before the desk is open ----
// A fresh Monday: nobody signed in, nobody texted, the usual directory.
const sessionPlayers = tabs.SessionPlayers;
tabs.SessionPlayers = [sessionPlayers[0]];
properties = { DESK_SHEET_ID: 'desk-sheet', CLOVER_CHECKOUT_TOKEN: 'tok-secret-123', CLOVER_MERCHANT_ID: 'MERCHANT123', 'PREPAY_PAID_2026-10-21': '["old night"]' };
cache = {};
messages = [];
clock = at('12:00');
const paidBack = ref => JSON.parse(context.doGet({ parameter: { prepaid: '1', ref } }).body);
const payAs = (name, extra) => {
  assert.equal(prepay(Object.assign({}, ada, { name }, extra)).ok, true, name);
  return /&ref=([0-9a-f]{32})$/.exec(checkouts[checkouts.length - 1].payload.redirectUrls.success)[1];
};
const look = () => { delete cache.turnout; return call('turnout'); };
const playing = seen => seen.unrated.texted + seen.unrated.here + seen.brackets.reduce((sum, b) => sum + b.here + b.texted, 0);
const adaRef = payAs('Ada Every');
assert.equal(playing(call('turnout')), 0, 'starting a checkout counts nobody: it is not paid yet');
assert.deepEqual(paidBack('0'.repeat(32)), { ok: true, counted: false }, 'a made-up reference');
assert.deepEqual(paidBack('ada'), { ok: true, counted: false });
assert.deepEqual(paidBack(adaRef), { ok: true, counted: true });
assert.deepEqual(paidBack(adaRef), { ok: true, counted: true }, 'a reload');
assert.equal(properties['PREPAY_PAID_2026-10-26'], '["ada every"]', 'kept once');
assert.equal(properties['PREPAY_PAID_2026-10-21'], undefined, 'earlier nights are dropped');
const afterPay = call('turnout');
assert.equal(playing(afterPay), 1, 'on the next look, without waiting out the minute\'s cache');
assert.equal(afterPay.brackets[4].texted, 1, 'at her rating, with those who texted');
assert.equal(afterPay.brackets[4].likely, 0, 'no longer only likely');
assert.match(rowsOf('paid_counted').slice(-1)[0][5], /^by=card zone=1200–1399$/);
// Someone new to the desk, and an alias.
assert.equal(paidBack(payAs('Zed Newcomer', { kind: 'intro' })).counted, true);
assert.equal(paidBack(payAs('Faye A')).counted, true);
assert.equal(playing(look()), 3);
assert.equal(look().unrated.texted, 1, 'the newcomer waits at the front desk');
// Texting as well, or signing in at the desk, never counts anyone twice.
messages = [text('Ada Every', 'Coming tonight', at('11:00')), text('Zed Newcomer', 'I am coming', at('11:05'))];
assert.equal(playing(look()), 3);
tabs.SessionPlayers.push(['s-now', 'p-ada', 1, 1240, '']);
assert.equal(playing(look()), 3);
assert.equal(look().brackets[4].here, 1, 'signed in beats paid');
tabs.SessionPlayers.pop();
// "Can't make it" after paying takes them off; the desk's open play list does too.
messages = [text('Ada Every', 'Sorry, can\'t make it tonight', at('13:00'))];
assert.equal(playing(look()), 2);
messages = [];
tabs.OpenPlay = [['session_date', 'player_id', 'updated_at'], ['2026-10-26', 'p-fay', ''], ['2026-10-19', 'p-ada', '']];
assert.equal(playing(look()), 2, 'Fay is on open play tonight; Ada was last week');
delete tabs.OpenPlay;

// Venmo payments the desk's mail reader recorded: an adult's fee, today, before sign-up closes, from exactly one player.
const venmo = (payer, amount, time, id, kind = 'paid', day = 0) => ['m' + id, id, new FakeDate(at(time) + day * 86400000), kind, payer, amount, '', '', ''];
const venmoHead = ['message_id', 'payment_id', 'paid_at', 'kind', 'payer', 'amount', 'memo', 'text', 'created_at'];
delete properties['PREPAY_PAID_2026-10-26'];
tabs.VenmoPayments = [venmoHead, venmo('Bo Mondays', 10, '11:30', 'v1'), venmo('Dee Texter', 25, '11:31', 'v2'), venmo('Cy Desk', 5, '11:32', 'v3'),
  venmo('Eli Twin', 10, '11:33', 'v4'), venmo('Nobody Known', 10, '11:34', 'v5'), venmo('Gus Unrated', 10, '11:35', 'v6', 'unreadable'),
  venmo('Ada Every', 10, '11:36', 'v7', 'paid', -1), venmo('Ada Every', 10, '19:20', 'v8')];
let seen = look();
assert.equal(playing(seen), 1, 'only Bo: not $25, not $5 (a parent for a junior), not two players of one name, not a stranger, not yesterday, not after sign-up closed');
assert.equal(seen.brackets[1].texted, 1);
assert.match(rowsOf('paid_counted').slice(-1)[0][5], /^by=venmo zone=600–799$/);
// The desk's Venmo links decide first, and what the desk set aside, undid or saw refunded does not count.
tabs.VenmoLinks = [['link_key', 'player_id', 'source', 'updated_at'], ['venmo:nobody known', 'p-dee', 'hand', ''], ['venmo:bo mondays', '', 'hand', '']];
seen = look();
assert.deepEqual([playing(seen), seen.brackets[6].texted, seen.brackets[1].texted], [1, 1, 0]);
delete tabs.VenmoLinks;
const matchHead = ['payment_id', 'session_id', 'player_id', 'how', 'amount', 'card', 'paid_at', 'updated_at'];
['held', 'ignored', 'refunded'].forEach(how => {
  tabs.VenmoMatches = [matchHead, ['venmo-v1', 'session-2026-10-26', how === 'refunded' ? 'p-bo' : '', how, 10, '', '', '']];
  assert.equal(playing(look()), 0, how);
});
tabs.VenmoMatches = [matchHead, ['venmo-v1', 'session-2026-10-26', 'p-bo', 'name', 10, '', '', '']];
assert.equal(playing(look()), 1, 'matched at the desk');
delete tabs.VenmoMatches;
properties['PREPAY_PAID_2026-10-26'] = '["bo mondays"]';
assert.equal(playing(look()), 1, 'by card and by Venmo: once');
tabs.CloverMatches = [matchHead, ['c1', 'session-2026-10-26', 'p-bo', 'refunded', 10, '', '', '']];
assert.equal(playing(look()), 0, 'refunded at the desk');
delete tabs.CloverMatches;
delete tabs.VenmoPayments;
// Too late to play, an open play Friday, and a reference from another day count nobody.
const lateRef = payAs('Cy Desk');
clock = at('19:15');
assert.equal(paidBack(lateRef).counted, false, 'sign-up has closed');
clock = Date.parse('2026-10-27T17:00:00Z');
assert.equal(paidBack(lateRef).counted, false, 'the next day');
clock = Date.parse('2026-11-06T18:00:00Z');
assert.equal(paidBack(payAs('Cy Desk', { date: '2026-11-06' })).counted, false, 'a Friday has no Tonight page');
// The Pacific day and minute decide, in winter too: 3:14 PM on a Saturday counts, and its sign-up closes at 3:15.
clock = Date.parse('2026-11-14T23:14:00Z');
const saturdayRef = payAs('Cy Desk', { date: '2026-11-14', amount: '5' });
assert.equal(paidBack(saturdayRef).counted, true);
tabs.VenmoPayments = [venmoHead, ['m9', 'v9', new FakeDate('2026-11-14T23:14:00Z'), 'paid', 'Bo Mondays', 5, '', '', '']];
assert.equal(look().brackets[1].texted, 1, 'the $5 night: everyone\'s fee');
delete tabs.VenmoPayments;
tabs.SessionPlayers = sessionPlayers;
cache = {};
clock = at('10:00');

// The log never holds a name or the token.
const allLog = JSON.stringify(logRows());
['Ada', 'Every', 'José', 'Prince', 'Zed', 'Bo ', 'Mondays', 'tok-secret'].forEach(word => assert.ok(!allLog.includes(word), word + ' is not in the log'));
// And the turnout answer is unchanged: doGet without prepay still answers the counts.
assert.equal(JSON.parse(context.doGet({ parameter: {} }).body).ok, true);

// ---- How many times each page of the site is opened (Visits.js): one number a page a day, and nothing else ----
const open = (page, more) => context.doPost(Object.assign({ postData: { contents: page }, parameter: {} }, more)).body;
const pagesCounted = JSON.parse(JSON.stringify(context.VISIT_PAGES));
// navtoggle.js sends the name of the page it is on: every page that loads it is on the list or marked data-uncounted, and no other is.
const siteRoot = __dirname + '/../';
const sending = fs.readdirSync(siteRoot).filter(name => name.endsWith('.html')).filter(name => {
  const html = fs.readFileSync(siteRoot + name, 'utf8');
  return /<script src="\/?navtoggle\.js[^>]*>/.test(html) && !/<body[^>]* data-uncounted/.test(html);
}).map(name => name.replace('.html', ''));
assert.deepEqual(pagesCounted, sending.sort());
clock = Date.parse('2026-12-28T18:00:00Z');
assert.equal(open('index'), 'ok'); open('index'); open('tonight');
const visitsNow = () => JSON.parse(properties.SITE_VISITS);
assert.deepEqual(visitsNow(), { date: '2026-12-28', total: 3, pages: { index: 2, tonight: 1 } });
// Anything but a page's name counts for nothing, and the answer never says so.
for (const junk of ['nosuchpage', '', '=IMPORTXML("x")', 'index\nada@example.com', '__proto__']) assert.equal(open(junk), 'ok');
assert.equal(context.doPost().body, 'ok');
assert.equal(visitsNow().total, 3);
assert.equal(tabs['Site Visits'], undefined, 'today waits in one property');
// Past midnight Pacific, not UTC: the first visit of the new day writes yesterday down.
clock = Date.parse('2026-12-29T07:59:00Z'); open('about');
assert.equal(visitsNow().date, '2026-12-28');
clock = Date.parse('2026-12-29T08:01:00Z'); open('about');
assert.deepEqual(visitsNow(), { date: '2026-12-29', total: 1, pages: { about: 1 } });
assert.deepEqual(tabs['Site Visits'].map(row => Array.from(row)).filter(row => row.length), [['date', 'page', 'opened'], ["'2026-12-28", 'about', 1], ["'2026-12-28", 'index', 2], ["'2026-12-28", 'tonight', 1]]);
assert.equal(rowsOf('site_visits_day').pop()[5], 'opened=4 pages=3');
// Someone calling the address in a loop is counted no further than the cap.
properties.SITE_VISITS = JSON.stringify({ date: '2026-12-29', total: 5000, pages: { index: 5000 } });
assert.equal(open('index'), 'ok'); open('index');
assert.equal(visitsNow().total, 5000);
assert.equal(rowsOf('visits_cap_reached').length, 1);

console.log('Turnout app checks passed');
