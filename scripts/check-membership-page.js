'use strict';

// The Membership page's Cash flow button opens the framed desk page that only the club's Google account can see.
// (Volunteer signups live on the home page: scripts/check-volunteer-signups.js.)

const assert = require('node:assert/strict');
const site = require('./lib/site-build');

const html = site.read('membership.html');

const cash = /<a id="cash-launch"[^>]*>/.exec(html);
assert.ok(cash, 'the Cash flow button is on the page');
assert.match(cash[0], /href="cash\.html"/, 'Cash flow opens the framed page, never the raw Google address');
assert.doesNotMatch(html, /script\.google\.com/, 'the desk address lives in cash.html only');

// The executive committee's meeting app: a locked button like Cash flow, opening the framed page (meeting-app/,
// checked with that app).
const meeting = /<a id="meeting-launch"[^>]*>([\s\S]*?)<\/a>/.exec(html);
assert.ok(meeting, 'the Executive Committee Meeting button is on the page');
assert.match(meeting[0], /class="organizer-launch" href="meeting\.html" target="_blank" rel="noopener" title="Club Google account sign-in required"/);
// Every locked button on the site is the same: the shared style, a lock, a new tab, and the sign-in note.
let locked = 0;
for (const page of ['index.html', 'coaching.html', 'membership.html', 'roundrobins.html']) {
  for (const link of require('./lib/site-build').read(page).match(/<a\b[^>]*>\s*<span aria-hidden="true">&#128274;/g) || []) {
    locked += 1;
    assert.match(link, /class="organizer-launch" href="[\w-]+\.html" target="_blank" rel="noopener" title="Club Google account sign-in required"/, page + ': locked buttons match');
  }
}
assert.equal(locked, 6);
assert.match(meeting[1], /&#128274;[\s\S]*Executive Committee Meeting/, 'locked, like the other club-account buttons');
assert.match(html, /href="index\.html">Home<\/a> page to see which nights need help/, 'volunteers are pointed to the home page');

const offer = /<section class="notice offer"[\s\S]*?<\/section>/.exec(html);
const at = (text) => { const i = html.indexOf(text); assert.ok(i >= 0, `the page has ${text}`); return i; };
assert.ok(offer, 'the board\'s 2027 offer is on the page');
assert.match(offer[0], /<h2 id="offer-heading">Special Offer: 2027 Membership<\/h2>/);
assert.equal((offer[0].match(/<li>/g) || []).length, 2, 'two bullets: the rest of 2026 free, and the t-shirt');
assert.match(offer[0], /rest of 2026 free/);
assert.ok(at(offer[0]) < at('<h2>How to join</h2>') && at('<h2>How to join</h2>') < at('<h2>2027 Pricing</h2>'), 'offer, then how to join, then pricing');

// Until the year turns, the 2026 October rate shows struck through with the offer, and hides itself from January 1.
const was = /<tr class="price-was" data-until="2027-01-01">[\s\S]*?<\/tr>/.exec(html);
assert.ok(was, 'the struck 2026 row is in the pricing table');
assert.match(was[0], /<s>October 2026<\/s>[\s\S]*<s>\$15<\/s>[\s\S]*Free with a 2027 membership/);
assert.match(html, /<p class="price-note" data-until="2027-01-01">[^\n]*rest of 2026 is free/, 'the note explains the deal');
assert.match(html, /querySelectorAll\('\[data-until\]'\)/, 'the page hides data-until items after their date');

const FORM = 'assets/forms/2027-cttc-membership-form.pdf';
const links = html.match(/<a href="[^"]*\.pdf"[^>]*>[^<]*<\/a>/g) || [];
assert.ok(links.length >= 2 && links.every((a) => a.includes(`href="${FORM}"`) && a.includes('2027 membership form')), 'every form link downloads the 2027 form');
assert.ok(offer[0].includes(`href="${FORM}"`), 'the offer links the 2027 form');
assert.doesNotMatch(html, /2026 (membership form|pricing)|cttc-memberships/i, 'nothing offers the 2026 form or pricing');
const pdf = site.read(FORM, null);
assert.equal(pdf.subarray(0, 5).toString(), '%PDF-', 'the 2027 form is a PDF in the repository');

console.log('Membership page checks passed');
