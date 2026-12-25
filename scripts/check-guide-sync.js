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
assert.doesNotMatch(['moments', 'exploded'].map(name => fs.readFileSync(path.join(ROOT, 'docs/storyboard/' + name + '.css'), 'utf8')).join(''), /animation:[^;}]*infinite/, 'something moves without end in the Moments or the Exploded view');
assert.deepEqual(checked(() => {}), []);

// The Exploded view's numbers are public and come from private records: totals, typical times and dates, never a word.
(function numbers(value, where) {
  if (value && typeof value === 'object') { Object.entries(value).forEach(([key, one]) => { assert.match(key, /^(\d{4}-\d\d-\d\d|[A-Za-z]{2,14}|\d+)$/, where + key); numbers(one, where + key + '.'); }); return; }
  assert(Number.isFinite(value) || /^\d{4}-\d\d-\d\d$/.test(value), 'docs/storyboard/stats.json: ' + where + ' is neither a number nor a date');
})(JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/storyboard/stats.json'), 'utf8')), '');
// What the logs say is counted the way the guide says it: one night, one text ahead, answered in 40 seconds.
const { count, clubTime } = require('./guide-stats');
assert.equal(clubTime('12/23/2026 21:49:39'), Date.parse('2026-12-24T05:49:39Z'));
assert.equal(clubTime('10/14/2026 21:00:00'), Date.parse('2026-10-15T04:00:00Z'));
const audit = (event_time, action, entity_id, detail) => ({ event_time, action, entity_id, details_json: JSON.stringify(detail || {}) });
const counted = count({
  AuditLog: [audit('12/23/2026 17:00:40', 'voice_auto_reply', 'p1', { sessionDate: '2026-12-23' }), audit('12/23/2026 21:00:00', 'session_finalized', 's1'), audit('12/23/2026 21:02:00', 'publish_confirmed', 's1'), audit('12/23/2026 20:00:00', 'session_saved', 's1', { ms: 900 }), audit('12/23/2026 20:00:00', 'follow_mode', 's1', { minutes: 30 }), audit('12/23/2026 21:00:00', 'follow_mode', 's1', { minutes: 60 })],
  Sessions: [{ session_id: 's1', session_date: '2026-12-23', status: 'finalized' }, { session_id: 's2', session_date: '2026-12-29', status: 'active' }],
  SessionPlayers: [{ session_id: 's1', player_id: 'p1', group_number: '1', starting_rating: '1500' }, { session_id: 's1', player_id: 'p2', group_number: '1', starting_rating: '1440' }, { session_id: 's2', player_id: 'p1', group_number: '1', starting_rating: '1500' }],
  Matches: [{ session_id: 's1', player_one_id: 'p1', player_two_id: 'p2' }], RatingLedger: [{ session_id: 's1', adjustment: '-8' }],
  Players: [{ player_id: 'p1', display_name: 'Ana Reyes' }, { player_id: 'p2', display_name: 'Ben Okafor' }], Aliases: [],
  VoiceTexts: [{ received_at: String(Date.parse('2026-12-24T01:00:00Z')), subject: 'New text message from Ana Reyes (555) 010-0100' }],
  'CTTC Desk Logs': [{ what: 'mail_reader_day', detail: 'gmail_calls=300' }],
  'CTTC Turnout Logs': [{ what: 'text_counted', session: '2026-12-23', ref: 'S1' }, { what: 'text_counted', session: '2026-12-23', ref: 'S1' }, { what: 'turnout_counts', session: '2026-12-23', detail: 'phase=ahead here=0 expected=5' }],
  CloverMatches: [{ how: 'card' }, { how: 'held' }], VenmoPayments: [], ZeffyPayments: [], Subscribers: [{ email: 'ana@example.com' }, { email: '' }]
}).numbers;
assert.deepEqual([counted.desk.nights, counted.desk.signins, counted.desk.matches, counted.desk.apart], [1, 2, 1, 60]);
assert.deepEqual([counted.texts.ahead, counted.texts.answerSeconds, counted.tonight.off, counted.projector.hours, counted.publish.liveSeconds, counted.clover.itself, counted.email.subscribers], [1, 40, 3, 1, 120, 1, 1]);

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

console.log('Guide sync checks passed: ' + sync.shotsOf(real).length + ' moments and ' + sync.stepsOf(real).length + ' steps say the same thing');
