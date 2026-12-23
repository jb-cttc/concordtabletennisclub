const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');

// Synthetic people only (example.com, made-up names): real names and addresses never belong in the repository.
const manifest = JSON.parse(fs.readFileSync(__dirname + '/appsscript.json', 'utf8'));
assert.deepEqual(manifest.oauthScopes, [
  'https://www.googleapis.com/auth/spreadsheets',
  // Only to read the membership list when it is a Google Doc (DocumentApp has no read-only scope).
  'https://www.googleapis.com/auth/documents',
  'https://mail.google.com/',
  'https://www.googleapis.com/auth/script.send_mail',
  'https://www.googleapis.com/auth/script.scriptapp',
  // Only to read the home page's closures.json.
  'https://www.googleapis.com/auth/script.external_request',
  'https://www.googleapis.com/auth/userinfo.email'
]);
assert.equal(manifest.webapp.access, 'ANYONE_ANONYMOUS');
assert.equal(manifest.webapp.executeAs, 'USER_DEPLOYING', 'visitors never need Google access: the app acts as the owner');
assert.equal(manifest.timeZone, 'America/Los_Angeles');
assert.equal(fs.readFileSync(__dirname + '/.claspignore', 'utf8').trim(), 'check-*', 'the test is never pushed to Google');

const source = fs.readFileSync(__dirname + '/Code.js', 'utf8');
const globals = [...source.matchAll(/^function ([A-Za-z0-9_]+)\(/gm)].map(match => match[1]);
assert.deepEqual(globals.filter(name => !name.endsWith('_')).sort(), [
  'checkReplies', 'checkRepliesWatch', 'doGet', 'doPost', 'findPlayers', 'importMemberEmails', 'importSeedSheet', 'myNights', 'playerAccess', 'requestDrop', 'saveMyNights', 'setup', 'signUp', 'staffBoard', 'sweep'
], 'a public web app exposes every non-private function: only these may exist');
assert.doesNotMatch(source, /=>|`|^\s*(let|const|class)\s/m, 'Code.js is ES5 style, like the other Apps Script projects');

// ---- Fakes ----
const START = Date.parse('2026-10-19T17:00:00Z'); // Monday October 19, 2026, 10:00 AM Pacific (PDT)
let clock = START;
class FakeDate extends Date { static now() { return clock; } }
const pacificAt = (date, time) => { // Pacific wall clock -> ms, for the October to December 2026 dates used here
  const offset = date >= '2026-11-01' && date < '2027-03-14' ? 8 : 7;
  return Date.parse(date + 'T' + time + ':00Z') + offset * 3600000;
};
const grids = {};
const textFormatted = new Set();
const books = {};
const created = [];
const properties = {};
const sent = [];
let quota = 100;
let cache = {};
const cacheSeconds = {};
let held = 0;
let userHeld = false;
let activeEmail = '';
// Timers as Google keeps them: { handler, every } repeats, { handler, after } fires once.
let triggers = [];
const timers = () => triggers.map(trigger => trigger.handler + (trigger.every ? ' every ' + trigger.every : ' after ' + trigger.after / 60000)).sort();
let opened = [];
const makeSheet = (name, bookId) => {
  const key = bookId + '/' + name;
  grids[name] = grids[name] || [];
  const grid = grids[name];
  const range = (row, column, rows, columns) => {
    const handle = {
      getValues: () => { const out = []; for (let r = 0; r < rows; r += 1) out.push(Array.from({ length: columns }, (_, c) => (grid[row - 1 + r] || [])[column - 1 + c] ?? '')); return out; },
      setValues: values => {
        values.forEach((line, r) => {
          for (let c = 0; c < line.length; c += 1) {
            if (row + r > 1) assert.ok(textFormatted.has(key + ':' + (row + r)), 'cells are formatted as plain text before they are written');
            assert.equal(typeof line[c], 'string', 'only text is written');
            (grid[row - 1 + r] = grid[row - 1 + r] || [])[column - 1 + c] = line[c];
          }
        });
        return handle;
      },
      setNumberFormat: format => { assert.equal(format, '@'); for (let r = 0; r < rows; r += 1) textFormatted.add(key + ':' + (row + r)); return handle; },
      setFontWeight: () => handle,
      setDataValidation: rule => { validations[key] = Object.assign({ row, column, rows }, rule); return handle; }
    };
    return handle;
  };
  return {
    getLastRow: () => grid.length,
    getDataRange: () => ({ getValues: () => grid.map(line => line.slice()) }),
    getRange: range,
    deleteRows: (row, count) => { grid.splice(row - 1, count); },
    // Sheets reads a leading ' as "plain text" and does not store it.
    appendRow: values => { grid.push(Array.from(values, value => { assert.equal(String(value)[0], "'", 'appended values are kept as plain text'); return String(value).slice(1); })); },
    setFrozenRows: () => {},
    clearContents: () => { grid.length = 0; },
    hideSheet: () => { hidden.add(key); }
  };
};
const validations = {};
const docs = {};
// The home page's data/closures.json, as the site serves it. siteDown makes the fetch fail.
let site = { days: {}, notices: [] };
let siteDown = false;
const fetched = [];
const hidden = new Set();
const makeBook = id => {
  const sheets = {};
  return (books[id] = {
    getSheetByName: name => sheets[name] || null,
    insertSheet: name => (sheets[name] = makeSheet(name, id)),
    getSheets: () => Object.values(sheets),
    deleteSheet: () => {},
    getUrl: () => 'https://docs.google.com/spreadsheets/d/' + id,
    names: () => Object.keys(sheets).sort()
  });
};
const pacific = ms => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(ms)).map(part => [part.type, part.value]));
  return parts.year + '-' + parts.month + '-' + parts.day + ' ' + parts.hour + ':' + parts.minute;
};
// The desk's private Sheet: its Players tab, with columns in a different order than the desk writes them, to show they are
// found by header name. active is a checkbox (true/false) or text.
const PLAYERS = [
  ['p01', 'Sam Kim', true], ['p02', 'Sam Lee', true], ['p03', 'Ada Park', true], ['p04', 'Ben Ortiz', 'TRUE'], ['p05', 'Cal Diaz', true],
  ['p06', 'Dee Nguyen', true], ['p07', 'Eve Stone', 'true'], ['p08', 'Fay Moss', true], ['p09', 'Gus Hale', true], ['p10', 'Hal Reed', true],
  ['p11', 'Ivy Wong', true], ['p12', 'Jo Banks', true], ['p13', 'Kai Ford', true], ['p14', 'Lu Chen', true], ['p15', 'Max Gold', true],
  ['p16', 'Sasha Bell', true], ['p17', 'Sara Diaz', true], ['p18', 'Sal Roy', true], ['p19', 'Santi Ruiz', true], ['p20', 'Sage Hill', true],
  ['p21', 'Sandy Cole', true], ['p22', 'Saul Vega', true], ['p23', 'Samson Gray', false], ['p24', 'Ned Gone', 'FALSE'], ['p25', 'José Peña', true],
  ['p27', 'Ron Tate', true], ['p28', 'Susan Lake', true], ['p29', 'Zoey Hart', true],
  ['p30', 'Una Newman', true], ['p31', 'Vic Lowe', true], ['p32', 'Wes Hunt', true], ['p33', 'Tess Vale', true], ['p34', 'Uma Rios', true],
  ['p35', 'Gia Rowe', true], ['p36', 'Ivo Bly', true], ['p37', 'Jan Bly', true], ['p38', 'Xan Doe', true]
].concat(['Abe', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gil', 'Hap', 'Ike', 'Jud', 'Kip', 'Lars'].map((first, index) => ['q' + (40 + index), first + ' Queue', true]));
// Players with no email on file at the start: the seed and member imports, and the club-approval path, find theirs.
const NO_EMAIL = ['Ron Tate', 'Susan Lake', 'Zoey Hart', 'Una Newman', 'Vic Lowe', 'Wes Hunt', 'Tess Vale', 'Uma Rios', 'Gia Rowe', 'Ivo Bly', 'Jan Bly', 'Xan Doe'];
makeBook('desk-sheet-id').insertSheet('Players');
// The desk's one mail reader records every forwarded text in its VoiceTexts tab (apps-script/MailReader.js): the app reads
// texts there, never by searching Gmail. Here the tab simply holds the inbox; readerStopped is a desk that stopped collecting.
let readerStopped = false;
let passGrid = null;
let runtimeGrid = null;
let textReads = 0;
{
  const deskSheet = books['desk-sheet-id'].getSheetByName;
  books['desk-sheet-id'].getSheetByName = name => ({
    VoiceTexts: {
      getDataRange: () => ({ getValues: () => {
        textReads += 1;
        return [['message_id', 'received_at', 'from', 'subject', 'text']].concat(inbox.map(message => [message.getId(), String(message.getDate().getTime()), message.getFrom(), message.getSubject(), message.getPlainBody()]));
      } })
    },
    MailReader: { getLastRow: () => 2, getRange: () => ({ getValues: () => [[String(readerStopped ? clock - 46 * 60000 : clock - 30 * 60000)]] }) },
    // The desk's key for waking the app (apps-script/MailReader.js wakeKey_), in a hidden tab of its Sheet.
    AppWake: { getLastRow: () => 2, getRange: (row, column) => ({ getValues: () => [[row === 2 && column === 1 ? 'f'.repeat(64) : row === 2 && column === 2 ? 'a'.repeat(64) : 'key']] }) },
    // Who holds a Zeffy play pass on each special night (the desk's apps-script/FreeNightPasses.js); absent until the desk makes it.
    FreeNightPasses: passGrid && { getLastRow: () => passGrid.length, getRange: (row, column, rows, columns) => ({ getValues: () => passGrid.slice(row - 1, row - 1 + rows).map(line => line.slice(column - 1, column - 1 + columns)) }) },
    // Every app's timer run time for the day (the desk's apps-script/JobRuntime.js); absent until the desk makes it.
    JobRuntime: runtimeGrid && {
      getDataRange: () => ({ getValues: () => runtimeGrid.map(line => line.slice()) }),
      getRange: row => ({ setValues: values => { runtimeGrid[row - 1] = values[0].map(value => String(value).replace(/^'/, '')); } }),
      appendRow: values => { runtimeGrid.push(values.map(value => String(value).replace(/^'/, ''))); }
    }
  }[name] || deskSheet(name));
}
grids.Players.push(['display_name', 'current_rating', 'player_id', 'created_at', 'active', 'updated_at']);
PLAYERS.forEach(([id, name, active]) => grids.Players.push([name, 1500, id, new Date(START), active, '']));
const emailOf = name => name.toLowerCase().replace(/[^a-z]+/g, '.') + '@example.com';
const idOf = name => (PLAYERS.find(player => player[1] === name) || [''])[0];

// Google Voice forwards each text to Gmail; a Gmail reply to it goes back out as a text.
const inbox = [];
const replies = [];
const mailbox = [];
let messageCount = 0;
const inbound = (subjectName, body, at = clock, digits = '9255550142') => {
  const id = 'm' + messageCount++;
  const from = '"' + subjectName + ' (SMS)" <19255550100.1' + digits + '.abc@txt.voice.google.com>';
  inbox.push({
    getId: () => id, getFrom: () => from, getReplyTo: () => from, getSubject: () => 'New text message from ' + subjectName,
    getPlainBody: () => '<https://voice.google.com>\n' + body + '\nTo respond to this text message, reply to this email or visit Google Voice.\nYOUR ACCOUNT <https://voice.google.com>',
    getDate: () => new Date(at), reply: text => { replies.push({ to: subjectName, body: text }); }
  });
};
const context = {
  Date: FakeDate, Math, Number, String, JSON, Object, Array, console: { error: () => {}, log: () => {} },
  PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties[key] || null, setProperty: (key, value) => { properties[key] = value; } }) },
  SpreadsheetApp: {
    create: name => { created.push(name); const book = makeBook('private-book-id'); return Object.assign({ getId: () => 'private-book-id' }, book); },
    openById: id => { assert.ok(books[id], 'only known Sheets are opened'); opened.push(id); return books[id]; },
    newDataValidation: () => {
      const rule = {};
      const builder = {
        requireValueInRange: (range, dropdown) => { rule.range = range; rule.dropdown = dropdown; return builder; },
        setAllowInvalid: allow => { rule.allowInvalid = allow; return builder; },
        setHelpText: text => { rule.help = text; return builder; },
        build: () => rule
      };
      return builder;
    }
  },
  Session: { getActiveUser: () => ({ getEmail: () => activeEmail }), getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
  ScriptApp: {
    getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/staffing-test/dev' }),
    getProjectTriggers: () => triggers.map(trigger => ({ getHandlerFunction: () => trigger.handler, trigger })),
    deleteTrigger: handle => { triggers = triggers.filter(trigger => trigger !== handle.trigger); },
    newTrigger: handler => ({ timeBased: () => ({
      everyHours: hours => ({ create: () => { triggers.push({ handler, every: hours * 60 }); } }),
      everyMinutes: every => ({ create: () => { triggers.push({ handler, every }); } }),
      after: after => ({ create: () => { triggers.push({ handler, after }); } })
    }) })
  },
  LockService: {
    getScriptLock: () => ({ waitLock: () => { assert.equal(held, 0, 'locks are never nested'); held += 1; }, releaseLock: () => { held -= 1; } }),
    getUserLock: () => ({ tryLock: () => (userHeld ? false : (userHeld = true)), releaseLock: () => { userHeld = false; } })
  },
  CacheService: { getScriptCache: () => ({ get: key => cache[key] || null, put: (key, value, seconds) => { cache[key] = value; cacheSeconds[key] = seconds; }, remove: key => { delete cache[key]; } }) },
  MailApp: { getRemainingDailyQuota: () => quota, sendEmail: message => { assert.equal(held <= 1, true); sent.push(message); } },
  GmailApp: {
    getInboxUnreadCount: () => 0,
    getMessageById: id => inbox.find(message => message.getId() === id),
    search: query => {
      const answers = query.match(/^newer_than:(3|8)d subject:"CTTC shift" (-from:me )?after:(\d+)$/);
      if (answers) {
        const found = mailbox.filter(message => message.getDate().getTime() >= Number(answers[3]) * 1000);
        return found.length ? [{ getMessages: () => mailbox.slice() }] : [];
      }
      assert.match(query, /^in:anywhere from:txt\.voice\.google\.com newer_than:90d \(.+\)$/, 'texts are read from the desk; Gmail only to text back someone with no collected text yet');
      return inbox.length ? [{ getMessages: () => inbox.slice() }] : [];
    }
  },
  Utilities: {
    getUuid: () => crypto.randomUUID(),
    computeHmacSha256Signature: (value, key) => Array.from(crypto.createHmac('sha256', key).update(value).digest()),
    formatDate: (date, zone, format) => {
      assert.equal(zone, 'America/Los_Angeles');
      if (format === 'yyyy-MM-dd') return pacific(date.getTime()).slice(0, 10);
      assert.equal(format, 'yyyy-MM-dd HH:mm');
      return pacific(date.getTime());
    }
  },
  UrlFetchApp: {
    fetch: (url, options) => {
      assert.equal(options.muteHttpExceptions, true);
      fetched.push(url);
      if (siteDown === 'throw') throw new Error('DNS error');
      return { getResponseCode: () => (siteDown ? 503 : 200), getContentText: () => (siteDown ? '<html>Service unavailable</html>' : JSON.stringify(site)) };
    }
  },
  DocumentApp: {
    openById: id => {
      assert.ok(docs[id], 'only known Docs are opened');
      return { getBody: () => ({ getTables: () => docs[id].map(rows => ({
        getNumRows: () => rows.length,
        getRow: r => ({ getNumCells: () => rows[r].length, getCell: c => ({ getText: () => String(rows[r][c]) }) })
      })) }) };
    }
  },
  ContentService: {
    MimeType: { JSON: 'application/json' },
    createTextOutput: text => { const output = { text, type: '', getContent: () => text, setMimeType: type => { output.type = type; return output; } }; return output; }
  },
  HtmlService: {
    XFrameOptionsMode: { ALLOWALL: 'ALLOWALL' },
    createHtmlOutput: html => { const output = { getContent: () => html, setTitle: () => output, addMetaTag: () => output }; return output; },
    createTemplateFromFile: name => ({ evaluate: () => {
      let content = fs.readFileSync(__dirname + '/' + name + '.html', 'utf8');
      const output = { getContent: () => content, setContent: value => { content = value; return output; }, setTitle: () => output, addMetaTag: () => output, setXFrameOptionsMode: () => output };
      return output;
    } })
  }
};
vm.createContext(context);
vm.runInContext(source, context);
const run = (name, ...args) => JSON.parse(JSON.stringify(context[name](...args) ?? null));
const column = (tab, name) => grids[tab][0].indexOf(name);
const cell = (tab, line, name) => line[column(tab, name)];
const signupRows = () => grids.Signups.slice(1);
const signupsOf = email => signupRows().filter(line => cell('Signups', line, 'email') === email);
const mailTo = (address, from = 0) => sent.slice(from).filter(message => message.to === address);
// These checks also move the clock and edit the grids directly, where the app writes through save_ (which starts a new calendar
// generation): so each starts one too, and the shared calendar copy is only tested where it is meant to be.
const resetLimits = () => { Object.keys(cache).filter(key => key.startsWith('rate:') || key === 'board-gen').forEach(key => { delete cache[key]; }); };
const board = () => { resetLimits(); return run('staffBoard'); };
const night = date => board().nights.find(entry => entry.date === date);
// The minute-by-minute trigger, without its 20 second and 5 minute throttles.
const check = () => { delete cache['check-replies']; delete cache['opt-ins']; context.checkReplies(); };
const signUp = (name, picks, extra = {}) => {
  resetLimits();
  return run('signUp', Object.assign({ playerId: idOf(name), email: emailOf(name), picks: picks.map(([date, position, finalize]) => ({ date, position, finalize: !!finalize })) }, extra));
};
// An email reply, a minute after the last thing that happened. Only the From address, the subject and the first line matter.
const answerMail = (from, word, subject) => {
  clock += 60000;
  const at = clock;
  const id = 'e' + messageCount++;
  mailbox.push({ getId: () => id, getFrom: () => 'Someone <' + from + '>', getSubject: () => 'Re: ' + subject, getDate: () => new Date(at),
    getPlainBody: () => word + '\n\nOn Mon, Oct 19, 2026 the club wrote:\n> Reply YES: Confirm all of them.\n> Reply NO: Cancel' });
  check();
};
const askedBy = (address, pattern = /./) => sent.filter(message => message.to === address && /\[CTTC shift [0-9A-F]{10}\]$/.test(message.subject) && pattern.test(message.subject)).pop().subject;
const reply = (address, word, pattern = /^Please confirm your CTTC volunteer night/) => answerMail(address, word, askedBy(address, pattern));
const signAndConfirm = (name, picks, extra) => {
  const result = signUp(name, picks, extra);
  assert.equal(result.ok, true, result.message);
  reply(emailOf(name), 'YES');
  return result;
};
const statusOf = (name, date, position) => cell('Signups', signupRows().filter(line => cell('Signups', line, 'player_id') === idOf(name)).filter(line => cell('Signups', line, 'date') === date && cell('Signups', line, 'position') === position).pop(), 'status');

// ---- Setup runs only for the owner, in the editor ----
assert.throws(() => context.setup(), /owner/, 'a web visitor cannot run setup');
assert.throws(() => context.importSeedSheet(), /owner/, 'nor import the seed Sheet');
activeEmail = 'owner@example.com';
properties.DESK_SHEET_ID = 'desk-sheet-id';
const setupResult = JSON.parse(JSON.stringify(context.setup()));
assert.equal(setupResult.players, PLAYERS.filter(player => player[2] === true || /^true$/i.test(player[2])).length + ' active players', 'inactive rows are left out of the player list');
assert.equal(setupResult.mode, 'directory', 'v1 signs up from the player list only');
assert.deepEqual(books['private-book-id'].names(), ['AdminChanges', 'Batches', 'Bundles', 'Closures', 'Contacts', 'Emails', 'Log', 'MemberEmailReport', 'People', 'SeedLinks', 'SeedReport', 'Signups', 'Training']);
assert.deepEqual(grids.Emails[0], ['player_id', 'name', 'email', 'phone', 'source', 'status', 'requested_at', 'decided_at', 'batch_id']);
// Emails on file, as the owner would type them, for everyone but NO_EMAIL.
PLAYERS.forEach(([id, name]) => { if (!NO_EMAIL.includes(name) && !/Queue$/.test(name)) grids.Emails.push([id, name, emailOf(name), '', 'owner', 'approved', '', '', '']); });
// Points of contact, as Volunteer Admin saves them (checked there, below): Monday, Wednesday and Friday; Saturday has none yet.
assert.deepEqual(grids.Contacts[0], ['weekday', 'day', 'player_id', 'name', 'updated_at']);
grids.Contacts.push(['1', 'Monday', 'p03', 'Ada Park', ''], ['3', 'Wednesday', 'p04', 'Ben Ortiz', ''], ['5', 'Friday', 'p07', 'Eve Stone', '']);
assert.deepEqual(grids.Training[0], ['player_id', 'name', 'keys', 'open', 'front_desk', 'updated_at']);
// The owner's training list: everyone in these checks may open and run the Front Desk, except Cal (tables and closing only)
// and Dee (keys but no opening training).
PLAYERS.forEach(([id, name]) => { if (name !== 'Cal Diaz' && name !== 'Ron Tate' && name !== 'Susan Lake') grids.Training.push([id, name, name === 'Dee Nguyen' ? 'Yes' : 'yes', name === 'Dee Nguyen' ? 'No' : 'yes', name === 'Dee Nguyen' ? 'N/A' : 'Yes', '']); });
assert.deepEqual(timers(), ['sweep every 60'], 'one timer: the hourly sweep, which runs the reply check too (the desk wakes it in between)');
context.setup();
assert.equal(created.length, 1, 'setup is safe to run again');
assert.deepEqual(timers(), ['sweep every 60']);
activeEmail = '';
assert.equal(properties.STAFFING_DB_ID, 'private-book-id');

// ---- The horizon: this month and the next two, Pacific time ----
{
  let view = board();
  assert.deepEqual(view.months.map(month => month.title), ['October 2026', 'November 2026', 'December 2026']);
  assert.equal(view.nights[0].date, '2026-10-02', 'October 1 is a Thursday: the first night is Friday the 2nd');
  assert.equal(view.nights.at(-1).date, '2026-12-30');
  assert.ok(view.nights.every(entry => [1, 3, 5, 6].includes(new Date(entry.date + 'T12:00:00Z').getUTCDay())), 'Mondays, Wednesdays, Fridays and Saturdays only');
  assert.equal(view.nights.find(entry => entry.date === '2026-10-16').status, 'past');
  assert.equal(view.nights.find(entry => entry.date === '2026-10-16').bookable, false);
  assert.equal(night('2026-10-19').bookable, true, 'tonight can be picked in the morning');
  assert.equal(night('2026-10-24').time, '3:00 PM to 6:00 PM', 'Saturday is 3 to 6');
  assert.equal(night('2026-10-21').time, '7:00 PM to 10:00 PM');
  // Each night's point of contact: the same person every week for its weekday (Contacts tab), by first name only.
  const byDay = { 1: 'Ada', 3: 'Ben', 5: 'Eve', 6: '' };
  assert.ok(view.nights.every(entry => entry.contact === byDay[new Date(entry.date + 'T12:00:00Z').getUTCDay()]), 'first names only; a weekday with nobody shows nobody');
  clock = pacificAt('2026-10-31', '23:59');
  assert.deepEqual(board().months.map(month => month.title), ['October 2026', 'November 2026', 'December 2026']);
  clock = pacificAt('2026-11-01', '00:01');
  assert.deepEqual(board().months.map(month => month.title), ['November 2026', 'December 2026', 'January 2027'], 'January opens on November 1st, Pacific time');
  clock = pacificAt('2026-12-15', '12:00');
  assert.deepEqual(board().months.map(month => month.title), ['December 2026', 'January 2027', 'February 2027'], 'the year rolls over');
  clock = pacificAt('2026-10-19', '17:59');
  assert.equal(night('2026-10-19').bookable, true, 'tonight closes an hour before opening');
  clock = pacificAt('2026-10-19', '18:01');
  assert.equal(night('2026-10-19').bookable, false);
  let result = signUp('Ada Park', [['2026-10-19', 'tables']]);
  assert.equal(result.ok, false);
  assert.match(result.problems[0].reason, /closed/, 'too late tonight is refused by the server too');
  clock = START;
  result = signUp('Ada Park', [['2026-10-16', 'tables'], ['2026-10-20', 'tables'], ['2027-01-04', 'tables'], ['2026-10-2x', 'tables'], ['2026-10-21', 'janitor']]);
  assert.equal(result.ok, false);
  assert.deepEqual(result.problems.map(problem => problem.reason), [
    'Sign-ups for that night have closed.', 'That is not a club night in the sign-up calendar.', 'That is not a club night in the sign-up calendar.',
    'That is not a club night in the sign-up calendar.', 'That position does not exist.'
  ], 'past nights, Tuesdays, nights past the horizon, bad dates and made-up positions are refused');
  assert.match(result.message, /nothing was sent/);
  assert.equal(grids.Signups.length, 1, 'all or nothing: a refused submission saves nothing');
  assert.equal(sent.length, 0);
}

// ---- The player list ----
{
  assert.deepEqual(run('findPlayers', 's'), { ok: true, players: [] }, 'one letter finds nothing, so the list is never shipped');
  assert.deepEqual(run('findPlayers', ' '), { ok: true, players: [] });
  const found = run('findPlayers', 'sa');
  assert.equal(found.players.length, 8, 'at most 8 names');
  assert.ok(found.players.every(player => Object.keys(player).sort().join() === 'name,playerId'), 'only an id and the name');
  assert.ok(!found.players.some(player => player.name === 'Samson Gray'), 'inactive players are never offered');
  assert.deepEqual(run('findPlayers', 'kim').players, [{ playerId: 'p01', name: 'Sam Kim' }], 'any word of the name matches');
  assert.deepEqual(run('findPlayers', 'SAM K').players, [{ playerId: 'p01', name: 'Sam Kim' }], 'each typed word starts a word of the name');
  assert.deepEqual(run('findPlayers', 'jose').players, [{ playerId: 'p25', name: 'José Peña' }], 'accents do not matter');
  assert.deepEqual(run('findPlayers', 'ned').players, [], 'FALSE as text is inactive too');
  assert.deepEqual(run('findPlayers', 'am').players, [], 'the start of a word, not the middle');
  opened = [];
  grids.Players.push(['Zed New', 1400, 'p26', '', true, '']);
  assert.deepEqual(run('findPlayers', 'zed').players, [], 'the list is cached for 10 minutes');
  assert.deepEqual(opened, [], 'so typing does not open the desk Sheet');
  delete cache.directory;
  assert.deepEqual(run('findPlayers', 'zed').players, [{ playerId: 'p26', name: 'Zed New' }]);
  assert.ok(cache.directory, 'and cached again');
  let busy = 0;
  for (let index = 0; index < 130; index += 1) if (!run('findPlayers', 'sam').ok) busy += 1;
  assert.ok(busy > 0, 'a flood of searches is slowed down');
  resetLimits();
  const hidden = properties.DESK_SHEET_ID;
  properties.DESK_SHEET_ID = '';
  delete cache.directory;
  assert.match(run('findPlayers', 'sam').message, /not available/, 'a missing desk Sheet id says so instead of failing');
  assert.equal(signUp('Ada Park', [['2026-10-21', 'tables']]).ok, false);
  properties.DESK_SHEET_ID = hidden;
  assert.equal(signUp('Nobody', [['2026-10-21', 'tables']], { playerId: 'p99' }).field, 'name', 'an id not on the list is refused');
  assert.equal(signUp('Samson Gray', [['2026-10-21', 'tables']]).field, 'name', 'an inactive player is refused');
}

// ---- First names ----
[['Sam Kim', 'Sam'], ['Kim, Sam', 'Sam'], ['J. B. Birch', 'J.B.'], ['J.B. Birch', 'J.B.'], ['J B Birch', 'J.B.'], ['J. Birch', 'J.'], ['Ron / Susan', 'Ron'], ['A', 'A'], ['', '']]
  .forEach(([name, expected]) => assert.equal(context.firstName_(name), expected, name));
assert.equal(context.lastInitial_('J. B. Birch'), 'B');

// ---- Reading a YES or NO ----
[
  ['yes', 'yes'], ['Yes, see you Monday', 'yes'], ['ok yes', 'yes'], ['no thanks', 'no'], ['maybe', ''], ['Yes, but no', ''],
  ['YESSent from my Galaxy', 'yes'], ['Yes\n\nOn Mon, Oct 19, 2026 Concord Table Tennis Club wrote:\n> Reply NO: Cancel', 'yes'],
  ['No\n> Confirm your CTTC staff sign-up [CTTC shift 0123456789]\n> Reply YES', 'no'], ['Re: [CTTC shift 0123456789] yes', '']
].forEach(([text, expected]) => assert.equal(context.answerOf_(text), expected, JSON.stringify(text)));
assert.equal(context.ownWords_('Sure\n[CTTC shift 0123456789]\nReply YES'), 'Sure', 'our own tag marks the quoted message');
// Texts use words the coaching app (which reads the same Voice number) never takes for an answer.
{
  const coaching = { console: { error: () => {}, log: () => {} } };
  vm.createContext(coaching);
  vm.runInContext(fs.readFileSync(__dirname + '/../coaching-app/Code.js', 'utf8'), coaching);
  ['CONFIRM', 'Confirm', 'RELEASE', 'release.', 'STAFF'].forEach(word => assert.equal(coaching.answerOf_(word), '', 'coaching ignores ' + word));
  assert.equal(coaching.answerOf_('YES'), 'yes');
  assert.match(coaching.mailQuery_(1), /subject:"CTTC ref"/, 'coaching searches its own tag, never ours');
  assert.equal(coaching.ownWords_('yes\n[CTTC shift 0123456789]'), 'yes\n[CTTC shift 0123456789]', 'the tags differ');
  [['CONFIRM', 'yes'], ['confirm!', 'yes'], ['RELEASE', 'no'], ['YES', ''], ['no', ''], ['STOP', ''], ['confirm it', '']].forEach(([text, expected]) => assert.equal(context.staffWord_(text), expected, text));
}

// ---- One email for a whole submission; YES confirms all ----
{
  const result = signUp('Hal Reed', [['2026-10-26', 'desk'], ['2026-10-28', 'tables'], ['2026-10-30', 'close', true]]);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.count, 3);
  assert.match(result.message, /Reply YES to that email by Tuesday, October 20, 2026, 10:00 AM Pacific Time/, '24 hours to confirm');
  const asks = mailTo('hal.reed@example.com');
  assert.equal(asks.length, 1, 'one email for every pick');
  assert.match(asks[0].subject, /^Please confirm your CTTC volunteer nights? \[CTTC shift [0-9A-F]{10}\]$/);
  assert.match(asks[0].body, /Desk organizer, Mondays 7:00 PM: Oct 26\nTable\/barrier setup, Wednesdays 7:00 PM: Oct 28\nPut tables and barriers away, Fridays 10:00 PM: Oct 30 \(finalize\)/);
  assert.match(asks[0].body, /Yes, confirm all 3 nights: reply YES\nYes, except some nights: https:\/\/concordtabletennisclub\.com\/\?mine=[0-9A-F]{20}\nNo, release them: reply NO/);
  assert.match(asks[0].body, /reply to this email with YES, NO, or YES except and the dates you can't do, like YES except Oct 28, Oct 30/, 'an example from their own nights');
  // The HTML version: a calendar with each night marked by its position letter, and one-tap replies with the same subject.
  assert.match(asks[0].htmlBody, /October 2026[\s\S]*<strong>26<\/strong><br><span[^>]*>D<\/span>[\s\S]*<strong>28<\/strong><br><span[^>]*>S<\/span>[\s\S]*<strong>30<\/strong><br><span[^>]*>T<\/span>/);
  const yes = /href="(mailto:[^"]+)"[^>]*>Yes, confirm all 3 nights</.exec(asks[0].htmlBody.replace(/&amp;/g, '&'));
  assert.ok(yes, 'a Yes button');
  assert.equal(decodeURIComponent(/subject=([^&]+)/.exec(yes[1])[1]), 'Re: ' + asks[0].subject, 'the reply keeps the subject, so it is read');
  assert.equal(decodeURIComponent(/body=([^&]+)/.exec(yes[1])[1]), 'YES');
  assert.match(yes[1], /^mailto:owner@example\.com\?/, 'the reply goes to the club');
  assert.deepEqual(night('2026-10-26').slots.desk, [{ name: 'Hal', pending: true, finalize: false }], 'a pending pick holds its slot and shows as waiting, with no id');
  assert.equal(night('2026-10-26').status, 'needs', 'status counts confirmed sign-ups only');
  assert.equal(signUp('Ivy Wong', [['2026-10-26', 'desk']]).problems[0].reason, 'Desk organizer is already taken that night.', 'nobody else can take a held slot');
  reply('hal.reed@example.com', 'YES');
  assert.deepEqual(['2026-10-26', '2026-10-28', '2026-10-30'].map((date, index) => statusOf('Hal Reed', date, ['desk', 'tables', 'close'][index])), ['confirmed', 'confirmed', 'confirmed']);
  const done = mailTo('hal.reed@example.com').pop();
  assert.equal(done.subject, 'You are on the CTTC staff schedule');
  assert.match(done.body, /3 nights are confirmed/);
  assert.ok(done.body.includes('Get in touch with:\n\nPoint of contact for ALL Mondays: Ada Park, ada.park@example.com\n' +
    'Point of contact for ALL Wednesdays: Ben Ortiz, ben.ortiz@example.com\nPoint of contact for ALL Fridays: Eve Stone, eve.stone@example.com\n'),
    'the confirmation gives the full name and email on file of the point of contact for each weekday confirmed, and only those');
  assert.ok(!done.body.includes('ALL Saturdays'));
  assert.equal(night('2026-10-26').slots.desk[0].pending, false);
  assert.match(night('2026-10-26').slots.desk[0].id, /^[0-9a-f]{16}$/, 'a confirmed slot carries an id for "This is me"');
  const count = sent.length;
  reply('hal.reed@example.com', 'YES');
  assert.equal(sent.length, count, 'a second YES to an answered question is ignored');
}

// ---- NO releases everything ----
{
  assert.equal(signUp('Ivy Wong', [['2026-10-28', 'desk'], ['2026-10-30', 'money']]).ok, true);
  assert.equal(night('2026-10-28').slots.desk.length, 1);
  reply('ivy.wong@example.com', 'NO');
  assert.equal(statusOf('Ivy Wong', '2026-10-28', 'desk'), 'released');
  assert.equal(statusOf('Ivy Wong', '2026-10-30', 'money'), 'released');
  assert.equal(night('2026-10-28').slots.desk.length, 0, 'the slots open again');
  assert.match(mailTo('ivy.wong@example.com').pop().subject, /^Your CTTC staff sign-up is cancelled \[CTTC shift [0-9A-F]{10}\]$/, 'tagged, so a change of mind is read');
}

// ---- Statuses, capacities and the one-opening-position rule (Wednesday October 21) ----
{
  const W = '2026-10-21';
  assert.equal(night(W).status, 'needs');
  assert.deepEqual(night(W).missing, ['a desk organizer', 'a money collector', 'someone for table/barrier setup', 'someone to lock up', 'someone to put tables away']);
  signAndConfirm('Ada Park', [[W, 'desk']]);
  signAndConfirm('Ben Ortiz', [[W, 'money']]);
  signAndConfirm('Cal Diaz', [[W, 'tables']]);
  signAndConfirm('Dee Nguyen', [[W, 'close']]);
  assert.equal(night(W).status, 'needs');
  assert.deepEqual(night(W).missing, ['someone to lock up']);
  assert.match(signUp('Cal Diaz', [[W, 'lockup']]).problems[0].reason, /Lock-up needs key access training/, 'lock-up needs key access');
  assert.equal(signUp('Ada Park', [[W, 'lockup']]).ok, true, 'the opener may also lock up');
  assert.equal(night(W).status, 'needs', 'a pending lock-up does not count yet');
  reply('ada.park@example.com', 'YES');
  assert.equal(night(W).status, 'covered', 'the minimum crew: every required role filled');
  assert.deepEqual(night(W).missing, []);
  assert.deepEqual(night(W).wanted, ['2 more for table/barrier setup', '1 more to put tables away'], 'what makes it fully staffed');
  assert.deepEqual(board().positions.map(spec => spec.id), ['desk', 'money', 'tables', 'lockup', 'close'], 'the desk organizer and money collector backups are gone');
  ['Hal Reed', 'Jo Banks'].forEach(name => signAndConfirm(name, [[W, 'tables']]));
  assert.equal(night(W).status, 'covered', 'three on setup, still one putting tables away');
  assert.deepEqual(night(W).wanted, ['1 more to put tables away']);
  assert.equal(signUp('Sam Kim', [[W, 'close']]).ok, true);
  assert.equal(night(W).status, 'covered', 'a pick waiting for its YES does not count yet');
  reply('sam.kim@example.com', 'YES');
  assert.equal(night(W).status, 'full', 'fully staffed: the minimum crew plus 3 on setup and 2 putting tables away');
  assert.deepEqual(night(W).wanted, [], 'nothing more is asked of a full night');
  signAndConfirm('Kai Ford', [[W, 'tables']]);
  assert.equal(night(W).slots.tables.length, 4);
  assert.equal(signUp('Lu Chen', [[W, 'tables']]).problems[0].reason, 'Table/barrier setup is already taken that night.', 'a fifth table/barrier setup is refused');
  ['Sam Lee', 'Lu Chen', 'Max Gold'].forEach(name => signAndConfirm(name, [[W, 'close']]));
  assert.equal(night(W).slots.close.length, 5);
  assert.equal(signUp('Ivy Wong', [[W, 'close']]).problems[0].reason, 'Put tables and barriers away is already taken that night.', 'a sixth person putting tables away is refused (with lock-up, 6 closers)');
  assert.deepEqual(night(W).missing, []);

  // First names only; two Sams that night become Sam K. and Sam L.
  const names = night(W).slots.close.map(slot => slot.name).sort();
  assert.deepEqual(names, ['Dee', 'Lu', 'Max', 'Sam K.', 'Sam L.']);
  assert.deepEqual(night(W).slots.desk.map(slot => slot.name), ['Ada']);
  const everything = JSON.stringify(board()) + /var INITIAL = (.*);\n/.exec(context.doGet().getContent())[1];
  assert.doesNotMatch(everything, /@|example|555-\d|\b(Kim|Lee|Park|Ortiz|Diaz|Nguyen|Stone|Moss|Hale|Reed|Banks|Ford|Chen|Gold|Wong)\b|p0\d|p1\d/, 'no email, phone, last name or player id is public');
}

// ---- One opening position per person per night; opening and closing is fine; one finalizer ----
{
  const F = '2026-10-23';
  assert.match(signUp('Ada Park', [[F, 'desk'], [F, 'money']]).problems[0].reason, /one opening position/, 'desk and money in one submission');
  assert.match(signUp('Ada Park', [[F, 'money'], [F, 'tables']]).problems[0].reason, /one opening position/, 'the money collector may not also set up');
  assert.equal(signUp('Ada Park', [[F, 'desk-backup']]).problems[0].reason, 'That position does not exist.', 'a retired backup cannot be picked');
  assert.match(signUp('Ada Park', [[F, 'close'], [F, 'close']]).problems[0].reason, /already closing/);
  assert.match(signUp('Ada Park', [[F, 'tables', true]]).problems[0].reason, /Only a closer/);
  signAndConfirm('Ada Park', [[F, 'desk'], [F, 'close', true]]);
  assert.equal(statusOf('Ada Park', F, 'close'), 'confirmed', 'the same person may open and close');
  assert.equal(signUp('Ada Park', [[F, 'tables']]).ok, true, 'the desk organizer may also help set up');
  assert.deepEqual(night(F).slots.close, [{ name: 'Ada', pending: false, finalize: true, id: night(F).slots.close[0].id }]);
  assert.match(signUp('Ben Ortiz', [[F, 'close', true]]).problems[0].reason, /already finalizing/, 'one finalizer per night');
  assert.equal(signUp('Ben Ortiz', [[F, 'close']]).ok, true, 'closing without finalizing is fine');
  // Her own earlier opening picks that night are not a reason to refuse: the new pick replaces them once she says YES (below).
  sent.length = 0;
  assert.equal(signUp('Ada Park', [[F, 'money']]).ok, true, 'a pick that clashes with her own earlier ones replaces them');
  const swap = signupRows().filter(line => cell('Signups', line, 'player_id') === idOf('Ada Park') && cell('Signups', line, 'date') === F && cell('Signups', line, 'position') === 'money').pop();
  assert.equal(cell('Signups', swap, 'replaces').split(' ').length, 2, 'both her desk and her setup pick that night');
  assert.equal(statusOf('Ada Park', F, 'desk'), 'confirmed', 'nothing changes before the YES');
  reply(emailOf('Ada Park'), 'NO', /^Please confirm your CTTC volunteer night/);
  assert.equal(statusOf('Ada Park', F, 'money'), 'released');
  assert.equal(statusOf('Ada Park', F, 'desk'), 'confirmed', 'a NO keeps what she had');
  assert.match(signUp('Ada Park', [[F, 'desk']]).problems[0].reason, /already signed up for Desk organizer that night/, 'the same position again is refused');
  const many = [];
  for (let day = 0; many.length < 41; day += 1) many.push(['2026-11-02', 'tables']);
  assert.match(signUp('Cal Diaz', many).message, /at most 40/);
}

// ---- Training: Desk needs keys and opening, Money Front Desk, Lock-up keys; setup and takedown are open to anyone listed ----
{
  const S = '2026-11-02';
  assert.match(signUp('Cal Diaz', [[S, 'desk']]).problems[0].reason, /^Desk organizer needs key access and opening training/, 'the server refuses an untrained desk pick');
  assert.match(signUp('Dee Nguyen', [[S, 'desk']]).problems[0].reason, /needs opening training/, 'keys alone are not enough');
  assert.match(signUp('Dee Nguyen', [[S, 'money']]).problems[0].reason, /Front Desk/, 'N/A is not trained');
  assert.equal(signUp('Cal Diaz', [[S, 'tables'], ['2026-11-04', 'close']]).ok, true, 'table setup and closing need no training');
  resetLimits();
  assert.deepEqual(run('playerAccess', 'p05'), { ok: true, positions: ['tables', 'close'], emailOnFile: 'c\u2022\u2022\u2022@example.com' }, 'the page learns only which positions the chosen player may take, and a masked email');
  assert.deepEqual(run('playerAccess', 'p06').positions, ['tables', 'lockup', 'close'], 'key access alone allows lock-up');
  assert.deepEqual(run('playerAccess', 'p03').positions, ['desk', 'money', 'tables', 'lockup', 'close']);
  assert.equal(run('playerAccess', 'p23').ok, false, 'not for inactive players');
  assert.deepEqual(night(S).slots.desk, []);
  assert.match(board().positions.find(spec => spec.id === 'desk').does, /first in at 6:40 PM.*key lockbox.*lights and AC/);
  assert.match(board().positions.find(spec => spec.id === 'money').does, /Revenue Sheet.*Clover.*Zelle/);
  assert.equal(board().positions.find(spec => spec.id === 'money').label, 'Money collector (Front Desk)');
  assert.ok(!JSON.stringify(board()).includes('front_desk'), 'the calendar says nothing about who is trained');
}

// ---- Closures typed into the private Sheet ----
{
  grids.Closures.push(['2026-10-24', 'Gym closed for an event'], [new Date(pacificAt('2026-10-31', '00:00')), 'Halloween'], ['11/14/2026', ''], ['not a date', 'ignored']);
  assert.equal(night('2026-10-24').status, 'closed');
  assert.equal(night('2026-10-24').note, 'Gym closed for an event');
  assert.equal(night('2026-10-24').contact, '', 'a closed night needs no point of contact');
  assert.equal(night('2026-10-24').bookable, false);
  assert.equal(night('2026-10-31').status, 'closed', 'a cell the Sheet turned into a date still works');
  assert.equal(night('2026-11-14').status, 'closed', 'as does 11/14/2026');
  assert.deepEqual(night('2026-10-24').slots.desk, []);
  assert.deepEqual(board().closures, ['2026-10-24', '2026-10-31', '2026-11-14']);
  assert.equal(signUp('Cal Diaz', [['2026-10-24', 'tables']]).problems[0].reason, 'The club is closed that night.');
}

// ---- Tonight's hold ends an hour before opening ----
{
  const result = signUp('Jo Banks', [['2026-10-19', 'money']]);
  assert.equal(result.ok, true);
  assert.equal(result.deadline, 'Monday, October 19, 2026, 6:00 PM Pacific Time', 'no later than an hour before the earliest night');
  reply('jo.banks@example.com', 'YES');
}

// ---- Holds expire; a late YES confirms what is still free ----
{
  const result = signUp('Kai Ford', [['2026-11-11', 'money'], ['2026-11-13', 'tables']]);
  assert.equal(result.ok, true);
  clock += 24 * 3600000 + 60000;
  assert.deepEqual(night('2026-11-11').slots.money, [], 'an expired hold is open at once, before the sweep writes it');
  assert.equal(statusOf('Kai Ford', '2026-11-11', 'money'), 'pending');
  context.sweep();
  assert.equal(statusOf('Kai Ford', '2026-11-11', 'money'), 'expired');
  assert.ok(mailTo('kai.ford@example.com').some(message => message.subject.startsWith('Your CTTC staff sign-up expired [CTTC shift ')), 'the person is told the hold expired');
  signAndConfirm('Lu Chen', [['2026-11-11', 'money']]);
  reply('kai.ford@example.com', 'YES');
  assert.equal(statusOf('Kai Ford', '2026-11-13', 'tables'), 'confirmed', 'a late YES confirms the pick that is still free');
  assert.equal(statusOf('Kai Ford', '2026-11-11', 'money'), 'expired', 'and not the one someone else took');
  const late = mailTo('kai.ford@example.com').pop();
  assert.equal(late.subject, 'You are on the CTTC staff schedule');
  assert.match(late.body, /1 night is confirmed[\s\S]*Table\/barrier setup, Fridays 7:00 PM: Nov 13[\s\S]*NO LONGER FREE\n\nWed, Nov 11: Money collector \(Front Desk\)/);
  const count = sent.length;
  reply('kai.ford@example.com', 'YES');
  assert.equal(sent.length, count, 'the late YES closed the question');
  // A late YES when nothing is free any more says so.
  assert.equal(signUp('Max Gold', [['2026-11-11', 'tables']]).ok, true);
  clock += 24 * 3600000 + 60000;
  signAndConfirm('Ivy Wong', [['2026-11-11', 'tables']]);
  ['Jo Banks', 'Sam Kim', 'Sam Lee'].forEach(name => signAndConfirm(name, [['2026-11-11', 'tables']]));
  reply('max.gold@example.com', 'YES');
  assert.equal(mailTo('max.gold@example.com').pop().subject, 'Your CTTC staff sign-up had expired');
}

// ---- A reply from another address does not count; auto-replies never count ----
{
  assert.equal(signUp('Sara Diaz', [['2026-11-16', 'close']]).ok, true);
  answerMail('someone.else@example.com', 'YES', askedBy('sara.diaz@example.com'));
  assert.equal(statusOf('Sara Diaz', '2026-11-16', 'close'), 'pending', 'a YES from someone else changes nothing');
  assert.equal(mailTo('someone.else@example.com').pop().subject, 'Your reply did not count: please answer from the right address');
  const subject = askedBy('sara.diaz@example.com');
  clock += 60000;
  mailbox.push({ getId: () => 'auto', getFrom: () => 'sara.diaz@example.com', getSubject: () => 'Automatic reply: ' + subject, getDate: () => new Date(clock), getPlainBody: () => 'Yes, I am away' });
  check();
  assert.equal(statusOf('Sara Diaz', '2026-11-16', 'close'), 'pending', 'an out-of-office reply is not an answer');
  answerMail('Sara.Diaz@Example.com', 'Yes please', subject);
  assert.equal(statusOf('Sara Diaz', '2026-11-16', 'close'), 'confirmed', 'the right address in any case');
}

// ---- Dropping a confirmed shift ----
{
  const W = '2026-10-21';
  const desk = night(W).slots.desk[0];
  assert.match(run('requestDrop', 'nope').message, /Please pick a shift|not confirmed/);
  resetLimits();
  assert.equal(signUp('Saul Vega', [['2026-12-04', 'close']]).ok, true);
  const pendingId = cell('Signups', signupsOf('saul.vega@example.com')[0], 'signup_id');
  assert.equal(run('requestDrop', pendingId).ok, false, 'only a confirmed shift can be dropped');
  resetLimits();
  const before = sent.length;
  const asked = run('requestDrop', desk.id);
  assert.equal(asked.ok, true);
  assert.doesNotMatch(JSON.stringify(asked), /@/, 'the page is never told whose shift it is');
  const question = sent.slice(before);
  assert.equal(question.length, 1);
  assert.equal(question[0].to, 'ada.park@example.com', 'the address that confirmed it is asked');
  assert.match(question[0].subject, /^Drop your CTTC shift\? \[CTTC shift [0-9A-F]{10}\]$/);
  resetLimits();
  assert.equal(run('requestDrop', desk.id).ok, true);
  assert.equal(sent.length, before + 1, 'one ask per sign-up per 10 minutes');
  answerMail('fay.moss@example.com', 'YES', question[0].subject);
  assert.equal(statusOf('Ada Park', W, 'desk'), 'confirmed', 'a YES from someone else does not drop it');
  const ready = sent.length;
  answerMail('ada.park@example.com', 'YES', question[0].subject);
  assert.equal(statusOf('Ada Park', W, 'desk'), 'dropped');
  assert.deepEqual(night(W).slots.desk, [], 'the slot opens again');
  assert.equal(night(W).status, 'needs');
  const notices = sent.slice(ready);
  assert.deepEqual(notices.map(message => message.to).sort(), ['ada.park@example.com', 'owner@example.com'], 'the person and the club are told');
  assert.match(notices.find(message => message.to === 'owner@example.com').body, /Ada Park dropped Desk organizer/);
  assert.doesNotMatch(notices.map(message => message.body).join('\n'), /backup/i, 'no backup to mention');
  // A NO keeps the shift.
  resetLimits();
  const setter = night(W).slots.tables.find(slot => slot.name === 'Cal');
  run('requestDrop', setter.id);
  answerMail('cal.diaz@example.com', 'NO', sent.at(-1).subject);
  assert.equal(statusOf('Cal Diaz', W, 'tables'), 'confirmed');
  assert.equal(sent.at(-1).subject, 'Your CTTC shift stays as it is');
  clock += 11 * 60000;
  resetLimits();
  run('requestDrop', setter.id);
  const bfore = sent.length;
  answerMail('cal.diaz@example.com', 'YES', sent.at(-1).subject);
  assert.deepEqual(sent.slice(bfore).map(message => message.to).sort(), ['cal.diaz@example.com', 'owner@example.com']);
}

// ---- Retired backups: a sign-up saved as a desk or money backup becomes table/barrier setup that night ----
{
  const D = '2026-11-07';
  signAndConfirm('Gus Hale', [[D, 'tables']]);
  assert.equal(signUp('Hal Reed', [[D, 'tables']]).ok, true);
  // As the old version saved them: one confirmed desk organizer backup, one money collector backup still waiting.
  const row = name => signupRows().find(line => cell('Signups', line, 'player_id') === idOf(name) && cell('Signups', line, 'date') === D);
  row('Gus Hale')[column('Signups', 'position')] = 'desk-backup';
  row('Hal Reed')[column('Signups', 'position')] = 'money-backup';
  // Read as table/barrier setup at once, before the sweep writes anything.
  assert.deepEqual(night(D).slots.tables.map(slot => [slot.name, slot.pending]), [['Gus', false], ['Hal', true]], 'shown under table/barrier setup');
  assert.equal(night(D).slots['desk-backup'], undefined);
  const logged = () => grids.Log.filter(line => line[2] === 'step:backups-retired');
  assert.equal(logged().length, 0);
  context.sweep();
  assert.deepEqual([cell('Signups', row('Gus Hale'), 'position'), cell('Signups', row('Gus Hale'), 'status')], ['tables', 'confirmed'], 'the sweep writes the new position and keeps the status');
  assert.deepEqual([cell('Signups', row('Hal Reed'), 'position'), cell('Signups', row('Hal Reed'), 'status')], ['tables', 'pending']);
  assert.equal(logged().length, 1, 'logged once');
  assert.match(logged()[0][5], /^2 sign-ups moved to Table\/barrier setup$/);
  assert.doesNotMatch(JSON.stringify(signupRows()), /-backup/, 'none left');
  context.sweep();
  assert.equal(logged().length, 1, 'a later sweep has nothing to move');
  assert.equal(signUp('Gus Hale', [[D, 'money']]).ok, true);
  const money = signupRows().filter(line => cell('Signups', line, 'player_id') === idOf('Gus Hale') && cell('Signups', line, 'position') === 'money').pop();
  assert.equal(cell('Signups', money, 'replaces'), cell('Signups', row('Gus Hale'), 'signup_id'), 'still their one opening position that night, so a new one replaces it');
  reply(emailOf('Gus Hale'), 'NO');
  assert.equal(statusOf('Gus Hale', D, 'tables'), 'confirmed', 'his NO to the new pick keeps the old one');
  // Hal's YES still confirms it, now as table/barrier setup.
  reply(emailOf('Hal Reed'), 'YES');
  assert.equal(statusOf('Hal Reed', D, 'tables'), 'confirmed');
}

// ---- Directory and hybrid modes ----
{
  const full = { keys: true, open: true, front_desk: true };
  assert.equal(context.canTake_({ playerId: 'p01', training: full }, 'desk'), '');
  assert.match(context.canTake_({ playerId: 'p01', training: {} }, 'desk'), /training/);
  assert.equal(context.canTake_({ playerId: 'p01', training: {} }, 'close'), '');
  assert.match(context.canTake_({ playerId: '' }, 'tables'), /player list/, 'directory mode: the player list only');
  const refused = signUp('Nia Newcomer', [['2026-11-18', 'tables']], { playerId: '', unlisted: true, name: 'Nia Newcomer', email: 'nia@example.com' });
  assert.equal(refused.field, 'name', 'directory mode refuses a typed name');
  assert.equal(board().mode, 'directory');
  properties.SIGNUP_MODE = 'hybrid';
  assert.equal(board().mode, 'hybrid');
  assert.equal(context.canTake_({ playerId: '' }, 'tables'), '');
  assert.equal(context.canTake_({ playerId: '' }, 'close'), '');
  assert.match(context.canTake_({ playerId: '' }, 'desk'), /training/);
  assert.equal(context.canTake_({ playerId: '', training: full }, 'money'), '');
  const nia = { playerId: '', unlisted: true, name: 'Nia Newcomer', email: 'nia@example.com' };
  const alerts = mailTo('owner@example.com').length;
  const desk = signUp('Nia Newcomer', [['2026-11-18', 'tables'], ['2026-11-20', 'desk']], nia);
  assert.equal(desk.ok, false);
  assert.equal(desk.problems.length, 1);
  assert.match(desk.problems[0].reason, /training/);
  const asked = grids.Training.find(line => line[0] === 'nia@example.com');
  assert.deepEqual(asked.slice(1, 5), ['Nia Newcomer', '', '', ''], 'the owner finds an untrained Training row, keyed by email, for who asked');
  assert.equal(mailTo('owner@example.com').length, alerts + 1, 'and the club is told');
  assert.equal(signUp('Nia Newcomer', [['2026-11-18', 'tables']], nia).ok, true, 'table setup straight away');
  reply('nia@example.com', 'YES');
  assert.equal(night('2026-11-18').slots.tables[0].name, 'Nia');
  asked[2] = 'Yes';
  asked[3] = 'Yes';
  assert.equal(signUp('Nia Newcomer', [['2026-11-20', 'desk']], nia).ok, true, 'once the club marks the training, the app remembers');
  delete properties.SIGNUP_MODE;
  assert.equal(signUp('Nia Newcomer', [['2026-11-20', 'money']], nia).field, 'name', 'switching back to directory mode closes it again');
}

// ---- Nobody can sign up as someone else: the email on file, or the club approves a new one once ----
{
  assert.equal(context.maskEmail_('sam.kim@gmail.com'), 's\u2022\u2022\u2022@gmail.com');
  resetLimits();
  const access = run('playerAccess', 'p03');
  assert.equal(access.emailOnFile, 'a\u2022\u2022\u2022@example.com', 'the page learns the address only masked');
  assert.doesNotMatch(JSON.stringify(access), /ada\.park/);
  resetLimits();
  assert.equal(run('playerAccess', 'p30').emailOnFile, null, 'and null when the club has none');
  // Signing up as Ada, with a forged email and phone, only emails Ada.
  let before = sent.length;
  const forged = signUp('Ada Park', [['2026-11-27', 'tables']], { email: 'forger@example.com', phone: '(925) 555-0177' });
  assert.equal(forged.ok, true);
  assert.match(forged.message, /we emailed a\u2022\u2022\u2022@example\.com/);
  assert.doesNotMatch(JSON.stringify(forged), /ada\.park|forger/, 'the answer never holds the full address');
  assert.deepEqual(sent.slice(before).map(message => message.to), ['ada.park@example.com'], 'the confirmation goes only to the email on file');
  assert.equal(cell('Signups', signupRows().at(-1), 'email'), 'ada.park@example.com');
  assert.doesNotMatch(JSON.stringify(grids.People) + JSON.stringify(grids.Batches), /forger|5550177/, 'the forged email and phone are not kept');

  // No email on file: a request to the club. Nothing is held, and nothing goes to the typed address yet.
  before = sent.length;
  const asked = signUp('Una Newman', [['2026-11-27', 'desk'], ['2026-11-30', 'tables']], { email: 'Una@Example.com' });
  assert.equal(asked.ok, true, asked.message);
  assert.equal(asked.request, true);
  assert.match(asked.message, /the club will confirm una@example\.com once/);
  assert.deepEqual(night('2026-11-27').slots.desk, [], 'a request holds no slot');
  assert.deepEqual(night('2026-11-30').slots.tables, []);
  const clubAsk = sent.slice(before);
  assert.deepEqual(clubAsk.map(message => message.to), ['owner@example.com'], 'one email, to the club');
  assert.match(clubAsk[0].subject, /^Approve an email for staff sign-ups \[CTTC shift [0-9A-F]{10}\]$/);
  assert.match(clubAsk[0].body, /Una Newman wants to use una@example\.com for staff sign-ups\. Reply YES to approve or NO to decline\./);
  const unaRow = () => grids.Emails.find(line => line[0] === 'p30' && line[2] === 'una@example.com');
  assert.deepEqual(unaRow().slice(4, 6), ['request', 'pending']);
  assert.match(signUp('Una Newman', [['2026-12-02', 'tables']], { email: 'una2@example.com' }).message, /not answered your last request/, 'one open request per player');
  assert.equal(signUp('Vic Lowe', [['2026-12-02', 'tables']], { email: 'una@example.com' }).field, 'email', 'and per email');
  signAndConfirm('Hal Reed', [['2026-11-27', 'desk']]);
  answerMail('una@example.com', 'YES', clubAsk[0].subject);
  assert.equal(unaRow()[5], 'pending', 'only the club can approve');
  before = sent.length;
  answerMail('owner@example.com', 'YES', clubAsk[0].subject);
  assert.deepEqual(unaRow().slice(4, 6), ['approved-request', 'approved']);
  assert.equal(statusOf('Una Newman', '2026-11-30', 'tables'), 'pending', 'the picks still free become holds');
  assert.equal(statusOf('Una Newman', '2026-11-27', 'desk'), 'unavailable', 'a pick taken meanwhile does not');
  const confirm = mailTo('una@example.com', before);
  assert.equal(confirm.length, 1);
  assert.match(confirm[0].subject, /^Please confirm your CTTC volunteer night/, 'the person still confirms with their own YES');
  assert.match(confirm[0].body, /club approved your email address[\s\S]*Table\/barrier setup, Mondays 7:00 PM: Nov 30[\s\S]*NO LONGER FREE BY THE TIME THE CLUB APPROVED YOUR EMAIL\n\nFri, Nov 27: Desk organizer/);
  reply('una@example.com', 'YES');
  assert.equal(statusOf('Una Newman', '2026-11-30', 'tables'), 'confirmed');
  resetLimits();
  assert.equal(run('playerAccess', 'p30').emailOnFile, 'u\u2022\u2022\u2022@example.com', 'now on file');

  // The club says NO: nothing held; the person is told once.
  assert.equal(signUp('Vic Lowe', [['2026-12-02', 'tables']], { email: 'vic@example.com' }).ok, true);
  before = sent.length;
  answerMail('owner@example.com', 'No', askedBy('owner@example.com', /^Approve/));
  assert.equal(grids.Emails.find(line => line[0] === 'p31')[5], 'declined');
  assert.equal(statusOf('Vic Lowe', '2026-12-02', 'tables'), 'declined');
  assert.deepEqual(sent.slice(before).map(message => [message.to, message.subject]), [['vic@example.com', 'We could not confirm your email for CTTC staff sign-ups']]);
  context.sweep();
  assert.equal(mailTo('vic@example.com').length, 1, 'once');

  // At most MAX_OPEN_REQUESTS open; the owner can decline (or approve) in the Emails tab.
  ['Cy', 'Di', 'Ed', 'Flo', 'Gil', 'Hap', 'Ike', 'Jud', 'Kip', 'Lars'].forEach(first => {
    const result = signUp(first + ' Queue', [['2026-12-04', 'tables']], { email: first.toLowerCase() + '@example.com' });
    assert.equal(result.ok, true, result.message);
  });
  assert.equal(signUp('Wes Hunt', [['2026-12-04', 'tables']], { email: 'wes@example.com' }).message, 'Please ask the club to add your email.');
  grids.Emails.filter(line => /^q/.test(line[0]) && line[5] === 'pending').forEach(line => { line[5] = 'declined'; });
  check();
  assert.ok(grids.Batches.filter(line => /Queue$/.test(line[2])).every(line => line[column('Batches', 'status')] === 'declined'), 'an owner decision in the Sheet applies within a minute');
  assert.equal(signUp('Wes Hunt', [['2026-12-04', 'tables']], { email: 'wes@example.com' }).ok, true);
  grids.Emails.find(line => line[0] === 'p32')[5] = 'approved';
  before = sent.length;
  check();
  assert.equal(statusOf('Wes Hunt', '2026-12-04', 'tables'), 'pending', 'an owner approval proceeds as a YES');
  assert.match(mailTo('wes@example.com', before)[0].subject, /^Please confirm your CTTC volunteer night/);
  reply('wes@example.com', 'YES');
  // A later change of the email on file: drops (and reminders) go to the new address.
  grids.Emails.push(['p32', 'Wes Hunt', 'wes.new@example.com', '', 'owner', 'approved', '', '', '']);
  context.sweep();
  assert.equal(grids.Emails.find(line => line[2] === 'wes@example.com')[5], 'replaced', 'one approved email per player');
  resetLimits();
  run('requestDrop', night('2026-12-04').slots.tables.find(slot => slot.name === 'Wes').id);
  assert.equal(sent.at(-1).to, 'wes.new@example.com');
  answerMail('wes.new@example.com', 'YES', sent.at(-1).subject);
  assert.equal(statusOf('Wes Hunt', '2026-12-04', 'tables'), 'dropped');
  // No answer from the club in 7 days: declined.
  assert.equal(signUp('Abe Queue', [['2026-12-05', 'tables']], { email: 'abe@example.com' }).ok, true);
  clock += 7 * 24 * 3600000 + 60000;
  context.sweep();
  assert.equal(grids.Emails.find(line => line[0] === 'q40')[5], 'declined');
  assert.equal(mailTo('abe@example.com').pop().subject, 'We could not confirm your email for CTTC staff sign-ups');
}

// ---- The home page's closures (data/closures.json) ----
{
  assert.ok(fetched.length >= 1 && fetched.every(url => url === 'https://concordtabletennisclub.com/data/closures.json'), 'the published file is the source');
  signAndConfirm('Ada Park', [['2026-12-09', 'tables']]);
  signAndConfirm('Ben Ortiz', [['2026-12-09', 'close'], ['2026-12-11', 'close']]);
  assert.equal(signUp('Cal Diaz', [['2026-12-09', 'close']]).ok, true, 'Cal is still waiting to confirm');
  site = { months: ['2026-10', '2026-11', '2026-12'], days: { '2026-12-07': 'full', '2026-12-09': 'full', '2026-12-18': 'partial', '2026-12-19': 'partial', '2026-12-25': 'holiday', '2026-12-26': 'holiday', 'bad-date': 'full', '2026-12-28': 'weird' },
    notices: [{ when: 'Fri, Dec 18 and Sat, Dec 19', text: 'Open with a reduced play area (10 tables max)' }, { when: 'Fri, Dec 25', text: 'Open on holiday (Christmas), regular hours' }] };
  let fetches = fetched.length;
  board();
  assert.equal(fetched.length, fetches, 'read at most once an hour (cached)');
  delete cache['site-closures'];
  assert.equal(night('2026-12-07').status, 'closed', 'full: closed');
  assert.equal(fetched.length, fetches + 1);
  fetches = fetched.length;
  for (let index = 0; index < 5; index += 1) board();
  assert.equal(fetched.length, fetches, 'and cached again');
  assert.equal(night('2026-12-07').bookable, false);
  assert.deepEqual(night('2026-12-07').missing, [], 'a closed night needs nobody');
  assert.equal(signUp('Gus Hale', [['2026-12-07', 'tables']]).problems[0].reason, 'The club is closed that night.');
  assert.equal(night('2026-12-18').status, 'needs', 'partial: open, and still needs volunteers');
  assert.equal(night('2026-12-18').note, 'Open with a reduced play area (10 tables max)', 'with the home page notice that mentions it');
  assert.equal(night('2026-12-25').note, 'Open on holiday (Christmas), regular hours');
  assert.equal(night('2026-12-26').note, 'Open on holiday', 'or the default');
  assert.equal(night('2026-12-28').note, '', 'unknown kinds and bad dates are ignored');
  assert.equal(night('2026-10-24').status, 'closed', 'the private Closures tab still closes nights too');
  assert.deepEqual(board().closures.filter(date => date >= '2026-12-01'), ['2026-12-07', '2026-12-09']);
  // A night with confirmed sign-ups became closed: each person is told once, and the club once.
  const before = sent.length;
  context.sweep();
  assert.equal(statusOf('Ada Park', '2026-12-09', 'tables'), 'cancelled');
  assert.equal(cell('Signups', signupRows().find(line => cell('Signups', line, 'player_id') === 'p03' && cell('Signups', line, 'date') === '2026-12-09'), 'cancelled_by'), 'closure');
  assert.equal(statusOf('Cal Diaz', '2026-12-09', 'close'), 'cancelled', 'a pending pick on that night is released');
  assert.equal(statusOf('Ben Ortiz', '2026-12-11', 'close'), 'confirmed', 'other nights are untouched');
  const notices = sent.slice(before);
  assert.deepEqual(notices.map(message => message.to).sort(), ['ada.park@example.com', 'ben.ortiz@example.com', 'owner@example.com']);
  assert.match(notices.find(message => message.to === 'ada.park@example.com').body, /The gym is closed on Wednesday, December 9, 2026; your Table\/barrier setup shift is cancelled\. Thank you!/);
  assert.match(notices.find(message => message.to === 'owner@example.com').subject, /^Staffing: 2 shifts cancelled because the gym is closed$/);
  context.sweep();
  clock += 3600000;
  delete cache['site-closures'];
  context.sweep();
  assert.equal(sent.length, before + 3, 'never twice');
  // The site is down or the file broken: the last good copy keeps closed nights closed.
  siteDown = true;
  delete cache['site-closures'];
  assert.equal(night('2026-12-07').status, 'closed', 'a 503 falls back to the last good copy');
  siteDown = 'throw';
  delete cache['site-closures'];
  assert.equal(night('2026-12-07').status, 'closed', 'as does a failed fetch');
  siteDown = false;
  site = { not: 'a closures file' };
  delete cache['site-closures'];
  assert.equal(night('2026-12-07').status, 'closed', 'and a file that is not a closures list');
  // Back to no closures for the checks that follow.
  site = { days: {}, notices: [] };
  delete cache['site-closures'];
  assert.equal(night('2026-12-07').status, 'needs');
}

// ---- Texts: STAFF opts in, CONFIRM answers, STOP opts out silently ----
{
  // The owner keeps the mobile in the Emails tab; the form takes none.
  grids.Emails.find(line => line[0] === 'p15')[3] = '(925) 555-0142';
  assert.equal(signUp('Max Gold', [['2026-11-23', 'close']], { phone: '(925) 555-0199' }).ok, true);
  assert.equal(replies.length, 0, 'no texts before the person texts STAFF');
  clock += 60000;
  inbound('(925) 555-0142', 'Staff', clock);
  check();
  assert.equal(grids.People.find(line => line[0] === 'max.gold@example.com')[column('People', 'texts')], 'yes');
  assert.match(replies.at(-1).body, /^CTTC: You will get texts about your staff shifts/);
  context.sweep();
  assert.match(replies.at(-1).body, /^CTTC: Reply CONFIRM to lock in your 1 staff shift \(first: Mon, Nov 23, Put tables and barriers away\), or RELEASE to cancel/, 'the waiting sign-up is texted');
  clock += 60000;
  inbound('(925) 555-0142', 'YES', clock);
  check();
  assert.equal(statusOf('Max Gold', '2026-11-23', 'close'), 'pending', 'a bare YES text is left for the coaching app');
  clock += 60000;
  inbound('(925) 555-0142', 'Confirm', clock);
  check();
  assert.equal(statusOf('Max Gold', '2026-11-23', 'close'), 'confirmed');
  assert.equal(replies.at(-1).body, 'CTTC: Done: you are confirmed for 1 shift. Details are in your email.');
  // CONFIRM except: dates that are not among the nights change nothing; then the rest are confirmed.
  assert.equal(signUp('Max Gold', [['2026-11-30', 'close'], ['2026-12-07', 'close'], ['2026-12-14', 'close']]).ok, true);
  context.sweep();
  assert.match(replies.at(-1).body, /^CTTC: Reply CONFIRM to lock in your 3 staff shifts/);
  clock += 60000;
  inbound('(925) 555-0142', 'Confirm except Dec 8', clock);
  check();
  assert.equal(statusOf('Max Gold', '2026-11-30', 'close'), 'pending');
  assert.match(replies.at(-1).body, /^CTTC: We could not match Dec 8 to your nights, so nothing changed\. Reply CONFIRM, RELEASE, or CONFIRM except Dec 7, Dec 14\./);
  check();
  assert.match(replies.at(-1).body, /could not match Dec 8/, 'told once');
  const told = replies.length;
  check();
  assert.equal(replies.length, told);
  clock += 60000;
  inbound('(925) 555-0142', 'CONFIRM except Dec 7', clock);
  check();
  assert.deepEqual(['2026-11-30', '2026-12-07', '2026-12-14'].map(date => statusOf('Max Gold', date, 'close')), ['confirmed', 'released', 'confirmed']);
  assert.equal(replies.at(-1).body, 'CTTC: Done: you are confirmed for 2 shifts, and the 1 night you listed is released. Details are in your email.');
  const texts = replies.length;
  clock += 6 * 60000;
  inbound('(925) 555-0142', 'STOP', clock);
  check();
  assert.equal(grids.People.find(line => line[0] === 'max.gold@example.com')[column('People', 'texts')], '');
  assert.equal(replies.length, texts, 'STOP is recorded without a second reply (the coaching app answers STOP)');
  assert.equal(signUp('Max Gold', [['2026-11-25', 'close']]).ok, true);
  assert.equal(replies.length, texts, 'and no more texts');
}

// ---- Seeding from the volunteer's "Open/Close" Sheet ----
// Run last among the Sheet checks, in January 2027, so its holds never touch the nights the other checks use.
const seedCheck = () => {
  const keep = clock;
  clock = pacificAt('2027-01-04', '10:00'); // a Monday
  grids.Closures.push(['2027-01-11', 'Closed']);
  // The desk Sheet's Aliases and ZeffyPayments tabs, and the coaching app's private Sheet: where emails come from.
  books['desk-sheet-id'].insertSheet('Aliases');
  grids.Aliases.push(['alias', 'player_id'], ['Bobby', 'p04']);
  books['desk-sheet-id'].insertSheet('ZeffyPayments');
  grids.ZeffyPayments.push(['payer_name', 'payer_email', 'amount'], ['Ada Park', 'old.ada@example.com', 10], ['Ada Park', 'ada.park@example.com', 10],
    ['Ben Ortiz', 'ben.ortiz@example.com', 10], ['Susan Lake', 'susan.lake@example.com', 10]);
  makeBook('coaching-db-id').insertSheet('Students');
  grids.Students.push(['label', 'email', 'created_at', 'name', 'phone'], ['Student A', 'eve.stone@example.com', '', 'Eve Stone', ''], ['Student B', 'zoey.hart@example.com', '', 'Zoey Hart', '925-555-0188']);
  books['coaching-db-id'].insertSheet('Coaches');
  grids.Coaches.push(['name', 'email', 'phone'], ['Some Coach', 'coach@example.com', '']);
  properties.COACHING_DB_ID = 'coaching-db-id';
  // The volunteer's tab, laid out as the club keeps it (made-up first names).
  makeBook('seed-sheet-id').insertSheet('Notes');
  books['seed-sheet-id'].insertSheet('Open/Close');
  grids['Open/Close'].push(
    ['', '', 'Open', 'Front Desk', 'Notes'],
    ['', 'Monday', 'Ron\nSusan', 'Bobby'],
    ['', 'Wednesday', 'Ada', 'Eve Stone'],
    ['', 'Friday', 'Sam', 'N/A'],
    ['', 'Saturday', 'Zoe / Ada', ''],
    ['', '', '', ''],
    ['Training list', 'Keys Access', 'Open', 'Front Desk'],
    ['Ada', 'Yes', 'Yes', 'No'],
    ['Bobby', 'N/A', 'No', 'Yes'],
    ['Ron', 'Yes', 'Yes', 'Yes'],
    ['Eve Stone', 'No', 'No', 'yes'],
    ['Sam', 'Yes', 'Yes', 'Yes'],
    ['Kai', 'yes', 'YES', 'N/A'],
    ['', '', '', ''],
    ['Opening checklist', 'Open', 'Front Desk', ''],
    ['Get the key from the lockbox', 'Monday', '', '']);
  properties.SEED_SHEET_ID = 'seed-sheet-id';
  const logged = [];
  context.console.log = line => logged.push(line);
  activeEmail = 'owner@example.com';
  const trainingOf = id => grids.Training.filter(line => line[0] === id);
  let before = sent.length;
  // The preview works everything out but writes nothing and sends nothing.
  const sheetBefore = JSON.stringify(grids);
  const plan = JSON.parse(JSON.stringify(context.importSeed_(true)));
  assert.equal(JSON.stringify(grids), sheetBefore, 'a preview changes no Sheet');
  assert.equal(sent.length, before, 'a preview sends nothing');
  assert.deepEqual(plan.preview.map(person => person.name).sort(), ['Ada', 'Bobby', 'Eve S.', 'Susan']);
  assert.deepEqual(plan.preview.find(person => person.name === 'Susan').positions, ['Table/barrier setup'], 'an untrained second name under Open is held for table/barrier setup, which needs no training');
  assert.ok(plan.preview.every(person => /^.\u2022\u2022\u2022@example\.com$/.test(person.email)), 'emails masked');
  assert.deepEqual(plan.preview.find(person => person.name === 'Ada').positions.sort(), ['Desk organizer', 'Table/barrier setup']);
  assert.equal(plan.preview.reduce((total, person) => total + person.nights, 0), plan.signups);
  // A test copy of the first person's email goes to the club inbox only, holds nothing, and its YES changes nothing.
  // (Opening the setup page runs setup(), whose sweep tidies earlier checks' sign-ups; compare from after that.)
  const pageWithLink = context.doGet({ parameter: { setup: '', import: 'preview' } }).getContent();
  const sheetsBeforeSample = JSON.stringify([grids.Signups, grids.Batches, grids.Emails, grids.Training]);
  assert.match(pageWithLink, /import=sample/, 'the preview offers a test copy');
  const sampleAt = sent.length;
  assert.match(context.doGet({ parameter: { setup: '', import: 'sample' } }).getContent(), /Sent a test copy/);
  const copies = sent.slice(sampleAt).filter(message => /^\[TEST\]/.test(message.subject));
  assert.equal(copies.length, 1, 'one test copy');
  assert.equal(copies[0].to, 'owner@example.com', 'to the club inbox only');
  assert.match(copies[0].subject, /^\[TEST\] Please confirm your CTTC volunteer nights \[CTTC shift [0-9A-F]{10}\]$/);
  assert.match(copies[0].htmlBody, /Yes, confirm all \d+ nights/);
  answerMail('owner@example.com', 'YES', copies[0].subject);
  context.checkReplies();
  assert.equal(JSON.stringify([grids.Signups, grids.Batches, grids.Emails, grids.Training]), sheetsBeforeSample, 'the test copy and its YES change nothing');
  // Prepare SeedLinks: a row for every name to fix, so emails can be filled in first; nothing is held or sent.
  assert.match(pageWithLink, /import=links/, 'the preview offers to prepare SeedLinks when names need fixing');
  const linksAt = sent.length;
  const linksPage = context.doGet({ parameter: { setup: '', import: 'links' } }).getContent();
  assert.match(linksPage, /SeedLinks is ready: 3 names need a player and\/or an email \(Zoe, Sam, Ron\)\. The player dropdown is up to date\. Nothing was held or sent\./);
  assert.deepEqual(grids.SeedLinks.slice(1).map(line => line[0]).sort(), ['Ron', 'Sam', 'Zoe']);
  assert.equal(JSON.stringify([grids.Signups, grids.Batches, grids.Emails, grids.Training]), sheetsBeforeSample, 'preparing SeedLinks holds nothing and saves no training or emails');
  assert.equal(sent.length, linksAt, 'and sends nothing');
  before = sent.length;
  // Everyone on the roster the import leaves out (or holds only partly) is listed with the reason, in nights.
  assert.ok(!plan.held.some(person => person.name === 'Susan'), 'nothing of Susan\'s is left out');
  assert.ok(!plan.held.some(person => person.name === 'Bobby'), 'someone missing only closed nights is not listed');
  const ron = plan.held.find(person => person.name === 'Ron');
  assert.ok(ron && ron.reasons['roster: no email found'] > 0, 'no email is explained per person too');
  let result = JSON.parse(JSON.stringify(context.importSeedSheet()));
  // The first wave is held a flat 72 hours, so the club can remind people in person, even when one of their nights is tonight.
  const wave = grids.Batches.slice(1).filter(line => cell('Batches', line, 'source') === 'seed');
  assert.ok(wave.length > 1);
  wave.forEach(line => assert.equal(Number(cell('Batches', line, 'expires_at')), clock + 72 * 3600000, 'held 72 hours'));
  const tonight = signupRows().filter(line => cell('Signups', line, 'seed_key') && cell('Signups', line, 'date') === pacific(clock).slice(0, 10));
  assert.ok(tonight.length, 'the roster has people on tonight');
  clock += 9 * 3600000;
  assert.ok(tonight.every(line => context.signupStatus_({ status: cell('Signups', line, 'status'), expires_at: cell('Signups', line, 'expires_at') }, clock) === 'pending'), 'still waiting after tonight\'s night has started');
  clock -= 9 * 3600000;
  // The volunteer's list is a one-time import: once sent, it is not read again (nothing re-imports it on its own either).
  assert.ok(properties.SEED_IMPORTED_AT, 'the import records that it ran');
  assert.throws(() => context.importSeedSheet(), /imported once[\s\S]*no longer read/, 'the editor function refuses a second import');
  for (const action of ['preview', 'seed', 'sample', 'links']) {
    const closedPage = context.doGet({ parameter: { setup: '', import: action } }).getContent();
    assert.match(closedPage, /imported once[\s\S]*no longer read/, action + ' is closed');
    assert.doesNotMatch(closedPage, /Sending would email|Sent \d+ emails|Sent a test copy|SeedLinks is ready/);
  }
  assert.match(context.doGet({ parameter: { setup: '' } }).getContent(), /imported once/, 'the setup page says so instead of offering the preview');
  clock += 2 * 3600000;
  assert.match(context.doGet({ parameter: { setup: '', import: 'preview' } }).getContent(), /import=resend/, 'people still waiting (over an hour later) can still be re-sent their email');
  clock -= 2 * 3600000;
  // The checks below re-run the import on purpose (fix-ups, idempotency), as a maintainer can by deleting SEED_IMPORTED_AT.
  const seedImportedAt = context.seedImportedAt_;
  context.seedImportedAt_ = () => '';
  assert.deepEqual([plan.people, plan.signups, plan.training, plan.unmatched, plan.ambiguous, plan.noEmail],
    [result.people, result.signups, result.training, result.unmatched, result.ambiguous, result.noEmail], 'the preview shows exactly what the import then does');
  assert.deepEqual(result, {
    training: 5, people: 4, signups: 62,
    skipped: {
      'unknown roster column': 1, 'roster: no email found': 13, 'club closed that night': 2, 'roster: name ambiguous': 12,
      'roster: name unmatched': 12, 'training: name ambiguous': 1
    },
    unmatched: ['Zoe'], ambiguous: ['Sam'], noEmail: ['Ron']
  });
  // What the lookups found is on file now, never over the owner's own rows.
  assert.deepEqual(grids.Emails.filter(line => line[0] === 'p28').map(line => line.slice(2, 6)), [['susan.lake@example.com', '', 'zeffy', 'approved']]);
  assert.deepEqual(grids.Emails.filter(line => line[0] === 'p03').map(line => line.slice(4, 6)), [['owner', 'approved']], 'Ada\'s owner row stays the only one');
  const told = JSON.stringify(result) + logged.join('\n');
  assert.doesNotMatch(told, /@|Ron Tate|Zoey Hart|Sam Kim|Sam Lee|Ada Park|Ortiz/, 'the report and console hold counts and the seed Sheet\'s own first names only');
  assert.match(logged.join('\n'), /^Seed import: \{/m);
  // Training: Yes is trained; No, N/A and blank are not. Bobby is Ben by the desk's alias; Kai by the only active Kai.
  // Ada, Ben and Kai already had Training rows the club filled in: those stay, whatever the volunteer's list says.
  assert.deepEqual(trainingOf('p03')[0].slice(2, 5), ['yes', 'yes', 'Yes'], 'the club\'s Training tab wins over the volunteer\'s list');
  assert.deepEqual(trainingOf('p04')[0].slice(1, 5), ['Ben Ortiz', 'yes', 'yes', 'Yes']);
  assert.deepEqual(trainingOf('p13')[0].slice(2, 5), ['yes', 'yes', 'Yes']);
  assert.deepEqual(trainingOf('p27')[0].slice(1, 5), ['Ron Tate', 'yes', 'yes', 'yes'], 'Ron has no email: his training still imports');
  // Holds: one normal email per person, every matching night but closures.
  // (The sweep the import runs also tells earlier checks' people their old holds expired: those are not seed emails.)
  const asks = sent.slice(before).filter(message => /^Please confirm/.test(message.subject));
  assert.deepEqual(asks.map(message => message.to).sort(), ['ada.park@example.com', 'ben.ortiz@example.com', 'eve.stone@example.com', 'susan.lake@example.com']);
  assert.ok(asks.every(message => /^Please confirm your CTTC volunteer nights? \[CTTC shift [0-9A-F]{10}\]$/.test(message.subject)));
  assert.match(asks.find(message => message.to === 'ada.park@example.com').body, /open\/close list, which has moved[\s\S]*Desk organizer, Wednesdays 7:00 PM: [^\n]*Jan 6[\s\S]*Table\/barrier setup, Saturdays 3:00 PM: Jan 9/);
  assert.equal(signupsOf('ada.park@example.com').filter(line => cell('Signups', line, 'seed_key')).length, 25, 'Ada: 13 Wednesdays and 12 Saturdays, the latest Zeffy email');
  assert.equal(signupsOf('ada.park@example.com').filter(line => cell('Signups', line, 'seed_key') && cell('Signups', line, 'position') === 'tables').length, 12, 'second of two names in a cell: table/barrier setup');
  assert.equal(signupsOf('ben.ortiz@example.com').filter(line => cell('Signups', line, 'seed_key') && cell('Signups', line, 'position') === 'money').length, 12, 'Bobby: every Monday but the closure');
  const seeded = email => signupsOf(email).filter(line => cell('Signups', line, 'seed_key'));
  assert.equal(seeded('eve.stone@example.com').length, 13, 'Eve: her email from the coaching Sheet');
  assert.ok(seeded('eve.stone@example.com').every(line => cell('Signups', line, 'status') === 'pending' && cell('Signups', line, 'position') === 'money'));
  assert.equal(signupsOf('susan.lake@example.com').filter(line => cell('Signups', line, 'seed_key') && cell('Signups', line, 'position') === 'tables').length, 12, 'Susan, the second name under Open, is held for table/barrier setup on every Monday');
  {
    // The one-time note to people moved off a retired backup. Make Susan's first 3 Mondays look as the old import saved them
    // (a desk organizer backup, its seed_key made with that position), as retireBackups_ found them.
    const susans = signupsOf('susan.lake@example.com').filter(line => cell('Signups', line, 'seed_key')).sort((a, b) => cell('Signups', a, 'date').localeCompare(cell('Signups', b, 'date'))).slice(0, 3);
    susans.forEach(line => {
      line[column('Signups', 'position')] = 'desk-backup';
      line[column('Signups', 'seed_key')] = context.code_('seed:' + cell('Signups', line, 'date') + ':desk-backup:' + cell('Signups', line, 'player_id'));
    });
    const moved = context.formerBackups_(clock);
    assert.deepEqual(moved.map(person => [person.name, person.was, person.entries.length]), [['Susan Lake', 'Desk organizer backup', 3]], 'found from the import key, not names: Ada\'s own setup nights are not backups');
    let setupPage = context.doGet({ parameter: { setup: '', notice: 'backups' } }).getContent();
    assert.match(setupPage, /Send would email 1 person[\s\S]*<strong>Susan<\/strong> \(s\u2022\u2022\u2022@example\.com\): was Desk organizer backup, now Table\/barrier setup on 3 nights/, 'a preview first: first name and masked email only');
    assert.match(setupPage, /notice=backups-send/);
    const before = sent.length;
    assert.equal(sent.length, before, 'the preview sends nothing');
    setupPage = context.doGet({ parameter: { setup: '', notice: 'backups-send' } }).getContent();
    assert.match(setupPage, /Sent the note to 1 person/);
    const note = sent.slice(before);
    assert.deepEqual(note.map(message => [message.to, message.subject]), [['susan.lake@example.com', 'Your CTTC volunteer role has changed']]);
    assert.match(note[0].body, /^Hello Susan,\n\nWe have simplified the volunteer roles: the desk organizer and money collector backup spots are retired\. You were signed up as Desk organizer backup, so you are now on Table\/barrier setup on the same nights\./);
    assert.match(note[0].body, /Mon, [A-Z][a-z]+ \d+: Table\/barrier setup \(opening, 7:00 PM\)/, 'lists the nights');
    assert.match(note[0].body, /untick it on your nights page and tap Save: https:\/\/concordtabletennisclub\.com\/\?mine=[0-9A-F]{20}/);
    assert.match(note[0].htmlBody, /<strong>Desk organizer backup<\/strong>/);
    assert.doesNotMatch(JSON.stringify(grids.Log), /susan|Lake/i, 'the log holds no name or address');
    assert.ok(grids.Log.some(line => String(line[2]).includes('step:backup-notice') && String(line[5]).includes('1 person told')), 'logged');
    setupPage = context.doGet({ parameter: { setup: '', notice: 'backups-send' } }).getContent();
    assert.match(setupPage, /already went out/);
    assert.equal(sent.length, before + 1, 'sent once: a second Send emails nobody');
    assert.match(context.doGet({ parameter: { setup: '', notice: 'backups' } }).getContent(), /It already went out/);
    // Put Susan's Mondays back as this version's import made them.
    susans.forEach(line => {
      line[column('Signups', 'position')] = 'tables';
      line[column('Signups', 'seed_key')] = context.code_('seed:' + cell('Signups', line, 'date') + ':tables:' + cell('Signups', line, 'player_id'));
    });
  }
  // Already emailed and still waiting: listed on the preview, and one tap re-sends the current email with a fresh deadline.
  let page = context.doGet({ parameter: { setup: '', import: 'preview' } }).getContent();
  assert.doesNotMatch(page, /Re-send:/, 'just emailed: not offered again within the hour');
  clock += 2 * 3600000;
  page = context.doGet({ parameter: { setup: '', import: 'preview' } }).getContent();
  assert.match(page, /Sending would email 4 people[\s\S]*<strong>Ada<\/strong> \(a\u2022\u2022\u2022@example\.com\): 25 nights as [^<]*<em>Re-send: emailed a\u2022\u2022\u2022@example\.com earlier, no YES yet/,
    'people still waiting are in the one list, marked as a re-send');
  assert.match(page, />Send these 4 emails</, 'one button for everyone');
  const adaBatch = () => grids.Batches.slice(1).find(line => cell('Batches', line, 'email') === 'ada.park@example.com' && cell('Batches', line, 'source') === 'seed');
  const oldExpiry = Number(cell('Batches', adaBatch(), 'expires_at'));
  const resendAt = sent.length;
  const batchCount = grids.Batches.length;
  assert.match(context.doGet({ parameter: { setup: '', import: 'seed' } }).getContent(), /Sent 4 emails: 0 new \(0 nights held\) and 4 re-sent to people still waiting/, 'the one Send button re-sends too');
  const resent = sent.slice(resendAt).filter(message => /^Please confirm/.test(message.subject));
  assert.deepEqual(resent.map(message => message.to).sort(), ['ada.park@example.com', 'ben.ortiz@example.com', 'eve.stone@example.com', 'susan.lake@example.com'], 'each person still waiting, once');
  assert.equal(grids.Batches.length, batchCount, 'the same submissions: no new holds');
  assert.ok(Number(cell('Batches', adaBatch(), 'expires_at')) > oldExpiry, 'a fresh deadline');
  assert.ok(signupsOf('ada.park@example.com').filter(line => cell('Signups', line, 'seed_key')).every(line => cell('Signups', line, 'expires_at') === cell('Batches', adaBatch(), 'expires_at')), 'the held nights move with it');
  // A SeedLinks email typed after someone was emailed is where the preview says (and the import then sends) the re-send goes,
  // when the email on file was found automatically (Ben: Zeffy). An email the club typed itself (Ada: owner) stays.
  clock += 2 * 3600000;
  grids.SeedLinks.push(['Bobby', 'Ben Ortiz', 'ben.new@example.com'], ['Ada', 'Ada Park', 'ada.new@example.com']);
  const benRow = grids.Emails.find(line => line[2] === 'ben.ortiz@example.com');
  const benSource = benRow[4];
  benRow[4] = 'zeffy'; // as if the first import had found Ben's address in the Zeffy records (Raymond's case)
  const benId = cell('Batches', grids.Batches.slice(1).find(line => cell('Batches', line, 'email') === 'ben.ortiz@example.com' && cell('Batches', line, 'source') === 'seed'), 'player_id');
  const previewed = JSON.parse(JSON.stringify(context.importSeed_(true)));
  assert.equal(previewed.emailsFor[benId], 'ben.new@example.com', 'the preview follows the SeedLinks email over a Zeffy one, as the import does');
  assert.equal(previewed.emailsFor[cell('Batches', adaBatch(), 'player_id')], 'ada.park@example.com', 'an email the club typed itself is kept');
  page = context.doGet({ parameter: { setup: '', import: 'preview' } }).getContent();
  assert.match(page, /<strong>Ben<\/strong> \(b\u2022\u2022\u2022@example\.com\)[^<]*<em>Re-send: emailed b\u2022\u2022\u2022@example\.com earlier/);
  const moved = sent.length;
  context.doGet({ parameter: { setup: '', import: 'seed' } });
  const resentTo = sent.slice(moved).filter(message => /^Please confirm/.test(message.subject)).map(message => message.to);
  assert.ok(resentTo.includes('ben.new@example.com') && !resentTo.includes('ben.ortiz@example.com'), 'Ben\'s re-send goes to the new SeedLinks address');
  grids.SeedLinks.splice(-2, 2);
  const benNow = grids.Emails.filter(line => line[0] === benRow[0] && line[5] === 'approved');
  assert.deepEqual(benNow.map(line => [line[2], line[4]]), [['ben.new@example.com', 'seedlinks']], 'the SeedLinks address is now on file; the old one is marked replaced');
  benRow[4] = benSource;
  clock -= 2 * 3600000;
  const doubleTap = sent.length;
  assert.match(context.doGet({ parameter: { setup: '', import: 'seed' } }).getContent(), /and 0 re-sent/, 'a second tap re-sends nothing');
  assert.equal(sent.slice(doubleTap).filter(message => /^Please confirm/.test(message.subject)).length, 0);
  clock -= 2 * 3600000;
  // The fix-up loop: SeedReport and a blank SeedLinks row per name, with a player dropdown.
  const report = grids.SeedReport.slice(1);
  assert.deepEqual(report.filter(line => line[1] !== 'summary' && line[1] !== 'skipped').map(line => line.slice(1)), [
    ['ambiguous', 'Sam', '', 'Sam Kim, Sam Lee'], ['unmatched', 'Zoe', '', 'Zoey Hart'], ['no email', 'Ron', '', 'Ron Tate']
  ], 'each name to fix, with candidate players (the private Sheet may show full names)');
  assert.ok(report.some(line => line[1] === 'skipped' && line[2] === 'roster: name ambiguous' && line[3] === '12'));
  assert.deepEqual(grids.SeedLinks.slice(1), [['Sam', '', ''], ['Zoe', '', ''], ['Ron', '', '']]);
  const dropdown = validations['private-book-id/SeedLinks'];
  assert.equal(dropdown.column, 2, 'the dropdown is on player_name');
  assert.equal(dropdown.dropdown, true);
  assert.equal(dropdown.allowInvalid, true, 'a player_id is accepted too');
  assert.ok(hidden.has('private-book-id/SeedPlayers'));
  assert.ok(grids.SeedPlayers.some(line => line[0] === 'Zoey Hart') && !grids.SeedPlayers.some(line => line[0] === 'Samson Gray'), 'active players only');
  // The owner fills SeedLinks and runs it again: only the newly linked people are emailed.
  grids.SeedLinks[1][1] = 'Sam Lee';
  grids.SeedLinks[1][2] = 'sam.lee@example.com';
  grids.SeedLinks[2][1] = 'p29';
  grids.SeedLinks[3][2] = 'ron.tate@example.com';
  before = sent.length;
  result = JSON.parse(JSON.stringify(context.importSeedSheet()));
  assert.equal(result.people, 3);
  assert.equal(result.signups, 36, 'Ron\'s 12 Mondays, Sam Lee\'s 12 Fridays and Zoe\'s 12 Saturdays');
  assert.equal(result.skipped['already imported'], 62, 'what was held before is not held or emailed again');
  assert.equal(result.skipped['position already full'], undefined, 'the second name in "Zoe / Ada" sets up, so Zoe (p29) gets the Saturday desk');
  assert.ok(signupsOf('zoey.hart@example.com').every(line => cell('Signups', line, 'position') === 'desk'));
  assert.deepEqual([result.unmatched, result.ambiguous, result.noEmail], [[], [], []]);
  assert.deepEqual(sent.slice(before).map(message => message.to).sort(), ['ron.tate@example.com', 'sam.lee@example.com', 'zoey.hart@example.com']);
  assert.equal(trainingOf('p02').length, 1, 'Sam\'s training now goes to Sam Lee');
  assert.deepEqual(grids.Emails.filter(line => line[0] === 'p27').map(line => line.slice(2, 6)), [['ron.tate@example.com', '', 'seedlinks', 'approved']]);
  assert.deepEqual(grids.Emails.filter(line => line[0] === 'p29').map(line => line.slice(2, 6)), [['zoey.hart@example.com', '9255550188', 'coaching', 'approved']], 'with the mobile from the coaching Sheet');
  assert.equal(grids.SeedLinks.length, 4, 'no SeedLinks row is added twice');
  before = sent.length;
  const rows = grids.Signups.length;
  result = JSON.parse(JSON.stringify(context.importSeedSheet()));
  assert.equal(result.signups, 0);
  assert.equal(grids.Signups.length, rows);
  assert.equal(sent.length, before, 'a third run emails nobody');
  assert.equal(trainingOf('p27').length, 1, 'training is updated in place');
  // A change made in the Training tab stays: the import only adds people and fills blank cells.
  const edited = trainingOf('p03')[0];
  const frontDesk = edited[4];
  edited[4] = 'yes'; // the club marks Ada Front Desk trained; the volunteer's list still says No
  context.importSeed_(false);
  assert.equal(trainingOf('p03')[0][4], 'yes', 'running the import again never undoes the club\'s change');
  edited[4] = frontDesk;
  reply('ada.park@example.com', 'YES');
  assert.equal(signupsOf('ada.park@example.com').filter(line => cell('Signups', line, 'seed_key') && cell('Signups', line, 'status') === 'confirmed').length, 25, 'a seeded sign-up is confirmed like any other');
  // Ben never answered: once his hold expires, the next import may offer him those nights again. Ada (confirmed) is not offered twice.
  const benExpiry = Number(cell('Batches', grids.Batches.slice(1).find(line => cell('Batches', line, 'player_id') === benId && cell('Batches', line, 'source') === 'seed'), 'expires_at'));
  const beforeExpiry = clock;
  clock = benExpiry + 60000;
  const again = JSON.parse(JSON.stringify(context.importSeed_(true)));
  assert.ok(again.preview.some(person => person.name === 'Bobby'), 'an unanswered, expired hold is offered again');
  assert.ok(!again.preview.some(person => person.name === 'Ada'), 'a confirmed one is not');
  clock = beforeExpiry;
  context.seedImportedAt_ = seedImportedAt;
  activeEmail = '';
  context.console.log = () => {};
  clock = keep;
};

// ---- Day-before reminder, once ----
{
  clock = pacificAt('2026-11-22', '08:30');
  const before = sent.length;
  context.sweep();
  assert.equal(mailTo('max.gold@example.com', before).filter(message => /^Reminder/.test(message.subject)).length, 0, 'not before 9 AM');
  clock = pacificAt('2026-11-22', '09:30');
  context.sweep();
  const reminders = mailTo('max.gold@example.com', before).filter(message => /^Reminder/.test(message.subject));
  assert.equal(reminders.length, 1);
  assert.equal(reminders[0].subject, 'Reminder: your CTTC shift tomorrow, Mon, Nov 23');
  assert.match(reminders[0].body, /Put tables and barriers away \(closing, 10:00 PM\)/);
  assert.ok(reminders[0].body.includes('\nPoint of contact for ALL Mondays: Ada Park, ada.park@example.com'), 'the reminder gives Monday\'s point of contact and their email');
  context.sweep();
  clock += 3600000;
  context.sweep();
  assert.equal(mailTo('max.gold@example.com', before).filter(message => /^Reminder/.test(message.subject)).length, 1, 'sent once');
  assert.equal(mailTo('sara.diaz@example.com', before).filter(message => /^Reminder/.test(message.subject)).length, 0, 'only to people on tomorrow');
}

// ---- Rate limits, quota and the log ----
{
  let refused = 0;
  for (let index = 0; index < 30; index += 1) if (/Too many/.test(run('signUp', { playerId: 'p01', email: 'flood@example.com', picks: [{ date: '2026-12-02', position: 'close' }] }).message || '')) refused += 1;
  assert.ok(refused > 0, 'a burst of sign-ups is slowed down');
  resetLimits();
  quota = 5;
  const before = sent.length;
  assert.equal(signUp('Gus Hale', [['2026-12-14', 'tables']]).ok, true, 'a sign-up is saved even when mail is out');
  assert.equal(sent.length, before, 'no mail below the quota floor');
  quota = 100;
  context.sweep();
  assert.equal(mailTo('gus.hale@example.com', before).length, 1, 'the sweep sends it later');
  const log = JSON.stringify(grids.Log);
  assert.doesNotMatch(log, /@|555-\d|925555|\b(Ada|Ben|Gus|Max|Park|Hale)\b/, 'the log never holds a name, address or number');
  assert.match(log, /"email","batch:pending"/);
  assert.match(log, /"step","step:dropped"/);
  assert.equal(held, 0);
}
seedCheck();

// ---- YES except some nights: by email, and on the My nights page ----
{
  const days = text => { const found = context.exceptOf_(text); return found && JSON.parse(JSON.stringify(found)); };
  assert.deepEqual(days('YES except Nov 4 and 18').days.map(day => [day.month, day.day]), [[11, 4], [11, 18]]);
  assert.deepEqual(days('Yes to all but not 11/4, 12/2').days.map(day => [day.month, day.day]), [[11, 4], [12, 2]]);
  assert.deepEqual(days('Hi Sam,\nyes, except:\nWed Nov 4\nDecember 2nd\n\nOn Mon the club wrote:\n> Reply YES').days.map(day => [day.month, day.day]), [[11, 4], [12, 2]], 'dates on the next lines');
  assert.deepEqual(days('ok yes except Wednesday, November 4, 2026').days, [{ month: 11, day: 4, year: 2026 }], 'a date as our emails write it');
  ['Yes except when it rains', 'yes except Wednesdays', 'yes except November', 'yes except 4', 'yes except Nov 4 maybe'].forEach(text => assert.equal(days(text).unclear, true, text));
  ['yes', 'Yes, see you then', 'no except Nov 4', 'Sure, Nov 4 works except'].forEach(text => assert.equal(days(text), null, text));
  ['YES except Nov 4', 'Yes, except Nov 4', 'yes apart from Nov 4', 'Yes but not Nov 4'].forEach(text => assert.equal(context.answerOf_(text), '', 'never a plain YES: ' + text));

  const SAL = 'sal.roy@example.com';
  const dates = ['2026-12-11', '2026-12-14', '2026-12-18', '2026-12-21'];
  assert.equal(signUp('Sal Roy', dates.map(date => [date, 'close'])).ok, true);
  const ask = mailTo(SAL).at(-1);
  const code = /\?mine=([0-9A-F]{20})/.exec(ask.body)[1];
  assert.match(ask.htmlBody, new RegExp('<a href="https://concordtabletennisclub\\.com/\\?mine=' + code + '"[^>]*>Yes, except some nights</a>'), 'a third button opens their nights');
  // A reply naming a night that is not in the email changes nothing and says how to answer.
  let from = sent.length;
  reply(SAL, 'Yes except Dec 12');
  assert.deepEqual(dates.map(date => statusOf('Sal Roy', date, 'close')), ['pending', 'pending', 'pending', 'pending']);
  const unclear = mailTo(SAL, from);
  assert.equal(unclear.length, 1);
  assert.equal(unclear[0].subject, 'We could not read the dates in your reply');
  assert.match(unclear[0].body, /Dec 12 is not one of the nights in that email, so nothing changed yet[\s\S]*\?mine=[0-9A-F]{20}[\s\S]*like YES except Dec 14, Dec 21/);
  from = sent.length;
  reply(SAL, 'YES except Dec 14 and 21');
  assert.deepEqual(dates.map(date => statusOf('Sal Roy', date, 'close')), ['confirmed', 'released', 'confirmed', 'released'], 'the rest are confirmed');
  const confirmed = mailTo(SAL, from).pop();
  assert.equal(confirmed.subject, 'Understood: your CTTC volunteer nights are updated');
  assert.match(confirmed.body, /^Hello Sal,\n\nUnderstood - we have updated the system with the following confirmed nights:\n\nFri, Dec 11: Put tables and barriers away \(closing, 10:00 PM\)\nFri, Dec 18: [^\n]*\n\nThat is 2 nights\./);
  assert.match(confirmed.body, /That is 2 nights[\s\S]*LEFT OUT, AS YOU ASKED\n\nMon, Dec 14: Put tables and barriers away \(closing, 10:00 PM\)\nMon, Dec 21: /);
  assert.match(confirmed.body, /\?mine=[0-9A-F]{20}/, 'and links to their nights');

  // My nights: the link shows the person's upcoming nights, and nothing about anyone else.
  resetLimits();
  assert.deepEqual(run('myNights', '0'.repeat(20)), { ok: false, message: 'We found no upcoming nights for this link. If you expected some, use the link in the newest email we sent you.' });
  assert.equal(run('myNights', 'nonsense').ok, false);
  let view = run('myNights', code.toLowerCase());
  assert.equal(view.ok, true);
  assert.equal(view.name, 'Sal');
  assert.equal(view.email, 's•••@example.com');
  assert.doesNotMatch(JSON.stringify(view), /sal\.roy|Roy/, 'no address or last name');
  assert.deepEqual(view.nights.map(entry => [entry.date, entry.shifts.map(shift => shift.status)]), [['2026-12-11', ['confirmed']], ['2026-12-18', ['confirmed']]]);
  // A new sign-up with two shifts on one night is waiting; the page confirms one, releases the other and drops a confirmed night.
  assert.equal(signUp('Sal Roy', [['2026-12-28', 'tables'], ['2026-12-28', 'close'], ['2026-12-30', 'close']]).ok, true);
  resetLimits();
  view = run('myNights', code);
  const dec28 = view.nights.find(entry => entry.date === '2026-12-28');
  assert.deepEqual(dec28.shifts.map(shift => [shift.status, shift.label]), [['pending', 'Table/barrier setup (opening, 7:00 PM)'], ['pending', 'Put tables and barriers away (closing, 10:00 PM)']]);
  assert.match(view.until, /^[A-Z][a-z]+day, [A-Z][a-z]+ \d+, 2026, \d+:\d\d [AP]M$/, 'until when the waiting nights are held');
  const idOn = (date, index = 0) => view.nights.find(entry => entry.date === date).shifts[index].id;
  const otherId = cell('Signups', signupRows().find(line => cell('Signups', line, 'status') === 'confirmed' && cell('Signups', line, 'email') !== SAL), 'signup_id');
  from = sent.length;
  resetLimits();
  const saved = run('saveMyNights', code, { keep: [idOn('2026-12-11'), idOn('2026-12-28', 0), idOn('2026-12-30')], release: [idOn('2026-12-18'), idOn('2026-12-28', 1), otherId] });
  assert.equal(saved.ok, true, saved.message);
  assert.equal(saved.message, 'Saved. Confirmed 2 nights. Released 1 night. Dropped 1 night: the club was told. 1 shift had already changed, so it was left as is. We emailed you the details.');
  assert.equal(statusOf('Sal Roy', '2026-12-18', 'close'), 'dropped');
  assert.equal(statusOf('Sal Roy', '2026-12-28', 'tables'), 'confirmed');
  assert.equal(statusOf('Sal Roy', '2026-12-28', 'close'), 'released');
  assert.equal(statusOf('Sal Roy', '2026-12-30', 'close'), 'confirmed');
  assert.equal(cell('Signups', signupRows().find(line => cell('Signups', line, 'signup_id') === otherId), 'status'), 'confirmed', 'someone else\'s shift is never touched');
  assert.deepEqual(saved.nights.map(entry => entry.date), ['2026-12-11', '2026-12-28', '2026-12-30']);
  const notes = sent.slice(from);
  assert.equal(notes.find(message => message.to === 'owner@example.com').subject, 'Staffing: Sal Roy dropped Put tables and barriers away on Fri, Dec 18');
  assert.deepEqual(notes.filter(message => message.to === SAL).map(message => message.subject).sort(), ['Shift dropped: Fri, Dec 18', 'Understood: your CTTC volunteer nights are updated']);
  assert.match(notes.find(message => message.subject === 'Understood: your CTTC volunteer nights are updated').body, /LEFT OUT, AS YOU ASKED\n\nMon, Dec 28: Put tables/, 'the answered sign-up lists what was left out');
  // Two drops at once: one email to the club listing both.
  from = sent.length;
  resetLimits();
  const both = run('saveMyNights', code, { keep: [], release: [idOn('2026-12-11'), idOn('2026-12-30')] });
  assert.match(both.message, /^Saved\. Dropped 2 nights: the club was told\./);
  const club = mailTo('owner@example.com', from);
  assert.equal(club.length, 1);
  assert.equal(club[0].subject, 'Staffing: Sal Roy dropped 2 shifts');
  assert.match(club[0].body, /Fri, Dec 11: Put tables[\s\S]*Wed, Dec 30: Put tables/);
  assert.equal(mailTo(SAL, from).length, 1);
  resetLimits();
  assert.equal(run('saveMyNights', code, { keep: [], release: [] }).message, 'Nothing to save.');
  assert.equal(run('saveMyNights', '1'.repeat(20), { release: [idOn('2026-12-28')] }).ok, false, 'a wrong code changes nothing');
  assert.equal(statusOf('Sal Roy', '2026-12-28', 'tables'), 'confirmed');
  assert.equal(held, 0);
}

// ---- A NO that names dates changes nothing; the club corrects an answer from the setup page ----
{
  const SANTI = 'santi.ruiz@example.com';
  const mondays = ['2026-12-14', '2026-12-16', '2026-12-21', '2026-12-28'];
  const signed = signUp('Santi Ruiz', mondays.map(date => [date, 'close']));
  assert.equal(signed.ok, true, JSON.stringify(signed));
  let from = sent.length;
  reply(SANTI, 'No for Dec 14 and 21, the rest is fine');
  assert.deepEqual(mondays.map(date => statusOf('Santi Ruiz', date, 'close')), ['pending', 'pending', 'pending', 'pending'], 'a NO naming dates is not a NO to everything');
  assert.match(mailTo(SANTI, from).pop().body, /could not tell which nights to leave out, so nothing changed yet/);
  assert.equal(context.namesDate_('No, sorry'), false);
  assert.equal(context.namesDate_('no on 11/2'), true);
  reply(SANTI, 'NO');
  assert.deepEqual(mondays.map(date => statusOf('Santi Ruiz', date, 'close')), ['released', 'released', 'released', 'released']);
  // Then the volunteer writes that they meant all but Dec 14: the club confirms the rest from the setup page.
  const page = parameter => context.doGet({ parameter: Object.assign({ setup: '' }, parameter) }).getContent();
  assert.match(page({ import: 'answers' }), /club's account only/, 'only the club can correct an answer');
  activeEmail = 'owner@example.com';
  assert.match(page({}), /Correct a volunteer's answer/);
  const list = page({ import: 'answers' });
  const batchId = /import=fix&amp;batch=([0-9a-f]+)">Santi Ruiz<\/a>: answered NO, 4 nights ahead/.exec(list)[1];
  const form = page({ import: 'fix', batch: batchId });
  const boxes = [...form.matchAll(/name="k_([0-9a-f]+)"[^>]*> ([^<]+)</g)].map(match => [match[1], match[2]]);
  assert.deepEqual(boxes.map(box => box[1]), ['Mon, Dec 14: Put tables and barriers away (closing, 10:00 PM)', 'Wed, Dec 16: Put tables and barriers away (closing, 10:00 PM)',
    'Mon, Dec 21: Put tables and barriers away (closing, 10:00 PM)', 'Mon, Dec 28: Put tables and barriers away (closing, 10:00 PM)']);
  assert.match(form, /<input type="hidden" name="import" value="fixsave">/);
  from = sent.length;
  const keep = Object.fromEntries(boxes.slice(1).map(box => ['k_' + box[0], '1']));
  const done = page(Object.assign({ import: 'fixsave', batch: batchId }, keep));
  assert.match(done, /Confirmed 3 nights: Wed, Dec 16, Mon, Dec 21, Mon, Dec 28\. The volunteer has been emailed\./);
  assert.deepEqual(mondays.map(date => statusOf('Santi Ruiz', date, 'close')), ['released', 'confirmed', 'confirmed', 'confirmed']);
  const told = mailTo(SANTI, from).pop();
  assert.equal(told.subject, 'Understood: your CTTC volunteer nights are updated');
  assert.match(told.body, /Understood - we have updated the system with the following confirmed nights:\n\nWed, Dec 16: [^\n]*\nMon, Dec 21: [^\n]*\nMon, Dec 28: [^\n]*\n\nThat is 3 nights[\s\S]*LEFT OUT, AS YOU ASKED\n\nMon, Dec 14: /);
  assert.match(page(Object.assign({ import: 'fixsave', batch: batchId }, keep)), /cannot be corrected any more/, 'a second tap changes nothing');
  assert.match(page({ import: 'fixsave', batch: batchId }), /No nights were ticked/);
  activeEmail = '';
  assert.equal(held, 0);
}

// ---- A change of mind after a NO, replied to the "cancelled" email, in someone else's words ----
{
  const SANDY = 'sandy.cole@example.com';
  const nights = ['2026-12-05', '2026-12-18', '2026-12-19', '2026-12-26'];
  const signed = signUp('Sandy Cole', nights.map(date => [date, 'close']));
  assert.equal(signed.ok, true, JSON.stringify(signed));
  reply(SANDY, 'NO');
  assert.deepEqual(nights.map(date => statusOf('Sandy Cole', date, 'close')), ['released', 'released', 'released', 'released']);
  const cancelled = mailTo(SANDY).pop();
  assert.match(cancelled.body, /Changed your mind\? Reply to this email within 3 days/);
  check();
  assert.deepEqual(nights.map(date => statusOf('Sandy Cole', date, 'close')), ['released', 'released', 'released', 'released'], 'the NO is not read again');
  const from = sent.length;
  answerMail(SANDY, 'Sandy is a  YES  for all those nights except (dec 5 and dec 19).  Please correct the schedule... thanks!', cancelled.subject);
  assert.deepEqual(nights.map(date => statusOf('Sandy Cole', date, 'close')), ['released', 'confirmed', 'released', 'confirmed'], 'the rest are confirmed');
  const understood = mailTo(SANDY, from);
  assert.equal(understood.length, 1);
  assert.equal(understood[0].subject, 'Understood: your CTTC volunteer nights are updated');
  assert.match(understood[0].body, /Understood - we have updated the system with the following confirmed nights:\n\nFri, Dec 18: Put tables and barriers away \(closing, 10:00 PM\)\nSat, Dec 26: Put tables and barriers away \(closing, 6:00 PM\)\n\nThat is 2 nights\./);
  assert.match(understood[0].body, /LEFT OUT, AS YOU ASKED\n\nSat, Dec 5: [^\n]*\nSat, Dec 19: /);
  check();
  assert.equal(mailTo(SANDY, from).length, 1, 'answered once');
  {
    // A second NO after the first changes nothing and is not applied again every minute.
    assert.equal(signUp('Sandy Cole', [['2026-12-23', 'close']]).ok, true);
    reply(SANDY, 'NO');
    const subject = mailTo(SANDY).pop().subject;
    answerMail(SANDY, 'No, sorry', subject);
    const logged = grids.Log.length;
    check();
    assert.equal(grids.Log.length, logged, 'nothing more to read');
    assert.equal(statusOf('Sandy Cole', '2026-12-23', 'close'), 'released');
  }
  // Only within 3 days of the NO.
  assert.equal(signUp('Sandy Cole', [['2026-12-30', 'close']]).ok, true);
  reply(SANDY, 'NO');
  const later = mailTo(SANDY).pop().subject;
  clock += 4 * 86400000;
  answerMail(SANDY, 'yes', later);
  assert.equal(statusOf('Sandy Cole', '2026-12-30', 'close'), 'released', 'too late to change your mind by email');
  clock -= 4 * 86400000;
}

// ---- The membership list's emails: a Sheet, then a Doc table ----
{
  makeBook('member-sheet-id').insertSheet('Members 2026');
  grids['Members 2026'].push(['2026 Membership', '', ''], ['Member Name', 'E-mail', 'Paid'],
    ['Lu Chen', 'lu.new@example.com', 'yes'],
    ['Tess Vale; Uma Rios', 'tess@example.com; uma@example.com', ''],
    ['Kim Pair, Lee Pair', 'only.one@example.com', ''],
    ['Nobody Known', 'nobody@example.com', ''],
    ['Sam', 'sam@example.com', ''],
    ['Una Newman', 'una@example.com', ''],
    ['Ron Tate', 'ron.member@example.com', ''],
    ['Jo Banks', '', ''],
    ['', '', '']);
  properties.MEMBER_LIST_ID = 'member-sheet-id';
  assert.throws(() => context.importMemberEmails(), /owner/, 'owner only');
  activeEmail = 'owner@example.com';
  const logged = [];
  context.console.log = line => logged.push(line);
  const emailRows = () => grids.Emails.length;
  let result = JSON.parse(JSON.stringify(context.importMemberEmails()));
  assert.deepEqual(result, { rows: 8, added: 2, alreadyOnFile: 1, kept: 2, skipped: {
    'names and emails could not be paired': 1, 'name unmatched': 1, 'name ambiguous': 1, 'no email': 1 } });
  assert.doesNotMatch(JSON.stringify(result) + logged.join('\n'), /@|Tess|Lu Chen|Nobody|Pair/, 'counts only outside the private Sheet');
  assert.deepEqual(grids.Emails.filter(line => line[0] === 'p33' || line[0] === 'p34').map(line => [line[2], line[4], line[5]]),
    [['tess@example.com', 'member-list', 'approved'], ['uma@example.com', 'member-list', 'approved']], 'a household row pairs names and emails one to one');
  assert.deepEqual(grids.Emails.filter(line => line[0] === 'p14').map(line => [line[2], line[4], line[5]]), [['lu.chen@example.com', 'owner', 'approved']], 'never over the owner\'s row');
  assert.deepEqual(grids.Emails.filter(line => line[0] === 'p27' && line[5] === 'approved').map(line => line[4]), ['seedlinks'], 'nor a SeedLinks fix');
  const report = grids.MemberEmailReport.slice(1).map(line => line.slice(1));
  assert.ok(report.some(line => line[0] === 'unmatched' && line[1] === 'Nobody Known'), 'the private report names who could not be matched');
  assert.ok(report.some(line => line[0] === 'ambiguous' && line[1] === 'Sam' && line[3] === 'Sam Kim, Sam Lee'));
  assert.ok(report.some(line => line[0] === 'unpaired' && line[1] === 'Kim Pair, Lee Pair'));
  assert.ok(report.some(line => line[0] === 'kept' && line[1] === 'Lu Chen'));
  const rows = emailRows();
  result = JSON.parse(JSON.stringify(context.importMemberEmails()));
  assert.equal(result.added, 0, 'running it again adds nothing');
  assert.equal(result.alreadyOnFile, 3);
  assert.equal(emailRows(), rows);
  docs['member-doc-id'] = [[['Notes'], ['not a member table']], [['First name', 'Last name', 'Email'],
    ['Gia', 'Rowe', 'gia@example.com'],
    ['Ivo & Jan', 'Bly', 'ivo@example.com, jan@example.com'],
    ['Zed', '', 'zed@example.com'],
    ['Xan', 'Doe', '']]];
  properties.MEMBER_LIST_ID = 'member-doc-id';
  result = JSON.parse(JSON.stringify(context.importMemberEmails()));
  assert.deepEqual(result, { rows: 4, added: 4, alreadyOnFile: 0, kept: 0, skipped: { 'no email': 1 } }, 'a Doc table works the same, with first and last name columns');
  assert.deepEqual(['p35', 'p36', 'p37', 'p26'].map(id => grids.Emails.find(line => line[0] === id && line[5] === 'approved')[2]),
    ['gia@example.com', 'ivo@example.com', 'jan@example.com', 'zed@example.com'], 'Ivo and Jan Bly share a last name; Zed is the only active Zed');
  assert.equal(JSON.parse(JSON.stringify(context.importMemberEmails())).added, 0);
  activeEmail = '';
  context.console.log = () => {};
}

// ---- The club site's copy of the page calls the app with fetch (doPost), without cookies ----
{
  const post = body => { resetLimits(); const output = context.doPost({ postData: { contents: body } }); assert.equal(output.type, 'application/json'); return JSON.parse(output.getContent()); };
  const viaPost = post(JSON.stringify({ fn: 'staffBoard', args: [] }));
  assert.deepEqual(viaPost, board(), 'the same calendar as google.script.run');
  assert.deepEqual(post(JSON.stringify({ fn: 'findPlayers', args: ['ada'] })), run('findPlayers', 'ada'));
  ['setup', 'importSeedSheet', 'sweep', 'checkReplies', 'checkRepliesWatch', 'doGet', 'importMemberEmails', 'clubFix_', 'constructor', '__proto__', 'toString'].forEach(fn => {
    assert.deepEqual(post(JSON.stringify({ fn, args: [] })), { ok: false, message: 'Unknown request.' }, fn + ' cannot be called from the site');
  });
  assert.deepEqual(post('not json'), { ok: false, message: 'Something went wrong. Please try again.' });
  assert.deepEqual(post(''), { ok: false, message: 'Unknown request.' });
  assert.deepEqual(post('x'.repeat(100001)), { ok: false, message: 'Unknown request.' }, 'an oversized request is refused');
  assert.deepEqual(JSON.parse(context.doPost(undefined).getContent()), { ok: false, message: 'Unknown request.' });
}

// ---- One built calendar is shared by every visitor until a sign-up changes or the clock would change it ----
{
  const was = clock;
  const realRows = context.rows_;
  let reads = 0;
  context.rows_ = name => { if (name === 'Signups') reads += 1; return realRows(name); };
  const load = () => { Object.keys(cache).filter(key => key.startsWith('rate:')).forEach(key => { delete cache[key]; }); return run('staffBoard'); };
  clock = pacificAt('2026-10-21', '10:00');
  delete cache['board-gen'];
  const first = load();
  assert.equal(reads, 1);
  assert.deepEqual(load(), first, 'the next visitor gets the same calendar');
  assert.equal(reads, 1, 'without reading the Sheet again');
  assert.equal(cacheSeconds['board:' + cache['board-gen']], 600, 'kept for at most ten minutes');
  const viaPage = JSON.parse(/var INITIAL = (.*);\n/.exec(context.doGet().getContent())[1]).staffBoard;
  assert.deepEqual(viaPage, first, 'Google\'s copy of the page comes with the same calendar');
  assert.equal(reads, 1);

  // A sign-up (any write to Signups goes through save_) shows on the very next load.
  const date = '2026-12-02';
  Object.keys(cache).filter(key => key.startsWith('rate:')).forEach(key => { delete cache[key]; });
  const result = run('signUp', { playerId: idOf('Ada Park'), email: emailOf('Ada Park'), picks: [{ date, position: 'close', finalize: false }] });
  assert.equal(result.ok, true, result.message);
  const after = load();
  assert.equal(reads >= 2, true, 'the write started a new calendar');
  const slots = night => after.nights.find(entry => entry.date === night).slots.close;
  assert.equal(slots(date).some(slot => slot.pending && /^Ada/.test(slot.name)), true, 'the new pick is on it at once');

  // A write landing while a load reads the Sheet: that load's copy is never served afterwards.
  context.boardChanged_();
  const counted = reads;
  context.rows_ = name => { const rows = realRows(name); if (name === 'Signups') { reads += 1; context.boardChanged_(); } return rows; };
  load();
  context.rows_ = name => { if (name === 'Signups') reads += 1; return realRows(name); };
  load();
  assert.equal(reads, counted + 2, 'the copy made from rows read before the write is filed where nobody looks');

  // When the clock alone changes the calendar, the copy lapses first.
  const lapse = (at, signups = []) => { clock = at; return (context.boardLapse_(signups, at) - at) / 60000; };
  assert.equal(lapse(pacificAt('2026-10-21', '17:30')), 30, 'Wednesday\'s sign-ups close an hour before 7 PM (from 6:01 PM, read to the minute)');
  assert.equal(lapse(pacificAt('2026-10-21', '18:30')), 329, 'after the cutoff: midnight');
  assert.equal(lapse(pacificAt('2026-10-20', '23:00')), 59, 'a Tuesday: midnight, when today moves on');
  assert.equal(lapse(pacificAt('2026-10-24', '13:00')), 60, 'Saturday opens at 3 PM: sign-ups close from 2:01 PM');
  const at = pacificAt('2026-10-21', '10:00');
  assert.equal(lapse(at, [{ status: 'pending', expires_at: String(at + 90000) }, { status: 'confirmed', expires_at: String(at + 30000) },
    { status: 'pending', expires_at: String(at - 1000) }]), 1.5, 'a pending pick\'s deadline, not a confirmed or already lapsed one');
  clock = pacificAt('2026-10-21', '17:55');
  delete cache['board-gen'];
  load();
  assert.equal(cacheSeconds['board:' + cache['board-gen']], 300, 'kept only until the cutoff');
  clock = pacificAt('2026-10-21', '18:00');
  delete cache['board-gen'];
  load();
  assert.equal(cache['board:' + cache['board-gen']], undefined, 'not kept at all in the last minute before it');

  context.rows_ = realRows;
  signupRows().filter(row => cell('Signups', row, 'date') === date && cell('Signups', row, 'player_id') === idOf('Ada Park')).forEach(row => { row[column('Signups', 'status')] = 'dropped'; });
  delete cache['board-gen'];
  clock = was;
}

// ---- A failing step of the minute check: logged at once, emailed to the club after 30 minutes without a break, and a
// follow-up email when it works again ----
{
  const real = context.checkDecisions_;
  let down = true;
  context.checkDecisions_ = () => {
    // Apps Script's errors read "Exception: ...".
    if (down) throw Object.assign(new Error('Service Spreadsheets failed while accessing document with id x'), { name: 'Exception' });
    return real();
  };
  const from = sent.length;
  const club = () => mailTo('owner@example.com', from);
  const minutes = count => { for (let index = 0; index < count; index += 1) { clock += 60000; check(); } };
  check();
  minutes(20);
  down = false;
  minutes(1);
  assert.deepEqual(club(), [], 'an outage that clears by itself within 30 minutes is not emailed');
  assert.deepEqual(JSON.parse(properties.FAILING_STEPS), {}, 'and is forgotten once the step works');
  down = true;
  const since = clock + 60000;
  minutes(30);
  assert.deepEqual(club(), [], 'not yet: 29 minutes after the first failure');
  minutes(1);
  assert.deepEqual(club().map(message => message.subject), ['Action needed: the staffing app cannot apply the club\'s email decisions'], '30 minutes without a break');
  const alert = club()[0];
  assert.match(alert.body, new RegExp('^The staffing app has failed to apply the club\'s email decisions at every attempt since ' + context.momentLabel_(since) + '\\. It retries at least every hour, and whenever a text or an email reply comes in\\.'));
  assert.match(alert.body, /Approvals and declines entered in the Emails tab are not being applied\./, 'what is affected');
  assert.match(alert.body, /\n\nError: Exception: Service Spreadsheets failed while accessing document with id x/);
  assert.match(alert.body, /WHAT TO DO\n\n1\. Check https:\/\/www\.google\.com\/appsstatus\/dashboard\/ for a Google Sheets or Gmail outage\. If Google lists one, no action is needed: the app resumes by itself when Google recovers\.\n2\. If Google lists no outage, forward this email to JB\./);
  assert.match(alert.body, /The club gets a follow-up email when this step works again\.\n\nSent by the CTTC staff sign-up app to the club account\.$/, 'the club footer, not a volunteer\'s');
  assert.match(alert.htmlBody, /<ol[^>]*><li[^>]*>Check <a href="https:\/\/www\.google\.com\/appsstatus\/dashboard\/">/);
  minutes(8 * 60);
  assert.equal(club().length, 1, 'one alert for one outage, however long');
  down = false;
  const back = clock + 60000;
  minutes(1);
  assert.deepEqual(club().map(message => message.subject).slice(1), ['Resolved: the staffing app can apply the club\'s email decisions again']);
  assert.match(club()[1].body, new RegExp('^The staffing app can apply the club\'s email decisions again as of ' + context.momentLabel_(back) + '\\. No action is needed\\.\\n\\nIt had failed at every attempt from ' +
    context.momentLabel_(since) + '\\. This resolves the email "Action needed: the staffing app cannot apply the club\'s email decisions"\\.'));
  minutes(5);
  assert.equal(club().length, 2, 'told once');
  club().forEach(message => assert.doesNotMatch(message.body, /\bonly\b/i, 'facts and actions, no "only"'));
  context.checkDecisions_ = real;

  // A throttled step that skipped its work says nothing about whether it works: the outage it is in stays open.
  const failing = {};
  context.step_(failing, 'read STAFF and STOP texts', 'STAFF and STOP texts are not being read.', () => { throw new Error('Gmail is down'); });
  context.step_(failing, 'read STAFF and STOP texts', 'STAFF and STOP texts are not being read.', () => false);
  assert.ok(failing['read STAFF and STOP texts'], 'skipped');
  context.step_(failing, 'read STAFF and STOP texts', 'STAFF and STOP texts are not being read.', () => {});
  assert.deepEqual(failing, {}, 'worked');
  assert.equal(context.checkOptIns_(), false, 'the STAFF and STOP check skips its work within 5 minutes of the last one');
}

// ---- Everything waiting, in one email; a newer pick replaces the person's own clashing one ----
{
  // Tapping an answer button: a new message to the club with the subject and the answer filled in, and the phone's signature.
  const tap = (message, answer, from = message.to) => {
    const links = [...message.htmlBody.matchAll(/href="(mailto:[^"]+)"/g)].map(match => new URL(match[1].replace(/&amp;/g, '&')));
    const link = links.find(url => url.searchParams.get('body') === answer);
    assert.ok(link, 'the email has a ' + answer + ' button');
    assert.equal(link.searchParams.get('subject'), 'Re: ' + message.subject, 'with the subject, so its code');
    clock += 60000;
    const at = clock;
    const id = 'e' + messageCount++;
    mailbox.push({ getId: () => id, getFrom: () => 'Someone <' + from + '>', getSubject: () => link.searchParams.get('subject'), getDate: () => new Date(at),
      getPlainBody: () => link.searchParams.get('body') + '\n\nSent from my iPhone' });
    check();
  };
  const latest = (address, pattern) => mailTo(address).filter(message => pattern.test(message.subject)).pop();
  const [A, B, C, W] = ['2026-12-12', '2026-12-19', '2026-12-26', '2026-12-16'];
  // Two sign-ups waiting: the second email lists both, numbered, with the three answers.
  const kai = emailOf('Kai Ford');
  sent.length = 0;
  assert.equal(signUp('Kai Ford', [[A, 'tables'], [B, 'tables']]).ok, true);
  const first = latest(kai, /^Please confirm/);
  assert.doesNotMatch(first.body, /ONLY THIS/, 'one sign-up waiting: the email is as before');
  assert.equal(signUp('Kai Ford', [[W, 'close']]).ok, true);
  const second = latest(kai, /^Please confirm/);
  assert.match(second.subject, /^Please confirm your CTTC volunteer night \[CTTC shift [0-9A-F]{10}\]$/);
  assert.notEqual(second.subject.slice(-12), first.subject.slice(-12), 'under a new code');
  assert.match(second.body, /Action needed: 2 things are waiting for your YES\. One reply answers them all\. Nothing changes until you reply\.\n\n1\. SIGN-UP: Confirm 2 shifts: [^\n]+Table\/barrier setup[^\n]+\n2\. SIGN-UP: Confirm 1 shift: [^\n]+Put tables and barriers away[^\n]+ \(THIS EMAIL\)\n\nReply YES: Do all 2 above\.\nReply YES to ONLY THIS: Do only #2 \(confirm that sign-up\)\. #1 stays waiting\.\nReply NO: Do not do #2: release that sign-up\. #1 stays waiting\./);
  assert.match(second.body, /Can't do some of those nights\? Reply YES except and the dates, or untick them on your nights page: https:\/\/concordtabletennisclub\.com\/\?mine=/);
  assert.match(second.body, /DETAILS OF THIS SIGN-UP: YOUR NIGHTS/);
  tap(second, 'YES');
  assert.deepEqual([statusOf('Kai Ford', A, 'tables'), statusOf('Kai Ford', B, 'tables'), statusOf('Kai Ford', W, 'close')], ['confirmed', 'confirmed', 'confirmed'], 'one YES did both');
  assert.equal(grids.Log.filter(line => line[2] === 'reply:bundle:yes').pop()[5], 'listed 2, done 2');
  // YES to ONLY THIS does that sign-up; its confirmation lists what still waits, and a YES to it does that.
  const lu = emailOf('Lu Chen');
  assert.equal(signUp('Lu Chen', [[A, 'close']]).ok, true);
  assert.equal(signUp('Lu Chen', [[B, 'close']]).ok, true);
  tap(latest(lu, /^Please confirm/), 'YES to ONLY THIS');
  assert.deepEqual([statusOf('Lu Chen', A, 'close'), statusOf('Lu Chen', B, 'close')], ['pending', 'confirmed']);
  const thanks = latest(lu, /^You are on the CTTC staff schedule/);
  assert.match(thanks.subject, /^You are on the CTTC staff schedule \[CTTC shift [0-9A-F]{10}\]$/);
  assert.match(thanks.body, /Still waiting for your YES: one thing, below\. Nothing changes until you reply\.\n\n1\. SIGN-UP: Confirm 1 shift: [^\n]+\n\nReply YES: Do #1 \(confirm that sign-up\)\./);
  assert.doesNotMatch(thanks.body, /ONLY THIS|Reply NO/);
  answerMail(lu, 'Yes, but only Saturday', thanks.subject);
  assert.equal(statusOf('Lu Chen', A, 'close'), 'pending', 'an unclear yes to a list changes nothing');
  answerMail(lu, 'YES', thanks.subject);
  assert.equal(statusOf('Lu Chen', A, 'close'), 'confirmed');
  // YES except leaves dates out of every sign-up listed.
  const jo = emailOf('Jo Banks');
  assert.equal(signUp('Jo Banks', [[A, 'close'], [B, 'close']]).ok, true);
  assert.equal(signUp('Jo Banks', [[C, 'close']]).ok, true);
  answerMail(jo, 'YES except Dec 19', latest(jo, /^Please confirm/).subject);
  assert.deepEqual([statusOf('Jo Banks', A, 'close'), statusOf('Jo Banks', B, 'close'), statusOf('Jo Banks', C, 'close')], ['confirmed', 'released', 'confirmed']);
  // A drop asked from the calendar and a new sign-up: one reply does both.
  const joC = signupRows().find(line => cell('Signups', line, 'email') === jo && cell('Signups', line, 'date') === C);
  assert.equal(run('requestDrop', cell('Signups', joC, 'signup_id')).ok, true);
  assert.doesNotMatch(latest(jo, /^Drop your CTTC shift/).body, /ONLY THIS/, 'one thing waiting: the drop email is as before');
  clock += 60000;
  assert.equal(signUp('Jo Banks', [[W, 'close']]).ok, true);
  const both = latest(jo, /^Please confirm/);
  assert.match(both.body, /1\. SIGN-UP: Confirm 1 shift: [^\n]+\n2\. DROP: Drop Put tables and barriers away[^\n]+Saturday, December 26, 2026\./);
  tap(both, 'YES');
  assert.deepEqual([statusOf('Jo Banks', W, 'close'), statusOf('Jo Banks', C, 'close')], ['confirmed', 'dropped']);
  assert.ok(mailTo('owner@example.com').some(message => /^Staffing: Jo Banks dropped /.test(message.subject)), 'the club hears of the drop as always');

  // A pick that clashes with her own confirmed one that night replaces it on YES, shown as a change.
  sent.length = 0;
  assert.equal(signUp('Kai Ford', [[A, 'money']]).ok, true);
  const swap = latest(kai, /^Please confirm/);
  assert.match(swap.body, /CHANGES TO YOUR EARLIER SIGN-UP\n\n[^\n]+: Table\/barrier setup, confirmed \(replaced\) → Money collector \(Front Desk\)\n\nYour YES makes this change\. Until then your earlier pick stays as it is, and both are held\./);
  assert.match(swap.htmlBody, /<del style="color:#8a3b2b;">Table\/barrier setup, confirmed<\/del> → <ins style="color:#1f6b3a;font-weight:700;text-decoration:none;">Money collector \(Front Desk\)<\/ins>/, 'as the desk shows a change');
  assert.equal(statusOf('Kai Ford', A, 'tables'), 'confirmed', 'nothing changes before the YES');
  reply(kai, 'YES');
  assert.deepEqual([statusOf('Kai Ford', A, 'money'), statusOf('Kai Ford', A, 'tables')], ['confirmed', 'dropped'], 'the YES makes the change');
  assert.ok(mailTo('owner@example.com').some(message => /^Staffing: Kai Ford dropped Table\/barrier setup/.test(message.subject)), 'and the club is told, as for a drop');
  // A replaced pick stops counting in its own, older email.
  assert.equal(signUp('Lu Chen', [[W, 'tables'], [C, 'tables']]).ok, true);
  const older = latest(lu, /^Please confirm/);
  assert.equal(signUp('Lu Chen', [[W, 'money']]).ok, true);
  const newer = latest(lu, /^Please confirm/);
  assert.match(newer.body, /CHANGE: Change [^\n]+Table\/barrier setup, waiting to confirm \(replaced\) → Money collector \(Front Desk\)/, 'the list shows the change too');
  answerMail(lu, 'YES', older.subject);
  assert.deepEqual([statusOf('Lu Chen', C, 'tables'), statusOf('Lu Chen', W, 'tables')], ['confirmed', 'pending'], 'its other night is confirmed; the replaced one waits on the newer sign-up');
  assert.match(latest(lu, /^You are on the CTTC staff schedule/).body, /WAITING ON YOUR NEWER SIGN-UP\n\nYour newer sign-up replaces this one, so it was not confirmed here\./);
  tap(newer, 'YES to ONLY THIS');
  assert.deepEqual([statusOf('Lu Chen', W, 'money'), statusOf('Lu Chen', W, 'tables')], ['confirmed', 'released']);
  // What counts as YES to ONLY THIS.
  for (const [text, only] of [['YES to ONLY THIS', true], ['yes, only this one', true], ['Only this', true], ['yes just this\n\nSent from my iPhone', true], ['Only this week works', false], ['YES', false]]) {
    assert.equal(context.onlyThis_(text), only, JSON.stringify(text));
  }
  // The hourly sweep writes this app's part of the owner's daily summary to a hidden tab of the desk Sheet.
  assert.equal(signUp('Kai Ford', [[C, 'close']]).ok, true);
  const kaiC = latest(kai, /^Please confirm/).subject;
  assert.equal(signUp('Kai Ford', [[W, 'tables']]).ok, true);
  const kaiW = latest(kai, /^Please confirm/).subject;
  clock += 60000;
  context.sweep();
  const digest = grids.StaffingDigest;
  assert.ok(hidden.has('desk-sheet-id/StaffingDigest'), 'a hidden tab');
  assert.deepEqual(digest[0], ['kind', 'day', 'text']);
  const kinds = digest.slice(1).map(line => line[0]);
  assert.deepEqual([...new Set(kinds)], ['updated', 'waiting', 'several', 'day']);
  assert.ok(digest.some(line => line[0] === 'waiting' && /^\*\*Kai Ford:\*\* 1 shift to confirm \(first [^)]+Put tables and barriers away\)\. Asked \d+ min ago; released .+ without a YES\.$/.test(line[2])));
  assert.ok(digest.some(line => line[0] === 'several' && line[2] === 'Kai Ford has 2 things waiting at once.'), 'someone with several things waiting is flagged');
  const today = JSON.parse(digest.filter(line => line[0] === 'day').pop()[2]);
  assert.ok(today.signups >= 2 && today.confirmed >= 5 && today.lists >= 4 && today.dropped >= 2, JSON.stringify(today));
  assert.doesNotMatch(JSON.stringify(digest), /@/, 'names only, never an address');
  answerMail(kai, 'NO', kaiW);
  answerMail(kai, 'NO', kaiC);
  // Tidy up, so later checks see the calendar as before.
  for (const [name, date, position] of [['Kai Ford', A, 'money'], ['Kai Ford', B, 'tables'], ['Kai Ford', W, 'close'], ['Lu Chen', A, 'close'], ['Lu Chen', B, 'close'], ['Lu Chen', W, 'money'], ['Lu Chen', C, 'tables'], ['Jo Banks', A, 'close'], ['Jo Banks', W, 'close']]) {
    const line = signupRows().filter(row => cell('Signups', row, 'player_id') === idOf(name) && cell('Signups', row, 'date') === date && cell('Signups', row, 'position') === position).pop();
    line[column('Signups', 'status')] = 'dropped';
  }
  context.sweep();
  assert.equal(grids.Bundles.length, 1, 'lists with nothing left waiting are dropped');
}

// ---- The Friday and Saturday special: the first 2 to open and the first 2 to close play free (Saturday November 28) ----
{
  const SAT = '2026-11-28';
  const before = sent.length;
  const last = (name, pattern) => mailTo(emailOf(name), before).filter(message => pattern.test(message.subject)).pop();
  const lineOf = (name, position) => signupRows().filter(row => cell('Signups', row, 'player_id') === idOf(name) && cell('Signups', row, 'date') === SAT && cell('Signups', row, 'position') === position).pop();
  assert.equal(context.perkNight_('2026-11-27').fee, 5, 'Fridays from November 13');
  assert.equal(context.perkNight_('2026-11-13').fee, 5);
  assert.equal(context.perkNight_('2026-12-31'), null, 'December 31 is a Thursday');
  assert.equal(context.perkNight_('2026-12-26').fee, 5);
  // Christmas Day is free for everyone: no free spots to earn, and the same night as the desk's $0 night.
  const deskFees = {};
  vm.runInNewContext(fs.readFileSync(__dirname + '/../apps-script/NightFees.js', 'utf8'), deskFees);
  assert.deepEqual(JSON.parse(JSON.stringify(context.FREE_FOR_ALL)), JSON.parse(JSON.stringify(deskFees.SPECIAL_NIGHTS.filter(entry => entry.fee === 0).map(entry => ({ date: entry.from, icon: entry.icon, greeting: entry.greeting })))), 'the desk\'s free nights');
  assert.deepEqual(JSON.parse(JSON.stringify(context.PERK_NIGHTS)), JSON.parse(JSON.stringify(deskFees.SPECIAL_NIGHTS.filter(entry => entry.fee))), 'the desk\'s $5 nights');
  assert.equal(context.perkNight_('2026-12-25'), null);
  // The site's notes about a special go away the day after its last night (data-until).
  const goneAfter = [...deskFees.SPECIAL_NIGHTS].map(entry => new Date(Date.parse(entry.to + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10)).sort();
  for (const sitePage of ['index.html', 'firstvisit.html']) {
    const untils = [...new Set([...fs.readFileSync(__dirname + '/../' + sitePage, 'utf8').matchAll(/data-until="([^"]+)"/g)].map(match => match[1]))].sort();
    assert.deepEqual(untils, goneAfter, sitePage + ' says the special for as long as it runs');
  }
  assert.deepEqual(JSON.parse(JSON.stringify(board().freeForAll)), [{ icon: '🎄', day: 'Fri, Dec 25' }]);
  assert.equal(context.freeReminder_([{ date: '2026-12-25', player_id: 'x', position: 'desk' }], [], clock).callout, '🎄 **Merry Christmas! Everyone plays free tomorrow.**');
  assert.equal(context.perkNight_('2026-11-07'), null, 'not before November 13');
  assert.equal(context.perkNight_('2027-01-02'), null, 'not after December 31');
  assert.equal(context.perkNight_('2026-11-23'), null, 'Mondays are ordinary');
  assert.deepEqual(board().perk, { from: '2026-11-13', to: '2026-12-31', fee: 5, spots: 2 }, 'the page explains the special while it runs');
  assert.equal(night('2026-11-30').free, null, 'an ordinary night has no free spots');
  assert.deepEqual(night(SAT).free, { fee: 5, spots: 2, open: { left: 2, people: [] }, close: { left: 2, people: [] } });

  // Ada opens and closes, and confirms: she plays free as an opener. One free night per person, so her closing spot passes on.
  signAndConfirm('Ada Park', [[SAT, 'tables'], [SAT, 'close']]);
  let told = last('Ada Park', /^You are on the CTTC staff schedule/);
  assert.match(told.body, /🎁 You play free: Sat, Nov 28 \(one of the first 2 to open\)\. Nothing to do: the desk sees it\./);
  assert.ok(cell('Signups', lineOf('Ada Park', 'tables'), 'free_night'), 'the opening pick is marked: she was told');
  assert.equal(cell('Signups', lineOf('Ada Park', 'close'), 'free_night'), '', 'the closing pick earned nothing');
  // Ivy holds the second opening spot while he has not confirmed; Eve is third.
  assert.equal(signUp('Ivy Wong', [[SAT, 'tables']]).ok, true);
  assert.match(last('Ivy Wong', /^Please confirm/).body, /🎁 You hold a free spot: Sat, Nov 28 \(one of the first 2 to open\)\. It is yours once you reply YES\. If you don't confirm in time, it passes to the next volunteer\./);
  clock += 60000;
  assert.equal(signUp('Eve Stone', [[SAT, 'tables']]).ok, true);
  assert.match(last('Eve Stone', /^Please confirm/).body, /Friday and Saturday special: on Sat, Nov 28 everyone pays \$5\. The free spots \(the first 2 to open and the first 2 to close, passing over Zeffy play pass holders\) are already held\. If one opens up, the next volunteer in sign-up order plays free and we email them\./);
  assert.doesNotMatch(last('Eve Stone', /^Please confirm/).body, /🎁/);
  // Closers: Ada is already free, so the two closing spots go to Fay and Gus; Hal is third.
  signAndConfirm('Fay Moss', [[SAT, 'close']]);
  signAndConfirm('Gus Hale', [[SAT, 'lockup']]);
  signAndConfirm('Hal Reed', [[SAT, 'close']]);
  assert.match(last('Fay Moss', /^You are on/).body, /🎁 You play free: Sat, Nov 28 \(one of the first 2 to close\)/);
  assert.match(last('Gus Hale', /^You are on/).body, /one of the first 2 to close/);
  assert.doesNotMatch(last('Hal Reed', /^You are on/).body, /🎁/);
  let free = night(SAT).free;
  assert.deepEqual(free.open, { left: 0, people: [{ name: 'Ada', pending: false }, { name: 'Ivy', pending: true }] }, 'a waiting holder keeps the spot');
  assert.deepEqual(free.close, { left: 0, people: [{ name: 'Fay', pending: false }, { name: 'Gus', pending: false }] });
  const slots = night(SAT).slots;
  assert.deepEqual(slots.tables.map(slot => [slot.name, !!slot.free]), [['Ada', true], ['Ivy', true], ['Eve', false]], 'chips say who plays free');
  assert.deepEqual(slots.close.map(slot => [slot.name, !!slot.free]), [['Ada', false], ['Fay', true], ['Hal', false]]);
  assert.ok(!JSON.stringify(night(SAT)).includes('signupId'), 'no sign-up ids leak for waiting picks');
  // Eve confirms before Ivy: sign-up order, not confirmation order, decides. She is told the spots are taken.
  reply(emailOf('Eve Stone'), 'YES');
  assert.doesNotMatch(last('Eve Stone', /^You are on/).body, /🎁/);
  reply(emailOf('Ivy Wong'), 'YES');
  assert.match(last('Ivy Wong', /^You are on/).body, /🎁 You play free: Sat, Nov 28 \(one of the first 2 to open\)/);
  // The desk's copy of the rule says the same (apps-script/Volunteers.js has the same freeSpots_, word for word).
  const people = JSON.parse(JSON.stringify(context.freeSpots_(context.rows_('Signups').filter(entry => entry.date === SAT), clock).map(spot => [spot.key, spot.part, spot.confirmed])));
  assert.deepEqual(people, [['p:' + idOf('Ada Park'), 'open', true], ['p:' + idOf('Ivy Wong'), 'open', true], ['p:' + idOf('Fay Moss'), 'close', true], ['p:' + idOf('Gus Hale'), 'close', true]]);
  // My nights marks the free night.
  const ada = /\?mine=([0-9A-F]{20})/.exec(told.body)[1];
  resetLimits();
  const mine = run('myNights', ada).nights.find(entry => entry.date === SAT);
  assert.deepEqual(mine.shifts.map(shift => shift.free), ['yes', ''], 'the opening shift plays free, the closing one is not why');

  // Ivy drops: the spot passes to Eve, who is emailed once.
  const count = sent.length;
  lineOf('Ivy Wong', 'tables')[column('Signups', 'status')] = 'dropped';
  context.sweep();
  const news = mailTo(emailOf('Eve Stone'), count).filter(message => /^Good news/.test(message.subject));
  assert.equal(news.length, 1);
  assert.equal(news[0].subject, 'Good news: you play free at CTTC on Sat, Nov 28');
  assert.match(news[0].body, /🎁 You play free on Saturday, November 28, 2026\. A free spot opened up, and you are now one of the first 2 to open that night\./);
  assert.match(news[0].body, /Everyone else pays \$5 that night\./);
  assert.ok(cell('Signups', lineOf('Eve Stone', 'tables'), 'free_night'));
  context.sweep();
  assert.equal(mailTo(emailOf('Eve Stone'), count).filter(message => /^Good news/.test(message.subject)).length, 1, 'told once');
  assert.equal(sent.slice(count).filter(message => /^Good news/.test(message.subject)).length, 1, 'nobody else moved up');
  assert.deepEqual(night(SAT).free.open.people.map(person => person.name), ['Ada', 'Eve']);
  // Told means kept: a sign-up with an earlier time (a late YES re-holding an old pick, say) never moves Eve down.
  const rows = context.rows_('Signups').filter(entry => entry.date === SAT);
  rows.push({ signup_id: 'zz', date: SAT, position: 'money', player_id: 'p99', status: 'confirmed', created_at: '2026-01-01T00:00:00.000Z' });
  assert.deepEqual(JSON.parse(JSON.stringify(context.freeSpots_(rows, clock).filter(spot => spot.part === 'open').map(spot => spot.key))), ['p:' + idOf('Ada Park'), 'p:' + idOf('Eve Stone')]);

  // The day-before reminder says who plays free, and what everyone else pays.
  const remindedFrom = sent.length;
  const was = clock;
  clock = pacificAt('2026-11-27', '09:30');
  context.remind_(context.rows_('Signups').filter(entry => entry.date === SAT), context.rows_('Emails'), clock);
  clock = was;
  assert.match(mailTo(emailOf('Eve Stone'), remindedFrom)[0].body, /🎁 You play free tomorrow: you are one of the first 2 to open\. Nothing to do: the desk sees it\./);
  assert.match(mailTo(emailOf('Hal Reed'), remindedFrom)[0].body, /Friday and Saturday special: everyone pays \$5 tomorrow\./);

  // A Zeffy pass holder is passed over: the next volunteer who pays takes the free spot (the desk's FreeNightPasses tab).
  const SUN = '2026-12-19';
  const passCount = sent.length;
  signAndConfirm('Max Gold', [[SUN, 'close']]);
  signAndConfirm('Sal Roy', [[SUN, 'close']]);
  passGrid = [['date', 'player_id'], [SUN, idOf('Max Gold')], ['2026-11-28', 'someone-else']];
  delete cache['free-passes'];
  context.passHolders_ = null;
  assert.deepEqual(night(SUN).free.close.people.map(person => person.name), ['Sal'], 'Max holds a pass: the free spot passes to Sal');
  assert.deepEqual(night(SUN).slots.close.map(slot => [slot.name, !!slot.free]), [['Max', false], ['Sal', true]]);
  signAndConfirm('Ivy Wong', [[SUN, 'close']]);
  assert.match(mailTo(emailOf('Ivy Wong'), passCount).pop().body, /🎁 You play free: Sat, Dec 19 \(one of the first 2 to close\)/, 'the second closing spot, Max passed over');
  context.passHolders_ = null;
  assert.equal(JSON.parse(cache['free-passes'])[SUN][idOf('Max Gold')], true, 'kept for ten minutes, so the desk Sheet is not read each time');
  const maxTold = mailTo(emailOf('Max Gold'), passCount).filter(message => /^You are on/.test(message.subject)).pop().body;
  // Max confirmed before the tab named him, so his confirmation spoke of the special; once it does, nothing more is said.
  assert.equal(context.freeLines_([context.rows_('Signups').find(entry => entry.date === SUN && entry.player_id === idOf('Max Gold'))], context.rows_('Signups'), clock, true).lines.length, 0,
    'a pass holder is told nothing about the special');
  assert.equal(context.freeReminder_(context.rows_('Signups').filter(entry => entry.date === SUN && entry.player_id === idOf('Max Gold')), context.rows_('Signups'), clock), null);
  assert.ok(maxTold);
  passGrid = null;
  delete cache['free-passes'];
  context.passHolders_ = null;
  signupRows().filter(row => cell('Signups', row, 'date') === SUN).forEach(row => { row[column('Signups', 'status')] = 'dropped'; });

  // Tidy up, so later checks see the calendar as before.
  signupRows().filter(row => cell('Signups', row, 'date') === SAT).forEach(row => { row[column('Signups', 'status')] = 'dropped'; });
}

// ---- The desk's Volunteer Admin: the full schedule, training, and the club's changes, each person told once ----
{
  const ADMIN = 'a'.repeat(64);
  const post = body => { resetLimits(); return JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }).getContent()); };
  const admin = (action, extra = {}) => post(Object.assign({ fn: 'admin', key: ADMIN, action }, extra));
  const [W1, F1, W2, SAT] = ['2027-01-15', '2027-01-08', '2027-01-22', '2026-11-28'];
  const lineOf = (name, date, position) => signupRows().filter(row => cell('Signups', row, 'player_id') === idOf(name) && cell('Signups', row, 'date') === date && cell('Signups', row, 'position') === position).pop();
  const idFor = (name, date, position) => cell('Signups', lineOf(name, date, position), 'signup_id');

  assert.deepEqual(post({ fn: 'admin', action: 'board' }), { ok: false, message: 'Unknown request.' }, 'no key, no answer');
  assert.deepEqual(post({ fn: 'admin', key: 'f'.repeat(64), action: 'board' }), { ok: false, message: 'Unknown request.' }, 'the wake key is not the admin key');
  assert.deepEqual(post({ fn: 'admin', key: 'key', action: 'board' }), { ok: false, message: 'Unknown request.' }, 'nor is the header');

  signAndConfirm('Saul Vega', [[W1, 'money']]);
  signAndConfirm('Gus Hale', [[W1, 'close']]);
  signAndConfirm('Hal Reed', [[F1, 'close']]);
  assert.equal(signUp('Fay Moss', [[W1, 'tables']]).ok, true);

  // The board: full names, every upcoming night, the training lists.
  let view = admin('board');
  assert.equal(view.ok, true);
  const w1 = view.nights.find(night => night.date === W1);
  assert.deepEqual(w1.slots.money.map(slot => [slot.name, slot.status]), [['Saul Vega', 'confirmed']], 'full names for the club');
  assert.deepEqual(w1.slots.tables.map(slot => [slot.name, slot.status]), [['Fay Moss', 'pending']]);
  assert.ok(view.nights.every(night => night.date >= view.today), 'upcoming nights only');
  assert.equal(view.nights.find(night => night.date === SAT).free.open, 2, 'a special night says how many free spots are left');
  assert.ok(view.training.some(row => row.name === 'Saul Vega' && row.keys && row.open && row.front_desk));
  assert.ok(!view.training.some(row => row.name === 'Cal Diaz'), 'only people with some training are listed');
  assert.equal(typeof view.quota, 'number');

  // Problems: nothing changes, nobody is emailed.
  const before = JSON.stringify(grids.Signups);
  const count = sent.length;
  const saul = idFor('Saul Vega', W1, 'money');
  const gus = idFor('Gus Hale', W1, 'close');
  const fay = idFor('Fay Moss', W1, 'tables');
  const hal = idFor('Hal Reed', F1, 'close');
  let answer = admin('apply', { changes: [
    { kind: 'move', id: fay, was: { date: W1, position: 'tables' }, to: { date: W1, position: 'desk' } },
    { kind: 'move', id: gus, was: { date: W1, position: 'close' }, to: { date: W1, position: 'lockup' } },
    { kind: 'remove', id: hal, was: { date: W2, position: 'close' } }] });
  assert.equal(answer.ok, false);
  assert.deepEqual(answer.problems.map(problem => problem.index), [0, 2]);
  assert.match(answer.problems[0].reason, /Desk organizer is full on Fri, Jan 15\./);
  assert.match(answer.problems[1].reason, /changed since the page loaded/);
  assert.equal(JSON.stringify(grids.Signups), before, 'all or nothing');
  assert.equal(sent.length, count);
  answer = admin('apply', { changes: [{ kind: 'move', id: hal, was: { date: F1, position: 'close' }, to: { date: F1, position: 'lockup' } }] });
  assert.equal(answer.ok, true, 'Hal has key access');
  assert.equal(admin('apply', { preview: true, changes: [{ kind: 'training', playerId: idOf('Cal Diaz'), skill: 'keys', value: false }] }).problems[0].reason, 'Cal Diaz does not have key access training.');

  // Preview: the emails each person would get, and still nothing changed.
  const bucket = [
    { kind: 'training', playerId: idOf('Cal Diaz'), skill: 'keys', value: true },
    { kind: 'move', id: saul, was: { date: W1, position: 'money' }, to: { date: W2, position: 'money' } },
    { kind: 'remove', id: gus, was: { date: W1, position: 'close' } },
    { kind: 'remove', id: fay, was: { date: W1, position: 'tables' } },
    // Cal's new key access lets him lock up in the same bucket.
    { kind: 'move', id: hal, was: { date: F1, position: 'lockup' }, to: { date: SAT, position: 'tables' } }];
  const signupsNow = JSON.stringify(grids.Signups);
  const sentNow = sent.length;
  answer = admin('apply', { preview: true, changes: bucket, note: 'The gym needs the early crew that week.' });
  assert.equal(answer.ok, true, JSON.stringify(answer));
  assert.equal(answer.changes, 5);
  assert.deepEqual(answer.emails.map(email => email.name).sort(), ['Fay Moss', 'Gus Hale', 'Hal Reed', 'Saul Vega']);
  assert.ok(answer.emails.every(email => /@/.test(email.to) && email.to.includes('•')), 'masked addresses only');
  const saulMail = answer.emails.find(email => email.name === 'Saul Vega');
  assert.equal(saulMail.subject, 'The club changed your CTTC volunteer shift');
  assert.match(saulMail.text, /Moved: Fri, Jan 15: Money collector \(Front Desk\) \(opening, 7:00 PM\) \(replaced\) to Fri, Jan 22: Money collector \(Front Desk\) \(opening, 7:00 PM\)/);
  assert.match(saulMail.text, /MESSAGE FROM THE CLUB\n\nThe gym needs the early crew that week\./);
  assert.match(answer.emails.find(email => email.name === 'Gus Hale').text, /Removed: Fri, Jan 15: Put tables and barriers away \(closing, 10:00 PM\): you are off this shift/);
  assert.match(answer.emails.find(email => email.name === 'Gus Hale').text, /You have no upcoming shifts/);
  assert.match(answer.emails.find(email => email.name === 'Hal Reed').text, /🎁 You play free: Sat, Nov 28 \(one of the first 2 to open\)/, 'moved into a free spot');
  assert.equal(JSON.stringify(grids.Signups), signupsNow, 'a preview changes nothing');
  assert.equal(sent.length, sentNow, 'and sends nothing');

  // Too few emails left today: refused before anything changes.
  quota = 12;
  answer = admin('apply', { changes: bucket });
  assert.equal(answer.ok, false);
  assert.match(answer.message, /Not enough emails left today to tell the 4 people affected/);
  assert.equal(JSON.stringify(grids.Signups), signupsNow);
  quota = 100;

  // Submit: saved, recorded, and each person emailed once.
  answer = admin('apply', { changes: bucket, note: 'The gym needs the early crew that week.' });
  assert.equal(answer.ok, true, JSON.stringify(answer));
  assert.deepEqual([answer.changes, answer.emailed, answer.people], [5, 4, 4]);
  assert.equal(cell('Signups', lineOf('Saul Vega', W2, 'money'), 'status'), 'confirmed', 'a move keeps the status');
  assert.equal(cell('Signups', lineOf('Gus Hale', W1, 'close'), 'status'), 'cancelled');
  assert.equal(cell('Signups', lineOf('Gus Hale', W1, 'close'), 'cancelled_by'), 'club');
  assert.ok(cell('Signups', lineOf('Hal Reed', SAT, 'tables'), 'free_night'), 'told he plays free, so he keeps his place');
  const fayBatch = grids.Batches.slice(1).find(row => cell('Batches', row, 'batch_id') === cell('Signups', lineOf('Fay Moss', W1, 'tables'), 'batch_id'));
  assert.deepEqual([cell('Batches', fayBatch, 'status'), cell('Batches', fayBatch, 'emailed'), cell('Batches', fayBatch, 'answer')], ['released', 'released', 'club'],
    'a waiting sign-up with nothing left is closed quietly: no "cancelled as you asked" email');
  const calRow = grids.Training.slice(1).find(row => cell('Training', row, 'player_id') === idOf('Cal Diaz'));
  assert.equal(calRow ? cell('Training', calRow, 'keys') : '', 'yes');
  assert.equal(grids.AdminChanges.length - 1, 6, 'Hal\'s earlier move, then these five');
  const changesTab = grids.AdminChanges.slice(-5);
  assert.equal(new Set(changesTab.map(row => cell('AdminChanges', row, 'change_id'))).size, 1, 'one submission, one change_id');
  assert.deepEqual(changesTab.map(row => [cell('AdminChanges', row, 'kind'), cell('AdminChanges', row, 'emailed')]).sort(),
    [['move', 'yes'], ['move', 'yes'], ['remove', 'yes'], ['remove', 'yes'], ['training', '-']]);
  const told = sent.slice(sentNow).filter(message => /^The club changed your CTTC volunteer/.test(message.subject));
  assert.deepEqual(told.map(message => message.to).sort(), ['fay.moss@example.com', 'gus.hale@example.com', 'hal.reed@example.com', 'saul.vega@example.com']);
  assert.match(told.find(message => message.to === 'saul.vega@example.com').htmlBody, /<del[^>]*>Fri, Jan 15: Money collector \(Front Desk\) \(opening, 7:00 PM\)<\/del> to <ins[^>]*>Fri, Jan 22: Money collector/, 'the change shown struck through and in bold');
  assert.equal(sent.slice(sentNow).filter(message => /cancelled/.test(message.subject)).length, 0);
  // The board shows it, with the record of what changed.
  view = admin('board');
  assert.deepEqual(view.nights.find(night => night.date === W1).slots.close, []);
  assert.equal(view.recent.length, 6);
  assert.match(view.recent.map(row => row.before + ' > ' + row.after).join('\n'), /Fri, Jan 15: Put tables and barriers away \(closing, 10:00 PM\) > removed/);
  assert.ok(view.training.some(row => row.name === 'Cal Diaz' && row.keys && !row.open));
  // The same bucket again: everything has changed since, so nothing happens.
  assert.equal(admin('apply', { changes: bucket }).ok, false);

  // Training for a player the desk is adding in the same submission, and taking training away.
  answer = admin('apply', { changes: [{ kind: 'training', playerId: 'player-new-1', skill: 'front_desk', value: true }, { kind: 'training', playerId: idOf('Cal Diaz'), skill: 'keys', value: false }],
    newPlayers: [{ playerId: 'player-new-1', name: 'Nia Newcomb' }] });
  assert.equal(answer.ok, true, JSON.stringify(answer));
  const nia = grids.Training.slice(1).find(row => cell('Training', row, 'player_id') === 'player-new-1');
  assert.deepEqual([cell('Training', nia, 'name'), cell('Training', nia, 'front_desk'), cell('Training', nia, 'keys')], ['Nia Newcomb', 'yes', 'no']);
  assert.equal(cell('Training', calRow, 'keys'), 'no');
  assert.equal(admin('apply', { changes: [{ kind: 'training', playerId: 'player-unknown', skill: 'keys', value: true }] }).problems[0].reason, 'That player is not on the desk\'s active player list.');
  assert.match(admin('apply', { changes: new Array(61).fill({ kind: 'remove', id: 'x' }) }).message, /at most 60/);
  assert.match(admin('apply', { changes: [{ kind: 'training', playerId: idOf('Cal Diaz'), skill: 'open', value: true }], note: 'x'.repeat(501) }).message, /too long/);

  // The club adds someone itself (the normal sign-up not working): confirmed at once, and emailed like any other change.
  const approvedOf = name => grids.Emails.slice(1).some(row => row[0] === idOf(name) && row[5] === 'approved');
  const lone = PLAYERS.map(player => player[1]).find(name => NO_EMAIL.includes(name) && !approvedOf(name));
  assert.ok(lone, 'a player with no email on file');
  assert.ok(admin('board').withEmail.includes(idOf('Cal Diaz')) && !admin('board').withEmail.includes(idOf(lone)), 'the page knows who needs an email typed');
  const addCal = { kind: 'add', playerId: idOf('Cal Diaz'), to: { date: W2, position: 'tables' } };
  const addLone = { kind: 'add', playerId: idOf(lone), to: { date: W2, position: 'close' } };
  const untouched = JSON.stringify([grids.Signups, grids.Batches, grids.Emails]);
  answer = admin('apply', { preview: true, changes: [addCal, addLone] });
  assert.deepEqual(answer.problems, [{ index: 1, reason: lone + ' has no email on file. Type the email their confirmation should go to.' }]);
  assert.match(admin('apply', { preview: true, changes: [Object.assign({ email: 'not-an-email' }, addLone)] }).problems[0].reason, /is not an email address/);
  assert.match(admin('apply', { preview: true, changes: [Object.assign({ email: 'other@example.com' }, addCal)] }).problems[0].reason, /^Cal Diaz already has an email on file \(c•••@example\.com\)/);
  assert.match(admin('apply', { preview: true, changes: [{ kind: 'add', playerId: idOf('Cal Diaz'), to: { date: W2, position: 'lockup' } }] }).problems[0].reason, /^Cal Diaz: Lock-up needs key access training/);
  assert.match(admin('apply', { preview: true, changes: [{ kind: 'add', playerId: idOf('Saul Vega'), to: { date: W2, position: 'tables' } }] }).problems[0].reason,
    /^Saul Vega already has Money collector \(Front Desk\) on Fri, Jan 22 \(one opening position per night\)/);
  assert.equal(admin('apply', { preview: true, changes: [{ kind: 'add', playerId: 'player-unknown', to: { date: W2, position: 'tables' } }] }).problems[0].reason, 'That player is not on the desk\'s active player list.');
  // A spot is full until a removal in the same bucket frees it, wherever the removal sits in the bucket.
  const addGus = { kind: 'add', playerId: idOf('Gus Hale'), to: { date: W2, position: 'money' } };
  const saulW2 = { kind: 'remove', id: idFor('Saul Vega', W2, 'money'), was: { date: W2, position: 'money' } };
  assert.match(admin('apply', { preview: true, changes: [addGus] }).problems[0].reason, /Money collector \(Front Desk\) is full on Fri, Jan 22\./);
  answer = admin('apply', { preview: true, changes: [addGus, saulW2] });
  assert.equal(answer.ok, true, JSON.stringify(answer));
  assert.equal(answer.emails.find(email => email.name === 'Gus Hale').subject, 'The club signed you up for a CTTC volunteer shift');
  assert.equal(JSON.stringify([grids.Signups, grids.Batches, grids.Emails]), untouched, 'checks and previews change nothing');
  // Submit: Cal (email on file) and the player with none (email typed).
  const addLoneTyped = Object.assign({ email: ' Lone.Person@Example.com ' }, addLone);
  answer = admin('apply', { preview: true, changes: [addCal, addLoneTyped], note: 'The sign-up page was down.' });
  assert.equal(answer.ok, true, JSON.stringify(answer));
  const calMail = answer.emails.find(email => email.name === 'Cal Diaz');
  assert.equal(calMail.subject, 'The club signed you up for a CTTC volunteer shift');
  assert.match(calMail.text, /Added: Fri, Jan 22: Table\/barrier setup \(opening, [^)]*\): you are confirmed, no reply needed/);
  assert.match(calMail.text, /The sign-up page was down\./);
  assert.equal(answer.emails.find(email => email.name === lone).to, 'l•••@example.com', 'the typed address, masked');
  const sentAdd = sent.length;
  answer = admin('apply', { changes: [addCal, addLoneTyped], note: 'The sign-up page was down.' });
  assert.equal(answer.ok, true, JSON.stringify(answer));
  assert.deepEqual([answer.changes, answer.emailed, answer.people], [2, 2, 2]);
  assert.equal(cell('Signups', lineOf('Cal Diaz', W2, 'tables'), 'status'), 'confirmed', 'no YES asked');
  assert.equal(cell('Signups', lineOf(lone, W2, 'close'), 'email'), 'lone.person@example.com');
  const calBatch = grids.Batches.slice(1).find(row => cell('Batches', row, 'batch_id') === cell('Signups', lineOf('Cal Diaz', W2, 'tables'), 'batch_id'));
  assert.deepEqual(['status', 'emailed', 'answer', 'source'].map(name => cell('Batches', calBatch, name)), ['confirmed', 'confirmed', 'club', 'club']);
  assert.deepEqual(grids.Emails.slice(1).filter(row => row[0] === idOf(lone) && row[5] === 'approved').map(row => [row[2], row[4]]), [['lone.person@example.com', 'owner']], 'the typed email is on file now');
  const addRows = grids.AdminChanges.slice(-2);
  assert.deepEqual(addRows.map(row => [cell('AdminChanges', row, 'kind'), cell('AdminChanges', row, 'before'), cell('AdminChanges', row, 'emailed')]), [['add', 'not signed up', 'yes'], ['add', 'not signed up', 'yes']]);
  assert.match(cell('AdminChanges', addRows[1], 'after'), /confirmed by the club \(email put on file: l•••@example\.com\)/);
  assert.deepEqual(sent.slice(sentAdd).map(message => [message.to, message.subject]).sort(),
    [['cal.diaz@example.com', 'The club signed you up for a CTTC volunteer shift'], ['lone.person@example.com', 'The club signed you up for a CTTC volunteer shift']], 'one email each, and no second confirmation from the sweep');
  context.sweep_();
  assert.equal(sent.length, sentAdd + 2, 'a later sweep sends nothing more');
  assert.match(admin('apply', { preview: true, changes: [addCal] }).problems[0].reason, /^Cal Diaz already has Table\/barrier setup on Fri, Jan 22\.$/);
  view = admin('board');
  assert.deepEqual(view.nights.find(night => night.date === W2).slots.tables.map(slot => [slot.name, slot.status]), [['Cal Diaz', 'confirmed']]);
  assert.ok(view.withEmail.includes(idOf(lone)));

  // Points of contact: one per weekday, the same person every week, assigned from the desk's player list. The board lists them
  // with what volunteers are sent; a change is checked like the rest of a bucket, recorded, emails nobody, and shows on the
  // public calendar at once (first name only).
  const dayOf = date => new Date(date + 'T12:00:00Z').getUTCDay();
  assert.deepEqual(view.contacts.map(day => [day.weekday, day.label, day.name, day.details, day.publicName]), [
    [1, 'Point of contact for ALL Mondays', 'Ada Park', 'Ada Park, ada.park@example.com', 'Ada'],
    [3, 'Point of contact for ALL Wednesdays', 'Ben Ortiz', 'Ben Ortiz, ben.new@example.com', 'Ben'], // his email on file now, changed above
    [5, 'Point of contact for ALL Fridays', 'Eve Stone', 'Eve Stone, eve.stone@example.com', 'Eve'],
    [6, 'Point of contact for ALL Saturdays', '', '', '']]);
  const noEmail = PLAYERS.map(player => player[1]).find(name => NO_EMAIL.includes(name) && !approvedOf(name) && name !== lone);
  assert.ok(noEmail, 'a player with no email on file');
  const zoey = grids.Emails.slice(1).find(row => row[0] === idOf('Zoey Hart') && row[5] === 'approved');
  assert.equal(zoey[3], '9255550188', 'Zoey has a mobile on file');
  const contactsBefore = JSON.stringify([grids.Contacts, grids.AdminChanges]);
  answer = admin('apply', { preview: true, changes: [
    { kind: 'contact', weekday: 3, playerId: idOf('Ben Ortiz') },
    { kind: 'contact', weekday: 2, playerId: idOf('Cal Diaz') },
    { kind: 'contact', weekday: 6, playerId: 'player-unknown' },
    { kind: 'contact', weekday: 1, playerId: idOf('Cal Diaz') },
    { kind: 'contact', weekday: 1, playerId: idOf('Hal Reed') },
    { kind: 'contact', weekday: 6, playerId: '' }] });
  assert.deepEqual(answer.problems.map(problem => [problem.index, problem.reason]), [
    [0, 'Ben Ortiz is already the point of contact for ALL Wednesdays.'],
    [1, 'That point of contact change is not valid.'],
    [2, 'That player is not on the desk\'s active player list.'],
    [4, 'Two changes to the point of contact for ALL Mondays. Keep one.'],
    [5, 'Two changes to the point of contact for ALL Saturdays. Keep one.']], 'Tuesday is not a club night');
  const contactBucket = [{ kind: 'contact', weekday: 6, playerId: idOf('Zoey Hart') }, { kind: 'contact', weekday: 1, playerId: idOf(noEmail) },
    { kind: 'contact', weekday: 5, playerId: '' }];
  const sentContacts = sent.length;
  answer = admin('apply', { preview: true, changes: contactBucket });
  assert.equal(answer.ok, true, JSON.stringify(answer));
  assert.deepEqual(answer.emails, [], 'nobody is emailed about a point of contact');
  assert.deepEqual(answer.contacts.map(item => [item.label, item.was, item.name, item.publicName, item.details, item.warning]), [
    ['Point of contact for ALL Saturdays', '', 'Zoey Hart', 'Zoey', 'Zoey Hart, zoey.hart@example.com, (925) 555-0188', ''],
    ['Point of contact for ALL Mondays', 'Ada Park', noEmail, noEmail.split(' ')[0], noEmail, noEmail + ' has no email on file, so volunteers are sent the name only.'],
    ['Point of contact for ALL Fridays', 'Eve Stone', '', '', '', '']], 'the review shows what volunteers will see');
  assert.equal(JSON.stringify([grids.Contacts, grids.AdminChanges]), contactsBefore, 'a preview saves nothing');
  board(); // the shared public calendar, built and cached before the change
  answer = admin('apply', { changes: contactBucket });
  assert.equal(answer.ok, true, JSON.stringify(answer));
  assert.deepEqual([answer.changes, answer.emailed, answer.people], [3, 0, 0]);
  assert.equal(sent.length, sentContacts, 'and no email went out');
  assert.deepEqual(grids.Contacts.slice(1).map(row => row.slice(0, 4)), [
    ['1', 'Monday', idOf(noEmail), noEmail], ['3', 'Wednesday', 'p04', 'Ben Ortiz'], ['5', 'Friday', '', ''], ['6', 'Saturday', idOf('Zoey Hart'), 'Zoey Hart']],
    'one row per weekday; a cleared weekday keeps its row with nobody');
  assert.deepEqual(grids.AdminChanges.slice(-3).map(row => [cell('AdminChanges', row, 'kind'), cell('AdminChanges', row, 'name'), cell('AdminChanges', row, 'before'),
    cell('AdminChanges', row, 'after'), cell('AdminChanges', row, 'emailed')]), [
    ['contact', 'Zoey Hart', 'Point of contact for ALL Saturdays: none', 'Point of contact for ALL Saturdays: Zoey Hart', '-'],
    ['contact', noEmail, 'Point of contact for ALL Mondays: Ada Park', 'Point of contact for ALL Mondays: ' + noEmail, '-'],
    ['contact', 'Eve Stone', 'Point of contact for ALL Fridays: Eve Stone', 'Point of contact for ALL Fridays: none', '-']], 'who changed what, before and after');
  const open = board().nights.filter(entry => entry.status !== 'closed' && entry.status !== 'past');
  assert.ok(open.some(entry => dayOf(entry.date) === 6) && open.filter(entry => dayOf(entry.date) === 6).every(entry => entry.contact === 'Zoey'), 'the public calendar updates at once');
  assert.ok(open.filter(entry => dayOf(entry.date) === 5).every(entry => entry.contact === ''), 'a cleared weekday names nobody');
  assert.doesNotMatch(JSON.stringify(board()), /Hart|zoey\.hart|555-0188/, 'no last name, email or phone on the public calendar (the phone as written: ids are random hex and can hold 555)');
  assert.equal(admin('board').contacts.find(day => day.weekday === 6).details, 'Zoey Hart, zoey.hart@example.com, (925) 555-0188');
  // Put Monday and Friday back for the checks below.
  answer = admin('apply', { changes: [{ kind: 'contact', weekday: 1, playerId: idOf('Ada Park') }, { kind: 'contact', weekday: 5, playerId: idOf('Eve Stone') }] });
  assert.equal(answer.ok, true, JSON.stringify(answer));

  // Tidy up, so later checks see the calendar as before.
  signupRows().filter(row => [W1, F1, W2, SAT].includes(cell('Signups', row, 'date'))).forEach(row => { row[column('Signups', 'status')] = 'dropped'; });
  grids.Training.slice(1).forEach(row => { if (cell('Training', row, 'player_id') === idOf('Cal Diaz')) row[column('Training', 'keys')] = 'no'; });
}

// ---- doGet and the page ----
const served = context.doGet();
const initial = JSON.parse(/var INITIAL = (.*);\n/.exec(served.getContent())[1]);
assert.deepEqual(Object.keys(initial), ['staffBoard'], 'the calendar comes with the page');
assert.equal(context.scriptJson_({ name: '</script>' }), '{"name":"\\u003c/script>"}', 'a name cannot end the script');
const page = fs.readFileSync(__dirname + '/Index.html', 'utf8');
assert.doesNotMatch(page, /<\?/, 'the page is static: no template tags');
assert.doesNotMatch(page, /<script[^>]*\ssrc=|<link[^>]*rel="stylesheet"/i, 'the page loads nothing from elsewhere');
assert.doesNotMatch(page, /innerHTML|outerHTML|document\.write|eval\(/, 'nothing typed by a visitor is turned into markup');
assert.doesNotMatch(page, /position:\s*(fixed|sticky)|100vh|overflow(-y)?:\s*(auto|scroll)/, 'no scroll area or full-screen height of its own: it sits inline in the home page');
assert.match(page, /postMessage\('cttc-staffing-ready', '\*'\)/);
assert.match(page, /type: 'cttc-staffing-height'/);
assert.match(page, /new ResizeObserver\(postHeight\)\.observe\(document\.body\)/);
const script = /<script>([\s\S]*?)<\/script>/.exec(page)[1];
new vm.Script(script);
const called = new Set([...script.matchAll(/call\('([A-Za-z]+)'/g)].map(match => match[1]));
assert.deepEqual([...called].sort(), ['findPlayers', 'myNights', 'playerAccess', 'requestDrop', 'saveMyNights', 'signUp', 'staffBoard']);
for (const name of called) assert.ok(globals.includes(name), name + ' exists and is callable from the page');

// ---- Reading the club's full roster layout: every column becomes a position (made-up names) ----
{
  const parsed = JSON.parse(JSON.stringify(context.parseSeed_([
    ['', '', 'Open', 'Front Desk', 'Close', 'Barriers', 'Setup', 'Takedown', 'RR Admin'],
    ['', 'Monday', 'Rex', 'Ron', 'Rex', 'Lena', 'Rex', 'Ray/Pia', 'Rex'],
    ['', 'Wednesday', 'Jo', 'Ron / Sue', 'Jay', 'Lena', 'Bo', 'Eli', 'Jo'],
    ['', 'Friday', 'Rex', 'Ron', 'Bo', '', '', '', 'N/A'],
    ['', 'Saturday', 'Bo', 'Ron', 'Bo', 'Bo', 'Bo', 'Eli', 'N/A'],
    ['', '', '', '', '', '', '', '', ''],
    ['Training list', 'Keys Access', 'Open', 'Front Desk', 'Close', 'Barriers', 'Setup', 'Takedown', 'RR Admin'],
    ['Rex', 'Yes', 'Yes', 'Yes', 'Yes', 'Yes', 'Yes', 'Yes', 'Yes']
  ])));
  const on = (weekday, position) => parsed.roster.filter(entry => entry.weekday === weekday && entry.position === position).map(entry => entry.name);
  assert.equal(parsed.unknownColumns, 0, 'every roster column is known (RR Admin is read but adds nothing)');
  assert.deepEqual(on(1, 'desk'), ['Rex'], 'Open is the desk organizer; RR Admin (the same person) adds no second desk pick');
  assert.deepEqual(on(1, 'tables'), ['Lena', 'Rex'], 'Barriers and Setup are both table/barrier setup');
  assert.deepEqual(on(1, 'lockup'), ['Rex'], 'Close is the lock-up');
  assert.deepEqual(on(1, 'close'), ['Ray', 'Pia'], 'two names under Takedown both put tables away');
  assert.deepEqual([on(3, 'money'), on(3, 'tables')], [['Ron'], ['Sue', 'Lena', 'Bo']], 'two names at the Front Desk: the money collector, and a second who sets up');
  assert.deepEqual(on(6, 'tables'), ['Bo'], 'the same person under Barriers and Setup is one spot');
  assert.deepEqual(on(5, 'tables'), [], 'an empty cell adds nobody');
  // The opener may also set up (alsoWith), and lock up the same night (a closing position).
  assert.equal(context.clash_(context.position_('desk'), context.position_('tables')), false);
  assert.equal(context.clash_(context.position_('desk'), context.position_('money')), true);
  assert.equal(context.clash_(context.position_('lockup'), context.position_('close')), true, 'one closing position per person');
  assert.equal(context.clash_(context.position_('desk'), context.position_('lockup')), false, 'opening and closing are fine');
}

// ---- The owner's setup page (/dev?setup), so the club never needs the Apps Script editor ----
{
  // The imports below change the fake Sheet; it is put back afterwards so the page checks see the calendar as before.
  const saved = structuredClone({ grids, properties, cache, sent: sent.length });
  // These checks open the setup page as before the one-time import (and import more than once), as a maintainer could.
  const importedAt = context.seedImportedAt_;
  context.seedImportedAt_ = () => '';
  const deskBefore = properties.DESK_SHEET_ID;
  const memberBefore = properties.MEMBER_LIST_ID;
  delete properties.MEMBER_LIST_ID;
  const longId = 'M'.repeat(44);
  activeEmail = '';
  let html = context.doGet({ parameter: { setup: '', members: longId, desk: 'D'.repeat(44) } }).getContent();
  assert.match(html, /Not available/);
  assert.doesNotMatch(html, /Sheet|import|player/i, 'a visitor learns nothing about the club');
  assert.equal(properties.MEMBER_LIST_ID, undefined, 'a visitor sets nothing');
  activeEmail = 'someone@example.com';
  assert.match(context.doGet({ parameter: { setup: '' } }).getContent(), /Not available/, 'only the owner, not another signed-in account');
  activeEmail = 'owner@example.com';
  html = context.doGet({ parameter: { setup: '', members: longId, desk: 'D'.repeat(44), seed: 'bad id!' } }).getContent();
  assert.match(html, /Set up\. Player list: \d+ active players/);
  assert.match(html, /<base target="_top">/, 'links open in the whole window, not inside Google\'s frame');
  assert.equal(properties.MEMBER_LIST_ID, longId, 'a missing property is set from the link');
  assert.equal(properties.DESK_SHEET_ID, deskBefore, 'a property already set is never overwritten from a link');
  assert.match(html, /href="https:\/\/script\.google\.com\/macros\/s\/staffing-test\/dev\?setup&amp;import=preview"/, 'the setup page offers the preview first');
  assert.doesNotMatch(html, /import=seed/, 'and no send button until the preview');
  assert.doesNotMatch(html, /@example\.com/, 'no address on the page');
  properties.MEMBER_LIST_ID = memberBefore;
  const previewSent = sent.length;
  html = context.doGet({ parameter: { setup: '', import: 'preview' } }).getContent();
  assert.match(html, /Preview: nothing has been sent or saved/);
  assert.match(html, /All skips: /);
  assert.equal(sent.length, previewSent, 'the preview page sends nothing');
  assert.match(html, /\u2022\u2022\u2022@example\.com/);
  assert.doesNotMatch(html, /[a-z0-9._-]{2,}@example\.com/, 'only masked addresses on the preview page');
  assert.match(context.doGet({ parameter: { setup: '', import: 'sample' } }).getContent(), /Sent a test copy|no test copy to send/);
  const before = sent.length;
  html = context.doGet({ parameter: { setup: '', import: 'seed' } }).getContent();
  assert.match(html, /Sent \d+ emails: \d+ new \(\d+ nights held\) and \d+ re-sent to people still waiting for a YES/);
  const keys = signupRows().map(line => cell('Signups', line, 'seed_key')).filter(Boolean);
  assert.equal(new Set(keys).size, keys.length, 'a repeat import never holds the same night twice (it only adds nights newly in the calendar)');
  html = context.doGet({ parameter: { setup: '', import: 'seed' } }).getContent();
  const again = sent.length;
  context.doGet({ parameter: { setup: '', import: 'seed' } });
  assert.equal(sent.slice(again).filter(message => /^Please confirm/.test(message.subject)).length, 0, 'running it again at once emails nobody');
  activeEmail = '';
  Object.keys(grids).forEach(name => { grids[name].length = 0; if (saved.grids[name]) grids[name].push(...saved.grids[name]); });
  Object.keys(properties).forEach(key => delete properties[key]);
  Object.assign(properties, saved.properties);
  cache = saved.cache;
  sent.length = saved.sent;
  context.seedImportedAt_ = importedAt;
}

// ---- The page in a browser (jsdom): calendar, picks, repeat weekly, the form, and hybrid mode ----
(async () => {
  const { JSDOM } = require('jsdom');
  clock = START;
  // options.phone: a screen narrower than PHONE_WIDTH (one month at a time, opening and closing as bars).
  const open = (parameter, options = {}) => {
    resetLimits();
    const posted = [];
    const html = context.doGet(parameter && { parameter }).getContent();
    const dom = new JSDOM(html, {
      runScripts: 'dangerously', pretendToBeVisual: true,
      beforeParse(window) {
        window.HTMLElement.prototype.scrollIntoView = () => {};
        if (options.phone) window.matchMedia = query => ({ matches: /max-width/.test(query), media: query });
        window.postMessage = message => posted.push(message);
        const runner = (ok, bad) => new Proxy({}, { get: (target, name) => {
          if (name === 'withSuccessHandler') return handler => runner(handler, bad);
          if (name === 'withFailureHandler') return handler => runner(ok, handler);
          return (...args) => { resetLimits(); ok(JSON.parse(JSON.stringify(context[name](...args) ?? null))); };
        } });
        window.google = { script: { run: runner(() => {}, () => {}) } };
      }
    });
    return { dom, document: dom.window.document, posted };
  };
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  let { dom, document, posted } = open();
  assert.ok(posted.includes('cttc-staffing-ready'));
  assert.ok(posted.some(message => message && message.type === 'cttc-staffing-height' && typeof message.height === 'number'), 'the page tells the site its height');
  assert.equal(document.querySelector('h1').textContent, 'Volunteer signups');
  assert.equal(document.querySelectorAll('.month').length, 3);
  const cellFor = date => document.querySelector('button.day[data-date="' + date + '"]');
  {
    // Opening the page shows the next night still open for sign-ups, without a tap: whatever night that is now...
    const next = board().nights.find(night => night.bookable && night.status !== 'closed');
    assert.equal(document.querySelector('button.day.selected').dataset.date, next.date, 'the next open night is selected on opening');
    assert.match(document.getElementById('night').textContent, new RegExp(next.day), 'and its panel is open');
    // ...tonight during the day (Monday, November 2, 2 PM)...
    const now = clock;
    clock = Date.parse('2026-11-02T22:00:00Z');
    let page = open();
    assert.equal(page.document.querySelector('button.day.selected').dataset.date, '2026-11-02', 'tonight, while it can still be picked');
    assert.match(page.document.getElementById('night').textContent, /Monday, November 2, 2026/);
    page.dom.window.close();
    // ...and the next club night once tonight's sign-ups have closed (an hour before opening: 6:30 PM).
    clock = Date.parse('2026-11-03T02:30:00Z');
    page = open();
    assert.equal(page.document.querySelector('button.day.selected').dataset.date, '2026-11-04', 'Wednesday, once Monday has closed');
    page.dom.window.close();
    // A phone: one month at a time, and the night's opening and closing as bars saying what each still needs.
    clock = Date.parse('2026-11-02T22:00:00Z');
    page = open(undefined, { phone: true });
    const doc = page.document;
    assert.deepEqual([...doc.querySelectorAll('.month')].map(month => month.querySelector('.month-title').textContent), ['November 2026'], 'one month, the one with tonight');
    const arrows = doc.querySelectorAll('.month-nav button');
    assert.equal(arrows[0].disabled, true, 'no month before the first');
    assert.equal(arrows[1].getAttribute('aria-label'), 'Next month: December 2026');
    assert.doesNotMatch(doc.getElementById('night').textContent, /Still needed|minimum crew is confirmed/, 'the bars say what is needed, not a sentence above them');
    const bars = () => [...doc.querySelectorAll('#night details.part')];
    assert.deepEqual(bars().map(bar => [bar.dataset.part, bar.open]), [['open', false], ['close', false]], 'two bars, closed');
    const monday = board().nights.find(night => night.date === '2026-11-02');
    const states = bars().map(bar => bar.querySelector('.part-state'));
    states.forEach(state => assert.match(state.textContent, /^(! Needs: |\+ \d+ more for |\u2713 All set)/));
    // The opening bar agrees with the night: what is missing, else what would make it full, else all set.
    const confirmed = id => monday.slots[id].filter(slot => !slot.pending).length;
    const openingNeeds = ['desk', 'money', 'tables'].filter(id => confirmed(id) < 1);
    if (openingNeeds.length) assert.ok(states[0].classList.contains('state-needs'));
    else if (confirmed('tables') < 3) assert.match(states[0].textContent, new RegExp('^\\+ ' + (3 - confirmed('tables')) + ' more for table setup'));
    else assert.match(states[0].textContent, /^\u2713 All set/);
    bars()[0].open = true;
    bars()[0].dispatchEvent(new page.dom.window.Event('toggle'));
    const add = [...doc.querySelectorAll('#night details.part[data-part="open"] button.add')]
      .find(button => /Add me as Table\/barrier setup/.test(button.getAttribute('aria-label')));
    assert.ok(add, 'tapping the opening bar shows its positions');
    // Each role shows its one line, with the full description behind More.
    const desk = doc.querySelector('#night details.part[data-part="open"] .pos details.more');
    assert.equal(desk.querySelector('summary').textContent, 'Opens up at 6:40 PM and runs the desk.More', 'the night\'s own time, then More');
    assert.match(desk.querySelector('p').textContent, /^The opener and round robin organizer: first in at 6:40 PM, has the key lockbox/);
    assert.equal(desk.open, false);
    add.click();
    assert.equal(bars()[0].open, true, 'adding a pick keeps the bar open');
    assert.equal(bars()[1].open, false);
    doc.querySelectorAll('.month-nav button')[1].click();
    assert.equal(doc.querySelector('.month-title').textContent, 'December 2026');
    assert.equal(doc.getElementById('night'), null, 'November\'s night stays with November');
    assert.ok(doc.querySelectorAll('.month-nav button')[0].querySelector('.mine'), 'the arrow back marks the month holding your pick');
    await wait(0); // the bars' toggle events arrive a moment later
    page.dom.window.close();
    clock = now;
  }
  assert.match(cellFor('2026-10-21').getAttribute('aria-label'), /^Wednesday, October 21, 2026: Needs people/, 'status in words, not only color');
  assert.equal(cellFor('2026-10-21').querySelector('.mark').textContent, '!');
  assert.ok(cellFor('2026-10-24').classList.contains('closed'), 'closures show in the grid');
  cellFor('2026-10-24').click();
  assert.equal(document.querySelector('#night a.share'), null, 'a closed night has nothing to share');
  cellFor('2026-10-24').click();
  assert.equal(cellFor('2026-10-20'), null, 'Tuesdays are not offered');
  assert.equal(document.querySelector('span.day.past').textContent, '2', 'past nights are greyed out');
  cellFor('2026-12-02').click();
  const panel = document.getElementById('night');
  assert.match(panel.textContent, /Wednesday, December 2, 2026/);
  assert.equal(panel.querySelector('.contact').textContent, 'Point of contact for ALL Wednesdays: Ben', 'the first name only');
  // Share to WhatsApp: the message is typed in WhatsApp, which opens straight away on a phone (no layout here: a desktop).
  const share = panel.querySelector('a.share');
  assert.equal(share.textContent, 'Share to WhatsApp');
  assert.match(share.href, /^https:\/\/wa\.me\/\?text=/);
  assert.equal(share.target, '_blank');
  const shared = decodeURIComponent(share.href.split('?text=')[1]);
  assert.ok(shared.startsWith('🏓 *CTTC volunteers: Wednesday, December 2, 2026*\n7:00 PM to 10:00 PM\n🙋 Point of contact for ALL Wednesdays: Ben\n\n'), 'the message names the night\'s point of contact');
  assert.match(shared, /^🏓 \*CTTC volunteers: Wednesday, December 2, 2026\*\n7:00 PM to 10:00 PM\n.*\n\n⚠️ \*Still needed:\* a desk organizer, a money collector/);
  assert.match(shared, /\*Opening, 7:00 PM\*\n• Nobody yet\n\n\*Closing, 10:00 PM\*\n• Nobody yet\n\nCan you help\? https:\/\/concordtabletennisclub\.com\/ → Volunteer signups$/);
  {
    // Confirmed names only, by position, first names as the calendar shows them; a waiting pick is left out.
    const night = { day: 'Friday, December 4, 2026', time: '7:00 PM to 10:00 PM', start: '19:00', end: '22:00', status: 'full', missing: [], note: '',
      slots: { desk: [{ name: 'Ann' }], money: [{ name: 'Bo' }], tables: [{ name: 'Ann' }, { name: 'Di K.' }, { name: 'Cy', pending: true }], lockup: [{ name: 'Ed', finalize: true }], close: [{ name: 'Flo' }] } };
    assert.equal(dom.window.shareText(night), [
      '🏓 *CTTC volunteers: Friday, December 4, 2026*', '7:00 PM to 10:00 PM', '',
      '✅ Fully staffed. Thank you all!', '',
      '*Opening, 7:00 PM*', '• Desk organizer: Ann', '• Money collector (Front Desk): Bo', '• Table/barrier setup: Ann, Di K.', '',
      '*Closing, 10:00 PM*', '• Lock-up: Ed', '• Put tables and barriers away: Flo', '',
      'Sign up for another night: https://concordtabletennisclub.com/ → Volunteer signups'].join('\n'));
    // The minimum crew: says what would make it full, and still asks for help.
    const minimum = dom.window.shareText(Object.assign({}, night, { status: 'covered', wanted: ['1 more to put tables away'] }));
    assert.match(minimum, /\n➕ \*Minimum crew is in\.\* To be fully staffed: 1 more to put tables away\n/);
    assert.match(minimum, /\nCan you help\? https:\/\/concordtabletennisclub\.com\/ → Volunteer signups$/);
  }
  const addFor = label => [...panel.querySelectorAll('button.add')].find(button => button.getAttribute('aria-label').startsWith('Add me as ' + label + ' on'));
  addFor('Desk organizer').click();
  assert.match(document.getElementById('bar').textContent, /My picks: 1/);
  const again = document.getElementById('night');
  const legend = [...document.querySelectorAll('.legend li')];
  assert.deepEqual(legend.slice(0, 3).map(li => li.querySelector('.key').textContent + li.querySelector('.l').textContent),
    ['!Needs people', '+Minimum crew (more help welcome)', '\u2713Fully staffed'], 'three levels: needs people, minimum crew (+), fully staffed (check)');
  assert.deepEqual(legend.map(li => (li.querySelector('.s') || li).textContent.replace(/^[!+\u2713\u00d7]/, '')), ['Needs', 'Minimum', 'Full', 'Closed', 'Yours', 'Free'], 'short words for a phone\'s one-line legend');
  // The Friday and Saturday special's key shows only while the special runs (board.perk).
  assert.equal(document.getElementById('perkKey').hidden, !dom.window.board.perk);
  assert.ok(legend.every(li => !li.querySelector('.s') || li.querySelector('.s').getAttribute('aria-hidden') === 'true'), 'screen readers keep the long words');
  assert.equal([...again.querySelectorAll('button.add')].find(button => /Add me as Money collector \(Front Desk\) on/.test(button.getAttribute('aria-label'))).disabled, true, 'one opening position per night, on the page too');
  assert.match(again.textContent, /The opener and round robin organizer: first in at 6:40 PM, has the key lockbox/, 'each position says what it does, with this night\'s time');
  assert.doesNotMatch(again.textContent, /on Saturdays/);
  assert.deepEqual([...again.querySelectorAll('.night-cols > div > h3')].map(h3 => h3.textContent), ['Opening, 7:00 PM', 'Closing, 10:00 PM'], 'opening and closing are two columns');
  assert.ok(again.closest('.slot-area'), 'one column (no layout here, as on a phone): the night opens under its month');
  assert.ok(document.querySelector('#calendar > .slot-wide'), 'a full-width place for wide screens');
  assert.match(fs.readFileSync(__dirname + '/Code.js', 'utf8'), /first in at 6:40 PM \(2:40 PM on Saturdays\)/, 'the page swaps in each night\'s time for this exact wording');
  [...again.querySelectorAll('button.add')].find(button => /Add me as Put tables and barriers away/.test(button.getAttribute('aria-label'))).click();
  assert.match(document.getElementById('bar').textContent, /My picks: 2/, 'opening and closing the same night');
  assert.doesNotMatch(document.getElementById('picks').textContent, /not listed/, 'directory mode never offers "I\'m not listed"');
  [...document.querySelectorAll('#picks button')].find(button => button.textContent === 'Repeat every Wednesday').click();
  const count = Number(/My picks: (\d+)/.exec(document.getElementById('bar').textContent)[1]);
  assert.equal(count, 2 + 4, 'the desk is added on every later open Wednesday (Dec 9, 16, 23, 30)');
  cellFor('2026-11-04').click();
  assert.match(document.getElementById('bar').textContent, /My picks: 6/, 'picks stay while browsing months');
  const search = document.getElementById('who');
  search.value = 'iv';
  search.dispatchEvent(new dom.window.Event('input'));
  await wait(350);
  const result = [...document.querySelectorAll('.results button')].find(button => button.textContent === 'Ivy Wong');
  assert.ok(result, 'the name search offers matching players');
  result.click();
  assert.match(document.querySelector('.chosen').textContent, /Signing up as Ivy Wong/);
  assert.equal(document.querySelector('.onfile').textContent, 'We\'ll email i\u2022\u2022\u2022@example.com to confirm. Not your address? Ask the club.');
  assert.equal(document.getElementById('email').parentNode.hidden, true, 'no email field for a player with an email on file');
  assert.equal(document.getElementById('phone'), null, 'and no phone field at all');
  const before = sent.length;
  document.querySelector('#picks form').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
  assert.match(document.getElementById('picks').textContent, /Check your email[\s\S]*Reply YES to that email/);
  assert.equal(mailTo('ivy.wong@example.com', before).length, 1, 'one email for the page\'s six picks');
  assert.equal(signupsOf('ivy.wong@example.com').filter(line => cell('Signups', line, 'status') === 'pending').length, 6);
  assert.equal(document.getElementById('bar').hidden, true);
  // A pick the server refuses is marked with its reason.
  cellFor('2026-12-02').click();
  [...document.getElementById('night').querySelectorAll('button.add')].find(button => /Add me as Money collector \(Front Desk\) on/.test(button.getAttribute('aria-label'))).click();
  search.value = '';
  const ivy = [...document.querySelectorAll('#picks form')][0];
  // (Her own pick that night would be replaced now, so the server is made to refuse this one.)
  const problem = context.pickProblem_;
  context.pickProblem_ = () => 'Money collector (Front Desk) is already taken that night.';
  ivy.dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
  context.pickProblem_ = problem;
  assert.match(document.getElementById('picks').textContent, /already taken that night/i, 'the server\'s reason shows under the pick');
  // Picking an untrained name greys out Desk and Money ("Needs training"), and marks such picks.
  [...document.querySelectorAll('.chosen button')][0].click();
  cellFor('2026-12-05').click();
  [...document.getElementById('night').querySelectorAll('button.add')].find(button => /Add me as Desk organizer on/.test(button.getAttribute('aria-label'))).click();
  const search2 = document.getElementById('who');
  search2.value = 'cal';
  search2.dispatchEvent(new dom.window.Event('input'));
  await wait(350);
  [...document.querySelectorAll('.results button')].find(button => button.textContent === 'Cal Diaz').click();
  cellFor('2026-12-07').click();
  const gated = [...document.getElementById('night').querySelectorAll('button.add')];
  const deskAdd = gated.find(button => /Add me as Desk organizer on/.test(button.getAttribute('aria-label')));
  assert.equal(deskAdd.disabled, true);
  assert.match(deskAdd.parentNode.nextSibling.textContent, /Needs training: ask the club/);
  assert.equal(gated.find(button => /Add me as Table\/barrier setup/.test(button.getAttribute('aria-label'))).disabled, false);
  assert.match(document.getElementById('picks').textContent, /Needs training: ask the club\. Remove this pick/, 'an earlier desk pick is marked');
  // A player with no email on file: the email field appears, and the club is asked.
  [...document.querySelectorAll('.chosen button')][0].click();
  const search3 = document.getElementById('who');
  search3.value = 'xan';
  search3.dispatchEvent(new dom.window.Event('input'));
  await wait(350);
  [...document.querySelectorAll('.results button')].find(button => button.textContent === 'Xan Doe').click();
  assert.equal(document.getElementById('email').parentNode.hidden, false);
  assert.equal(document.getElementById('emailNote').textContent, 'We don\'t have an email for you yet. Enter it and the club will confirm it once; then we\'ll email you to confirm your shifts.');
  assert.equal(document.querySelector('.onfile').hidden, true);
  document.getElementById('email').value = 'xan@example.com';
  const clubBefore = mailTo('owner@example.com').length;
  document.querySelector('#picks form').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
  assert.match(document.getElementById('picks').textContent, /Sent to the club[\s\S]*the club will confirm xan@example\.com once/);
  assert.match(mailTo('owner@example.com').slice(clubBefore).pop().body, /Xan Doe wants to use xan@example\.com/);
  dom.window.close();
  properties.SIGNUP_MODE = 'hybrid';
  ({ dom, document } = open());
  cellFor('2026-12-05').click();
  [...document.getElementById('night').querySelectorAll('button.add')][0].click();
  assert.match(document.getElementById('picks').textContent, /I'm not listed/, 'hybrid mode offers "I\'m not listed"');
  dom.window.close();
  delete properties.SIGNUP_MODE;

  // My nights, opened from the link in an email: every night ticked; untick one and Save.
  assert.equal(signUp('Sage Hill', [['2026-12-21', 'tables'], ['2026-12-21', 'close'], ['2026-12-23', 'close'], ['2026-12-30', 'close']]).ok, true);
  const sage = /\?mine=([0-9A-F]{20})/.exec(mailTo('sage.hill@example.com').at(-1).body)[1];
  ({ dom, document } = open({ mine: sage }));
  assert.equal(document.querySelector('button.day.selected'), null, 'a My nights link opens no night: their list is why they came');
  assert.equal(document.getElementById('night'), null);
  const mine = document.getElementById('mine');
  assert.equal(mine.hidden, false);
  assert.equal(mine.querySelector('h2').textContent, 'Your nights, Sage');
  assert.ok(mine.compareDocumentPosition(document.getElementById('calendar')) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING, 'above the calendar');
  const box = label => [...mine.querySelectorAll('input[type=checkbox]')].find(input => input.getAttribute('aria-label') === label);
  assert.equal(mine.querySelectorAll('input[type=checkbox]').length, 5, 'one box per night, and one per shift on a night with two');
  assert.ok([...mine.querySelectorAll('input[type=checkbox]')].every(input => input.checked));
  const saveButton = () => mine.querySelector('.actions button');
  assert.equal(saveButton().textContent, 'Save: confirm 4');
  box('Wednesday, December 23, 2026').click();
  assert.equal(saveButton().textContent, 'Save: confirm 3, release 1');
  box('Monday, December 21, 2026: Put tables and barriers away (closing, 10:00 PM)').click();
  assert.equal(box('Monday, December 21, 2026').indeterminate, true, 'half a night is shown as such');
  assert.equal(saveButton().textContent, 'Save: confirm 2, release 2');
  saveButton().click();
  assert.match(mine.querySelector('.form-status').textContent, /^Saved\. Confirmed 2 nights\. Released 2 nights\./);
  assert.deepEqual([['2026-12-21', 'tables'], ['2026-12-21', 'close'], ['2026-12-23', 'close'], ['2026-12-30', 'close']].map(([date, position]) => statusOf('Sage Hill', date, position)),
    ['confirmed', 'released', 'released', 'confirmed']);
  assert.equal(saveButton().textContent, 'Nothing to save', 'the page shows the nights as they are now');
  box('Wednesday, December 30, 2026').click();
  assert.equal(saveButton().textContent, 'Save: drop 1', 'a confirmed night is dropped');
  dom.window.close();
  ({ dom, document } = open({ mine: '0'.repeat(20) }));
  assert.match(document.getElementById('mine').textContent, /We found no upcoming nights for this link/);
  dom.window.close();
  ({ dom, document } = open());
  assert.equal(document.getElementById('mine').hidden, true, 'no link, no panel');
  dom.window.close();

  // The club site's copy (volunteer-app.html): no google.script, so every call is a fetch to the app, with no cookies.
  {
    const requests = [];
    const site = new JSDOM(fs.readFileSync(__dirname + '/Index.html', 'utf8'), {
      url: 'https://concordtabletennisclub.com/volunteer-app.html?mine=' + sage.toLowerCase(), runScripts: 'dangerously', pretendToBeVisual: true,
      beforeParse(window) {
        window.HTMLElement.prototype.scrollIntoView = () => {};
        window.fetch = (url, options) => {
          requests.push({ url, options });
          resetLimits();
          const text = context.doPost({ postData: { contents: options.body } }).getContent();
          return Promise.resolve({ json: () => Promise.resolve(JSON.parse(text)) });
        };
      }
    });
    await wait(50);
    const page = site.window.document;
    assert.ok(requests.length >= 2);
    assert.ok(requests.every(request => request.url === /var API_URL = '([^']+)'/.exec(fs.readFileSync(__dirname + '/Index.html', 'utf8'))[1] &&
      request.options.method === 'POST' && request.options.credentials === 'omit'), 'to the app\'s address, never with the visitor\'s cookies');
    assert.deepEqual(requests.map(request => JSON.parse(request.options.body).fn).sort(), ['myNights', 'staffBoard']);
    assert.equal(page.querySelectorAll('.month').length, 3, 'the calendar is drawn');
    assert.equal(page.querySelector('#mine h2').textContent, 'Your nights, Sage', 'and the My nights link works from the site\'s address');
    site.window.close();
  }

  // Inside the home page, the calendar the home page asked for early is drawn (cttcStaffBoard in index.html), the page asks
  // itself when that answer is no good, and a request still unanswered after 6 seconds (counted from the home page's ask)
  // gets a twin at once.
  {
    const boardText = JSON.stringify(board());
    const framed = async early => {
      const requests = [];
      const site = new JSDOM(fs.readFileSync(__dirname + '/Index.html', 'utf8'), {
        url: 'https://concordtabletennisclub.com/volunteer-app.html', runScripts: 'dangerously', pretendToBeVisual: true,
        beforeParse(window) {
          window.HTMLElement.prototype.scrollIntoView = () => {};
          Object.defineProperty(window, 'parent', { value: { cttcStaffBoard: early, postMessage: () => {} } });
          window.fetch = (url, options) => {
            requests.push(JSON.parse(options.body).fn);
            resetLimits();
            const text = context.doPost({ postData: { contents: options.body } }).getContent();
            return Promise.resolve({ json: () => Promise.resolve(JSON.parse(text)) });
          };
        }
      });
      await wait(50);
      const drawn = site.window.document.querySelectorAll('.month').length;
      site.window.close();
      return { requests, drawn };
    };
    let seen = await framed({ at: Date.now(), text: Promise.resolve(boardText) });
    assert.deepEqual(seen, { requests: [], drawn: 3 }, 'the home page\'s answer is drawn, with no request of the page\'s own');
    seen = await framed({ at: Date.now(), text: Promise.reject(new Error('offline')) });
    assert.deepEqual(seen, { requests: ['staffBoard'], drawn: 3 }, 'a failed early ask: the page asks itself');
    seen = await framed({ at: Date.now(), text: Promise.resolve('{"ok":false,"message":"The calendar is busy right now."}') });
    assert.deepEqual(seen, { requests: ['staffBoard'], drawn: 3 }, 'so does an answer that is no good');
    seen = await framed({ at: Date.now() - 7000, text: new Promise(() => {}) });
    assert.deepEqual(seen, { requests: ['staffBoard'], drawn: 3 }, 'an early ask stuck for over 6 seconds gets a twin at once');
    seen = await framed({ at: Date.now(), text: new Promise(() => {}) });
    assert.deepEqual(seen, { requests: [], drawn: 0 }, 'but not before');
  }
  assert.ok(textReads > 0, 'texts come from the desk Sheet');
  // ---- When the check runs (90 minutes a day of timer run time are shared by every club app) ----
  // No timer of its own: the hourly sweep runs it, and the desk's mail reader wakes it through doPost when something came in.
  {
    const at = (date, time) => { clock = Date.parse(date + 'T' + time + ':00Z') + 8 * 3600000; }; // Pacific wall clock (PST in December)
    const post = body => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }).text);
    const KEY = 'f'.repeat(64);
    let checks = 0;
    const checkMail = context.checkMail_;
    context.checkMail_ = () => { checks += 1; return checkMail(); };
    // An app updated from the 30-minute timer and its one-off: their first run takes both away, and keeps the sweep.
    triggers = [{ handler: 'checkRepliesWatch', every: 30 }, { handler: 'checkReplies', after: 900000 }, { handler: 'sweep', every: 60 }];
    delete properties.CHECK_SCHEDULE;
    at('2026-12-01', '12:00');
    delete cache['check-replies'];
    context.checkRepliesWatch({ triggerUid: 'timer' });
    assert.deepEqual(timers(), ['sweep every 60'], 'the old check timers are gone');
    triggers = [{ handler: 'checkReplies', every: 1 }];
    delete properties.CHECK_SCHEDULE;
    delete cache['check-replies'];
    context.checkReplies({ triggerUid: 'timer' });
    assert.deepEqual(timers(), ['sweep every 60'], 'a missing sweep timer is put back');
    // The sweep runs the check.
    checks = 0;
    delete cache['check-replies'];
    context.sweep({ triggerUid: 'timer' });
    assert.equal(checks, 1, 'the hourly sweep runs the check');
    // A wake needs the desk's key; with it, CONFIRM or RELEASE, STAFF or STOP, or an email reply is checked, a round robin
    // sign-up is not.
    const text = body => ({ from: '"Someone (SMS)" <19255550100.19255550188.x@txt.voice.google.com>', subject: 'New text message from Someone', text: body });
    checks = 0;
    assert.equal(post({ fn: 'wake', key: 'guess', texts: [text('CONFIRM')], mail: 0 }).ok, false, 'a wrong key is refused');
    assert.equal(checks, 0);
    assert.deepEqual(post({ fn: 'wake', key: KEY, texts: [text('RR tonight please')], mail: 0 }), { ok: true, checked: false }, 'a sign-up text needs no look');
    assert.equal(checks, 0);
    for (const [body, why] of [[{ texts: [text('CONFIRM')], mail: 0 }, 'CONFIRM'], [{ texts: [text('release')], mail: 0 }, 'RELEASE'],
      [{ texts: [text('CONFIRM except Dec 9')], mail: 0 }, 'CONFIRM except'], [{ texts: [text('STAFF')], mail: 0 }, 'STAFF'], [{ texts: [text('Stop')], mail: 0 }, 'STOP'],
      [{ texts: [], mail: 1 }, 'an email reply'], [{ texts: [text('hello')], mail: 0, more: true }, 'more texts than were passed on']]) {
      delete cache['opt-ins'];
      assert.deepEqual(post(Object.assign({ fn: 'wake', key: KEY }, body)), { ok: true, checked: true }, why + ' is checked');
    }
    assert.equal(checks, 7);
    // The STAFF and STOP scan skips a check soon after the last, but never a wake, which may be about just that text.
    const optIns = context.checkOptIns_;
    let scanned = 0;
    context.checkOptIns_ = () => { if (!cache['opt-ins']) scanned += 1; return optIns(); };
    cache['opt-ins'] = '1';
    post({ fn: 'wake', key: KEY, texts: [text('STAFF')], mail: 0 });
    assert.equal(scanned, 1, 'a STAFF text is read at once');
    context.checkOptIns_ = optIns;
    // A wake right after a check still runs: its text may be newer than that check.
    cache['check-replies'] = '1';
    assert.equal(post({ fn: 'wake', key: KEY, texts: [text('CONFIRM')], mail: 0 }).checked, true);
    // Each timer run is counted (a page call or a wake is not) and reported to the desk's JobRuntime tab.
    at('2026-12-02', '09:00');
    runtimeGrid = [['app', 'day', 'runs', 'seconds', 'updated_at'], ['desk', '2026-12-02', '400', '3700', '']];
    const counted = JSON.parse(properties.JOB_RUNTIME || '{"runs":0}');
    properties.JOB_RUNTIME = JSON.stringify(Object.assign(counted, { reportedAt: 0 }));
    post({ fn: 'wake', key: KEY, texts: [], mail: 1 });
    assert.equal(JSON.parse(properties.JOB_RUNTIME).runs, counted.runs, 'a wake is not timer time');
    delete cache['check-replies'];
    context.sweep({ triggerUid: 'timer' });
    assert.equal(JSON.parse(properties.JOB_RUNTIME).day, '2026-12-02');
    assert.ok(runtimeGrid.some(line => line[0] === 'staffing' && line[1] === '2026-12-02'), 'reported to the desk');
    assert.deepEqual(timers(), ['sweep every 60'], 'still one timer');
    context.checkMail_ = checkMail;
    runtimeGrid = null;
    delete properties.JOB_RUNTIME;
  }
  readerStopped = true;
  assert.throws(() => context.storedTexts_(0), /desk has not collected texts since .*: its mail reader is not running/, 'a desk that stopped collecting texts is a failing step, so the club hears');
  readerStopped = false;
  console.log('staffing app checks passed');
})().catch(error => { console.error(error); process.exit(1); });
