'use strict';

// The code behind the Club Night Guide's Exploded view: every source file of the club, on the app it belongs to
// (`code` in docs/storyboard/apps.js), with its length. Used by scripts/build-storyboard.js; tested by
// scripts/check-guide-sync.js. A new file needs no entry: it goes to the app that owns its folder.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const DIRS = ['', '.github/workflows', 'apps-script', 'coaching-app', 'staffing-app', 'turnout-app', 'subscribe-app', 'meeting-app', 'meeting-mailer', 'scripts', 'scripts/lib', 'docs/storyboard'];
const SOURCE = /\.(js|cjs|html|css|py|yml)$/;
const BUILT = ['storyboard.html']; // written by the build, from docs/storyboard/
// A file named check-… tests the others, except these two, which look at the world rather than at the code.
const isCheck = file => /(^|\/)check-/.test(file) && !/check-(usatt-coaches|data)\.js$/.test(file);

const sources = () => DIRS.flatMap(dir => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .filter(entry => entry.isFile() && SOURCE.test(entry.name)).map(entry => (dir ? dir + '/' : '') + entry.name)).filter(file => !BUILT.includes(file));
const length = file => fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n').length - 1;

// The app or outside entry a file belongs to: the one with the longest matching name.
function owner(file, list) {
  let best = null, size = -1;
  list.forEach(one => (one.code || []).forEach(name => {
    const fits = name === '*' ? 0 : name === file || (name.endsWith('/') && file.startsWith(name)) ? name.length : -1;
    if (fits > size) { best = one; size = fits; }
  }));
  return best;
}

// { apps: [per app, in the order of apps.js], outside: [...] }, each { files: [[file, lines], longest first], checks: [files, lines] }.
function measure(apps, files, lines) {
  const inside = apps.groups.flatMap(group => group.apps);
  const list = inside.concat(apps.outside);
  const found = new Map(list.map(one => [one, { files: [], checks: [0, 0] }]));
  (files || sources()).forEach(file => {
    const part = found.get(owner(file, list)), n = (lines || length)(file);
    if (isCheck(file)) { part.checks[0] += 1; part.checks[1] += n; } else part.files.push([file, n]);
  });
  list.forEach(one => found.get(one).files.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)));
  return { apps: Object.fromEntries(inside.map(app => [app.id, found.get(app)])), outside: apps.outside.map(one => found.get(one)) };
}

// What is no longer as built, in words, or '' when it is near enough: the same files, none more than a fifth (and 60
// lines) longer or shorter. So an ordinary edit to an app does not ask for the guide to be built again.
function drift(now, built) {
  if (!built || !built.apps) return 'never measured';
  const flat = code => { const all = new Map(); Object.entries(code.apps).concat(code.outside.map((part, i) => ['outside ' + i, part])).forEach(([id, part]) => part.files.forEach(([file, n]) => all.set(file, [id, n]))); return all; };
  const a = flat(built), b = flat(now);
  for (const [file, [id, n]] of b) {
    if (!a.has(file)) return file + ' is new';
    const [was, m] = a.get(file);
    if (was !== id) return file + ' moved to ' + id;
    if (Math.abs(n - m) > Math.max(60, m * 0.2)) return file + ' went from ' + m + ' to ' + n + ' lines';
  }
  for (const file of a.keys()) if (!b.has(file)) return file + ' is gone';
  return '';
}

module.exports = { sources, measure, drift, owner, isCheck };
