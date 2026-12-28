'use strict';

// The Club Night Guide's two views cannot drift apart (scripts/lib/guide-sync.js): each way they could is tried here on
// a copy of the real guide, and must be reported. Runs in npm test before check:storyboard.

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const sync = require('./lib/guide-sync');
const code = require('./lib/guide-code');
const { content } = require('./build-storyboard');

const ROOT = path.join(__dirname, '..');
const real = content();
const gym = require('../docs/storyboard/gym.js');
const copy = () => {
  const data = JSON.parse(JSON.stringify(real));
  data.walk = real.walk.map(scene => Object.assign({}, scene));
  data.moments.forEach(anchor => anchor.shots.forEach(shot => { delete shot.issues; }));
  return data;
};
const step = (data, id) => sync.stepsOf(data).find(one => one.id === id);
const shot = (data, id) => sync.shotsOf(data).find(one => one.id === id).shot;
const finding = (data, id) => sync.findingsOf(data).find(one => one.id === id);
const joined = change => { const data = copy(); change(data); return { data, problems: sync.join(data) }; };
const checked = change => { const data = copy(); change(data); sync.join(data); return sync.problems(data, gym); };

// The real guide agrees with itself and with the apps.
assert.deepEqual(joined(() => {}).problems, []);
// The pictures are drawn once and hold still: anything moving inside one has the browser draw the whole gym again for
// every frame, which froze the page on ordinary computers. A ball is a path that moments-view.js moves apart from it.
for (const id of ['play', 'setup', 'coaching']) {
  const scene = gym.draw(id);
  assert.doesNotMatch(scene.room + scene.items.map(item => item.svg).join(''), /<animate|animation/, id + ': the drawing of the gym moves');
  for (const { flight } of scene.items.filter(item => item.flight)) assert(flight.secs > 0 && flight.way.length > 20 && flight.way.flat().every(Number.isFinite), id + ': a ball has no path');
}
assert.doesNotMatch(['moments', 'exploded', 'journey'].map(name => fs.readFileSync(path.join(ROOT, 'docs/storyboard/' + name + '.css'), 'utf8')).join(''), /animation:[^;}]*infinite/, 'something moves without end in the Moments or the Exploded view');
assert.deepEqual(checked(() => {}), []);

