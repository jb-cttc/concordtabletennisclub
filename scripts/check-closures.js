'use strict';

// data/closures.json is the one list of gym closures: the home page draws its list and calendar from it, and the volunteer
// sign-up app (staffing-app/) reads it so a closed night asks for no volunteers.

const assert = require('node:assert/strict');
const site = require('./lib/site-build');
const { JSDOM } = require('jsdom');

const data = JSON.parse(site.read('data/closures.json'));

assert.equal(data.months, undefined, 'the calendar works out its own months; a typed list would go stale');
assert.ok(Array.isArray(data.notices));
data.notices.forEach(notice => {
  assert.equal(typeof notice.when, 'string');
  assert.equal(typeof notice.text, 'string');
  assert.ok(notice.when && notice.text);
});
Object.keys(data.days).forEach(day => {
  assert.match(day, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(day + 'T12:00:00Z').toISOString().slice(0, 10), day, day + ' is a real date');
  assert.ok(['full', 'partial', 'holiday'].includes(data.days[day]), day + ': full, partial or holiday');
});

// The home page draws both from the file; nothing about closures is written into the page itself.
const html = site.read('index.html');
assert.match(html, /<ul id="closure-list"><\/ul>/, 'the list comes from data/closures.json');
assert.doesNotMatch(html, /"20\d\d-\d\d-\d\d":\s*"(full|partial|holiday)"/, 'no closure dates in the page');
const block = /\n  \/\/ Closures come from data\/closures\.json[\s\S]*?\.catch\(function \(\) \{\}\);\n/.exec(html);
assert.ok(block, 'the closures script was found');
const body = /<body>([\s\S]*)<\/body>/.exec(html)[1].replace(/<script[\s\S]*?<\/script>/g, '');
const dom = new JSDOM('<!doctype html><body>' + body + '</body>', { runScripts: 'outside-only' });
// The current month and the next two, Pacific time: a fixed clock on December 7, 2026, and the turn of a year.
dom.window.eval(block[0].replace(/\n  function drawClosures[\s\S]*$/, '\nwindow.calendarMonths = calendarMonths;'));
assert.deepEqual([...dom.window.calendarMonths(new Date('2026-12-07T18:00:00Z'))], ['2026-12', '2027-01', '2027-02']);
assert.deepEqual([...dom.window.calendarMonths(new Date('2026-11-01T06:30:00Z'))], ['2026-10', '2026-11', '2026-12'], 'still October 31 in Concord');
assert.deepEqual([...dom.window.calendarMonths(new Date('2027-11-15T18:00:00Z'))], ['2027-11', '2027-12', '2028-01']);
const months = [...dom.window.calendarMonths(new Date())];
let fetched = '';
dom.window.fetch = url => { fetched = url; return Promise.resolve({ json: () => Promise.resolve(data) }); };
dom.window.eval(block[0]);
setImmediate(() => {
  const doc = dom.window.document;
  assert.equal(fetched, 'data/closures.json');
  const items = [...doc.querySelectorAll('#closure-list li')];
  assert.equal(items.length, data.notices.length);
  assert.equal(items[0].querySelector('strong').textContent, data.notices[0].when);
  assert.equal(doc.querySelectorAll('.cal-month').length, 3);
  const closed = doc.querySelectorAll('.cal-day.cal-full').length;
  const shown = Object.keys(data.days).filter(day => data.days[day] === 'full' && months.includes(day.slice(0, 7))).length;
  assert.equal(closed, shown, 'every closed day in the months shown is marked');
  console.log('Closures checks passed');
});
