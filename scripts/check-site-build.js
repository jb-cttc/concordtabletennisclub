'use strict';

// The website as deployed (_site, scripts/lib/site-build.js) is complete: every file a published page asks for is
// published too. That covers its scripts, styles, images, icons and links to other pages, the files its scripts fetch
// from data/ and assets/, the icons its Home Screen manifests name, and the images style.css uses. A file the deploy
// leaves out fails here, naming the page that needs it (pay.js was once left out, and the live pay page showed no
// options).

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const site = require('./lib/site-build');

const root = site.dir();
const published = dir => fs.readdirSync(path.join(root, dir), { withFileTypes: true })
  .flatMap(entry => entry.isDirectory() ? published(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
const pages = published('').filter(file => file.endsWith('.html'));
assert.ok(pages.includes('index.html') && pages.includes('pay.html'), 'the deploy publishes the site pages');

const missing = [];
// A local address (no scheme, not just #), relative to the file that names it, without its ?query or #part.
function need(from, address) {
  if (!address || /^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(address) || /[{}+$]/.test(address)) return;
  const clean = decodeURI(address.split(/[?#]/)[0]);
  if (!clean) return;
  let file = path.normalize(path.join(clean.startsWith('/') ? '' : path.dirname(from), clean));
  if (clean.endsWith('/')) file = path.join(file, 'index.html');
  if (!site.has(file)) missing.push(from + ' needs ' + file);
}

pages.forEach(page => {
  const html = site.read(page);
  // Scripts, styles, images, icons, manifests and links (src, href, poster; every srcset candidate).
  for (const match of html.matchAll(/\s(?:src|href|poster)="([^"]*)"/g)) need(page, match[1]);
  for (const match of html.matchAll(/\ssrcset="([^"]*)"/g)) match[1].split(',').forEach(part => need(page, part.trim().split(/\s+/)[0]));
});

// What scripts fetch, in a page or a published script: a data/ or assets/ file named whole (not built from parts).
published('').filter(file => /\.(html|js)$/.test(file)).forEach(file => {
  for (const match of site.read(file).matchAll(/["'`]((?:data|assets)\/[\w./-]+\.\w+)["'`]/g)) need('', match[1]);
});

// Home Screen manifests name their icons relative to themselves.
published('assets').filter(file => file.endsWith('.webmanifest')).forEach(file => {
  (JSON.parse(site.read(file)).icons || []).forEach(icon => need(file, icon.src));
});

// Images the stylesheet uses.
for (const match of site.read('style.css').matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) need('style.css', match[1]);

assert.deepEqual([...new Set(missing)], [], 'every file the published site asks for is published (' + site.WORKFLOW + ')');

// ---- It stays light and consistent ----

// One stylesheet address on every page, so a visitor downloads it once (STYLE_VERSION in scripts/sync-nav.js).
const sheets = new Set(pages.flatMap(page => [...site.read(page).matchAll(/href="(style\.css[^"]*)"/g)].map(match => match[1])));
assert.equal(sheets.size, 1, 'every page names the same stylesheet address; run npm run sync:nav (' + [...sheets].join(', ') + ')');

// Pictures and icons a page loads: photos are shown under 300 pixels wide, so none needs to be large.
const HEAVY = 150 * 1024;
const heavy = new Set();
pages.forEach(page => {
  for (const match of site.read(page).matchAll(/<(?:img|link rel="icon")[^>]*\s(?:src|href)="(assets\/[^"?]+)"/g)) {
    if (site.has(match[1]) && fs.statSync(path.join(root, match[1])).size > HEAVY) heavy.add(match[1]);
  }
});
assert.deepEqual([...heavy], [], 'no picture or tab icon over 150 KB');

// Every page in the menu says what it is about, for search results and shared links.
[...site.read('index.html').match(/<nav>[\s\S]*?<\/nav>/)[0].matchAll(/href="([\w-]+\.html)"/g)].forEach(match => {
  assert.match(site.read(match[1]), /<meta name="description" content="[^"]{40,}">/, match[1] + ' has a description');
});

// The data files are published without spaces and say the same as the repository's; the home page's results are the
// newest round robin's.
fs.readdirSync(path.join(__dirname, '..', 'data')).filter(name => name.endsWith('.json')).forEach(name => {
  const text = site.read('data/' + name);
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', name), 'utf8'));
  assert.ok(text === JSON.stringify(data), name + ' is published compact, with the same data');
});
const { buildLatestResults } = require('./build-latest-results');
assert.deepEqual(JSON.parse(site.read('data/latest-round-robin.json')), buildLatestResults(),
  'data/latest-round-robin.json is out of date; run npm run build:latest-results');

console.log('Site build: ' + pages.length + ' pages; everything they ask for is published, one stylesheet address, no heavy pictures, compact data.');
