// Run: npm run build:storyboard        (writes storyboard.html and docs/storyboard/night.json)
//      npm run build:storyboard -- --advance   (first moves every file:line reference to HEAD's code, then builds)
//      npm run check:storyboard        (in npm test: both files match their source, every cited file exists)
//
// The storyboard (on the site, the Club Night Guide): a night at the club step by step, from volunteers and texts through the desk and
// the projector to results, with a technical layer under each step. Its content is docs/storyboard/night-club.js and
// night-desk.js, its page docs/storyboard/template.html, and
// its pictures docs/storyboard/pictures.js and .css (the Moments and the Exploded view: moments.js, apps.js, gym.js, moments-view.js, exploded.js and .css), in the colours and icons of apps-script/DeskTheme.html. The site page is storyboard.html (linked from About); the
// same content as plain JSON, for agents, is docs/storyboard/night.json. See docs/storyboard/README.md.

'use strict';

const fs = require('fs');
const path = require('path');

const sync = require('./lib/guide-sync');
const code = require('./lib/guide-code');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'docs', 'storyboard');
const PAGE = path.join(ROOT, 'storyboard.html');
const JSON_FILE = path.join(DIR, 'night.json');
const ORDER = ['staff', 'text', 'coach', 'open', 'signin', 'print', 'board', 'finish', 'save', 'ops'];
const SHORT = { open: 'Opening', signin: 'Sign-in', print: 'Printing', board: 'Projector', finish: 'Results', save: 'Reliability', ops: 'Operations' };

function content() {
  const load = name => { const file = path.join(DIR, name); delete require.cache[file]; return require(file); };
  const desk = load('night-desk.js');
  const club = load('night-club.js');
  const all = club.phases.concat(desk.phases);
  const phases = ORDER.map(id => {
    const phase = all.find(p => p.phase === id);
    if (!phase) throw new Error('Storyboard: no part named ' + id);
    return Object.assign({ short: SHORT[id] }, phase);
  });
  if (all.length !== ORDER.length) throw new Error('Storyboard: a part is missing from ORDER in scripts/build-storyboard.js');
  const meta = Object.assign({}, desk.meta, {
    intro: 'A night at the club, from the volunteers who sign up days ahead to open and close, the players who text in and the coaches who book tables, through the round robin desk and the projector, to results on the site: what each person does, what the screen shows, what can go wrong, and how the tools behind it work.'
  });
  const moments = load('moments.js');
  const apps = load('apps.js');
  const gym = load('gym.js');
  checkMoments(moments, gym, phases, apps);
  // The page reads the numbers itself, afresh; here they only have to fit what usage.js says about them.
  const activity = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'activity.json'), 'utf8'));
  checkUsage(load('usage.js')(activity), activity, apps, gym);
  const data = { meta, map: club.map, moments, apps, code: code.measure(apps), phases };
  // Follow one text: checked with the rest, but not part of the data the page and night.json carry (the page has journey.js).
  Object.defineProperty(data, 'walk', { value: load('journey.js')(gym).scenes });
  const problems = sync.join(data).concat(sync.problems(data, gym));
  if (problems.length) throw new Error('The two views of the guide, or the guide and the apps, disagree:\n- ' + problems.join('\n- '));
  return data;
}

