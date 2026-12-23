// The guide's pictures: a step's `screen` in night-club.js or night-desk.js, drawn to look like the real page with
// made-up names. scripts/build-storyboard.js puts this file into storyboard.html; the styles are pictures.css.
//
// screen: { kind, highlight: [ids], status, note, view }. kind is the page: desk, phone (the desk on one), board (the
// projector), sheet, devices, site, email, calendar, tonight, booking, sms. highlight names the parts outlined in
// orange. view picks which side of a page to show, and more: [screens] adds pictures below the first:
//   board: wall (default), carousel, spot, map, notices, rules, logo.   site: results (default), pay, coaches, volunteers.
/* global window */
window.nightPictures = (function () {
  'use strict';
  var NAMES = ['Ana Reyes', 'Ben Okafor', 'Chloe Tran', 'Dev Malhotra', 'Elif Kaya', 'Finn Carter', 'Gia Rossi', 'Hugo Lind', 'Iris Holt', 'Jonas Keane', 'Kira Frost', 'Leo Pryce'];
  var LOGO = '<img src="assets/logo-transparent.png" alt="">';
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function ic(name) { return '<i class="ic" style="--i:var(--i-' + name + ')"></i>'; }
  function name(i) { return NAMES[i % NAMES.length]; }
  function times(n, fn) { var out = ''; for (var i = 0; i < n; i += 1) out += fn(i); return out; }
  function btn(icon, words, cls) { return '<span class="k-btn ' + (cls || '') + '">' + (icon ? ic(icon) : '') + words + '</span>'; }
  var RR = '<span class="k-btn">🏓 RR</span>', OPEN = '<span class="k-btn">🤝 Open</span>';

  // One picture's helper: on('id') marks a part for dimming, and for the outline when the step is about it.
  function marker(s) {
    var hl = Array.isArray(s.highlight) ? s.highlight : [];
    var on = function (id) { return ' dim' + (hl.indexOf(id) >= 0 ? ' hl' : ''); };
    on.is = function () { return [].slice.call(arguments).some(function (id) { return hl.indexOf(id) >= 0; }); };
    on.any = hl.length ? ' has-hl' : '';
    return on;
  }

  // ---------- The desk ----------
  function section(on, id, icon, title, body) {
    return '<div class="dk-sec' + on(id) + '"><h6>' + ic(icon) + title + '<i class="ic info' + (id === 'directory' && on.is('help') ? ' hl' : '') + '" style="--i:var(--i-info)"></i></h6>' + body + '</div>';
  }
  function person(who, sub, right) { return '<div class="dk-person"><span class="grow nowrap"><b>' + who + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</span>' + right + '</div>'; }
  function side(on) {
    var parts = {
      directory: function (n) { return section(on, 'directory', 'users', 'Player directory', '<div class="dk-field">' + ic('search') + 'Search players</div>' + times(n, function (i) { return person(name(i + 5), 'RR ' + (1690 - i * 55) + ' · EQ ' + (1690 - i * 55), i === 1 ? '<span class="in">In RR</span>' : RR + OPEN); })); },
      'add-player': function () { return section(on, 'add-player', 'userplus', 'Add a player', '<div class="row"><span class="dk-field grow">Full name</span><span class="dk-field">Rating</span>' + btn('userplus', 'Add') + '</div>'); },
      voice: function (n) { return section(on, 'voice', 'message', 'Voice signups', '<div class="row">' + btn('users', 'Add all ✓ (4)') + '</div>' + times(n, function (i) { return person(name(i + 2) + ' <span class="k-pill ' + (i === 2 ? 'warn">?' : 'ok">✓') + '</span>', i === 2 ? 'Is RR on tonight?' : 'I’ll join CTTC’s RR today', '<span class="k-btn">🏓 RR</span>'); })); },
      volunteers: function (n) { return section(on, 'volunteers', 'heart', 'Tonight’s volunteers', times(n, function (i) { return person(name(i + 6) + (i === 0 ? ' <span style="color:var(--gold)">★</span>' : ''), ['Desk organizer', 'Front desk', 'Table/barrier setup', 'Lock-up'][i], RR + OPEN); })); },
      clover: function () { return section(on, 'clover', 'card', 'Clover card payments', '<div class="dk-pay"><b class="amt">$10</b> <small>VISA ••4021 · 7:03 PM</small><br><span class="hint">Likely Dev Malhotra: marked Credit at 7:03 PM</span></div><div class="row">' + btn('check', 'Match', 'solid') + '<span class="grow"></span>' + btn('eyeoff', 'Not a desk fee') + '</div>'); },
      venmo: function () { return section(on, 'clover', 'phonepay', 'Venmo payments', '<div class="dk-pay"><b class="amt">$10</b> <small>from Gia Rossi · 7:08 PM</small><br><span class="hint">Venmo ✓ by itself</span></div>'); },
      zeffy: function () { return section(on, 'zeffy', 'ticket', 'Zeffy play passes', person('Hugo Lind', '', '<span class="in">In RR</span>') + person('Kira Frost', '', RR)); }
    };
    var lead = on.is('clover', 'zeffy') ? ['clover', 'venmo', 'zeffy'] : on.is('voice') ? ['add-player', 'voice', 'volunteers'] : on.is('volunteers') ? ['voice', 'volunteers'] : on.is('add-player') ? ['directory', 'add-player', 'voice'] : ['directory', 'add-player', 'voice'];
    var rows = { directory: on.is('add-player') ? 2 : 4, voice: on.is('voice') ? 4 : on.is('volunteers') ? 1 : 2, volunteers: on.is('volunteers') ? 4 : 2 };
    return '<div class="dk-side">' + lead.map(function (id) { return parts[id](rows[id] || 0); }).join('') + '</div>';
  }
  function group(n, on, opts) {
    var late = opts.late && n === 2;
    var gift = opts.free;
    return '<div class="dk-group' + (n === 2 && on.is('group-row') ? '' : ' dim') + '"><h6>Group ' + n + (late ? ' <span class="upd">Updated</span>' : '') + '<span>' + (late ? 7 : 6) + ' players</span></h6><ul>' + times(opts.rows || 6, function (i) {
      var hot = n === 2 && i === (late ? 2 : 1);
      var paid = !hot && (i + n) % 3 !== 1;
      var how = ['Credit ✓', 'Venmo ✓', 'Cash ✓', 'Zeffy ✓'][(i + n) % 4];
      return '<li class="' + (hot ? on('group-row') : 'dim') + '"><span class="grow nowrap"><b>' + name(n * 5 + i) + '</b> ' + (late && hot ? '<span class="k-tag late">Late add</span>' : i === 4 ? '<span class="k-tag first">1st</span>' : '<span class="k-tag' + (i % 2 ? '' : ' m') + '">' + (i % 2 ? 'V' : 'M') + '</span>') + ' <small>' + (2010 - n * 260 - i * 22) + '</small></span>' +
        (gift ? '<span class="k-btn ok">🎄 Free!</span>' : paid ? '<span class="k-btn ok">' + how + '</span>' : btn('dollar', 'Payment')) + '<span class="mv">' + ic('up') + ic('down') + ic('close') + '</span></li>';
    }) + '</ul></div>';
  }
  function balls(v) { return '<span class="balls">' + [0, 1, 2, 3].map(function (g) { return '<i class="' + (g === 0 ? 'zero ' : '') + (g > 0 && g <= v ? 'on' : '') + '">' + g + '</i>'; }).join('') + '</span>'; }
  function match(a, b, x, y) {
    var won = '<span class="won">Winner ✓</span>';
    return '<div class="dk-match"><b>' + a + (x > y ? won : '') + '</b><span class="row">' + balls(x) + '<span>–</span>' + balls(y) + '</span><b>' + (y > x ? won + ' ' : '') + b + '</b></div>';
  }
  function scores(on, done, short, g) {
    var table = done ? [['5-0', '15-3', '1724 (+18)'], ['4-1', '13-6', '1688 (+9)'], ['3-2', '10-8', '1650 (+2)'], ['2-3', '8-11', '1597 (−6)']]
      : [['3-0', '9-2', '1719 (+13)'], ['2-1', '8-5', '1684 (+5)'], ['2-1', '7-5', '1652 (+4)'], ['1-2', '5-7', '1599 (−4)']];
    g = g || 1;
    return '<div class="dk-score' + on('scoring') + '"><h6>Group ' + g + '<span class="k-pill ok">' + (done ? '✓ 15 / 15' : '9 / 15') + ' complete</span></h6><table><tr><th>Player</th><th>W-L</th><th>Games</th>' + (short ? '' : '<th>Rating</th>') + '</tr>' + table.map(function (r, i) { return '<tr class="' + (i === 0 ? 'win' : '') + '"><td>' + (i === 0 ? '🏆 ' : '') + name(g * 5 - 5 + i) + '</td><td>' + r[0] + '</td><td>' + r[1] + '</td>' + (short ? '' : '<td>' + r[2] + '</td>') + '</tr>'; }).join('') + '</table>' +
      (short ? '' : match(name(0), name(5), 3, 1) + match(name(1), name(4), 3, 2) + match(name(2), name(3), 2, 3) + match(name(0), name(4), done ? 3 : 0, 0)) + '</div>';
  }
  function deskTop(on, phone) {
    return '<div class="dk-top"><span class="row grow">' + LOGO + '<span><strong>CTTC Desk</strong>' + (phone ? '' : '<small>Concord Table Tennis Club</small>') + '</span>' + (phone ? '' : '<span class="dk-mode">/exec</span>') + '</span>' +
      (phone ? '<span class="dk-ghost">' + ic('message') + '</span>' : '<span class="date' + on('header-date') + '"><span>Session date</span><b>11/09/2026 &nbsp;' + ic('calendar') + '</b></span><span class="dk-ghost">' + ic('refresh') + 'Reload</span><span class="dk-ghost">' + ic('message') + 'Request a change</span>') +
      '<span class="dk-ghost' + on('help') + '">?</span></div>';
  }
  function statusBar(on, s, words) {
    var text = s.status || words;
    var warn = /unsaved copy|this device only|older version|unavailable/i.test(text);
    return '<div class="dk-status' + (warn ? ' warn' : '') + on('status-bar') + '">' + ic(warn ? 'alert' : 'done') + '<span class="nowrap">' + esc(text) + '</span></div>';
  }
  function desk(s) {
    var on = marker(s);
    var final = on.is('publish-panel') || /finalized|corrected/i.test(s.status || '');
    var scoring = on.is('scoring', 'finalize-button', 'correct-button', 'publish-panel');
    var late = on.is('print-labels');
    var draft = on.is('draft-notice');
    var fresh = /^No session/.test(s.status || '');
    var print = !scoring && !late && !fresh;
    var head = '<div class="dk-head dim' + (on.is('finalize-button', 'save-button', 'correct-button') ? ' hl-in' : '') + '"><div class="grow"><h5>Monday, November 9 <span class="k-pill">Tonight</span></h5></div><p>' + (final ? 'Status: finalized' : fresh ? 'New unsaved session' : 'Status: active · revision 12') + ' · ratings current through Nov 7</p>' +
      '<span class="' + on('save-button').trim() + '">' + btn('cloud', 'Save to Sheets', final ? 'off' : '') + '</span>' +
      '<span class="' + on('finalize-button').trim() + '">' + (final && !on.is('finalize-button') ? btn('lock', 'Finalized') : btn('flag', 'Finalize RR Results', scoring && !on.is('scoring') ? 'solid' : 'off')) + '</span>' +
      (on.is('correct-button') ? '<span class="dim hl">' + btn('pencil', 'Correct a result') + '</span>' : '') + btn('more', '') + '</div>';
    var tools = '<div class="dk-tools' + on('toolbar') + '"><label class="' + on('event-switch').trim() + '">Event<span class="k-seg"><i class="on">' + ic('rr') + 'Round robin</i><i>' + ic('bracket') + 'Equalizer</i></span></label>' +
      '<label class="' + on('group-size').trim() + '">Players per group<span class="row"><span class="k-seg"><i>5</i><i class="on">6</i><i>7</i></span>' + btn('sort', 'Rebuild by rating') + '</span></label>' +
      '<label>Print and gym screen<span class="row"><span class="' + on('print-button').trim() + '">' + btn('printer', 'Print RR Sheets', print ? 'solid' : fresh ? 'off' : '') + '</span><span class="' + on('board-button').trim() + '">' + btn('monitor', 'Player board') + '</span><span class="' + on('projector-button').trim() + '">' + btn('sliders', 'Projector Controls') + '</span></span></label></div>';
    var openPlay = '<div class="dk-open' + on('open-play') + '"><h6>🤝 Open Play / Coaching <span class="k-pill">4</span></h6><ul class="dk-list">' +
      [['Coach Lee', 'Coach Lee lessons 7:00 PM, 8:00 PM', 'Credit ✓'], ['Iris Holt', 'Lesson with Coach Lee 7:00 PM', 'Payment'], ['Leo Pryce', 'Lesson with Coach Lee 8:00 PM', 'Cash ✓'], ['Jonas Keane', 'Rating 1420', 'Venmo ✓']].map(function (r, i) {
        return '<li><span class="grow"><b>' + r[0] + '</b><small>' + r[1] + '</small></span>' + (r[2] === 'Payment' ? btn('dollar', 'Payment') : '<span class="k-btn ok">' + r[2] + '</span>') + (i < 3 ? '<span class="k-pill ok">Confirmed</span>' : ic('close')) + '</li>';
      }).join('') + '</ul></div>';
    var groups = '<p class="dk-promo" style="margin:0"><b>18 players in 3 groups · 6 / 6 / 6</b> &nbsp; Promotions from Monday, November 2 (2 eligible).</p><div class="' + (on.is('groups') ? 'dk-groups dim hl' : 'dk-groups') + '">' + group(1, on, { late: late, rows: late ? 5 : 6 }) + group(2, on, { late: late || /late add/i.test(s.status || ''), rows: late ? 5 : 6 }) + '</div>';
    var main = head +
      (on.is('publish-panel') ? '<div class="dk-publish dim hl">' + ic('clock') + '<span class="grow"><b>Publishing to the club site in 1:42</b><small>Reopen the session (lock button) to cancel and make changes, or publish right now.</small></span>' + btn('send', 'Publish now', 'solid') + '</div>' : '') +
      (scoring ? scores(on, !on.is('scoring')) : on.is('open-play') ? tools + openPlay :
        tools + (late ? '<div class="dk-labels dim hl"><span><b>Print labels: 1 late add · 1 updated group.</b> Sheets printed at 7:12 PM.</span><span class="row">' + btn('check', 'Clear labels') + btn('undo', 'Undo the print') + '</span></div>' : '') +
        (fresh ? '<div class="dk-open dim" style="display:grid;place-items:center;gap:.5em;padding:3em 1em;border-style:dashed;box-shadow:none"><i class="ic" style="--i:var(--i-userplus);width:2.6em;height:2.6em;color:#8ea6cc"></i><b>No players on this roster.</b><small>Search the directory and add today’s participants.</small></div>' : groups));
    return '<div class="shot' + on.any + '">' + deskTop(on) + statusBar(on, s, 'Session loaded. Changes are stored in Google Sheets.') +
      (draft ? '<div class="dk-note dim hl"><span>This device has an unsaved copy that differs from Google Sheets. Google Sheets: 14 players, 0 scores. This device: 18 players, 0 scores.</span><span class="row">' + btn('undo', 'Recover draft') + btn('download', 'Download copy') + btn('trash', 'Discard draft') + '</span></div>' : '') +
      '<div class="dk-body">' + side(on) + '<div class="dk-main">' + main + '</div></div>' +
      (on.is('help') ? '<div class="dk-tip" style="left:21em;top:15em"><b>Player directory</b>Everyone the club knows. RR adds a player to tonight’s round robin; Open adds them to Open Play / Coaching.</div>' : '') +
      (on.is('tab-cover') ? '<div class="dk-cover"><strong>The desk is open in another tab on this device.</strong>' + btn('', 'Use the desk here', 'solid') + '</div>' : '') + '</div>';
  }
  function phone(s) {
    var on = marker(s);
    var one = function (tab, body) {
      return '<div class="p-dev">' + deskTop(on, true) + statusBar(on, s, 'Session loaded. Changes are stored in Google Sheets.') + '<div class="p-tabs' + on('phone-tabs') + '">' + [['users', 'Check-in'], ['rr', 'Groups'], ['bracket', 'Scores']].map(function (t) { return '<span class="' + (t[1] === tab ? 'on' : '') + '">' + ic(t[0]) + t[1] + '</span>'; }).join('') + '</div><div class="p-pane">' + body + '</div></div>';
    };
    return '<div class="shot p-shot' + on.any + '">' + one('Groups', group(1, on, { rows: 6 }) + group(2, on, { rows: 6 })) + one('Scores', scores(on, true, true) + match(name(0), name(5), 3, 1).replace('class="', 'class="dk-open ') + scores(on, true, true, 2)) + '</div>';
  }

  // ---------- The projector ----------
  var STANDING = ['5–0', '4–1', '3–2', '2–3', '1–4', '0–5'], SO_FAR = ['3–0', '2–1', '2–1', '1–2', '1–2', '0–3'];
  function box(paid) { return paid ? '<i class="b-box y">' + ic('check') + '</i>' : '<i class="b-box"></i>'; }
  function panel(g, live, big, extra) {
    return '<div class="b-panel' + (big ? ' big' : '') + (extra || '') + '"><h6>Group ' + g + '<small>' + (live ? (g < 3 ? '15 of 15 played' : '9 of 15 played') : (2010 - g * 120) + '–' + (1940 - g * 120)) + '</small><span>' + (live ? (g < 3 ? 'Decided' : 'Round 4 of 5') : '6 players') + '</span></h6>' + times(6, function (i) {
      return '<div class="b-row' + (live && i === 0 && g < 3 ? ' win' : '') + '"><span>' + (i + 1) + '</span><b>' + name(g * 5 + i) + '</b><span>' + (live ? (g < 3 ? STANDING : SO_FAR)[i] : 2010 - g * 120 - i * 14) + '</span>' + (live ? '' : box((g + i) % 3)) + '</div>';
    }) + '</div>';
  }
  function crossTable(g, big) {
    return '<div class="b-panel' + (big ? ' big' : '') + '"><h6>Group ' + g + '<small>9 of 15 played</small><span>Round 4 of 5</span></h6>' + times(6, function (i) {
      return '<div class="b-row" style="font-size:.72em;padding-right:0"><span>' + (i + 1) + '</span><b>' + name(g * 5 + i) + '</b>' + times(6, function (j) { var played = (i + j) % 5 < 3; return '<span class="b-cell ' + (i === j ? 'x' : played ? 'f' : '') + '">' + (i === j || !played ? '' : i < j ? '3–1' : '1–3') + '</span>'; }) + '</div>';
    }) + '</div>';
  }
  // The gym floor as the board draws it after printing (PlayerBoard.html, FLOOR): group 3's two tables lit.
  function floor() {
    var col = [[60, ['Open', 'Open', '3', '2', '1']], [160, ['4', '4', '3', '2', '1']], [260, ['5', '5', '6', '6', 'Open']]];
    return '<div class="b-floor"><svg viewBox="0 0 390 250"><rect x="40" y="16" width="330" height="206" rx="3" fill="#fff" stroke="#14213a" stroke-width="2.5"/>' +
      col.map(function (c, k) { return c[1].map(function (t, i) { var hot = t === '3', open = t === 'Open'; return '<g><rect x="' + c[0] + '" y="' + (28 + i * 32 + k * -2) + '" width="84" height="25" rx="4" fill="' + (hot ? '#f3c14b' : open ? '#fff' : '#a4acba') + '" stroke="' + (hot ? '#e0a21b' : open ? '#c2ccdb' : 'none') + '" stroke-width="' + (hot ? 3 : 1) + '"' + (open ? ' stroke-dasharray="4 3"' : '') + '/><text x="' + (c[0] + 42) + '" y="' + (46 + i * 32 + k * -2) + '" text-anchor="middle" font-size="' + (open ? 11 : 16) + '" font-weight="700" fill="' + (hot ? '#14213a' : open ? '#c2ccdb' : '#fff') + '">' + t + '</text></g>'; }).join(''); }).join('') +
      '<path d="M152 120V206H190" fill="none" stroke="#e0a21b" stroke-width="3" stroke-dasharray="1 6" stroke-linecap="round"/><rect x="192" y="196" width="70" height="18" rx="3" fill="#fff" stroke="#e0a21b" stroke-width="1.6"/><text x="227" y="209" text-anchor="middle" font-size="10.5" font-weight="700" fill="#14213a">RR sheets</text>' +
      '<text x="18" y="130" font-size="10" fill="#8793a7" transform="rotate(-90 18 130)" text-anchor="middle">Storage · Restrooms</text><text x="74" y="11" font-size="10" fill="#8793a7">Enter</text><text x="205" y="240" text-anchor="middle" font-size="10" fill="#8793a7">Sign in · Seating / bleachers</text></svg></div>';
  }
  function board(s) {
    var on = marker(s);
    var view = s.view || 'wall';
    if (view === 'logo') return '<div class="shot b-logo">' + LOGO + '<span class="fire"></span></div>';
    var live = /score|print|live|decid|result/i.test(s.status || '') || view === 'rules';
    var stage = view === 'rules' ? '<span class="row' + on('stage-pill') + '"><span class="b-stage rule">All tables open</span><span class="b-stage rule">Best of 3</span></span>' :
      '<span class="b-stage' + (live ? '' : ' in') + on('stage-pill') + '">' + (live ? 'Sheets printed · live scores' : 'Signing in · groups can still change') + '</span>';
    var main = view === 'carousel' ? '<div class="b-main two' + on('panels') + '">' + (live ? crossTable(1, true) + crossTable(2, true) : panel(1, live, true) + panel(2, live, true)) + '</div>'
      : view === 'spot' ? '<div class="b-main spot' + on('panels') + '">' + panel(1, live, true) + '<div class="b-panel"><h6>Find your group<small>A–L</small><span>36 players</span></h6>' + times(11, function (i) { return '<div class="b-row"><b>' + name(i) + '</b><span class="k-tag" style="background:var(--brand);color:#fff">' + (1 + (i * 5) % 6) + '</span>' + box(i % 3) + '</div>'; }) + '</div></div>'
      : view === 'map' ? '<div class="b-main map' + on('panels') + '">' + panel(3, false, true) + '<div class="b-panel big"><h6>Group 3 plays here<span>the tables marked 3</span></h6>' + floor() + '</div></div>'
      : view === 'notices' ? '<div class="b-main two' + on('panels') + '"><div class="b-panel big"><h6>Club notices</h6><div class="b-says"><div><b>🎄 This Friday: free play for everyone!</b><small>Merry Christmas from CTTC</small></div><div><b>Next Friday: open on the holiday</b><small>Fri, Jan 1 · regular hours</small></div><div class="plain"><b>Holiday round robin on Monday</b><small>Sign in by 7:15 PM</small></div></div></div>' +
        '<div class="b-panel big"><h6>Gym calendar<span>from the club website</span></h6><div class="b-cal">' + ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(function (d) { return '<b>' + d + '</b>'; }).join('') + times(2, function () { return '<span></span>'; }) + times(31, function (i) { var d = i + 1, w = (i + 2) % 7, club = w === 1 || w === 3 || w === 5 || w === 6; return '<span class="' + (d === 7 || d === 9 ? 'r' : d === 25 ? 'g' : club ? 'o' : '') + (d === 23 ? ' t' : '') + '">' + (d === 25 ? '🎄' : d) + '</span>'; }) + '</div></div></div>'
      : '<div class="b-main wall' + on('panels') + '">' + times(6, function (g) { return panel(g + 1, live); }) + '</div>';
    return '<div class="shot b-shot' + on.any + '"><div class="b-top' + on('top-bar') + '"><span class="b-id"><span class="b-ball"></span><span><strong>Round Robin</strong><small>' + (view === 'rules' ? '' : 'CONCORD TABLE TENNIS CLUB · ' + (view === 'notices' ? 'WED, DEC 23' : 'MONDAY, NOV 9')) + '</small></span></span>' + stage +
      '<span class="b-count"><b>' + (live ? 62 : 36) + '</b><small>' + (live ? 'OF 90<br>MATCHES PLAYED' : 'PLAYERS<br>SIGNED IN') + '</small><b style="font-size:.95em">' + (view === 'rules' ? '9:26' : live ? '8:14' : '6:55') + '</b></span></div>' + main +
      '<div class="b-foot' + on('footer') + '"><span>' + (live ? '<b style="color:var(--brand)">JUST NOW</b> &nbsp;Group ' + (view === 'carousel' ? 5 : 2) + ' decided: <b>' + name(view === 'carousel' ? 25 : 10) + '</b> wins the group' : 'Watching the desk…') + '</span><span class="key"><span>' + box(true) + 'payment recorded</span><span>🏆 won their group last time</span><span><span style="color:var(--brand)">▲</span> moved up</span></span></div>' +
      (on.is('strip') ? '<div class="b-strip dim hl">Layout<span class="k-seg"><i>Carousel</i><i class="on">Wall</i><i>Spotlight + names</i></span>Look<span class="k-seg"><i class="on">Desk</i><i>Dark</i></span><span>☑ Follow the main desk</span><span class="grow"></span><span>Table map</span><span>Logo show</span>' + btn('', 'Full screen', 'solid') + '</div>' : '') +
      (on.is('notice') ? '<div class="b-notice dim hl">' + esc(s.status || 'Not connected to the desk. Click Player board on the desk to reconnect.') + '</div>' : '') +
      (on.is('chooser') ? '<div class="b-ask"><div class="hl"><strong>What is this screen for?</strong>' + btn('monitor', 'Show the main laptop’s desk', 'solid') + btn('laptop', 'This laptop runs the desk') + '</div></div>' : '') + '</div>';
  }

  // ---------- Paper, machines ----------
  function sheet(s) {
    var on = marker(s);
    return '<div class="shot s-shot' + on.any + '"><div class="s-paper"><div class="s-col' + on('register') + '"><h6>Mon, Nov 9 <span>Table # 1</span></h6><div class="s-reg">' + times(6, function (i) { return '<div><b>' + name(i) + '</b><span>[' + (1690 - i * 55) + '] (41/22) (9/4)</span></div>'; }) + '</div></div><div class="s-col' + on('schedule') + '"><h6>Match Schedules/Results <span>Adj.</span></h6>' +
      [[0, 5], [1, 4], [2, 3], [0, 4], [3, 5], [1, 2], [0, 3], [2, 4], [1, 5], [0, 2], [3, 4], [2, 5]].map(function (p) { return '<div class="s-m"><span><b>' + name(p[0]) + '</b><b>' + name(p[1]) + '</b></span><i><u></u><span></span></i><em>8/8</em></div>'; }).join('') + '</div></div></div>';
  }
  function devices(s) {
    var on = marker(s);
    function node(id, icon, title, sub, core) { return '<div class="v-node' + (core ? ' core' : '') + on(id) + '">' + ic(icon) + '<strong>' + title + '</strong><small>' + sub + '</small></div>'; }
    return '<div class="shot v-shot' + on.any + '"><div class="v-grid"><svg class="v-svg" viewBox="0 0 300 200" preserveAspectRatio="none"><line x1="89" y1="46" x2="105" y2="46"/><line x1="195" y1="46" x2="211" y2="46"/><line x1="107" y1="95" x2="86" y2="106"/><line x1="150" y1="95" x2="150" y2="105"/><line x1="195" y1="153" x2="211" y2="153"/></svg>' +
      node('main-desk', 'laptop', 'Main desk laptop', 'the desk page, /exec') + node('google', 'cloud', 'Google', 'Apps Script + the Sheet', true) + node('projector', 'monitor', 'Projector laptop', 'desk tab + Player board window') +
      node('phone', 'phonepay', 'Officer’s phone', 'a second desk') + node('site', 'home', 'Club site', 'results, ratings, /desk') + node('github', 'code', 'GitHub', 'code, publishing workflow') + '</div></div>';
  }

  // ---------- The club site and its apps ----------
  function win(address, body, any) { return '<div class="shot w-shot' + (any || '') + '"><div class="w-win"><div class="w-bar"><i></i><i></i><i></i><span>' + address + '</span></div>' + body + '</div></div>'; }
  function admin(title, sub, body) { return '<div class="shot"><div class="dk-top"><span class="row grow"><span style="font-size:1.4em">🔒</span><span><strong>' + title + '</strong><small>' + sub + '</small></span></span></div><div class="w-page" style="padding:1.1em 1.2em;gap:.8em;font-size:1.36em">' + body + '</div></div>'; }
  function site(s) {
    if (s.view === 'pay') return win('concordtabletennisclub.com/pay.html', '<div class="w-page big"><h6>Pay for tonight</h6><p><b>Who’s playing?</b></p><div class="w-opt on"><b>Member</b><b>$10</b></div><div class="w-opt"><span>Visitor</span><span>$15</span></div><p class="mut">Venmo · Zelle at the desk</p><div class="w-opt" style="display:grid;gap:.5em;justify-content:stretch"><span><b class="k-pill warn">PILOT</b> <b>Pay ahead by card</b></span><span class="dk-field">Ana Reyes</span><span class="mut">Ana Reyes · Member · round robin Mon, Nov 9</span></div><span class="w-green">Pay $10 by card</span></div>');
    if (s.view === 'volunteers') return admin('Volunteer Admin', 'Club account only', '<div class="row" style="font-size:.7em">' + btn('calendar', 'Schedule', 'solid') + btn('users', 'Training &amp; access') + '<span class="grow"></span>' + btn('', 'Changes to submit (1)') + '</div><div class="a-cards">' + [['Mon, Nov 9', 1], ['Wed, Nov 11', 0], ['Fri, Nov 13', 0], ['Sat, Nov 14', 1]].map(function (n, k) {
      return '<div class="a-card' + (n[1] ? ' ok' : '') + '"><small>CONTACT: ' + name(k + 4).split(' ')[0].toUpperCase() + '</small><b>' + n[0] + '</b><span class="k-pill ' + (n[1] ? 'ok">Fully staffed' : 'warn">Needs people') + '</span>' + ['Desk organizer', 'Money collector', 'Table/barrier setup', 'Lock-up'].map(function (p, i) { return '<span>' + p + '</span>' + (n[1] || i % 2 === k % 2 ? '<span class="who">' + name(k * 3 + i) + '<span style="color:var(--ok)">✓</span></span>' : '<span class="gap">needed · add</span>'); }).join('') + '</div>';
    }).join('') + '</div>');
    if (s.view === 'cash') return admin('Cash flow', 'Club account only', '<div class="a-tiles"><div><b>$245</b>collected</div><div><b>$90</b>cash</div><div><b>$85</b>card</div><div><b>$70</b>Venmo</div><div><b>3</b>Zeffy passes, $0</div></div>' +
      '<div class="a-book hl"><span class="row"><b class="grow">Cash count at close</b><span class="k-pill ok">Matches the expected cash</span></span><span>Expected $90.00 &nbsp; Counted $90.00 &nbsp; Difference $0.00</span></div>');
    if (s.view === 'coaches') return admin('Coach Admin', 'Concord Table Tennis Club', '<b style="font-size:.95em">Coaching control center</b><div class="a-tiles"><div><b>2</b>waiting on coaches</div><div><b>1</b>waiting on students</div><div class="bad"><b>1</b>stuck</div><div><b>9</b>upcoming lessons</div><div><b>84</b>emails left today</div></div>' +
      '<div class="a-book" style="border-left:.35em solid var(--bad)"><span class="row"><b class="grow">Fri 7:00 PM · Iris Holt with Coach Lee</b><span class="k-pill warn">! Stuck</span></span><span>✓ asked &nbsp; ● waiting on the coach &nbsp; ○ confirmed &nbsp; ○ played</span><span class="row">' + btn('bell', 'Remind the coach now') + btn('check', 'Accept for the coach') + btn('close', 'Decline for the coach') + '</span></div>' +
      '<div class="a-book"><span class="row"><b class="grow">Sat 3:30 PM · Leo Pryce with Coach Mia</b><span class="k-pill ok">✓ Confirmed</span></span><span>✓ asked &nbsp; ✓ accepted &nbsp; ✓ confirmed &nbsp; ○ played</span></div>');
    return win('concordtabletennisclub.com/roundrobins.html', '<div class="w-page"><h6>' + esc(s.status || 'Round robin results · Monday, November 9') + '</h6><p><b>Group 1</b></p><table class="w-tbl"><tr><th>#</th><th>Player</th><th>W–L</th><th>Rating</th></tr>' + times(6, function (i) { return '<tr><td>' + (i + 1) + '</td><td><b>' + name(i) + '</b></td><td>' + STANDING[i] + '</td><td>' + (1740 - i * 48) + ' (' + (i < 3 ? '+' : '−') + (18 - i * 3) + ')</td></tr>'; }) + '</table></div>');
  }
  // The confirm email unless the step brings its own words: hello, lines (**bold** allowed) and foot.
  function email(s) {
    var bold = function (text) { return esc(text).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>'); };
    var body = s.lines ? '<p>' + esc(s.hello) + '</p>' + s.lines.map(function (line) { return '<p>' + bold(line) + '</p>'; }).join('') + '<p class="mut">' + bold(s.foot) + '</p>' :
      '<p>Hi Ana, please confirm these nights:</p><p><b>Mon, Nov 9</b> · Desk organizer</p><p><b>Wed, Nov 18</b> · Table/barrier setup</p><p><b>Sat, Nov 21</b> · Lock-up</p><span class="row"><span class="w-green">Reply YES to confirm all</span><span class="w-line">My nights</span></span><p class="mut">Can’t make one? Reply <b>YES except Nov 18</b>. The spots are held for 24 hours.</p>';
    return win('Inbox', '<div class="w-page big"><p class="mut">From <b>Concord Table Tennis Club</b></p><h6>' + esc(s.status || 'CTTC') + '</h6><div class="w-mail">' + body + '</div></div>');
  }
  var MARKS = { need: '!', min: '+', full: '✓', closed: '×' };
  function calendar(s) {
    var on = marker(s);
    // November 2026 starts on a Sunday; the club plays Mon, Wed, Fri and Sat.
    var state = { 2: 'full', 4: 'full', 6: 'full', 7: 'min', 9: 'full', 11: 'min', 13: 'need', 14: 'min', 16: 'full', 18: 'need', 20: 'min', 21: 'need', 23: 'min', 25: 'need', 27: 'closed', 28: 'need', 30: 'need' };
    var free = { 13: 1, 20: 1, 21: 1, 28: 1 };
    return win('concordtabletennisclub.com · Volunteer signups', '<div class="w-page big"><h6 style="color:#1f6b3a;font:700 1.1em var(--font)">Volunteer signups</h6><p class="mut">Tap a club night to see its open spots, then send once and reply YES to our email.</p><div class="c-key' + on('legend') + '">' +
      [['need', 'Needs people'], ['min', 'Minimum crew'], ['full', 'Fully staffed'], ['closed', 'Closed']].map(function (k) { return '<span><b class="st-' + k[0] + '">' + MARKS[k[0]] + '</b>' + k[1] + '</span>'; }).join('') + '<span style="color:#a07800">★ Free play spot open</span></div><p style="text-align:center"><b>November 2026</b></p><div class="c-grid">' +
      ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(function (d) { return '<u>' + d + '</u>'; }).join('') + times(30, function (i) { var d = i + 1, st = state[d]; return '<span class="c-day' + (st ? ' st-' + st : '') + (d === 18 && on.is('night') || d === 13 && on.is('free') ? ' hl' : '') + '"><b>' + d + '</b><i>' + (st ? MARKS[st] : '&nbsp;') + '</i>' + (free[d] ? '<span class="star">★</span>' : '') + '</span>'; }) + '</div></div>', on.is('legend') ? '' : '');
  }
  function tonight() {
    var zones = [['Under 600', 1, 0, 3], ['600–799', 2, 1, 2], ['800–999', 3, 1, 2], ['1000–1199', 4, 2, 1], ['1200–1399', 3, 1, 2], ['1400–1599', 3, 0, 2], ['1600+', 2, 1, 1]];
    return win('concordtabletennisclub.com/tonight.html', '<div class="w-page" style="gap:.55em"><p><span class="k-pill ok">● LIVE</span> <b style="color:#1f6b3a">TONIGHT · MONDAY, NOVEMBER 9</b></p><h6>Who’s playing tonight</h6><div class="t-cards"><div><b>37</b><small>expected</small></div><div><b>18</b><small>playing tonight</small></div><div><b>6</b><small>likely regulars</small></div></div><div class="t-floor"><div class="t-court desk"><h6>Front desk <b>00</b></h6><span class="t-tab d"></span></div>' + zones.map(function (z) {
      return '<div class="t-court"><h6>' + z[0] + ' <b>0' + z[1] + '</b></h6><span class="t-tab"></span><span class="t-figs">' + times(z[1], function () { return '<i></i>'; }) + times(z[2], function () { return '<i class="g"></i>'; }) + times(z[3], function () { return '<i class="c"></i>'; }) + '</span></div>';
    }).join('') + '</div></div>');
  }
  function booking(s) {
    var on = marker(s);
    function slot(who, when, cls, id) { return '<span class="k-slot ' + (cls || '') + (id ? on(id) : '') + '">' + (who ? who + '<br>' + when : '&nbsp;<br>&nbsp;') + '</span>'; }
    return win('concordtabletennisclub.com · Coaching lessons', '<div class="w-page big"><span class="row"><span class="w-green">Book a lesson</span><span class="w-line" style="border-color:#1f6b3a;color:#1f6b3a">I am a coach</span><span class="grow"></span><span class="k-seg" style="font-size:.7em"><i>25 minutes</i><i class="on">50 minutes</i></span></span><div class="k-cols">' +
      '<div class="k-day"><h5>Friday, November 13</h5><div class="k-tables' + on('table') + '"><small></small><small>Table 1</small><small>Table 2</small><em>7:00 PM</em>' + slot('Coach Lee', 'booked', 'taken') + slot('Coach Mia', '7:00 to 7:50', '', 'slot') + '<em>8:00 PM</em>' + slot('Coach Lee', 'requested', 'req') + slot('Coach Mia', '8:00 to 8:50') + '<em>9:00 PM</em>' + slot('Coach Lee', '9:00 to 9:50') + slot('', '', 'none') + '</div></div>' +
      '<div class="k-day"><h5>Saturday, November 14</h5><div class="k-tables"><small></small><small>Table 1</small><small>Table 2</small><em>3:00 PM</em>' + slot('Coach Lee', '3:00 to 3:50') + slot('Coach Mia', 'booked', 'taken') + '<em>4:00 PM</em>' + slot('Coach Lee', 'booked', 'taken') + slot('Coach Mia', '4:00 to 4:50') + '<em>5:00 PM</em>' + slot('', '', 'none') + slot('Coach Mia', '5:00 to 5:50') + '</div></div></div>' +
      (on.is('form') ? '<div class="k-form dim hl"><b>Fri, Nov 13 · 7:00 to 7:50 PM · Coach Mia · Table 2</b><span>We will email the coach’s answer to:</span><b style="font-size:1.15em">ana@example.com &nbsp;<span class="mut">✎ Edit</span></b><span class="w-green" style="font-size:1em">Confirm submission</span></div>' : '') + '</div>', on.any);
  }
  function sms(s) {
    var on = marker(s);
    return '<div class="shot p-shot' + on.any + '"><div class="p-dev msg"><div class="m-top"><b>CTTC</b>(925) 238-3505</div><div class="m-body"><div class="m-b me' + on('bubble') + '">I’ll join CTTC’s RR today</div>' + (on.is('reply') ? '<div class="m-b them hl">Received - you’re on the list, Ana Reyes! See you tonight.</div>' : '') + '</div></div></div>';
  }

  var KINDS = { desk: desk, phone: phone, board: board, sheet: sheet, devices: devices, site: site, email: email, calendar: calendar, tonight: tonight, booking: booking, sms: sms };
  // One screen's picture as HTML.
  return function (s) { s = s || {}; return (KINDS[s.kind || 'desk'] || desk)(s); };
})();
