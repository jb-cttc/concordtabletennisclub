'use strict';

// Keeps the Club Night Guide's two views (the steps and the Moments in the gym) saying the same thing, and both true to
// the apps. Used by scripts/build-storyboard.js and scripts/guide.js; tested by scripts/check-guide-sync.js.
//
//   join      what both views show is written once (a step, a known issue, a row of the map) and joined to the other
//             view here, so there is no second copy to forget.
//   problems  what can still drift is checked on every build: button names against the apps' code, times and amounts
//             against the linked steps, the gym floor against the Player board's.
//   stale     words can only be compared by reading them. docs/storyboard/checked.json records what each moment and its
//             steps said (and each scene of Follow one text, journey.js), and what the code a step cites was, when someone last read them together. When either side
//             changes, the check fails and names the pair until it is read again (npm run guide -- --confirm <id>).

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const RECORD = path.join(ROOT, 'docs', 'storyboard', 'checked.json');
const readFile = file => { try { return fs.readFileSync(path.join(ROOT, file), 'utf8'); } catch (error) { return ''; } };
const hash = value => crypto.createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex').slice(0, 10);

const stepsOf = data => data.phases.flatMap(phase => phase.steps);
const findingsOf = data => data.phases.flatMap(phase => phase.findings);
const shotsOf = data => data.moments.flatMap(anchor => anchor.shots.map(shot => ({ id: anchor.id + '-' + shot.id, anchor, shot })));

// ----- What the two views share -----
// Adds to the data: shot.issues (the known issues a moment shows), step.moments and link.moment (where to see it).
function join(data) {
  const problems = [];
  const shots = shotsOf(data);
  const byId = Object.fromEntries(shots.map(one => [one.id, one.shot]));
  const seen = new Set();
  shots.forEach(one => {
    if (one.shot.gap) problems.push(one.id + ': a gap is written once, on its known issue (moments: { \'' + one.id + '\': \'…\' } on the finding), not here');
    delete one.shot.issues;
  });
  findingsOf(data).forEach(finding => {
    if (!finding.id || seen.has(finding.id)) problems.push('known issue "' + finding.title + '" needs its own id');
    seen.add(finding.id);
    if (!finding.moments) { problems.push('known issue ' + finding.id + ' does not say which moments show it (moments: {} for none)'); return; }
    Object.keys(finding.moments).forEach(id => {
      if (!byId[id]) problems.push('known issue ' + finding.id + ' names no moment called ' + id);
      else (byId[id].issues = byId[id].issues || []).push({ id: finding.id, kind: finding.kind, text: finding.moments[id] });
    });
  });
  const apps = new Set(data.apps.groups.flatMap(group => group.apps.map(app => app.id)));
  data.map.links = data.map.links.map(link => {
    const pair = link[5] || [];
    const name = 'the map\'s row ' + link[0] + ' → ' + link[1];
    const at = shots.find(one => pair.every(app => (one.shot.flow || []).some(part => part[0] === app)));
    if (pair.length !== 2 || !pair.every(app => apps.has(app))) problems.push(name + ' needs the two apps it joins (docs/storyboard/apps.js)');
    else if (!at) problems.push(name + ' is in no moment: no flow has both ' + pair.join(' and '));
    return link.slice(0, 5).concat([pair, at ? at.id : '']);
  });
  stepsOf(data).forEach(step => { step.moments = shots.filter(one => one.shot.id !== 'all' && one.shot.steps.includes(step.id)).map(one => one.id); });
  shots.forEach(one => {
    if (one.shot.id !== 'all' && !one.shot.steps.length && !one.shot.issues) problems.push(one.id + ' has no step in the detailed guide, and no known issue saying why');
  });
  return problems;
}