// The Moments view names steps, and things and places in the drawings of the gym: each must exist.
// Nothing may be left out either: every step has a time, every app a part in one, and every page of the site and every
// Apps Script project is one of the apps or in the list of what the pictures leave out.
function checkMoments(moments, gym, phases, apps) {
  const steps = new Set(phases.flatMap(p => p.steps.map(s => s.id)));
  const problems = [];
  const appList = apps.groups.flatMap(group => group.apps);
  const appIds = new Set(appList.map(app => app.id));
  const usedApps = new Set(moments.flatMap(a => a.shots.flatMap(s => (s.flow || []).map(link => link[0]))));
  // The Exploded view: every app's line ends at a place in each picture it names, and only where it has a part.
  const plays = {};
  moments.forEach(a => a.shots.forEach(s => (s.flow || []).forEach(link => (plays[link[0]] = plays[link[0]] || new Set()).add(a.id))));
  appList.forEach(app => {
    const at = Object.entries(app.at || {});
    if (!at.length) problems.push('app ' + app.id + ' has no place in the Exploded view (at, in apps.js)');
    at.forEach(([id, spot]) => {
      if (!(plays[app.id] || new Set()).has(id)) problems.push('app ' + app.id + ' points into ' + id + ', where no time gives it a part');
      else if (!gym.draw(id).spots[spot]) problems.push('app ' + app.id + ' points at ' + spot + ', which is not in the ' + id + ' picture');
    });
    if (!app.code || (!app.code.length && !app.note)) problems.push('app ' + app.id + ' needs its code, or a note saying why it has none (apps.js)');
  });
  const usedSteps = new Set(moments.flatMap(a => a.shots.flatMap(s => s.steps)));
  const covered = new Set(appList.concat(apps.outside).flatMap(app => app.covers));
  appIds.forEach(id => { if (!usedApps.has(id)) problems.push('app ' + id + ' has no part in any time'); });
  steps.forEach(id => { if (!usedSteps.has(id)) problems.push('step ' + id + ' has no time in the pictures'); });
  fs.readdirSync(ROOT).forEach(name => {
    const project = fs.existsSync(path.join(ROOT, name, 'appsscript.json'));
    if ((project || (/\.html$/.test(name) && !['404.html', 'storyboard.html'].includes(name))) && !covered.has(name)) problems.push(name + ' is not in docs/storyboard/apps.js: add it to an app, or to what the pictures leave out');
  });
  covered.forEach(name => { if (!fs.existsSync(path.join(ROOT, name))) problems.push('apps.js covers ' + name + ', which does not exist'); });
  const order = ['before', 'arrive', 'now', 'after'];
  moments.forEach(anchor => {
    anchor.shots.slice(1).forEach((shot, i, list) => { if (i && order.indexOf(shot.part) < order.indexOf(list[i - 1].part)) problems.push(anchor.id + '-' + shot.id + ': its part comes before the one above it'); });
    const scene = gym.draw(anchor.id);
    const tags = new Set(scene.items.flatMap(item => item.tags));
    const shots = anchor.shots.map(shot => shot.id);
    if (new Set(shots).size !== shots.length || shots[0] !== 'all') problems.push(anchor.id + ': times need their own ids, the whole gym (all) first');
    anchor.shots.forEach(shot => {
      const need = (kind, names, known) => names.forEach(name => { if (name && !known.has(name)) problems.push(anchor.id + '-' + shot.id + ': no ' + kind + ' named ' + name); });
      need('step', shot.steps, steps);
      need('thing in the picture', [...(shot.light || []), ...(shot.cam || []), shot.gold], tags);
      need('place in the picture', [...shot.pins.map(pin => pin.at), ...(shot.bubbles || []).map(b => b[0]), ...(shot.path || []).flat(), shot.ghost, (shot.away || {}).as], new Set(Object.keys(scene.spots)));
      need('app', (shot.flow || []).map(link => link[0]), appIds);
      need('time', shot.pins.map(pin => pin.go), new Set(shots));
      if (shot.jump) need('time', [shot.jump.slice(0, 2).join('-')], new Set(moments.flatMap(a => a.shots.map(s => a.id + '-' + s.id))));
    });
  });
  if (problems.length) throw new Error('Storyboard, Moments view:\n- ' + problems.join('\n- '));
}

// The numbers on the Exploded view (usage.js, from stats.json): every app has them or says it has none, and the walk that
// follows one text only stops at apps and places that exist.
function checkUsage(usage, activity, apps, gym) {
  const ids = apps.groups.flatMap(group => group.apps).map(app => app.id), spots = gym.draw('play').spots, problems = [];
  ids.forEach(id => { const use = usage.apps[id]; if (!use || ![1, 2, 3].includes(use.size) || !(use.words || use.gap)) problems.push('app ' + id + ' needs its size, and its number or what is not counted'); });
  const places = new Set(ids.concat(apps.outside.map((one, i) => 'outside' + i))), used = new Set();
  Object.entries(usage.measures).forEach(([id, m]) => {
    if (m.group && !places.has(m.app)) problems.push('measure ' + id + ' belongs to ' + m.app + ', which is not an app');
    [].concat(m.of).flat().filter(name => typeof name === 'string').forEach(name => used.add(name));
  });
  Object.keys(activity.week).forEach(name => { if (!used.has(name) && name !== 'zelle') problems.push('data/activity.json counts ' + name + ', which usage.js never shows'); });
  Object.keys(usage.apps).forEach(id => { if (!ids.includes(id)) problems.push(id + ' is not an app'); });
  if (usage.outside.length !== apps.outside.length) problems.push('outside must match the list in apps.js');
  if (/undefined|NaN|null/.test(JSON.stringify([usage.apps, usage.outside]))) problems.push('a number is missing: npm run build:activity');
  if (problems.length) throw new Error('Storyboard, usage.js:\n- ' + problems.join('\n- '));
}

