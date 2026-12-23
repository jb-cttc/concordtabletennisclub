// Run: npm run sync:nav
// Rewrites the <nav> and <footer> in every HTML page from a single source.
// Edit NAV_LINKS or FOOTER_TEXT here, then run this script to push changes everywhere.

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

const CONTACT_HREF = 'https://docs.google.com/forms/d/e/1FAIpQLSdbpyuHfnAEMRjwcA4fM1cgb75ieaa8xzXpKImt8ljRoC1WZA/viewform';

// A small paddle marks Round Robins, the club's main event, so it stands out from the other links.
const PADDLE_ICON = '<svg class="nav-icon" width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">'
  + '<line x1="9.8" y1="10.4" x2="13.6" y2="14.6" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>'
  + '<circle cx="6" cy="7" r="5.4" fill="var(--red)"/>'
  + '<circle cx="13.8" cy="2.4" r="1.9" fill="#fff" stroke="currentColor" stroke-width="0.8"/></svg>';

// Edit this list to change navigation across the whole site.
const NAV_LINKS = [
  { href: 'index.html',        label: 'Home' },
  { href: 'firstvisit.html',   label: 'First Visit' },
  { href: 'about.html',        label: 'About' },
  { href: 'roundrobins.html',  label: 'Round Robins', icon: PADDLE_ICON },
  { href: 'leaderboard.html',  label: 'Leaderboard' },
  { href: 'halloffame.html',   label: 'Hall of Fame' },
  { href: 'membership.html',   label: 'Membership' },
  { href: 'coaching.html',     label: 'Coaching' },
  { href: 'rules.html',        label: 'Rules' },
  { href: 'pictures.html',     label: 'Pictures' },
  { href: CONTACT_HREF,        label: 'Contact', external: true },
];

const FOOTER_TEXT = 'Concord Table Tennis Club, Walnut Creek, CA. Open since 1972. A 501(c)(3) nonprofit, sanctioned by USATT.';

// "Add to Home Screen", next to the menu button on phones and tablets only (navtoggle.js shows it and does the work).
const HOME_SCREEN_BUTTON = '      <button class="home-screen" type="button" aria-label="Add CTTC to your Home Screen" title="Add to Home Screen" hidden>'
  + '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="M8 9H6.5A1.5 1.5 0 0 0 5 10.5v9A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-9A1.5 1.5 0 0 0 17.5 9H16"/>'
  + '<path d="M12 14V3"/><path d="M8.5 6.5 12 3l3.5 3.5"/></svg></button>';

// The Home Screen icon and its name (assets/site.webmanifest for Android, the apple-* tags for iPhone and iPad).
const HEAD_ICONS = '\n  <link rel="icon" href="assets/icons/icon-192.png" type="image/png">'
  + '\n  <link rel="apple-touch-icon" href="assets/icons/apple-touch-icon.png">'
  + '\n  <link rel="manifest" href="assets/site.webmanifest">'
  + '\n  <meta name="apple-mobile-web-app-title" content="CTTC">'
  + '\n  <meta name="theme-color" content="#FAF8F3">';

// The stylesheet's address, the same on every page so a visitor downloads it once. Raise the number when style.css changes
// in a way an open visitor must not miss, then run this script.
const STYLE_VERSION = '20261223b';
function withStyle(html) {
  return html.replace(/(<link rel="stylesheet" href="style\.css)[^"]*(">)/, '$1?v=' + STYLE_VERSION + '$2');
}

const NAV_HREFS = new Set(NAV_LINKS.map(function (l) { return l.href; }));

// Pages that are not in the menu themselves but belong to a section: that section's link is highlighted on them.
const NAV_SECTIONS = {
  'tonight.html': 'roundrobins.html'
};

function buildNavBlock(activeHref) {
  var links = NAV_LINKS.map(function (link) {
    var isActive = link.href === activeHref;
    var attrs = ['href="' + link.href + '"'];
    if (isActive) attrs.push('class="active"');
    if (link.external) { attrs.push('target="_blank"'); attrs.push('rel="noopener"'); }
    return '      <a ' + attrs.join(' ') + '>' + (link.icon ? link.icon + ' ' : '') + link.label + '</a>';
  });
  var toggle = '      <button class="nav-toggle" aria-label="Open navigation" aria-expanded="false">&#9776;</button>';
  return '    <nav>\n' + HOME_SCREEN_BUTTON + '\n' + toggle + '\n' + links.join('\n') + '\n    </nav>';
}

function buildFooterBlock() {
  return '<footer>\n  ' + FOOTER_TEXT + '\n</footer>\n\n<script src="navtoggle.js"></script>';
}

// Pages with no site header: the desk's own pages, Text CTTC (text.html), whose head carries its own Home Screen icon, and
// the front desk payment page (pay.html), which the desk QR code opens.
var OWN_PAGES = ['desk.html', 'cash.html', 'meeting.html', 'volunteer-admin.html', 'coach-admin.html', 'email-list.html', 'storyboard.html', 'text.html', 'pay.html'];
var htmlFiles = fs.readdirSync(ROOT).filter(function (f) { return f.endsWith('.html') && f !== 'storyboard.html'; });
var updated = 0;
var unchanged = 0;

htmlFiles.forEach(function (filename) {
  var filePath = path.join(ROOT, filename);
  var original = fs.readFileSync(filePath, 'utf8');
  if (OWN_PAGES.indexOf(filename) >= 0) {
    var restyled = withStyle(original);
    if (restyled === original) { unchanged++; return; }
    fs.writeFileSync(filePath, restyled);
    console.log('Updated:', filename, '(stylesheet only)');
    updated++;
    return;
  }

  var activeHref = NAV_HREFS.has(filename) ? filename : NAV_SECTIONS[filename] || null;
  var newNav = buildNavBlock(activeHref);
  var newFooter = buildFooterBlock();

  var result = withStyle(original)
    .replace(/(<link rel="stylesheet" href="style\.css[^"]*">(?:\s*<link rel="preconnect"[^>]*>)*)(\s*<link rel="(?:icon|apple-touch-icon|manifest)"[^>]*>|\s*<meta name="(?:apple-mobile-web-app-title|theme-color)"[^>]*>)*/, function (all, sheet) { return sheet + HEAD_ICONS; })
    .replace(/(\s*<meta property="og:image"[^>]*>)?(\s*<\/head>)/, '\n  <meta property="og:image" content="https://concordtabletennisclub.com/assets/icons/icon-512.png">$2')
    .replace(/<div class="site-title"><a href="index\.html">(?:Concord Table Tennis Club|<img[^>]*>)<\/a><\/div>/, '<div class="site-title"><a href="index.html"><img src="assets/logo-transparent.png" alt="Concord Table Tennis Club" class="site-logo"></a></div>')
    .replace(/[ \t]*<nav>[\s\S]*?<\/nav>/, newNav)
    .replace(/<footer>[\s\S]*?<\/footer>(\s*<script src="navtoggle\.js"><\/script>)?/, newFooter);

  if (result === original) {
    unchanged++;
    return;
  }

  fs.writeFileSync(filePath, result);
  console.log('Updated:', filename, activeHref ? '(active: ' + activeHref + ')' : '(no active)');
  updated++;
});

console.log('\nDone. ' + updated + ' file(s) updated, ' + unchanged + ' unchanged.');
if (updated === 0) {
  console.log('(If you expected changes, check that <nav> and <footer> tags are on their own lines.)');
}