// Follow one text (journey.js): what its made-up people are shown doing is what the club's own code would do.
const journey = require('../docs/storyboard/journey.js')(gym);
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
{
  const standings = require('../standings.js'), ratings = require('../rating-engine.js'), adj = Object.fromEntries(Object.keys(journey.RATING).map(name => [name, 0]));
  assert.equal(journey.MATCHES.length, 15, 'everyone plays everyone');
  assert.equal(new Set(journey.MATCHES.map(m => m.slice(0, 2).sort().join())).size, 15);
  journey.MATCHES.forEach(([winner, loser]) => { const points = ratings.adjustment(journey.RATING[winner], journey.RATING[loser]); adj[winner] += points; adj[loser] -= points; });
  assert.deepEqual(journey.AFTER, adj, 'the new ratings');
  const players = Object.keys(journey.RATING).map(name => {
    const r = journey.record(name);
    return { name, rating: journey.RATING[name], preRating: journey.RATING[name], wins: r.w, losses: r.l, gamesWon: r.won, gamesLost: r.lost,
      matches: journey.MATCHES.filter(m => m.slice(0, 2).includes(name)).map(m => ({ opponent: m[0] === name ? m[1] : m[0], result: m[0] === name ? 'W' : 'L', gamesWon: m[0] === name ? 3 : m[2], gamesLost: m[0] === name ? m[2] : 3 })) };
  });
  assert.deepEqual(standings.sortByGroupResult(players).map(p => p.name), journey.ORDER, 'the final order');
  assert.deepEqual(standings.describeWinner(players), { winner: journey.HERO, text: journey.TIE }, 'the tie-breaker, in the words of the site and the email');
  const [first, second] = journey.ORDER.map(journey.record);
  assert.deepEqual([first.w, first.l, second.w, second.l], [4, 1, 4, 1]);
  assert(second.won - second.lost > first.won - first.lost, 'games alone would have put the other player first');
  // The messages and buttons are the apps' own.
  const drawn = [false, true].map(phone => journey.scenes.map(scene => scene.draw(phone)).join('')), plain = text => text.replace(/\\'/g, '’').replace(/'/g, '’');
  const replies = [...read('apps-script/VoiceAutoReply.js').matchAll(/var VOICE_(?:LINKED|UNLINKED)_REPLY = '(.*)';/g)].map(m => plain(m[1]).replace('{name}', journey.HERO).replace('{when}', 'tonight'));
  assert.equal(replies.length, 2);
  assert(read('text.html').includes('body=' + encodeURIComponent(journey.TEXT.replace(/’/g, "'")).replace(/%2C/g, ',')), 'the text the site writes');
  drawn.forEach(html => {
    replies.forEach(reply => assert(html.includes(reply), 'not what the club answers: ' + reply));
    assert.doesNotMatch(html, /undefined|NaN|\[object/);
    ['Signing in · groups can still change', 'Sheets printed · live scores', 'Final results'].forEach(pill => assert(html.includes(pill) && read('apps-script/PlayerBoard.html').includes(pill), pill));
  });
  // The Tonight page counts him 14th, in both scenes that show it, and 36 by the end.
  const page = journey.scenes.find(scene => scene.id === 'forecast').draw(false);
  assert.match(page, /5550:5:13 PM/);
  assert.match(page, /spot ben" data-b="5550:on"/);
  assert.equal((page.match(/class="spot[^"]*" data-b=/g) || []).length, 36);
  assert.equal(journey.GROUPS.flat().length, 36);
  assert.equal(new Set(journey.GROUPS.flat()).size, 36);
  assert(journey.WINNERS.every(([name], i) => journey.GROUPS[i].includes(name)));
  // Made-up people only: nobody the club has ever played.
  const known = new Set((read('data/player-index.json') + read('data/player-aliases.json')).match(/"[^"]+"/g).map(name => name.slice(1, -1).toLowerCase()));
  journey.GROUPS.flat().forEach(name => assert(!known.has(name.toLowerCase()), name + ' is a real player: give the guide someone else'));
  const measures = require('../docs/storyboard/usage.js')(null).measures;
  journey.scenes.forEach(scene => assert(!scene.fact || measures[scene.fact[0]], scene.id + ': no number called ' + (scene.fact || [])[0]));
  // Its film is the small copy of the logo show: quick to load on a phone.
  assert(fs.statSync(path.join(ROOT, 'assets/logo-show-short.mp4')).size < 1e6);
}

// The Exploded view's numbers are public and come from private records: totals, typical times and dates, never a word.
(function numbers(value, where) {
  if (value && typeof value === 'object') { Object.entries(value).forEach(([key, one]) => { assert.match(key, /^(\d{4}-\d\d-\d\d|[A-Za-z]{2,18}|\d+)$/, where + key); numbers(one, where + key + '.'); }); return; }
  assert(value === null || Number.isFinite(value) || /^\d{4}-\d\d(-\d\d)?$/.test(value), 'data/activity.json: ' + where + ' is neither a number nor a date');
})(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/activity.json'), 'utf8')), '');

// What the logs say is counted the way the guide says it: one night, one text ahead, answered in 40 seconds.
const { count, coaching, clubTime, assemble } = require('./build-activity');
assert.equal(clubTime('12/23/2026 21:49:39'), Date.parse('2026-12-24T05:49:39Z'));
assert.equal(clubTime('10/14/2026 21:00:00'), Date.parse('2026-10-15T04:00:00Z'));
const audit = (event_time, action, entity_id, detail) => ({ event_time, action, entity_id, details_json: JSON.stringify(detail || {}) });
const tabs = {
  AuditLog: [audit('12/23/2026 17:00:40', 'voice_auto_reply', 'p1', { sessionDate: '2026-12-23' }), audit('12/23/2026 18:58:00', 'session_saved', 's1', { ms: 900, players: 2 }), audit('12/23/2026 20:00:00', 'follow_mode', 'session-2026-12-23', { minutes: 30 }), audit('12/23/2026 20:30:00', 'follow_mode', 'session-2026-12-23', { minutes: 60 }), audit('12/23/2026 21:00:00', 'session_finalized', 's1'), audit('12/23/2026 21:02:00', 'publish_confirmed', 's1')],
  Sessions: [{ session_id: 's1', session_date: '2026-12-23', status: 'finalized' }, { session_id: 's2', session_date: '2026-12-29', status: 'active' }],
  SessionPlayers: [{ session_id: 's1', player_id: 'p1', group_number: '1', starting_rating: '1500' }, { session_id: 's1', player_id: 'p2', group_number: '1', starting_rating: '1440' }, { session_id: 's2', player_id: 'p1', group_number: '1', starting_rating: '1500' }],
  Matches: [{ session_id: 's1', player_one_id: 'p1', player_two_id: 'p2' }], RatingLedger: [{ session_id: 's1', adjustment: '-8' }], OpenPlay: [],
  SessionPayments: [{ session_id: 'session-2026-12-23', player_id: 'p1', method: 'credit' }],
  Players: [{ player_id: 'p1', display_name: 'Ana Reyes', active: 'TRUE' }, { player_id: 'p2', display_name: 'Ben Okafor', active: 'TRUE' }], Aliases: [],
  VoiceTexts: [{ received_at: String(Date.parse('2026-12-24T01:00:00Z')), subject: 'New text message from Ana Reyes (555) 010-0100' }],
  'CTTC Desk Logs': [{ what: 'mail_reader_day', session: '2026-12-23', detail: 'gmail_calls=300' }],
  'CTTC Turnout Logs': [{ what: 'text_counted', session: '2026-12-23', ref: 'S1' }, { what: 'text_counted', session: '2026-12-23', ref: 'S1' }, { what: 'turnout_counts', session: '2026-12-23', detail: 'phase=ahead here=0 expected=5' }],
  CloverMatches: [{ session_id: 'session-2026-12-23', how: 'card' }, { session_id: 'session-2026-12-23', how: 'held' }],
  ZeffyPayments: [{ paid_on: '10/20/2026', kind: 'purchase', payer_name: 'Ben Okafor', payer_email: 'ben@example.com', participant_name: 'Ben Okafor' }, { paid_on: '11/20/2026', kind: 'renewal', payer_name: 'Ben Okafor', payer_email: 'ben@example.com', participant_name: '' }, { paid_on: '12/20/2026', kind: 'renewal', payer_name: 'Ben Okafor', payer_email: 'ben@example.com', participant_name: '' }],
  CheckIns: [{ session_date: '12/23/2026', player_id: 'p1', action: 'in', how: 'text', at: '12/23/2026 18:57:10' }, { session_date: '12/23/2026', player_id: 'p1', action: 'in', how: 'directory', at: '12/23/2026 19:20:00' }, { session_date: '12/23/2026', player_id: 'p2', action: 'in', how: 'directory', at: '12/23/2026 19:01:00' }],
  'Site Visits': [{ date: '2026-12-22', page: 'index', opened: '12' }, { date: '2026-12-23', page: 'index', opened: '8' }, { date: '2026-12-23', page: 'rules', opened: '1' }]
};
const counted = count(tabs, '2026-12-25'), activity = assemble(counted.measures, null, '2026-12-25'), latest = name => activity.week[name][activity.weeks.length - 1];
assert.equal(activity.weeks[0], '2026-09-14');
assert(activity.weeks.every(date => new Date(date + 'T00:00:00Z').getUTCDay() === 1), 'weeks start on Mondays');
assert.deepEqual(['nights', 'signins', 'players', 'matches', 'apart', 'ratingMove', 'textedAhead', 'answerSeconds', 'forecastOff', 'projectorHours', 'liveSeconds', 'saveSeconds', 'gmailReads', 'card', 'cardItself', 'signedFromText', 'visitsHome', 'visitsFirst'].map(latest),
  [1, 2, 2, 1, 60, 8, 1, 40, 3, 1, 120, 0.9, 300, 1, 1, 1, 20, 1]);
// A pass is active from the payment on, each week it was: from the week of October 19 to now, and never before.
assert.deepEqual(activity.week.passes.map(Boolean), activity.weeks.map(date => date >= '2026-10-19'));
assert.equal(latest('passes'), 1);
assert.equal(latest('passPlayed'), 1);
// Each arrival once, at its first click, in its 5 minutes.
assert.deepEqual([counted.arrivals.evening.nights, counted.arrivals.evening.clicked], [1, 1]);
assert.deepEqual(counted.arrivals.evening.people.map((n, i) => n && counted.arrivals.evening.start + i * 5).filter(Boolean), [18 * 60 + 55, 19 * 60]);
// Next month the texts of that night are gone from the source: what was counted stays; what the desk keeps is counted anew.
const later = assemble(count(Object.assign({}, tabs, { VoiceTexts: [], 'CTTC Turnout Logs': [], 'CTTC Desk Logs': [], Matches: [] }), '2027-01-20').measures, JSON.parse(JSON.stringify(activity)), '2027-01-20');
const then = name => later.week[name][later.weeks.indexOf('2026-12-21')];
assert.deepEqual(['texts', 'textedAhead', 'answerSeconds', 'forecastOff', 'gmailReads'].map(then), [1, 1, 40, 3, 300]);
assert.deepEqual([later.months.at(-1), later.weeks.at(-1), later.week.signins.at(-1)], ['2027-01', '2027-01-18', 0]);

// Everything the counter can count has its words, before its first number reaches the file and stops the guide from building.
const nightUsage = require('../docs/storyboard/usage.js');
{
  const shown = new Set(Object.values(nightUsage(null).measures).flatMap(m => [].concat(m.of).flat()).concat('zelle'));
  const counts = [...read('scripts/build-activity.js').matchAll(/\beach\('(\w+)'(?!\s*\+)|\bmeasures\.(\w+) = /g)].map(m => m[1] || m[2]).concat(Object.keys(coaching({ ok: true, nights: {}, weeks: {}, months: {} })));
  assert(counts.length > 40);
  counts.filter(name => name !== 'visits').forEach(name => assert(shown.has(name), 'build-activity.js counts ' + name + ', which usage.js never shows'));
}

// Mondays and Wednesdays apart from Fridays and Saturdays, and who came each day: round robin, open play and coaching.
{
  const club = Object.assign({}, tabs, {
    Sessions: [['s1', '2026-11-16'], ['s2', '2026-11-18'], ['s3', '2026-11-21'], ['s4', '2026-11-28']].map(([session_id, session_date]) => ({ session_id, session_date, status: 'finalized' })),
    SessionPlayers: [['s1', 'p1'], ['s1', 'p2'], ['s2', 'p1'], ['s3', 'p2'], ['s3', 'p3'], ['s3', 'p4'], ['s4', 'p3']].map(([session_id, player_id]) => ({ session_id, player_id, starting_rating: '1500' })),
    Matches: [], RatingLedger: [], CheckIns: [], OpenPlay: [{ session_date: '11/21/2026', player_id: 'p5' }]
  });
  const lessons = coaching({ ok: true, nights: { '2026-11-06': { lessons: 1, minutes: 25, students: 1, coaches: 1, first: 1 }, '2026-11-20': { lessons: 3, minutes: 100, students: 2, coaches: 1, first: 1 }, '2026-11-21': { lessons: 1, minutes: 50, students: 1, coaches: 1, first: 0 } },
    weeks: { '2026-11-02': { students: 1, coaches: 1 }, '2026-11-16': { students: 2, coaches: 1 } }, months: { '2026-11': { students: 2, coaches: 1 } } });
  const built = assemble(Object.assign(count(club, '2026-11-29').measures, lessons), null, '2026-11-29', { '2026-11-13': 'full' });
  // Every Friday and Saturday the gym was open since coaching began, booked or not; never the closed one.
  assert.deepEqual(built.nights, ['2026-11-06', '2026-11-07', '2026-11-14', '2026-11-16', '2026-11-18', '2026-11-20', '2026-11-21', '2026-11-27', '2026-11-28']);
  assert.deepEqual(built.night.coached, [1, 0, 0, 0, 0, 2, 1, 0, 0]);
  assert.deepEqual(built.night.signins, [null, null, null, 2, 1, null, 3, null, 1], 'a night the desk was not used is not a night when nobody came');
  assert.deepEqual(built.night.openPlay, [null, null, null, null, null, null, 1, null, 0]);
  const at = name => built.week[name][built.weeks.indexOf('2026-11-16')];
  assert.deepEqual(['players', 'playersMW', 'lateOnly', 'coached', 'lessons', 'lessonMinutes'].map(at), [4, 2, 3, 2, 4, 150], 'a student with a lesson both days is one player coached');
  assert.equal(built.month.coached.at(-1), 2);
  assert.equal(built.week.lateOnly.at(-1), null, 'with no Monday or Wednesday that week, only came on a Saturday says nothing');
  const { came, measures } = nightUsage(built), w = built.weeks.indexOf('2026-11-16');
  assert.deepEqual(came.days.map(day => day.week.values[w]), [2, 1, 2, 5]);
  assert.deepEqual(came.days[3].kinds.week[w], [3, 1, 1]);
  assert.deepEqual([came.all.week.values[w], came.all.kinds.week[w]], [10, [6, 1, 3]]);
  assert.deepEqual(came.days[0].week.values.slice(w), [2, null], 'no Monday, no column');
  assert.equal(came.days[3].month.values.at(-1), 1.5, 'a month is its typical night: 0, 0, 5 and 1 came');
  assert.deepEqual([measures.signinsMW.week.values[w], measures.signins6.week.values[w], measures.playersMW.week.values[w + 1]], [1.5, 3, null]);
  // The coaching app does not answer the next time: its nights stay as they were.
  const next = assemble(count(club, '2026-11-29').measures, JSON.parse(JSON.stringify(built)), '2026-11-29', {});
  assert.deepEqual([next.nights, next.night.coached, next.week.coached], [built.nights, built.night.coached, built.week.coached]);
  assert.throws(() => coaching({ ok: false, message: 'Too many reads.' }), /Too many reads/);
}

// What the page says about them: recent against before, whole weeks only, and when something is no longer used.
const weeks = Array.from({ length: 11 }, (_, i) => new Date(Date.parse('2026-10-05') + i * 7 * 86400000).toISOString().slice(0, 10));
const says = (list, taken) => nightUsage({ taken: taken || '2026-12-16', weeks, months: [], week: { newPlayers: list }, month: {}, arrivals: {} }).measures.newPlayers.week;
assert.equal(says([5, 10, 10, 10, 10, 10, 20, 20, 20, 20, 1]).trend, 'Up 100% on the 4 weeks before', 'the week still going is left out');
assert.equal(says([5, 10, 10, 10, 10, 10, 20, 20, 20, 20, 1], '2026-12-20').open, false, 'on its Sunday a week is whole');
assert.equal(says([5, 20, 20, 20, 20, 20, 10, 10, 10, 10, 1]).arrow, 'down');
assert.equal(says([5, 20, 20, 20, 20, 21, 20, 20, 20, 21, 1]).trend, 'Steady for 9 weeks');
assert.equal(says([5, 20, 20, 20, 20, 20, 5, 0, 0, 0, 0]).trend, 'Not used for 3 weeks');
assert.equal(says([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]).trend, 'Not used since counting began');
assert.equal(says([null, null, null, null, null, null, null, 1, 2, 3, 1]).trend, 'Too new to compare');
assert.equal(says([null, null, null, null, null, null, null, null, null, null, 4]).recent, null);
assert.equal(nightUsage(null).apps.desk.words, '', 'nothing is claimed while the numbers are on their way');

// A known issue is written once: fixing it takes it off the moment too, and its words show there.
assert(shot(real, 'coaching-saturday').issues.some(issue => issue.id === 'lesson-table'));
let after = joined(data => { data.phases.forEach(phase => { phase.findings = phase.findings.filter(one => one.id !== 'lesson-table'); }); });
assert.deepEqual(after.problems, []);
assert.equal(shot(after.data, 'coaching-saturday').issues, undefined);
assert.match(joined(data => { shot(data, 'play-ahead').gap = 'Something is missing.'; }).problems.join(), /play-ahead: a gap is written once/);
assert.match(joined(data => { finding(data, 'lesson-table').moments = { 'coaching-gone': 'x' }; }).problems.join(), /names no moment called coaching-gone/);
assert.match(joined(data => { delete finding(data, 'lesson-table').moments; }).problems.join(), /does not say which moments show it/);

// Every step lists its moments, every connection on the map is in one, and a moment with no step says why.
assert(step(real, 'text-1-prepay').moments.includes('play-ahead'));
assert(real.map.links.every(link => link[6]));
assert.match(joined(data => { data.map.links[0] = ['A', 'B', 'x', 'y', 'z', ['visit', 'usatt']]; }).problems.join(), /is in no moment/);
assert.match(joined(data => { data.map.links[0] = ['A', 'B', 'x', 'y', 'z']; }).problems.join(), /needs the two apps it joins/);
assert.match(joined(data => { shot(data, 'play-ahead').steps = []; }).problems.join(), /play-ahead has no step in the detailed guide/);

// A button renamed in an app, a time or a price that only one view has, and a table that moved are all reported.
assert.match(checked(data => { shot(data, 'play-final').text += ' Press **Close the evening**.'; }).join(), /play-final: \*\*Close the evening\*\* is on no screen/);
assert.match(checked(data => { step(data, 'finish-2-finalize').summary += ' Press **Close the evening**.'; }).join(), /finish-2-finalize: \*\*Close the evening\*\*/);
assert.match(checked(data => { shot(data, 'play-ahead').text += ' It takes 45 minutes.'; }).join(), /play-ahead says "45 minute"; none of its steps do/);
assert.match(checked(data => { shot(data, 'play-join').why = 'A member’s night costs $12.'; }).join(), /play-join says "\$12"/);
assert.match(sync.problems(copy(), gym, { read: file => fs.readFileSync(path.join(ROOT, file), 'utf8').replace("{ id: 'a1', x: 140, y: 100 }", "{ id: 'a1', x: 180, y: 100 }") }).join(), /tables in docs\/storyboard\/gym.js are not where/);
assert.deepEqual(sync.factsIn(['From 9 AM, two hours before, $10, at 7:00 PM']), ['9 am', '2 hour', '$10', '7 pm']);

// Changing either side of a pair, or what a cited function does, asks for the two to be read again. Nothing else does.
const now = sync.current(real);
const changed = (change, options) => { const data = copy(); change(data); sync.join(data); return sync.stale(sync.current(data, options), now); };
assert.deepEqual(changed(() => {}), []);
let list = changed(data => { step(data, 'text-1-prepay').summary += ' New.'; });
assert.deepEqual(list.map(one => one.id).sort(), step(real, 'text-1-prepay').moments.slice().sort(), 'a step\'s words: each of its moments');
assert.match(sync.staleText(list[0]), /its step text-1-prepay changed/);
list = changed(data => { shot(data, 'play-ahead').title = 'Paid!'; });
assert.deepEqual(list.map(one => one.id), ['play-ahead']);
assert.match(sync.staleText(list[0]), /its words changed/);
list = changed(data => { step(data, 'finish-1-score').summary += ' New.'; }).filter(one => one.kind === 'walk');
assert.deepEqual(list.map(one => one.id), ['walk-play', 'walk-tie'], 'and each scene of Follow one text that tells it');
assert.match(checked(data => { data.walk[5].text += ' It costs $99. **Press Nothing**'; }).join(), /walk-arrive: \*\*Press Nothing.*walk-arrive says "\$99"/);
assert.deepEqual(changed(data => { step(data, 'text-1-prepay').tech.untested.push('Something.'); }), [], 'the technical layer is not on the moment');
const edited = (file, from, to) => ({ read: name => { const text = fs.readFileSync(path.join(ROOT, name), 'utf8'); if (name !== file) return text; assert(text.includes(from)); return text.replace(from, to); } });
list = changed(() => {}, edited('turnout-app/Prepay.js', 'function prepaid_(params, now) {', 'function prepaid_(params, now) {\n  if (!params) return;'));
assert.deepEqual(list.map(one => [one.id, one.changed]), [['text-1-prepay', ['turnout-app/Prepay.js prepaid_']]]);
assert.deepEqual(changed(() => {}, edited('turnout-app/Prepay.js', 'function prepaid_(params, now) {', 'function prepaid_(params, now) {\n\n  // A note.')), [], 'comments and spacing are not what the code does');
assert.equal(sync.codeOf('x', 'later', () => 'var LIMIT = 3;\nfunction later(a) {\n  if (a) {\n    go();\n  }\n}\nfunction other() {}'), 'function later(a) {\nif (a) {\ngo();\n}\n}');
assert.equal(sync.codeOf('x', 'LIMIT', () => 'var LIMIT = 3; // three\nvar other = 4;'), 'var LIMIT = 3;');

// The Exploded view has every source file, once, on the app it belongs to; a new one goes to the owner of its folder.
const inAll = Object.values(real.code.apps).concat(real.code.outside);
const shown = inAll.flatMap(part => part.files.map(one => one[0]));
assert.equal(new Set(shown).size, shown.length);
assert.deepEqual(shown.concat(code.sources().filter(code.isCheck)).sort(), code.sources().sort());
inAll.forEach(part => assert(part.files.every((one, i) => !i || part.files[i - 1][1] >= one[1]), 'the longest first'));
const homeOf = file => code.owner(file, real.apps.groups.flatMap(group => group.apps).concat(real.apps.outside));
assert.equal(homeOf('apps-script/CloverPayments.js').id, 'clover');
assert.equal(homeOf('apps-script/SomethingNew.js').id, 'desk');
assert.equal(homeOf('turnout-app/Prepay.js').id, 'pay');
assert.equal(homeOf('new.html').id, 'home');
// The check asks for a new build when a file comes, goes or changes a lot, not at each edit.
const measured = lines => code.measure(real.apps, Object.keys(lines), file => lines[file]);
const was = measured({ 'pay.js': 400, 'index.html': 500 });
assert.equal(code.drift(measured({ 'pay.js': 450, 'index.html': 500 }), was), '');
assert.match(code.drift(measured({ 'pay.js': 600, 'index.html': 500 }), was), /pay.js went from 400 to 600 lines/);
assert.match(code.drift(measured({ 'pay.js': 400, 'index.html': 500, 'new.html': 9 }), was), /new.html is new/);
assert.match(code.drift(measured({ 'pay.js': 400 }), was), /index.html is gone/);

console.log('Guide sync checks passed: ' + sync.shotsOf(real).length + ' moments, ' + real.walk.length + ' scenes and ' + sync.stepsOf(real).length + ' steps say the same thing');