// The desk's own colours, font and icons, from apps-script/DeskTheme.html, plus three icons only the guide needs. The colours
// are set again on each picture (.shot), so the pictures keep them when the page is dark. Only icons in use are sent.
function theme(used) {
  const source = fs.readFileSync(path.join(ROOT, 'apps-script', 'DeskTheme.html'), 'utf8');
  const root = /:root \{\n([\s\S]*?)\n\}/.exec(source);
  if (!root) throw new Error('Storyboard: no :root block in apps-script/DeskTheme.html');
  const lines = root[1].split('\n').filter(line => /^\s*--/.test(line));
  const icon = /^\s*--i-([\w]+):/;
  const names = lines.map(line => (icon.exec(line) || [])[1]).filter(Boolean);
  const own = {
    home: "%3Cpath d='M3 11l9-8 9 8v10h-6v-6H9v6H3z'/%3E",
    link: "%3Ccircle cx='5' cy='6' r='2.5'/%3E%3Ccircle cx='19' cy='12' r='2.5'/%3E%3Ccircle cx='7' cy='19' r='2.5'/%3E%3Cpath d='M7.4 7l9.2 4M16.8 13.2L9 17.8'/%3E",
    code: "%3Cpath d='M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14'/%3E"
  };
  const draw = shapes => "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E" + shapes + '%3C/svg%3E")';
  const wanted = name => new RegExp("--i-" + name + "\\b|['\"]" + name + "['\"]").test(used);
  const unknown = [...used.matchAll(/\bic\('([a-z]+)'\)|btn\('([a-z]+)'/g)].map(m => m[1] || m[2]).filter(name => !names.includes(name) && !own[name]);
  if (unknown.length) throw new Error('Storyboard: no such icon in apps-script/DeskTheme.html: ' + unknown.join(', '));
  return ':root, .shot {\n' + lines.filter(line => !icon.test(line)).join('\n') + '\n}\n:root {\n' +
    lines.filter(line => icon.test(line) && wanted(icon.exec(line)[1])).join('\n') + '\n' +
    Object.keys(own).filter(name => !names.includes(name)).map(name => '  --i-' + name + ': ' + draw(own[name]) + ';').join('\n') + '\n}';
}

// The template is written for a page host that adds the document around it; the site page carries its own.
function page(data) {
  const read = file => fs.readFileSync(path.join(DIR, file), 'utf8');
  const pictures = read('pictures.js');
  const template = read('template.html').replace('/*PICTURES*/', () => pictures.trim()).replace('/*PICTURES_CSS*/', () => read('pictures.css').trim())
    .replace('/*MOMENTS_CSS*/', () => read('moments.css').trim() + '\n' + read('exploded.css').trim() + '\n' + read('trends.css').trim() + '\n' + read('journey.css').trim()).replace('/*GYM*/', () => read('gym.js').trim()).replace('/*MOMENTS_VIEW*/', () => read('usage.js').replace('module.exports = function nightUsage', 'function nightUsage').trim() + '\n' + read('trends.js').trim() + '\n' + read('journey.js').replace(/\nif \(typeof module[^\n]*/, '').trim() + '\n' + read('journey-view.js').trim() + '\n' + read('exploded.js').trim() + '\n' + read('moments-view.js').trim())
    .replace('/*THEME*/', () => theme(read('template.html') + pictures + read('pictures.css') + read('moments-view.js') + read('exploded.js') + read('journey.js')));
  const split = template.indexOf('</style>') + '</style>'.length;
  const head = template.slice(0, split);
  const body = template.slice(split).replace('/*DATA*/', () => JSON.stringify(data).replace(/</g, '\\u003c'));
  return '<!DOCTYPE html>\n<!-- Built by scripts/build-storyboard.js from docs/storyboard/: edit those, then npm run build:storyboard. -->\n' +
    '<html lang="en">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' +
    '<meta name="description" content="How a club night at the Concord Table Tennis Club runs, step by step, and the tools behind it.">\n' +
    '<link rel="icon" href="assets/icons/icon-192.png" type="image/png">\n' +
    '<style>body { margin: 0; } [hidden] { display: none !important; } img { max-width: 100%; }</style>\n' +
    head + '\n</head>\n<body>\n' + body + '\n</body>\n</html>\n';
}

// Every repository file the storyboard cites must exist (lines are pinned to meta.commit, so they need not move).
function citedFiles(data) {
  const text = JSON.stringify(data);
  const files = new Set();
  text.replace(/((?:apps-script|scripts|docs|data|staffing-app|coaching-app|turnout-app|subscribe-app|\.github)\/[\w./-]+\.(?:html|json|cjs|js|md|yml))(?![\w])|\b((?:index|about|tonight|text|firstvisit|coaching|desk)\.html|turnout\.js|README\.md|AGENTS\.md|package\.json)\b/g, (all, a, b) => { files.add(a || b); return all; });
  return [...files].filter(file => !/YYYY/.test(file) && !fs.existsSync(path.join(ROOT, file)));
}

// --advance [commit]: moves every file:line reference in the content from meta.commit to the commit (HEAD by default),
// following git's diff, and sets meta.commit to it. References to lines that changed are moved to where the change is
// and listed: re-read those in the code and fix the step by hand.
function advance(target) {
  const { execFileSync } = require('child_process');
  const git = args => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const files = ['night-desk.js', 'night-club.js'].map(name => path.join(DIR, name));
  const from = /commit: '([0-9a-f]{40})'/.exec(fs.readFileSync(files[0], 'utf8'))[1];
  const to = git(['rev-parse', target || 'HEAD']).trim();
  const maps = {};
  const review = [];
  // For one file: old line -> { line, changed } from the -U0 hunks between the two commits.
  const mapper = file => {
    if (maps[file]) return maps[file];
    const exists = git(['ls-tree', '--name-only', to, '--', file]).trim();
    const hunks = exists ? git(['diff', '-U0', from, to, '--', file]).split('\n').filter(l => l.startsWith('@@')).map(l => {
      const m = /@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l);
      return { a: +m[1], b: m[2] === undefined ? 1 : +m[2], c: +m[3], d: m[4] === undefined ? 1 : +m[4] };
    }) : [];
    maps[file] = line => {
      if (!exists) return { line, changed: 'file no longer exists' };
      let shift = 0;
      for (const h of hunks) {
        const start = h.b === 0 ? h.a + 1 : h.a;
        if (line < start) break;
        if (h.b > 0 && line < h.a + h.b) return { line: Math.max(1, h.c), changed: 'line changed' };
        // The first old line after the hunk lands on the first new line after it. A pure insertion (-a,0) comes after
        // old line a; a pure deletion (+c,0) leaves new line c before the gap.
        shift = (h.d === 0 ? h.c + 1 : h.c + h.d) - (h.b === 0 ? h.a + 1 : h.a + h.b);
      }
      return { line: line + shift, changed: '' };
    };
    return maps[file];
  };
  let moved = 0;
  files.forEach(source => {
    let text = fs.readFileSync(source, 'utf8');
    const consts = {};
    text.replace(/\b([A-Z][A-Z0-9]{0,4}) = '([\w./-]+\.(?:html|json|cjs|js|md|yml))'/g, (all, name, file) => { consts[name] = file; return all; });
    const move = (file, line, end) => {
      const map = mapper(file);
      const a = map(+line);
      const b = end ? map(+end) : null;
      if (a.changed || (b && b.changed)) review.push(file + ':' + line + (end ? '-' + end : '') + ' -> ' + a.line + ' (' + (a.changed || b.changed) + ')');
      if (a.line !== +line || (b && b.line !== +end)) moved += 1;
      return a.line + (b ? '-' + b.line : '');
    };
    // E(I, 1103, ...) and E('apps-script/Code.js', 146, ...)
    text = text.replace(/\bE\((?:([A-Z][A-Z0-9]{0,4})|'([\w./-]+)'), (\d+)\b/g, (all, name, literal, line) => {
      const file = name ? consts[name] : literal;
      return file ? all.replace(new RegExp(line + '$'), move(file, line)) : all;
    });
    // I + ':958'
    text = text.replace(/\b([A-Z][A-Z0-9]{0,4}) \+ ':(\d+)(?:-(\d+))?'/g, (all, name, line, end) => consts[name] ? name + " + ':" + move(consts[name], line, end) + "'" : all);
    // 'apps-script/Index.html:568' anywhere in a string
    text = text.replace(/([\w./-]+\.(?:html|json|cjs|js|md|yml)):(\d+)(?:-(\d+))?/g, (all, file, line, end) => fs.existsSync(path.join(ROOT, file)) || consts[file] ? file + ':' + move(file, line, end) : all);
    text = text.replace(/commit: '[0-9a-f]{40}'/, "commit: '" + to + "'");
    fs.writeFileSync(source, text);
  });
  console.log('Moved ' + moved + ' references from ' + from.slice(0, 7) + ' to ' + to.slice(0, 7) + '.');
  if (review.length) console.log('Re-read these (their lines changed), then fix the step by hand:\n  ' + review.join('\n  '));
}

module.exports = { content };

function main() {
  if (process.argv.includes('--advance')) {
    const at = process.argv.indexOf('--advance');
    const target = process.argv[at + 1] && !process.argv[at + 1].startsWith('--') ? process.argv[at + 1] : '';
    advance(target);
  }

  const data = content();
  // The Exploded view shows how long each file is. A build measures again; the check lets files grow a little first.
  let grown = '';
  if (process.argv.includes('--check')) {
    let built = null;
    try { built = JSON.parse(fs.readFileSync(JSON_FILE, 'utf8')).code; } catch (error) { /* reported below as out of date */ }
    grown = code.drift(data.code, built);
    if (!grown) data.code = built;
  }
  const html = page(data);
  const json = JSON.stringify(data, null, 1) + '\n';
  const missing = citedFiles(data);
  const steps = data.phases.reduce((n, p) => n + p.steps.length, 0);
  const findings = data.phases.reduce((n, p) => n + p.findings.length, 0);

  if (process.argv.includes('--check')) {
    const problems = [];
    if (grown) problems.push('the Exploded view shows the code as it was (' + grown + '): run npm run build:storyboard');
    if (missing.length) problems.push('cited files that do not exist: ' + missing.join(', '));
    if (!fs.existsSync(PAGE) || fs.readFileSync(PAGE, 'utf8') !== html) problems.push('storyboard.html is out of date: run npm run build:storyboard');
    if (!fs.existsSync(JSON_FILE) || fs.readFileSync(JSON_FILE, 'utf8') !== json) problems.push('docs/storyboard/night.json is out of date: run npm run build:storyboard');
    data.phases.forEach(p => p.steps.forEach(s => {
      if (!s.id || !s.title || !s.summary || !s.tech) problems.push('step ' + (s.id || '?') + ' is missing id, title, summary or tech');
    }));
    // Each entry point names a function or constant: it must be on the cited line at meta.commit (skipped where git
    // cannot show that commit, as in a shallow clone).
    const { execFileSync } = require('child_process');
    const shown = {};
    const at = (file) => {
      if (!(file in shown)) {
        try { shown[file] = execFileSync('git', ['show', data.meta.commit + ':' + file], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).split('\n'); } catch (error) { shown[file] = null; }
      }
      return shown[file];
    };
    data.phases.forEach(p => p.steps.forEach(s => (s.tech.entry || []).forEach(e => {
      if (!e.line || !/^[A-Za-z_$][\w$]*$/.test(e.symbol || '')) return;
      const lines = at(e.file);
      if (lines && !(lines[e.line - 1] || '').includes(e.symbol)) problems.push(s.id + ': ' + e.symbol + ' is not on ' + e.file + ':' + e.line + ' at ' + data.meta.commit.slice(0, 7) + ' (npm run build:storyboard -- --advance, then fix by hand)');
    })));
    sync.stale(sync.current(data), sync.recorded()).forEach(one => problems.push(sync.staleText(one) + ' Read them together (npm run guide -- ' + one.id + '), fix what is no longer true, then npm run guide -- --confirm ' + one.id));
    if (problems.length) { console.error('Storyboard check failed:\n- ' + problems.join('\n- ')); process.exit(1); }
    console.log('Storyboard checks passed: ' + data.phases.length + ' parts, ' + steps + ' steps, ' + findings + ' findings, every cited file exists');
  } else {
    if (missing.length) console.warn('Warning: cited files that do not exist: ' + missing.join(', '));
    fs.writeFileSync(PAGE, html);
    fs.writeFileSync(JSON_FILE, json);
    console.log('Built storyboard.html (' + Math.round(html.length / 1024) + ' KB) and docs/storyboard/night.json: ' + data.phases.length + ' parts, ' + steps + ' steps, ' + findings + ' findings');
  }
}
if (require.main === module) {
  try { main(); } catch (error) { if (!/^(Storyboard|The two views)/.test(error.message)) throw error; console.error(error.message); process.exit(1); }
}
