// Run: npm run guide:stats        (writes docs/storyboard/stats.json, then: npm run build:storyboard)
//
// The numbers on the Club Night Guide's Exploded view, counted from the club's own records: the desk Sheet (read only),
// the coaching app's public log, the volunteer calendar, the meeting app, the site's results, and GitHub's run logs for
// how many people each results email went to. The words around them are in docs/storyboard/usage.js.
//
// The file is public, so it holds totals, typical times and dates only: scripts/check-guide-sync.js fails on anything
// else. GitHub keeps run logs for 90 days, so a count once read (sends) is kept in the file. An app that does not answer
// keeps its last number, and the script says so.
//
// Needs the read-only service account (GOOGLE_...), the clasp sign-in and gh, as a maintainer's session has them.

'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { fetchSheetRows } = require('./lib/google-sheets');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'docs', 'storyboard', 'stats.json');
const REPO = 'repos/jb-cttc/concordtabletennisclub';
const ZONE = 'America/Los_Angeles';

const day = time => new Date(time).toLocaleDateString('en-CA', { timeZone: ZONE });
// The Sheet shows the audit's times on the club's clock: 12/23/2026 21:49:39.
function clubTime(text) {
  const m = /^(\d+)\/(\d+)\/(\d+) (\d+):(\d+):(\d+)$/.exec(String(text || ''));
  if (!m) return NaN;
  const utc = Date.UTC(+m[3], m[1] - 1, +m[2], +m[4], +m[5], +m[6]);
  const shown = new Date(utc).toLocaleString('sv-SE', { timeZone: ZONE }).replace(' ', 'T') + 'Z';
  return utc + (utc - Date.parse(shown));
}
function middle(list) {
  const v = list.filter(Number.isFinite).sort((a, b) => a - b), k = v.length >> 1;
  return !v.length ? null : v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2;
}
const tally = list => list.reduce((all, one) => { all[one] = (all[one] || 0) + 1; return all; }, {});
const nameKey = value => {
  const name = String(value || '').replace(/\s+/g, ' ').trim(), comma = /^([^,]+),\s*(.+)$/.exec(name);
  return (comma ? comma[2] + ' ' + comma[1] : name).toLowerCase().replace(/[()[\]"“”]/g, ' ').replace(/\s+/g, ' ').trim();
};
const table = values => { const [head = [], ...rows] = values; return rows.map(row => Object.fromEntries(head.map((name, i) => [name, row[i] === undefined ? '' : row[i]]))); };
const gh = (args, raw) => new Promise((resolve, reject) => execFile('gh', ['api', ...args], { encoding: raw ? 'buffer' : 'utf8', maxBuffer: 64 * 1024 * 1024 }, (error, out) => error ? reject(error) : resolve(out)));

// What the desk Sheet's tabs add up to. sends: { night: people emailed }, sentAt: { night: time }.
function count(tabs) {
  const audit = tabs.AuditLog.map(row => { let detail = {}; try { detail = JSON.parse(row.details_json || '{}'); } catch (error) { /* an old row */ } return { what: row.action, id: row.entity_id, at: clubTime(row.event_time), detail }; });
  const of = what => audit.filter(row => row.what === what);
  const night = Object.fromEntries(tabs.Sessions.filter(row => row.status === 'finalized').map(row => [row.session_id, row.session_date]));
  const mine = name => tabs[name].filter(row => night[row.session_id]);
  const players = mine('SessionPlayers'), matches = mine('Matches'), nights = Object.values(night).sort();

  const rating = {};
  players.forEach(row => { rating[row.session_id + '|' + row.player_id] = Number(row.starting_rating); });
  const apart = matches.map(row => Math.abs(rating[row.session_id + '|' + row.player_one_id] - rating[row.session_id + '|' + row.player_two_id]));

  // One text ahead is one sender on one night, as the turnout app counted it.
  const ahead = new Set(tabs['CTTC Turnout Logs'].filter(row => row.what === 'text_counted' && nights.includes(row.session)).map(row => row.session + '|' + row.ref));
  const aheadNights = new Set([...ahead].map(key => key.split('|')[0]));
  const signins = tally(players.map(row => night[row.session_id]));

  // From a text to its answer: the sender's name is the player the answer was for, on that day.
  const byName = {};
  tabs.Players.forEach(row => { const key = nameKey(row.display_name); byName[key] = byName[key] ? 'several' : row.player_id; });
  tabs.Aliases.forEach(row => { const key = nameKey(row.alias); if (!byName[key]) byName[key] = row.player_id; });
  const texts = tabs.VoiceTexts.map(row => ({ at: Number(row.received_at), player: byName[nameKey(row.subject.replace(/^New (?:group )?text message from /i, '').replace(/\(?\+?\d[\d\s().-]{6,}\d\)?\.?$/, '').replace(/\.$/, ''))] }));
  const answered = of('voice_auto_reply').filter(row => row.id).map(row => {
    const asked = texts.filter(text => text.player === row.id && text.at <= row.at + 1000 && day(text.at) === row.detail.sessionDate).pop();
    return asked ? (row.at - asked.at) / 1000 : NaN;
  });

  // The Tonight page's last forecast before anyone had signed in, against how many came.
  const forecast = {};
  tabs['CTTC Turnout Logs'].filter(row => row.what === 'turnout_counts').forEach(row => {
    const v = Object.fromEntries([...row.detail.matchAll(/(\w+)=(\w+)/g)].map(m => [m[1], m[2]]));
    if (v.here === '0' && v.phase !== 'underway' && signins[row.session]) forecast[row.session] = Number(v.expected);
  });

  const first = {};
  audit.forEach(row => { const key = row.id + '|' + row.what; if (!(key in first)) first[key] = row.at; });
  const after = (from, to) => Object.keys(night).map(id => (first[id + '|' + to] - first[id + '|' + from]) / 1000);
  // Follow mode logs its minutes so far every half hour: a night is its longest.
  const wall = {};
  of('follow_mode').forEach(row => { wall[row.id] = Math.max(wall[row.id] || 0, row.detail.minutes || 0); });
  const how = tally(tabs.CloverMatches.map(row => row.how));
  const log = tabs['CTTC Desk Logs'];
  const turnout = tally(tabs['CTTC Turnout Logs'].map(row => row.what));

  return {
    finalizedAt: Object.fromEntries(Object.entries(night).map(([id, date]) => [date, first[id + '|session_finalized']])),
    numbers: {
      desk: { from: nights[0], through: nights[nights.length - 1], nights: new Set(nights).size, signins: players.length, players: new Set(players.map(row => row.player_id)).size, groups: new Set(players.map(row => row.session_id + '|' + row.group_number)).size,
        matches: matches.length, apart: Math.round(middle(apart)), saves: of('session_saved').length, saveMs: Math.round(middle(of('session_saved').map(row => row.detail.ms || NaN))), newPlayers: of('player_created').length },
      texts: { since: day(Math.min(...texts.map(text => text.at))), all: texts.length, ahead: ahead.size, nights: aheadNights.size, signins: [...aheadNights].reduce((sum, date) => sum + signins[date], 0), answered: of('voice_auto_reply').length, answerSeconds: Math.round(middle(answered)) },
      mail: { readsADay: Math.round(middle(log.filter(row => row.what === 'mail_reader_day').map(row => Number((/gmail_calls=(\d+)/.exec(row.detail) || [])[1])))) },
      tonight: { nights: Object.keys(forecast).length, off: Math.round(middle(Object.keys(forecast).map(date => Math.abs(forecast[date] - signins[date])))) },
      pay: { started: turnout.prepay_started || 0, refused: turnout.prepay_failed || 0 },
      projector: { nights: Object.keys(wall).length, hours: Math.round(Object.values(wall).reduce((sum, v) => sum + v, 0) / 60) },
      records: { changes: audit.length, ratings: mine('RatingLedger').length, move: Math.round(middle(mine('RatingLedger').map(row => Math.abs(Number(row.adjustment))))) },
      publish: { nights: Object.keys(night).filter(id => first[id + '|publish_confirmed']).length, liveSeconds: Math.round(middle(after('session_finalized', 'publish_confirmed'))) },
      email: { subscribers: tabs.Subscribers.filter(row => /@/.test(row.email)).length },
      clover: { itself: how.card || 0, hand: how.hand || 0 },
      venmo: { read: tabs.VenmoPayments.length },
      zeffy: { read: tabs.ZeffyPayments.length },
      voladmin: { changes: of('volunteer_admin_submitted').length },
      coachadmin: { actions: of('coach_exception_requested').length + of('coaching_sweep').length },
      ecemail: { opened: of('email_list_opened').length }
    }
  };
}

// How many people each night's results email went to, and when, from the logs of the runs just after Finalize.
async function sends(finalizedAt, known) {
  const missing = Object.keys(finalizedAt).filter(date => !known[date] && Date.now() - finalizedAt[date] < 89 * 86400000);
  const found = { ...known };
  const one = async date => {
    const iso = time => new Date(time).toISOString().slice(0, 19) + 'Z';
    const runs = JSON.parse(await gh([REPO + '/actions/workflows/update-data.yml/runs?per_page=20&created=' + iso(finalizedAt[date]) + '..' + iso(finalizedAt[date] + 45 * 60000)])).workflow_runs.filter(run => run.event !== 'push');
    for (const run of runs.reverse()) {
      const jobs = JSON.parse(await gh([REPO + '/actions/runs/' + run.id + '/jobs'])).jobs;
      for (const job of jobs) {
        const text = await gh([REPO + '/actions/jobs/' + job.id + '/logs']).catch(() => '');
        const m = /^(\S+Z) Sent ".*" to (\d+) subscriber\(s\)\.\s*$/m.exec(text);
        if (m) { found[date] = [Number(m[2]), Math.round((Date.parse(m[1]) - finalizedAt[date]) / 1000)]; return; }
      }
    }
  };
  for (let i = 0; i < missing.length; i += 8) await Promise.all(missing.slice(i, i + 8).map(one));
  return Object.fromEntries(Object.entries(found).sort());
}

async function coaching() {
  const source = fs.readFileSync(path.join(ROOT, 'apps-script', 'MailReader.js'), 'utf8');
  const url = /https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec/.exec(source.slice(source.indexOf('coaching')) || '')[0];
  const lines = (await (await fetch(url + '?log')).json()).lines;
  const kinds = tally(lines.map(line => line.kind));
  return { since: day(lines.map(line => line.at).sort()[0]), lessons: kinds['step:confirmed'] || 0, summaries: kinds['daily-summary'] || 0 };
}

async function volunteers() {
  const { callApp } = require('./lib/apps-script-call');
  const board = await callApp({ dir: 'staffing-app', marker: '#mine', fn: 'staffBoard' });
  return { filled: board.nights.reduce((sum, night) => sum + Object.values(night.slots || {}).flat().filter(slot => !slot.pending).length, 0) };
}

async function meetings() {
  const { callApp } = require('./lib/apps-script-call');
  return { held: (await callApp({ dir: 'meeting-app', query: '?view=board', marker: '#b-main', fn: 'getState' })).meetings.length };
}

function results() {
  const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'sessions.json'), 'utf8'));
  return { since: list.map(one => one.date).sort()[0], nights: list.length, players: JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'player-index.json'), 'utf8')).length };
}

