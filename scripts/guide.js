'use strict';

// The Club Night Guide on the command line: both of its views, one part at a time, without reading the whole of it.
//
//   npm run guide                       the parts, steps and moments, by id
//   npm run guide -- <id>               a step, moment, app, part or known issue, with what the other view says about it
//   npm run guide -- <file>             the steps that cite a file
//   npm run guide -- <words>            everything that mentions them
//   npm run guide -- --stale            what changed since it was last read together
//   npm run guide -- --confirm <id> …   you have read these beside what they describe, and they are true
//
// The content is docs/storyboard/ (README.md there); how the two views are kept the same is scripts/lib/guide-sync.js.

const { content } = require('./build-storyboard');
const sync = require('./lib/guide-sync');

const args = process.argv.slice(2);
const list = (items, dash) => (items || []).filter(Boolean).map(item => (dash === undefined ? '- ' : dash) + item).join('\n');
const block = (title, items) => ((items || []).length ? '\n' + title + '\n' + list(items) : '');

function stepText(step, data) {
  const tech = step.tech;
  return [
    '# ' + step.id + ': ' + step.title, step.who + ' · ' + step.when, '', step.summary, step.subtext ? '\nUnderneath: ' + step.subtext : '',
    block('Worth knowing', step.caveats),
    block('When it goes differently', (step.exceptions || []).map(x => '[' + x.status + '] ' + x.when + ' → ' + x.happens + ' Do: ' + x.handling)),
    block('Must stay true', tech.invariants), block('No test covers', tech.untested),
    block('Code', (tech.entry || []).map(e => e.file + ':' + e.line + ' ' + (e.symbol || '') + ' ' + (e.note || ''))),
    block('Reads', tech.reads), block('Writes', tech.writes), block('Tests', (tech.tests || []).map(t => t.file + (t.case ? ' (' + t.case + ')' : ''))),
    '\nTry it: ' + (tech.simulate || 'not recorded'),
    block('In the gym', step.moments.map(id => id + ': ' + sync.shotsOf(data).find(one => one.id === id).shot.title))
  ].filter(part => part !== '').join('\n');
}
function momentText(one, data) {
  const shot = one.shot;
  const steps = Object.fromEntries(sync.stepsOf(data).map(step => [step.id, step]));
  return [
    '# ' + one.id + ': ' + shot.title, one.anchor.name + ' · ' + shot.time, '', shot.text, shot.why ? '\nWhy: ' + shot.why : '',
    block('In the picture', shot.pins.map(pin => pin.name + ': ' + pin.text)),
    block('How it connects', (shot.flow || []).map(part => part[0] + ': ' + part[1])),
    block('Known issues', (shot.issues || []).map(issue => issue.id + ': ' + issue.text)),
    block('What its steps say', shot.steps.map(id => id + ': ' + steps[id].title + ' (' + steps[id].who + ', ' + steps[id].when + ')\n  ' + steps[id].summary))
  ].filter(part => part !== '').join('\n');
}
function appText(app, data) {
  return ['# ' + app.id + ': ' + app.name, app.what, app.covers.length ? 'Stands for: ' + app.covers.join(', ') : '',
    block('Its part in the night', sync.shotsOf(data).flatMap(one => (one.shot.flow || []).filter(part => part[0] === app.id).map(part => one.id + ' (' + one.shot.time + '): ' + part[1]))),
    block('What passes to and from it', data.map.links.filter(link => link[5].includes(app.id)).map(link => link[0] + ' → ' + link[1] + ': ' + link[2] + ' If it stops: ' + link[4]))
  ].filter(part => part !== '').join('\n');
}
const findingText = f => ['# ' + f.id + ' (' + f.severity + '): ' + f.title, f.detail, '\nTo close it: ' + f.suggest, 'Confirmed: ' + f.confirmed, block('In the gym', Object.keys(f.moments).map(id => id + ': ' + f.moments[id]))].filter(Boolean).join('\n');

function index(data) {
  return ['The Club Night Guide. npm run guide -- <id, file or words> shows one part.', '\n# Steps',
    ...data.phases.map(phase => phase.phase + ': ' + phase.title + '\n' + list(phase.steps.map(step => step.id + ': ' + step.title), '  ')), '\n# Moments in the gym',
    ...data.moments.map(anchor => anchor.id + ': ' + anchor.name + '\n' + list(anchor.shots.map(shot => anchor.id + '-' + shot.id + ' (' + shot.time + '): ' + shot.title), '  ')), '\n# Apps',
    data.apps.groups.flatMap(group => group.apps.map(app => app.id)).join(', '), '\n# Known issues', list(sync.findingsOf(data).map(f => f.id + ' (' + f.severity + '): ' + f.title), '')].join('\n');
}
function find(query, data) {
  const steps = sync.stepsOf(data), shots = sync.shotsOf(data);
  const step = steps.find(s => s.id === query), shot = shots.find(s => s.id === query);
  const app = data.apps.groups.flatMap(group => group.apps).find(a => a.id === query);
  const phase = data.phases.find(p => p.phase === query), finding = sync.findingsOf(data).find(f => f.id === query);
  const found = [step && stepText(step, data), shot && momentText(shot, data), finding && findingText(finding), app && appText(app, data),
    phase && '# ' + phase.phase + ': ' + phase.title + '\n' + phase.intro + '\n\n' + list(phase.steps.map(s => s.id + ': ' + s.title + '\n  ' + s.summary))].filter(Boolean);
  if (found.length) return found.join('\n\n');
  const has = value => JSON.stringify(value).toLowerCase().includes(query.toLowerCase());
  const scene = data.walk.find(s => 'walk-' + s.id === query);
  if (scene) return '# ' + query + ' (Follow one text, ' + scene.time + '): ' + scene.title + '\n' + scene.text + '\n\nSteps: ' + scene.steps.join(', ');
  const lines = [...steps.filter(has).map(s => 'step ' + s.id + ': ' + s.title), ...shots.filter(one => has(one.shot)).map(one => 'moment ' + one.id + ': ' + one.shot.title),
    ...data.walk.filter(has).map(s => 'scene walk-' + s.id + ' of Follow one text: ' + s.title),
    ...sync.findingsOf(data).filter(has).map(f => 'known issue ' + f.id + ': ' + f.title), ...data.map.links.filter(has).map(link => 'connection ' + link[0] + ' → ' + link[1] + ': ' + link[2])];
  return lines.length ? lines.join('\n') : 'Nothing in the guide mentions "' + query + '".';
}

function main() {
  const data = content();
  const now = sync.current(data);
  if (args[0] === '--confirm') {
    const ids = args.slice(1);
    if (!ids.length) { console.error('Name what you read: npm run guide -- --confirm <step or moment id> …'); process.exit(1); }
    const unknown = sync.confirm(ids, now);
    if (unknown.length) { console.error('No step or moment called ' + unknown.join(', ')); process.exit(1); }
    console.log('Recorded as read together: ' + ids.join(', '));
  }
  if (args[0] === '--confirm' || args[0] === '--stale') {
    const left = sync.stale(now, sync.recorded());
    console.log(left.length ? 'Still to read together:\n' + list(left.map(sync.staleText)) : 'Every moment, step and the code behind them have been read together.');
    return;
  }
  console.log(args.length ? find(args.join(' '), data) : index(data));
}
try { main(); } catch (error) { if (!/^(Storyboard|The two views)/.test(error.message)) throw error; console.error(error.message); process.exit(1); }
