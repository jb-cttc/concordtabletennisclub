// Run: npm run build:activity        (writes data/activity.json)
//
// What the club and its apps did, week by week and month by month, for the Club Night Guide's Exploded view and its
// Trends (docs/storyboard/usage.js has the words). Counted again after every published night by the "Update Data and
// Deploy" workflow, so the page keeps itself up to date. Sources: the desk's private Sheet (read only), the coaching app's
// public counts, the volunteer calendar, and .cache/email-log.json (what each results email did).
//
// The file is public: totals, typical times and dates only, never a name (scripts/check-guide-sync.js fails on anything
// else). Some sources keep only their latest rows (texts, the apps' logs), so a week once counted is kept in the file and
// never goes down for lack of rows. A source that does not answer keeps its last numbers. Needs GOOGLE_... (service account).
//
// { taken, weeks: [Mondays], months: ['2026-10'], nights: [dates], week: { measure: [one value a week] }, month: { measure: [...] },
//   night: { measure: [one value a night] }, arrivals, volunteers, sends }. null: not counted yet that week, or not kept that
//   night (nobody ran the desk); 0: counted, and nothing happened. usage.js adds the nights up by day of the week, so Mondays
//   and Wednesdays never mix with Fridays and Saturdays; only different people have to be counted here for each.

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { fetchSheetRows } = require('./lib/google-sheets');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'data', 'activity.json');
const EMAIL_LOG = path.join(ROOT, '.cache', 'email-log.json');
const ZONE = 'America/Los_Angeles';
// The first week the desk ran the club's nights.
const FIRST_WEEK = '2026-09-28';
// Zeffy's emails were read from September 12.
const FIRST_PASSES = '2026-09-14';
const TABS = ['AuditLog', 'Sessions', 'SessionPlayers', 'Matches', 'RatingLedger', 'SessionPayments', 'OpenPlay', 'Players', 'Aliases', 'VoiceTexts', 'CTTC Turnout Logs', 'CTTC Desk Logs', 'CloverMatches', 'ZeffyPayments', 'CheckIns', 'Site Visits'];
// The apps the club account can count without anyone's help.
const COACHING = 'apps-script/MailReader.js', STAFFING = 'staffing-app/Index.html';

