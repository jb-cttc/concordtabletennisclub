const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');

// Synthetic people only (example.com): real names and addresses never belong in the repository.
const manifest = JSON.parse(fs.readFileSync(__dirname + '/appsscript.json', 'utf8'));
assert.deepEqual(manifest.oauthScopes, [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://mail.google.com/',
  'https://www.googleapis.com/auth/script.send_mail',
  'https://www.googleapis.com/auth/script.scriptapp',
  'https://www.googleapis.com/auth/userinfo.email'
]);
assert.equal(manifest.webapp.access, 'ANYONE_ANONYMOUS');
assert.equal(manifest.webapp.executeAs, 'USER_DEPLOYING', 'visitors never need Google access: the app acts as the owner');

const source = fs.readFileSync(__dirname + '/Code.js', 'utf8');
const globals = [...source.matchAll(/^function ([A-Za-z0-9]+)\(/gm)].map(match => match[1]);
assert.deepEqual(globals.filter(name => !name.endsWith('_')).sort(), [
  'checkTexts', 'checkTextsWatch', 'coachBoard', 'coachEmailCheck', 'coachList', 'coachPropose', 'doGet', 'doPost', 'joinWaitlist', 'openSlots', 'requestSlot', 'setup', 'studentChange', 'sweep'
], 'a public web app exposes every non-private function: only these may exist');

// ---- Fakes ----
const START = Date.parse('2026-10-02T17:00:00Z'); // Friday 10:00 AM Pacific (PDT)
let clock = START;
class FakeDate extends Date { static now() { return clock; } }
const grids = {};
const widths = {};
const textFormatted = new Set();
const cleared = [];
const books = {};
const created = [];
const properties = {};
const sent = [];
const allSent = [];
let quota = 100;
let mailFails = false;
let quotaThrows = false;
let cache = {};
let held = 0;
let userHeld = false;
let overlap = null;
const logs = [];
let activeEmail = '';
// Timers as Google keeps them: { handler, every } repeats, { handler, after } fires once.
let triggers = [];
const timers = () => triggers.map(trigger => trigger.handler + (trigger.every ? ' every ' + trigger.every : ' after ' + trigger.after / 60000)).sort();
const makeSheet = name => {
  grids[name] = grids[name] || [];
  const grid = grids[name];
  const range = (row, column, rows, columns) => {
    const handle = {
      getValues: () => { const out = []; for (let r = 0; r < rows; r += 1) out.push(Array.from({ length: columns }, (_, c) => (grid[row - 1 + r] || [])[column - 1 + c] ?? '')); return out; },
      setValues: values => {
        values.forEach((line, r) => {
          for (let c = 0; c < line.length; c += 1) {
            if (row + r > 1) assert.ok(textFormatted.has(name + ':' + (row + r)), 'cells are formatted as plain text before they are written');
            (grid[row - 1 + r] = grid[row - 1 + r] || [])[column - 1 + c] = line[c];
          }
        });
        return handle;
      },
      setNumberFormat: format => { assert.equal(format, '@'); for (let r = 0; r < rows; r += 1) textFormatted.add(name + ':' + (row + r)); return handle; },
      setFontWeight: () => handle
    };
    return handle;
  };
  return {
    getLastRow: () => grid.length,
    getMaxColumns: () => widths[name] || 26,
    insertColumnsAfter: (after, count) => { assert.equal(after, widths[name] || 26); widths[name] = after + count; },
    getDataRange: () => ({ getValues: () => grid.map(line => line.slice()) }),
    getRange: range,
    deleteRow: row => { grid.splice(row - 1, 1); },
    deleteRows: (row, count) => { grid.splice(row - 1, count); },
    // Sheets reads a leading ' as "plain text" and does not store it.
    appendRow: values => { grid.push(Array.from(values, value => { assert.equal(String(value)[0], "'", 'appended values are kept as plain text'); return String(value).slice(1); })); },
    clearContents: () => { cleared.push(name); grid.length = 0; },
    setFrozenRows: () => {}
  };
};
const makeBook = id => {
  const sheets = {};
  return (books[id] = {
    getSheetByName: name => sheets[name] || null,
    insertSheet: name => (sheets[name] = makeSheet(name)),
    getSheets: () => Object.keys(sheets),
    deleteSheet: () => {},
    getUrl: () => 'https://docs.google.com/spreadsheets/d/' + id,
    getName: () => books[id].title || '',
    rename: title => { assert.doesNotMatch(title, /@|\d{3}\) \d{3}-|Student |Coach /, 'the status read-out holds counts only'); books[id].title = title; },
    names: () => Object.keys(sheets).sort()
  });
};
const pacific = ms => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(ms)).map(part => [part.type, part.value]));
  return parts.year + '-' + parts.month + '-' + parts.day + ' ' + parts.hour + ':' + parts.minute;
};
const base64 = bytes => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
const templates = [];
// Google Voice forwards each text to Gmail; a Gmail reply to it goes back out as a text.
const inbox = [];
const replies = [];
const mailbox = [];
const gmailQueries = [];
let voiceDown = false;
let messageCount = 0;
const voiceFrom = '"Dee Coach (SMS)" <19255550100.19255550142.abc@txt.voice.google.com>';
const otherFrom = '"Someone Else (SMS)" <19255550100.19255550177.abc@txt.voice.google.com>';
const inbound = (subjectName, body, at = clock, from = voiceFrom) => {
  const id = 'm' + messageCount++;
  inbox.push({
    getId: () => id, getFrom: () => from, getReplyTo: () => from, getSubject: () => 'New text message from ' + subjectName,
    getPlainBody: () => '<https://voice.google.com>\n' + body + '\nTo respond to this text message, reply to this email or visit Google Voice.\nYOUR ACCOUNT <https://voice.google.com>',
    getDate: () => new Date(at), reply: text => { replies.push({ subject: 'New text message from ' + subjectName, body: text }); }
  });
};
// The desk's Sheet, where its one mail reader records every forwarded text (apps-script/MailReader.js): the app reads texts
// there, never by searching Gmail. Here the tab simply holds the inbox; readerStopped is a desk that stopped collecting.
let readerStopped = false;
let runtimeGrid = null;
// The desk's key for waking the app (apps-script/MailReader.js wakeKey_), in a hidden tab of its Sheet.
const WAKE_KEY = 'f'.repeat(64);
const ADMIN_KEY = 'a'.repeat(64);
let textReads = 0;
// Who the coaching page shows, as the desk copies it to its hidden CoachList tab (apps-script/CoachList.js); absent until the
// desk makes it.
let coachListGrid = null;
// The nights the gym is closed, as the desk copies them to its hidden GymClosures tab (apps-script/GymClosures.js).
let closuresGrid = null;
// The volunteer app's part of the owner's daily summary, as its hourly sweep writes it to a hidden tab of the desk Sheet
// (staffing-app/Code.js writeDigest_); absent until it does.
let digestGrid = null;
books['desk-sheet-id'] = {
  getSheetByName: name => ({
    VoiceTexts: {
      getDataRange: () => ({ getValues: () => {
        textReads += 1;
        if (voiceDown) throw new Error('Google Voice is unavailable');
        return [['message_id', 'received_at', 'from', 'subject', 'text']].concat(inbox.map(message => [message.getId(), String(message.getDate().getTime()), message.getFrom(), message.getSubject(), message.getPlainBody()]));
      } })
    },
    MailReader: { getLastRow: () => 2, getRange: () => ({ getValues: () => [[String(readerStopped ? clock - 46 * 60000 : clock - 30 * 60000)]] }) },
    CoachList: coachListGrid && { getDataRange: () => ({ getValues: () => coachListGrid.map(line => line.slice()) }) },
    GymClosures: closuresGrid && { getDataRange: () => ({ getValues: () => closuresGrid.map(line => line.slice()) }) },
    StaffingDigest: digestGrid && { getDataRange: () => ({ getValues: () => digestGrid.map(line => line.slice()) }) },
    AppWake: { getLastRow: () => 2, getRange: (row, column) => ({ getValues: () => [[row === 2 && column === 1 ? WAKE_KEY : row === 2 && column === 2 ? ADMIN_KEY : 'key']] }) },
    // Every app's timer run time for the day (the desk's apps-script/JobRuntime.js); absent until the desk makes it.
    JobRuntime: runtimeGrid && {
      getDataRange: () => ({ getValues: () => runtimeGrid.map(line => line.slice()) }),
      getRange: row => ({ setValues: values => { runtimeGrid[row - 1] = values[0].map(value => String(value).replace(/^'/, '')); } }),
      appendRow: values => { runtimeGrid.push(values.map(value => String(value).replace(/^'/, ''))); }
    }
  }[name] || null)
};
properties.DESK_SHEET_ID = 'desk-sheet-id';
const context = {
  Date: FakeDate, Math, Number, String, JSON, Object, console: { error: () => {}, log: line => { logs.push(line); } },
  PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties[key] || null, setProperty: (key, value) => { properties[key] = value; } }) },
  SpreadsheetApp: {
    create: name => {
      const id = /public/.test(name) ? 'public-book-id' : /status/.test(name) ? 'status-book-id' : 'private-book-id';
      created.push(name);
      const book = makeBook(id);
      return Object.assign({ getId: () => id }, book);
    },
    openById: id => { assert.ok(books[id], 'only the two Sheets the app made, and the desk Sheet, are opened'); return books[id]; }
  },
  Session: { getActiveUser: () => ({ getEmail: () => activeEmail }), getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
  ScriptApp: {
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
  CacheService: { getScriptCache: () => ({ get: key => cache[key] || null, put: (key, value) => { cache[key] = value; }, remove: key => { delete cache[key]; } }) },
  MailApp: {
    getRemainingDailyQuota: () => { if (quotaThrows) throw new Error('Service invoked too many times'); return quota; },
    sendEmail: message => { if (mailFails) throw new Error('mail refused'); sent.push(message); allSent.push(message); }
  },
  GmailApp: {
    getInboxUnreadCount: () => 0,
    getMessageById: id => inbox.find(message => message.getId() === id),
    search: query => {
      gmailQueries.push(query);
      // Emailed answers: replies whose subject carries a [CTTC ref] code.
      const replies = query.match(/^newer_than:3d subject:"CTTC ref" -from:me after:(\d+)$/);
      if (replies) {
        // A run that is still reading mail when the next minute's trigger fires.
        if (overlap) { const next = overlap; overlap = null; next(); }
        // Gmail returns threads with a message from someone else after that moment; ours are never in the mailbox.
        const found = mailbox.filter(message => message.getDate().getTime() >= Number(replies[1]) * 1000);
        return found.length ? [{ getMessages: () => mailbox.slice() }] : [];
      }
      if (voiceDown) throw new Error('Google Voice is unavailable');
      assert.match(query, /^in:anywhere from:txt\.voice\.google\.com newer_than:\d+d \((subject:"[A-Za-z ]+" OR "\(\d{3}\) \d{3}-\d{4}"|subject:"[A-Za-z ]+"|"\(\d{3}\) \d{3}-\d{4}"|STUDENT OR STOP)\)$/);
      return inbox.length ? [{ getMessages: () => inbox.slice() }] : [];
    }
  },
  Utilities: {
    DigestAlgorithm: { SHA_256: 'sha256' },
    base64Encode: text => Buffer.from(text, 'utf8').toString('base64'),
    getUuid: () => crypto.randomUUID(),
    computeDigest: (algorithm, value) => Array.from(crypto.createHash(algorithm).update(value).digest()),
    computeHmacSha256Signature: (value, key) => Array.from(crypto.createHmac('sha256', key).update(value).digest()),
    base64EncodeWebSafe: input => base64(typeof input === 'string' ? Buffer.from(input, 'utf8') : input),
    base64DecodeWebSafe: text => Array.from(Buffer.from(text.replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
    newBlob: bytes => ({ getDataAsString: () => Buffer.from(bytes).toString('utf8') }),
    formatDate: (date, zone, format) => { assert.equal(zone, 'America/Los_Angeles'); assert.equal(format, 'yyyy-MM-dd HH:mm'); return pacific(date.getTime()); }
  },
  ContentService: {
    MimeType: { JSON: 'JSON' },
    createTextOutput: text => { const output = { text, setMimeType: type => { output.type = type; return output; } }; return output; }
  },
  HtmlService: {
    XFrameOptionsMode: { ALLOWALL: 'ALLOWALL' },
    createTemplateFromFile: name => {
      const template = { name, evaluate: () => {
        let content = fs.readFileSync(__dirname + '/' + name + '.html', 'utf8');
        const output = { template, getContent: () => content, setContent: value => { content = value; return output; }, setTitle: () => output, addMetaTag: () => output, setXFrameOptionsMode: () => output };
        return output;
      } };
      templates.push(template);
      return template;
    }
  }
};
vm.createContext(context);
vm.runInContext(source, context);
// Keep every log line until the trimming check, so earlier checks can read a booking's whole story.
const LOG_KEEP = context.LOG_KEEP;
context.LOG_KEEP = 1e6;
// The owner's daily summary is checked on its own (below), so the other checks count only their own emails.
const SUMMARY_HOUR = context.SUMMARY_HOUR;
context.SUMMARY_HOUR = 99;
// So are the day-before reminders.
const LESSON_REMIND_FROM = context.LESSON_REMIND_FROM;
context.LESSON_REMIND_FROM = '99:00';
const run = (name, ...args) => JSON.parse(JSON.stringify(context[name](...args) ?? null));
const hours = count => count * 3600 * 1000;
const mailTo = (address, from = 0) => sent.slice(from).filter(message => message.to.toLowerCase() === address);
const column = (tab, name) => grids[tab][0].indexOf(name);
const cell = (tab, line, name) => line[column(tab, name)];
const requestRows = () => grids.Requests.slice(1);
const requestBy = email => requestRows().filter(line => cell('Requests', line, 'student_email') === email);
const weekday = date => new Date(date + 'T00:00:00Z').getUTCDay();
// Everything on the public Sheet is readable by anyone: first names only, never a full name, an address or a number.
const PRIVATE = /@|example|555-\d{4}|\b(Abe|Ann|Bob|Cy|Dee|Hal|Sam|Pia|Tex|Uma|Wes|Xia|Late|Outage) (Coach|Student)\b|Pat Other|Pat & Sam|Alex Kid|Rex Reminder|Lou Late|Val Voice|Lee Waits|Low Quota|Mail Fail|Quiet Failure|Quota Silent/;
const assertPublicIsAnonymous = () => {
  assert.doesNotMatch(JSON.stringify([grids.Schedule, grids.About]), PRIVATE, 'public Sheet leaks');
};
// The minute-by-minute trigger, without its 20 second and 10 minute throttles.
const check = () => { delete cache['check-texts']; delete cache['verify-coaches']; delete cache['student-texts']; context.checkTexts(); };
// A text from a phone. Each one arrives a minute after the last, the way real replies come after the question.
const say = (name, body, from) => { clock += 60000; inbound(name, body, clock, from); check(); };
const allTextsTo = (...names) => replies.filter(reply => names.some(name => reply.subject === 'New text message from ' + name)).map(reply => reply.body);
// The one-time "your mobile is confirmed" reply is checked on its own, so the other texts keep their order.
const VERIFIED = /^CTTC: Thanks, your mobile is confirmed for /;
const verifiedTo = (...names) => allTextsTo(...names).filter(body => VERIFIED.test(body));
const textsTo = (...names) => allTextsTo(...names).filter(body => !VERIFIED.test(body));
// An email reply, a minute after the last thing that happened. Only the From address, the subject and the first line matter.
const answerMail = (from, word, subject) => {
  clock += 60000;
  const at = clock;
  const id = 'e' + messageCount++;
  mailbox.push({ getId: () => id, getFrom: () => from, getSubject: () => 'Re: ' + subject, getDate: () => new Date(at),
    getPlainBody: () => word + '\n\nOn Fri, Oct 2, 2026 the club wrote:\n> Reply YES to this email' });
  check();
};
// The latest question we emailed to an address, by its subject.
const askedBy = (address, pattern = /./) => allSent.filter(message => message.to.toLowerCase() === address && /\[CTTC ref [0-9A-F]{10}\]$/.test(message.subject) && pattern.test(message.subject)).pop().subject;
const replyTo = (address, word, pattern) => answerMail(address, word, askedBy(address, pattern));
// A request, confirmed on the page: it goes straight to the coach.
const book = form => {
  const result = run('requestSlot', form);
  assert.equal(result.ok, true, result.message);
  check();
  return result;
};
// A request made before November 2026, still waiting for the student's emailed YES when the change was released: the row the
// old code saved ('unverified', 2 hours to answer), then the sweep, which sends its "Confirm your coaching request" email.
const legacyRequest = (picked, name, email) => {
  const line = grids.Availability.find(row => cell('Availability', row, 'avail_id') === picked.key);
  const at = new Date(clock).toISOString();
  const from = field => cell('Availability', line, field);
  context.save_('Requests', { request_id: crypto.randomBytes(8).toString('hex'), coach_id: from('coach_id'), date: from('date'), start: from('start'), minutes: from('minutes'),
    table: from('table'), student_label: context.studentLabel_(email, name, ''), student_name: name, student_email: email, guardian_name: '', note: '', status: 'unverified',
    created_at: at, expires_at: String(clock + hours(2)), cancelled_by: '', student_emailed: '', coach_emailed: '', updated_at: at });
  context.sweep();
};
const latestRequest = email => requestBy(email).pop();
const statusOf = email => cell('Requests', latestRequest(email), 'status');
// The board key of the time a student's live request is on: what the page sends when they tap it.
const keyOf = email => {
  const request = requestBy(email).filter(line => /^(unverified|pending|confirmed)$/.test(cell('Requests', line, 'status'))).pop();
  const entry = grids.Availability.slice(1).find(line => ['coach_id', 'date', 'start'].every(name => cell('Availability', line, name) === cell('Requests', request, name)));
  return cell('Availability', entry, 'avail_id');
};
// A confirmed lesson is cancelled at once on the page (from November 2026).
const cancelLesson = (email, contact = email) => {
  const held = requestBy(email).filter(line => /^(unverified|pending|confirmed)$/.test(cell('Requests', line, 'status'))).pop();
  const id = cell('Requests', held, 'request_id');
  assert.equal(run('studentChange', { key: keyOf(email), action: 'cancel', contact }).ok, true);
  assert.equal(cell('Requests', requestRows().find(line => cell('Requests', line, 'request_id') === id), 'status'), 'cancelled');
};
// A cancel of a lesson asked before November 2026, still waiting for the student's emailed YES when the change was released:
// what the old page call saved (change 'cancel', replacing a different change still waiting) and the email it sent.
const askedCancel = (key, email) => {
  const requests = context.rows_('Requests');
  const request = context.heldBy_(context.rows_('Availability').find(entry => entry.avail_id === key), requests, clock);
  assert.equal(request.student_email, email);
  const waiting = !!request.change && context.holds_(request, clock);
  request.change_was = waiting && request.change !== 'cancel' ? request.change + '@' + request.change_at : '';
  request.change = 'cancel';
  request.change_at = String(clock);
  context.save_('Requests', request);
  const student = context.rows_('Students').find(entry => entry.email === email);
  const coach = context.rows_('Coaches').find(entry => entry.coach_id === request.coach_id);
  context.askStudentChange_({ request, student, coach, target: null });
};
const slot = (date, start, minutes, table = 1) => ({ date, start, minutes, table });
const coachRow = id => grids.Coaches.find(line => line[4] === id);
// The owner types a name, email and mobile number into the private Coaches tab. A coach with a number texts COACH once so the
// club can text back.
const addCoach = (name, email, phone = '', thread = true) => {
  grids.Coaches.push([name, email, phone, '', '', '', '', '', '', '', '']);
  run('coachList');
  if (phone && thread) inbound(name, 'COACH', clock - 60000);
  return grids.Coaches[grids.Coaches.length - 1][4];
};
const propose = (id, slots, rates) => { cache = {}; return run('coachPropose', id, slots, rates); };
const publish = (id, name, slots) => {
  const result = propose(id, slots);
  assert.equal(result.ok, true, result.message);
  say(name, 'YES');
  return result;
};
// A coach's whole current list, as the page would send it back.
const mine = id => run('coachBoard', id).board.filter(entry => entry.mine).map(entry => slot(entry.date, entry.start, entry.slot, entry.table));

// ---- Setup runs only for the owner, in the editor ----
assert.throws(() => context.setup(), /owner/, 'a web visitor cannot run setup');
activeEmail = 'owner@example.com';
const setupResult = JSON.parse(JSON.stringify(context.setup()));
assert.match(setupResult.privateSheet, /^https:\/\/docs\.google\.com\/spreadsheets\//);
assert.match(setupResult.publicSheet, /^https:\/\/docs\.google\.com\/spreadsheets\//);
assert.notEqual(setupResult.privateSheet, setupResult.publicSheet);
assert.equal(created.length, 2, 'one private and one public Sheet');
assert.deepEqual(books['private-book-id'].names(), ['Availability', 'Bundles', 'Coaches', 'Log', 'Requests', 'Students', 'Waitlist'], 'the send log and the bundled questions are private tabs');
assert.deepEqual(books['public-book-id'].names(), ['About', 'Schedule'], 'the public Sheet has only the schedule and a note');
assert.deepEqual(timers(), ['sweep every 60'], 'one timer: the hourly sweep, which runs the check too (the desk wakes it in between)');
context.setup();
assert.equal(created.length, 2, 'setup is safe to run again');
assert.deepEqual(grids.Coaches.slice(1).map(line => [line[0], line[1], line[2], line[5]]), [
  ['Dominic Chan', 'dominicchan@sbcglobal.net', '', 'Coach D'],
  ['Fuqun (Bill) Xing', 'xfqslw@gmail.com', '', 'Coach F'], ['Tom (Xiaoyun) Zeng', 'xiaoyunzeng64@gmail.com', '', 'Coach T'],
  ['Raymond Trinh', 'trinhray@gmail.com', '', 'Coach R'], ['Piotr Zajac', 'piotrkzajac@yahoo.com', '', 'Coach P']
], 'the five club coaches are listed once, with no phone numbers in the code');
assert.equal(run('coachList').coaches.filter(coach => coach.registered).length, 0, 'nobody starts with a green check');
// ---- The hourly sweep keeps the Coaches tab in line with the club list ----
{
  const statusOf = name => (grids.Coaches.find(line => line[0] === name) || [])[3];
  const labels = () => run('coachList').coaches.map(coach => coach.label);
  // A coach whose row has no email, or an old one, gets the address from the club list, logged without the address.
  const raymond = () => grids.Coaches.find(line => line[0] === 'Raymond Trinh');
  raymond()[1] = '';
  context.sweep();
  assert.equal(raymond()[1], 'trinhray@gmail.com', 'a blank email on a club coach is filled from the club list');
  const emailLog = grids.Log.slice(1).filter(line => line[2] === 'coach-email-set');
  assert.equal(emailLog.length, 1, 'the change is logged once');
  assert.match(emailLog[0][5], /^from blank to [0-9A-F]{6}$/, 'before and after, as codes');
  assert.ok(!JSON.stringify(grids.Log).includes('trinhray'), 'no address in the log');
  context.sweep();
  assert.equal(grids.Log.slice(1).filter(line => line[2] === 'coach-email-set').length, 1, 'an email already right is left alone');
  grids.Coaches.push(['Retired Coach', 'retired@example.com', '(925) 555-0199', '', '', '', '', '', '', '', '', '']);
  context.sweep();
  assert.equal(statusOf('Fuqun (Bill) Xing'), '', 'until the desk has written who the page shows, club coaches stay as they are');
  coachListGrid = [['shown_coach'], ['Dominic Chan'], ['Fuqun (Bill) Xing'], ['Tom (Xiaoyun) Zeng'], ['Raymond Trinh']];
  context.sweep();
  assert.equal(statusOf('Retired Coach'), 'disabled', 'a coach no longer in the club list is switched off, not deleted');
  assert.deepEqual(labels(), ['Coach D', 'Coach F', 'Coach T', 'Coach R'], 'and no longer offered on the page');
  grids.Coaches.find(line => line[0] === 'Dominic Chan')[3] = 'disabled';
  grids.Coaches.splice(grids.Coaches.findIndex(line => line[0] === 'Raymond Trinh'), 1);
  context.sweep();
  assert.equal(statusOf('Dominic Chan'), '', 'a listed coach is switched back on');
  assert.equal(statusOf('Raymond Trinh'), '', 'a listed coach missing from the tab is added back');
  assert.equal(statusOf('Retired Coach'), 'disabled');
  const before = JSON.stringify(grids.Coaches);
  cleared.length = 0;
  context.sweep();
  assert.equal(JSON.stringify(grids.Coaches), before, 'a sweep with nothing to change writes nothing');
  assert.deepEqual(cleared, [], 'nor rewrites an unchanged public schedule');
  const schedule = JSON.stringify(grids.Schedule);
  grids.Schedule[0][0] = 'edited';
  context.sweep();
  assert.equal(JSON.stringify(grids.Schedule), schedule, 'an edit to the public schedule is put right');
  // A coach the page hides (Pending at USATT, no exception) is switched off, and back on once the page shows them again.
  coachListGrid = [['shown_coach'], ['Dominic Chan'], ['Tom (Xiaoyun) Zeng'], ['Raymond Trinh']];
  context.sweep();
  assert.equal(statusOf('Fuqun (Bill) Xing'), 'disabled', 'a coach the page hides is switched off');
  assert.deepEqual(labels(), ['Coach D', 'Coach T', 'Coach R'], 'and not offered: no times, no requests');
  coachListGrid = null;
  context.sweep();
  assert.equal(statusOf('Fuqun (Bill) Xing'), 'disabled', 'a missing list never switches a hidden coach back on');
  coachListGrid = [['shown_coach'], ['Dominic Chan'], ['Tom (Xiaoyun) Zeng']];
  grids.Coaches.splice(grids.Coaches.findIndex(line => line[0] === 'Raymond Trinh'), 1);
  context.sweep();
  assert.equal(statusOf('Raymond Trinh'), 'disabled', 'a hidden club coach missing from the tab is added switched off');
  coachListGrid = [['shown_coach'], ['dominic chan'], ['Fuqun (Bill) Xing'], ['Tom (Xiaoyun) Zeng'], ['Raymond Trinh']];
  context.sweep();
  assert.deepEqual(['Dominic Chan', 'Fuqun (Bill) Xing', 'Raymond Trinh'].map(statusOf), ['', '', ''], 'certified later: switched back on');
  assert.equal(statusOf('Retired Coach'), 'disabled', 'a coach not in the club list stays off even if the page names them');
}
// The rest of these checks use made-up coaches, which the owner manages in the Sheet: with no club list, the sweep leaves
// the Coaches tab alone.
context.CLUB_COACHES = [];
grids.Coaches.splice(1);
assert.deepEqual(timers(), ['sweep every 60']);
activeEmail = '';
assert.equal(properties.COACHING_DB_ID, 'private-book-id');
assert.equal(properties.COACHING_PUBLIC_ID, 'public-book-id');
assert.equal(grids.Requests[0].length, 30);
assert.deepEqual(grids.Schedule[0], ['date', 'day', 'start', 'end', 'coach', 'status', 'student', 'summary']);
assert.match(grids.About[0][0], /does not change any booking/);

// ---- Reading a YES or NO: any case, other words allowed, never the quoted earlier message ----
[
  ['yes', 'yes'], ['Yes', 'yes'], ['YES!', 'yes'], ['yEs please', 'yes'], ['Yes, see you Friday', 'yes'], ['y', 'yes'], ['ok yes', 'yes'],
  ['No problem, yes I can', 'yes'], ['no', 'no'], ['No thanks', 'no'], ['NO, I cannot make it', 'no'], ['n', 'no'], ['Nope', 'no'],
  ['maybe', ''], ['yes no', ''], ['No problem!', ''], ['Yesterday works', ''], ['I know', ''], ['\n\nyes\n', 'yes'],
  ['\u200bYES\u200b\r\n\r\nSent from my Galaxy', 'yes'],
  ['\u200eYES\u200e\r\n\r\nSent from my Galaxy', 'yes'],
  // HTML-only replies whose plain text runs the lines together (a real reply from a Samsung phone read this way).
  ['YESSent from my Galaxy', 'yes'], ['NoSent from my iPhone', 'no'], ['yes-------- Original message --------From: Concord', 'yes'],
  ['YesOn Sat, Oct 10, 2026 at 11:57 AM Concord Table Tennis Club <club@example.com> wrote:', 'yes'], ['I sent from my phone yes', ''], ['\u202aYES\u202c', 'yes'], ['\u2068YES\u2069', 'yes'], ['\u00a0YES\u00a0', 'yes'], ['Y\u00adES', 'yes'],
  ['Yes\n\nOn Sat, Oct 10, 2026 at 11:57 AM Concord Table Tennis Club <club@example.com> wrote:\n> Reply YES: Send\n> Reply NO: Cancel', 'yes'],
  ['no\n\nOn Sat, Oct 10, 2026 at 11:57 AM Concord Table Tennis Club <\nclub@example.com> wrote:\nReply YES: Send', 'no'],
  ['YES\n\nSent from my Galaxy\n\n-------- Original message --------\nFrom: Concord <club@example.com>\nReply YES: Send\nReply NO: Cancel', 'yes'],
  ['Yes\n________________________________\nFrom: Concord Table Tennis Club\nSent: Saturday\nReply NO: cancel', 'yes'],
  ['Yes.\n\nOn Oct 10, 2026, at 11:57 AM, Concord Table Tennis Club <club@example.com> wrote:\n\nReply NO', 'yes'],
  // Only a leading yes or no is an answer: ordinary messages that mention one are not.
  ['I am out of the office with no access to email', ''], ['Running late tonight, there is no parking', ''], ['Is there no earlier time?', ''],
  ['I have no idea what this is', ''], ['Can I bring my son? No pressure', ''], ['Yes, but I can\'t make it', ''], ['I said yes', ''],
  ['Hi, yes please', 'yes'], ['Ok, no thanks', 'no'], ['no.', 'no'], ['Y', 'yes'], ['N', 'no'], ['yes!!!', 'yes'], ['', ''],
  // A reply app in another language: our own quoted lines are never read as their words.
  ['Ja, YES\n\nAm Sa., 10. Okt. 2026 um 11:57 schrieb Concord Table Tennis Club <club@example.com>:\nConfirm your coaching request [CTTC ref 0123456789]\nReply YES: Send\nReply NO: Cancel', ''],
  ['YES\n\nAm Sa., 10. Okt. 2026 um 11:57 schrieb Concord Table Tennis Club <club@example.com>:\nReply YES: Send\nReply NO: Cancel', 'yes'],
  ['yes\n-- \nBryan\nNo calls after 9', 'yes'],
  // A greeting first, on its own line or with a name, then the answer.
  ['Hi John,\n\nYes, I can do it.', 'yes'], ['Hi,\nYes', 'yes'], ['Dear Dee,\nYes', 'yes'], ['Good morning,\n\nYes please', 'yes'], ['Hello Coach Dee,\nyes', 'yes'],
  ['Hi Dee, yes', 'yes'], ['hi yes, see you', 'yes'], ['Hey,\nno thanks', 'no'], ['Thanks!\nNo idea what this is', ''],
  // The club's name in their own words, or Outlook's divider run onto the answer, does not lose the answer.
  ['Yes, see you at Concord Table Tennis Club!', 'yes'], ['Yes - thanks Concord Table Tennis Club', 'yes'],
  ['Yes________________________________From: Concord Table Tennis Club <club@example.com>', 'yes']
].forEach(([reply, expected]) => assert.equal(context.answerOf_(reply), expected, JSON.stringify(reply)));

// The page answers each form under its own Send button (on a phone the page-top message can be far off screen), names the
// field at fault, and checks the guardian name before sending.
{
  const page = fs.readFileSync(__dirname + '/Index.html', 'utf8');
  assert.doesNotMatch(page, /show\(result\.message, result\.ok \? 'ok' : 'error'\)/, 'waitlist and change answers go through report(), next to the form');
  assert.match(page, /#message\.error \{[^}]*position: sticky; top: 0;/, 'any other error stays on screen while scrolling');
  assert.match(page, /report\(form, result\.message, 'error', result\.field, fields\)/);
  assert.match(page, /var guardian = form\.querySelector\('#guardian'\)\.value\.trim\(\);/);
  assert.match(page, /if \(minor\.checked && !guardian\)/, 'a missing guardian name is caught on the page');
  assert.match(page, /if \(!looksLikeEmail\(email\)\) \{ report\(form, 'Please enter a valid email address\.', 'error', 'email', fields\); return; \}/,
    'an email that cannot work is caught before the confirm step');
  assert.match(page, /scrollIntoView\(\{ block: 'center' \}\)/);
  assert.equal((page.match(/resetStatus\(form\);/g) || []).length, 5, 'every form, reopened, starts without an old answer');
  assert.match(page, /'class': 'field-error', id: input\.id \+ 'Error'/, 'the reason is shown right under the field at fault');
  assert.equal(context.fail_('x').field, undefined, 'fail_ without a field is unchanged');
  assert.match(page, /field\('Parent or guardian name \(required\)'/, 'the guardian field says it is required');
  assert.match(page, /@media \(prefers-reduced-motion: reduce\) \{ \.slide-open, \.slide-shut \{ animation: none; \} \}/, 'the guardian slide respects reduced motion');
  assert.match(page, /if \(guardianBox\.className === 'slide-shut'\) guardianBox\.hidden = !minor\.checked;/, 'and hides only once it has slid up, unless ticked again');
  // No emailed YES for a new request: the page asks once, showing what goes to the coach and where we will write back.
  const submitHandler = page.slice(page.indexOf("form.addEventListener('submit', function (event) {\n      event.preventDefault();\n      var slot = getChosen();"));
  assert.doesNotMatch(submitHandler.slice(0, submitHandler.indexOf('sendNow.addEventListener')), /guarded\(/, 'pressing Send request only opens the confirm step');
  assert.match(page, /el\('button', \{ type: 'button', 'data-sends': 'yes', text: 'Confirm submission' \}\)/);
  assert.match(page, /el\('button', \{ type: 'button', 'class': 'plain', text: 'Go back' \}\)/);
  assert.match(page, /'Clicking Confirm submission sends a message to ' \+ slot\.coach \+ ' to confirm the lesson and gives ' \+ slot\.coach \+ ' your contact information: the email address above and these details:'/);
  assert.match(page, /\[\['Student', name\], \['Parent', minor\.checked \? guardian : ''\], \['Mobile', phone \|\| 'not given'\]\]/, 'every detail the coach gets is listed, with the address shown large above');
  assert.match(page, /text: 'We will email the coach’s answer to:'/, 'the address we will write to is shown on its own, large, so a mistyped one is caught before it is lost');
  assert.match(page, /sendNow\.addEventListener\('click', function \(\) \{[\s\S]{0,400}?var slot = getChosen\(\);\n      sending = true;\n      closeDialog\(\);\n      if \(slot\) send\(slot\);/, 'only Confirm submission sends');
  assert.match(page, /if \(typeof dialog\.showModal === 'function'\) \{[\s\S]{0,80}\} else if \(window\.confirm\(/, 'a browser without dialogs still asks');
  assert.doesNotMatch(page, /reply(ing)? YES to the email \(or text\) we send, and the lesson is booked/, 'the page no longer asks for a YES to book');
  assert.match(page, /any time that has not started yet can be requested/);
  assert.match(page, /'Privacy: your request gives the coach your name, email, mobile number \(if given\) and note/);
  // Lesson rates: the rate the confirm box shows is the rate sent with the request; a changed rate is shown before anything is sent.
  assert.match(page, /dialog\.querySelector\('#confirmRate'\)\.textContent = slot\.rate \? rateText\(slot\) : '';/, 'the confirm box shows the rate');
  assert.match(page, /website: form\.querySelector\('#website'\)\.value, rate: slot\.rate \|\| ''\n/, 'and sends the rate it showed');
  assert.match(page, /if \(!result\.ok && result\.rateChanged && onRates\) onRates\(result\.coachId, result\.rates\);/, 'a rate changed since the page loaded is shown');
  assert.match(page, /chosen = withRate\(result, entry\);/, 'the picked time carries its rate');
  assert.match(page, /guarded\(submit, 'coachPropose', \[data\.id, wanted, wantedRates\(\)\]/, 'the coach page sends rates with the times');
}

// HTML replies are read with their own line breaks; the quoted earlier message is never read.
{
  const reply = (plain, html) => ({ getPlainBody: () => plain, getBody: () => html });
  const samsung = '<div dir="auto">YES</div><div dir="auto"><br></div><div id="composer_signature" dir="auto"><div>Sent from my Galaxy</div></div>' +
    '<div><br></div><div align="left" dir="auto"><div>-------- Original message --------</div><div>Reply YES: Send my request</div><div>Reply NO: Cancel</div></div>';
  assert.equal(context.answerOf_(context.replyText_(reply('YESSent from my Galaxy-------- Original message --------', samsung))), 'yes');
  const gmail = '<div dir="ltr">No thanks&nbsp;</div><br><div class="gmail_quote"><div>On Sat, Oct 10 the club wrote:</div><blockquote>Reply YES: Confirm<br>Reply NO: Decline</blockquote></div>';
  assert.equal(context.answerOf_(context.replyText_(reply('No thanks\n\nOn Sat, Oct 10 the club wrote:\n> Reply YES', gmail))), 'no');
  assert.equal(context.answerOf_(context.replyText_(reply('YES', ''))), 'yes', 'a plain-text reply is read as it is');
  assert.equal(context.answerOf_(context.replyText_({ getPlainBody: () => 'yes' })), 'yes', 'and so is a message with no HTML at all');
  // The status read-out never spells out a reply: only invisible characters are listed, never letters in any language.
  assert.equal(context.oddCharacters_('是的 да YES‎'), 'U+200E');
}

// ---- Coaches: only the ones the owner listed, picked from a list; no sign-in ----
assert.deepEqual(grids.Coaches[0], ['name', 'email', 'phone', 'status', 'coach_id', 'label', 'created_at', 'ask_at', 'ask_slots', 'ask_ref', 'ask_made', 'registered_at',
  'rate_50', 'rate_25', 'ask_rates', 'email_ok', 'phone_ok', 'phone_set_at', 'email_check_at'], 'the owner types the first three columns');
assert.deepEqual(run('coachList'), { ok: true, coaches: [] }, 'nobody is a coach until the owner lists them');
const annId = addCoach('Ann Coach', 'ann@example.com', '(925) 555-0101');
assert.match(annId, /^[a-f0-9]{16}$/);
assert.deepEqual([grids.Coaches[1][0], grids.Coaches[1][5]], ['Ann Coach', 'Coach A'], 'the owner only types a name: the app gives the coach an id and Coach A');
assert.deepEqual(run('coachList'), { ok: true, coaches: [{ id: annId, label: 'Coach A', ready: true, registered: false, left: 3 }] }, 'no green check until the coach is fully set up');
assert.deepEqual(run('coachBoard', annId).steps, { email: 'untested', text: 'untested', rates: 'missing', left: 3 }, 'on file is not the same as tested');
assert.equal(grids.Coaches.length, 2);
assert.equal(sent.length + replies.length, 0, 'listing a coach sends nothing');
const ann = () => textsTo('Ann Coach');
// A coach on the list who has texted the club number (COACH, or anything) can be texted back: the next check verifies them.
check();
assert.equal(run('coachBoard', annId).steps.text, 'done', "Ann's earlier text to the club number ticks her mobile");
assert.deepEqual([run('coachList').coaches[0].registered, run('coachList').coaches[0].left], [false, 2], 'but no green check until her email and rates are done too');
assert.equal(cell('Coaches', coachRow(annId), 'phone_ok'), '9255550101', 'the number that texted is kept');
assert.ok(cell('Coaches', coachRow(annId), 'registered_at'));
assert.deepEqual(verifiedTo('Ann Coach'), ['CTTC: Thanks, your mobile is confirmed for Coach Ann. To offer coaching times, open concordtabletennisclub.com/coaching.html, ' +
  'tap I am a coach and pick Coach A. We will text you here to confirm your times and lesson requests.'], 'told once, on her own thread');
check();
assert.equal(verifiedTo('Ann Coach').length, 1, 'and never again');
replies.length = 0;

// ---- Labels ----
assert.deepEqual([0, 1, 25, 26, 27, 51, 52, 701, 702].map(n => context.letters_(n)), ['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA']);

// ---- Coach times: Friday 7-10 PM and Saturday 3-6 PM only, 30 or 60 minutes, published only by a YES from the coach's phone ----
for (const [date, start, minutes, why] of [
  ['2026-10-05', '19:00', 30, 'Monday'], ['2026-10-07', '19:00', 30, 'Wednesday'], ['2026-10-08', '19:00', 30, 'Thursday'], ['2026-10-11', '15:00', 30, 'Sunday'],
  ['2026-10-09', '18:30', 30, 'before Friday 7 PM'], ['2026-10-09', '21:30', 60, 'a Friday hour ending after 10 PM'], ['2026-10-09', '22:00', 30, 'at 10 PM'],
  ['2026-10-09', '19:15', 30, 'a quarter hour'], ['2026-10-09', '19:00', 45, '45 minutes'], ['2026-10-09', '19:00', 90, '90 minutes'], ['2026-10-09', '19:00', 'x', 'junk length'],
  ['2026-10-10', '14:30', 30, 'before Saturday 3 PM'], ['2026-10-10', '17:30', 60, 'a Saturday hour ending after 6 PM'], ['2026-10-10', '18:00', 30, 'at 6 PM'],
  ['2026-02-30', '19:00', 30, 'not a date'], ['2027-01-01', '19:00', 30, 'past the end of the month after next'], ['', '', 30, 'nothing']
]) assert.equal(propose(annId, [slot(date, start, minutes)]).ok, false, 'refused: ' + why);
// The current month and the next two, Pacific time: on October 2 that is through December 31; on December 1, February opens.
assert.deepEqual(['2026-10-02', '2026-12-01', '2026-12-31', '2027-11-15'].map(day => context.lastBookable_(day)), ['2026-12-31', '2027-02-28', '2027-02-28', '2028-01-31']);
assert.equal(context.coachBoard(annId).until, 'December', 'the coach page says how far ahead');
assert.equal(context.coachBoard(annId).days.slice(-1)[0].date, '2026-12-26', 'the coach board runs to the last Saturday of December');
assert.equal(propose(annId, [slot('2026-10-09', '19:00', 30, 5)]).ok, false, 'there are four tables');
assert.equal(propose(annId, 'nonsense').ok, false);
assert.equal(propose(annId, [slot('2026-10-09', '19:00', 60), slot('2026-10-09', '19:30', 30)]).ok, false, 'times cannot overlap');
assert.match(propose(annId, [slot('2026-10-09', '19:00', 60), slot('2026-10-09', '19:30', 30)]).message, /overlap on Fri Oct 9, 7:30 PM/);
assert.equal(propose(annId, []).ok, false, 'nothing to change');
assert.equal(grids.Availability.length, 1, 'nothing invalid is saved');
assert.equal(replies.length, 0, 'and nobody is texted');
assert.equal(run('openSlots').slots.length, 0, 'nothing is shown');

const annSet = [
  slot('2026-10-09', '19:00', 60), slot('2026-10-09', '20:00', 30), slot('2026-10-09', '20:30', 60), slot('2026-10-10', '15:00', 60), slot('2026-10-10', '16:00', 30),
  slot('2026-10-23', '19:00', 60), slot('2026-10-30', '19:00', 30), slot('2026-10-02', '20:00', 30)
];
const annAsked = propose(annId, annSet);
assert.equal(annAsked.ok, true);
assert.equal(annAsked.message, 'Sent. Reply YES to the email and the text we just sent to publish these times, or NO to cancel. Nothing changes until you reply.');
const annMail = mailTo('ann@example.com').pop();
assert.match(annMail.subject, /^Confirm your coaching times \[CTTC ref [0-9A-F]{10}\]$/);
assert.match(annMail.body, /Reply YES: Publish these changes to Coach Ann's coaching times\.\nReply NO: Cancel/);
assert.match(annMail.body, /Add: Fri Oct 2 8:00-8:30 PM; Fri Oct 9 7:00-8:00 PM/);
assert.match(annMail.body, /We also texted your mobile\. You can answer either one\./);
assert.match(annMail.body, /^Action needed: reply to this email by Sunday, October 4, 2026, 10:00 AM Pacific Time\. Nothing changes until you reply\./, 'the email says when the 48 hours end');
assert.deepEqual(ann(), ['CTTC: Reply YES by Sun Oct 4, 10:00 AM to update Coach Ann\'s coaching times, or NO to cancel. Add: Fri Oct 2 8:00-8:30 PM; Fri Oct 9 7:00-8:00 PM, 8:00-8:30 PM, ' +
  '8:30-9:30 PM; Sat Oct 10 3:00-4:00 PM, 4:00-4:30 PM; Fri Oct 23 7:00-8:00 PM; Fri Oct 30 7:00-7:30 PM. Nothing changes until you reply.']);
assert.equal(grids.Availability.length, 1, 'nothing is saved before the YES');
assert.equal(run('coachBoard', annId).pending.length, 8, 'the page shows what is waiting for the YES');
say('Ann Coach', 'YES');
assert.equal(ann()[1], 'CTTC: Done. Coach Ann now has 8 upcoming coaching times (8 added, 0 removed). Students can request them at concordtabletennisclub.com/coaching.html.');
assert.equal(grids.Availability.length, 1 + 8);
assert.equal(run('coachBoard', annId).pending, null);
assert.match(propose(annId, annSet).message, /Nothing changed/, 'sending the same list again changes nothing');
assert.equal(ann().length, 2);

let view = run('coachBoard', annId);
assert.deepEqual(view.days.map(day => weekday(day.date)).filter(day => day !== 5 && day !== 6), [], 'only Fridays and Saturdays can be offered');
assert.deepEqual(view.days.slice(0, 9).map(day => day.date), ['2026-10-02', '2026-10-03', '2026-10-09', '2026-10-10', '2026-10-16', '2026-10-17', '2026-10-23', '2026-10-24', '2026-10-30']);
assert.equal(view.days.length, 26, 'every Friday and Saturday from October 2 through December');
assert.deepEqual(view.days.slice(0, 2).map(day => [day.start, day.end]), [['19:00', '22:00'], ['15:00', '18:00']]);
assert.deepEqual([view.label, view.ready, view.tables, view.textNumber], ['Coach A', true, 4, '(925) 238-3505']);
assert.equal(view.board.filter(entry => entry.mine).length, 8);
assert.doesNotMatch(JSON.stringify([view, run('coachList')]), PRIVATE, "the coach page never carries a coach's full name, email or number");

const allSlots = run('openSlots').slots;
assert.equal(allSlots.length, 8, 'every time that has not started yet is offered, tonight\'s too');
assert.deepEqual([allSlots[0].date, allSlots[0].start], ['2026-10-02', '20:00'], 'tonight at 8 PM, 10 hours away, can be requested');
// The later times; tonight's has its own checks (short notice, below).
const tonight = allSlots[0];
const slots = allSlots.slice(1);
assert.deepEqual([slots[0].date, slots[0].start, slots[0].minutes, slots[1].start, slots[1].minutes], ['2026-10-09', '19:00', 50, '20:00', 25], 'a 60 minute time is a 50 minute lesson, a 30 minute time a 25 minute one');
assert.equal(slots[0].label, 'Friday, October 9, 2026, 7:00 PM to 7:50 PM Pacific Time');
assert.equal(slots[1].time, '8:00 PM to 8:25 PM');
assert.ok(slots.every(entry => entry.coach === 'Coach Ann' && entry.table === 1), 'the public list shows only the first name and table');
assert.doesNotMatch(JSON.stringify(run('openSlots')), PRIVATE, 'the public list shows first names only, and no contact details');
assert.equal(Object.keys(slots[0]).sort().join(), 'coach,date,day,key,label,minutes,start,table,time');
assert.equal(run('openSlots').sheetUrl, setupResult.publicSheet);

// ---- The public Sheet mirrors the schedule with labels only ----
assert.equal(grids.Schedule.length, 1 + 8);
assert.deepEqual(grids.Schedule[2], ['2026-10-09', 'Friday', '7:00 PM', '7:50 PM', 'Coach Ann', 'Open', '', 'Coach Ann is available']);
assertPublicIsAnonymous();

// ---- Student requests: the time is held until the student replies YES to our email; only then is the coach asked ----
const form = (picked, extra) => Object.assign({ key: picked.key, name: 'Sam Student', email: 'sam@example.com', note: 'Left handed' }, extra);
assert.equal(run('requestSlot', form(slots[0], { name: '' })).ok, false);
assert.equal(run('requestSlot', form(slots[0], { email: 'nope' })).ok, false);
assert.deepEqual(run('requestSlot', form(slots[0], { minor: true })), { ok: false, field: 'guardian',
  message: 'Please enter the parent or guardian\'s name. For a student under 18, use the parent or guardian\'s email address.' }, 'a minor needs a guardian name');
assert.equal(run('requestSlot', form(slots[0], { minor: true, guardian: 'Mom2' })).field, 'guardian', 'the page is told which field to fix');
assert.match(run('requestSlot', form(slots[0], { minor: true, guardian: 'Mom2' })).message, /^Please check the parent or guardian name\. .*numbers are not/);
assert.equal(run('requestSlot', form(slots[0], { name: '' })).field, 'name');
assert.equal(run('requestSlot', form(slots[0], { email: 'nope' })).field, 'email');
assert.equal(run('requestSlot', form(slots[0], { phone: '123' })).field, 'phone');
// Names people really write, for a student or a guardian.
['Pat & Sam Parent', 'Smith, John', 'Pat/Sam Parent', 'Pat (mom)', 'Mary-Jane O\'Neil', 'Zo\u00eb', 'Jos\u00e9 Garc\u00eda', '\u674e\u534e'].forEach(name =>
  assert.equal(context.cleanName_(name), name, name));
['', '2Pat', '=HYPERLINK("x")', 'Pat <b>', 'Pat "P"', 'Pat2', '-Pat'].forEach(name => assert.equal(context.cleanName_(name), '', name));
// The public label is only ever one first name, whatever punctuation a name uses.
[['John/Smith', 'John'], ['John(Smith', 'John'], ['John&Smith', 'John'], ['Smith, John, Jr', 'John'], ['John,Smith', 'Smith'], ['Pat (mom)', 'Pat'],
  ['Smith, John', 'John'], ['Mary-Jane O\'Neil', 'Mary-Jane'], ['(mom) Pat', 'Pat']].forEach(([name, first]) => assert.equal(context.firstName_(name), first, name));
assert.equal(run('requestSlot', form({ key: 'f'.repeat(16) })).ok, false, 'only offered slots can be requested');
assert.equal(run('requestSlot', form({ key: undefined })).ok, false);
assert.equal(run('requestSlot', form(slots[0], { website: 'http://spam.example' })).ok, true);
assert.equal(grids.Requests.length, 1, 'rejected requests and a filled honeypot add nothing');
assert.equal(grids.Students.length, 1, 'and create no student label');
sent.length = 0;
logs.length = 0;
const first = run('requestSlot', form(slots[0], { note: '=IMPORTDATA("http://evil.example")' }));
assert.equal(first.ok, true);
assert.equal(first.label, 'Student Sam');
assert.equal(first.message, 'Request sent to Coach Ann. It is not booked until Coach Ann accepts. We emailed a copy to sam@example.com and will email you again as soon as the coach answers.');
assert.equal(first.email, 'sam@example.com', 'the page can show where we will write');
assert.equal(grids.Requests.length, 2);
assert.equal(cell('Requests', grids.Requests[1], 'note'), 'IMPORTDATA("http://evil.example")', 'a note cannot start a spreadsheet formula');
assert.equal(cell('Requests', grids.Requests[1], 'status'), 'pending', 'confirmed on the page, the request goes straight to the coach');
assert.ok(cell('Requests', grids.Requests[1], 'verified_at'), 'and the coach counts as asked from now');
assert.equal(cell('Requests', grids.Requests[1], 'expires_at'), String(clock + 48 * 3600000), 'the coach has 48 hours, the lesson being a week away');
assert.equal(cell('Requests', grids.Requests[1], 'minutes'), '60');
assert.equal(cell('Requests', grids.Requests[1], 'table'), '1');
assert.equal(cell('Requests', grids.Requests[1], 'student_label'), 'Student A');
assert.deepEqual(grids.Students[1].slice(0, 2), ['Student A', 'sam@example.com'], 'the private Students tab maps the label to the person');
assert.deepEqual(sent.map(message => message.to), ['sam@example.com', 'ann@example.com'], 'the student gets a copy and the coach the request, at once');
assert.ok(allSent.every(message => !/^(Reminder: )?Confirm your coaching request/.test(message.subject)), 'no emailed YES is asked for a new request');
const pendingStudent = mailTo('sam@example.com')[0];
assert.equal(pendingStudent.subject, 'Coaching request sent to Coach Ann (not confirmed yet)');
assert.match(pendingStudent.body, /Your request went to Coach Ann, with your contact details\. It is NOT confirmed until the coach accepts\. Nothing more is needed from you\./);
assert.match(pendingStudent.body, /When: Friday, October 9, 2026, 7:00 PM to 7:50 PM Pacific Time\nWhere: Walnut Creek Christian Academy.*\nTable: Table 1\nCoach: Coach Ann/);
assert.match(pendingStudent.body, /Coach Ann has until Sunday, October 4, 2026, 10:01 AM Pacific Time to accept\./);
assert.match(pendingStudent.body, /You will show on the site as "Student Sam"/);
assert.match(pendingStudent.body, /Did not ask for this lesson\? Someone may have typed your email address by mistake\./, 'someone given the wrong address can undo it');
assert.match(pendingStudent.htmlBody, /<td[^>]*>Table 1<\/td><td[^>]*>Table 2<\/td>/, 'the day\'s tables are drawn');
assert.match(pendingStudent.htmlBody, /<td rowspan="2" style="[^"]*#fff3b0[^"]*"><strong>&#9733; YOUR LESSON<\/strong><br>Coach Ann · 7:00 PM to 7:50 PM<br><strong>Waiting for the coach/, 'with the student\'s time highlighted');
assert.doesNotMatch(pendingStudent.body, /Ann Coach|ann@/, 'the student learns only the coach\'s first name before the lesson is confirmed');
assert.doesNotMatch(pendingStudent.body, /Payment:|Arrival:/, 'instructions come only after acceptance');
assert.doesNotMatch(pendingStudent.body, /Reply YES:|Reply NO:/, 'nothing to answer');
const pendingCoach = mailTo('ann@example.com')[0];
assert.match(pendingCoach.subject, /^Lesson request from Sam Student \[CTTC ref [0-9A-F]{10}\]$/);
assert.match(pendingCoach.body, /Sam Student asked for Friday, October 9, 2026, 7:00 PM to 7:50 PM Pacific Time at Table 1\. Note: IMPORTDATA/);
assert.match(pendingCoach.body, /Student: Sam Student, sam@example\.com\n\nYou can contact the student about the lesson before you answer\./, 'the coach gets the student\'s contact details with the request');
assert.match(pendingCoach.body, /Action needed: reply to this email by Sunday, October 4, 2026, 10:01 AM Pacific Time/);
assert.match(pendingCoach.body, /Reply YES: Confirm the lesson\.\nReply NO: Decline it\./);
assert.match(pendingCoach.body, /We are also texting your mobile about it\. You can answer either one\./);
assert.doesNotMatch(pendingCoach.body, /concordtabletennisclub\.com|script\.google/, 'a coach gets no link');
// The coach is asked by text straight away, and a bare YES or NO answers it.
assert.equal(ann()[2], 'CTTC: Lesson request from Sam Student: 50 min, Fri Oct 9, 7:00 PM, Table 1. Reply YES to confirm or NO to decline.');
// Every message sent is logged once, by kind and request, with the recipient only as a code.
const samId = cell('Requests', latestRequest('sam@example.com'), 'request_id');
const sentLogs = logs.filter(line => line.startsWith('coaching sent '));
assert.deepEqual(sentLogs.map(line => line.replace(/ to=[0-9A-F]{6}$/, '')).sort(), [
  'coaching sent email coach_emailed:pending ref=' + samId,
  'coaching sent email student_emailed:pending ref=' + samId,
  'coaching sent text coach-question ref=' + samId]);
// The same lines go to the private Log tab, after the step that says the request was made on the page.
const logTail = grids.Log.slice(-4).map(line => line.slice(1).join(' ').trim());
assert.deepEqual(logTail.slice().sort(), ['step step:pending ' + samId + ' - waiting on coach until Sunday, October 4, 2026, 10:01 AM Pacific Time, booked on the page']
  .concat(sentLogs.map(line => line.replace(/^coaching sent /, '').replace(' ref=', ' ').replace(' to=', ' '))).sort());
assert.ok(grids.Log.slice(1).every(line => /^\d{4}-\d\d-\d\dT/.test(line[0])), 'each row has its time');
// Only a YES or NO, from the address the question went to, quoting the code, after the question, answers it.
sent.length = 0;
answerMail('ann@example.com', 'Maybe, is it the east door?', pendingCoach.subject);
answerMail('pat@example.com', 'YES', pendingCoach.subject);
answerMail('"Ann" <ann@example.com>', 'YES', pendingCoach.subject.replace(/ref [0-9A-F]+/, 'ref 0123456789'));
answerMail('"Ann" <ann@example.com>', 'YES', 'Lesson request from Sam Student');
assert.equal(statusOf('sam@example.com'), 'pending', 'a maybe, a stranger, a wrong code and no code are not answers');
// ...but a reply to a real question is never silently ignored: the sender is told what to do. The club is not emailed.
assert.deepEqual(sent.map(message => [message.to.toLowerCase(), message.subject]), [
  ['ann@example.com', 'We could not read your reply'],
  ['pat@example.com', 'Your reply did not count: please answer from the right address']]);
assert.doesNotMatch(sent[1].body, /ann@example/, 'the other sender is not shown the asked address');
check();
assert.equal(sent.length, 2, 'each unanswerable reply is answered once');
// Google's cache remembers those replies were answered (6 hours); this script's propose() wipes its fake cache, so take them out.
mailbox.splice(-4);
assert.equal(run('openSlots').slots.length, 7, 'a requested slot is held');
assert.deepEqual(run('openSlots').schedule, [{ day: 'Friday, October 9, 2026', time: '7:00 PM to 7:50 PM', status: 'Waiting for Coach Ann to accept', summary: 'Student Sam requested a session with Coach Ann. Waiting for Coach Ann to accept' }]);
assert.equal(grids.Schedule.find(line => line[5] === 'Waiting for Coach Ann to accept')[7], 'Student Sam requested a session with Coach Ann. Waiting for Coach Ann to accept',
  'the public schedule says who must reply next');
assert.equal(grids.Schedule.filter(line => line[5] === 'Open').length, 7);
assertPublicIsAnonymous();
assert.equal(run('requestSlot', form(slots[0], { name: 'Pat Other', email: 'pat@example.com' })).ok, false, 'a second student cannot take the same slot');
assert.equal(grids.Students.length, 2, 'and gets no label for it');
const patFirst = book(form(slots[1], { name: 'Pat Other', email: 'pat@example.com' }));
assert.equal(patFirst.label, 'Student Pat', 'but can take another');
assert.equal(grids.Requests.length, 3);
const patSecond = book(form(slots[2], { name: 'Pat Other', email: 'pat@example.com' }));
assert.equal(patSecond.label, 'Student Pat', 'the same person keeps the same name');
assert.equal(grids.Students.length, 3);
assert.equal(run('requestSlot', form(slots[3], { name: 'Pat Other', email: 'pat@example.com' })).ok, false, 'at most two waiting requests per student');
assert.equal(ann().length, 3, 'one question at a time: the coach is not texted about Pat until Sam is answered');
assert.equal(held, 0);

// A time with a request on it is not the coach's to change.
const changed = propose(annId, annSet.map(entry => entry.start === '19:00' && entry.date === '2026-10-09' ? slot(entry.date, '19:00', 30) : entry));
assert.equal(changed.ok, false);
assert.match(changed.message, /A time with a lesson request on it cannot be changed/);
assert.equal(grids.Availability.length, 1 + 8);

// ---- Status visible on both sides, by label only ----
assert.deepEqual(run('coachBoard', annId).board.filter(entry => entry.date === '2026-10-09').map(entry => [entry.start, entry.status, entry.student]),
  [['19:00', 'requested', 'Student Sam'], ['20:00', 'requested', 'Student Pat'], ['20:30', 'requested', 'Student Pat']]);
assert.doesNotMatch(JSON.stringify(run('openSlots')), PRIVATE, "the page never shows a student's full name or contact details");

// ---- Acceptance: a YES from the coach's phone, once, with instructions for both ----
sent.length = 0;
say('Someone Else', 'YES', otherFrom);
say('Ann Coach', 'Maybe, let me check');
say('Ann Coach', 'YES', '"Ann" <ann@example.com>');
assert.equal(sent.length, 0, "someone else's YES, a reply that is not YES or NO and an email posing as a text are not answers");
assert.equal(statusOf('sam@example.com'), 'pending');
say('Ann Coach', 'Yes');
assert.equal(sent.length, 2, 'one email to each side');
for (const message of sent) {
  assert.match(message.subject, /^Lesson confirmed/);
  assert.match(message.body, /Friday, October 9, 2026, 7:00 PM to 7:50 PM Pacific Time/, 'date, time and time zone');
  assert.match(message.body, /Where: Walnut Creek Christian Academy, 2336 Buena Vista Ave, Walnut Creek, CA 94597\nTable: Table 1/, 'location and table');
  assert.match(message.htmlBody, /<a href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=Walnut%20Creek/, 'the address opens a map');
  assert.match(message.body, /Student Sam with Coach Ann|Student Sam has session with Coach Ann/);
  assert.match(message.body, /Arrival: /);
  assert.match(message.body, /Payment: /);
  assert.match(message.body, /Guidelines: /);
  assert.match(message.body, /does not add you to the results mailing list/);
}
assert.notEqual(sent[0].to, sent[1].to);
assert.match(mailTo('ann@example.com')[0].body, /Student: Sam Student, sam@example\.com/);
assert.match(mailTo('ann@example.com')[0].body, /Need to cancel\? Reply to this email/);
assert.match(mailTo('sam@example.com')[0].body, /Coach: Ann Coach\n[^]*Email: ann@example\.com\nPhone: \(925\) 555-0101/, 'once confirmed, the student gets the coach\'s contact details');
assert.match(mailTo('sam@example.com')[0].body, /1\. Open https:\/\/concordtabletennisclub\.com\/coaching\.html\n2\. Tap your time \(shown as Student Sam\)/);
assert.match(mailTo('sam@example.com')[0].htmlBody, /YOUR LESSON[^]*<strong>Confirmed<\/strong>/);
assert.doesNotMatch(mailTo('sam@example.com')[0].body, /pat@example|[?]t=/);
assert.deepEqual(ann().slice(-2), [
  'CTTC: Confirmed. Student Sam, 50 min lesson Fri Oct 9, 7:00 PM, Table 1, Walnut Creek Christian Academy, 2336 Buena Vista Ave, Walnut Creek, CA 94597. Student: Sam Student, sam@example.com.',
  'CTTC: Lesson request from Pat Other: 25 min, Fri Oct 9, 8:00 PM, Table 1. Reply YES to confirm or NO to decline.'
], 'the coach gets the plan by text, then the next question');
assert.ok(ann().every(body => !/[?]t=/.test(body)), 'never a link in a text');
assert.deepEqual(run('openSlots').schedule[0], { day: 'Friday, October 9, 2026', time: '7:00 PM to 7:50 PM', status: 'Booked', summary: 'Student Sam has session with Coach Ann' });
assert.equal(grids.Schedule.find(line => line[5] === 'Booked')[7], 'Student Sam has session with Coach Ann');
assertPublicIsAnonymous();
const confirmedCount = sent.length + replies.length;
context.sweep();
context.sweep();
check();
assert.equal(sent.length + replies.length, confirmedCount, 'repeated sweeps and checks never repeat a notification or a question');
properties.COACHING_PAYMENT_TEXT = 'Pay with the club process described here.';
properties.COACHING_ARRIVAL_TEXT = 'Come to the east door.';
assert.equal(statusOf('sam@example.com'), 'confirmed');

// ---- Decline ----
sent.length = 0;
say('Ann Coach', 'no');
assert.equal(mailTo('pat@example.com').length, 1);
assert.match(mailTo('pat@example.com')[0].subject, /not accepted/i);
assert.equal(mailTo('ann@example.com').length, 0, 'the coach is not emailed about their own answer');
assert.deepEqual(ann().slice(-2), [
  'CTTC: Declined. Student Pat was told, and Fri Oct 9, 8:00 PM is open again.',
  'CTTC: Lesson request from Pat Other: 50 min, Fri Oct 9, 8:30 PM, Table 1. Reply YES to confirm or NO to decline.'
]);
assert.equal(run('openSlots').slots.length, 6, 'the declined slot is open again');
sent.length = 0;
say('Ann Coach', 'YES');
assert.match(mailTo('pat@example.com')[0].subject, /^Lesson confirmed: 2026-10-09 20:30/);
assert.equal(mailTo('ann@example.com').length, 1);
assert.ok(grids.Schedule.some(line => line[0] === '2026-10-09' && line[5] === 'Booked' && line[7] === 'Student Pat has session with Coach Ann'));
const answered = ann().length;
say('Ann Coach', 'YES');
assert.equal(ann().length, answered, 'a YES with no question waiting does nothing');

// ---- Cancelling: tap the time, give the email address or mobile number booked with. A lesson is cancelled at once, and the
// email that says so offers UNDO, which puts it back while nobody else has the time ----
sent.length = 0;
const samKey = keyOf('sam@example.com');
assert.equal(run('studentChange', { key: samKey, action: 'cancel' }).ok, false, 'an email address or mobile number is needed');
assert.equal(run('studentChange', { key: samKey, contact: 'sam@example.com' }).ok, false, 'and a choice');
const textsBefore = ann().length;
const generic = run('studentChange', { key: samKey, action: 'cancel', contact: 'pat@example.com' });
assert.deepEqual([generic.ok, generic.cancelled], [true, true]);
assert.equal(run('studentChange', { key: samKey, action: 'cancel', contact: '(925) 555-0199' }).ok, true);
assert.equal(sent.length, 0, 'nobody else can cancel it, and is not told whose time it is');
assert.equal(statusOf('sam@example.com'), 'confirmed');
assert.deepEqual(run('studentChange', { key: samKey, action: 'cancel', contact: ' SAM@example.com ' }), generic, 'the owner gets the very same answer');
assert.deepEqual(['status', 'cancelled_by'].map(name => cell('Requests', latestRequest('sam@example.com'), name)), ['cancelled', 'student'], 'cancelled straight away, with no YES');
assert.match(cell('Requests', latestRequest('sam@example.com'), 'undo'), /^open:\d+$/);
assert.ok(!sent.some(message => /^Confirm: cancel/.test(message.subject)), 'no YES is asked for');
const cancelledNote = mailTo('sam@example.com');
assert.equal(cancelledNote.length, 1);
assert.match(cancelledNote[0].subject, /^Coaching lesson cancelled \[CTTC ref [0-9A-F]{10}\]$/, 'its code is for the UNDO');
assert.match(cancelledNote[0].body, /Done: Student Sam's lesson is cancelled\. Coach Ann has been told, and the time is open again\. Nothing more is needed from you\./);
assert.match(cancelledNote[0].body, /When: Friday, October 9, 2026, 7:00 PM to 7:50 PM Pacific Time[^]*Coach: Coach Ann/);
assert.match(cancelledNote[0].body, /Reply UNDO: Put the lesson back, if nobody has booked the time since\.\n\nTap UNDO \(or reply to this email with just UNDO\) by Monday, October 5, 2026, [0-9:]+ [AP]M Pacific Time\./,
  'UNDO counts for 3 days, or until the lesson if sooner');
assert.deepEqual([...cancelledNote[0].htmlBody.matchAll(/href="mailto:[^"]+&amp;body=([^"]+)"/g)].map(match => match[1]), ['UNDO'], 'one button: UNDO');
assert.deepEqual(mailTo('ann@example.com').map(message => message.subject), ['Lesson cancelled by Sam Student']);
assert.match(mailTo('ann@example.com')[0].body, /they can undo it while nobody else has booked the time, and we will tell you if they do/);
assert.deepEqual(ann().slice(textsBefore), ['CTTC: Student Sam cancelled the lesson on Fri Oct 9, 7:00 PM. The time is open again.']);
assert.ok(run('openSlots').slots.some(entry => entry.key === slots[0].key), 'a cancelled slot is open again');
assert.equal(run('studentChange', { key: samKey, action: 'cancel', contact: 'sam@example.com' }).ok, false, 'a cancelled lesson cannot be cancelled again');
const cancelledCount = sent.length;
context.sweep();
assert.equal(sent.length, cancelledCount, 'the cancellation notice is sent once');
// A reply that is not UNDO ("thanks!") changes nothing, and gets no "could not read your reply" email.
replyTo('sam@example.com', 'Thanks!', /^Coaching lesson cancelled/);
assert.equal(sent.length, cancelledCount);
// From another address it does not count, and the sender is told to reply UNDO from the right one.
answerMail('pat@example.com', 'UNDO', askedBy('sam@example.com', /^Coaching lesson cancelled/));
assert.equal(statusOf('sam@example.com'), 'cancelled');
assert.match(sent.pop().body, /reply from the email address the question was sent to, saying UNDO\./);
// UNDO puts it back. The next check starts while this one is still reading mail: it must not read and apply the same reply again.
overlap = () => { delete cache['check-texts']; context.checkTexts(); };
logs.length = 0;
sent.length = 0;
const textsAtUndo = ann().length;
replyTo('sam@example.com', 'Undo please', /^Coaching lesson cancelled/);
assert.equal(overlap, null);
assert.ok(logs.includes('coaching checkTexts skipped: the previous check is still running'), 'a skipped check says so in the logs');
assert.deepEqual(['status', 'cancelled_by'].map(name => cell('Requests', latestRequest('sam@example.com'), name)), ['confirmed', ''], 'the lesson is back on');
assert.match(cell('Requests', latestRequest('sam@example.com'), 'undo'), /^done:\d+$/);
assert.deepEqual(sent.map(message => [message.to, message.subject]), [['sam@example.com', 'Lesson back on: 2026-10-09 19:00'], ['ann@example.com', 'Lesson back on: 2026-10-09 19:00']]);
assert.match(sent[0].body, /Done: your lesson is back on, as it was before you cancelled it\. Coach Ann has been told\./);
assert.match(sent[0].body, /Email: ann@example\.com/, 'with the coach\'s contact, as when it was confirmed');
assert.match(sent[1].body, /Sam Student undid their cancellation: the lesson is back on, as you confirmed it\./);
assert.deepEqual(ann().slice(textsAtUndo).map(text => text.slice(0, 80)), ['CTTC: Back on: Student Sam undid the cancellation. Student Sam, 50 min lesson Fri Oct'.slice(0, 80)]);
assert.ok(!run('openSlots').slots.some(entry => entry.key === slots[0].key), 'the time is held again');
assert.equal(grids.Log.slice(1).filter(line => line[2] === 'reply:student-u:undo').pop()[5], 'applied, now confirmed');
assert.equal(grids.Log.slice(1).filter(line => line[2] === 'step:confirmed').pop()[5], 'undone by the student');
const undoneCount = sent.length;
replyTo('sam@example.com', 'UNDO', /^Coaching lesson cancelled/);
assert.equal(sent.length, undoneCount, 'a second UNDO finds nothing to answer');
// Cancelled again, and someone else books the time: UNDO cannot put it back, and the student is told why.
cancelLesson('sam@example.com');
book(form(slots[0], { name: 'Nia Other', email: 'nia@example.com' }));
sent.length = 0;
replyTo('sam@example.com', 'UNDO', /^Coaching lesson cancelled/);
assert.equal(statusOf('sam@example.com'), 'cancelled');
assert.deepEqual(sent.map(message => message.subject), ['Your coaching reply']);
assert.match(sent[0].body, /We could not put back Student Sam's lesson on Friday, October 9, 2026, 7:00 PM to 7:50 PM Pacific Time: another student has booked that time since\. It stays cancelled\./);
assert.equal(grids.Log.slice(1).filter(line => line[2] === 'reply:student-u:undo').pop()[5], 'not applied, now cancelled (another student has booked that time since)');
replyTo('ann@example.com', 'NO', /^Lesson request from Nia Other/);
// What counts as an UNDO, as people write it; and how long it counts.
for (const [text, expected] of [['UNDO', 'undo'], ['Undo please', 'undo'], ['please undo', 'undo'], ['Hi,\nUNDO', 'undo'], ['Hello\nundo', 'undo'], ['Hi Dee, undo it', 'undo'],
  ['ok, undo', 'undo'], ['UNDO\n\nSent from my iPhone', 'undo'], ['UNDOSent from my Galaxy', 'undo'], ['Thanks!', ''], ['Do not undo', ''], ['YES', ''], ['undone, thanks', '']]) {
  assert.equal(context.undoAnswer_(text), expected, JSON.stringify(text));
}
const undoWindow = (date, start) => context.undoUntil_({ status: 'cancelled', cancelled_by: 'student', undo: 'open:' + clock, date, start });
assert.equal(undoWindow('2026-10-30', '19:00'), clock + context.UNDO_MS, '3 days for a lesson further off');
assert.equal(undoWindow(pacific(clock + hours(2)).slice(0, 10), pacific(clock + hours(2)).slice(11, 16)), clock + hours(2), 'until the lesson starts, if sooner');
assert.equal(context.undoUntil_({ status: 'cancelled', cancelled_by: 'student', undo: '', date: '2026-10-30', start: '19:00' }), 0, 'none for a cancel the old way');
sent.length = 0;
cancelLesson('pat@example.com');
assert.deepEqual(mailTo('ann@example.com').map(message => message.subject), ['Lesson cancelled by Pat Other']);
assert.equal(run('openSlots').slots.length, 8);
assert.deepEqual(run('openSlots').schedule, []);
assert.ok(grids.Schedule.slice(1).every(line => line[5] === 'Open'));

// ---- Coaches can answer by email too; a student can move a lesson; NO keeps it ----
{
  const sam = book(form(slots[0], { name: 'Sam Student', email: 'sam@example.com' }));
  replyTo('ann@example.com', 'yes', /^Lesson request from Sam Student/);
  assert.equal(statusOf('sam@example.com'), 'confirmed', "the coach's emailed YES confirms it");
  assert.match(ann()[ann().length - 1], /^CTTC: Confirmed\. Student Sam, .*Student: Sam Student, sam@example\.com\.$/, 'and the text thread hears about it');
  sent.length = 0;
  const from = keyOf('sam@example.com');
  const to = run('openSlots').slots.find(entry => entry.date === '2026-10-10');
  assert.equal(run('studentChange', { key: from, action: 'move', to: 'f'.repeat(16), contact: 'sam@example.com' }).ok, false, 'only to an open time');
  assert.equal(run('studentChange', { key: from, action: 'move', to: to.key, contact: 'sam@example.com' }).ok, true);
  assert.match(sent[0].subject, /^Confirm: move your lesson \[CTTC ref/);
  assert.match(sent[0].body, /Now: Friday, October 9, 2026, 7:00 PM to 7:50 PM Pacific Time, Coach Ann, Table 1\nNew time: Saturday, October 10, 2026, 3:00 PM to 3:50 PM Pacific Time, Coach Ann, Table 1/);
  assert.match(sent[0].htmlBody, /&#10005; MOVING FROM[^]*&#8594; MOVING TO/, 'both times are marked, on their own days');
  replyTo('sam@example.com', 'No', /^Confirm: move your lesson/);
  assert.equal(statusOf('sam@example.com'), 'confirmed', 'NO keeps the lesson');
  assert.match(mailTo('sam@example.com').pop().body, /OK, nothing changed\. Student Sam's lesson on Friday, October 9, 2026, 7:00 PM to 7:50 PM Pacific Time stays as it is\./);
  clock += 11 * 60000;
  assert.equal(run('studentChange', { key: from, action: 'move', to: to.key, contact: 'sam@example.com' }).ok, true);
  replyTo('sam@example.com', 'YES', /^Confirm: move your lesson/);
  const [old, moved] = requestBy('sam@example.com').slice(-2);
  assert.deepEqual([cell('Requests', old, 'status'), cell('Requests', old, 'cancelled_by'), cell('Requests', moved, 'status'), cell('Requests', moved, 'date')],
    ['cancelled', 'move', 'pending', '2026-10-10'], 'YES releases the old time and sends the new one to the coach');
  assert.ok(mailTo('ann@example.com').some(message => message.subject === 'Lesson cancelled by Sam Student' && /moved the lesson/.test(message.body)));
  assert.match(ann()[ann().length - 1], /^CTTC: Lesson request from Sam Student: 50 min, Sat Oct 10, 3:00 PM/);
  replyTo('ann@example.com', 'NO', /^Lesson request from Sam Student/);
  assert.equal(statusOf('sam@example.com'), 'declined', "the coach's emailed NO declines it");
  assert.equal(sam.label, 'Student Sam');
  assert.equal(run('openSlots').slots.length, 8);
}

// ---- A 25 minute request on a 60 minute time splits it into two 30 minute times, either half ----
{
  const hour = run('openSlots').slots.filter(entry => entry.minutes === 50).pop();
  const half = context.endOf_(hour.start, 30);
  const sides = () => run('openSlots').board.filter(entry => entry.date === hour.date && entry.coach === hour.coach && [hour.start, half].includes(entry.start));
  const rows = grids.Availability.length;
  assert.equal(run('requestSlot', form(hour, { name: 'Ida Student', email: 'ida@example.com', length: 40 })).ok, false, 'only 25 or the offered length');
  assert.equal(grids.Availability.length, rows, 'a refused request splits nothing');
  book(form(hour, { name: 'Ida Student', email: 'ida@example.com', length: 25, start: half }));
  assert.equal(grids.Availability.length, rows + 1, 'the hour is now two half hours');
  assert.deepEqual(sides().map(entry => [entry.start, entry.slot, entry.minutes, entry.status]), [[hour.start, 30, 25, 'open'], [half, 30, 25, 'requested']],
    'the second half is held and the first is open straight away');
  const firstScreen = JSON.parse(/var INITIAL = (.*);\n/.exec(context.doGet({}).getContent())[1]).openSlots;
  assert.deepEqual(firstScreen, run('openSlots'), 'the data inlined in the page shows the split too');
  assert.deepEqual(['start', 'minutes'].map(name => cell('Requests', latestRequest('ida@example.com'), name)), [half, '30']);
  replyTo('ann@example.com', 'YES', /^Lesson request from Ida Student/);
  assert.equal(statusOf('ida@example.com'), 'confirmed');
  const first = run('openSlots').slots.find(entry => entry.key === sides()[0].key);
  assert.equal(run('requestSlot', form(first, { name: 'Jo Student', email: 'jo@example.com', length: 50 })).ok, false, 'the open half is a 30 minute time now');
  book(form(first, { name: 'Jo Student', email: 'jo@example.com', length: 25 }));
  assert.deepEqual(sides().map(entry => entry.status), ['requested', 'booked']);
  cancelLesson('ida@example.com');
  assert.deepEqual(sides().map(entry => [entry.slot, entry.status]), [[30, 'requested'], [30, 'open']], 'a cancelled half reopens as a 30 minute time');
  assert.equal(run('requestSlot', form(hour, { name: 'Kai Student', email: 'kai@example.com', length: 25, start: half })).ok, false, 'the old hour key is no longer offered whole');
  replyTo('ann@example.com', 'NO', /^Lesson request from Jo Student/);
  assert.deepEqual(sides().map(entry => entry.status), ['open', 'open']);
}

// ---- Two 30 minute times in a row, booked together as one hour (a 50 minute lesson) ----
{
  const open = () => run('openSlots').slots;
  const next = x => open().find(o => o.minutes === 25 && x.minutes === 25 && o.coach === x.coach && o.date === x.date && o.table === x.table && o.start === context.endOf_(x.start, 30));
  const a = open().find(x => next(x));
  const b = next(a);
  assert.ok(a && b, 'two open half hours in a row');
  const pair = { key: a.key + '+' + b.key };
  const hour = context.rangeLabel_(a.start, 60);
  const both = () => run('openSlots').board.filter(entry => [a.key, b.key].includes(entry.key)).map(entry => [entry.status, entry.time]);
  const rows = grids.Availability.length;
  assert.equal(run('requestSlot', form(pair, { name: 'Lu Student', email: 'lu@example.com', length: 25 })).ok, false, 'a pair is only ever a 50 minute lesson');
  assert.equal(run('requestSlot', form({ key: b.key + '+' + a.key }, { name: 'Lu Student', email: 'lu@example.com', length: 50 })).ok, false, 'the first time first');
  const far = open().find(x => !(x.date === a.date && x.coach === a.coach));
  if (far) assert.equal(run('requestSlot', form({ key: a.key + '+' + far.key }, { name: 'Lu Student', email: 'lu@example.com', length: 50 })).ok, false, 'only back to back, one coach, one table');
  assert.equal(grids.Availability.length, rows, 'a refused request changes no times');
  book(form(pair, { name: 'Lu Student', email: 'lu@example.com', length: 50 }));
  assert.equal(grids.Availability.length, rows, 'the two times stay as they are: the request covers both');
  assert.deepEqual(['start', 'minutes'].map(name => String(cell('Requests', latestRequest('lu@example.com'), name))), [a.start, '60']);
  assert.deepEqual(both(), [['requested', hour], ['requested', hour]], 'both show as held, each with the whole hour');
  assert.ok(!open().some(x => x.key === a.key || x.key === b.key));
  assert.match(ann()[ann().length - 1], /^CTTC: Lesson request from Lu Student: 50 min, /, 'the coach is asked for a 50 minute lesson');
  replyTo('ann@example.com', 'YES', /^Lesson request from Lu Student/);
  assert.equal(statusOf('lu@example.com'), 'confirmed');
  assert.deepEqual(both().map(entry => entry[0]), ['booked', 'booked']);
  // Mine on either half finds the lesson; cancelled, both reopen as 30 minute times.
  assert.equal(run('studentChange', { key: b.key, action: 'cancel', contact: 'lu@example.com' }).ok, true);
  assert.equal(statusOf('lu@example.com'), 'cancelled');
  assert.deepEqual(both(), [['open', a.time], ['open', b.time]]);

  // A lesson moved onto the pair becomes the hour.
  const elsewhere = open().find(x => x.key !== a.key && x.key !== b.key && x.minutes === 25);
  book(form(elsewhere, { name: 'Mo Student', email: 'mo@example.com', length: 25 }));
  replyTo('ann@example.com', 'YES', /^Lesson request from Mo Student/);
  const before = sent.length;
  assert.equal(run('studentChange', { key: elsewhere.key, action: 'move', to: pair.key, contact: 'mo@example.com' }).ok, true);
  const ask = mailTo('mo@example.com', before).pop();
  assert.match(ask.subject, /^Confirm: move your lesson/);
  assert.ok(ask.body.includes('New time: ' + context.dayLabel_(a.date) + ', ' + hour + ' Pacific Time'), 'the email names the whole hour');
  replyTo('mo@example.com', 'YES', /^Confirm: move your lesson/);
  const moved = latestRequest('mo@example.com');
  assert.deepEqual(['status', 'start', 'minutes'].map(name => String(cell('Requests', moved, name))), ['pending', a.start, '60']);
  assert.deepEqual(both().map(entry => entry[0]), ['requested', 'requested']);
  replyTo('ann@example.com', 'NO', /^Lesson request from Mo Student/);
  assert.deepEqual(both().map(entry => entry[0]), ['open', 'open'], 'declined, both reopen');
}

// ---- A request the coach has not answered yet is cancelled at once on the page, with no YES ----
{
  const picked = run('openSlots').slots.find(x => x.coach === 'Coach Ann');
  book(form(picked, { name: 'Rhea Student', email: 'rhea@example.com' }));
  assert.equal(statusOf('rhea@example.com'), 'pending');
  const from = sent.length;
  const texts = ann().length;
  const answer = run('studentChange', { key: picked.key, action: 'cancel', contact: 'someone@example.com' });
  assert.deepEqual([answer.ok, answer.cancelled], [true, true]);
  assert.equal(statusOf('rhea@example.com'), 'pending', 'someone else\'s address changes nothing');
  assert.equal(sent.length, from, 'and sends nothing');
  assert.deepEqual(run('studentChange', { key: picked.key, action: 'cancel', contact: 'rhea@example.com' }), answer, 'the owner gets the very same answer');
  assert.deepEqual(['status', 'cancelled_by'].map(name => cell('Requests', latestRequest('rhea@example.com'), name)), ['cancelled', 'withdrawn'], 'cancelled straight away');
  assert.ok(!sent.slice(from).some(message => /^Confirm: cancel/.test(message.subject)), 'no YES is asked for');
  const toRhea = mailTo('rhea@example.com', from).map(message => message.subject);
  assert.deepEqual(toRhea, ['Coaching request cancelled']);
  assert.match(mailTo('rhea@example.com', from)[0].body, /your request for a lesson with Coach Ann on .* is cancelled\. You were not booked/);
  const toAnn = mailTo('ann@example.com', from);
  assert.deepEqual(toAnn.map(message => message.subject), ['Request withdrawn by Rhea Student']);
  assert.match(toAnn[0].body, /cancelled their request for .* before you answered\. No need to reply to it\./);
  assert.match(ann().slice(texts).join('\n'), /^CTTC: Student Rhea cancelled their request for .*\. No need to answer it\./);
  assert.equal(run('openSlots').board.find(entry => entry.key === picked.key).status, 'open', 'the time is open again');
  // The coach's YES to the old request, read afterwards, books nothing.
  replyTo('ann@example.com', 'YES', /^Lesson request from Rhea Student/);
  assert.equal(statusOf('rhea@example.com'), 'cancelled');
  assert.equal(mailTo('rhea@example.com', from)[0].subject, 'Coaching request cancelled', 'a request never confirmed has no UNDO');
  // A move still needs the student's emailed YES; cancelling instead goes ahead at once and drops the move that waited.
  book(form(picked, { name: 'Rhea Student', email: 'rhea@example.com' }));
  replyTo('ann@example.com', 'YES', /^Lesson request from Rhea Student/);
  const moveTo = run('openSlots').slots.find(x => x.coach === 'Coach Ann' && x.key !== picked.key);
  const before = sent.length;
  assert.equal(run('studentChange', { key: picked.key, action: 'move', to: moveTo.key, contact: 'rhea@example.com' }).cancelled, undefined);
  assert.deepEqual(['status', 'change'].map(name => cell('Requests', latestRequest('rhea@example.com'), name)), ['confirmed', 'move:' + moveTo.key], 'nothing moves until the YES');
  assert.match(mailTo('rhea@example.com', before).pop().subject, /^Confirm: move your lesson/);
  assert.equal(run('studentChange', { key: picked.key, action: 'cancel', contact: 'rhea@example.com' }).cancelled, true);
  assert.deepEqual(['status', 'change'].map(name => cell('Requests', latestRequest('rhea@example.com'), name)), ['cancelled', '']);
  const told = sent.length;
  replyTo('rhea@example.com', 'YES', /^Confirm: move your lesson/);
  assert.equal(requestBy('rhea@example.com').filter(line => cell('Requests', line, 'status') !== 'cancelled').length, 0, 'the YES to the dropped move books nothing');
  assert.equal(sent.length, told, 'that question is closed');
}

// ---- One time (2026-11-04): a YES meant for everything waiting counts for the two cancellations asked just before it ----
{
  const zoe = 'zoe@example.com';
  const codeOf = line => context.bookingCode_({ request_id: cell('Requests', line, 'request_id') });
  const statuses = () => requestBy(zoe).map(line => cell('Requests', line, 'status'));
  const [first, second, third] = run('openSlots').slots.filter(entry => entry.coach === 'Coach Ann');
  for (const picked of [first, second]) {
    book(form(picked, { name: 'Zoe Student', email: zoe }));
    replyTo('ann@example.com', 'YES', /^Lesson request from Zoe Student/);
  }
  assert.deepEqual(statuses(), ['confirmed', 'confirmed']);
  for (const picked of [first, second]) askedCancel(picked.key, zoe);
  clock += 60000;
  book(form(third, { name: 'Zoe Student', email: zoe }));
  assert.deepEqual(statuses(), ['confirmed', 'confirmed', 'pending'], 'her new request went to the coach; the cancellations still wait');
  const [a, b, c] = requestBy(zoe);
  const plan = context.ONE_TIME_YES_TO_ALL;
  context.ONE_TIME_YES_TO_ALL = { property: 'ONE_TIME_TEST', answered: codeOf(c), also: [codeOf(a), codeOf(b), '000000'] };
  sent.length = 0;
  context.sweep();
  assert.deepEqual(statuses(), ['cancelled', 'cancelled', 'pending'], 'the sweep applies her YES to both cancellations');
  assert.deepEqual(requestBy(zoe).slice(0, 2).map(line => [cell('Requests', line, 'cancelled_by'), cell('Requests', line, 'change')]), [['student', ''], ['student', '']]);
  assert.deepEqual(mailTo('ann@example.com').map(message => message.subject), ['Lesson cancelled by Zoe Student', 'Lesson cancelled by Zoe Student'], 'the coach is told, as for any cancellation');
  assert.deepEqual(mailTo(zoe).map(message => message.subject), ['Coaching lesson cancelled', 'Coaching lesson cancelled']);
  assert.deepEqual(grids.Log.slice(1).filter(line => line[2] === 'one-time-yes-to-all').map(line => line[5]),
    ['applying, from the YES to ' + codeOf(c), 'applying, from the YES to ' + codeOf(c), 'skipped: not found, from the YES to ' + codeOf(c)], 'each step is logged');
  assert.equal(grids.Log.slice(1).filter(line => line[2] === 'reply:student-c:yes' && line[3] === cell('Requests', a, 'request_id')).pop()[5], 'applied, now cancelled');
  assert.ok(properties.ONE_TIME_TEST);
  const count = sent.length;
  context.sweep();
  assert.equal(sent.length, count, 'it runs once');
  context.ONE_TIME_YES_TO_ALL = plan;
  replyTo('ann@example.com', 'NO', /^Lesson request from Zoe Student/);
  assert.deepEqual(statuses(), ['cancelled', 'cancelled', 'declined']);
}

// ---- Everything waiting, in one email: YES does it all, YES to ONLY THIS just that email's own item ----
{
  // Tapping an answer button: the mail app opens a new message to the club with the subject and the answer filled in, and the
  // phone adds its signature.
  const tap = (message, answer, from = message.to) => {
    const links = [...message.htmlBody.matchAll(/href="(mailto:[^"]+)"/g)].map(match => new URL(match[1].replace(/&amp;/g, '&')));
    const link = links.find(url => url.searchParams.get('body') === answer);
    assert.ok(link, 'the email has a ' + answer + ' button');
    assert.equal(link.pathname, 'owner@example.com', 'the button replies to the club');
    assert.equal(link.searchParams.get('subject'), 'Re: ' + message.subject, 'with the subject, so its code');
    clock += 60000;
    const at = clock;
    const id = 'e' + messageCount++;
    mailbox.push({ getId: () => id, getFrom: () => from, getSubject: () => link.searchParams.get('subject'), getDate: () => new Date(at),
      getPlainBody: () => link.searchParams.get('body') + '\n\nSent from my iPhone' });
    check();
  };
  const lessons = email => requestBy(email).map(line => [cell('Requests', line, 'status'), cell('Requests', line, 'change')]);
  const latest = (email, pattern) => mailTo(email).filter(message => pattern.test(message.subject)).pop();
  const open = () => run('openSlots').slots.filter(entry => entry.coach === 'Coach Ann');
  const confirmedPair = email => {
    const picked = open().slice(0, 2);
    for (const entry of picked) {
      book(form(entry, { name: 'Mia Student', email }));
      replyTo('ann@example.com', 'YES', /^Lesson request from Mia Student/);
    }
    return picked;
  };

  // The case of Nov 3 2026: two cancellations, then a new request, then one YES to the newest email. Cancels no longer wait for
  // a YES (November 2026), so these are cancels asked the old way, still waiting when that changed; moves list the same way.
  const mia = 'mia@example.com';
  const [one, two] = confirmedPair(mia);
  sent.length = 0;
  askedCancel(one.key, mia);
  const first = sent[0];
  assert.match(first.subject, /^Confirm: cancel your lesson \[CTTC ref [0-9A-F]{10}\]$/, 'one thing waiting: the email is as before');
  assert.match(first.body, /Reply YES: Cancel the lesson and release the time\.\nReply NO: Keep the lesson as it is\./);
  assert.doesNotMatch(first.body, /ONLY THIS/);
  assert.equal([...first.htmlBody.matchAll(/href="mailto:/g)].length, 2, 'with a button for each answer');
  askedCancel(two.key, mia);
  const second = sent[1];
  assert.match(second.subject, /^Confirm: cancel your lesson \[CTTC ref [0-9A-F]{10}\]$/);
  assert.notEqual(second.subject, first.subject);
  assert.match(second.body, /Action needed: 2 things are waiting for your YES\. One reply answers them all\. Nothing changes until you reply\.\n\n1\. CANCEL: Cancel Student Mia's lesson with Coach Ann: [^\n]+\.\n2\. CANCEL: Cancel Student Mia's lesson with Coach Ann: [^\n]+\. \(THIS EMAIL\)\n\nReply YES: Do all 2 above\.\nReply YES to ONLY THIS: Do only #2 \(cancel that lesson\)\. #1 stays waiting\.\nReply NO: Do not do #2: keep that lesson\. #1 stays waiting\./,
    'the second lists both, numbered, with the three answers');
  // The board shows a cancellation that waits for the student.
  const board = run('openSlots');
  const held = board.board.filter(entry => [one.key, two.key].includes(entry.key));
  assert.deepEqual(held.map(entry => [entry.status, entry.change, entry.step]), [['booked', 'cancel', 'Cancel requested: waiting for Student Mia to confirm'], ['booked', 'cancel', 'Cancel requested: waiting for Student Mia to confirm']]);
  assert.ok(board.schedule.some(entry => entry.summary === 'Student Mia has session with Coach Ann. Cancel requested: waiting for Student Mia to confirm'), 'and so does the schedule list');
  assert.deepEqual(run('coachBoard', annId).board.filter(entry => entry.student === 'Student Mia').map(entry => entry.change), ['cancel', 'cancel'], 'and the coach page');
  assertPublicIsAnonymous();
  // Her new request goes straight to the coach; its email to her lists the two cancellations still waiting for her YES.
  const [three] = open().filter(entry => entry.date >= two.date && entry.start > two.start || entry.date > two.date);
  sent.length = 0;
  assert.equal(run('requestSlot', form(three, { name: 'Mia Student', email: mia })).ok, true);
  assert.deepEqual(lessons(mia).slice(-3), [['confirmed', 'cancel'], ['confirmed', 'cancel'], ['pending', '']], 'the request is with the coach; the cancellations wait');
  const newest = latest(mia, /^Coaching request sent to Coach Ann/);
  assert.match(newest.subject, /^Coaching request sent to Coach Ann \(not confirmed yet\) \[CTTC ref [0-9A-F]{10}\]$/, 'it can be answered');
  assert.match(newest.body, /^Hello Mia Student,\n\nThanks\. Your request went to Coach Ann, with your contact details\.[^\n]*\n\nStill waiting for your YES: 2 things, below\. Nothing changes until you reply\.\n\n1\. CANCEL: [^\n]+\n2\. CANCEL: [^\n]+\n\nReply YES: Do all 2 above\.\n\nTap an answer to start a reply with it filled in, then press Send\. Or reply to this email with just YES\. Send it from this email address\./,
    'everything waiting, in one email, before the details');
  assert.equal((newest.body.match(/^Reply YES: /gm) || []).length, 1, 'one set of answers');
  assert.doesNotMatch(newest.body, /NEW REQUEST|ONLY THIS|Reply NO/, 'the new request is not something to answer');
  assert.deepEqual([...newest.htmlBody.matchAll(/href="mailto:[^"]+&amp;body=([^"]+)"/g)].map(match => decodeURIComponent(match[1])), ['YES']);
  assert.doesNotMatch(newest.htmlBody.replace(/Mia Student|mailto:owner@example\.com/g, ''), PRIVATE);
  // She taps YES: both cancellations, as she meant.
  sent.length = 0;
  tap(newest, 'YES');
  assert.deepEqual(lessons(mia).slice(-3), [['cancelled', ''], ['cancelled', ''], ['pending', '']], 'one YES did both');
  assert.deepEqual(mailTo('ann@example.com').map(message => message.subject), ['Lesson cancelled by Mia Student', 'Lesson cancelled by Mia Student'], 'the coach hears about both');
  assert.deepEqual(mailTo(mia).map(message => message.subject), ['Coaching lesson cancelled', 'Coaching lesson cancelled']);
  assert.ok(mailTo(mia).every(message => !/Still waiting for your YES|\[CTTC ref/.test(message.subject + message.body)), 'nothing is left waiting, so nothing more is listed');
  assert.deepEqual(grids.Log.slice(1).filter(line => line[2] === 'reply:student-b:yes').pop()[5], 'listed 2, done 2');
  assert.equal(run('openSlots').board.filter(entry => entry.change).length, 0);
  replyTo('ann@example.com', 'NO', /^Lesson request from Mia Student/);

  // YES to ONLY THIS does just that email's own item; the next email lists what still waits, and its YES does that.
  const ned = 'ned@example.com';
  const [lesson, other] = confirmedPair(ned);
  clock += 11 * 60000;
  askedCancel(lesson.key, ned);
  sent.length = 0;
  askedCancel(other.key, ned);
  const both = latest(ned, /^Confirm: cancel your lesson/);
  assert.match(both.body, /Reply YES to ONLY THIS: Do only #2 \(cancel that lesson\)\. #1 stays waiting\./);
  tap(both, 'YES to ONLY THIS');
  assert.deepEqual(lessons(ned).slice(-2).map(line => line.join(' ').trim()), ['confirmed cancel', 'cancelled'], 'only that email\'s cancellation went ahead');
  const follow = latest(ned, /^Coaching lesson cancelled/);
  assert.match(follow.subject, /^Coaching lesson cancelled \[CTTC ref [0-9A-F]{10}\]$/, 'the follow-up can be answered too');
  assert.match(follow.body, /Still waiting for your YES: one thing, below\. Nothing changes until you reply\.\n\n1\. CANCEL: Cancel Student Mia's lesson with Coach Ann: [^\n]+\.\n\nReply YES: Do #1 \(cancel that lesson\)\.\n\nTap an answer to start a reply with it filled in, then press Send\. Or reply to this email with just YES\./);
  assert.doesNotMatch(follow.body, /ONLY THIS|Reply NO/, 'an email that asks nothing of its own offers YES only');
  replyTo(ned, 'Yes, but only the Friday one', /^Coaching lesson cancelled/);
  assert.equal(lessons(ned)[0][1], 'cancel', 'an unclear yes to a list changes nothing');
  assert.match(mailTo(ned).pop().subject, /^We could not read your reply$/);
  replyTo(ned, 'yes', /^Coaching lesson cancelled/);
  assert.deepEqual(lessons(ned)[0], ['cancelled', ''], 'the YES to the follow-up did what it listed');

  // NO to a list declines just that email's own item; an earlier email still answers its own.
  const ora = 'ora@example.com';
  const [early, late] = confirmedPair(ora);
  askedCancel(early.key, ora);
  const alone = latest(ora, /^Confirm: cancel your lesson/);
  askedCancel(late.key, ora);
  const pair = latest(ora, /^Confirm: cancel your lesson/);
  tap(pair, 'NO');
  assert.deepEqual(lessons(ora), [['confirmed', 'cancel'], ['confirmed', '']], 'NO kept the second lesson, and the first still waits');
  assert.match(mailTo(ora).pop().body, /OK, nothing changed\. Student Mia's lesson on [^\n]+ stays as it is\.[^]*Still waiting for your YES: one thing[^]*1\. CANCEL: /, 'the reply lists what still waits');
  tap(alone, 'YES');
  assert.deepEqual(lessons(ora), [['cancelled', ''], ['confirmed', '']], 'the first email still did its own');
  clock += 11 * 60000;
  cancelLesson(ora);
  assert.deepEqual(lessons(ora).map(line => line[0]), ['cancelled', 'cancelled']);

  // A newer ask replaces a conflicting older one, once the student says YES to it, and its email shows the change.
  const tia = 'tia@example.com';
  const tiaForm = entry => form(entry, { name: 'Tia Student', email: tia });
  const [seven] = open();
  book(tiaForm(seven));
  replyTo('ann@example.com', 'YES', /^Lesson request from Tia Student/);
  sent.length = 0;
  askedCancel(seven.key, tia);
  const cancelAsk = sent.pop();
  const moveTo = open().filter(entry => entry.date !== seven.date).pop();
  clock += 60000;
  assert.equal(run('studentChange', { key: seven.key, action: 'move', to: moveTo.key, contact: tia }).ok, true, 'a different change goes through at once');
  const moveAsk = sent.pop();
  assert.match(moveAsk.subject, /^Confirm: move your lesson \[CTTC ref/);
  assert.match(moveAsk.body, /This replaces your earlier request: Cancel it \(replaced\) → Move it to [^\n]+ with Coach Ann\. Only this newer request counts now; the earlier email no longer does\./);
  assert.match(moveAsk.htmlBody, /<del style="color:#8a3b2b;">Cancel it<\/del> → <ins style="color:#1f6b3a;font-weight:700;text-decoration:none;">Move it to /, 'struck through and in bold, as the desk shows a change');
  tap(cancelAsk, 'YES');
  assert.deepEqual(lessons(tia), [['confirmed', 'move:' + moveTo.key]], 'a YES to the replaced question changes nothing');
  assert.match(mailTo(tia).pop().body, /you have since replaced that request with a newer one, so nothing changed\. Please answer the newer email\./);
  assert.equal(grids.Log.slice(1).filter(line => line[2] === 'reply:student-r:yes').pop()[5], 'not applied, replaced');
  tap(moveAsk, 'NO');
  assert.deepEqual(lessons(tia), [['confirmed', '']], 'NO to the newer one keeps the lesson; the earlier ask is not brought back');
  // Another coach at the same time: a request for it no longer replaces her lesson (that would cancel it without her YES).
  // She is told to move it instead, and nothing changes.
  const kitId = addCoach('Kit Coach', 'kit@example.com', '(925) 555-0103');
  publish(kitId, 'Kit Coach', [slot(seven.date, seven.start, 60, 2)]);
  const kit = run('openSlots').slots.find(entry => entry.coach === 'Coach Kit');
  sent.length = 0;
  assert.deepEqual(run('requestSlot', tiaForm(kit)), { ok: false, message: 'Student Tia already has a lesson at that time: ' + seven.day + ', ' + seven.time + '. ' +
    'To change it, tap that time on the schedule and choose Move it to another time.' });
  assert.deepEqual(lessons(tia), [['confirmed', '']], 'her lesson is untouched');
  assert.equal(sent.length, 0, 'and nobody is emailed');
  assert.ok(run('openSlots').slots.some(entry => entry.key === kit.key), 'the other time stays open');
  // Another student booked from the same address (a brother, say) can have the other table at that time.
  assert.equal(run('requestSlot', form(kit, { name: 'Tom Student', email: tia })).ok, true);
  replyTo('kit@example.com', 'NO', /^Lesson request from Tom Student/);
  clock += 11 * 60000;
  cancelLesson(tia);
  assert.deepEqual(lessons(tia).map(line => line[0]), ['cancelled', 'declined']);
  grids.Coaches.find(line => line[4] === kitId)[3] = 'disabled';
  grids.Availability.splice(1, grids.Availability.length, ...grids.Availability.slice(1).filter(line => line[1] !== kitId));

  // What counts as which answer, as people write it.
  const answers = [['YES', 'yes'], ['YES to ONLY THIS', 'only'], ['yes to only this, not the others', 'only'], ['Yes, only this one', 'only'], ['yes just this', 'only'],
    ['Only this', 'only'], ['only this one.', 'only'], ['Hi,\nYES to ONLY THIS', 'only'], ['YES to ONLY THIS\n\nSent from my iPhone', 'only'], ['YES to ONLY THISSent from my Galaxy', 'only'],
    ['Only this week works for me', ''], ['Yes to all', 'yes'], ['yes, both', 'yes'], ['Yes please', 'yes'], ['NO', 'no'], ['No thanks', 'no']];
  for (const [text, expected] of answers) assert.equal(context.replyAnswer_(text, true), expected, JSON.stringify(text));
  assert.equal(context.replyAnswer_('Yes, only the Saturday one', true), '', 'to a list, a yes with "only" is unclear');
  assert.equal(context.replyAnswer_('Yes, but call me first', true), '');
  assert.equal(context.replyAnswer_('Yes, but call me first', false), 'yes', 'to one question it is the usual yes');
  assert.equal(context.ownWords_('YES to ONLY THIS\n\nReply YES to ONLY THIS: Do only #2'), 'YES to ONLY THIS', 'our own answer lines, quoted, are cut off');

  // ---- The owner's daily summary: what waits for a YES, and how many were confirmed the day before ----
  context.SUMMARY_HOUR = SUMMARY_HOUR;
  const day = pacific(clock).slice(0, 10);
  const next = context.addDays_(day, 1);
  assert.equal(run('studentChange', { key: open()[0].key, action: 'cancel', contact: ora }).ok, false, 'nothing of hers is held now');
  const [pip] = confirmedPair('pip@example.com');
  clock += 11 * 60000;
  askedCancel(pip.key, 'pip@example.com');
  const summaries = () => sent.filter(message => message.to === context.SUMMARY_TO);
  sent.length = 0;
  context.SUMMARY_HOUR = Number(pacific(clock).slice(11, 13)) + 1;
  context.sweep();
  assert.equal(summaries().length, 0, 'not before the hour');
  context.SUMMARY_HOUR = SUMMARY_HOUR;
  context.sweep();
  assert.equal(summaries().length, 1, 'the first sweep after it sends one');
  assert.match(context.SUMMARY_TO, /^[a-z0-9.]+@gmail\.com$/, "to the owner's address");
  context.sweep();
  assert.equal(summaries().length, 1, 'once a day');
  properties.SUMMARY_EMAIL = 'other@example.com';
  delete properties.SUMMARY_SENT;
  context.sweep();
  assert.equal(sent.pop().to, 'other@example.com', 'a SUMMARY_EMAIL property sends it elsewhere');
  delete properties.SUMMARY_EMAIL;
  // Tomorrow's summary, as it reads today's log.
  const tomorrow = context.summaryOf_(clock, next);
  const summary = { subject: tomorrow.subject, body: tomorrow.lines.filter(Boolean).map(context.blockText_).join('\n\n') };
  const tally = kind => grids.Log.slice(1).filter(line => line[2] === 'reply:' + kind + ':yes' && /^applied/.test(line[5]) && pacific(Date.parse(line[0])).slice(0, 10) === day).length;
  const confirmed = ['student-v', 'coach-request', 'student-c', 'coach-slots'].reduce((total, kind) => total + tally(kind), 0);
  assert.ok(confirmed >= 10);
  assert.match(summary.subject, new RegExp('^CTTC daily summary: \\d+ waiting for a YES, ' + confirmed + ' confirmed yesterday$'));
  assert.match(summary.body, /The volunteer app has not reported yet, so it is not in this summary\./, 'until the volunteer app writes its part');
  assert.match(summary.body, /COACHING: WAITING ON STUDENTS \(\d+\)\n\n(\d+\. [^\n]+\n)*\d+\. Cancel: Mia Student with Coach Ann, [^\n]+ \(booking [0-9A-F]{6}\)\. Asked \d+ min ago; waits until the student answers\./, 'a cancellation waiting, with its booking code and age');
  // New requests are no YES answers any more: they are counted from the step the page's request starts with.
  const steps = (kind, detail) => grids.Log.slice(1).filter(line => line[2] === kind && detail.test(line[5]) && pacific(Date.parse(line[0])).slice(0, 10) === day).length;
  const booked = steps('step:pending', /booked on the page/);
  assert.ok(booked >= 10);
  assert.ok(steps('step:cancelled', /cancelled on the page/) >= 5 && steps('step:confirmed', /undone by the student/) >= 1, 'page cancels and UNDOs are counted too');
  assert.equal(tally('student-v'), 0, 'no new request waits for the student\'s YES');
  assert.match(summary.body, new RegExp('Confirmed: ' + confirmed + ' YES answers applied\\nNew requests: ' + booked + ' sent to the coach from the page\\nLessons: ' + tally('coach-request') +
    ' accepted by the coach\\nNo answer: ' + steps('step:expired', /coach did not answer/) + ' requests expired without the coach\'s answer\\nCancels and moves: ' + steps('step:cancelled', /cancelled on the page/) + ' lessons cancelled on the page \\(' +
    steps('step:confirmed', /undone by the student/) + ' put back by UNDO\\), ' + tally('student-c') + ' confirmed by the student\'s YES'), 'yesterday, by kind');
  assert.match(summary.body, /One reply for a list: [1-9]\d* replies to an email listing several things/);
  assert.match(summary.body, /The log does not reach back to the start of yesterday/, 'the test log starts that day, and the summary says so');
  // With nothing waiting, it says so.
  const rows = context.rows_;
  context.rows_ = name => (name === 'Requests' || name === 'Coaches' ? [] : rows(name));
  const quiet = JSON.parse(JSON.stringify(context.summaryOf_(clock, next)));
  context.rows_ = rows;
  assert.match(quiet.subject, /^CTTC daily summary: nothing waiting, \d+ confirmed yesterday$/);
  assert.deepEqual(quiet.lines.slice(0, 5), [{ callout: '**Nothing is waiting for an emailed YES.**', tone: 'good' }, { heading: 'Coaching: waiting on students (0)' }, 'None.', { heading: 'Coaching: waiting on coaches (0)' }, 'None.']);
  // The volunteer app's part, as it writes it: what waits for volunteers and the club, who has several things waiting, yesterday's counts.
  digestGrid = [['kind', 'day', 'text'], ['updated', next, new Date(clock - 30 * 60000).toISOString()],
    ['waiting', next, '**Vol One:** 2 shifts to confirm (first Sat Dec 12, Table/barrier setup). Asked 3 h ago; released Sun Dec 13, 9:00 AM without a YES.'],
    ['waiting', next, '**Vol One:** drop Lock-up on Mon Dec 14. Asked 1 h ago; open until Wed Dec 16, 8:00 AM.'],
    ['club', next, 'Approve the email for Vol Two (reply to "Approve an email for staff sign-ups"). Asked 2 h ago.'],
    ['several', next, 'Vol One has 2 things waiting at once.'],
    ['day', day, JSON.stringify({ signups: 4, confirmed: 3, released: 1, expired: 0, dropped: 2, lists: 1, approved: 1, complete: true })]];
  const withVolunteers = JSON.parse(JSON.stringify(context.summaryOf_(clock, next)));
  const bothBody = withVolunteers.lines.filter(Boolean).map(context.blockText_).join('\n\n');
  assert.match(withVolunteers.subject, new RegExp('^CTTC daily summary: \\d+ waiting for a YES, ' + (confirmed + 3) + ' confirmed yesterday$'), 'both apps in the totals');
  assert.match(bothBody, /VOLUNTEERS: WAITING ON VOLUNTEERS \(2\)\n\n1\. Vol One: 2 shifts to confirm [^\n]+\n2\. Vol One: drop Lock-up [^\n]+\n\nVOLUNTEERS: WAITING ON THE CLUB \(1\)\n\n1\. Approve the email for Vol Two/);
  assert.match(bothBody, /Vol One has 2 things waiting at once\. Their emails list everything waiting, so one YES can answer it all\./);
  assert.match(bothBody, /New sign-ups: 4\nConfirmed: 3 sign-ups confirmed by YES\nReleased: 1 by NO, 0 expired without a YES\nDropped: 2 shifts\nOne reply for a list: 1 reply to an email listing several things\nClub approvals: 1/);
  assert.doesNotMatch(bothBody, /volunteer app last reported|volunteer log does not reach/);
  digestGrid[1][2] = new Date(clock - 5 * 3600000).toISOString();
  assert.match(context.summaryOf_(clock, next).lines.filter(Boolean).map(context.blockText_).join('\n'), /The volunteer app last reported 5 h ago, so this part may be out of date\./);
  digestGrid = null;
  assert.equal(grids.Log.slice(1).filter(line => line[2] === 'daily-summary').length, 2, 'each send is logged');
  context.SUMMARY_HOUR = 99;
  // Tidy up: the lessons left go, and so does every list that no longer waits on anything.
  replyTo('pip@example.com', 'YES', /^Confirm: cancel your lesson/);
  clock += 11 * 60000;
  cancelLesson('pip@example.com');
  context.sweep();
  assert.deepEqual(requestRows().filter(line => /^(unverified|pending|confirmed)$/.test(cell('Requests', line, 'status'))), [], 'nothing of these checks is left held');
  assert.ok(grids.Bundles.slice(1).every(line => line[3].split(' ').some(ref => context.itemWaiting_(ref, context.rows_('Requests'), clock))), 'lists with nothing waiting are dropped');
}

// ---- Expiry, and past slots are dropped ----
const lateSlot = run('openSlots').slots.find(entry => entry.date !== '2026-10-02');
sent.length = 0;
const waiting = book({ key: lateSlot.key, name: 'Lee Waits', email: 'lee@example.com' });
assert.deepEqual(mailTo('lee@example.com').map(message => message.subject), ['Coaching request sent to Coach Ann (not confirmed yet)'], 'one email: the copy of the request');
assert.match(ann()[ann().length - 1], /^CTTC: Lesson request from Lee Waits:/);
assert.ok(grids.Availability.some(line => line[2] === '2026-10-02'), "tonight's slot is still stored");
clock += hours(49);
assert.equal(waiting.label, 'Student Lee');
sent.length = 0;
say('Ann Coach', 'YES');
assert.equal(cell('Requests', requestBy('lee@example.com')[0], 'status'), 'expired', 'a late YES cannot confirm an expired request');
assert.deepEqual(ann().slice(-2), [
  'CTTC: That lesson request is no longer waiting (it is expired), so nothing changed.',
  'CTTC: The request from Student Lee for Fri Oct 9, 7:00 PM expired without an answer, so the time was released.'
]);
assert.deepEqual(sent.map(message => message.to).sort(), ['ann@example.com', 'lee@example.com']);
assert.ok(sent.every(message => /expired/i.test(message.subject)));
assert.ok(sent.every(message => message.cc === 'owner@example.com'), 'the club is copied when a coach does not answer');
assert.deepEqual(grids.Log.slice(1).filter(line => line[2] === 'reply:coach-request:yes').pop().slice(1, 6).filter((value, index) => index !== 2),
  ['text', 'reply:coach-request:yes', '-', 'not applied, now expired'], 'a reply that came too late is logged as not applied');
assert.equal(grids.Log.slice(1).filter(line => line[2] === 'step:expired').pop()[5], 'coach did not answer', 'the log says who let it run out, for the daily summary');
context.sweep();
assert.equal(sent.length, 2, 'expiry is announced once');
assert.ok(!grids.Availability.some(line => line[2] === '2026-10-02'), 'a slot whose day has passed is dropped');
assert.equal(grids.Availability.length, 1 + 7 + 1, 'plus the hour split into halves above');
assert.equal(cell('Coaches', coachRow(annId), 'ask_ref'), '', 'nothing is left waiting for the coach');
// Back to the start. Texts from the future would answer the next question, so they go too.
clock = START;
inbox.length = 0;
mailbox.length = 0;
// So does the time of the last email check, or replies from now on would look older than it.
delete properties.MAIL_CHECKED_AT;
inbound('Ann Coach', 'COACH', clock - 60000);

// ---- Races, public Sheet failures, mail failures ----
{
  const picked = run('openSlots').slots[4];
  const results = [run('requestSlot', { key: picked.key, name: 'One', email: 'one@example.com' }), run('requestSlot', { key: picked.key, name: 'Two', email: 'two@example.com' })];
  assert.deepEqual(results.map(result => result.ok), [true, false], 'exactly one request can win a slot');
}
{
  const saved = properties.COACHING_PUBLIC_ID;
  delete properties.COACHING_PUBLIC_ID;
  const picked = run('openSlots').slots[0];
  assert.equal(run('requestSlot', { key: picked.key, name: 'Quiet Failure', email: 'quiet@example.com' }).ok, true, 'a problem with the public Sheet never blocks a booking');
  properties.COACHING_PUBLIC_ID = saved;
  context.sweep();
}
{
  const picked = run('openSlots').slots[3];
  mailFails = true; sent.length = 0;
  assert.equal(run('requestSlot', { key: picked.key, name: 'Mail Fail', email: 'fail@example.com' }).ok, true);
  assert.equal(sent.length, 0);
  mailFails = false;
  context.sweep();
  assert.equal(mailTo('fail@example.com').length, 1);
  assert.equal(mailTo('ann@example.com').filter(message => /Mail Fail/.test(message.subject)).length, 1, 'the coach\'s request goes out with the next sweep too');
  context.sweep();
  assert.equal(mailTo('fail@example.com').length, 1);
  assert.equal(mailTo('ann@example.com').filter(message => /Mail Fail/.test(message.subject)).length, 1, 'once');
  quota = 5; sent.length = 0;
  const other = run('openSlots').slots[0];
  assert.equal(run('requestSlot', { key: other.key, name: 'Low Quota', email: 'low@example.com' }).ok, true);
  assert.equal(sent.length, 0, 'the last of the daily mail quota is not used up');
  quota = 100;
  context.sweep();
  assert.equal(mailTo('low@example.com').length, 1, 'held mail goes out once there is quota');
}
// A saved request is a success on the page even when the follow-up (emails, the public Sheet) throws: otherwise the student
// tries again and is told their own request has taken the time.
{
  const picked = run('openSlots').slots[0];
  quotaThrows = true; sent.length = 0;
  const result = run('requestSlot', { key: picked.key, name: 'Sweep Throws', email: 'throws@example.com' });
  quotaThrows = false;
  assert.equal(result.ok, true, 'a saved request is never reported as a failure');
  assert.equal(statusOf('throws@example.com'), 'pending');
  assert.equal(held, 0, 'the lock is released');
  assert.equal(run('requestSlot', { key: picked.key, name: 'Sweep Throws', email: 'throws@example.com' }).ok, false, 'the time is held by the saved request');
  context.sweep();
  assert.equal(mailTo('throws@example.com').length, 1, 'the next sweep sends the student\'s copy');
  assert.equal(sent.filter(message => /^Lesson request from Sweep Throws/.test(message.subject)).length, 1, 'and asks the coach');
}
// A request still waiting on the coach gets one reminder to the coach, and the student is told it waits on the coach; a YES to
// the reminder counts. Students are never reminded: nothing waits for them.
{
  const picked = run('openSlots').slots[0];
  const coachAddress = picked.coach === 'Coach Ann' ? 'ann@example.com' : null;
  sent.length = 0;
  assert.equal(run('requestSlot', { key: picked.key, name: 'Rex Reminder', email: 'rex@example.com' }).ok, true);
  const coachMail = sent.filter(message => /^Lesson request from Rex Reminder/.test(message.subject)).pop();
  assert.ok(coachMail, 'the coach is asked at once');
  const coachTo = coachMail.to.toLowerCase();
  if (coachAddress) assert.equal(coachTo, coachAddress);
  clock += hours(1) + 60000;
  context.sweep();
  assert.equal(mailTo(coachTo).filter(message => /^Reminder:/.test(message.subject)).length, 0, 'the coach gets two hours first');
  assert.equal(mailTo('rex@example.com').filter(message => /^Reminder:/.test(message.subject)).length, 0, 'and the student is never reminded');
  clock += hours(1);
  context.sweep();
  context.sweep();
  const coachNudges = mailTo(coachTo).filter(message => /^Reminder: Lesson request from Rex Reminder \[CTTC ref [0-9A-F]{10}\]$/.test(message.subject));
  assert.equal(coachNudges.length, 1, 'the coach is reminded once');
  assert.match(coachNudges[0].body, /Still waiting for you: Rex Reminder's request is waiting for your YES\./);
  assert.match(coachNudges[0].body, /Student: Rex Reminder, rex@example\.com/, 'with the student\'s contact details again');
  const waiting = mailTo('rex@example.com').filter(message => /^Your coaching request is waiting on Coach /.test(message.subject));
  assert.equal(waiting.length, 1, 'the student is told it now waits on the coach');
  assert.match(waiting[0].body, /We sent it and reminded the coach, so nothing more is needed from you/);
  assert.equal(mailTo('rex@example.com').filter(message => /^Reminder:/.test(message.subject)).length, 0);
  answerMail(coachTo, 'YES', coachNudges[0].subject);
  assert.equal(statusOf('rex@example.com'), 'confirmed', 'a YES to the coach reminder confirms the lesson');
  assertPublicIsAnonymous();
  // The student's reminder and YES used to take this long; with the two replies of the next-but-one block, this keeps the clock
  // where the checks below expect it.
  clock += hours(1);
}
// Short notice: any time that has not started can be requested. When 12 hours before the lesson would leave the coach under 2
// hours, the request waits until the lesson starts, and the coach is reminded halfway there.
{
  const saved = clock;
  // A sweep on a later day drops the times before it; they are put back at the end for the checks that follow.
  const offered = grids.Availability.map(row => row.slice());
  const picked = run('openSlots').slots[0];
  const lessonAt = Date.parse(picked.date + 'T' + picked.start + ':00-07:00');
  clock = lessonAt - hours(5);
  assert.ok(run('openSlots').slots.some(entry => entry.key === picked.key), '5 hours ahead, the time can still be requested');
  sent.length = 0;
  assert.equal(run('requestSlot', { key: picked.key, name: 'Sue Soon', email: 'sue@example.com' }).ok, true);
  const request = latestRequest('sue@example.com');
  assert.equal(cell('Requests', request, 'status'), 'pending');
  assert.equal(cell('Requests', request, 'expires_at'), String(lessonAt), 'the coach can answer until the lesson starts');
  const asked = sent.filter(message => /^Lesson request from Sue Soon/.test(message.subject)).pop();
  assert.match(asked.body, new RegExp('Action needed: reply to this email by ' + context.momentLabel_(lessonAt)), 'and is told so');
  clock += hours(2) + 30 * 60000;
  context.sweep();
  assert.equal(mailTo(asked.to.toLowerCase()).filter(message => /^Reminder: Lesson request from Sue Soon/.test(message.subject)).length, 1, 'reminded halfway to the lesson');
  clock = lessonAt;
  assert.ok(!run('openSlots').slots.some(entry => entry.key === picked.key), 'a time that has started cannot be requested');
  assert.equal(run('requestSlot', { key: picked.key, name: 'Too Late', email: 'late@example.com' }).ok, false);
  context.sweep();
  assert.equal(statusOf('sue@example.com'), 'expired', 'unanswered at the start, it expires');
  // Fourteen hours ahead leaves the coach 2 hours (12 hours before the lesson); 13 hours ahead would leave 1, so it waits until the lesson.
  assert.equal(context.expiryFor_(picked.date, picked.start), lessonAt, 'with no time left, the deadline is the start');
  clock = lessonAt - hours(14);
  assert.equal(context.expiryFor_(picked.date, picked.start), lessonAt - hours(12));
  clock = lessonAt - hours(13);
  assert.equal(context.expiryFor_(picked.date, picked.start), lessonAt);
  clock = lessonAt - hours(100);
  assert.equal(context.expiryFor_(picked.date, picked.start), clock + hours(48));
  clock = saved;
  grids.Availability.splice(0, grids.Availability.length, ...offered);
  // Back before the lesson, the expired request no longer holds it.
  assert.ok(run('openSlots').slots.some(entry => entry.key === picked.key));
}
// A request still waiting for the student's emailed YES when this change was released: her YES sends it to the coach, as its
// email promised, and the coach gets her contact details as for any request now.
{
  const picked = run('openSlots').slots[0];
  sent.length = 0;
  legacyRequest(picked, 'Old Request', 'old.request@example.com');
  assert.match(mailTo('old.request@example.com').pop().subject, /^Confirm your coaching request \[CTTC ref [0-9A-F]{10}\]$/);
  assert.deepEqual(run('openSlots').schedule.filter(entry => entry.summary.startsWith('Student Old')).map(entry => entry.status), ['Waiting for Student Old to confirm']);
  replyTo('old.request@example.com', 'YES', /^Confirm your coaching request/);
  assert.equal(statusOf('old.request@example.com'), 'pending', 'her YES still counts');
  const toCoach = sent.filter(message => /^Lesson request from Old Request/.test(message.subject));
  assert.equal(toCoach.length, 1, 'the coach is asked');
  assert.match(toCoach[0].body, /Student: Old Request, old\.request@example\.com/);
  replyTo(toCoach[0].to.toLowerCase(), 'NO', /^Lesson request from Old Request/);
  assert.equal(statusOf('old.request@example.com'), 'declined');
}
// A request made before new requests went straight to the coach still finishes as its email promised. A YES sent in time but
// read late (the minute check was failing, or the reply was missed) still counts if the time is free.
{
  const picked = run('openSlots').slots[0];
  sent.length = 0;
  legacyRequest(picked, 'Lou Late', 'lou.late@gmail.com');
  assert.equal(statusOf('lou.late@gmail.com'), 'unverified');
  const subject = askedBy('lou.late@gmail.com', /^Confirm your coaching request/);
  assert.equal(sent.filter(message => /Lou Late/.test(message.subject)).length, 0, 'its coach hears nothing before the YES, as before');
  clock += hours(1);
  const at = clock;
  const id = 'e' + messageCount++;
  // Gmail ignores dots, and phones add invisible characters: this is still Lou's YES.
  mailbox.push({ getId: () => id, getFrom: () => '"lou" <LouLate@gmail.com>', getSubject: () => 'Re: ' + subject, getDate: () => new Date(at),
    getPlainBody: () => '\u200bYES\u200b\r\n\r\nSent from my Galaxy' });
  clock += hours(1) + 60000;
  context.sweep();
  assert.equal(mailTo('lou.late@gmail.com').filter(message => /^Reminder:/.test(message.subject)).length, 0, 'no reminder to confirm any more');
  assert.equal(statusOf('lou.late@gmail.com'), 'expired', 'nobody read the reply before the deadline');
  assert.ok(run('openSlots').slots.some(slot => slot.key === picked.key), 'the time was released');
  sent.length = 0;
  check();
  assert.equal(statusOf('lou.late@gmail.com'), 'pending', 'the YES was sent before the deadline, so it counts once read');
  assert.ok(!run('openSlots').slots.some(slot => slot.key === picked.key), 'the time is held again');
  assert.ok(sent.some(message => /^Lesson request from Lou Late/.test(message.subject)), 'the coach is asked');
  assert.ok(sent.some(message => message.to === 'lou.late@gmail.com' && /^Coaching request sent to /.test(message.subject)), 'the student is told it went to the coach');
  check();
  assert.equal(statusOf('lou.late@gmail.com'), 'pending');
}
// A failing step of the minute check (here Google Voice) never stops email answers being read. The club is emailed once it has
// failed for 30 minutes without a break, and again when it works.
{
  const picked = run('openSlots').slots.find(entry => entry.coach === 'Coach Ann');
  assert.equal(run('requestSlot', { key: picked.key, name: 'Val Voice', email: 'val@example.com' }).ok, true);
  const coaches = grids.Coaches.slice(1);
  const asked = coaches.find(line => cell('Coaches', line, 'ask_ref'));
  const saved = asked ? null : coaches[0].slice();
  if (!asked) { coaches[0][column('Coaches', 'ask_ref')] = 'slots'; coaches[0][column('Coaches', 'ask_at')] = String(clock); }
  voiceDown = true; sent.length = 0;
  replyTo('ann@example.com', 'YES', /^Lesson request from Val Voice/);
  assert.equal(statusOf('val@example.com'), 'confirmed', 'the email YES is read even though texts cannot be');
  const toClub = () => mailTo('owner@example.com').filter(message => /^(Action needed|Resolved): /.test(message.subject));
  assert.deepEqual(toClub(), [], 'a failure is logged, not emailed at once');
  check();
  assert.deepEqual(toClub(), []);
  const failing = JSON.parse(properties.FAILING_STEPS);
  assert.deepEqual(Object.keys(failing), ['read coach texts']);
  // Thirty minutes ago, without moving the clock the later checks run on.
  const since = failing['read coach texts'].since -= 30 * 60000;
  properties.FAILING_STEPS = JSON.stringify(failing);
  check();
  assert.deepEqual(toClub().map(message => message.subject), ['Action needed: the coaching app cannot read coach texts'], '30 minutes without a break');
  assert.match(toClub()[0].body, new RegExp('^The coaching app has failed to read coach texts at every attempt since ' + context.momentLabel_(since) + '\\. It retries at least every hour, and whenever a text or an email reply comes in\\.\\n\\n' +
    'Coaches\' YES and NO texts are not being read\\.\\n\\nError: Error: Google Voice is unavailable\\n\\nWHAT TO DO\\n\\n1\\. Check https://www\\.google\\.com/appsstatus/dashboard/ '));
  assert.match(toClub()[0].body, /2\. If Google lists no outage, forward this email to JB\.\n\nThe club gets a follow-up email when this step works again\.\n\nSent by the CTTC coaching app to the club account\.$/);
  check();
  assert.equal(toClub().length, 1, 'once');
  // A new column gets its header at the next sweep, without running setup() again.
  grids.Requests[0] = grids.Requests[0].slice(0, 23);
  delete properties.HEADERS;
  context.sweep();
  assert.equal(grids.Requests[0][23], 'reminded');
  // A deleted status sheet is made again.
  properties.COACHING_STATUS_ID = 'deleted-status-id';
  check();
  assert.equal(properties.COACHING_STATUS_ID, 'status-book-id');
  assert.match(books['status-book-id'].title, /^CTTC Coaching status \| \d{4}-\d{2}-\d{2} \d{2}:\d0 \| mail q=\d+ late=\d+.* \| failed: read coach texts: Error: Google Voice is unavailable/,
    'the status read-out shows the minute check ran and which step failed');
  // ...and so do ?log's last-run record and an error line.
  cache = {};
  const failedView = JSON.parse(context.doGet({ parameter: { log: '' } }).text);
  assert.equal(failedView.runs.checkTexts.ok, false);
  assert.deepEqual(failedView.runs.checkTexts.failed, ['read coach texts: Error: Google Voice is unavailable']);
  assert.ok(failedView.lines.some(line => line.channel === 'error' && line.kind === 'read-coach-texts' && line.detail === 'Error: Google Voice is unavailable'));
  assert.equal(grids.Log.slice(1).filter(line => line[2] === 'read-coach-texts').length, 1, 'a failure that repeats every minute is logged once per 10 minutes');
  voiceDown = false;
  check();
  assert.deepEqual(toClub().map(message => message.subject).slice(1), ['Resolved: the coaching app can read coach texts again']);
  assert.match(toClub()[1].body, new RegExp('^The coaching app can read coach texts again as of ' + context.momentLabel_(clock) + '\\. No action is needed\\.\\n\\nIt had failed at every attempt from ' +
    context.momentLabel_(since) + '\\. This resolves the email "Action needed: the coaching app cannot read coach texts"\\.'));
  check();
  assert.equal(toClub().length, 2, 'told once');
  toClub().forEach(message => assert.doesNotMatch(message.body, /\bonly\b/i, 'facts and actions, no "only"'));
  assert.deepEqual(JSON.parse(properties.FAILING_STEPS), {});
  if (saved) grids.Coaches[grids.Coaches.indexOf(coaches[0])] = saved;
  cache = {};
}
// A student under 18, booked by a parent: the request goes to the coach with the parent's details, the coach accepts, both get
// the right details.
{
  const picked = run('openSlots').slots[0];
  sent.length = 0;
  const result = run('requestSlot', { key: picked.key, name: 'Alex Kid', email: 'pat.parent@example.com', phone: '(925) 555-0177', minor: true, guardian: 'Pat & Sam Parent', note: 'First lesson' });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.label, 'Student Alex', 'the site shows the student, not the parent');
  const copy = mailTo('pat.parent@example.com').pop();
  assert.match(copy.subject, /^Coaching request sent to /);
  assert.match(copy.body, /^Hello Pat & Sam Parent, this is about the lesson for Alex Kid\./, 'the email speaks to the parent about the child');
  assert.equal(statusOf('pat.parent@example.com'), 'pending');
  const request = sent.filter(message => /^Lesson request from Alex Kid/.test(message.subject)).pop();
  assert.ok(request, 'the coach is asked');
  assert.match(request.body, /Alex Kid \(under 18\) asked for/, 'the coach knows the student is a minor');
  assert.match(request.body, /Student: Alex Kid \(guardian: Pat & Sam Parent\), pat\.parent@example\.com, \(925\) 555-0177/, 'and gets the parent\'s contact details with the request');
  clock += 60000; // where the parent's emailed YES used to leave it
  answerMail(request.to, 'YES', request.subject);
  assert.equal(statusOf('pat.parent@example.com'), 'confirmed');
  const coachDone = mailTo(request.to.toLowerCase()).filter(message => /^Lesson confirmed/.test(message.subject)).pop();
  assert.match(coachDone.body, /Alex Kid \(guardian: Pat & Sam Parent\), pat\.parent@example\.com/, 'once confirmed the coach gets the guardian and their email');
  const parentDone = mailTo('pat.parent@example.com').filter(message => /^Lesson confirmed/.test(message.subject)).pop();
  assert.match(parentDone.body, /^Hello Pat & Sam Parent, this is about the lesson for Alex Kid\./);
  assert.ok(grids.Schedule.some(line => line[6] === 'Student Alex' && line[5] === 'Booked'), 'the public schedule shows Student Alex, booked');
  assertPublicIsAnonymous();
}
// A request from before the change that is never confirmed is released after its two hours, without a reminder, and the coach
// never hears of it. Its email says how booking works now.
{
  const picked = run('openSlots').slots[0];
  sent.length = 0;
  legacyRequest(picked, 'Quota Silent', 'silent@example.com');
  assert.ok(!run('openSlots').slots.some(entry => entry.key === picked.key));
  clock += hours(2) + 60000;
  assert.ok(run('openSlots').slots.some(entry => entry.key === picked.key), 'the time is open again');
  context.sweep();
  assert.equal(statusOf('silent@example.com'), 'expired');
  assert.deepEqual(mailTo('silent@example.com').map(message => message.subject.replace(/ \[CTTC ref \w+\]$/, '')), ['Confirm your coaching request', 'Coaching request expired: we did not get your YES'], 'no reminder');
  assert.match(mailTo('silent@example.com').pop().body, /expired because we did not receive your YES reply in time\. You are not booked[\s\S]*The request now goes straight to Coach \w+ to accept: no YES reply is needed any more\./);
  assert.equal(grids.Log.slice(1).filter(line => line[2] === 'step:expired').pop()[5], 'student did not confirm');
  assert.equal(mailTo('ann@example.com').filter(message => /Quota Silent/.test(message.subject + message.body)).length, 0, 'the coach was never told');
  clock -= hours(2) + 60000;
}
assert.equal(held, 0, 'the lock is always released');

// ---- The public Sheet is a read-out: editing it changes nothing ----
{
  const before = JSON.stringify(grids.Schedule);
  const requestsBefore = JSON.stringify(grids.Requests);
  const slotsBefore = JSON.stringify(run('openSlots').slots);
  grids.Schedule.push(['2026-10-09', 'Friday', '9:00 PM', '10:00 PM', 'Coach A', 'Booked', 'Student Z', 'Student Z has session with Coach A']);
  grids.Schedule[1][7] = 'Coach A is on vacation';
  grids.Schedule[2] = [];
  grids.About[0][0] = 'defaced';
  const mailBefore = sent.length;
  assert.equal(JSON.stringify(run('openSlots').slots), slotsBefore, 'the booking page does not read the public Sheet');
  assert.equal(JSON.stringify(grids.Requests), requestsBefore, 'nothing was booked or cancelled');
  assert.equal(sent.length, mailBefore, 'and nobody was emailed');
  context.sweep();
  assert.equal(JSON.stringify(grids.Schedule), before, 'the next sweep puts the schedule back');
  assert.equal(JSON.stringify(grids.Requests), requestsBefore);
  assert.equal(sent.length, mailBefore);
  grids.About[0][0] = 'This is a read-out of the coaching schedule. Changing it does not change any booking.';
}

// ---- Coach ids ----
{
  for (const badId of ['', 'x', 'f'.repeat(16), 'A' + annId.slice(1).toUpperCase(), annId + ' ', '"><script>', undefined]) {
    assert.equal(run('coachBoard', badId).ok, false, 'no coach: ' + badId);
    assert.equal(propose(badId, [slot('2026-10-16', '19:00', 30)]).ok, false);
  }
  // One coach's list never touches another's, and two coaches at one time get different tables.
  const bobId = addCoach('Bob Coach', 'bob@example.com', '(925) 555-0102');
  assert.equal(coachRow(bobId)[5], 'Coach B');
  const annCount = mine(annId).length;
  publish(bobId, 'Bob Coach', [slot('2026-10-16', '20:00', 30)]);
  assert.equal(mine(annId).length, annCount, "one coach cannot remove another's slot");
  publish(annId, 'Ann Coach', mine(annId).concat(slot('2026-10-16', '20:00', 30)));
  assert.deepEqual(run('openSlots').slots.filter(entry => entry.date === '2026-10-16').map(entry => [entry.coach, entry.table]), [['Coach Ann', 2], ['Coach Bob', 1]],
    'two coaches can offer the same time; the second gets the next table');
  publish(bobId, 'Bob Coach', []);
  publish(annId, 'Ann Coach', mine(annId).filter(entry => entry.date !== '2026-10-16'));
  assert.equal(run('openSlots').slots.filter(entry => entry.date === '2026-10-16').length, 0);
  const annRow = grids.Coaches.findIndex(line => line[4] === annId);
  const statusColumn = column('Coaches', 'status');
  grids.Coaches[annRow][statusColumn] = 'disabled';
  assert.equal(run('coachBoard', annId).ok, false, 'a disabled coach is gone');
  assert.ok(!run('coachList').coaches.some(coach => coach.id === annId));
  assert.equal(propose(annId, [slot('2026-10-16', '19:00', 30)]).ok, false);
  assert.equal(run('openSlots').slots.length, 0, 'and their slots disappear');
  grids.Coaches[annRow][statusColumn] = 'active';
}

// ---- Nothing private ever reaches the public Sheet ----
context.sweep();
assertPublicIsAnonymous();
assert.ok(grids.Schedule.length > 1);
assert.ok(grids.Schedule.slice(1).every(line => /^Coach [A-Z][a-z]+$/.test(line[4]) && (line[6] === '' || /^Student [A-Z][a-z]+$/.test(line[6]))), 'first names only');

// ---- Texting through Google Voice: the handshake between a coach's phone and the site ----
{
  cache = {};
  const cyId = addCoach('Cy Coach', 'cy@example.com');
  const deeId = addCoach('Dee Coach', 'dee@example.com', '(925) 555-0142', false);
  assert.equal(coachRow(deeId)[5], 'Coach D', 'a coach is shown by the first letter of their first name');
  assert.deepEqual(run('coachList').coaches.map(coach => [coach.label, coach.registered, coach.left, run('coachBoard', coach.id).steps.email, run('coachBoard', coach.id).steps.text]),
    [['Coach A', false, 1, 'done', 'done'], ['Coach B', false, 2, 'untested', 'done'], ['Coach C', false, 3, 'untested', 'missing'], ['Coach D', false, 3, 'untested', 'untested']],
    'each step on its own: an emailed answer ticks the email, a text the mobile, and nobody has rates yet');
  assert.doesNotMatch(JSON.stringify([run('coachList'), run('coachBoard', deeId)]), PRIVATE, "a coach's full name and number never reach the page");
  assert.deepEqual(['ready', 'email', 'text'].map(key => run('coachBoard', cyId)[key]), [true, true, false]);

  // A coach with only an email address confirms by email.
  const cyAsked = propose(cyId, [slot('2026-10-30', '20:00', 60)]);
  assert.equal(cyAsked.message, 'Sent. Reply YES to the email we just sent to publish these times, or NO to cancel. Nothing changes until you reply.');
  assert.match(mailTo('cy@example.com').pop().body, /Want to confirm by text instead\? Ask the club to add your mobile number to the coach list\./);
  answerMail('cy@example.com', 'YES', askedBy('ann@example.com', /coaching times/));
  assert.equal(run('openSlots').slots.filter(entry => entry.coach === 'Coach Cy').length, 0, "another coach's code does not publish Cy's list");
  replyTo('cy@example.com', 'YES', /^Confirm your coaching times/);
  assert.equal(run('openSlots').slots.filter(entry => entry.coach === 'Coach Cy').length, 1, 'her emailed YES publishes it');
  assert.equal(mailTo('cy@example.com').pop().body.split('\n')[0], 'Done. Coach Cy now has 1 upcoming coaching time (1 added, 0 removed). Students can request them at concordtabletennisclub.com/coaching.html.');
  assert.deepEqual(run('coachBoard', cyId).steps, { email: 'done', text: 'missing', rates: 'missing', left: 2 }, 'her emailed YES ticks her email; with no mobile she gets no green check');
  // An emailed YES after 48 hours gets an email offering the same times again, with a new reference; YES to that publishes them.
  const beforeLate = clock;
  assert.equal(propose(cyId, [slot('2026-10-30', '20:00', 60), slot('2026-10-10', '17:00', 60)]).ok, true);
  const cyLate = askedBy('cy@example.com', /^Confirm your coaching times/);
  clock += hours(50);
  context.sweep();
  answerMail('cy@example.com', 'Yes', cyLate);
  const offeredAgain = mailTo('cy@example.com').pop();
  assert.match(offeredAgain.subject, /^Confirm your coaching times \[CTTC ref [0-9A-F]{10}\]$/);
  assert.notEqual(offeredAgain.subject, cyLate, 'with a new reference code');
  assert.match(offeredAgain.body, /^Your reply came after the 48-hour window for the coaching times you sent on \w+day, \w+ \d+, 2026, [\d:]+ [AP]M Pacific Time, so nothing was published\.\n\nGood news: these times are all still open\. To publish them, reply YES to this email by \w+day, /);
  assert.match(offeredAgain.body, /Add: Sat Oct 10 5:00-6:00 PM/);
  assert.equal(run('openSlots').slots.filter(entry => entry.coach === 'Coach Cy').length, 1, 'nothing published yet');
  answerMail('cy@example.com', 'YES', cyLate);
  assert.equal(mailTo('cy@example.com').pop(), offeredAgain, 'another YES to the old email is not answered twice');
  replyTo('cy@example.com', 'YES', /^Confirm your coaching times/);
  assert.match(mailTo('cy@example.com').pop().body, /^Done\. Coach Cy now has 2 upcoming coaching times/);
  // A late NO is acknowledged.
  assert.equal(propose(cyId, [slot('2026-10-30', '20:00', 60)]).ok, true);
  const cyRemove = askedBy('cy@example.com', /^Confirm your coaching times/);
  clock += hours(49);
  answerMail('cy@example.com', 'no', cyRemove);
  assert.equal(mailTo('cy@example.com').pop().body.split('\n')[0], 'OK, nothing was changed. Your coaching times stay as they were.');
  assert.equal(run('openSlots').slots.filter(entry => entry.coach === 'Coach Cy').length, 2);
  // Rates sent on their own and answered late are offered again the same way; the next YES publishes them.
  assert.equal(propose(cyId, mine(cyId), { 50: '40', 25: '' }).ok, true);
  const cyRates = askedBy('cy@example.com', /^Confirm your lesson rates/);
  clock += hours(49);
  answerMail('cy@example.com', 'YES', cyRates);
  const ratesAgain = mailTo('cy@example.com').pop();
  assert.match(ratesAgain.subject, /^Confirm your lesson rates \[CTTC ref [0-9A-F]{10}\]$/);
  assert.match(ratesAgain.body, /\nTo publish them now, reply YES to this email by /);
  assert.match(ratesAgain.body, /\nRates: 50 minute lesson: \$40 \(was not listed\)\.\n/);
  assert.equal(cell('Coaches', coachRow(cyId), 'rate_50'), '', 'not published by the late YES itself');
  replyTo('cy@example.com', 'YES', /^Confirm your lesson rates/);
  assert.equal(cell('Coaches', coachRow(cyId), 'rate_50'), '40');
  // Back to where the checks below expect the clock (Cy's lists are all answered, so nothing is left waiting).
  clock = beforeLate;
  cache = {};
  const dee = () => textsTo('Dee Coach', '(925) 555-0142');
  const deeLive = () => run('openSlots').slots.filter(entry => entry.coach === 'Coach Dee');
  const deeSet = [slot('2026-10-16', '19:00', 60), slot('2026-10-16', '20:00', 30)];

  // Voice can only answer someone who has texted the club number first; the email still goes.
  const noThread = propose(deeId, deeSet);
  assert.equal(noThread.ok, true);
  assert.match(noThread.message, /We could not text you: from your mobile, text COACH to \(925\) 238-3505 once to get texts too\./);
  assert.equal(dee().length, 0);
  clock += 11 * 60000;
  inbound('Dee Coach', 'COACH', clock - 60000);
  inbound('Dee Coach', 'YES', clock - 30000);
  assert.equal(propose(deeId, deeSet).ok, true);
  assert.deepEqual(dee(), ['CTTC: Reply YES by Sun Oct 4, 3:25 PM to update Coach Dee\'s coaching times, or NO to cancel. Add: Fri Oct 16 7:00-8:00 PM, 8:00-8:30 PM. Nothing changes until you reply.'],
    'one text, sent as a reply to the coach\'s own text');
  assert.equal(run('coachBoard', deeId).pending.length, 2);
  assert.ok(run('coachBoard', deeId).pendingSince);
  assert.equal(deeLive().length, 0, 'times waiting for the YES are hidden from students');
  assert.ok(!grids.Schedule.some(line => line[4] === 'Coach Dee'), 'and from the public Sheet');
  assert.match(propose(deeId, deeSet.slice(0, 1)).message, /a few minutes ago/, 'a second list has to wait ten minutes, so a stranger cannot spam the phone');
  assert.equal(run('coachBoard', deeId).steps.text, 'untested', 'sending a list alone is not verification');

  // Her text to the club number verifies her at the next check. Only a YES from this coach's phone, sent after the question, counts.
  check();
  assert.equal(run('coachBoard', deeId).steps.text, 'done', 'her COACH text ticks Coach D\'s mobile');
  assert.deepEqual(verifiedTo('Dee Coach'), ['CTTC: Thanks, your mobile is confirmed for Coach Dee. To offer coaching times, open concordtabletennisclub.com/coaching.html, ' +
    'tap I am a coach and pick Coach D. We will text you here to confirm your times and lesson requests.']);
  assert.equal(deeLive().length, 0, 'a YES sent before the question does not count');
  inbound('Dee Coach', 'Call me first', clock + 1000);
  inbound('Someone Else', 'YES', clock + 2000, otherFrom);
  inbound('Dee Coach', 'YES', clock + 3000, '"Dee" <dee@example.com>');
  check();
  assert.equal(deeLive().length, 0, "someone else's YES, a spoofed email and a reply with no yes in it do not count");
  assert.equal(dee().length, 1);
  say('(925) 555-0142', 'Yes.');
  assert.deepEqual(deeLive().map(entry => [entry.start, entry.minutes]), [['19:00', 50], ['20:00', 25]], 'a YES from the number on the list publishes the listed times');
  assert.equal(dee()[1], 'CTTC: Done. Coach Dee now has 2 upcoming coaching times (2 added, 0 removed). Students can request them at concordtabletennisclub.com/coaching.html.');
  assert.equal(run('coachBoard', deeId).pending, null);
  assert.ok(grids.Schedule.some(line => line[4] === 'Coach Dee' && line[5] === 'Open'), 'and they appear on the public Sheet');
  assertPublicIsAnonymous();
  gmailQueries.length = 0;
  check();
  assert.equal(dee().length, 2, 'the same YES never publishes twice');
  assert.ok(!gmailQueries.some(query => /Dee Coach|555-0142/.test(query)), 'and with no question waiting her texts are not searched');

  // NO cancels a list; a list can also remove times.
  assert.equal(propose(deeId, deeSet.concat(slot('2026-10-17', '15:00', 30))).ok, true);
  assert.match(dee()[2], /Add: Sat Oct 17 3:00-3:30 PM\./);
  say('Dee Coach', 'NO');
  assert.equal(dee()[3], 'CTTC: OK, nothing was changed. Your coaching times stay as they were.');
  assert.equal(deeLive().length, 2);
  assert.equal(propose(deeId, deeSet.slice(0, 1)).ok, true);
  assert.equal(dee()[4], 'CTTC: Reply YES by Sun Oct 4, 3:27 PM to update Coach Dee\'s coaching times, or NO to cancel. Remove: Fri Oct 16 8:00-8:30 PM. Nothing changes until you reply.');
  say('Dee Coach', 'YES');
  assert.equal(dee()[5], 'CTTC: Done. Coach Dee now has 1 upcoming coaching time (0 added, 1 removed). Students can request them at concordtabletennisclub.com/coaching.html.');
  assert.equal(deeLive().length, 1);

  // A list is open for 48 hours. A YES after that is answered, never ignored: with every time still free, the same list is offered
  // again for another 48 hours, and one more YES publishes it.
  assert.equal(propose(deeId, deeSet).ok, true);
  clock += hours(47);
  assert.equal(run('coachBoard', deeId).pending.length, 2, 'still open after 47 hours');
  clock += hours(2);
  assert.equal(run('coachBoard', deeId).pending, null, 'lapsed after 48');
  context.sweep();
  context.sweep();
  say('Dee Coach', 'YES');
  assert.match(dee()[dee().length - 1], /^CTTC: Your reply came after the 48-hour window, so nothing was published yet\. Good news: those times are all still open\. Reply YES by \w{3} \w{3} \d+, \d+:\d\d [AP]M to publish them, or NO to cancel\.$/);
  assert.equal(deeLive().length, 1, 'a late YES publishes nothing by itself');
  assert.equal(run('coachBoard', deeId).pending.length, 2, 'the list is open again');
  say('Dee Coach', 'YES');
  assert.match(dee()[dee().length - 1], /^CTTC: Done\. Coach Dee now has 2 upcoming coaching times/, 'one more YES publishes it');
  assert.equal(deeLive().length, 2);
  assert.deepEqual(grids.Log.slice(1).filter(line => line[2] === 'reply:coach-slots:yes').slice(-2).map(line => [line[1], line[5]]),
    [['text', 'not applied, now late, offered again'], ['text', 'applied']], 'both replies are logged');

  // A late YES when another coach has since taken the time: told which, and to pick again.
  const saturday = slot('2026-10-17', '15:00', 60);
  assert.equal(propose(deeId, deeSet.concat(saturday)).ok, true);
  clock += hours(49);
  context.sweep();
  addCoach('Tia Coach', 'tia@example.com', '', false); // one more coach than tables before Dee, so every table can be taken
  const others = grids.Coaches.slice(1).filter(line => cell('Coaches', line, 'status') !== 'disabled').map(line => cell('Coaches', line, 'coach_id')).filter(id => id && id !== deeId).slice(0, context.TABLES);
  assert.equal(others.length, context.TABLES, 'enough other coaches to fill every table');
  others.forEach((id, index) => grids.Availability.push(['taken-' + index, id, '2026-10-17', '15:00', '60', 'yes', String(index + 1)]));
  say('Dee Coach', 'YES');
  assert.equal(dee()[dee().length - 1], 'CTTC: Your reply came after the 48-hour window, so nothing was published, and another coach has since taken Sat Oct 17 3:00-4:00 PM. ' +
    'Please pick your times again at concordtabletennisclub.com/coaching.html.');
  assert.equal(run('coachBoard', deeId).pending, null, 'nothing is offered again');
  say('Dee Coach', 'YES');
  assert.match(dee()[dee().length - 1], /^CTTC: Your reply came after/, 'and a second YES changes nothing');
  assert.equal(dee().filter(text => /another coach has since taken/.test(text)).length, 1, 'the coach is told once');
  for (let row = grids.Availability.length - 1; row >= 1; row -= 1) if (String(grids.Availability[row][0]).startsWith('taken-')) grids.Availability.splice(row, 1);
  grids.Coaches.find(line => line[0] === 'Tia Coach')[3] = 'disabled';

  // At most ten lists a day per coach.
  cache = {};
  let accepted = 0;
  let capped = null;
  while (!capped && accepted < 20) {
    const result = run('coachPropose', deeId, deeSet.concat(slot('2026-10-17', '15:00', 30)));
    if (!result.ok) capped = result;
    else { accepted += 1; say('Dee Coach', 'NO'); }
  }
  assert.equal(accepted, 10);
  assert.match(capped.message, /most changes for one day/);
  cache = {};

  // A student request: the coach is asked by text, one question at a time, and answers YES or NO.
  const tex = book(form(deeLive()[0], { name: 'Tex Student', email: 'tex@example.com' }));
  assert.equal(dee()[dee().length - 1], 'CTTC: Lesson request from Tex Student: 50 min, Fri Oct 16, 7:00 PM, Table 1. Reply YES to confirm or NO to decline.');
  assert.ok(mailTo('dee@example.com').some(message => /Tex Student/.test(message.subject) && /Reply YES: Confirm the lesson/.test(message.body)), 'the email goes out as well');
  const asked = dee().length;
  context.sweep();
  context.sweep();
  assert.equal(dee().length, asked, 'never repeated');
  const uma = book(form(deeLive()[0], { name: 'Uma Student', email: 'uma@example.com' }));
  assert.equal(dee().length, asked, 'a second request waits while the first question is fresh');
  clock += 11 * 60000;
  context.sweep();
  assert.equal(dee()[dee().length - 1], 'CTTC: Lesson request from Uma Student: 25 min, Fri Oct 16, 8:00 PM, Table 1. Reply YES to confirm or NO to decline.',
    'after ten minutes a new request is asked anyway');
  say('Dee Coach', 'YES');
  assert.equal(statusOf('uma@example.com'), 'confirmed', 'the YES answers the latest question');
  assert.equal(statusOf('tex@example.com'), 'pending');
  assert.deepEqual(dee().slice(-2), [
    'CTTC: Confirmed. ' + uma.label + ', 25 min lesson Fri Oct 16, 8:00 PM, Table 1, Walnut Creek Christian Academy, 2336 Buena Vista Ave, Walnut Creek, CA 94597. Student: Uma Student, uma@example.com.',
    'CTTC: Still waiting: Lesson request from Tex Student: 50 min, Fri Oct 16, 7:00 PM, Table 1. Reply YES to confirm or NO to decline.'
  ], 'and the earlier question is asked again');
  const umaMail = mailTo('uma@example.com').find(message => /^Lesson confirmed/.test(message.subject));
  assert.match(umaMail.body, /Coach: Dee Coach\n[^]*Email: dee@example\.com\nPhone: \(925\) 555-0142/);
  assert.match(umaMail.body, /Table 1/);
  say('Dee Coach', 'NO');
  assert.equal(statusOf('tex@example.com'), 'declined');
  assert.equal(dee()[dee().length - 1], 'CTTC: Declined. ' + tex.label + ' was told, and Fri Oct 16, 7:00 PM is open again.');
  cancelLesson('uma@example.com');
  assert.equal(dee()[dee().length - 1], 'CTTC: ' + uma.label + ' cancelled the lesson on Fri Oct 16, 8:00 PM. The time is open again.');
  assert.ok(dee().every(body => body.length <= 320 && !/[?]t=/.test(body)), 'short texts, never a link');

  // A list sent while a request is waiting: each YES answers the question it follows.
  const late = book(form(deeLive()[0], { name: 'Late Student', email: 'late@example.com' }));
  assert.match(dee()[dee().length - 1], /^CTTC: Lesson request from Late Student/);
  assert.equal(propose(deeId, deeSet.concat(slot('2026-10-17', '15:00', 30))).ok, true);
  say('Dee Coach', 'YES');
  assert.equal(statusOf('late@example.com'), 'pending', 'that YES was for the list');
  assert.deepEqual(dee().slice(-2), [
    'CTTC: Done. Coach Dee now has 3 upcoming coaching times (1 added, 0 removed). Students can request them at concordtabletennisclub.com/coaching.html.',
    'CTTC: Still waiting: Lesson request from Late Student: 50 min, Fri Oct 16, 7:00 PM, Table 1. Reply YES to confirm or NO to decline.'
  ]);
  say('Dee Coach', 'YES');
  assert.equal(statusOf('late@example.com'), 'confirmed');

  voiceDown = true;
  const outage = book(form(deeLive()[0], { name: 'Outage Student', email: 'outage@example.com' }));
  assert.equal(outage.ok, true, 'a Google Voice problem never blocks a booking');
  assert.ok(mailTo('dee@example.com').some(message => /Outage Student/.test(message.subject)), 'the email still goes out');
  const afterOutage = dee().length;
  voiceDown = false;
  context.sweep();
  assert.equal(dee().length, afterOutage + 1, 'a question that could not be sent is retried');
  context.sweep();
  assert.equal(dee().length, afterOutage + 1);
}

// ---- Four coaching tables: a coach can pick one, a taken one falls back, and a fifth coach is told the time is full ----
{
  cache = {};
  const ids = {};
  [['Eve', '0151'], ['Fay', '0152'], ['Gus', '0153'], ['Hal', '0154'], ['Ivy', '0155'], ['Jo', '0156']].forEach(([name, number]) => {
    ids[name] = addCoach(name + ' Coach', name.toLowerCase() + '@example.com', '(925) 555-' + number);
  });
  const put = (name, list) => publish(ids[name], name + ' Coach', list);
  const date = '2026-10-24';
  assert.ok(run('openSlots').days.filter(day => day.date !== date).every(day => day.tables === 2), 'days that never need a third table show two');
  put('Eve', [slot(date, '15:00', 60)]);
  put('Fay', [slot(date, '15:30', 30, 2)]);
  assert.equal(run('openSlots').days.find(day => day.date === date).tables, 2);
  put('Gus', [slot(date, '15:30', 30, 1)]);
  assert.equal(run('openSlots').days.find(day => day.date === date).tables, 3, 'Table 1 was taken, so the third coach gets Table 3, and only then does it show');
  put('Jo', [slot(date, '15:30', 30, 1)]);
  assert.equal(run('openSlots').days.find(day => day.date === date).tables, 4, 'Tables 1 to 3 were taken, so the fourth coach gets Table 4');
  for (const [start, minutes] of [['15:30', 30], ['15:30', 60], ['15:00', 60]]) {
    const refused = propose(ids.Ivy, [slot(date, start, minutes)]);
    assert.equal(refused.ok, false, 'a fifth coach cannot take ' + start + ' ' + minutes);
    assert.match(refused.message, /All 4 coaching tables are taken by other coaches at Sat Oct 24, \d:\d\d PM/);
  }
  assert.equal(textsTo('Ivy Coach').length, 0, 'a refused list is never texted');
  put('Ivy', [slot(date, '16:00', 30)]);
  const ivyView = run('coachBoard', ids.Ivy);
  assert.equal(ivyView.tables, 4);
  assert.deepEqual(ivyView.board.filter(entry => entry.date === date).map(entry => [entry.start, entry.table, entry.coach, entry.mine]),
    [['15:00', 1, 'Coach Eve', false], ['15:30', 2, 'Coach Fay', false], ['15:30', 3, 'Coach Gus', false], ['15:30', 4, 'Coach Jo', false], ['16:00', 1, 'Coach Ivy', true]], 'a coach sees which table every other coach has');
  put('Jo', []);
  put('Fay', []);
  put('Ivy', [slot(date, '16:00', 30), slot(date, '15:30', 30, 2)]);
  assert.match(propose(ids.Ivy, [slot(date, '16:00', 30), slot(date, '15:30', 30, 2)]).message, /Nothing changed/);

  // Tables are checked again when the YES arrives: another coach may have taken one meanwhile.
  assert.equal(propose(ids.Hal, [slot(date, '17:00', 60)]).ok, true);
  put('Eve', [slot(date, '15:00', 60), slot(date, '17:00', 30)]);
  put('Fay', [slot(date, '17:00', 30)]);
  put('Gus', [slot(date, '15:30', 30), slot(date, '17:00', 30)]);
  put('Jo', [slot(date, '17:00', 30)]);
  say('Hal Coach', 'YES');
  assert.match(textsTo('Hal Coach').pop(), /^CTTC: Nothing changed: by the time you replied, other coaches had taken every table/);
  assert.ok(!run('openSlots').slots.some(entry => entry.date === date && entry.start === '17:00' && entry.minutes === 50), 'the full time never reaches students');

  // Students see every table in use: who took one (labels only) and which is still open.
  const at = start => run('openSlots').board.filter(entry => entry.date === date && entry.start === start);
  assert.deepEqual(at('17:00').map(entry => [entry.table, entry.coach, entry.time, entry.status]),
    [[1, 'Coach Eve', '5:00 PM to 5:25 PM', 'open'], [2, 'Coach Fay', '5:00 PM to 5:25 PM', 'open'], [3, 'Coach Gus', '5:00 PM to 5:25 PM', 'open'],
      [4, 'Coach Jo', '5:00 PM to 5:25 PM', 'open']]);
  assert.deepEqual(at('15:00').map(entry => [entry.table, entry.minutes, entry.slot]), [[1, 50, 60]], 'a table keeps its number for the whole slot');
  assert.deepEqual(at('15:30').map(entry => entry.table), [2, 3]);
  assert.deepEqual(run('openSlots').days.filter(day => day.date === date), [{ date, day: 'Saturday, October 24, 2026', start: '15:00', end: '18:00', tables: 4 }]);
  const eveFive = at('17:00')[0];
  assert.equal(run('requestSlot', form(eveFive, { name: 'Wes Student', email: 'wes@example.com', length: 50 })).ok, false, 'a 30 minute time is not a 50 minute lesson');
  const wes = run('requestSlot', form(eveFive, { name: 'Wes Student', email: 'wes@example.com', length: 25 }));
  assert.equal(wes.ok, true);
  assert.deepEqual(at('17:00').map(entry => [entry.table, entry.status, entry.student, entry.waitlist]), [[1, 'requested', wes.label, false], [2, 'open', '', false], [3, 'open', '', false], [4, 'open', '', false]], 'Table 1 is held, Tables 2 to 4 are still open at the same time, so no waitlist yet');
  assert.doesNotMatch(JSON.stringify(run('openSlots').board), PRIVATE);

  // Waitlist: a taken time can be watched once no other table is open then; the watcher is emailed once when it opens again.
  const wait = extra => run('joinWaitlist', Object.assign({ key: eveFive.key, email: 'val@example.com' }, extra));
  assert.match(wait().message, /Another table is open at that time/);
  assert.equal(wait({ key: at('17:00')[1].key }).ok, false, 'an open time is requested, not waitlisted');
  assert.match(wait({ key: at('17:00')[1].key }).message, /open/);
  assert.equal(run('requestSlot', form(at('17:00')[1], { name: 'Kim Student', email: 'kim@example.com', length: 25 })).ok, true);
  assert.equal(run('requestSlot', form(at('17:00')[2], { name: 'Ned Student', email: 'ned@example.com', length: 25 })).ok, true);
  assert.equal(run('requestSlot', form(at('17:00')[3], { name: 'Oda Student', email: 'oda@example.com', length: 25 })).ok, true);
  assert.deepEqual(at('17:00').map(entry => entry.waitlist), [true, true, true, true], 'every table at that time is taken, so each can be watched');
  assert.equal(wait({ email: 'nope' }).ok, false);
  assert.equal(wait({ key: 'f'.repeat(16) }).ok, false);
  assert.equal(wait({ website: 'x' }).ok, true);
  assert.equal(grids.Waitlist.length, 1, 'the honeypot adds nothing');
  assert.equal(wait().ok, true);
  assert.equal(wait({ email: 'VAL@example.com' }).ok, true);
  assert.equal(grids.Waitlist.length, 2, 'joining twice adds one row');
  for (let index = 0; index < 9; index += 1) wait({ email: 'w' + index + '@example.com' });
  assert.match(wait({ email: 'late@example.com' }).message, /full/);
  sent.length = 0;
  context.sweep();
  assert.equal(sent.filter(message => /time you wanted/.test(message.subject)).length, 0, 'nobody is told while the time is still taken');
  replyTo('eve@example.com', 'NO', /^Lesson request from Wes Student/);
  assert.equal(statusOf('wes@example.com'), 'declined', "the coach's NO frees the time");
  const told = sent.filter(message => /time you wanted/.test(message.subject));
  assert.equal(told.length, 10, 'everyone waiting is told at once');
  assert.ok(told.some(message => message.to === 'val@example.com'));
  assert.match(told[0].body, /When: Saturday, October 24, 2026, 5:00 PM to 5:25 PM Pacific Time\nCoach: Coach Eve\nTable: Table 1/);
  assert.match(told[0].htmlBody, /#e3f1e7[^"]*"><strong>&#9733; JUST OPENED<\/strong><br>Coach Eve/, 'the open time is marked on the schedule');
  assert.equal(grids.Waitlist.length, 1, 'and taken off the list');
  context.sweep();
  assert.equal(sent.filter(message => /time you wanted/.test(message.subject)).length, 10, 'never twice');
  const again = run('requestSlot', form(at('17:00')[0], { name: 'Xia Student', email: 'xia@example.com' }));
  assert.equal(again.ok, true);
  assert.equal(wait({ email: 'yan@example.com' }).ok, true);
  assert.match(propose(ids.Eve, [slot(date, '15:00', 60)]).message, /Nothing changed/, 'a requested time stays on the list even when the coach leaves it out');
  replyTo('eve@example.com', 'NO', /^Lesson request from Xia Student/);
  put('Eve', [slot(date, '15:00', 60)]);
  sent.length = 0;
  context.sweep();
  assert.equal(grids.Waitlist.length, 1, 'a withdrawn time drops its waitlist');
}

// ---- Lesson rates: set with the times, published by the coach's YES, shown to students, kept on the request, quoted in emails ----
{
  [['45', '45'], ['$45', '45'], [' $ 45.00 ', '45'], ['45.0', '45'], ['', ''], [null, ''], [undefined, ''], ['45.50', null], ['0', null], ['501', null], ['forty', null],
    ['-5', null], ['4 5', null]].forEach(([typed, clean]) => assert.equal(context.cleanRate_(typed), clean, 'a rate is whole dollars from $1 to $500: ' + JSON.stringify(typed)));
  cache = {};
  const raeId = addCoach('Rae Coach', 'rae@example.com', '(925) 555-0161');
  const rae = () => textsTo('Rae Coach');
  const rates = () => ['rate_50', 'rate_25', 'ask_rates'].map(name => cell('Coaches', coachRow(raeId), name));
  const date = '2026-10-30';
  publish(raeId, 'Rae Coach', [slot(date, '21:00', 60), slot(date, '20:00', 30)]);
  assert.deepEqual(run('coachBoard', raeId).rates, { 50: '', 25: '' }, 'no rates until the coach lists them');
  assert.equal(run('openSlots').rates[raeId], undefined, 'and students see none');
  assert.deepEqual(propose(raeId, mine(raeId), { 50: '45.50', 25: '' }), { ok: false, field: 'rate50',
    message: 'Please enter your 50 minute rate in whole dollars, from $1 to $500, or leave it blank.' }, 'the page is told which rate to fix');
  const texted = rae().length;
  const mailed = mailTo('rae@example.com').length;

  // Rates on their own: one email and one text, like a list of times, and nothing is published before the YES.
  assert.equal(propose(raeId, mine(raeId), { 50: '$45', 25: '25' }).message,
    'Sent. Reply YES to the email and the text we just sent to publish these changes, or NO to cancel. Nothing changes until you reply.');
  const raeMail = mailTo('rae@example.com', 0).pop();
  assert.equal(mailTo('rae@example.com').length, mailed + 1);
  assert.match(raeMail.subject, /^Confirm your lesson rates \[CTTC ref [0-9A-F]{10}\]$/);
  assert.match(raeMail.body, /Reply YES: Publish these changes to Coach Rae's lesson rates\.\nReply NO: Cancel\. Your lesson rates stay as they are\./);
  assert.match(raeMail.body, /Rates: 50 minute lesson: \$45 \(was not listed\); 25 minute lesson: \$25 \(was not listed\)\. Students see your rates/);
  assert.equal(rae().length, texted + 1);
  assert.match(rae().pop(), /to update Coach Rae's lesson rates, or NO to cancel\. Rates: 50 minute lesson: \$45 \(was not listed\); 25 minute lesson: \$25 \(was not listed\)\. Nothing changes until you reply\.$/);
  assert.deepEqual(rates(), ['', '', '{"25":"25","50":"45"}'], 'nothing is published before the YES');
  assert.deepEqual(run('coachBoard', raeId).pendingRates, { 50: '45', 25: '25' }, 'the coach page shows the rates waiting for the YES');
  assert.equal(run('openSlots').rates[raeId], undefined, 'students see no rate before the YES');
  say('Rae Coach', 'YES');
  assert.match(rae().pop(), /^CTTC: Done\. Coach Rae now has 2 upcoming coaching times \(0 added, 0 removed\)\. Your lesson rates: \$45 for 50 minutes, \$25 for 25 minutes\. Students can request/);
  assert.deepEqual(rates(), ['45', '25', ''], 'published by the YES, and the list is done with');
  assert.deepEqual(run('openSlots').rates[raeId], { 50: '45', 25: '25' }, 'students see them');
  assert.match(propose(raeId, mine(raeId), { 50: '45', 25: '$25' }).message, /^Nothing changed yet/, 'the same rates again change nothing');
  assert.equal(propose(raeId, mine(raeId)).ok, false, 'a page from before rates sends none, and leaves them as they are');
  // A NO leaves them.
  assert.equal(propose(raeId, mine(raeId), { 50: '60', 25: '25' }).ok, true);
  say('Rae Coach', 'NO');
  assert.deepEqual(rates(), ['45', '25', '']);

  // A student books at the rate the page showed. A rate changed since the page loaded is shown again, and nothing is sent.
  const hour = () => run('openSlots').slots.find(entry => entry.coach === 'Coach Rae' && entry.minutes === 50);
  const stale = run('requestSlot', { key: hour().key, name: 'Tia Student', email: 'tia.rates@example.com', rate: '40' });
  assert.deepEqual(stale, { ok: false, rateChanged: true, coachId: raeId, rates: { 50: '45', 25: '25' },
    message: 'Coach Rae\'s rate for a 50 minute lesson is now $45. Nothing was sent. Please check it and press Send request again.' });
  assert.equal(run('requestSlot', { key: hour().key, name: 'Tia Student', email: 'tia.rates@example.com', rate: '' }).rateChanged, true, 'a rate listed since the page loaded too');
  assert.equal(requestBy('tia.rates@example.com').length, 0, 'nothing is saved or sent');
  book({ key: hour().key, name: 'Tia Student', email: 'tia.rates@example.com', rate: '45' });
  assert.equal(cell('Requests', latestRequest('tia.rates@example.com'), 'rate'), '45', 'the request keeps the rate the student confirmed');
  assert.match(mailTo('tia.rates@example.com').pop().body, /\nCoach: Coach Rae\nRate: \$45 for this 50 minute lesson, paid directly to Coach Rae\n/);
  const raeAsked = mailTo('rae@example.com').pop();
  assert.match(raeAsked.subject, /^Lesson request from Tia Student/);
  assert.match(raeAsked.body, /Rate: \$45 for this 50 minute lesson \(your listed rate, as the student saw it when they asked\)/, 'the coach sees the rate the student was shown');

  // The coach raises the rate after the request: the request keeps the rate its student agreed to.
  assert.equal(propose(raeId, mine(raeId), { 50: '55', 25: '25' }).ok, true);
  replyTo('rae@example.com', 'YES', /^Confirm your lesson rates/);
  assert.deepEqual(rates(), ['55', '25', '']);
  replyTo('rae@example.com', 'YES', /^Lesson request from Tia Student/);
  assert.equal(statusOf('tia.rates@example.com'), 'confirmed');
  const tiaConfirmed = mailTo('tia.rates@example.com').pop();
  assert.match(tiaConfirmed.subject, /^Lesson confirmed:/);
  assert.match(tiaConfirmed.body, /\nRate: \$45 for this 50 minute lesson, paid directly to your coach\n/);
  assert.match(tiaConfirmed.htmlBody, /<strong>\$45<\/strong> for this 50 minute lesson/, 'shown in bold in the email');
  assert.match(mailTo('rae@example.com').pop().body, /Rate: \$45 for this 50 minute lesson/);
  assert.equal(run('openSlots').rates[raeId][50], '55', 'new students see the new rate');

  // A move: the email shows the new time's rate, and the new request keeps it.
  const half = run('openSlots').slots.find(entry => entry.coach === 'Coach Rae' && entry.minutes === 25);
  assert.equal(run('studentChange', { key: keyOf('tia.rates@example.com'), action: 'move', to: half.key, contact: 'tia.rates@example.com' }).ok, true);
  assert.match(mailTo('tia.rates@example.com').pop().body, /\nNew rate: \$25 for a 25 minute lesson, paid directly to Coach Rae\n/);
  replyTo('tia.rates@example.com', 'YES', /^Confirm: move your lesson/);
  const moved = latestRequest('tia.rates@example.com');
  assert.deepEqual([cell('Requests', moved, 'start'), cell('Requests', moved, 'status'), cell('Requests', moved, 'rate')], ['20:00', 'pending', '25']);

  // Blank boxes take the rates down.
  assert.equal(propose(raeId, mine(raeId), { 50: '', 25: '' }).ok, true);
  assert.match(mailTo('rae@example.com').pop().body, /Rates: 50 minute lesson: not listed \(was \$55\); 25 minute lesson: not listed \(was \$25\)\./);
  replyTo('rae@example.com', 'YES', /^Confirm your lesson rates/);
  assert.deepEqual(rates(), ['', '', '']);
  assert.equal(run('openSlots').rates[raeId], undefined);
  assertPublicIsAnonymous();
}

// ---- The setup checklist behind the green check: an email answered from, a mobile texted from, both rates ----
{
  cache = {};
  const gusId = addCoach('Gus Coach', 'gus@example.com', '(925) 555-0171');
  check();
  const steps = () => run('coachBoard', gusId).steps;
  const green = () => run('coachList').coaches.find(coach => coach.id === gusId);
  const set = (name, value) => { coachRow(gusId)[column('Coaches', name)] = value; };
  assert.deepEqual(steps(), { email: 'untested', text: 'done', rates: 'missing', left: 2 }, 'his COACH text ticks the mobile only');
  assert.deepEqual([green().registered, green().left], [false, 2]);
  // Times and both rates in one list, answered by email: the two remaining steps at once.
  assert.equal(propose(gusId, [slot('2026-10-30', '19:00', 60)], { 50: '50', 25: '30' }).ok, true);
  replyTo('gus@example.com', 'YES', /^Confirm your coaching times and rates/);
  assert.deepEqual(steps(), { email: 'done', text: 'done', rates: 'done', left: 0 }, 'an emailed YES ticks the email, and publishes the rates');
  assert.deepEqual([green().registered, green().left], [true, 0], 'all three done: the green check');
  assert.equal(cell('Coaches', coachRow(gusId), 'email_ok'), 'gus@example.com', 'the address that answered is kept');
  // One rate is not enough: a student may book either length.
  set('rate_25', '');
  assert.deepEqual([steps().rates, green().registered], ['missing', false]);
  set('rate_25', '30');
  // A different address on file (the club list changed it) is untested until he answers from it.
  set('email', 'gus.new@example.com');
  assert.deepEqual([steps().email, green().registered], ['untested', false], 'a changed address loses the check');
  set('email', 'gus@example.com');
  assert.equal(green().registered, true, 'the tested address again: the check is back');

  // The email step's button: a test email to the address on file; a reply from that address ticks it.
  set('email', 'gus.other@example.com');
  assert.equal(steps().email, 'untested');
  const before = mailTo('gus.other@example.com').length;
  const asked = run('coachEmailCheck', gusId);
  assert.equal(asked.ok, true, asked.message);
  assert.equal(asked.message, 'Sent to g•••r@example.com. Reply YES to it, and Email turns green within a few minutes of your reply.', 'only a hint of the address');
  const test = mailTo('gus.other@example.com').pop();
  assert.equal(mailTo('gus.other@example.com').length, before + 1, 'one email, to the address on file');
  assert.match(test.subject, /^Confirm your email for CTTC coaching \[CTTC ref [0-9A-F]{10}\]$/);
  assert.match(run('coachEmailCheck', gusId).message, /a few minutes ago/, 'not again for 10 minutes');
  answerMail('gus@example.com', 'YES', test.subject);
  assert.equal(steps().email, 'untested', 'a reply from another address does not count');
  replyTo('gus.other@example.com', 'YES', /^Confirm your email for CTTC coaching/);
  assert.equal(steps().email, 'done', 'his YES from the address on file ticks it');
  assert.equal(cell('Coaches', coachRow(gusId), 'email_ok'), 'gus.other@example.com');
  assert.match(run('coachEmailCheck', gusId).message, /already confirmed/);
  set('email', 'gus@example.com');
  set('email_ok', 'gus@example.com');

  // The desk's Coaches page: only with the desk's admin key; it lists every coach and sets a mobile after a preview.
  const admin = body => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(Object.assign({ fn: 'admin' }, body)) } }).text);
  assert.equal(admin({ key: 'b'.repeat(64), action: 'coaches' }).ok, false, 'a wrong key gets nothing');
  assert.equal(admin({ key: WAKE_KEY, action: 'coaches' }).ok, false, 'nor does the wake key');
  const listed = admin({ key: ADMIN_KEY, action: 'coaches' });
  const gus = listed.coaches.find(coach => coach.id === gusId);
  assert.deepEqual([gus.name, gus.label, gus.email, gus.phone, gus.steps.left, gus.rates], ['Gus Coach', green().label, 'gus@example.com', '(925) 555-0171', 0, { 50: '50', 25: '30' }]);
  const phone = (typed, preview) => admin({ key: ADMIN_KEY, action: 'phone', coachId: gusId, phone: typed, preview });
  assert.match(phone('555-1234', true).message, /10 digit US mobile number/);
  assert.match(phone('925 555 0171', true).message, /already Coach Gus's number/);
  assert.match(phone('(925) 555-0101', true).message, /already on file for Coach Ann/, 'two coaches never share a number');
  const unchanged = JSON.stringify(grids.Coaches);
  const seen = phone('925.555.0177', true);
  assert.deepEqual([seen.ok, seen.preview, seen.before, seen.after], [true, true, '(925) 555-0171', '(925) 555-0177']);
  assert.match(seen.effect, /not yet confirmed until they text \(925\) 238-3505 from it/);
  assert.equal(JSON.stringify(grids.Coaches), unchanged, 'a preview changes nothing');
  const logged = grids.Log.length;
  assert.equal(phone('925.555.0177', false).ok, true);
  assert.equal(cell('Coaches', coachRow(gusId), 'phone'), '(925) 555-0177');
  assert.deepEqual([steps().text, green().registered], ['untested', false], 'a new number is untested, so the check goes');
  const setRow = grids.Log.slice(logged).find(line => line[2] === 'coach-phone-set');
  assert.ok(setRow && /^from [0-9A-F]{6} to [0-9A-F]{6}$/.test(setRow[5]), 'logged once, as codes');
  assert.ok(!JSON.stringify(grids.Log).includes('5550177'), 'never the number');
  // His old COACH text (by his Voice contact name) does not confirm the new number; a text after the change does.
  check();
  assert.equal(steps().text, 'untested', 'a text from before the change does not count');
  clock += 60000;
  inbound('Gus Coach', 'COACH', clock - 1000);
  check();
  assert.deepEqual([steps().text, green().registered], ['done', true], 'his first text from the new number brings the check back');
  assert.equal(cell('Coaches', coachRow(gusId), 'phone_ok'), '9255550177');

  // The one-time look-back when the checklist arrives: an emailed answer already in the Log ticks that address, unless the
  // sweep changed the address after it.
  const hal = addCoach('Hal Coach', 'hal@example.com', '(925) 555-0181');
  const ivy = addCoach('Ivy Coach', 'ivy@example.com', '(925) 555-0191');
  check();
  const row = id => coachRow(id);
  [hal, ivy].forEach(id => { row(id)[column('Coaches', 'email_ok')] = ''; row(id)[column('Coaches', 'phone_ok')] = ''; });
  const logLine = (kind, ref, at) => grids.Log.push([at, 'email', kind, ref, '-', 'applied']);
  logLine('reply:coach-slots:yes', hal, '2026-10-01T10:00:00.000Z');
  logLine('reply:coach-slots:yes', ivy, '2026-10-01T10:00:00.000Z');
  grids.Log.push(['2026-10-02T10:00:00.000Z', '-', 'coach-email-set', ivy, '-', 'from AAAAAA to BBBBBB']);
  delete properties.SETUP_STEPS_FILLED;
  context.sweep();
  assert.deepEqual([hal, ivy].map(id => run('coachBoard', id).steps.email), ['done', 'untested'], 'Hal answered from his address; Ivy answered from the one replaced since');
  assert.deepEqual([hal, ivy].map(id => run('coachBoard', id).steps.text), ['done', 'done'], 'a coach verified before keeps the mobile they have');
  assert.ok(properties.SETUP_STEPS_FILLED);
  assert.ok(grids.Log.some(line => line[2] === 'setup-steps-filled'));
  row(hal)[column('Coaches', 'email_ok')] = '';
  context.sweep();
  assert.equal(run('coachBoard', hal).steps.email, 'untested', 'it runs once');
}

// ---- Coach Admin's control center: every lesson with its steps, and controls that move a booking on through the app's own steps ----
{
  cache = {};
  clock += hours(1);
  const nedId = addCoach('Ned Coach', 'ned@example.com', '(925) 555-0161');
  check();
  const admin = body => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(Object.assign({ fn: 'admin', key: ADMIN_KEY }, body)) } }).text);
  const act = (kind, id, preview) => { cache = {}; return admin({ action: 'act', kind, id, preview }); };
  const overview = () => admin({ action: 'overview' });
  const lesson = email => { const id = cell('Requests', latestRequest(email), 'request_id'); return overview().lessons.find(entry => entry.id === id); };
  assert.equal(JSON.parse(context.doPost({ postData: { contents: JSON.stringify({ fn: 'admin', key: WAKE_KEY, action: 'overview' }) } }).text).ok, false, 'only with the admin key');
  let friday = new Date(clock + 3 * 86400000);
  while (friday.getUTCDay() !== 5) friday = new Date(+friday + 86400000);
  const date = friday.toISOString().slice(0, 10);
  publish(nedId, 'Ned Coach', [slot(date, '19:00', 60), slot(date, '20:00', 60), slot(date, '21:00', 60)]);
  const nedSlots = () => run('openSlots').slots.filter(entry => entry.coach === 'Coach Ned' && entry.minutes === 50);
  assert.equal(nedSlots().length, 3);
  const ask = (name, email, picked = nedSlots()[0]) => { cache = {}; clock += 60000; return book({ key: picked.key, name, email }); };
  const nedEmail = () => run('coachBoard', nedId).steps.email;
  assert.equal(nedEmail(), 'untested', 'he published by text, so his email is untested');

  // A request waiting on the coach: its steps, its deadline, and what the club can do about it.
  ask('Nia Student', 'nia@example.com');
  let view = overview();
  let nia = lesson('nia@example.com');
  assert.deepEqual([nia.status, nia.waitingOn, nia.attention, nia.coach, nia.student], ['pending', 'coach', 'waiting', 'Coach Ned', 'Nia Student']);
  assert.match(nia.code, /^[0-9A-F]{6}$/);
  assert.ok(nia.deadline > clock);
  assert.deepEqual(nia.actions, ['accept', 'decline', 'remind', 'resend-student']);
  assert.ok(nia.steps.some(step => step.state === 'done' && /^Email to Coach Ned \(pending\) sent$/.test(step.text)), 'what was sent');
  assert.ok(nia.steps.some(step => step.state === 'now' && /^Waiting for Coach Ned to accept/.test(step.text)), 'who it waits on');
  assert.ok(!JSON.stringify(view.lessons).includes('@'), 'no student address goes to the page');
  assert.equal(view.health.mailLeft, quota);
  assert.ok(view.counts.today.booked >= 1, 'counted like the daily summary');
  assert.ok(view.log.length > 0 && view.log.every(line => !/@/.test(line.detail + line.about)));

  // Accept for the coach: Review changes nothing; Confirm goes through his YES, and proves nothing about his email.
  const unchanged = JSON.stringify(grids.Requests);
  const reviewed = act('accept', nia.id, true);
  assert.deepEqual([reviewed.ok, reviewed.preview, reviewed.title], [true, true, 'Accept for Coach Ned']);
  assert.match(reviewed.effect, /only when they told the club YES/);
  assert.equal(JSON.stringify(grids.Requests), unchanged, 'a preview changes nothing');
  let before = sent.length;
  const accepted = act('accept', nia.id);
  assert.equal(accepted.ok, true, accepted.message);
  assert.equal(accepted.record.coach, 'Coach Ned');
  assert.equal(accepted.record.booking, nia.code, 'the desk records the booking code, never the student');
  assert.equal(statusOf('nia@example.com'), 'confirmed');
  assert.ok(sent.slice(before).some(message => message.to === 'nia@example.com' && /^Lesson confirmed/.test(message.subject)), 'the usual confirmation goes');
  assert.equal(nedEmail(), 'untested', 'the club answering is not the coach answering by email');
  assert.ok(grids.Log.some(line => line[1] === 'club' && line[2] === 'reply:coach-request:yes'), 'logged as the club\'s answer');
  assert.ok(grids.Log.some(line => line[2] === 'club-action:accept' && line[3] === nia.id));
  assert.match(act('accept', nia.id, true).message, /is confirmed now, so it cannot be accepted/, 'Confirm again finds it moved on');
  assert.deepEqual(lesson('nia@example.com').actions, ['cancel-coach', 'resend-student', 'resend-coach']);

  // Cancel for the coach, as his confirmation email promises: both sides are told, and the time opens again.
  assert.match(act('cancel-coach', nia.id, true).effect, /student is emailed .* that their coach cancelled/);
  before = sent.length;
  const textsBefore = textsTo('Ned Coach').length;
  assert.equal(act('cancel-coach', nia.id).ok, true);
  const niaRow = latestRequest('nia@example.com');
  assert.deepEqual([cell('Requests', niaRow, 'status'), cell('Requests', niaRow, 'cancelled_by')], ['cancelled', 'coach']);
  assert.ok(sent.slice(before).some(message => message.to === 'nia@example.com' && message.subject === 'Lesson cancelled by your coach'));
  assert.ok(sent.slice(before).some(message => message.to === 'ned@example.com' && /^Lesson cancelled: /.test(message.subject) && /the club cancelled your lesson/.test(message.body)));
  assert.match(textsTo('Ned Coach').slice(textsBefore).join('\n'), /the club cancelled Student Nia's lesson/);
  assert.equal(nedSlots().length, 3, 'the time is open again');
  assert.match(lesson('nia@example.com').steps.map(step => step.text).join('|'), /Cancelled by the club for Coach Ned/);
  assert.equal(act('cancel-coach', nia.id).ok, false, 'not twice');

  // Decline for the coach.
  ask('Oli Student', 'oli@example.com');
  assert.equal(act('decline', lesson('oli@example.com').id).ok, true);
  assert.equal(statusOf('oli@example.com'), 'declined');
  assert.equal(mailTo('oli@example.com').pop().subject, 'Coaching request not accepted');

  // Remind the coach now, and resend the student's email.
  ask('Ria Student', 'ria@example.com');
  const ria = lesson('ria@example.com');
  before = sent.length;
  assert.equal(act('remind', ria.id).ok, true);
  assert.match(sent.slice(before).find(message => message.to === 'ned@example.com').subject, /^Reminder: Lesson request from Ria Student \[CTTC ref /);
  before = sent.length;
  assert.equal(act('resend-student', ria.id).ok, true);
  assert.deepEqual(sent.slice(before).map(message => [message.to, message.subject]), [['ria@example.com', 'Coaching request sent to Coach Ned (not confirmed yet)']]);

  // A message the sweep has not sent hours after its step shows as stuck; running the sweep from the page sends it.
  const riaRow = latestRequest('ria@example.com');
  riaRow[column('Requests', 'student_emailed')] = '';
  riaRow[column('Requests', 'updated_at')] = new Date(clock - hours(3)).toISOString();
  const stuck = lesson('ria@example.com');
  assert.equal(stuck.attention, 'stuck');
  assert.match(stuck.next, /^Email to the student \(pending\) not sent yet/);
  assert.match(act('sweep', '', true).effect, /sends any email or text not sent yet/);
  before = sent.length;
  assert.match(act('sweep', '').message, /^Done: the sweep ran/);
  assert.ok(sent.slice(before).some(message => message.to === 'ria@example.com'));
  assert.equal(lesson('ria@example.com').attention, 'waiting');

  // A move the student asked for, applied for them; and a change dropped.
  assert.equal(act('accept', ria.id).ok, true);
  const later = nedSlots().find(entry => entry.start === '21:00');
  assert.equal(run('studentChange', { key: keyOf('ria@example.com'), action: 'move', to: later.key, contact: 'ria@example.com' }).ok, true);
  const moving = lesson('ria@example.com');
  assert.deepEqual([moving.change, moving.attention], ['move', 'waiting']);
  assert.ok(moving.actions.includes('apply-change') && moving.actions.includes('drop-change'));
  assert.match(act('apply-change', moving.id, true).effect, /move the lesson to .* with Coach Ned/);
  assert.equal(act('apply-change', moving.id).ok, true);
  assert.deepEqual([cell('Requests', latestRequest('ria@example.com'), 'start'), statusOf('ria@example.com')], ['21:00', 'pending'], 'moved: the new time goes to the coach');

  // The coach's list of times, published for him.
  assert.equal(act('publish-times', nedId, true).ok, false, 'nothing waiting');
  assert.equal(propose(nedId, mine(nedId).concat([slot(date, '22:00', 0)]).filter(entry => entry.minutes), { 50: '60', 25: '35' }).ok, true);
  assert.equal(overview().proposals.find(item => item.coachId === nedId).rates, true);
  assert.match(act('publish-times', nedId, true).effect, /as if they had replied YES/);
  before = sent.length;
  assert.equal(act('publish-times', nedId).ok, true);
  assert.equal(overview().proposals.length, 0);
  assert.deepEqual(run('openSlots').rates[nedId], { 50: '60', 25: '35' }, 'published');
  assert.ok(sent.slice(before).some(message => message.to === 'ned@example.com' && message.subject === 'Your coaching times'), 'he is told what is published');

  // Test email and test text, spaced out.
  before = sent.length;
  assert.equal(act('test-email', nedId).ok, true);
  assert.match(sent.slice(before)[0].subject, /^Confirm your email for CTTC coaching \[CTTC ref /);
  assert.match(act('test-email', nedId).message, /in the last 10 minutes/);
  replyTo('ned@example.com', 'YES', /^Confirm your email for CTTC coaching/);
  assert.equal(nedEmail(), 'done', 'his reply to the club\'s test ticks his email');
  assert.match(act('test-text', nedId, true).effect, /from the club number/);
  assert.equal(act('test-text', nedId).ok, true);
  assert.equal(textsTo('Ned Coach').pop(), context.TEST_TEXT);
  assert.match(admin({ action: 'act', kind: 'test-text', id: nedId }).message, /in the last 10 minutes/, 'one every 10 minutes');
  const ozId = addCoach('Oz Coach', 'oz@example.com', '(925) 555-0162', false);
  assert.match(act('test-text', ozId).message, /Ask them to text COACH to/, 'Voice can only answer someone who texted in');

  // The daily summary on demand: today's usual one still goes.
  const sentFor = properties.SUMMARY_SENT;
  assert.match(act('summary', '', true).effect, /^Emails "CTTC daily summary: /);
  before = sent.length;
  assert.equal(act('summary', '').ok, true);
  assert.match(sent.slice(before)[0].subject, /^CTTC daily summary: /);
  assert.equal(properties.SUMMARY_SENT, sentFor);

  // Each coach's card counts what they have on the books.
  assert.equal(act('accept', lesson('ria@example.com').id).ok, true);
  const loads = () => admin({ action: 'coaches' }).coaches.find(coach => coach.id === nedId).lessons;
  assert.deepEqual(loads(), { booked: 1, waiting: 0, times: 3 }, 'Ria\'s lesson booked; three times published');
  // A coach the club stops offering: their booked lesson is flagged (it stays booked, but leaves the desk's list), and a
  // request waiting for them cannot be accepted, so the club is told what to do.
  ask('Sol Student', 'sol@example.com', nedSlots().find(entry => entry.start === '19:00'));
  assert.deepEqual(loads(), { booked: 1, waiting: 1, times: 3 });
  const statusColumn = column('Coaches', 'status');
  coachRow(nedId)[statusColumn] = 'disabled';
  const kept = lesson('ria@example.com');
  assert.equal(kept.attention, 'stuck');
  assert.match(kept.next, /Coach Ned is not offered on the coaching page now: the lesson is still booked, but not on the desk's list/);
  assert.ok(kept.actions.includes('cancel-coach'), 'the club can still cancel it for the coach');
  const sol = lesson('sol@example.com');
  assert.match(sol.next, /their YES cannot be applied and the request will expire/);
  assert.deepEqual(sol.actions, ['resend-student'], 'no accept, decline or reminder for a coach who cannot answer');
  coachRow(nedId)[statusColumn] = '';
  assert.equal(lesson('ria@example.com').attention, 'booked', 'offered again: nothing to flag');

  // Anything else is refused.
  assert.match(act('force-status', nia.id).message, /not known/);
  assert.match(act('accept', 'not-an-id').message, /not found/);
  assert.match(act('accept', 'f'.repeat(16)).message, /not found/);
  assert.ok(!JSON.stringify(grids.Log.filter(line => /^club-action/.test(line[2]))).includes('@'), 'club actions are logged as codes');
  assertPublicIsAnonymous();
}

// ---- Nights the gym is closed: nothing is offered, booked or accepted, and what was already there is cancelled ----
{
  cache = {};
  clock += hours(1);
  // Everything here is put back afterwards: it moves the clock days ahead of the checks below.
  const kept = { clock: clock, properties: Object.assign({}, properties), inbox: inbox.length, mailbox: mailbox.length, grids: JSON.parse(JSON.stringify(grids)) };
  const closureId = addCoach('Cal Coach', 'cal@example.com', '(925) 555-0163');
  check();
  let friday = new Date(clock + 9 * 86400000);
  // A weekend no other check uses.
  const used = day => grids.Availability.concat(grids.Requests).some(line => line.includes(new Date(+day).toISOString().slice(0, 10)));
  while (friday.getUTCDay() !== 5 || used(friday) || used(+friday + 86400000)) friday = new Date(+friday + 86400000);
  const date = friday.toISOString().slice(0, 10);
  const saturday = new Date(+friday + 86400000).toISOString().slice(0, 10);
  assert.ok(saturday <= context.lastBookable_(context.pacificNow_().date), 'both days can be booked');
  publish(closureId, 'Cal Coach', [slot(date, '19:00', 60, 3), slot(date, '20:00', 60, 3), slot(date, '21:00', 60, 3), slot(saturday, '15:00', 60, 3), slot(saturday, '16:00', 60, 3)]);
  const open = () => run('openSlots').slots.filter(entry => entry.coach === 'Coach Cal');
  const on = day => open().filter(entry => entry.date === day);
  const close = (...dates) => { closuresGrid = [['closed_date']].concat(dates.map(day => [day])); cache = {}; };
  const row = email => { const line = latestRequest(email); return [cell('Requests', line, 'status'), cell('Requests', line, 'cancelled_by')]; };
  const send = (name, email, picked) => { cache = {}; clock += 60000; assert.equal(run('requestSlot', { key: picked.key, name, email }).ok, true); };
  assert.equal(open().length, 5);
  send('Fia Student', 'fia@example.com', on(date)[0]);
  check();
  say('Cal Coach', 'YES');
  assert.equal(statusOf('fia@example.com'), 'confirmed');
  send('Gil Student', 'gil@example.com', on(date)[0]);
  check();
  assert.equal(statusOf('gil@example.com'), 'pending');
  const gilAsked = askedBy('cal@example.com', /^Lesson request from Gil Student/);
  const staleKey = on(date)[0].key;
  const saturdayKey = on(saturday)[0].key;
  send('Hope Student', 'hope@example.com', on(saturday)[0]);
  check();

  // The closure is published. Before any sweep, the pages already show the day as closed, with nothing to pick on it.
  close(date);
  let page = run('openSlots');
  assert.equal(on(date).length, 0);
  assert.equal(on(saturday).length, 1, 'other days are as they were');
  assert.deepEqual(page.closed.filter(day => day.date === date), [{ date, day: context.dayLabel_(date) }]);
  assert.ok(!page.board.some(entry => entry.date === date) && !page.days.some(day => day.date === date));
  assert.ok(!JSON.stringify(page.schedule).includes('Fia'), 'the lessons on it are off the public list');
  let board = run('coachBoard', closureId);
  assert.ok(!board.days.some(day => day.date === date) && board.closed.some(day => day.date === date));
  assert.equal(board.board.filter(entry => entry.date === date).length, 0);
  // A page left open from before is refused, for a student, a move and a coach.
  assert.match(run('requestSlot', { key: staleKey, name: 'Ivo Student', email: 'ivo@example.com' }).message, /no longer available/);
  assert.match(run('studentChange', { key: saturdayKey, action: 'move', to: staleKey, contact: 'hope@example.com' }).message, /no longer open/);
  assert.match(propose(closureId, [slot(date, '21:30', 30)]).message, /^The gym is closed on Friday, /);

  // The coach's YES to a request on that night, before the sweep: not a booking. Both sides are told once, and why.
  let before = sent.length;
  let textsBefore = textsTo('Cal Coach').length;
  answerMail('cal@example.com', 'YES', gilAsked);
  assert.deepEqual(row('gil@example.com'), ['cancelled', 'closure']);
  assert.deepEqual(row('fia@example.com'), ['cancelled', 'closure'], 'the confirmed lesson too');
  assert.deepEqual(row('hope@example.com'), ['pending', ''], 'the Saturday request still waits for its coach');
  const told = () => sent.slice(before).filter(message => /^No lesson, the gym is closed: Fri /.test(message.subject));
  assert.deepEqual(told().map(message => message.to).sort(), ['cal@example.com', 'cal@example.com', 'fia@example.com', 'gil@example.com']);
  assert.match(told().find(message => message.to === 'fia@example.com').body, /The gym is closed on Friday, .*, so Student Fia's lesson with Coach Cal at 7:00 PM will not go ahead\./);
  assert.match(told().find(message => message.to === 'fia@example.com').body, /Coach Cal is being told too/);
  assert.equal(sent.slice(before).filter(message => /confirmed/i.test(message.subject)).length, 0, 'nothing says the lesson is on');
  assert.equal(textsTo('Cal Coach').slice(textsBefore).filter(body => /The gym is closed on Fri .* will not go ahead/.test(body)).length, 2);
  before = sent.length;
  cache = {};
  context.sweep();
  assert.equal(told().length, 0, 'told once');
  const admin = body => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(Object.assign({ fn: 'admin', key: ADMIN_KEY }, body)) } }).text);
  const shown = admin({ action: 'overview' }).lessons.find(entry => entry.student === 'Fia Student');
  assert.equal(shown.attention, 'done');
  assert.match(shown.steps.map(step => step.text).join('|'), /Cancelled because the gym is closed that day/);
  assert.equal(context.dayCounts_(context.rows_('Log'), context.pacificNow_().date).gymClosed, 2, 'for the daily summary');

  // The coach changes other times meanwhile: the closed night's times are neither shown as removed nor lost.
  assert.equal(propose(closureId, mine(closureId).concat([slot(saturday, '17:00', 60, 3)])).ok, true);
  assert.doesNotMatch(mailTo('cal@example.com').pop().body, /Remove: /);
  say('Cal Coach', 'YES');
  assert.equal(on(saturday).length, 2);
  // The closure comes off the list: the times are offered again (the cancelled lessons stay cancelled).
  close();
  assert.equal(on(date).length, 3);

  // A list sent before a closure, answered after it: the rest is published, and the coach is told what was not.
  assert.equal(propose(closureId, mine(closureId).filter(entry => entry.date !== saturday || entry.start !== '17:00').filter(entry => entry.start !== '19:00')
    .concat([slot(date, '19:00', 30, 3)])).ok, true);
  close(date);
  assert.ok(!run('coachBoard', closureId).pending.some(entry => entry.date === date), 'the page does not send a closed night back');
  say('Cal Coach', 'YES');
  assert.ok(textsTo('Cal Coach').slice(-3).some(body => /could not be added because the gym is closed that day\./.test(body)));
  assert.equal(on(saturday).length, 1);

  // UNDO of a cancelled lesson on a night that has closed since stays cancelled, and says why.
  close();
  send('Jan Student', 'jan@example.com', on(date)[0]);
  check();
  say('Cal Coach', 'YES');
  say('Cal Coach', 'YES');
  assert.equal(statusOf('jan@example.com'), 'confirmed');
  cancelLesson('jan@example.com');
  close(date);
  replyTo('jan@example.com', 'UNDO', /^Coaching lesson cancelled/);
  assert.deepEqual(row('jan@example.com'), ['cancelled', 'student']);
  assert.match(mailTo('jan@example.com').pop().body, /the gym is closed that day/);

  // No list yet, or one that cannot be read, closes nothing.
  for (const grid of [null, [], [['something else'], [date]]]) {
    closuresGrid = grid;
    cache = {};
    assert.equal(on(date).length, 3);
  }
  assertPublicIsAnonymous();

  // ---- The day before a lesson, the student and the coach are reminded ----
  closuresGrid = null;
  cache = {};
  if (statusOf('hope@example.com') === 'pending') replyTo('cal@example.com', 'YES', /^Lesson request from Hope Student/);
  assert.equal(statusOf('hope@example.com'), 'confirmed');
  const pick = start => on(saturday).find(entry => entry.start === start);
  send('Hope Junior', 'hope@example.com', pick('16:00'));
  replyTo('cal@example.com', 'YES', /^Lesson request from Hope Junior/);
  assert.equal(statusOf('hope@example.com'), 'confirmed');
  context.LESSON_REMIND_FROM = LESSON_REMIND_FROM;
  const pacificAt = (day, time) => { for (const offset of [7, 8]) { const at = Date.parse(day + 'T' + time + ':00Z') + hours(offset); if (pacific(at) === day + ' ' + time) return at; } throw new Error('no such time'); };
  const reminded = () => sent.slice(before).filter(message => /^Reminder: (your coaching|\d+ lessons?) /.test(message.subject));
  const dayBefore = field => requestBy('hope@example.com').filter(line => cell('Requests', line, 'status') === 'confirmed').map(line => !!cell('Requests', line, field));
  const sweepAt = (day, time) => { clock = pacificAt(day, time); cache = {}; before = sent.length; context.sweep(); return reminded(); };
  const thursday = new Date(+friday - 86400000).toISOString().slice(0, 10);
  assert.equal(sweepAt(thursday, '12:00').length, 0, 'not two days before');
  assert.equal(sweepAt(date, '08:59').length, 0, 'not before 9 AM Pacific');
  // The day's emails are spent: nothing is marked as sent, and the next sweep tries again.
  const full = quota;
  quota = 10;
  assert.equal(sweepAt(date, '09:00').length, 0);
  assert.deepEqual([dayBefore('student_day_before'), dayBefore('coach_day_before')], [[false, false], [false, false]]);
  quota = full;
  let both = sweepAt(date, '17:30');
  assert.deepEqual(both.map(message => message.to).sort(), ['cal@example.com', 'hope@example.com'], 'one each, though it is Saturday in UTC and there are two lessons');
  const toStudent = both.find(message => message.to === 'hope@example.com');
  assert.match(toStudent.subject, /^Reminder: your coaching lessons tomorrow, Sat .*, 3:00 PM$/);
  assert.match(toStudent.body, /Hope Student[\s\S]*Hope Junior/);
  assert.match(toStudent.body, /Cal Coach, cal@example\.com, \(925\) 555-0163/);
  assert.match(toStudent.body, /Can't make it\?/i);
  const toCoach = both.find(message => message.to === 'cal@example.com');
  assert.match(toCoach.subject, /^Reminder: 2 lessons tomorrow, Sat /);
  assert.match(toCoach.body, /3:00[\s\S]*Hope Student, hope@example\.com[\s\S]*4:00[\s\S]*Hope Junior/);
  assert.deepEqual([dayBefore('student_day_before'), dayBefore('coach_day_before')], [[true, true], [true, true]]);
  assert.equal(sweepAt(date, '18:30').length, 0, 'once');
  assert.equal(statusOf('hope@example.com'), 'confirmed');
  // One confirmed today has just had its own emails; a coach with no email gets a text; a closed night gets neither.
  const reset = (field, value) => requestBy('hope@example.com').forEach(line => { line[column('Requests', field)] = value; });
  reset('student_day_before', '');
  reset('coach_day_before', '');
  reset('updated_at', new Date(clock).toISOString());
  assert.equal(sweepAt(date, '19:30').length, 0, 'confirmed today');
  reset('updated_at', new Date(clock - hours(48)).toISOString());
  closuresGrid = [['closed_date'], [saturday]];
  assert.equal(sweepAt(date, '20:30').length, 0, 'closed: they are told that instead');
  assert.deepEqual(row('hope@example.com'), ['cancelled', 'closure']);
  closuresGrid = null;
  reset('status', 'confirmed');
  reset('cancelled_by', '');
  ['student_emailed', 'coach_emailed', 'coach_texted'].forEach(field => reset(field, 'confirmed'));
  reset('student_day_before', new Date(clock).toISOString());
  reset('updated_at', new Date(clock - hours(48)).toISOString());
  coachRow(closureId)[column('Coaches', 'email')] = '';
  textsBefore = textsTo('Cal Coach').length;
  assert.equal(sweepAt(date, '21:30').length, 0);
  assert.deepEqual(textsTo('Cal Coach').slice(textsBefore).filter(body => /Reminder/.test(body)).map(body => body.replace(/, Sat \w+ \d+/, ', Sat')),
    ['CTTC: Reminder: 2 lessons tomorrow, Sat: 3:00 PM Student Hope (50 min, Table 3); 4:00 PM Student Hope (50 min, Table 3).']);
  coachRow(closureId)[column('Coaches', 'email')] = 'cal@example.com';
  context.LESSON_REMIND_FROM = '99:00';
  clock = kept.clock;
  inbox.length = kept.inbox;
  mailbox.length = kept.mailbox;
  Object.keys(properties).forEach(key => { delete properties[key]; });
  Object.assign(properties, kept.properties);
  Object.keys(kept.grids).forEach(name => { grids[name].splice(0, grids[name].length, ...kept.grids[name]); });
  cache = {};
}

// ---- Coach initials, and students who opt in to texts by texting STUDENT ----
{
  const abeId = addCoach('Abe Coach', 'abe@example.com', '(925) 555-0161');
  assert.equal(coachRow(abeId)[5], 'Coach A2', 'two coaches with one initial are still told apart');
  publish(abeId, 'Abe Coach', [slot('2026-10-17', '16:00', 30), slot('2026-10-17', '16:30', 30)]);

  cache = {};
  const piaPhone = '"(925) 555-0123 (SMS)" <19255550100.19255550123.abc@txt.voice.google.com>';
  const pia = () => textsTo('(925) 555-0123');
  const studentRow = () => grids.Students.find(line => line[1] === 'pia@example.com');
  const abeSlot = () => run('openSlots').slots.find(entry => entry.coach === 'Coach Abe');
  assert.equal(run('requestSlot', form(abeSlot(), { name: 'Pia Student', email: 'pia@example.com', phone: '555-12' })).ok, false, 'a number that is not a US mobile is refused');
  const piaFirst = run('requestSlot', form(abeSlot(), { name: 'Pia Student', email: 'pia@example.com', phone: '(925) 555-0123' }));
  assert.equal(piaFirst.ok, true);
  assert.equal(piaFirst.texts, true);
  assert.equal(piaFirst.textNumber, '(925) 238-3505');
  assert.match(mailTo('pia@example.com').pop().body, new RegExp('You will show on the site as "' + piaFirst.label + '"'));
  assert.deepEqual(pia(), [], 'a new request is never a question to the student, by text or email');
  const second = run('requestSlot', form(abeSlot(), { name: 'Pia Student', email: 'pia@example.com' }));
  assert.equal(second.texts, false, 'the number is optional');
  assert.match(second.message, /^Request sent to Coach Abe\./);
  replyTo('abe@example.com', 'NO', /^Lesson request from Pia Student/);
  assert.deepEqual([cell('Students', studentRow(), 'name'), cell('Students', studentRow(), 'phone'), cell('Students', studentRow(), 'texts')], ['Pia Student', '9255550123', ''], 'a request without a number keeps the one on file');
  const welcome = mailTo('pia@example.com').find(message => /not confirmed yet/.test(message.subject));
  assert.match(welcome.body, /send a text with the word STUDENT to \(925\) 238-3505/);

  check();
  assert.equal(pia().length, 0);
  inbound('Someone Else', 'STUDENT', clock + 1000, otherFrom);
  inbound('(925) 555-0123', 'Student', clock + 2000, piaPhone);
  check();
  assert.equal(textsTo('Someone Else').length, 0, 'a number nobody gave gets no answer');
  assert.deepEqual(pia(), ['CTTC: You will get texts about your coaching lessons, such as cancellations. Text STOP to stop.']);
  assert.equal(cell('Students', studentRow(), 'texts'), 'yes');
  check();
  assert.equal(pia().length, 1, 'the same text is answered once');

  say('Abe Coach', 'YES');
  assert.equal(statusOf('pia@example.com'), 'declined', 'the coach declined her second request by email');
  assert.equal(cell('Requests', requestBy('pia@example.com')[0], 'status'), 'confirmed');
  assert.equal(pia()[1], 'CTTC: ' + piaFirst.label + ', your lesson with Coach Abe on Sat Oct 17, 4:00 PM is confirmed. Coach: Abe Coach, abe@example.com, (925) 555-0161.',
    "sent as a reply to the student's own text, with the coach's contact details");
  assert.match(textsTo('Abe Coach').join('\n'), /Student: Pia Student, pia@example\.com, \(925\) 555-0123\./, "the coach gets the student's mobile number too");
  assert.match(mailTo('abe@example.com').find(message => /^Lesson confirmed/.test(message.subject)).body, /Student: Pia Student, pia@example\.com, \(925\) 555-0123/);
  // With texts on, a move is asked by text as well as email, and either answer counts. Her mobile number identifies her.
  sent.length = 0;
  const firstLesson = () => cell('Requests', requestBy('pia@example.com')[0], 'status') + ' ' + cell('Requests', requestBy('pia@example.com')[0], 'change');
  assert.equal(run('studentChange', { key: keyOf('pia@example.com'), action: 'move', to: abeSlot().key, contact: '925.555.0123' }).ok, true);
  assert.match(mailTo('pia@example.com')[0].subject, /^Confirm: move your lesson/);
  assert.match(pia()[2], new RegExp('^CTTC: Reply YES to move ' + piaFirst.label + '\'s lesson on Sat Oct 17, 4:00 PM to .+ \\(Coach Abe\\), or NO to keep it\\.$'));
  say('Someone Else', 'YES', otherFrom);
  assert.match(firstLesson(), /^confirmed move:/, 'a YES from another phone does nothing');
  say('(925) 555-0123', 'no', piaPhone);
  assert.equal(firstLesson(), 'confirmed ', 'her texted NO keeps the lesson');
  assert.match(pia()[3], /^CTTC: OK, nothing changed\. /);
  // A cancel by her mobile number goes ahead at once, and the text says how to undo it.
  assert.equal(run('studentChange', { key: keyOf('pia@example.com'), action: 'cancel', contact: '925.555.0123' }).cancelled, true);
  assert.equal(firstLesson(), 'cancelled ');
  assert.equal(pia()[4], 'CTTC: ' + piaFirst.label + ', your lesson on Sat Oct 17, 4:00 PM is cancelled. By mistake? Reply UNDO to our email.');
  // A new request goes straight to the coach for her too: nothing is texted to her until the coach answers.
  const third = run('requestSlot', form(abeSlot(), { name: 'Pia Student', email: 'pia@example.com' }));
  assert.match(third.message, /^Request sent to Coach Abe\. It is not booked until Coach Abe accepts\./);
  assert.equal(statusOf('pia@example.com'), 'pending');
  assert.equal(pia().length, 5, 'no question is texted to her');
  say('Abe Coach', 'NO');
  assert.equal(pia()[5], 'CTTC: ' + piaFirst.label + ', Coach Abe cannot do Sat Oct 17, 4:00 PM. You are not booked. Pick another time at concordtabletennisclub.com/coaching.html.', 'the answer is texted');
  assert.doesNotMatch(pia().filter((body, index) => index !== 1).join(' '), /Pia Student|pia@|Abe Coach|[?]t=/, 'first names only in a text, except the confirmation');
  const piaCount = pia().length;
  context.sweep();
  assert.equal(pia().length, piaCount, 'never repeated');

  inbound('(925) 555-0123', 'STOP', clock + 3000, piaPhone);
  check();
  assert.equal(pia()[piaCount], 'CTTC: Coaching texts are off. Text STUDENT to turn them back on.');
  assert.equal(cell('Students', studentRow(), 'texts'), '');
  assert.equal(run('requestSlot', form(abeSlot(), { name: 'Pia Student', email: 'pia@example.com' })).ok, true);
  replyTo('abe@example.com', 'NO', /^Lesson request from Pia Student/);
  assert.equal(statusOf('pia@example.com'), 'declined');
  assert.equal(pia().length, piaCount + 1, 'no texts after STOP');
}

// ---- Time zones ----
{
  // 8 PM Friday in California is already Saturday in UTC: "today" and "a day's notice" still follow Pacific time.
  clock = Date.parse('2026-10-03T03:00:00Z');
  inbox.length = 0;
  inbound('Ann Coach', 'COACH', clock - 60000);
  assert.equal(run('coachBoard', annId).days[0].date, '2026-10-02', "today's Friday is still today");
  assert.match(propose(annId, mine(annId).concat(slot('2026-10-02', '19:30', 30))).message, /Nothing changed/, 'a slot that has already started is left out');
  publish(annId, 'Ann Coach', mine(annId).concat(slot('2026-10-02', '21:00', 30)));
  assert.ok(mine(annId).some(entry => entry.date === '2026-10-02' && entry.start === '21:00'));
  assert.deepEqual(run('openSlots').slots.filter(entry => entry.date === '2026-10-02').map(entry => entry.start), ['21:00'],
    'at 8 PM Pacific (already Saturday in UTC), tonight\'s 9 PM can still be requested; nothing that has started can');
  // After the clocks go back the label still says Pacific Time and the wall-clock hour is unchanged.
  clock = Date.parse('2026-11-01T12:00:00Z');
  publish(annId, 'Ann Coach', mine(annId).concat(slot('2026-11-06', '19:00', 30)));
  const later = run('openSlots').slots.find(entry => entry.date === '2026-11-06' && entry.start === '19:00');
  assert.equal(later.label, 'Friday, November 6, 2026, 7:00 PM to 7:25 PM Pacific Time');
  clock = START;
}

// ---- Rate limit ----
cache = {};
let refused = 0;
for (let index = 0; index < 40; index += 1) if (!run('requestSlot', { key: 'x', name: 'Flood', email: 'flood' + index + '@example.com' }).ok) refused += 1;
assert.equal(refused, 40);
cache = {};
let busy = 0;
for (let index = 0; index < 40; index += 1) if (/Too many/.test(run('coachPropose', 'f'.repeat(16), []).message || '')) busy += 1;
assert.ok(busy > 0, 'a burst is slowed down');

// ---- The club site's copy of the page calls the app with fetch (doPost), without cookies ----
{
  const post = body => { cache = {}; const output = context.doPost({ postData: { contents: body } }); assert.equal(output.type, 'JSON'); return JSON.parse(output.text); };
  cache = {};
  assert.deepEqual(post(JSON.stringify({ fn: 'openSlots', args: [] })), run('openSlots'), 'the same answer as google.script.run');
  cache = {};
  assert.deepEqual(post(JSON.stringify({ fn: 'coachList', args: [] })), run('coachList'));
  ['setup', 'sweep', 'checkTexts', 'doGet', 'doPost', 'logView_', 'constructor', '__proto__', 'toString'].forEach(fn => {
    assert.deepEqual(post(JSON.stringify({ fn, args: [] })), { ok: false, message: 'Unknown request.' }, fn + ' cannot be called from the site');
  });
  assert.deepEqual(post('not json'), { ok: false, message: 'Something went wrong. Please try again.' });
  assert.deepEqual(post(''), { ok: false, message: 'Unknown request.' });
  assert.deepEqual(post('x'.repeat(100001)), { ok: false, message: 'Unknown request.' }, 'an oversized request is refused');
  assert.deepEqual(JSON.parse(context.doPost(undefined).text), { ok: false, message: 'Unknown request.' });
  cache = {};
}

// ---- doGet and the page ----
templates.length = 0;
const served = context.doGet({ parameter: { t: '"><script>alert(1)</script>' } });
assert.equal(templates.length, 1);
assert.deepEqual(Object.keys(templates[0]).sort(), ['evaluate', 'name'], 'nothing from the address reaches the page');
const initial = JSON.parse(/var INITIAL = (.*);\n/.exec(served.getContent())[1]);
assert.deepEqual(Object.keys(initial), ['openSlots', 'coachList'], 'the first screen comes with the page');
assert.deepEqual(initial.openSlots, run('openSlots'));
assert.deepEqual(initial.coachList, run('coachList'));
assert.doesNotMatch(served.getContent(), /alert\(1\)/);
assert.equal(context.scriptJson_({ name: '</script><script>alert(1)</script>\u2028' }), '{"name":"\\u003c/script>\\u003cscript>alert(1)\\u003c/script>\\u2028"}', 'a name cannot end the script');
const openBooks = Object.keys(books).length;
const brokenId = properties.COACHING_DB_ID;
properties.COACHING_DB_ID = '';
context.openBooks_ = {};
context.bookIds_ = {};
const fallback = context.doGet({});
assert.match(fallback.getContent(), /var INITIAL = null;/, 'on a problem the page loads its data itself');
properties.COACHING_DB_ID = brokenId;
assert.equal(Object.keys(books).length, openBooks);

const page = fs.readFileSync(__dirname + '/Index.html', 'utf8');
assert.doesNotMatch(page, /<\?/, 'the page is static: no template tags');
assert.doesNotMatch(page, /<script[^>]*\ssrc=|<link[^>]*rel="stylesheet"/i, 'the page loads nothing from elsewhere');
assert.doesNotMatch(page, /<\?!=|innerHTML|outerHTML|document\.write|eval\(/, 'nothing typed by a visitor is turned into markup');
assert.doesNotMatch(page, /var status\b/, 'window.status must not be shadowed');
assert.match(page, /Which CTTC registered coach are you\?/);
const script = /<script>([\s\S]*?)<\/script>/.exec(page)[1];
new vm.Script(script);
const called = new Set([...script.matchAll(/(?:call|guarded|load|preload)\((?:[a-z]+, )?'([A-Za-z]+)'/g)].map(match => match[1]));
assert.deepEqual([...called].sort(), ['coachBoard', 'coachEmailCheck', 'coachList', 'coachPropose', 'joinWaitlist', 'openSlots', 'requestSlot', 'studentChange']);
for (const name of called) assert.ok(globals.includes(name) && !name.endsWith('_'), name + ' exists and is callable from the page');

// ---- The site page that frames the app ----
const sitePage = fs.readFileSync(__dirname + '/../coaching.html', 'utf8');
assert.match(sitePage, /<button id="coaching-launch"[^>]* hidden>/, 'the button stays hidden until the app is deployed');
assert.match(sitePage, /<iframe id="coaching-frame"/);
assert.doesNotMatch(sitePage, /sign-in link/i, 'coaches no longer sign in');
const siteScript = /<script>\s*\(function \(\) \{\s*\/\/ The coaching app[\s\S]*?<\/script>/.exec(sitePage)[0].replace(/^<script>|<\/script>$/g, '');
assert.match(siteScript, /var APP_PAGE = 'coaching-app\.html';/, 'the site frames its own copy of the page');
assert.doesNotMatch(siteScript, /script\.google\.com/, 'never Google\'s page host, which can refuse a browser signed in to several Google accounts');
const workflow = fs.readFileSync(__dirname + '/../.github/workflows/update-data.yml', 'utf8');
assert.match(workflow, /cp coaching-app\/Index\.html _site\/coaching-app\.html/, 'the site publishes the page');
const apiUrl = /var API_URL = '([^']+)';/.exec(page)[1];
assert.match(apiUrl, /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/, 'the copy calls a released /exec address, never /dev');
assert.ok(fs.readFileSync(__dirname + '/../docs/coaching-flow.md', 'utf8').includes(apiUrl), 'the address is written down for maintainers');
const appUrl = 'coaching-app.html';
const SITE = 'https://concordtabletennisclub.com';
const openSite = (search, script = siteScript) => {
  const nodes = {};
  const node = id => nodes[id] = nodes[id] || { id, hidden: id === 'coaching-launch', attributes: {}, listeners: {}, opened: false,
    getAttribute(name) { return this.attributes[name] || null; }, setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(type, handler) { this.listeners[type] = handler; }, showModal() { this.opened = true; }, close() { this.opened = false; } };
  const loaded = [];
  const messages = [];
  vm.runInNewContext(script, { URLSearchParams, setTimeout: handler => handler(), location: { search }, document: { getElementById: node }, window: { location: { origin: SITE }, addEventListener: (type, handler) => { if (type === 'load') loaded.push(handler); if (type === 'message') messages.push(handler); } } });
  nodes.load = () => loaded.forEach(handler => handler());
  nodes.message = event => messages.forEach(handler => handler(event));
  return nodes;
};
let site = openSite('');
assert.equal(site['coaching-launch'].hidden, false);
assert.equal(site['coaching-dialog'].opened, false, 'the dialog opens on the click');
site.load();
assert.equal(site['coaching-frame'].attributes.src, appUrl, 'the app loads in the background once the page is in');
assert.equal(site['coaching-dialog'].opened, false);
site = openSite('');
site['coaching-launch'].listeners.click();
assert.equal(site['coaching-dialog'].opened, true);
assert.equal(site['coaching-frame'].attributes.src, appUrl);
assert.match(sitePage, /<p id="coaching-loading"[^>]*>Loading/, 'the dialog says it is loading instead of showing a blank page');
assert.notEqual(site['coaching-loading'].hidden, true);
site.message({ data: 'cttc-coaching-ready', origin: 'https://evil.example.com' });
site.message({ data: 'other', origin: 'https://n-abc123-0lu-script.googleusercontent.com' });
assert.notEqual(site['coaching-loading'].hidden, true, 'only the app can clear the loading note');
site.message({ data: 'cttc-coaching-ready', origin: 'https://n-abc123-0lu-script.googleusercontent.com' });
assert.equal(site['coaching-loading'].hidden, true, 'the note goes once the app is drawn, also by Google\'s page when the copy hands over to it');
site = openSite('');
site.message({ data: 'cttc-coaching-ready', origin: SITE });
assert.equal(site['coaching-loading'].hidden, true, 'the site\'s own copy clears it');
site = openSite('');
site['coaching-frame'].listeners.load();
assert.equal(site['coaching-loading'].hidden, true, 'and never stays forever');
assert.match(page, /postMessage\('cttc-coaching-ready', '\*'\)/);
{
  // Offer all slots: run the page's own offerAll and overlapsMine on a 3 hour Friday (6 half hours).
  const pick = (name) => page.match(new RegExp('\\n    function ' + name + '\\([\\s\\S]*?\\n    }\\n'))[0];
  const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const fromMinutes = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const offerAll = (length, used, held, wanted) => {
    const sandbox = { length, held, wanted, toMinutes, fromMinutes, shown: [], drawn: 0 };
    sandbox.show = (text, kind) => sandbox.shown.push([text, kind]);
    sandbox.draw = () => { sandbox.drawn += 1; };
    vm.runInNewContext(pick('offerAll') + pick('overlapsMine') + 'offerAll({ date: "2026-10-09", start: "19:00" }, 1, used, 6);', Object.assign(sandbox, { used }));
    return sandbox;
  };
  let result = offerAll(60, {}, [], []);
  assert.deepEqual(result.wanted.map((s) => s.start + '/' + s.minutes), ['19:00/60', '20:00/60', '21:00/60'], 'a free table becomes three hours');
  assert.equal(result.drawn, 1);
  result = offerAll(60, { '1:1': true, '1:4': true }, [], []);
  assert.deepEqual(result.wanted.map((s) => s.start + '/' + s.minutes), ['19:00/30', '20:00/60', '21:30/30'], 'gaps around taken times are filled');
  result = offerAll(60, {}, [{ date: '2026-10-09', start: '20:00', slot: 60 }], [{ date: '2026-10-09', start: '19:00', minutes: 30, table: 2 }]);
  assert.deepEqual(result.wanted.slice(1).map((s) => s.start + '/' + s.minutes), ['19:30/30', '21:00/60'], 'times the coach already has at another table are skipped');
  result = offerAll(30, {}, [{ date: '2026-10-09', start: '19:00', slot: 180 }], []);
  assert.equal(result.wanted.length, 0);
  assert.match(result.shown[0][0], /overlaps another of your times/, 'and saying so when nothing is left');
  assert.match(page, /'Offer all slots'/);

  // The coach's grid draws every coaching table, empty ones included, so any of them can be offered.
  const heads = (list) => {
    const node = () => ({ appendChild() {} });
    const sandbox = { data: { tables: context.TABLES }, length: 60, toMinutes, fromMinutes, time12: String, heads: [],
      cells: () => list, el: node, coachCell: node, offerButton: node };
    sandbox.tableHead = (day, table) => { sandbox.heads.push(table); return node(); };
    vm.runInNewContext(pick('coachGrid') + 'coachGrid({ date: "2026-10-09", start: "19:00", end: "22:00" });', sandbox);
    return sandbox.heads;
  };
  assert.deepEqual(heads([]), [1, 2, 3, 4], 'an empty night shows all four tables to the coach');
  assert.deepEqual(heads([{ table: 1, first: 0, span: 2 }]), [1, 2, 3, 4], 'and a busy one too');
}
site = openSite('?t=abc.def');
assert.equal(site['coaching-dialog'].opened, false, 'the page opens nothing by itself');
site['coaching-launch'].listeners.click();
assert.equal(site['coaching-frame'].attributes.src, appUrl, 'and nothing from the address reaches the frame');

// A failure's detail keeps the error but never an address, a number, quoted text or a long id.
cache = {};
context.logError_('check the cleaner', new Error('Invalid email: sam@example.com, "Sam Student", \'Pat\', +1 (925) 555-1234, sheet 1d1vTRF839PRzLy4cEt70sA3yX1A'), 'r1');
assert.deepEqual(grids.Log[grids.Log.length - 1].slice(1), ['error', 'check-the-cleaner', 'r1', '-',
  'Error: Invalid email: <address> "…", \'…\', <number>, sheet <id>']);
context.logError_('check the cleaner', new Error('again'), 'r1');
assert.equal(grids.Log[grids.Log.length - 1][5].startsWith('Error: Invalid'), true, 'the same failure is not logged twice within 10 minutes');
context.checkTexts();
context.sweep();
// ?log shows the latest sends to anyone, as JSON: times, kinds and codes only.
cache = {};
const logView = context.doGet({ parameter: { log: '' } });
assert.equal(logView.type, 'JSON');
const viewed = JSON.parse(logView.text);
assert.equal(viewed.ok, true);
assert.equal(viewed.runs.checkTexts.ok, true, 'the last minute check is shown');
assert.deepEqual(viewed.runs.checkTexts.failed, []);
assert.equal(viewed.runs.sweep.ok, true, 'and the last sweep');
assert.match(viewed.runs.sweep.at, /^\d{4}-\d\d-\d\dT/);
assert.equal(viewed.lines.length, Math.min(context.LOG_SHOWN, grids.Log.length - 1));
viewed.lines.forEach(line => {
  assert.deepEqual(Object.keys(line), ['at', 'channel', 'kind', 'ref', 'to', 'detail']);
  assert.match(line.at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/);
  assert.match(line.channel, /^(email|text|step|error|club|-)$/);
  assert.match(line.kind, /^[a-z0-9_:-]+$/);
  assert.match(line.ref, /^([0-9A-F]{6}|-)$/, 'what a message was about is shown only as a code');
  assert.match(line.to, /^([0-9A-F]{6}|-)$/);
});
const rawIds = new Set(requestRows().map(line => cell('Requests', line, 'request_id')));
assert.ok(!viewed.lines.some(line => rawIds.has(line.ref)), 'never a request id from the private Sheet');
assert.doesNotMatch(logView.text, PRIVATE, 'never a name or address');
assert.doesNotMatch(logView.text.replace(/"(ref|to)":"[0-9A-F-]+"|"at":"[^"]+"/g, ''), /\d{3}\D?\d{3}\D?\d{4}/, 'or a number');
const sameRef = viewed.lines.filter(line => line.kind === 'student_emailed:pending' || line.kind === 'coach_emailed:pending');
assert.ok(sameRef.length >= 2 && sameRef.every(line => viewed.lines.filter(other => other.ref === line.ref).length >= 2), 'messages about one request share its code');
// One booking's whole story at ?log=<code>: the code in its emails, its steps, what was sent and the replies, in order.
cache = {};
const samRequest = requestBy('sam@example.com')[0];
const samCode = context.bookingCode_({ request_id: cell('Requests', samRequest, 'request_id') });
assert.match(samCode, /^[0-9A-F]{6}$/);
const samCodes = requestBy('sam@example.com').map(line => context.bookingCode_({ request_id: cell('Requests', line, 'request_id') }));
const samMail = allSent.filter(message => message.to.toLowerCase() === 'sam@example.com' && message.subject !== 'We could not read your reply');
assert.ok(samMail.every(message => samCodes.some(code => message.body.includes('Booking code: ' + code + '. Quote it if you contact the club about this lesson.'))),
  'every email to the student about a booking carries its code');
assert.ok(samMail.filter(message => message.body.includes(samCode)).length >= 4, 'sent to the coach, confirmed, cancelled, back on, cancelled again');
assert.ok(allSent.filter(message => /^Lesson (request from|confirmed)/.test(message.subject) && message.to === 'ann@example.com' && message.body.includes(samCode)).length >= 2,
  'and so do the coach\'s');
const story = JSON.parse(context.doGet({ parameter: { log: samCode.toLowerCase() } }).text);
assert.ok(story.lines.length && story.lines.every(line => line.ref === samCode), 'only that booking\'s lines');
assert.deepEqual(story.lines.filter(line => line.channel === 'step').map(line => line.kind + ' ' + line.detail.replace(/^waiting on coach until .*, /, '')),
  ['step:pending booked on the page', 'step:confirmed ', 'step:cancelled by student, cancelled on the page', 'step:confirmed undone by the student', 'step:cancelled by student, cancelled on the page']);
assert.match(story.lines[0].detail, /^waiting on coach until \w+day, .*, booked on the page$/, 'each step says who must act and by when, and the first that it came from the page');
assert.deepEqual(story.lines.filter(line => line.kind.startsWith('reply:')).map(line => line.kind + ' ' + line.detail),
  ['reply:coach-request:yes applied, now confirmed', 'reply:student-u:undo applied, now confirmed', 'reply:student-u:undo not applied, now cancelled (another student has booked that time since)']);
assert.deepEqual(Object.keys(story.booking), ['code', 'date', 'start', 'status', 'waitingOn', 'deadline']);
assert.equal(story.booking.code, samCode);
assert.equal(story.booking.status, 'cancelled');
assert.equal(JSON.parse(context.doGet({ parameter: { log: '000000' } }).text).booking, null, 'an unknown code finds nothing');
assert.equal(JSON.parse(context.doGet({ parameter: { log: '' } }).text).booking, undefined);
const movedStep = grids.Log.slice(1).find(line => /^moved from [0-9A-F]{6}$/.test(String(line[5]).split(', ').pop()));
assert.ok(movedStep && movedStep[2] === 'step:pending', 'a move logs the new booking with the code it came from');
assert.ok(grids.Log.slice(1).some(line => line[2] === 'step:expired'), 'the sweep logs an expiry as a step');
assert.match(story.runs.checkTexts.mail, /^q=\d+ late=\d+/, 'the last minute check shows the same mail counts as the status read-out');
// ?counts: how much coaching there has been, by the lesson's own date, as totals. Only confirmed lessons, once their day has come;
// one student with two lessons is one student, and has a first lesson once.
{
  const kept = [grids.Requests.slice(1), clock, cache], blank = grids.Requests[1];
  const lesson = (date, start, minutes, name, status = 'confirmed', coach = 'c1') => grids.Requests[0].map((head, i) =>
    ({ date, start, minutes: String(minutes), student_name: name, student_label: 'Student ' + name[0], status, coach_id: coach })[head] || (head === 'request_id' ? 'r' + date + start : blank[i]));
  clock = Date.parse('2026-10-31T19:00:00Z');
  cache = {};
  grids.Requests.splice(1, Infinity, lesson('2026-10-30', '19:00', 60, 'Sam Student'), lesson('2026-10-30', '20:00', 30, 'sam  student'), lesson('2026-10-23', '19:00', 30, 'Sam Student'),
    lesson('2026-10-31', '15:00', 30, 'Uma Student', 'confirmed', 'c2'), lesson('2026-10-31', '16:00', 30, 'Pia Student', 'cancelled'), lesson('2026-10-30', '21:00', 30, 'Pia Student', 'pending'), lesson('2026-11-06', '19:00', 30, 'Pia Student'));
  const answered = context.doGet({ parameter: { counts: '' } });
  assert.equal(answered.type, 'JSON');
  assert.doesNotMatch(answered.text, PRIVATE);
  assert.doesNotMatch(answered.text, /Student [A-Z]|c1/, 'not even the public labels');
  assert.deepEqual(JSON.parse(answered.text), {
    ok: true, today: '2026-10-31',
    nights: { '2026-10-23': { students: 1, coaches: 1, lessons: 1, minutes: 25, first: 1 }, '2026-10-30': { students: 1, coaches: 1, lessons: 2, minutes: 75, first: 0 }, '2026-10-31': { students: 1, coaches: 1, lessons: 1, minutes: 25, first: 1 } },
    weeks: { '2026-10-19': { students: 1, coaches: 1 }, '2026-10-26': { students: 2, coaches: 2 } }, months: { '2026-10': { students: 2, coaches: 2 } }
  });
  grids.Requests.splice(1, Infinity, ...kept[0]);
  [, clock, cache] = kept;
}
for (let read = 3; read < context.MAX_LOG_READS_PER_MINUTE; read += 1) context.doGet({ parameter: { log: '' } });
assert.deepEqual(JSON.parse(context.doGet({ parameter: { log: '' } }).text), { ok: false, message: 'Too many reads. Try again in a minute.' }, 'reads are limited');
assert.notEqual(context.doGet({}).getContent, undefined, 'without ?log the page is served as before');
// The sweep keeps only the latest LOG_KEEP rows.
cache = {};
context.LOG_KEEP = LOG_KEEP;
for (let extra = grids.Log.length - 1; extra <= context.LOG_KEEP + 5; extra += 1) grids.Log.push(['2026-10-01T00:00:00.000Z', 'email', 'old', '-', '-']);
const newest = grids.Log[grids.Log.length - 1];
context.sweep();
assert.equal(grids.Log.length - 1, context.LOG_KEEP);
assert.ok(grids.Log.includes(newest), 'the oldest rows go first');
assert.deepEqual(grids.Log[0], ['at', 'channel', 'kind', 'ref', 'to', 'detail']);
assert.ok(logs.length, 'the logs were checked');
assert.doesNotMatch(logs.join('\n'), PRIVATE, 'the logs never hold a name, address or number');
assert.doesNotMatch(logs.join('\n').replace(/ (ref|to)=\S+/g, ''), /\d{3}\D?\d{3}\D?\d{4}/, 'or a phone number');
logs.filter(line => line.startsWith('coaching sent ')).forEach(line => {
  assert.match(line, /^coaching sent (email|text) [a-z_-]+(:[a-z]+)? ref=\S.* to=[0-9A-F]{6}$/, 'each line names the channel, the kind, what it is about and a recipient code');
});
// The club site's copy (coaching-app.html): no google.script, so every call is a fetch to the app, with no cookies. Until the app
// answers (the site is a release ahead of it), the copy hands over to Google's own page instead of showing an error.
(async () => {
  const { JSDOM, VirtualConsole } = require('jsdom');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const openCopy = answer => {
    const requests = [];
    const navigations = [];
    const messages = [];
    const virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', error => { if (/navigation/i.test(error.message)) navigations.push(error.message); else throw error; });
    const dom = new JSDOM(page, {
      url: SITE + '/coaching-app.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole,
      beforeParse(window) {
        window.HTMLElement.prototype.scrollIntoView = () => {};
        window.top.postMessage = message => messages.push(message);
        window.fetch = (url, options) => { requests.push({ url, options }); return answer(options); };
      }
    });
    return { dom, requests, navigations, messages };
  };
  const viaDoPost = options => {
    cache = {};
    const text = context.doPost({ postData: { contents: options.body } }).text;
    return Promise.resolve({ json: () => Promise.resolve(JSON.parse(text)) });
  };
  let copy = openCopy(viaDoPost);
  await wait(50);
  assert.ok(copy.requests.length >= 2, 'the first screen is fetched from the app');
  copy.requests.forEach(request => {
    assert.equal(request.url, apiUrl);
    assert.equal(request.options.method, 'POST');
    assert.equal(request.options.credentials, 'omit', 'no cookies, so Google sign-ins never matter');
    assert.ok(['openSlots', 'coachList', 'coachBoard'].includes(JSON.parse(request.options.body).fn));
  });
  assert.deepEqual(copy.navigations, [], 'a working app keeps the copy');
  const shown = copy.dom.window.document.getElementById('app').textContent + copy.dom.window.document.getElementById('message').textContent;
  assert.doesNotMatch(shown, /Something went wrong/);
  assert.match(shown, /Coaching is on Fridays/, 'the booking view is drawn');
  assert.deepEqual(copy.messages, ['cttc-coaching-ready']);
  copy.dom.window.close();
  // ---- The student's email address on the request form ----
  // A likely typo is pointed out when the student leaves the box; only a clear one is pointed out again in the confirm step,
  // where the address is shown large and can be corrected without leaving it. Nothing here sends a request.
  {
    const requested = [];
    // A coach with one open time on a Friday at least three days ahead.
    const friday = new Date(clock + 3 * 86400000);
    while (friday.getUTCDay() !== 5) friday.setUTCDate(friday.getUTCDate() + 1);
    const umaId = addCoach('Uma Coach', 'uma@example.com', '(925) 555-0188');
    publish(umaId, 'Uma Coach', [slot(friday.toISOString().slice(0, 10), '19:00', 60)]);
    const dom = new JSDOM(page, {
      url: SITE + '/coaching-app.html', runScripts: 'dangerously', pretendToBeVisual: true,
      beforeParse(window) {
        window.HTMLElement.prototype.scrollIntoView = () => {};
        // jsdom has no modal dialogs: these stand in for the browser's.
        window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
        window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
        window.top.postMessage = () => {};
        window.fetch = (url, options) => {
          const body = JSON.parse(options.body);
          if (body.fn === 'requestSlot') { requested.push(body.args[0]); return new Promise(() => {}); }
          return viaDoPost(options);
        };
      }
    });
    await wait(50);
    const win = dom.window, doc = win.document, $ = selector => doc.querySelector(selector);
    // What counts as a typo, and how sure it is.
    const typo = email => { const found = win.emailTypo(email); return found && [found.level, found.suggestion]; };
    [['gmial.com', 'gmail.com'], ['gmai.com', 'gmail.com'], ['gamil.com', 'gmail.com'], ['gmail.con', 'gmail.com'], ['gmail.co', 'gmail.com'], ['gmail.de', 'gmail.com'],
      ['gmail.com.com', 'gmail.com'], ['yahooo.com', 'yahoo.com'], ['hotmial.com', 'hotmail.com'], ['outlok.com', 'outlook.com'], ['iclod.com', 'icloud.com'],
      ['comcats.net', 'comcast.net'], ['sbcglobl.net', 'sbcglobal.net'], ['example.con', 'example.com'], ['mail.con', 'mail.com']].forEach(([typed, meant]) => {
      assert.deepEqual(typo('sam@' + typed), ['clear', 'sam@' + meant], typed + ' is a clear slip');
    });
    [['comcast.com', 'comcast.net'], ['hotmail.co', 'hotmail.com'], ['att.com', 'att.net'], ['msm.com', 'msn.com']].forEach(([typed, meant]) => {
      assert.deepEqual(typo('sam@' + typed), ['possible', 'sam@' + meant], typed + ' is worth a look');
    });
    ['gmail.com', 'yahoo.com', 'ymail.com', 'mail.com', 'email.com', 'gmx.com', 'hotmail.fr', 'yahoo.co.uk', 'me.com', 'mac.com', 'aol.com', 'pacbell.net', 'berkeley.edu',
      'example.org', 'acme.co'].forEach(domain => assert.equal(typo('sam@' + domain), null, domain + ' is real'));
    assert.deepEqual(typo(' Sam.Lee@GMIAL.com '), ['clear', 'Sam.Lee@gmail.com'], 'the part before the @ is kept as typed');
    assert.equal(win.emailTypo('not an address'), null);
    assert.equal(win.emailTypo('sam@hotmail.co').reason, 'Most Hotmail addresses end in .com', 'a softer hint says why');

    const free = $('button.tbl.free');
    assert.ok(free, 'an open time to request');
    free.click();
    const form = $('#request'), email = $('#email'), hint = $('#emailHint'), dialog = $('#confirmRequest');
    assert.equal(form.hidden, false);
    const type = (input, value) => { input.value = value; input.dispatchEvent(new win.Event('input', { bubbles: true })); };
    const leave = input => input.dispatchEvent(new win.FocusEvent('blur'));
    const press = button => button.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    const button = (root, text) => Array.from(root.querySelectorAll('button')).find(node => node.textContent === text);
    type($('#name'), 'Sam Lee');
    // Leaving the box: a clear slip, in amber, with a one-tap fix.
    type(email, 'sam.lee@gmial.com');
    assert.equal(hint.hidden, true, 'nothing is said while typing');
    leave(email);
    assert.equal(hint.hidden, false);
    assert.equal(hint.className, 'typo');
    assert.match(hint.textContent, /^Did you mean sam\.lee@gmail\.com\?Use gmail\.comKeep mine$/);
    assert.ok(email.classList.contains('typo-clear'));
    leave(email);
    assert.equal(hint.querySelectorAll('button').length, 2, 'leaving again does not redraw it (a tap on its button is never lost)');
    button(hint, 'Use gmail.com').click();
    assert.equal(email.value, 'sam.lee@gmail.com', 'one tap fixes it');
    assert.equal(hint.textContent, '✓ Changed to gmail.com.');
    type(email, 'sam.lee@gmail.co');
    assert.equal(hint.hidden, true, 'typing again puts the hint away');
    // A softer hint for an address worth a look, which says why.
    type(email, 'sam.lee@comcast.com');
    leave(email);
    assert.equal(hint.className, 'typo soft');
    assert.match(hint.textContent, /^Most Comcast addresses end in \.net\. Did you mean sam\.lee@comcast\.net\?/);
    button(hint, 'Keep mine').click();
    assert.equal(hint.hidden, true);
    leave(email);
    assert.equal(hint.hidden, true, 'an address kept is not pointed out again');
    // Send request with only a "worth a look" address: the confirm step does not stop for it.
    form.requestSubmit();
    assert.ok(dialog.open, 'Send request opens the confirm step');
    assert.equal($('#confirmHint').hidden, true);
    assert.equal($('#confirmAddr').textContent, 'sam.lee@comcast.com', 'the address is shown as it will be used');
    assert.equal($('#confirmLead').textContent, 'We will email the coach’s answer to:');
    assert.doesNotMatch($('#confirmSend').textContent, /Email/, 'the list holds the other details; the address is shown large above it');
    button(dialog, 'Go back').click();
    assert.equal(dialog.open, false);
    // Straight from typing to Send request with a clear slip: not drawn under the box (the button would move under the
    // finger), but pointed out in the confirm step, with the doubtful part underlined.
    type(email, 'sam.lee@gmial.com');
    press($('#request button[type=submit]'));
    leave(email);
    assert.equal(hint.hidden, true, 'a press on Send request is not leaving the box');
    form.requestSubmit();
    const confirmHint = $('#confirmHint');
    assert.equal(confirmHint.hidden, false, 'a clear slip stops the student in the confirm step');
    assert.match(confirmHint.textContent, /^Did you mean sam\.lee@gmail\.com\?/);
    assert.equal($('#confirmAddr .dom').textContent, 'gmial.com');
    assert.match($('#confirmEmail').className, /warn/);
    assert.equal($('#confirmRequest').getAttribute('aria-describedby'), 'confirmWhat confirmLead confirmAddr confirmHint', 'a screen reader hears the address and the hint');
    button(confirmHint, 'Use gmail.com').click();
    assert.equal(email.value, 'sam.lee@gmail.com', 'the fix goes back into the form');
    assert.equal($('#confirmAddr').textContent, 'sam.lee@gmail.com');
    assert.equal(confirmHint.textContent, '✓ Changed to gmail.com. Your form is updated too.');
    assert.ok(dialog.open, 'still on the same screen');
    // Edit right in the confirm step: leaving the box runs the same check; Confirm with a clear slip only now seen stops.
    $('#confirmAddress').click();
    const edit = $('#confirmEmailInput');
    assert.equal($('#confirmEdit').hidden, false);
    assert.equal(edit.value, 'sam.lee@gmail.com');
    type(edit, 'sam.lee@hotmial.com');
    press(button(dialog, 'Confirm submission'));
    leave(edit);
    assert.equal(confirmHint.hidden, true, 'a press on Confirm is not leaving the box either');
    button(dialog, 'Confirm submission').click();
    assert.equal(requested.length, 0, 'a clear slip only now seen is shown before anything is sent');
    assert.ok(dialog.open);
    assert.equal($('#confirmEdit').hidden, true, 'the edit is kept');
    assert.equal(email.value, 'sam.lee@hotmial.com');
    assert.match(confirmHint.textContent, /^Did you mean sam\.lee@hotmail\.com\?/, 'instead of a "changed" note');
    // An address that cannot work is refused in the box.
    $('#confirmAddress').click();
    type(edit, 'sam.lee@');
    button(dialog, 'Done').click();
    assert.equal($('#confirmEdit').hidden, false);
    assert.equal($('#confirmEmailInputError').textContent, 'Please enter a valid email address.');
    assert.equal(edit.getAttribute('aria-invalid'), 'true');
    type(edit, 'sam.lee@hotmial.com');
    assert.equal($('#confirmEmailInputError'), null, 'typing clears it');
    leave(edit);
    assert.match(confirmHint.textContent, /^Did you mean sam\.lee@hotmail\.com\?Use hotmail\.comKeep mine$/, 'leaving the box in the confirm step');
    button(confirmHint, 'Keep mine').click();
    assert.equal($('#confirmEdit').hidden, true, 'keeping it ends the edit');
    assert.equal(confirmHint.hidden, true);
    // Confirm sends the address as it now stands on the form.
    button(dialog, 'Confirm submission').click();
    assert.equal(requested.length, 1);
    assert.equal(requested[0].email, 'sam.lee@hotmial.com', 'what the student kept is what is sent');
    assert.equal(dialog.open, false);
    dom.window.close();
  }
  // ---- Two 30 minute times in a row, offered as one 50 minute lesson ----
  {
    const requested = [];
    const friday = new Date(clock + 10 * 86400000);
    while (friday.getUTCDay() !== 5) friday.setUTCDate(friday.getUTCDate() + 1);
    const day = friday.toISOString().slice(0, 10);
    const vicId = addCoach('Vic Coach', 'vic@example.com', '(925) 555-0177');
    publish(vicId, 'Vic Coach', [slot(day, '19:00', 30, 3), slot(day, '19:30', 30, 3), slot(day, '20:00', 30, 3)]);
    const dom = new JSDOM(page, {
      url: SITE + '/coaching-app.html', runScripts: 'dangerously', pretendToBeVisual: true,
      beforeParse(window) {
        window.HTMLElement.prototype.scrollIntoView = () => {};
        window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
        window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
        window.top.postMessage = () => {};
        window.fetch = (url, options) => {
          const body = JSON.parse(options.body);
          if (body.fn === 'requestSlot') { requested.push(body.args[0]); return new Promise(() => {}); }
          return viaDoPost(options);
        };
      }
    });
    await wait(50);
    const doc = dom.window.document, $ = selector => doc.querySelector(selector);
    const lengthButton = minutes => $('.lengths [data-minutes="' + minutes + '"]');
    const vic = () => Array.from(doc.querySelectorAll('.tbl')).filter(node => /Coach Vic/.test(node.textContent + (node.getAttribute('aria-label') || '')));
    lengthButton(25).click();
    assert.equal(vic().filter(node => node.matches('button.tbl.free')).length, 3, 'for 25 minutes, each half hour on its own');
    lengthButton(50).click();
    const cells = vic();
    assert.deepEqual(cells.map(node => node.matches('button.tbl.free') ? node.getAttribute('aria-label').replace(/^Table 3, Coach Vic, /, '') : 'not open: ' + node.textContent),
      ['7:00 PM to 7:50 PM, open', 'not open: Coach Vic · 25 min only'], 'the first two make one hour; the third stays a 25 minute time');
    assert.match(cells[0].getAttribute('style'), /grid-row: \d+ \/ span 2;/, 'the hour spans both rows');
    cells[0].click();
    assert.match($('#picked').textContent, /^Requesting a 50 minute lesson on .*, 7:00 PM to 7:50 PM with Coach Vic at Table 3\./);
    const type = (input, value) => { input.value = value; input.dispatchEvent(new dom.window.Event('input', { bubbles: true })); };
    type($('#name'), 'Pat Lee');
    type($('#email'), 'pat.lee@gmail.com');
    $('#request').requestSubmit();
    assert.match($('#confirmWhat').textContent, /^A 50 minute lesson on .*, 7:00 PM to 7:50 PM, at Table 3\./);
    Array.from($('#confirmRequest').querySelectorAll('button')).find(node => node.textContent === 'Confirm submission').click();
    const keys = run('openSlots').board.filter(entry => entry.coach === 'Coach Vic').map(entry => entry.key);
    assert.deepEqual([requested.length, requested[0].key, requested[0].length], [1, keys[0] + '+' + keys[1], 50], 'the page sends both times, as one 50 minute lesson');
    dom.window.close();
  }
  // ---- Mine on a request the coach has not answered yet: Cancel my request, at once ----
  {
    const vicLate = run('openSlots').slots.find(entry => entry.coach === 'Coach Vic' && entry.start === '20:00');
    assert.equal(run('requestSlot', form(vicLate, { name: 'Ray Student', email: 'ray@example.com' })).ok, true);
    const dom = new JSDOM(page, {
      url: SITE + '/coaching-app.html', runScripts: 'dangerously', pretendToBeVisual: true,
      beforeParse(window) {
        window.HTMLElement.prototype.scrollIntoView = () => {};
        window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
        window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
        window.top.postMessage = () => {};
        window.fetch = (url, options) => viaDoPost(options);
      }
    });
    await wait(50);
    const doc = dom.window.document, $ = selector => doc.querySelector(selector);
    const buttonIn = (root, text) => Array.from(root.querySelectorAll('button')).find(node => node.textContent === text);
    const mineButton = Array.from(doc.querySelectorAll('button.mini')).find(node => /Student Ray/.test(node.getAttribute('aria-label')));
    assert.ok(mineButton, 'Mine on the waiting request');
    mineButton.click();
    assert.match($('#changeWhat').textContent, /^Is Student Ray's request for .*, 8:00 PM to 8:25 PM with Coach Vic yours\? Coach Vic has not answered it yet\.$/);
    assert.equal($('#changeTitle').textContent, 'Change your request');
    buttonIn($('#change'), 'Cancel my request').click();
    assert.equal($('#changeLegend').textContent, 'Your request is cancelled straight away, and the coach is told. No email reply is needed.');
    $('#changeContact').value = 'ray@example.com';
    const submit = $('#change button[type=submit]');
    assert.equal(submit.textContent, 'Cancel my request', 'the button says what it does');
    submit.click();
    await wait(50);
    assert.deepEqual(['status', 'cancelled_by'].map(name => cell('Requests', latestRequest('ray@example.com'), name)), ['cancelled', 'withdrawn']);
    assert.match($('#message').textContent, /it is cancelled now and the time is open again/);
    await wait(50);
    $('.lengths [data-minutes="25"]').click();
    assert.ok(Array.from(doc.querySelectorAll('button.tbl.free')).some(node => node.getAttribute('aria-label') === 'Table 3, Coach Vic, 8:00 PM to 8:25 PM, open'),
      'the board is drawn again with the time open');
    dom.window.close();
  }
  // ---- Mine on a booked lesson: Cancel this lesson, at once, and the page says how to undo it ----
  {
    const vicLate = run('openSlots').slots.find(entry => entry.coach === 'Coach Vic' && entry.start === '20:00');
    assert.equal(run('requestSlot', form(vicLate, { name: 'Una Student', email: 'una@example.com' })).ok, true);
    replyTo('vic@example.com', 'YES', /^Lesson request from Una Student/);
    assert.equal(statusOf('una@example.com'), 'confirmed');
    const dom = new JSDOM(page, {
      url: SITE + '/coaching-app.html', runScripts: 'dangerously', pretendToBeVisual: true,
      beforeParse(window) {
        window.HTMLElement.prototype.scrollIntoView = () => {};
        window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
        window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
        window.top.postMessage = () => {};
        window.fetch = (url, options) => viaDoPost(options);
      }
    });
    await wait(50);
    const doc = dom.window.document, $ = selector => doc.querySelector(selector);
    const buttonIn = (root, text) => Array.from(root.querySelectorAll('button')).find(node => node.textContent === text);
    Array.from(doc.querySelectorAll('button.mini')).find(node => /Student Una/.test(node.getAttribute('aria-label'))).click();
    assert.equal($('#changeTitle').textContent, 'Change your lesson');
    buttonIn($('#change'), 'Cancel this lesson').click();
    assert.equal($('#changeLegend').textContent, 'Your lesson is cancelled straight away, the time opens up and the coach is told. No email reply is needed. Cancelled by mistake? Reply UNDO to the email we send you.');
    $('#changeContact').value = 'una@example.com';
    const submit = $('#change button[type=submit]');
    assert.equal(submit.textContent, 'Cancel this lesson', 'the button says what it does');
    submit.click();
    await wait(50);
    assert.deepEqual(['status', 'cancelled_by'].map(name => cell('Requests', latestRequest('una@example.com'), name)), ['cancelled', 'student']);
    assert.match($('#message').textContent, /it is cancelled now and the time is open again\. .*Reply UNDO to that email\./);
    await wait(50);
    $('.lengths [data-minutes="25"]').click();
    assert.ok(Array.from(doc.querySelectorAll('button.tbl.free')).some(node => node.getAttribute('aria-label') === 'Table 3, Coach Vic, 8:00 PM to 8:25 PM, open'),
      'the board is drawn again with the time open');
    dom.window.close();
  }
  // The app before this release answers a POST with Google's HTML error page: the copy goes to Google's page instead.
  copy = openCopy(() => Promise.resolve({ json: () => Promise.reject(new SyntaxError('Unexpected token <')) }));
  await wait(50);
  assert.ok(copy.navigations.length >= 1, 'hands over to Google\'s own page');
  copy.dom.window.close();
  // Texts are read from the desk's tab; Gmail is searched for them only to text back someone with no collected text yet.
  // ---- When the check runs (90 minutes a day of timer run time are shared by every club app) ----
  // No timer of its own: the hourly sweep runs it, and the desk's mail reader wakes it through doPost when something came in.
  {
    const at = (date, time) => { clock = Date.parse(date + 'T' + time + ':00Z') + 7 * 3600000; }; // Pacific wall clock (PDT)
    const post = body => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }).text);
    const runs = () => (logs.join('\n').match(/coaching checkTexts skipped/g) || []).length;
    // An app updated from the 30-minute timer and its one-off: their first run takes both away, and keeps the sweep.
    triggers = [{ handler: 'checkTextsWatch', every: 30 }, { handler: 'checkTexts', after: 900000 }, { handler: 'sweep', every: 60 }];
    delete properties.CHECK_SCHEDULE;
    at('2026-10-20', '12:00');
    delete cache['check-texts'];
    context.checkTextsWatch({ triggerUid: 'timer' });
    assert.deepEqual(timers(), ['sweep every 60'], 'the old check timers are gone');
    triggers = [{ handler: 'checkTexts', every: 1 }];
    delete properties.CHECK_SCHEDULE;
    delete cache['check-texts'];
    context.checkTexts({ triggerUid: 'timer' });
    assert.deepEqual(timers(), ['sweep every 60'], 'a missing sweep timer is put back');
    // The sweep runs the check: a YES that came in is read within the hour even if no wake came.
    const before = JSON.parse(properties.RUN_checkTexts).at;
    clock += 60000;
    delete cache['check-texts'];
    context.sweep({ triggerUid: 'timer' });
    assert.notEqual(JSON.parse(properties.RUN_checkTexts).at, before, 'the hourly sweep runs the check');
    // A wake needs the desk's key, and does nothing without it.
    const text = (body, name = 'Someone Else', from = otherFrom) => ({ from, subject: 'New text message from ' + name, text: body });
    clock += 60000;
    let checked = JSON.parse(properties.RUN_checkTexts).at;
    assert.equal(post({ fn: 'wake', key: 'guess', texts: [text('YES')], mail: 0 }).ok, false, 'a wrong key is refused');
    assert.equal(post({ fn: 'wake', texts: [text('YES')], mail: 0 }).ok, false, 'so is none');
    assert.equal(JSON.parse(properties.RUN_checkTexts).at, checked, 'and nothing was checked');
    // With the key: a YES or NO, STUDENT or STOP, or an email reply is checked; a round robin sign-up is not.
    assert.deepEqual(post({ fn: 'wake', key: WAKE_KEY, texts: [text('RR tonight please')], mail: 0 }), { ok: true, checked: false }, 'a sign-up text needs no look');
    assert.equal(JSON.parse(properties.RUN_checkTexts).at, checked);
    for (const [body, why] of [[{ texts: [text('Yes, see you then')], mail: 0 }, 'a YES'], [{ texts: [text('No')], mail: 0 }, 'a NO'], [{ texts: [text('STUDENT')], mail: 0 }, 'STUDENT'],
      [{ texts: [text('stop')], mail: 0 }, 'STOP'], [{ texts: [], mail: 1 }, 'an email reply'], [{ texts: [text('hello')], mail: 0, more: true }, 'more texts than were passed on']]) {
      clock += 60000;
      assert.deepEqual(post(Object.assign({ fn: 'wake', key: WAKE_KEY }, body)), { ok: true, checked: true }, why + ' is checked');
      assert.notEqual(JSON.parse(properties.RUN_checkTexts).at, checked);
      checked = JSON.parse(properties.RUN_checkTexts).at;
    }
    // A coach waiting to be verified: any text from them is checked.
    const waitingBefore = properties.WAITING_COACHES;
    properties.WAITING_COACHES = JSON.stringify([{ name: 'New Coach', phone: '(925) 555-0177' }]);
    clock += 60000;
    assert.equal(post({ fn: 'wake', key: WAKE_KEY, texts: [text('Hi, this is me', 'New Coach')], mail: 0 }).checked, true, 'a text from a coach waiting to be verified is checked');
    properties.WAITING_COACHES = waitingBefore;
    assert.ok(properties.WAITING_COACHES, 'the check keeps the list of coaches waiting to be verified');
    // The STUDENT and STOP scan skips a check soon after the last, but never a wake, which may be about just that text.
    const scan = context.checkStudentTexts_;
    let scanned = 0;
    context.checkStudentTexts_ = () => { if (!cache['student-texts']) scanned += 1; return scan(); };
    cache['student-texts'] = '1';
    clock += 60000;
    post({ fn: 'wake', key: WAKE_KEY, texts: [text('STUDENT')], mail: 0 });
    assert.equal(scanned, 1, 'a STUDENT text is read at once');
    context.checkStudentTexts_ = scan;
    // A wake that comes while a check runs waits for it, rather than being dropped: its text may be newer than that check.
    cache['check-texts'] = '1';
    clock += 60000;
    assert.equal(post({ fn: 'wake', key: WAKE_KEY, texts: [text('YES')], mail: 0 }).checked, true, 'a wake runs even right after a check');
    delete cache['check-texts'];
    const skipped = runs();
    userHeld = true;
    assert.equal(post({ fn: 'wake', key: WAKE_KEY, texts: [text('YES')], mail: 0 }).checked, false);
    assert.equal(runs(), skipped + 1, 'a check still running after 30 seconds is logged as skipped');
    userHeld = false;
    // Each timer run is counted (a page call or a wake is not) and reported to the desk's JobRuntime tab.
    at('2026-10-21', '09:00');
    runtimeGrid = [['app', 'day', 'runs', 'seconds', 'updated_at'], ['desk', '2026-10-21', '400', '3700', '']];
    const counted = JSON.parse(properties.JOB_RUNTIME || '{"runs":0}');
    properties.JOB_RUNTIME = JSON.stringify(Object.assign(counted, { reportedAt: 0 }));
    clock += 60000;
    post({ fn: 'wake', key: WAKE_KEY, texts: [], mail: 1 });
    assert.equal(JSON.parse(properties.JOB_RUNTIME).runs, counted.runs, 'a wake is not timer time');
    delete cache['check-texts'];
    context.sweep({ triggerUid: 'timer' });
    const after = JSON.parse(properties.JOB_RUNTIME);
    assert.equal(after.day, '2026-10-21');
    assert.ok(after.runs >= 1);
    assert.deepEqual(runtimeGrid.filter(line => line[0] === 'coaching').map(line => line[1]), ['2026-10-20', '2026-10-21'], 'reported to the desk: yesterday\'s total, and today\'s');
    assert.deepEqual(timers(), ['sweep every 60'], 'still one timer');
    runtimeGrid = null;
    delete properties.JOB_RUNTIME;
  }
  readerStopped = true;
  assert.throws(() => context.storedTexts_(0), /desk has not collected texts since .*: its mail reader is not running/, 'a desk that stopped collecting texts is a failing step, so the club hears');
  readerStopped = false;
  const lastEmailCheck = gmailQueries.filter(query => /CTTC ref/.test(query)).pop();
  if (lastEmailCheck) assert.ok(Number(lastEmailCheck.match(/after:(\d+)$/)[1]) * 1000 >= Number(properties.MAIL_CHECKED_AT) - 2 * 5 * 60000, 'emailed answers are searched from the last check, not from the oldest question');
  assert.ok(textReads > 0);
  gmailQueries.filter(query => /txt\.voice/.test(query)).forEach(query => assert.match(query, /newer_than:90d \(/, 'only the reply fallback searches Gmail for texts'));
  console.log('Coaching app checks passed');
})().catch(error => { console.error(error); process.exit(1); });