async function main() {
  const { GOOGLE_ROUND_ROBIN_DATABASE_ID: id, GOOGLE_SERVICE_ACCOUNT_EMAIL: mail, GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: key } = process.env;
  if (!id || !mail || !key) throw new Error('Set the GOOGLE_ROUND_ROBIN_DATABASE_ID and GOOGLE_SERVICE_ACCOUNT_... variables.');
  const before = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { sends: {} };
  const names = ['AuditLog', 'Sessions', 'SessionPlayers', 'Matches', 'RatingLedger', 'Players', 'Aliases', 'VoiceTexts', 'CTTC Desk Logs', 'CTTC Turnout Logs', 'CloverMatches', 'VenmoPayments', 'ZeffyPayments', 'Subscribers'];
  const kept = (name, work) => work().catch(error => { console.warn('Kept the last ' + name + ' number: ' + String(error.message).split('\n')[0].slice(0, 140)); return before[name]; });
  const sheet = Promise.all(names.map(async name => [name, table(await fetchSheetRows(id, "'" + name + "'!A:Z", mail, key.replace(/\\n/g, '\n')))])).then(all => count(Object.fromEntries(all)));
  const [desk, coach, volunteer, ec, sent] = await Promise.all([sheet, kept('coaching', coaching), kept('volunteer', volunteers), kept('meetings', meetings), sheet.then(all => sends(all.finalizedAt, before.sends))]);
  const all = { taken: day(Date.now()), ...desk.numbers, coaching: coach, volunteer, meetings: ec, results: results(), sends: sent };
  const list = Object.values(sent);
  Object.assign(all.email, { sends: list.length, delivered: list.reduce((sum, one) => sum + one[0], 0), first: list[0][0], afterSeconds: Math.round(middle(list.map(one => one[1]))) });
  const missing = Object.keys(desk.finalizedAt).filter(date => !sent[date]);
  if (missing.length) console.warn('No results email found for: ' + missing.join(', '));
  fs.writeFileSync(FILE, JSON.stringify(all, null, 1).replace(/\[\s+(\d+),\s+(\d+)\s+\]/g, '[$1, $2]') + '\n');
  console.log('Wrote docs/storyboard/stats.json: ' + all.desk.nights + ' nights through ' + all.desk.through + '. Now: npm run build:storyboard');
}

module.exports = { count, clubTime };
if (require.main === module) main().catch(error => { console.error(error.message); process.exit(1); });