const day = time => new Date(time).toLocaleDateString('en-CA', { timeZone: ZONE });
const minute = time => { const [h, m] = new Date(time).toLocaleTimeString('en-GB', { timeZone: ZONE }).split(':'); return h * 60 + +m; };
// What is kept night by night, and which of it only the desk knows.
const EACH_NIGHT = ['signins', 'openPlay', 'matches', 'newPlayers', 'card', 'venmo', 'cash', 'textedAhead', 'coached', 'lessons', 'lessonMinutes'];
const AT_DESK = EACH_NIGHT.slice(0, 8);
const addDays = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
const weekday = date => new Date(date + 'T00:00:00Z').getUTCDay();
const weekOf = date => addDays(date, -((weekday(date) + 6) % 7));
const early = date => weekday(date) >= 1 && weekday(date) <= 4; // the week's Monday and Wednesday, not its Friday and Saturday
const monthOf = date => date.slice(0, 7);
// The Sheet shows its times on the club's clock: 12/23/2026 21:49:39.
function clubTime(text) {
  const m = /^(\d+)\/(\d+)\/(\d+) (\d+):(\d+):(\d+)$/.exec(String(text || ''));
  if (!m) return NaN;
  const utc = Date.UTC(+m[3], m[1] - 1, +m[2], +m[4], +m[5], +m[6]);
  const shown = new Date(utc).toLocaleString('sv-SE', { timeZone: ZONE }).replace(' ', 'T') + 'Z';
  return utc + (utc - Date.parse(shown));
}
// 12/25/2026 or 2026-12-25, with or without a time.
function dateOf(text) {
  const iso = /\d{4}-\d\d-\d\d/.exec(text), us = /^(\d+)\/(\d+)\/(\d{4})/.exec(text);
  return iso ? iso[0] : us ? us[3] + '-' + us[1].padStart(2, '0') + '-' + us[2].padStart(2, '0') : '';
}
function middle(list) {
  const v = list.filter(Number.isFinite).sort((a, b) => a - b), k = v.length >> 1;
  return !v.length ? null : v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2;
}
const nameKey = value => {
  const name = String(value || '').replace(/\s+/g, ' ').trim(), comma = /^([^,]+),\s*(.+)$/.exec(name);
  return (comma ? comma[2] + ' ' + comma[1] : name).toLowerCase().replace(/[()[\]"“”]/g, ' ').replace(/\s+/g, ' ').trim();
};
const table = values => { const [head = [], ...rows] = values; return rows.map(row => Object.fromEntries(head.map((name, i) => [name, row[i] === undefined ? '' : row[i]]))); };

// ---- Weeks and months ----
// How a week's entries become its one value. Each entry is [date, value].
const HOW = {
  sum: list => list.reduce((sum, one) => sum + one[1], 0),
  // A day's value is its entries added up; the week's is its highest day.
  peak: list => Math.max(...Object.values(list.reduce((days, one) => { days[one[0]] = (days[one[0]] || 0) + one[1]; return days; }, {}))),
  different: list => new Set(list.map(one => one[1])).size,
  // Who came on a Saturday (or Friday) and on no Monday or Wednesday, in a week or month that had both.
  late: list => {
    const part = first => new Set(list.filter(one => early(one[0]) === first).map(one => one[1])), other = part(true), here = part(false);
    return other.size && here.size ? [...here].filter(id => !other.has(id)).length : null;
  },
  typical: list => middle(list.map(one => one[1]))
};
const itself = date => date;
// The value for each bucket from the measure's first day on; before that null. before: what the file held.
function buckets(measure, keys, keyOf, before, taken) {
  const by = {}, first = measure.since || measure.list.map(one => one[0]).sort()[0];
  measure.list.forEach(one => { const key = keyOf(one[0]); (by[key] = by[key] || []).push(one); });
  return keys.map((key, i) => {
    // A night ends with itself ('2026-12-26~' sorts after its own date and before the next); a week or month where the next begins.
    const had = before && before[key] !== undefined ? before[key] : null, end = keyOf === itself ? key + '~' : i + 1 < keys.length ? keys[i + 1] : '9999';
    let value = by[key] ? HOW[measure.how](by[key]) : first && (end === '9999' ? taken : end) > first && measure.how !== 'typical' ? 0 : null;
    // Older rows may be gone from the source: what was counted then stays.
    if (had !== null && (value === null || (measure.pruned && measure.how !== 'typical' && had > value))) value = had;
    return value === null ? null : Math.round(value * 10) / 10;
  });
}
function rows(from, taken) {
  const weeks = [], months = [];
  for (let date = from; date <= taken; date = addDays(date, 7)) weeks.push(date);
  for (let date = addDays(from, 6).slice(0, 8) + '01'; date <= taken; date = addDays(date, 32).slice(0, 8) + '01') months.push(monthOf(date));
  return { weeks, months };
}

// ---- What the desk Sheet's tabs say: measure -> { how, list: [[date, value]] } ----
function count(tabs, taken) {
  const out = {}, put = (name, how, more) => (out[name] = Object.assign({ how, list: [] }, more)).list;
  const audit = tabs.AuditLog.map(row => { let detail = {}; try { detail = JSON.parse(row.details_json || '{}'); } catch (error) { /* an old row */ } return { what: row.action, id: row.entity_id, at: clubTime(row.event_time), detail }; }).filter(row => Number.isFinite(row.at));
  const of = (...what) => audit.filter(row => what.includes(row.what));
  const each = (name, how, list, more) => put(name, how, more).push(...list.filter(one => one[0] && one[0] >= (name === 'passes' ? FIRST_PASSES : FIRST_WEEK) && one[0] <= taken && one[1] !== null && (typeof one[1] === 'string' || Number.isFinite(one[1]))));
  const night = Object.fromEntries(tabs.Sessions.filter(row => row.status === 'finalized').map(row => [row.session_id, dateOf(row.session_date)]));
  const mine = name => tabs[name].filter(row => night[row.session_id]);
  const players = mine('SessionPlayers'), signins = {};
  players.forEach(row => { signins[night[row.session_id]] = (signins[night[row.session_id]] || 0) + 1; });

  // Playing
  each('nights', 'different', Object.values(night).map(date => [date, date]));
  each('signins', 'sum', players.map(row => [night[row.session_id], 1]));
  each('players', 'different', players.map(row => [night[row.session_id], row.player_id]));
  each('playersMW', 'different', players.filter(row => early(night[row.session_id])).map(row => [night[row.session_id], row.player_id]));
  each('lateOnly', 'late', players.map(row => [night[row.session_id], row.player_id]).concat(tabs.OpenPlay.map(row => [dateOf(row.session_date), row.player_id])));
  each('newPlayers', 'sum', of('player_created').map(row => [day(row.at), 1]));
  each('matches', 'sum', mine('Matches').map(row => [night[row.session_id], 1]));
  each('openPlay', 'sum', tabs.OpenPlay.map(row => [dateOf(row.session_date), 1]));

  const rating = {};
  players.forEach(row => { rating[row.session_id + '|' + row.player_id] = Number(row.starting_rating); });
  each('apart', 'typical', mine('Matches').map(row => [night[row.session_id], Math.abs(rating[row.session_id + '|' + row.player_one_id] - rating[row.session_id + '|' + row.player_two_id])]));
  each('ratingMove', 'typical', mine('RatingLedger').map(row => [night[row.session_id], Math.abs(Number(row.adjustment))]));

  // Texting ahead: one sender on one night is one sign-up, as the turnout app counted it.
  const turnout = tabs['CTTC Turnout Logs'];
  const ahead = [...new Set(turnout.filter(row => row.what === 'text_counted').map(row => row.session + '|' + row.ref))].map(key => key.split('|')[0]);
  each('textedAhead', 'sum', ahead.map(date => [date, 1]), { pruned: true });
  const texts = tabs.VoiceTexts.map(row => ({ at: Number(row.received_at), player: '', subject: row.subject }));
  each('texts', 'sum', texts.map(text => [day(text.at), 1]), { pruned: true });
  // From a text to its answer: the sender's name is the player the answer was for, on that day.
  const byName = {};
  tabs.Players.forEach(row => { const key = nameKey(row.display_name); byName[key] = byName[key] ? 'several' : row.player_id; });
  tabs.Aliases.forEach(row => { const key = nameKey(row.alias); if (!byName[key]) byName[key] = row.player_id; });
  texts.forEach(text => { text.player = byName[nameKey(text.subject.replace(/^New (?:group )?text message from /i, '').replace(/\(?\+?\d[\d\s().-]{6,}\d\)?\.?$/, '').replace(/\.$/, ''))]; });
  each('answerSeconds', 'typical', of('voice_auto_reply').map(row => {
    const asked = texts.filter(text => text.player === row.id && text.at <= row.at + 1000 && day(text.at) === row.detail.sessionDate).pop();
    return [day(row.at), asked ? (row.at - asked.at) / 1000 : null];
  }));

  // The Tonight page's last forecast before anyone had signed in, against how many came.
  const forecast = {};
  turnout.filter(row => row.what === 'turnout_counts').forEach(row => {
    const v = Object.fromEntries([...row.detail.matchAll(/(\w+)=(\w+)/g)].map(m => [m[1], m[2]]));
    if (v.here === '0' && v.phase !== 'underway' && signins[row.session]) forecast[row.session] = Number(v.expected);
  });
  each('forecastOff', 'typical', Object.keys(forecast).map(date => [date, Math.abs(forecast[date] - signins[date])]));

  // Paying
  const paid = method => tabs.SessionPayments.filter(row => row.method === method).map(row => [dateOf(row.session_id), 1]);
  each('card', 'sum', paid('credit')); each('venmo', 'sum', paid('venmo')); each('cash', 'sum', paid('cash')); each('zelle', 'sum', paid('zelle'));
  const clover = how => tabs.CloverMatches.filter(row => how.includes(row.how)).map(row => [dateOf(row.session_id), 1]);
  each('cardItself', 'sum', clover(['card', 'credit', 'pays-for', 'name', 'prepay'])); each('cardHand', 'sum', clover(['hand']));
  each('payAhead', 'sum', turnout.filter(row => row.what === 'prepay_started').map(row => [row.session, 1]), { pruned: true, since: '2026-11-13' });
  each('payAheadFailed', 'sum', turnout.filter(row => row.what === 'prepay_failed').map(row => [row.session, 1]), { pruned: true, since: '2026-11-13' });
  const passes = zeffy(tabs, taken);
  each('passes', 'peak', passes.active);
  each('passPlayed', 'different', players.map(row => [night[row.session_id], passes.on(night[row.session_id])[row.player_id] ? row.player_id : null]));

  // Running the night
  each('saveSeconds', 'typical', of('session_saved').map(row => [day(row.at), row.detail.ms / 1000]));
  each('problems', 'sum', of('desk_problem').map(row => [day(row.at), 1]));
  each('gmailReads', 'typical', tabs['CTTC Desk Logs'].filter(row => row.what === 'mail_reader_day').map(row => [row.session, Number((/gmail_calls=(\d+)/.exec(row.detail) || [])[1])]));
  const follow = {};
  // Follow mode logs its minutes so far every half hour: a night is its longest.
  of('follow_mode').forEach(row => { const date = dateOf(row.id); follow[date] = Math.max(follow[date] || 0, row.detail.minutes || 0); });
  each('projectorHours', 'sum', Object.keys(follow).map(date => [date, follow[date] / 60]));
  const first = {};
  audit.forEach(row => { const key = row.id + '|' + row.what; if (!(key in first)) first[key] = row.at; });
  each('liveSeconds', 'typical', Object.keys(night).map(id => [night[id], (first[id + '|publish_confirmed'] - first[id + '|session_finalized']) / 1000]));
  const finalizedAt = Object.fromEntries(Object.entries(night).map(([id, date]) => [date, first[id + '|session_finalized']]));

  // How people were signed in, from the check-in list
  const came = tabs.CheckIns.filter(row => row.action === 'in').map(row => ({ date: dateOf(row.session_date), how: row.how, id: row.player_id, at: clubTime(row.at) }));
  const once = Object.values(came.reduce((all, one) => { const key = one.date + '|' + one.id; if (!all[key] || one.at < all[key].at) all[key] = one; return all; }, {}));
  if (once.length) {
    const since = once.map(one => one.date).sort()[0];
    each('signedFromText', 'sum', once.filter(one => one.how === 'text').map(one => [one.date, 1]), { since });
    each('signedFromPayment', 'sum', once.filter(one => one.how === 'payment').map(one => [one.date, 1]), { since });
  }

  // Tools used now and then
  each('volunteerAdmin', 'sum', of('volunteer_admin_submitted').map(row => [day(row.at), 1]));
  each('coachAdmin', 'sum', of('coach_exception_requested', 'coaching_sweep').map(row => [day(row.at), 1]));
  each('emailList', 'sum', of('email_list_opened').map(row => [day(row.at), 1]));
  each('cashOpened', 'sum', of('page_opened').filter(row => row.detail.page === 'cash').map(row => [day(row.at), 1]));
  // The site's pages, by name: visitsHome and so on.
  const names = { index: 'Home', firstvisit: 'First', rules: 'First', membership: 'Join', tonight: 'Tonight', roundrobins: 'Results', leaderboard: 'Results', player: 'Results', halloffame: 'Results', coaching: 'Coaching', text: 'Text', about: 'About', contact: 'About', pictures: 'About', storyboard: 'Guide' };
  const since = tabs['Site Visits'].map(row => row.date).sort()[0];
  if (since) [...new Set(Object.values(names))].forEach(name => each('visits' + name, 'sum', tabs['Site Visits'].filter(row => names[row.page] === name).map(row => [row.date, Number(row.opened)]), { since }));
  return { measures: out, finalizedAt, arrivals: arrivals(audit, night, once, taken) };
}

// Who held an active Zeffy play pass on each day, by the desk's own rules (apps-script/ZeffyTracking.js). The first email
// read from someone can be a renewal: they held a pass the month before it too.
function zeffy(tabs, taken) {
  const desk = {};
  vm.createContext(desk);
  ['LinkedNames.js', 'ZeffyTracking.js'].forEach(name => vm.runInContext(fs.readFileSync(path.join(ROOT, 'apps-script', name), 'utf8'), desk));
  const aliases = Object.fromEntries(tabs.Aliases.map(row => [row.alias.replace(/\s+/g, ' ').trim().toLowerCase(), row.player_id]));
  const resolve = desk.zeffyNameResolver_(tabs.Players, aliases);
  const paid = tabs.ZeffyPayments.map(row => Object.assign({}, row, { paid_on: dateOf(row.paid_on) }));
  const byMail = {}, seen = {}, before = [];
  paid.filter(row => row.kind === 'purchase' && row.payer_email && row.participant_name).forEach(row => { (byMail[row.payer_email] = byMail[row.payer_email] || new Set()).add(row.participant_name); });
  paid.filter(row => row.kind === 'purchase' || row.kind === 'renewal').sort((a, b) => (a.paid_on < b.paid_on ? -1 : 1)).forEach(row => {
    (row.participant_name ? [row.participant_name] : byMail[row.payer_email] ? [...byMail[row.payer_email]] : [row.payer_name]).forEach(name => {
      const player = resolve(name), key = player ? player.playerId : nameKey(name);
      if (!seen[key] && row.kind === 'renewal') before.push(Object.assign({}, row, { participant_name: name, paid_on: addDays(row.paid_on, -31) }));
      seen[key] = true;
    });
  });
  const all = paid.concat(before), cache = {}, active = [];
  const on = date => cache[date] || (cache[date] = Object.fromEntries(desk.zeffyPassesForDate_(all, date, resolve).filter(one => one.active).map((one, i) => [one.playerId || 'other' + i, true])));
  if (paid.length) for (let date = FIRST_PASSES; date <= taken; date = addDays(date, 1)) active.push([date, Object.keys(on(date)).length]);
  return { active, on };
}

// When people are signed in on a typical night, in 5-minute steps (10 on a Saturday, when they come in bunches), over the last 10 weeks: from the check-in list, and for a
// night before it existed, from how many players each save held (seconds later than the click).
const ARRIVE_WEEKS = 10;
function arrivals(audit, night, once, taken) {
  const from = addDays(taken, -7 * ARRIVE_WEEKS), dates = [...new Set(Object.values(night))].filter(date => date > from && date <= taken), saves = {}, clicks = {};
  once.forEach(one => { if (Number.isFinite(one.at) && day(one.at) === one.date) (clicks[one.date] = clicks[one.date] || []).push(minute(one.at)); });
  audit.filter(row => row.what === 'session_saved' && night[row.id] && day(row.at) === night[row.id] && row.detail.players >= 0).sort((a, b) => a.at - b.at).forEach(row => {
    const all = saves[night[row.id]] = saves[night[row.id]] || { most: 0, at: [] };
    for (; all.most < row.detail.players; all.most += 1) all.at.push(minute(row.at));
  });
  const typical = (list, start, end, STEP) => {
    if (!list.length) return null;
    const steps = Array.from({ length: (end - start) / STEP }, () => 0);
    list.forEach(date => (clicks[date] || saves[date].at).forEach(at => { const i = Math.floor((at - start) / STEP); if (i >= 0 && i < steps.length) steps[i] += 1; }));
    return { nights: list.length, clicked: list.filter(date => clicks[date]).length, start, step: STEP, people: steps.map(n => Math.round(n / list.length * 10) / 10) };
  };
  const known = dates.filter(date => clicks[date] || saves[date]);
  return { evening: typical(known.filter(date => weekday(date) !== 6), 18 * 60 + 15, 20 * 60, 5), saturday: typical(known.filter(date => weekday(date) === 6), 14 * 60 + 20, 16 * 60 + 20, 10) };
}

const appUrl = file => { const text = fs.readFileSync(path.join(ROOT, file), 'utf8'); return /https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec/.exec(file === COACHING ? text.slice(text.indexOf('coaching')) : text)[0]; };
const answer = async (url, options) => (await fetch(url, Object.assign({ signal: AbortSignal.timeout(30000) }, options))).json();
// Coaching, by the lesson's own date: the app adds it up and sends totals (countsView_ in coaching-app/Code.js). Different
// people cannot be added up from its nights, so it says how many there were each week and month too.
function coaching(counts) {
  if (!counts.ok) throw new Error(counts.message || 'no counts');
  const list = (part, name, day) => Object.entries(counts[part]).map(([key, one]) => [key + day, one[name]]);
  const added = name => ({ how: 'sum', list: list('nights', name, '') });
  const people = name => Object.assign(added(name), { week: list('weeks', name, ''), month: list('months', name, '-01') });
  return { lessons: added('lessons'), lessonMinutes: added('minutes'), newCoached: added('first'), coached: people('students'), coachesTaught: people('coaches') };
}
// { night: volunteer spots filled }. The calendar clears a night once it is over, so the most ever seen for it is kept.
async function volunteers(before, taken) {
  const board = await answer(appUrl(STAFFING), { method: 'POST', body: JSON.stringify({ fn: 'staffBoard', args: [] }), headers: { 'Content-Type': 'text/plain' } });
  const kept = Object.assign({}, before);
  board.nights.filter(one => one.date <= addDays(taken, 7)).forEach(one => {
    const filled = Object.values(one.slots || {}).flat().filter(slot => slot && !slot.pending).length;
    if (filled) kept[one.date] = Math.max(kept[one.date] || 0, filled);
  });
  return kept;
}
// { night: [people the results email reached, seconds after Finalize] }
function sends(before, finalizedAt) {
  const kept = Object.assign({}, before), log = fs.existsSync(EMAIL_LOG) ? JSON.parse(fs.readFileSync(EMAIL_LOG, 'utf8')).sends : [];
  log.filter(one => one.delivered && one.kind === 'round robin' && finalizedAt[one.date]).forEach(one => { kept[one.date] = [one.delivered, Math.round((Date.parse(one.at) - finalizedAt[one.date]) / 1000)]; });
  return kept;
}

// The club's nights: each one the desk ran or a lesson was held on, and, since coaching began, each Friday and Saturday the
// gym was open: a Friday nobody booked is a Friday with no lessons.
function clubNights(measures, before, taken, closed) {
  const dates = new Set(before && before.nights || []), held = (measures.lessons || { list: [] }).list.map(one => one[0]).sort();
  ['signins', 'openPlay', 'lessons'].forEach(name => ((measures[name] || {}).list || []).forEach(one => dates.add(one[0])));
  for (let date = held[0]; date && date <= taken; date = addDays(date, 1)) if (weekday(date) >= 5 && closed[date] !== 'full') dates.add(date);
  return [...dates].sort();
}

function assemble(measures, before, taken, closed) {
  const { weeks, months } = rows(FIRST_PASSES, taken), nights = clubNights(measures, before, taken, closed || {}), out = { taken, weeks, months, nights, week: {}, month: {}, night: {} };
  const had = (part, keys, name) => before && before[part] && before[part][name] ? Object.fromEntries(before[keys].map((key, i) => [key, before[part][name][i]])) : null;
  new Set(Object.keys(measures).concat(before ? Object.keys(before.week) : [])).forEach(name => {
    const measure = measures[name] || { how: 'typical', list: [] };
    const of = part => Object.assign({}, measure, { list: measure[part] || measure.list });
    out.week[name] = buckets(of('week'), weeks, weekOf, had('week', 'weeks', name), taken);
    out.month[name] = buckets(Object.assign(of('month'), { since: measure.since && monthOf(measure.since) }), months, monthOf, had('month', 'months', name), monthOf(taken) + '-99');
    if (EACH_NIGHT.includes(name)) out.night[name] = buckets(measure, nights, itself, had('night', 'nights', name), taken);
  });
  // A night with nobody on the desk's lists is not a night when nobody came: the desk was not used.
  nights.forEach((date, i) => { if (!out.night.signins[i] && !out.night.openPlay[i]) AT_DESK.forEach(name => { if (out.night[name]) out.night[name][i] = null; }); });
  return out;
}

async function main() {
  const { GOOGLE_ROUND_ROBIN_DATABASE_ID: id, GOOGLE_SERVICE_ACCOUNT_EMAIL: mail, GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: key } = process.env;
  if (!id || !mail || !key) throw new Error('Set the GOOGLE_ROUND_ROBIN_DATABASE_ID and GOOGLE_SERVICE_ACCOUNT_... variables.');
  const before = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : null, taken = day(Date.now());
  // A tab made on first use may not exist yet.
  const tab = async name => { try { return table(await fetchSheetRows(id, "'" + name + "'!A:Z", mail, key.replace(/\\n/g, '\n'))); } catch (error) { if (['CheckIns', 'Site Visits'].includes(name) && /Unable to parse range/.test(error.message)) return []; throw error; } };
  const kept = (name, work, last) => work().catch(error => { console.warn('Kept the last ' + name + ': ' + String(error.message).split('\n')[0].slice(0, 140)); return last; });
  const [tabs, coach, spots] = await Promise.all([Promise.all(TABS.map(async name => [name, await tab(name)])).then(Object.fromEntries), kept('lessons', async () => coaching(await answer(appUrl(COACHING) + '?counts'))), kept('volunteers', () => volunteers(before && before.volunteers, taken), before && before.volunteers || {})]);
  const { measures, finalizedAt, arrivals: arrive } = count(tabs, taken), sent = sends(before && before.sends, finalizedAt);
  Object.assign(measures, coach);
  measures.volunteers = { how: 'sum', list: Object.entries(spots).filter(one => one[0] <= taken) };
  measures.emailed = { how: 'peak', list: Object.entries(sent).map(([date, one]) => [date, one[0]]) };
  measures.emailSeconds = { how: 'typical', list: Object.entries(sent).map(([date, one]) => [date, one[1]]) };
  const all = Object.assign(assemble(measures, before, taken, JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'closures.json'), 'utf8')).days), { arrivals: arrive, volunteers: spots, sends: sent });
  fs.writeFileSync(FILE, JSON.stringify(all, null, 1).replace(/\[[^[\]{}]*\]/g, list => list.replace(/\s+/g, ' ').replace('[ ', '[').replace(' ]', ']')) + '\n');
  console.log('Wrote data/activity.json: ' + all.weeks.length + ' weeks through ' + taken + ', ' + Object.keys(all.week).length + ' measures.');
}

module.exports = { count, coaching, clubTime, assemble };
if (require.main === module) main().catch(error => { console.error(error.message); process.exit(1); });