// ----- Words -----
// Everything a scene of Follow one text says beside its picture.
function sceneWords(scene, label) {
  return [scene.title, scene.text].concat(scene.apps.map(part => part[1]), label ? [scene.time, scene.label] : []).filter(Boolean);
}
// Everything a moment says. chat: also what people say on their phones, which is made up.
function momentWords(shot, chat) {
  return [shot.title, shot.text, shot.why].concat(...shot.pins.map(pin => [pin.name, pin.text]), (shot.flow || []).map(part => part[1]),
    chat ? [shot.time, shot.label].concat(...((shot.away || {}).say || []), ...(shot.bubbles || [])) : []).filter(Boolean);
}
// A step's plain story: what a person reads, without the technical layer.
function stepWords(step) {
  return [step.title, step.who, step.when, step.summary, step.subtext].concat(step.caveats || [], ...(step.exceptions || []).map(x => [x.when, x.happens, x.handling])).filter(Boolean);
}
const APP_DIRS = ['apps-script', 'coaching-app', 'staffing-app', 'turnout-app', 'subscribe-app', ''];
const plain = text => text.replace(/&amp;/g, '&').replace(/&rsquo;|&#39;|\\u2019|\\?'/g, '’').replace(/\s+/g, ' ').toLowerCase();
const appFiles = () => APP_DIRS.flatMap(dir => fs.readdirSync(path.join(ROOT, dir)).filter(file => /\.(js|html)$/.test(file) && !/^(check-|storyboard)/.test(file)).map(file => (dir ? dir + '/' : '') + file));
const appText = () => plain(appFiles().map(readFile).join('\n'));
// Is this on a screen somewhere? The label itself, or, when it holds a sample name or number (**Pay $10 by card**), its
// longest run of plain words.
// Labels the code puts together from pieces: the piece to look for.
const BUILT = { 'Use gmail.com': '’use ’ + domainof', 'Remember this Venmo account': '’remember this ’ + ', 'Pick up to 4 notices: N are ticked.': '’pick up to ’ + ' };
function onScreen(label, code) {
  if (BUILT[label]) return code.includes(BUILT[label]);
  const text = plain(label).replace(/^[^\p{L}\p{N}/]+|[^\p{L}\p{N}]+$/gu, '');
  if (!text || code.includes(text)) return true;
  const run = text.split(/[^\p{L}’ ]+/u).map(part => part.trim()).sort((a, b) => b.length - a.length)[0] || '';
  const words = run.split(' ');
  for (let size = words.length; size >= 2; size -= 1) for (let i = 0; i + size <= words.length; i += 1) if (code.includes(words.slice(i, i + size).join(' ')) && (size >= 3 || words.length === size)) return true;
  return false;
}
const labelsIn = words => (words.join(' \n ').match(/\*\*[^*\n]+\*\*/g) || []).map(label => label.slice(2, -2));

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const digits = text => text.toLowerCase().replace(/\b[a-z]+\b/g, word => { const n = NUMBERS.indexOf(word); return n < 0 ? word : String(n); }).replace(/[-–](?=[a-z])/g, ' ').replace(/ (minute|second|hour|day|table|month)s\b/g, ' $1').replace(/:00(?= [ap]m)/g, '');
// Clock times, amounts, and lengths of time: what a reader would act on.
const factsIn = words => [...new Set(digits(words.join(' | ')).match(/\$\d+|\b\d{1,2}(?::\d\d)? [ap]m\b|\b\d+ (?:minute|second|hour|day|month)\b/g) || [])];

function floorProblems(gym, read) {
  const source = /var FLOOR = (\{[\s\S]*?\n {2}\});/.exec(read('apps-script/PlayerBoard.html'));
  if (!source) return ['no FLOOR in apps-script/PlayerBoard.html to compare the gym with'];
  const floor = new Function('return ' + source[1])();
  const problems = [];
  const theirs = floor.tables.map(t => [t.id, t.x, t.y, t.h || 66].join(' ')).sort();
  const ours = gym.FLOOR.map(t => t.join(' ')).sort();
  if (theirs.join() !== ours.join()) problems.push('the tables in docs/storyboard/gym.js are not where the Player board\'s table map has them (FLOOR in apps-script/PlayerBoard.html): ' + theirs.filter(t => !ours.includes(t)).concat(ours.filter(t => !theirs.includes(t))).join(', '));
  Object.keys(gym.GROUPS).forEach(id => { if (!(floor.groups[gym.GROUPS[id]] || []).includes(id)) problems.push('the gym puts Group ' + gym.GROUPS[id] + ' at table ' + id + '; the Player board does not'); });
  return problems;
}

function problems(data, gym, options) {
  const read = (options && options.read) || readFile;
  const code = (options && options.code) || appText();
  const list = floorProblems(gym, read);
  const steps = Object.fromEntries(stepsOf(data).map(step => [step.id, step]));
  const label = (id, words) => labelsIn(words).forEach(text => { if (!onScreen(text, code)) list.push(id + ': **' + text + '** is on no screen in the apps\' code (renamed? bold is for what a screen says)'); });
  stepsOf(data).forEach(step => label(step.id, stepWords(step)));
  shotsOf(data).forEach(one => {
    label(one.id, momentWords(one.shot).concat((one.shot.issues || []).map(issue => issue.text)));
    if (!one.shot.steps.length) return;
    const said = digits(one.shot.steps.map(id => stepWords(steps[id]).join(' | ')).join(' | '));
    factsIn(momentWords(one.shot)).forEach(fact => { if (!said.includes(fact)) list.push(one.id + ' says "' + fact + '"; none of its steps do (' + one.shot.steps.join(', ') + ')'); });
  });
  const apps = new Set(data.apps.groups.flatMap(group => group.apps.map(app => app.id)));
  (data.walk || []).forEach(scene => {
    const id = 'walk-' + scene.id;
    label(id, sceneWords(scene));
    scene.apps.forEach(part => { if (!apps.has(part[0])) list.push(id + ' names no app called ' + part[0]); });
    scene.steps.forEach(step => { if (!steps[step]) list.push(id + ' names no step called ' + step); });
    const said = digits(scene.steps.filter(step => steps[step]).map(step => stepWords(steps[step]).join(' | ')).join(' | '));
    factsIn(sceneWords(scene)).forEach(fact => { if (!said.includes(fact)) list.push(id + ' says "' + fact + '"; none of its steps do (' + scene.steps.join(', ') + ')'); });
  });
  return list;
}

// ----- What was last read together -----
// The code behind an entry point: the function or constant from its first line to its closing bracket, without comments
// or spacing, so only a change to what it does counts. '' when the symbol is not defined in the file by that name.
function codeOf(file, symbol, read) {
  if (!/^[A-Za-z_$][\w$]*$/.test(symbol || '')) return '';
  const lines = read(file).split('\n');
  const name = symbol.replace(/\$/g, '\\$');
  const start = lines.findIndex(line => new RegExp('^\\s*(?:async )?function ' + name + '\\b|^\\s*(?:(?:var|let|const) )?(?:[\\w.]+\\.)?' + name + '\\s*[=:](?!=)').test(line));
  if (start < 0) return '';
  const indent = /^\s*/.exec(lines[start])[0].length;
  let end = start;
  if (/[{[(,]\s*(\/\/.*)?$/.test(lines[start])) {
    end = lines.findIndex((line, i) => i > start && /^\s*[}\])]/.test(line) && /^\s*/.exec(line)[0].length <= indent);
    if (end < 0) end = start;
  }
  return lines.slice(start, end + 1).map(line => line.replace(/(^|\s)\/\/.*$/, '').replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

// The same for walk: each scene of Follow one text and its steps.
// { moments: { id: { words, <step id>: … } }, steps: { id: { '<file> <symbol>': … } } } as things are now.
function current(data, options) {
  const read = (options && options.read) || readFile;
  const steps = Object.fromEntries(stepsOf(data).map(step => [step.id, step]));
  const now = { moments: {}, walk: {}, steps: {} };
  (data.walk || []).forEach(scene => {
    const parts = now.walk['walk-' + scene.id] = { words: hash(sceneWords(scene, true)) };
    scene.steps.forEach(id => { parts[id] = hash(stepWords(steps[id])); });
  });
  shotsOf(data).forEach(one => {
    const parts = now.moments[one.id] = { words: hash(momentWords(one.shot, true)) };
    one.shot.steps.forEach(id => { parts[id] = hash(stepWords(steps[id])); });
  });
  Object.values(steps).forEach(step => {
    const parts = now.steps[step.id] = {};
    (step.tech.entry || []).forEach(entry => { const code = codeOf(entry.file, entry.symbol, read); if (code) parts[entry.file + ' ' + entry.symbol] = hash(code); });
  });
  return now;
}
const recorded = () => { try { return JSON.parse(fs.readFileSync(RECORD, 'utf8')); } catch (error) { return { moments: {}, steps: {} }; } };

// What to read again: [{ kind: 'moments' | 'steps', id, changed: [what] }]
function stale(now, was) {
  const list = [];
  ['steps', 'moments', 'walk'].forEach(kind => Object.keys(now[kind]).forEach(id => {
    const old = was[kind] || {}, before = old[id] || {};
    const changed = Object.keys(now[kind][id]).filter(part => now[kind][id][part] !== before[part]).concat(Object.keys(before).filter(part => !(part in now[kind][id])));
    if (changed.length || !old[id]) list.push({ kind, id, changed, fresh: !old[id] });
  }));
  return list;
}
function staleText(one) {
  if (one.fresh) return one.id + ' is new: read it beside ' + (one.kind === 'steps' ? 'the code it cites' : 'its steps');
  if (one.kind === 'steps') return one.id + ': the code it cites changed (' + one.changed.join(', ') + '). Is what the step says still true?';
  const steps = one.changed.filter(part => part !== 'words');
  return one.id + ': ' + (steps.length ? 'its step' + (steps.length > 1 ? 's ' : ' ') + steps.join(', ') + ' changed. Does the ' + (one.kind === 'walk' ? 'scene' : 'moment') + ' still agree?' : 'its words changed. Do its steps still agree?');
}
// Records these ids as read together. Returns the ids it does not know.
function confirm(ids, now) {
  const was = recorded();
  const unknown = ids.filter(id => !now.moments[id] && !now.steps[id] && !now.walk[id]);
  const next = { about: 'What each moment and step said, and the code each step cites, when last read together. Written by npm run guide -- --confirm <id>; never by hand.', moments: {}, walk: {}, steps: {} };
  ['moments', 'walk', 'steps'].forEach(kind => Object.keys(now[kind]).sort().forEach(id => {
    const parts = ids.includes(id) ? now[kind][id] : (was[kind] || {})[id];
    if (parts) next[kind][id] = parts;
  }));
  fs.writeFileSync(RECORD, JSON.stringify(next, null, 1) + '\n');
  return unknown;
}

module.exports = { appFiles, join, problems, current, recorded, stale, staleText, confirm, codeOf, onScreen, factsIn, momentWords, stepWords, stepsOf, shotsOf, findingsOf };
