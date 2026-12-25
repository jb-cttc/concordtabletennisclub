// One text, followed through the whole night (#gym-exploded-walk): the scenes, and how each one is drawn. journey-view.js
// plays them. Everyone here is made up, and the build checks what they are shown doing: the group's results go through
// the club's own standings and rating code, and the words on the phones and in the email are the apps' own.
//
// A scene: { id, time, label, part, title, text, fact: [measure in usage.js, words], apps: [[app, what it does]], steps, secs, draw }.
// draw(t) returns the picture on a canvas of 1000 x 600, or 440 x 540 when t (a phone), as pieces placed with at().
// What moves is written on the piece: data-b="900:in 2400:hit -hit@4000" adds and takes away classes (ms from the start),
// data-go="0:x,y 900:x,y" moves it, data-say="0:02 2600:03" changes its words. `p` pieces are out of sight until `in`.
var nightJourney = (function (gym) {
  'use strict';
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function ic(name) { return '<i class="ic" style="--i:var(--i-' + name + ')"></i>'; }
  var LOGO = '<img src="assets/logo-400.png" alt="">';

  // ---- The night: who is in Group 3, and what happens at its two tables ----
  var HERO = 'Ben Okafor', RIVAL = 'Chloe Tran', DAY = 'Monday, November 9', TEXT = 'I’ll join CTTC’s RR today';
  var RATING = { 'Chloe Tran': 1251, 'Elif Kaya': 1226, 'Ben Okafor': 1204, 'Dev Malhotra': 1187, 'Finn Carter': 1162, 'Gia Rossi': 1138 };
  var AFTER = { 'Chloe Tran': 6, 'Elif Kaya': -4, 'Ben Okafor': 24, 'Dev Malhotra': 14, 'Finn Carter': -15, 'Gia Rossi': -25 };
  // Winner, loser, and the games the loser won. The followed player's five come in this order.
  var MATCHES = [
    ['Ben Okafor', 'Gia Rossi', 0], ['Ben Okafor', 'Dev Malhotra', 1], ['Elif Kaya', 'Ben Okafor', 1], ['Ben Okafor', 'Finn Carter', 0], ['Ben Okafor', 'Chloe Tran', 2],
    ['Chloe Tran', 'Elif Kaya', 1], ['Chloe Tran', 'Dev Malhotra', 1], ['Chloe Tran', 'Finn Carter', 0], ['Chloe Tran', 'Gia Rossi', 0], ['Elif Kaya', 'Finn Carter', 1],
    ['Elif Kaya', 'Gia Rossi', 0], ['Dev Malhotra', 'Elif Kaya', 2], ['Dev Malhotra', 'Finn Carter', 1], ['Dev Malhotra', 'Gia Rossi', 0], ['Finn Carter', 'Gia Rossi', 1]
  ];
  var ORDER = ['Ben Okafor', 'Chloe Tran', 'Dev Malhotra', 'Elif Kaya', 'Finn Carter', 'Gia Rossi'];
  var TIE = 'Tie-breaker: Ben Okafor beat Chloe Tran 3-2 head-to-head';
  function record(who) {
    var r = { w: 0, l: 0, won: 0, lost: 0 };
    MATCHES.forEach(function (m) { if (m[0] === who) { r.w++; r.won += 3; r.lost += m[2]; } if (m[1] === who) { r.l++; r.won += m[2]; r.lost += 3; } });
    return r;
  }
  var GROUPS = [
    ['Hugo Lind', 'Iris Holt', 'Jonas Keane', 'Kira Frost', 'Leo Pryce', 'Mina Sato'],
    ['Nico Varga', 'Olive Brandt', 'Petra Quill', 'Ravi Sund', 'Sol Marek', 'Tess Arden'],
    Object.keys(RATING),
    ['Uma Kestrel', 'Viktor Hale', 'Wren Solberg', 'Yara Linde', 'Zane Corby', 'Abel Thorne'],
    ['Bea Lindqvist', 'Caleb Wynn', 'Dina Falk', 'Emil Strand', 'Faye Norling', 'Gus Harlan'],
    ['Hana Oduya', 'Ivo Pell', 'Juno Marsh', 'Kai Verner', 'Lena Frisk', 'Milo Dace']
  ];
  var WINNERS = [['Iris Holt', '5-0'], ['Nico Varga', '4-1'], [HERO, '4-1'], ['Yara Linde', '5-0'], ['Dina Falk', '4-1'], ['Juno Marsh', '5-0']];
  // The Tonight page's levels: [level, expected before anyone texts, playing when his text lands, playing at the end].
  var LEVELS = [['Under 600', 3, 1, 3], ['600–799', 4, 1, 4], ['800–999', 5, 2, 5], ['1000–1199', 8, 3, 9], ['1200–1399', 7, 2, 7], ['1400–1599', 5, 2, 4], ['1600+', 4, 2, 4]], HIS = 4;
  function sum(k) { return LEVELS.reduce(function (all, l) { return all + l[k]; }, 0); }

  // ---- Pieces ----
  function at(t, wide, tall, cls, html, extra) {
    var b = t ? tall : wide;
    return b ? '<div class="' + cls + '" style="left:' + b[0] + 'px;top:' + b[1] + 'px;' + (b[2] ? 'width:' + b[2] + 'px;' : '') + (b[3] ? 'height:' + b[3] + 'px;' : '') + '"' + (extra ? ' ' + extra : '') + '>' + html + '</div>' : '';
  }
  function b(beats) { return 'data-b="' + beats + '"'; }
  function two(v) { return (v < 10 ? '0' : '') + v; }
  // A line drawn from place to place: [ms, path].
  function lines(t, list) {
    return '<svg class="jl" viewBox="0 0 ' + (t ? '440 540' : '1000 600') + '" aria-hidden="true">' + list.map(function (l) { return '<path class="under" d="' + l[1] + '"/><path class="line ' + (l[2] || '') + '" pathLength="1" d="' + l[1] + '" data-b="' + l[0] + ':in"/>'; }).join('') + '</svg>';
  }
  function marble(go, cls) { return '<div class="jm ' + (cls || '') + '" data-go="' + go + '"></div>'; }
  function note(t, wide, tall, ms, words) { return at(t, wide, tall, 'j-note p', words, b(ms + ':in')); }
  function chip(icon, words, cls) { return '<span class="j-chip ' + (cls || '') + '">' + (icon ? ic(icon) : '') + words + '</span>'; }
  function clock(t, wide, tall, says) { return at(t, wide, tall, 'j-clock', ic('clock') + '<b data-say="' + says + '"></b>'); }

  // People. He wears orange, all night.
  var BEN = { shirt: '#f58220', o: { skin: '#a86f45', hair: '#111' } }, SHIRTS = ['#0b57c2', '#17713f', '#6b4bb8', '#22304d', '#b92e0c'], SKINS = ['#e2b48c', '#a86f45', '#f0cdaa', '#7a4c2e'], HAIRS = ['#3b2a20', '#111', '#b98a4a', '#777'];
  function other(i) { return { shirt: SHIRTS[i % 5], o: { skin: SKINS[(i * 3 + 1) % 4], hair: HAIRS[(i * 5 + 2) % 4], long: i % 3 === 1 ? 1 : 0 } }; }
  // One person, h pixels tall, their feet at the piece's own point.
  function person(who, h, more, cls) {
    return '<svg class="j-man ' + (cls || '') + '" width="' + h + '" height="' + h + '" viewBox="-28 -52 56 56" style="left:' + -h / 2 + 'px;top:' + -h * 52 / 56 + 'px" aria-hidden="true"><ellipse rx="10" ry="4" fill="#06132c66"/>' + (who === BEN ? '<ellipse class="ring" rx="15" ry="6.4" fill="none" stroke="#ffd36b" stroke-width="2"/>' : '') + gym.figure(who.shirt, Object.assign({}, who.o, more)) + '</svg>';
  }

  // A phone: its heading and what is on it.
  function phone(t, wide, tall, head, body, extra) { return at(t, wide, tall, 'j-phone', '<div class="scr"><div class="top"><b>' + head[0] + '</b><small>' + head[1] + '</small></div><div class="in-phone">' + body + '</div></div>', extra); }
  function card(t, wide, tall, cls, head, body, extra) { return at(t, wide, tall, 'j-card ' + cls, '<h4>' + head + '</h4><div class="body">' + body + '</div>', extra); }

  // The gym, from gym.js, seen through a box [x, y, w] of its drawing. keep says which things are in it; people of the
  // scene are pieces of their own over it, so the drawing holds still.
  function room(t, wide, tall, opt) {
    var out = t ? tall : wide, view = t ? opt.tall : opt.wide, k = out[2] / view[2], sc = gym.draw('play'), h = out[3] / k;
    var svg = '<svg class="j-gym" viewBox="' + [view[0], view[1], view[2], h].join(' ') + '" aria-hidden="true">' + sc.room + sc.items.filter(function (i) { return opt.keep(i.tags, i); }).map(function (i) {
      return i.tags[0] === 'wall' ? gym.wall(opt.wall) : opt.gold && i.tags[0] === 'table' && i.tags.indexOf(opt.gold) >= 0 ? '<g class="gold">' + i.svg + '</g>' : i.svg;
    }).join('') + '</svg>';
    var to = function (spot, dx, dy) { var s = typeof spot === 'string' ? sc.spots[spot] : spot; return [Math.round((s[0] + (dx || 0) - view[0]) * k), Math.round((s[1] + (dy || 0) - view[1]) * k)]; };
    var inside = (opt.over ? opt.over(to, k, sc) : '');
    return at(t, wide, tall, 'j-room' + (opt.cls ? ' ' + opt.cls : ''), svg + inside);
  }
  // Feet are 48.7 under a person's own spot in the drawing.
  var FEET = 48;
  function say(p, ms, words, cls) { return '<div class="j-say p ' + (cls || '') + '" style="left:' + p[0] + 'px;top:' + p[1] + 'px" ' + b(ms) + '><span>' + words + '</span></div>'; }

  // The Player board on the wall. o.names: 'all' at once, or function (group, row) giving the ms each one appears.
  function board(t, wide, tall, o) {
    var pill = o.pill || 'Signing in · groups can still change', out = t ? tall : wide;
    var body = o.body || '<div class="groups">' + GROUPS.map(function (names, g) {
      return '<div class="grp g' + (g + 1) + '"' + (o.dim && g !== 2 ? ' ' + b(o.dim + ':dim') : g === 2 && o.dim ? ' ' + b(o.dim + ':hot') : '') + '><h5>Group ' + (g + 1) + '</h5>' + names.map(function (name, r) {
        var ms = o.names ? o.names(g, r) : 0, mine = name === HERO;
        return '<p class="' + (ms ? 'p ' : '') + (mine ? 'ben' : '') + '"' + (ms ? ' ' + b(ms + ':in') : '') + '><span>' + name + '</span><i class="ck' + (ms || o.unpaid ? '' : ' in') + '"' + (ms ? ' ' + b((ms + 350 + (g * 7 + r * 13) % 5 * 160) + ':in') : '') + '>✓</i></p>';
      }).join('') + '</div>';
    }).join('') + '</div>';
    return at(t, wide, tall, 'j-board', '<div class="bar"><i></i><b>Round Robin</b><em data-say="' + pill + '"></em></div>' + body, 'data-w="' + (out[2] < 460 ? 's' : 'l') + '"');
  }

  // The Tonight page: a court for each level. fill(level) gives when each player there appears: [[ms, his]].
  function courts(fill, count, his) {
    return '<div class="courts"><div class="court front"><h5>Front desk</h5><u></u></div>' + LEVELS.map(function (l, i) {
      var spots = '', come = fill(i);
      for (var k = 0; k < Math.max(l[1], come.length); k++) {
        var c = come[k];
        spots += '<i class="spot' + (k < l[1] ? '' : ' more') + (c && c[1] ? ' ben' : '') + '"' + (c && c[0] ? ' ' + b(c[0] + ':on') : '') + (c && !c[0] ? ' data-on' : '') + '></i>';
      }
      return '<div class="court' + (i === HIS ? ' his' : '') + '"' + (i === HIS && his ? ' ' + b(his + ':hit') : '') + '><h5>' + l[0] + '<b data-say="' + count(i) + '"></b></h5><u></u><div class="spots">' + spots.replace(/spot([^"]*)"( data-on)/g, 'spot on$1"') + '</div></div>';
    }).join('') + '</div>';
  }

  // Group 3 as a table: the order is a class on each row (r1 to r6), so rows can trade places.
  function table(order, lead, extra, beats) {
    return '<div class="j-table ' + (extra || '') + '"><div class="row head"><span>Player</span><span>W–L</span><span>Games</span><span>Rating</span></div>' + order.map(function (name, i) {
      var r = record(name), up = AFTER[name];
      return '<div class="row r' + (i + 1) + (name === HERO ? ' ben' : '') + '"' + (beats && beats[name] ? ' ' + b(beats[name]) : '') + '><span>' + (name === HERO ? '<i class="cup' + (lead ? ' p" ' + b(lead + ':in') : '"') + '>🏆</i>' : '') + name + (extra === 'site' && name === HERO ? '†' : '') + '</span><span>' + r.w + '–' + r.l + '</span><span>' + r.won + '–' + r.lost + '</span><span>' + (RATING[name] + up) + ' <small class="' + (up > 0 ? 'up' : 'down') + '">(' + (up > 0 ? '+' : '−') + Math.abs(up) + ')</small></span></div>';
    }).join('') + '</div>';
  }

  function browser(t, wide, tall, path, body, extra) { return at(t, wide, tall, 'j-site', '<div class="url"><i></i><i></i><i></i><span>concordtabletennisclub.com' + path + '</span></div><div class="page">' + body + '</div>', extra); }
  function msg(cls, ms, words) { return '<div class="m ' + cls + ' p" ' + b(ms) + '>' + words + '</div>'; }

  var scenes = [
    {
      id: 'text', time: '5:12 PM', label: 'One text', part: 'before', secs: 7, title: 'Ben texts the club',
      text: 'He taps **Text us** on the club’s site. The message is already written, so all he does is press Send.',
      fact: ['textedAhead', 'sign-ups texted ahead each night'],
      apps: [['home', 'The link opens his messages, filled in'], ['texts', 'The club’s one number']], steps: ['text-1-send'],
      draw: function (t) {
        return at(t, [250, 210], [92, 250], 'j-halo', '') +
          at(t, [250, 330], [92, 330], 'j-pt', person(BEN, t ? 190 : 270, { phone: 1 })) +
          at(t, [138, 366, 224], [12, 366, 160], 'j-tag', '<b>Ben Okafor</b><span>Rated 1204 · plays most Mondays</span>') +
          phone(t, [560, 34, 268, 532], [196, 16, 232, 508], ['CTTC', '(925) 238-3505'],
            '<div class="thread">' + msg('me', '2300:in', TEXT) + '<div class="got p" ' + b('3000:in') + '>Delivered</div></div><div class="compose"><span class="p" ' + b('300:in 2200:gone') + '>' + TEXT + '</span><i class="send" ' + b('1500:tap 2300:-tap') + '>↑</i></div>') +
          note(t, [380, 128, 158], null, 900, 'Written for him already') + (t ? '' : lines(t, [[900, 'M460 186C470 330 520 500 574 528', 'thin']]));
      }
    },
    {
      id: 'relay', time: 'Within a minute', label: 'Passed along', part: 'before', secs: 9, title: 'From his phone to our code',
      text: 'Google Voice takes the text and forwards it to the club’s Gmail. Our mail reader finds it there and works out who sent it and what they want.',
      fact: ['texts', 'texts of every kind each week'],
      apps: [['texts', 'Forwards every text as an email'], ['mail', 'Reads it once, for every app']], steps: ['text-2-read'],
      draw: function (t) {
        return lines(t, t ? [[900, 'M390 150V206'], [3300, 'M390 318V376']] : [[900, 'M316 300H362'], [3300, 'M646 300H692']]) +
          card(t, [24, 200, 292, 200], [24, 14, 392, 138], 'voice', ic('message') + 'Google Voice', '<div class="m them p" ' + b('300:in') + '>' + TEXT + '</div><p class="quiet p" ' + b('800:in') + '>Forwarding to the club’s Gmail…</p>') +
          card(t, [362, 110, 284, 380], [24, 206, 392, 114], 'gmail', ic('mail') + 'Our Gmail', '<div class="mail new p" ' + b('1900:in 3000:open') + '><b>Ben Okafor (Google Voice)</b><span>New text message from Ben Okafor</span></div>' + (t ? '' : '<div class="mail"><b>Zeffy</b><span>A play pass payment</span></div><div class="mail"><b>Venmo</b><span>A payment to the club</span></div><div class="mail"><b>USATT</b><span>Tournament news</span></div>')) +
          card(t, [692, 130, 284, 340], [24, 376, 392, 152], 'reader', ic('code') + 'Our mail reader', '<dl><div class="p" ' + b('4300:in') + '><dt>From</dt><dd>Ben Okafor</dd></div><div class="p" ' + b('5000:in') + '><dt>Says</dt><dd>“' + TEXT + '”</dd></div><div class="p yes" ' + b('5800:in') + '><dt>Coming?</dt><dd>✓ Yes</dd></div></dl>') +
          marble(t ? '0:390,150 1000:390,150 1800:390,206 3300:390,318 4200:390,376' : '0:296,300 1000:316,300 1800:362,300 3300:646,300 4200:692,300');
      }
    },
    {
      id: 'match', time: 'Same moment', label: 'Who is it?', part: 'before', secs: 11, title: 'Do we know this number?',
      text: 'The name on the text is looked up in the club’s player directory. Ben is there. The next text comes from a number nobody has linked to a player, so the club asks for a name.',
      fact: ['answerSeconds', 'from a text to its answer, typically'],
      apps: [['mail', 'Hands over the new texts'], ['desk', 'Looks each sender up in the player directory'], ['texts', 'Carries the answer back']], steps: ['text-3-answer', 'text-5-desk'],
      draw: function (t) {
        var names = ['Ana Reyes', 'Ben Okafor', 'Chloe Tran', 'Dev Malhotra', 'Elif Kaya', 'Finn Carter', 'Gia Rossi'];
        return lines(t, t ? [[600, 'M110 84V118'], [2300, 'M110 296V330', 'ok'], [4600, 'M330 84V118'], [6200, 'M330 296V330', 'warn']] : [[600, 'M270 150C320 150 320 236 366 236'], [2300, 'M634 236C690 236 680 130 726 130', 'ok'], [4600, 'M270 450C320 450 320 370 366 370'], [6200, 'M634 370C690 370 680 440 726 440', 'warn']]) +
          card(t, [24, 100, 246], [12, 10, 204, 76], 'slip', '<b>Ben Okafor</b>', TEXT) +
          card(t, [24, 408, 246], [224, 10, 204, 76], 'slip strange p', '<b>Number ending 0142</b>', 'Joining tonight!', b('4100:in')) +
          card(t, [366, 78, 268], [12, 118, 416, 178], 'dir', ic('users') + 'Player directory', '<ul' + (t ? ' class="cols"' : '') + '>' + names.map(function (n, i) { return '<li ' + b((900 + i * 130) + ':look ' + (1050 + i * 130) + ':-look ' + (i === 1 ? '2100:hit 4300:-hit ' : '') + (4900 + i * 130) + ':look ' + (5050 + i * 130) + ':-look') + '>' + n + '<em>' + ({ 'Ana Reyes': 1719 }[n] || RATING[n]) + '</em></li>'; }).join('') + '</ul>') +
          card(t, [726, 60, 250], [12, 330, 204, 200], 'out ok p', ic('check') + 'Matched', '<p>One player, by name.</p><div class="m club p" ' + b('3200:in') + '>Received - you’re on the list, Ben Okafor! See you tonight.</div>', b('2600:in')) +
          card(t, [726, 330, 250], [224, 330, 204, 200], 'out warn p', ic('users') + 'No match', '<p>Nobody yet, so we ask.</p><div class="m club p" ' + b('7100:in') + '>We’re glad to have you! This number isn’t linked to anyone in our club directory yet. Reply with your name and we’ll add you.</div>', b('6500:in'));
      }
    },
    {
      id: 'split', time: '5:13 PM', label: 'Two paths', part: 'before', secs: 10, title: 'One match, two jobs at once',
      text: 'At the desk, his words are waiting beside an **RR** button. On the Tonight page, the 1200–1399 court gains a player, and everyone looking can see it. Only the desk sees a name.',
      fact: ['visitsTonight', 'times a week someone opens the Tonight page'],
      apps: [['desk', 'Lists him under **Voice signups**'], ['tonight', 'Counts him at his level']], steps: ['text-5-desk', 'text-4-tonight'],
      draw: function (t) {
        return lines(t, t ? [[700, 'M160 44C150 60 150 76 150 96'], [700, 'M280 44C400 60 420 160 420 300']] : [[700, 'M420 52C250 56 236 74 236 116'], [700, 'M580 52C740 56 742 74 742 116']]) +
          at(t, [500, 52], [220, 30], 'j-pill', chip('check', 'Ben Okafor · 1204', 'ok')) +
          card(t, [26, 116, 420, 446], [12, 96, 416, 192], 'desk', LOGO + 'CTTC Desk', '<h6>' + ic('message') + 'Voice signups</h6><div class="dv ben p" ' + b('1900:in 2700:hit') + '><span><b>Ben Okafor <em class="k ok">✓</em></b><small>' + TEXT + '</small></span><u>🏓 RR</u></div>' + [['Hana Oduya', 'I’ll join tonight'], ['Uma Kestrel', 'Count me in for RR']].slice(0, t ? 1 : 2).map(function (r) { return '<div class="dv"><span><b>' + r[0] + ' <em class="k ok">✓</em></b><small>' + r[1] + '</small></span><u>🏓 RR</u></div>'; }).join('') + (t ? '' : '<div class="dv"><span><b>Number ending 0142 <em class="k warn">?</em></b><small>Joining tonight!</small></span><u>🏓 RR</u></div>')) +
          browser(t, [470, 116, 506, 446], [12, 300, 416, 230], '/tonight.html', '<h3>Who’s playing tonight</h3><div class="stats"><div class="exp"><b>' + sum(1) + '</b> expected</div><div class="now"><b data-say="0:' + sum(2) + ' 2700:' + (sum(2) + 1) + '"></b> playing so far</div></div>' +
            courts(function (i) { var l = []; for (var k = 0; k < LEVELS[i][2]; k++) l.push([0]); if (i === HIS) l.push([2500, 1]); return l; }, function (i) { return '0:' + two(LEVELS[i][2]) + (i === HIS ? ' 2700:' + two(LEVELS[i][2] + 1) : ''); }, 2500)) +
          marble(t ? '0:160,44 700:160,44 1700:150,96' : '0:420,52 700:420,52 1700:236,116') + marble(t ? '0:280,44 700:280,44 1700:420,300' : '0:580,52 700:580,52 1700:742,116');
      }
    },
    {
      id: 'forecast', time: 'All day', label: 'The forecast', part: 'before', secs: 11, title: 'The page had already saved him a spot',
      text: 'Before the first text of the day, the Tonight page is drawn from past nights: how many usually come on this day of the week, and at which levels. Texts fill the empty spots all day, then sign-ins at the desk do.',
      fact: ['forecastOff', 'people between the forecast and who came, typically'],
      apps: [['results', 'Supplies the past nights'], ['tonight', 'Turns them into expected players by level']], steps: ['text-4-tonight'],
      draw: function (t) {
        var n = 0, past = [31, 34, 33, 38, 36, 37, 35, 39], when = LEVELS.map(function () { return []; });
        // Those counted when his text landed, then him, then everyone else up to the end of sign-up.
        var come = function (i, his) { when[i].push([3600 + n * 150, his]); n++; };
        [2, 3].forEach(function (upTo) {
          for (var k = 0; k < 9; k++) LEVELS.forEach(function (l, i) { if (k < l[upTo] && when[i].length === k) come(i, 0); });
          if (upTo === 2) come(HIS, 1);
        });
        var all = [].concat.apply([], when).map(function (w) { return w[0]; }).sort(function (x, y) { return x - y; });
        return card(t, [26, 40, 262, 236], [12, 10, 204, 142], 'past', ic('calendar') + 'Past Mondays', '<div class="bars">' + past.map(function (v, i) { return '<i class="p" style="height:' + (v / 39 * 100).toFixed(0) + '%" ' + b((300 + i * 120) + ':in') + '></i>'; }).join('') + '</div><p>Who came, at each level</p>') +
          at(t, [26, 300, 262, 116], [228, 10, 200, 66], 'j-big', '<b data-say="0:7:00 AM 3500:9:40 AM 4300:1:05 PM 5000:3:30 PM 5550:5:13 PM 6400:6:45 PM 7400:6:58 PM 8850:7:15 PM"></b><span>The day goes by</span>') +
          at(t, [26, 440, 262, 120], [228, 86, 200, 66], 'j-big two', '<span><b>' + sum(1) + '</b> expected</span><span class="on"><b data-say="0:0 ' + all.filter(function (v, i) { return i % 2 === 1 || i === all.length - 1; }).map(function (v) { return v + ':' + all.filter(function (x) { return x <= v; }).length; }).join(' ') + '"></b> playing so far</span>') +
          lines(t, t ? [[1500, 'M110 152V170']] : [[1500, 'M288 158H320']]) +
          browser(t, [320, 40, 656, 520], [12, 170, 416, 360], '/tonight.html', '<h3>Who’s playing tonight</h3>' + courts(function (i) { return when[i]; }, function (i) { return '0:00 ' + when[i].map(function (w, k) { return w[0] + ':' + two(k + 1); }).join(' '); }) + '<p class="key"><span><i class="spot"></i>Expected</span><span><i class="spot on"></i>Playing</span><span><i class="spot on ben"></i>Ben</span></p>');
      }
    },
    {
      id: 'arrive', time: '6:52 PM', label: 'Ben walks in', part: 'arrive', secs: 9, title: '“Got your text, Ben!”',
      text: 'He walks up to the desk and they already know why he is here. No spelling his name, no searching a list.',
      fact: ['signedFromText', 'of sign-ins are one press on a text'],
      apps: [['desk', 'His text is on the screen in front of them']], steps: ['signin-1-rr', 'signin-2-voice'],
      draw: function (t) {
        return room(t, [0, 0, 1000, 600], [0, 0, 440, 540], {
          wide: [44, 196, 560], tall: [88, 168, 312], keep: function (g) { return !/^(match|spare|runner|writer)$/.test(g[0]) && !g.some(function (x) { return x === 'player' || x === 'writer' || x === 'ball' || x === 'runner'; }); },
          over: function (to, k) {
            var door = t ? [330, 236] : to('enter', -20, 60), along = [to([376, 296]), to([272, 366])], stand = to('runner', 0, FEET), h = Math.round(56 * k);
            return '<div class="j-pt" data-go="0:' + door + ' 300:' + door + ' 1300:' + along[0] + ' 2200:' + along[1] + ' 2800:' + stand + '" data-slow="1">' + person(BEN, h, {}, 'walk') + '<div class="j-name">Ben</div></div>' +
              say(to('organizer', 0, -4), '3200:in', 'Got your text, Ben!') + say(to('runner', 14, -6), '4700:in', 'Hi! Is cash okay?', 'ben') + say(to('money', 10, 58), '6100:in', '$10, and you’re in', 'low');
          }
        }) + clock(t, [24, 24], [14, 14], '0:6:52 PM');
      }
    },
    {
      id: 'pay', time: 'A minute later', label: 'On the wall', part: 'arrive', secs: 10, title: 'One press, and his name is on the wall',
      text: '**RR** puts him in the group his rating gives him. He has no monthly pass, so the desk marks **Cash**. The projector shows his name, then a green check. It never shows how anyone paid.',
      fact: ['projectorHours', 'hours on the wall each night'],
      apps: [['desk', 'Adds him and rebuilds the groups'], ['projector', 'Shows his name, then his check'], ['tonight', 'Now counts him as signed in']], steps: ['signin-1-rr', 'signin-4-pay'],
      draw: function (t) {
        var rows = Object.keys(RATING).slice(0, t ? 4 : 5);
        return card(t, [26, 48, 410, 504], [12, 10, 416, 262], 'desk', LOGO + 'CTTC Desk',
          '<div class="dv ben" ' + b('1500:done') + '><span><b>Ben Okafor <em class="k ok">✓</em></b><small>' + TEXT + '</small></span><u ' + b('900:tap 1500:-tap 1500:gone') + '>🏓 RR</u><em class="in-rr p" ' + b('1500:in') + '>In RR</em></div>' +
          '<div class="dg"><h5>Group 3</h5>' + rows.map(function (n) { return '<p class="' + (n === HERO ? 'ben p" ' + b('1800:in') : '"') + '><span>' + n + ' <small>' + RATING[n] + '</small></span>' + (n === HERO ? '<u class="pay" data-say="0:$ Payment 4600:Cash ✓" ' + b('4600:paid') + '></u>' : '<u class="pay paid">' + { 'Chloe Tran': 'Zeffy ✓', 'Elif Kaya': 'Venmo ✓', 'Dev Malhotra': 'Credit ✓', 'Finn Carter': 'Zeffy ✓' }[n] + '</u>') + '</p>'; }).join('') + '</div>' +
          '<div class="menu p" ' + b('3200:in 5100:gone') + '>' + ['Venmo', 'Zelle', 'Cash', 'Credit', 'Zeffy'].map(function (m) { return '<span' + (m === 'Cash' ? ' ' + b('4200:tap') : '') + '>' + m + '</span>'; }).join('') + '</div>') +
          lines(t, t ? [[2000, 'M220 272V292']] : [[2000, 'M436 300H474']]) +
          at(t, [474, 84, 502, 432], [12, 292, 416, 238], 'j-board zoom', '<div class="bar"><i></i><b>Round Robin</b><em data-say="0:Signing in · groups can still change"></em></div><div class="groups one"><div class="grp"><h5>Group 3</h5>' + Object.keys(RATING).filter(function (n) { return n !== 'Gia Rossi' || !t; }).map(function (n) { var mine = n === HERO; return '<p class="' + (mine ? 'ben p" ' + b('2500:in') : '"') + '><span>' + n + '</span><small>' + RATING[n] + '</small><i class="ck' + (mine ? '" ' + b('5600:in') : ' in"') + '>✓</i></p>'; }).join('') + '</div></div>') +
          (t ? '' : note(t, [560, 532, 330], null, 6400, 'Green check: payment recorded'));
      }
    },
    {
      id: 'crowd', time: '6:55 to 7:20', label: 'Everyone else', part: 'arrive', secs: 15, title: 'Thirty-six players, one list',
      text: 'Some hold a monthly Zeffy pass and never stop to pay. Some texted, some just walked in. Card and Venmo payments look for their own player. All the wall needs to know is who is here.',
      fact: ['passes', 'players hold an active Zeffy pass'],
      apps: [['zeffy', 'Pass holders are covered'], ['venmo', 'Its payment emails are read for names'], ['clover', 'Card payments show up by themselves'], ['desk', 'Puts names and payments together'], ['projector', 'Fills in as they arrive']], steps: ['signin-1-rr', 'signin-2-voice', 'signin-4-pay'],
      draw: function (t) {
        var ways = [['Zeffy pass, no text', 'zeffy'], ['Zeffy pass, texted', 'zeffy'], ['Venmo, texted', 'venmo'], ['Card, just walked in', 'card'], ['Cash, texted', 'cash'], ['Zeffy pass, no text', 'zeffy'], ['Card, texted', 'card'], ['Venmo, just walked in', 'venmo'], ['Zeffy pass, texted', 'zeffy'], ['Card, first visit', 'card']];
        var who = [[0, 1], [3, 2], [1, 4], [4, 0], [5, 3], [0, 4], [2, 5], [3, 5], [1, 0], [5, 1]], secs = 11200, slot = {};
        who.forEach(function (w, i) { slot[w.join()] = 700 + i * 1080; });
        var time = [], count = ['0:12'], left = [];
        for (var i = 0; i <= 25; i++) time.push(Math.round(300 + i * secs / 25) + ':' + (i < 5 ? '6:' + (55 + i) : '7:' + two(i - 5)) + ' PM');
        var here = function (g, r) { return (g * 5 + r * 7 + 3) % 3 === 0; }; // the twelve already signed in
        var shown = function (g, r) { var key = g + ',' + r; if (GROUPS[g][r] === HERO || (here(g, r) && !slot[key])) return 0; return slot[key] || 1000 + ((g * 11 + r * 17) % 23) * 440; };
        GROUPS.forEach(function (names, g) { names.forEach(function (n, r) { var ms = shown(g, r); if (ms) left.push(ms); }); });
        left.sort(function (x, y) { return x - y; });
        count = ['0:' + (36 - left.length)].concat(left.map(function (ms, i) { return ms + ':' + (36 - left.length + i + 1); }));
        return at(t, [24, 28, 280, 92], [12, 8, 204, 62], 'j-big', '<b data-say="' + time.join(' ') + '"></b><span>Half an hour, sped up</span>') +
          at(t, [24, 132, 280, 92], [226, 8, 202, 62], 'j-big', '<b data-say="' + count.join(' ') + '"></b><span>players signed in</span>') +
          at(t, [24, 240, 280, 332], [12, 80, 416, 112], 'j-queue', ways.map(function (w, i) {
            var name = GROUPS[who[i][0]][who[i][1]], y = 700 + i * 1080, gone = t ? 2160 : 5400;
            return '<div class="come ' + w[1] + '" ' + b((y - 500) + ':in' + (i < ways.length - (t ? 2 : 5) ? ' ' + (y - 500 + gone) + ':out' : '')) + ' style="--n:' + i % (t ? 2 : 5) + '"><svg width="40" height="40" viewBox="-14 -52 28 28">' + gym.figure(other(i + 2).shirt, other(i + 2).o) + '</svg><span><b>' + name + '</b><small>' + w[0] + '</small></span><em>✓</em></div>';
          }).join('')) +
          board(t, [324, 28, 652, 544], [12, 200, 416, 330], { pill: '0:Signing in · groups can still change', names: shown });
      }
    },
    {
      id: 'closed', time: '7:20 PM', label: 'Sign-ups close', part: 'arrive', secs: 8, title: 'Is my name up there?',
      text: 'No more names for tonight. Everyone looks up to find their own, with the green check that says the desk has their payment.',
      fact: ['signins', 'round robin sign-ins on a typical night'],
      apps: [['desk', 'The organizer stops taking names'], ['projector', 'Every name, group and check']], steps: ['signin-1-rr', 'print-1-print'],
      draw: function (t) {
        var crowd = t ? [34, 116, 326, 402] : [90, 220, 350, 660, 790, 920];
        return board(t, [196, 16, 670, 408], [12, 12, 416, 330], { pill: '0:Signing in · groups can still change', dim: 2200 }) +
          clock(t, [24, 24], null, '0:7:19 PM 700:7:20 PM') +
          crowd.map(function (x, i) { return at(t, [x, 578 - i % 2 * 16], [x, 524 - i % 2 * 14], 'j-pt', person(other(i), t ? 120 : 150, {}, 'back')); }).join('') +
          at(t, [500, 588], [220, 530], 'j-pt', person(BEN, t ? 132 : 164, {})) +
          at(t, [500, 432], [220, 408], 'j-say p ben', '<span>There I am. Green check!</span>', b('3000:in'));
      }
    },
    {
      id: 'print', time: '7:25 PM', label: 'Sheets print', part: 'arrive', secs: 13, title: 'Paper out, lights on',
      text: '**Print RR Sheets** saves the night, then prints a page for each group with every match in order. On the wall, the logo show plays: the club’s own badge, paddle and ball, ending in a fireball.',
      fact: ['nights', 'round robins a week'],
      apps: [['records', 'The night is saved first'], ['desk', 'Prints one sheet for each group'], ['projector', 'Plays the logo show']], steps: ['print-1-print'],
      draw: function (t) {
        return at(t, [88, 336, 316, 116], [20, 440, 180, 72], 'j-printer', '<i></i>') +
          [6, 5, 4, 3].map(function (g, i) {
            return at(t, [120 + i * 10, 60 + i * 12, 244, 300], [30 + i * 5, 288 + i * 5, 156, 166], 'j-sheet', '<h6><span>Mon, Nov 9</span><span>Table # ' + g + '</span></h6><div class="cols"><div>' + GROUPS[g - 1].map(function (n) { return '<p' + (n === HERO ? ' class="ben"' : '') + '>' + n + '</p>'; }).join('') + '</div><div class="boxes">' + '<i></i>'.repeat(t ? 7 : 12) + '</div></div>', b((500 + i * 900) + ':in'));
          }).join('') +
          at(t, [420, 48, 556, 420], [12, 12, 416, 262], 'j-board show', '<div class="bar"><i></i><b>Round Robin</b><em data-say="0:Sheets printed · live scores"></em></div><div class="map"><div class="grp"><h5>Group 3</h5>' + Object.keys(RATING).map(function (n) { return '<p' + (n === HERO ? ' class="ben"' : '') + '><span>' + n + '</span></p>'; }).join('') + '</div><div class="grp"><h5>Group 3 plays here</h5><svg viewBox="110 60 740 530">' + gym.FLOOR.map(function (f) { return '<rect x="' + f[1] + '" y="' + f[2] + '" width="170" height="' + (f[3] - 14) + '" rx="7" fill="' + (gym.GROUPS[f[0]] === 3 ? '#e0a21b' : '#b3bfd2') + '"/>'; }).join('') + '</svg></div></div>' +
            // The real logo show (scripts/film-logo-show.js --short); the map is behind it, as on the night.
            '<video muted playsinline preload="auto" src="assets/logo-show-short.mp4" data-play="1700" ' + b('11300:gone') + '></video>') +
          note(t, [560, 490, 400], [210, 300, 218], 11600, 'And the map: which tables are yours') +
          clock(t, [830, 532], [262, 470], '0:7:25 PM');
      }
    },
    {
      id: 'call', time: '7:28 PM', label: 'Names called', part: 'arrive', secs: 10, title: '“Group 3!”',
      text: 'At the scoring table, the names are read out from the sheets. The wall shows the same thing: Group 3 plays at the two gold tables.',
      apps: [['desk', 'The sheets, one for each group'], ['projector', 'The map of who plays where']], steps: ['print-1-print', 'print-6-table-map'],
      draw: function (t) {
        return room(t, [0, 0, 1000, 600], [0, 0, 440, 540], {
          wide: [270, 208, 650], tall: [262, 212, 364], wall: 'map', gold: 'group-3',
          keep: function (g) { return g[0] !== 'runner' && !g.some(function (x) { return x === 'player' || x === 'ball' || x === 'runner'; }); },
          over: function (to, k) {
            var from = to([505, 545]), via = to([470, 470]), end = to('left-a3', 0, FEET), h = Math.round(56 * k);
            return [[560, 560], [590, 540], [540, 580]].map(function (p, i) { var q = to(p); return '<div class="j-pt" style="transform:translate(' + q[0] + 'px,' + q[1] + 'px)">' + person(other(i + 4), h, {}) + '</div>'; }).join('') +
              '<div class="j-pt" data-go="0:' + from + ' 4600:' + from + ' 6000:' + via + ' 7600:' + end + '" data-slow="1500">' + person(BEN, h, {}) + '<div class="j-name">Ben</div></div>' +
              say(to('writer', 0, -6), '700:in 4400:gone', 'Group 3: Chloe, Elif, Ben…') + say([from[0], from[1] - h * 1.02], '2600:in 4500:gone', 'That’s me!', 'ben') + say(to('table-a3', 0, 44), '7900:in', 'Our two tables', 'low gold');
          }
        }) + clock(t, [24, 24], [14, 14], '0:7:28 PM');
      }
    },
    {
      id: 'play', time: '7:30 PM', label: 'Five matches', part: 'now', secs: 15, title: 'Four wins and one that got away',
      text: 'Everyone in the group plays everyone else, best of 5 games, two matches at a time. Scores go on the sheet, then into the desk, and the wall keeps up.',
      fact: ['matches', 'matches on a typical night'],
      apps: [['desk', 'Someone taps in each result'], ['projector', 'Shows who is leading each group']], steps: ['print-1-print', 'finish-1-score'],
      draw: function (t) {
        var his = MATCHES.slice(0, 5), each = 2400, w = 0, l = 0, score = ['0:0–0'], time = ['0:7:30 PM'], hours = ['7:52 PM', '8:15 PM', '8:41 PM', '8:58 PM', '9:14 PM'];
        his.forEach(function (m, i) { if (m[0] === HERO) w++; else l++; score.push((1700 + i * each) + ':' + w + '–' + l); time.push((1700 + i * each) + ':' + hours[i]); });
        return room(t, [0, 0, 620, 600], [0, 0, 440, 270], {
          wide: [316, 226, 440], tall: [330, 236, 350], gold: 'group-3', cls: 'cut', keep: function (g, i) { return i.at !== gym.draw('play').spots['left-a3'].join() && g[0] !== 'runner' && !g.some(function (x) { return x === 'ball' || x === 'writer' || x === 'runner'; }); },
          over: function (to, k, sc) {
            var h = Math.round(56 * k), end = to('left-a3', 0, FEET);
            return '<div class="j-pt" style="transform:translate(' + end[0] + 'px,' + end[1] + 'px)">' + person(BEN, h, { arm: 1 }) + '<div class="j-name">Ben</div></div>' +
              sc.items.filter(function (i) { return i.flight && i.tags.indexOf('group-3') >= 0; }).map(function (i) { return '<i class="j-ball" data-fly="' + i.flight.way.map(function (p) { return to(p).join(','); }).join(' ') + '" data-secs="' + i.flight.secs + '"></i>'; }).join('');
          }
        }) +
          at(t, [644, 24, 332, 108], [12, 280, 416, 64], 'j-big two', '<span><b data-say="' + time.join(' ') + '"></b> on the clock</span><span class="on"><b data-say="' + score.join(' ') + '"></b> Ben tonight</span>') +
          at(t, [644, 148, 332, 430], [12, 352, 416, 180], 'j-results', his.map(function (m, i) {
            var won = m[0] === HERO, foe = won ? m[1] : m[0];
            return '<div class="res p ' + (won ? 'won' : 'lost') + (foe === RIVAL ? ' key' : '') + '" ' + b((1500 + i * each) + ':in') + '><em>' + (won ? 'W' : 'L') + '</em><span>' + foe + ' <small>' + RATING[foe] + '</small></span><b>' + (won ? '3–' + m[2] : m[2] + '–3') + '</b></div>';
          }).join(''));
      }
    },
    {
      id: 'tie', time: '9:15 PM', label: 'Tie-breaker', part: 'now', secs: 12, title: 'Two players, both 4–1',
      text: 'Chloe won more games tonight. But when two players finish level, the club looks at the match they played against each other, and Ben won that one 3–2. The trophy goes beside his name.',
      fact: ['apart', 'rating points between two opponents, typically'],
      apps: [['desk', 'Breaks the tie by the club’s rules'], ['projector', 'Puts the trophy on the wall']], steps: ['finish-1-score', 'finish-2-finalize'],
      draw: function (t) {
        // Before the tie is broken Chloe's better games would put her first: she starts in his row.
        return at(t, [110, 26, 780, 400], [12, 12, 416, 330], 'j-board final', '<div class="bar"><i></i><b>Round Robin</b><em data-say="0:Sheets printed · live scores 7600:Final results"></em></div><h5 class="gname">Group 3</h5>' +
          table(ORDER, 7000, 'swap', { 'Ben Okafor': '0:down 6000:-down 1500:tied 6000:-tied 6800:first', 'Chloe Tran': '0:up 6000:-up 1500:tied 6000:-tied' })) +
          at(t, [500, 516], [220, 440], 'j-versus p', '<span class="ben">Ben Okafor</span><b>3–2</b><span>Chloe Tran</span><small>The match they played each other</small>', b('3400:in')) +
          at(t, [0, 0, 1000, 600], [0, 0, 440, 540], 'j-party', '<i></i>'.repeat(t ? 16 : 26), b('7000:in'));
      }
    },
    {
      id: 'publish', time: '9:30 PM', label: 'Published', part: 'after', secs: 10, title: 'Finalize, and the site does the rest',
      text: 'The desk presses **Finalize RR Results**. The new ratings are worked out and kept, and after a short wait to catch mistakes, the night goes to the club’s site.',
      fact: ['liveSeconds', 'from Finalize to live on the site, typically'],
      apps: [['records', 'Keeps the final night'], ['publish', 'Checks it and builds the pages'], ['results', 'Shows every score and rating']], steps: ['finish-2-finalize', 'finish-3-publish'],
      draw: function (t) {
        return card(t, [26, 120, 342, 330], [12, 10, 416, 160], 'desk', LOGO + 'CTTC Desk', '<h3>' + DAY + '</h3><div class="fin" ' + b('900:tap 1500:-tap 1500:done') + '>' + ic('flag') + '<span data-say="0:Finalize RR Results 1500:Finalized"></span></div><div class="count p" ' + b('1900:in') + '>' + ic('clock') + '<span>Publishing to the club site in <b data-say="0:2:00 2400:1:42 2900:1:15 3400:0:48 3900:0:20 4400:0:00"></b></span></div>') +
          lines(t, t ? [[4400, 'M220 170V194']] : [[4400, 'M368 285H410']]) + marble(t ? '0:220,150 4400:220,170 5200:220,194' : '0:352,285 4400:368,285 5200:410,285', 'p late') +
          browser(t, [410, 36, 566, 528], [12, 194, 416, 336], '/roundrobins.html', '<h3>' + DAY + '</h3><div class="res-in p" ' + b('5200:in') + '><h5>Group 3</h5>' + table(ORDER, 0, 'site') + '<p class="dagger">† ' + TIE + '</p></div>');
      }
    },
    {
      id: 'email', time: 'Minutes later', label: 'The email', part: 'after', secs: 10, title: 'It began with a text',
      text: 'Everyone who signed up for the results gets them by email, with a trophy for each group’s winner. Ben is one of them, so his phone lights up. The next round robin’s groups start from his new rating, 1228.',
      fact: ['emailed', 'subscribers get each night’s results'],
      apps: [['email', 'Sends the night to every subscriber'], ['desk', 'Next time’s groups start from here']], steps: ['finish-3-publish'],
      draw: function (t) {
        return at(t, [214, 210], [70, 250], 'j-halo', '') + at(t, [214, 330], [70, 330], 'j-pt', person(BEN, t ? 170 : 270, { phone: 1 })) +
          at(t, [96, 366, 236], [2, 362, 136], 'j-tag', '<b>Ben Okafor</b><span>1204 → 1228</span>') +
          phone(t, [424, 24, 330, 552], [146, 10, 286, 520], ['CTTC Results', DAY + ', 2026'],
            '<div class="letter p" ' + b('700:in') + '><h2>Concord Table Tennis Club</h2><h6>Table Winners</h6>' + WINNERS.map(function (w, i) { return '<p class="p' + (w[0] === HERO ? ' ben' : '') + '" ' + b((1300 + i * 260) + ':in' + (w[0] === HERO ? ' 3600:hit' : '')) + '><span>Group ' + (i + 1) + '</span><b>🏆 ' + w[0] + (w[0] === HERO ? '†' : '') + '</b><i>' + w[1] + '</i></p>' + (w[0] === HERO ? '<small>† ' + TIE + '</small>' : ''); }).join('') + '<h6>Session Totals</h6><small>36 players · 6 tables · 90 matches</small></div>') +
          note(t, [780, 150, 190], null, 4200, 'One text started all of this') + note(t, [780, 330, 190], null, 5600, 'Next time: “I’ll join CTTC’s RR today”');
      }
    }
  ];

  return { scenes: scenes, HERO: HERO, RATING: RATING, AFTER: AFTER, MATCHES: MATCHES, ORDER: ORDER, TIE: TIE, TEXT: TEXT, GROUPS: GROUPS, WINNERS: WINNERS, record: record };
});
if (typeof module !== 'undefined') module.exports = nightJourney;
