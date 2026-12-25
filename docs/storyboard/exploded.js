// The Exploded view: the three pictures of the gym (gym.js) at once, pulled apart from the apps that run them. Each app
// (apps.js) is a part standing on a plate, built of its real source files, one tower a file, with a line to the place in
// the gym where it lands. Pick one and only its lines stay: to every picture it has a part in, and to the apps it works
// with. The address keeps the pick: #gym-exploded-mail. moments-view.js decides when this is open.
// How big a part is drawn, the number under its name and what is not counted yet come from usage.js, over the numbers in
// data/activity.json, read when this opens. Their charts, and all of them at once (#gym-exploded-trends), are trends.js. Follow one text
// (#gym-exploded-walk) sends a ball from stop to stop of its walk: a piece of its own over the picture, which holds still.
var nightExploded = (function () {
  'use strict';
  var DATA = JSON.parse(document.getElementById('story-data').textContent), usage = nightUsage(null), asked = false;
  var el = document.getElementById('exploded');
  var MAIN = 'https://github.com/jb-cttc/concordtabletennisclub/blob/main/';
  var C = 0.866;
  // Plate, tower top, front, side, and the line, for each group of apps.
  var LOOK = [['#7cc0f7', '#2f7fdc', '#1c5cae', '#8fcbff'], ['#ffbd85', '#f58220', '#bb5a0c', '#ffa04d'], ['#93e6ba', '#2f9b62', '#17713f', '#7fe0ad'], ['#d3c0ff', '#8e6be0', '#6243b0', '#c3abff']];
  var SIZE = [0, 0.74, 1, 1.26], AMBER = '#ffc65c';
  var GREY = ['#c9d4e6', '#8796b0', '#66758f', '#aab8d0'];
  // Where the parts stand when the page is wide: two rows above the gyms and two below, left to right in the order their
  // lines land, so few cross. The outer row's lines run down the lanes just left of the inner row's plates. An app
  // missing here goes at the end of the last row.
  var ROWS = [
    { volunteer: 46, zeffy: 241, home: 462, texts: 645, tonight: 826, projector: 1016, coaching: 1226 },
    { whatsapp: 83, results: 272, email: 507, pay: 676, visit: 863, usatt: 1047, coachadmin: 1258 },
    { voladmin: 82, mail: 282, desk: 494, cash: 728, records: 942 },
    { summary: 44, venmo: 244, clover: 438, join: 690, publish: 905 }
  ];
  var ORDER = ['setup', 'play', 'coaching'];
  var narrow = window.matchMedia('(max-width: 1180px)');
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function plain(v) { return String(v).replace(/\*/g, ''); }
  function n(v) { return +v.toFixed(1); }
  function near(v) { return (v < 1000 ? Math.max(10, Math.round(v / 10) * 10) : Math.round(v / 100) * 100).toLocaleString('en-US'); }
  function count(v, word) { return v.toLocaleString('en-US') + ' ' + word + (v === 1 ? '' : 's'); }
  function sum(files) { return files.reduce(function (t, f) { return t + f[1]; }, 0); }

  // ---- The parts ----
  var parts = [], byId = {}, anchors = {}, total = { files: 0, lines: 0, checks: 0 };
  DATA.moments.forEach(function (a) { anchors[a.id] = a; });
  DATA.apps.groups.forEach(function (g, i) {
    g.apps.forEach(function (a) {
      var p = byId[a.id] = { id: a.id, name: a.name, what: a.what, group: g.name, use: usage.apps[a.id], k: SIZE[usage.apps[a.id].size], look: LOOK[i], at: a.at, home: Object.keys(a.at)[0], note: a.note, code: DATA.code.apps[a.id], times: [], with: {} };
      parts.push(p);
    });
  });
  DATA.apps.outside.forEach(function (o, i) { parts.push({ id: 'outside' + i, name: o.short, what: o.name + '. ' + o.why, use: usage.outside[i], k: 0.55, look: GREY, at: {}, home: '', outside: true, code: DATA.code.outside[i], times: [], with: {} }); });
  // Numbered in the order the narrow page lists them.
  DATA.moments.forEach(function (a) { parts.forEach(function (p) { if (p.home === a.id) p.no = total.no = (total.no || 0) + 1; }); });
  parts.forEach(function (p) { p.lines = sum(p.code.files); total.files += p.code.files.length; total.lines += p.lines; total.checks += p.code.checks[1]; });
  // What each does in each picture, and which hand something straight to one another.
  DATA.moments.forEach(function (a) {
    a.shots.forEach(function (s) {
      (s.flow || []).forEach(function (f, i, flow) {
        var p = byId[f[0]];
        p.times.push({ anchor: a, shot: s, does: f[1] });
        if (i && flow[i - 1][0] !== f[0]) { p.with[flow[i - 1][0]] = 1; byId[flow[i - 1][0]].with[f[0]] = 1; }
      });
    });
  });
  DATA.map.links.forEach(function (l) { byId[l[5][0]].with[l[5][1]] = 1; byId[l[5][1]].with[l[5][0]] = 1; });
  parts.forEach(function (p) { p.size = p.code.files.length ? count(p.code.files.length, 'file') + ' · ' + near(p.lines) + ' lines' : p.note; });
  // What it does at the place its line ends: the time that points there, else its first in that picture.
  function lands(p, a) {
    var here = p.times.filter(function (t) { return t.anchor.id === a; });
    return here.filter(function (t) { return t.shot.pins.some(function (q) { return q.at === p.at[a]; }); })[0] || here[0];
  }

  // A plate with one tower for each file: the longer the file, the taller. The longest stand at the back.
  function plate(p) {
    var files = p.code.files, cell = 8.6 * p.k, side = Math.max(3, Math.ceil(Math.sqrt(files.length))), half = side * cell * C, s = '';
    function at(i, j, h) { return n((i - j) * cell * C) + ',' + n((i + j - side) * cell * 0.5 - (h || 0)); }
    function face(list, fill, more) { return '<polygon points="' + list.join(' ') + '" fill="' + fill + '"' + (more || '') + '/>'; }
    var none = !files.length;
    s += face([at(0, side, 0), at(side, side, 0), at(side, side, -5), at(0, side, -5)], none ? 'none' : p.look[1], none ? ' class="none" stroke="' + p.look[0] + '"' : ' opacity=".55"') +
      face([at(side, 0, 0), at(side, side, 0), at(side, side, -5), at(side, 0, -5)], none ? 'none' : p.look[2], none ? ' class="none" stroke="' + p.look[0] + '"' : ' opacity=".75"') +
      face([at(0, 0), at(side, 0), at(side, side), at(0, side)], none ? '#ffffff0a' : '#ffffff24', ' stroke="' + p.look[0] + '"' + (none ? ' class="none"' : ' stroke-width=".8"'));
    var cells = [], top = 0, pad = files.length === 1 ? 1 : 0;
    for (var i = pad; i < side - pad; i++) for (var j = pad; j < side - pad; j++) cells.push([i, j]);
    cells.sort(function (a, b) { return a[0] + a[1] - b[0] - b[1] || Math.abs(a[0] - a[1]) - Math.abs(b[0] - b[1]); });
    files.forEach(function (f, k) {
      var c = cells[k], h = 2 + Math.sqrt(f[1]) * 0.66 * p.k, a = c[0] + 0.13, b = c[1] + 0.13, w = 0.74;
      if (k < side) top = Math.max(top, h - (c[0] + c[1] - side) * cell * 0.5);
      s += face([at(a, b + w), at(a + w, b + w), at(a + w, b + w, h), at(a, b + w, h)], p.look[1]) + face([at(a + w, b), at(a + w, b + w), at(a + w, b + w, h), at(a + w, b, h)], p.look[2]) + face([at(a, b, h), at(a + w, b, h), at(a + w, b + w, h), at(a, b + w, h)], p.look[0]);
    });
    return { svg: s, half: half, low: side * cell * 0.5 + 5, top: Math.max(top, side * cell * 0.5) };
  }

  // ---- Where everything goes, for a stage this wide and high ----
  function place(w, h) {
    var spot = {}, gyms = {}, out = parts.filter(function (p) { return p.outside; });
    if (!narrow.matches) {
      var high = Math.min(Math.max(h * 1400 / w, 742), 900), row = 68 + (high - 742) * 0.1, last = high - 36, rows = [98, 98 + row, last - row, last];
      ROWS.forEach(function (list, r) { Object.keys(list).forEach(function (id) { if (byId[id]) spot[id] = [list[id], rows[r]]; }); });
      parts.filter(function (p) { return !p.outside && !spot[p.id]; }).forEach(function (p, i) { spot[p.id] = [1010 - i * 60, last]; });
      out.forEach(function (p, i) { spot[p.id] = [1132 + (i % 2) * 134, i < 2 ? rows[2] + 4 : last]; });
      var mid = (rows[1] + rows[2]) / 2 + 4, big = Math.min(0.56, (rows[2] - rows[1] - 20) / 640), less = big * 0.768;
      gyms = { play: [700, mid, big], setup: [213, mid + 12, less], coaching: [1187, mid + 12, less] };
      // On a low, wide screen it all still fits: the rest is margin, until the words would be too small to read.
      var fit = Math.max(1400, Math.min(high * w / h, w / (stop < 0 ? 0.8 : 0.6))); // smaller still beside the walk, whose words are apart
      return { w: 1400, h: high, wide: fit, spot: spot, gyms: gyms, inner: [rows[1] + 32, rows[2] - 50], lanes: [rows[0] + 34, rows[2] + 34], small: false };
    }
    // Narrow: one picture under another, each over the parts that mostly belong to it, numbered as in a parts diagram.
    var cols = w < 620 ? 2 : w < 860 ? 3 : 4, scale = Math.min(w / 975, 0.62), y = 124, step = (w - 18) / cols;
    DATA.moments.map(function (a) { return a.id; }).concat('').forEach(function (id) {
      var mine = parts.filter(function (p) { return p.home === id; });
      if (id) { gyms[id] = [w / 2, y + 341 * scale, scale]; y += 682 * scale + 76; } else y += 50;
      // A row is as high as its tallest tower.
      mine.forEach(function (p, i) {
        if (i % cols === 0) y += i ? Math.max(80, 38 + Math.max.apply(null, mine.slice(i, i + cols).map(function (q) { return art[q.id].top * 0.92; }))) : 0;
        spot[p.id] = [46 + (i % cols) * step, y];
      });
      y += 52;
    });
    return { w: w, h: y, wide: w, spot: spot, gyms: gyms, small: true };
  }

  var scenes = {}, art = {}, now = null, picked = '', open = false, svg, sheet, scroller, size = '', entered = false, lit = '';
  var walk = usage.walk, trends, stop = -1, playing = false, timer = 0, ball, card;
  function scene(id) { return scenes[id] || (scenes[id] = nightGym.draw(id)); }
  // A spot of a gym's drawing on the stage: the drawing is centred on the middle of its own box.
  function onStage(id, spot) { var g = now.gyms[id], q = scene(id).spots[spot]; return [g[0] + (q[0] - 572.5) * g[2], g[1] + (q[1] - 411) * g[2]]; }
  function move(x, y, s) { return 'translate(' + n(x) + 'px,' + n(y) + 'px)' + (s === undefined ? '' : ' scale(' + s + ')'); }

  function build() {
    el.innerHTML = '<div class="ex-hold"><svg class="ex" aria-label="Every app around the three pictures of the gym, by how much it is used"><g class="ex-axis ex-rest"></g><g class="ex-gyms"></g><g class="ex-rest"><g class="ex-lines"></g><g class="ex-parts"></g><g class="ex-notes"></g><g class="ex-words"></g><g class="ex-trail"></g></g></svg><div class="ex-starts"><button type="button" class="ex-start" data-walk="0"><i></i>Follow one text</button><a class="ex-start ex-all" href="#gym-exploded-trends"><u></u>Trends</a></div><div class="ex-ball" hidden></div></div><div class="ex-sheet" id="ex-sheet" role="region" aria-label="The app picked" hidden></div><div class="ex-walk" role="region" aria-label="One text, followed through the night" hidden></div><div class="ex-trends" role="region" aria-label="Trends: how much everything is used, each week or month" hidden></div>';
    scroller = el.firstElementChild; svg = scroller.firstElementChild; sheet = el.children[1]; card = el.children[2]; trends = el.children[3]; ball = scroller.querySelector('.ex-ball');
    svg.querySelector('.ex-gyms').innerHTML = ORDER.map(function (id) {
      var sc = scene(id), a = anchors[id];
      return '<g class="ex-gym ' + id + '" data-gym="' + id + '" role="link" tabindex="0" aria-label="' + esc(a.name) + ': go into this picture"><g transform="translate(-572.5 -411)"><polygon class="ex-floor" points="505,212 1056,522 640,762 90,444"/>' + sc.room +
        sc.items.map(function (i) { return i.tags[0] === 'wall' ? nightGym.wall(a.base) : i.svg; }).join('') + '</g></g>';
    }).join('');
    svg.querySelector('.ex-parts').innerHTML = parts.map(function (p) {
      var a = art[p.id] = plate(p), x = n(a.half + 9);
      return '<g class="ex-part' + (p.outside ? ' out' : ' s' + p.use.size) + '" data-part="' + p.id + '" role="button" tabindex="0" aria-pressed="false" aria-label="' + esc(p.name) + '"><g class="in"><rect x="' + n(-a.half - 4) + '" y="' + n(-a.top - 4) + '" width="' + n(a.half + 150) + '" height="' + n(a.top + a.low + 8) + '" fill="#0000"/>' + a.svg +
        '<text class="name" x="' + x + '" y="1">' + esc(p.name) + '</text><text class="size" x="' + x + '" y="' + (p.use.size === 3 ? 19 : 17) + '"></text>' +
        // What nobody counts yet: an amber mark on the plate's near corner.
        (p.outside ? '' : '<circle class="gap" cx="' + n(a.half * 0.62) + '" cy="' + n(a.low * 0.72) + '" r="4.5"/>') +
        (p.outside ? '' : '<g class="no" transform="translate(' + n(-a.half * 0.72) + ' ' + n(a.low * 0.72) + ')"><circle r="8" fill="' + p.look[3] + '"/><text text-anchor="middle" y="3.6">' + p.no + '</text></g>') + '</g></g>';
    }).join('');
    words();
    nightTrends.listen(el);
  }
  // The number under each name, once it is in.
  function words() {
    [].forEach.call(svg.querySelectorAll('.ex-part'), function (g, i) {
      var p = parts[i], use = p.use, line = g.querySelector('.size'), arrow = { up: ' ▲', down: ' ▼' }[use.arrow] || '';
      line.textContent = (use.words || '') + arrow; line.classList.toggle('todo', !!use.gap && !use.charts.length);
      g.classList.toggle('uncounted', !!use.gap);
      g.setAttribute('aria-label', p.name + (use.words ? ', ' + use.words : '') + ({ up: ', going up', down: ', going down' }[use.arrow] || ''));
    });
  }
  // Counted again after every club night (scripts/build-activity.js), so read afresh. Without it the view still works.
  function ask() {
    if (asked) return;
    asked = true;
    fetch('data/activity.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(nightUsage).catch(function () { asked = false; return null; }).then(function (u) {
      if (u) { usage = u; walk = u.walk; parts.forEach(function (p) { p.use = p.outside ? u.outside[+p.id.slice(7)] : u.apps[p.id]; }); }
      nightTrends.use(usage); usage.asked = true;
      words(); if (now) notes(); if (picked) tell(); if (stop >= 0) walkTo(stop); if (!trends.hidden) nightTrends.draw(trends);
    });
  }

  // Lines: straight out of the rows, then to the place in the gym.
  function route(p, id) {
    var from = now.spot[p.id], to = onStage(id, p.at[id]), a = art[p.id], up = to[1] < from[1];
    var start = [from[0], up ? from[1] - a.top - 3 : from[1] + a.low + 2];
    if (now.small) { var bend = Math.min(60, Math.abs(start[1] - to[1]) / 3); return ['M' + start.map(n).join(' ') + 'C' + n(start[0]) + ' ' + n(start[1] - bend) + ' ' + n(to[0]) + ' ' + n(to[1] + bend) + ' ' + to.map(n).join(' '), to]; }
    var turn = up ? Math.min(now.inner[1], start[1]) : Math.max(now.inner[0], start[1]), d = 'M' + start.map(n).join(' ');
    var dx = to[0] - start[0], dy = to[1] - turn, len = Math.sqrt(dx * dx + dy * dy) || 1, r = Math.min(12, Math.abs(turn - start[1]), len / 2);
    if (Math.abs(turn - start[1]) > 4) d += 'L' + n(start[0]) + ' ' + n(turn + (up ? r : -r)) + 'Q' + n(start[0]) + ' ' + n(turn) + ' ' + n(start[0] + dx / len * r) + ' ' + n(turn + dy / len * r);
    return [d + 'L' + to.map(n).join(' '), to];
  }
  function draw() {
    var lines = '', dots = '';
    parts.forEach(function (p) {
      Object.keys(p.at).forEach(function (id, i) {
        var l = route(p, id), main = !i;
        lines += '<path class="' + (main ? 'main' : 'more') + '" data-of="' + p.id + '" d="' + l[0] + '" stroke="' + p.look[3] + '"/>';
        dots += '<g class="dot ' + (main ? 'main' : 'more') + '" data-of="' + p.id + '" transform="translate(' + l[1].map(n).join(' ') + ')"><circle r="' + (now.small ? 7 : main ? 4.2 : 2.6) + '" fill="' + p.look[3] + '"/>' + (now.small ? '<text text-anchor="middle" y="3">' + p.no + '</text>' : '') + '</g>';
      });
    });
    svg.querySelector('.ex-lines').innerHTML = lines + dots;
  }
  function notes() {
    var s = '', w = now.w, g = now.gyms, o = now.spot.outside0;
    function text(x, y, cls, words, end) { return '<text class="' + cls + '" x="' + n(x) + '" y="' + n(y) + '"' + (end ? ' text-anchor="end"' : '') + '>' + esc(words) + '</text>'; }
    var apps = count(Object.keys(byId).length, 'app'), real = usage.ready ? 'Last 4 weeks, through ' + usage.through + '. ▲▼ against the 4 before.' : usage.asked ? 'The numbers did not load.' : '';
    if (now.small) {
      s += text(14, 24, 'head', apps + ', and how much each is used') + text(14, 44, 'size', real) + text(14, 61, 'size', 'Amber ring: not counted yet.') + text(14, o[1] - 52, 'key', 'Outside a club night');
    } else {
      s += text(14, 25, 'head', apps + ', and how much each is used') + text(w - 14, 24, 'size', real, true);
      s += '<path class="ex-rule" d="M1101 ' + n(o[1] - 34) + 'V' + n(now.h - 14) + '"/>' + text(1112, o[1] - 46, 'key', 'Outside a club night');
      // The key sits in the empty corner between the play and the coaching pictures.
      DATA.apps.groups.forEach(function (x, i) { var y = g.coaching[1] + 341 * g.coaching[2] - 70 + i * 18; s += '<rect x="966" y="' + n(y) + '" width="10" height="10" rx="2.5" fill="' + LOOK[i][1] + '"/>' + text(982, y + 9, 'key', x.name); });
      s += '<circle class="gap" cx="971" cy="' + n(g.coaching[1] + 341 * g.coaching[2] + 9) + '" r="4.5"/>' + text(982, g.coaching[1] + 341 * g.coaching[2] + 13, 'key', 'Not counted yet');
    }
    ORDER.forEach(function (id) {
      var a = anchors[id], c = g[id], bw = Math.max(a.name.length * 7.9, a.when.length * 6.6) + 26;
      var cx = now.small ? c[0] : Math.min(c[0] + { setup: -12, play: -100, coaching: 200 }[id], w - bw / 2 - 8), cy = c[1] + 341 * c[2] + (now.small ? 6 : { setup: 12, play: -18, coaching: -4 }[id]); // clear of the lines
      s += '<g class="ex-name" data-gym="' + id + '" transform="translate(' + n(cx) + ' ' + n(cy) + ')"><rect x="' + n(-bw / 2) + '" y="-19" width="' + n(bw) + '" height="38" rx="10"/><text class="name" text-anchor="middle" y="-3">' + esc(a.name) + '</text><text class="size" text-anchor="middle" y="12">' + esc(a.when) + '</text></g>';
    });
    svg.querySelector('.ex-notes').innerHTML = s;
    // The axis the pictures came apart along.
    svg.querySelector('.ex-axis').innerHTML = now.small ? '' : [['setup', 1046, 517, 'play', 99, 439], ['play', 1046, 517, 'coaching', 99, 439], ['setup', 640, 752, 'play', 640, 752], ['play', 640, 752, 'coaching', 640, 752]].map(function (k) {
      var a = g[k[0]], b = g[k[3]];
      return '<path d="M' + n(a[0] + (k[1] - 572.5) * a[2]) + ' ' + n(a[1] + (k[2] - 411) * a[2]) + 'L' + n(b[0] + (k[4] - 572.5) * b[2]) + ' ' + n(b[1] + (k[5] - 411) * b[2]) + '"/>';
    }).join('');
  }
  function settle(apart) {
    ORDER.forEach(function (id) { var g = now.gyms[id]; svg.querySelector('.ex-gym.' + id).style.transform = apart ? move(g[0], g[1], n(g[2] * 1000) / 1000) : move(now.w / 2 + (g[0] - now.w / 2) * 0.3, now.small ? g[1] : now.h / 2, n(g[2] * 1000) / 1000); });
    if (apart) [].forEach.call(svg.querySelectorAll('.ex-part'), function (node, i) {
      var q = now.spot[parts[i].id];
      node.style.transform = move(q[0], q[1], now.small ? 0.92 : 1);
    });
  }
  function layout() {
    var w = scroller.clientWidth, h = scroller.clientHeight;
    if (!w) return;
    size = w + (narrow.matches ? '' : 'x' + h); // a phone's height changes as its bars hide
    now = place(w, h);
    svg.setAttribute('viewBox', n((now.w - now.wide) / 2) + ' 0 ' + n(now.wide) + ' ' + n(now.h));
    svg.style.height = Math.floor(now.h * w / now.wide) + 'px';
    el.classList.toggle('narrow', now.small);
    draw(); notes(); settle(true); trail();
  }

  // ---- One part picked, or pointed at ----
  function light(id) {
    if (lit === id + '|' + picked + '|' + size) return; // the pointer is still on the same one
    lit = id + '|' + picked + '|' + size;
    var p = parts.filter(function (x) { return x.id === id; })[0];
    svg.classList.toggle('picked', !!p);
    [].forEach.call(svg.querySelectorAll('.ex-part'), function (g) { var k = g.getAttribute('data-part'); g.classList.toggle('on', k === id); g.classList.toggle('with', !!p && !!p.with[k]); g.setAttribute('aria-pressed', String(k === picked)); });
    [].forEach.call(svg.querySelectorAll('[data-of]'), function (g) { g.classList.toggle('on', g.getAttribute('data-of') === id); });
    [].forEach.call(svg.querySelectorAll('.ex-gym'), function (g) { g.classList.toggle('on', !!p && !!p.at[g.getAttribute('data-gym')]); });
    var s = '';
    if (p) {
      // To the apps it works with, then what it does at the end of each line.
      // (The words of the one picked cover the other half: no lines to what is under them.)
      if (!now.small) Object.keys(p.with).forEach(function (k) {
        if (picked && (now.spot[picked][1] > now.h / 2) !== (now.spot[k][1] > now.h / 2)) return;
        var a = now.spot[id], b = now.spot[k], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, d;
        if (Math.abs(a[1] - b[1]) < 120) { // in the same half: along the lane between its two rows
          var lane = now.lanes[a[1] < now.h / 2 ? 0 : 1], end = function (q, x) { return q[1] < lane ? Math.min(q[1] + art[x].low, lane) : Math.max(q[1] - art[x].top, lane); };
          d = 'M' + n(a[0]) + ' ' + n(end(a, id)) + 'V' + n(lane) + 'H' + n(b[0]) + 'V' + n(end(b, k));
        } else d = 'M' + n(a[0]) + ' ' + n(a[1]) + 'Q' + n(mx + (mx - now.w / 2) * 0.25) + ' ' + n(my) + ' ' + n(b[0]) + ' ' + n(b[1]);
        s += '<path class="ex-with" d="' + d + '"/>';
      });
      var put = [];
      Object.keys(p.at).forEach(function (a) {
        var t = lands(p, a), at = onStage(a, p.at[a]), words = plain(t.does), two = now.small, bw = (two ? Math.max(t.shot.label.length, words.length) : t.shot.label.length + words.length) * 6.7 + 32, x = Math.min(Math.max(at[0], bw / 2 + 6), now.w - bw / 2 - 6), y = at[1] - (two ? 34 : 27);
        put.forEach(function (o) { if (Math.abs(o[0] - x) < (o[2] + bw) / 2 + 6 && Math.abs(o[1] - y) < 28) y = o[1] + (y < o[1] ? -30 : 30); });
        put.push([x, y, bw]);
        s += '<g class="ex-say" transform="translate(' + n(x) + ' ' + n(y) + ')"><rect x="' + n(-bw / 2) + '" y="' + (two ? -21 : -13) + '" width="' + n(bw) + '" height="' + (two ? 42 : 26) + '" rx="13"/><text text-anchor="middle" y="' + (two ? -4 : 4.6) + '"><tspan class="when">' + esc(t.shot.label) + '</tspan><tspan ' + (two ? 'x="0" dy="17"' : 'dx="7"') + '>' + esc(words) + '</tspan>' + '</text></g>';
      });
    }
    svg.querySelector('.ex-words').innerHTML = s;
  }
  function tell() {
    var p = parts.filter(function (x) { return x.id === picked; })[0];
    sheet.hidden = !p;
    if (!p) return;
    var top = !now.small && now.spot[p.id][1] > now.h / 2, files = p.code.files, most = files.length ? files[0][1] : 1;
    sheet.className = 'ex-sheet' + (top ? ' top' : '');
    sheet.innerHTML = '<div class="ex-about"><h2>' + esc(p.name) + '</h2><p>' + esc(p.what) + '</p>' + (p.times.length ? '<a class="ex-go" href="#gym-' + p.times[0].anchor.id + '-' + p.times[0].shot.id + '-' + p.id + '">Follow it through the night</a>' : '') + (p.use.arrivals && usage.arrivals.evening ? nightTrends.curve(usage.arrivals.evening, 'Sign-ins on an evening.') : '') + '</div>' +
      (p.use.charts.length || p.use.gap ? '<div class="ex-facts"><span class="label">Each week</span>' + p.use.charts.map(function (id, i) {
        var m = usage.measures[id];
        return '<div class="ex-fact1"><p>' + esc(m.name) + ' <b>' + esc(m.week.recent === null ? '' : m.say(m.week.recent)) + '</b> ' + (m.week.recent === null ? 'First week still going' : esc(m.unit)) + '</p>' + (i ? '' : nightTrends.chart(m, 'week')) + '<p>' + (i ? nightTrends.said(m, 'week').replace(' on the 4 weeks before', '') : nightTrends.said(m, 'week')) + '</p></div>';
      }).join('') + (p.use.charts.length ? '<a href="#gym-exploded-trends">All trends</a>' : '') + (p.use.gap ? '<p class="todo"><b>Not counted yet.</b> ' + esc(p.use.gap) + '</p>' : '') + '</div>' : '') +
      (p.times.length ? '<div class="ex-where"><span class="label">Where it has a part</span>' + DATA.moments.map(function (a) {
        var seen = {}, mine = p.times.filter(function (t) { return t.anchor === a && !seen[t.shot.id] && (seen[t.shot.id] = 1); });
        return mine.length ? '<p><b>' + esc(a.name) + '</b>' + mine.slice(0, 5).map(function (t) { return '<a href="#gym-' + a.id + '-' + t.shot.id + '">' + esc(t.shot.label) + '</a>'; }).join('') + (mine.length > 5 ? '<i>and ' + (mine.length - 5) + ' more</i>' : '') + '</p>' : '';
      }).join('') + '</div>' : '') +
      '<div class="ex-code"><span class="label">' + esc(p.size) + '</span>' + files.slice(0, 5).map(function (f) { return '<a href="' + MAIN + f[0] + '"><span>' + esc(f[0].split('/').pop()) + '</span><i style="width:' + Math.max(2, Math.round(f[1] / most * 100)) + '%"></i><b>' + near(f[1]) + '</b></a>'; }).join('') + (files.length > 5 ? '<p>and ' + count(files.length - 5, 'shorter file') + '</p>' : '') +
        (p.code.checks[0] ? '<p>Tested by ' + count(p.code.checks[0], 'check') + ', ' + near(p.code.checks[1]) + ' lines</p>' : '') +
      '</div>' +
      (Object.keys(p.with).length ? '<div class="ex-near"><span class="label">Works with</span><p>' + Object.keys(p.with).map(function (k) { return '<button type="button" data-part="' + k + '">' + esc(byId[k].name) + '</button>'; }).join('') + '</p></div>' : '') +
      '<button type="button" class="ex-close" data-close aria-label="Close">×</button>';
    sheet.scrollTop = 0;
  }

  // ---- One text, followed from stop to stop ----
  // Where the ball rests: over a part's towers, or at a place in the play picture.
  function rest(i) { var w = walk[i]; if (w.gym) { var q = onStage('play', w.gym); return [q[0], q[1] - 9]; } return [now.spot[w.at][0], now.spot[w.at][1] - art[w.at].top * (now.small ? 0.92 : 1) - 9]; }
  // Its way there: a throw, higher the farther it goes, and never off the top.
  function way(i) {
    var a = rest(i - 1), b = rest(i), far = Math.hypot(b[0] - a[0], b[1] - a[1]), top = Math.max(12, Math.min(a[1], b[1]) - Math.min(90, far * 0.28));
    return 'M' + a.map(n).join(' ') + 'C' + n(a[0] + (b[0] - a[0]) * 0.25) + ' ' + n(top) + ' ' + n(a[0] + (b[0] - a[0]) * 0.75) + ' ' + n(top) + ' ' + b.map(n).join(' ');
  }
  function trail() {
    if (stop < 0) return;
    var s = '';
    for (var i = 1; i <= stop; i++) s += '<path' + (i === stop ? ' class="last"' : '') + ' d="' + way(i) + '"/>';
    svg.querySelector('.ex-trail').innerHTML = s;
    var k = svg.clientWidth / now.wide, q = rest(stop);
    ball.style.transform = 'translate(' + n((q[0] - (now.w - now.wide) / 2) * k) + 'px,' + n(q[1] * k) + 'px)';
  }
  function walkTo(i, fly) {
    clearTimeout(timer);
    stop = i;
    var w = walk[i], been = {}, last = i === walk.length - 1;
    walk.slice(0, i).forEach(function (x) { been[x.at || x.part] = 1; });
    [].forEach.call(svg.querySelectorAll('.ex-part'), function (g) { var id = g.getAttribute('data-part'); g.classList.toggle('on', id === (w.at || w.part)); g.classList.toggle('with', !!been[id]); });
    trail();
    var far = 0, path = svg.querySelector('.ex-trail .last');
    if (fly && path && !calm.matches && ball.animate) {
      var k = svg.clientWidth / now.wide, left = (now.w - now.wide) / 2, long = path.getTotalLength(), to = [];
      for (var j = 0; j <= 40; j++) { var q = path.getPointAtLength(long * j / 40); to.push({ transform: 'translate(' + n((q.x - left) * k) + 'px,' + n(q.y * k) + 'px)' }); }
      far = Math.max(750, Math.min(1500, 550 + long * 1.1));
      ball.getAnimations().forEach(function (a) { a.cancel(); });
      ball.animate(to, { duration: far, easing: 'cubic-bezier(.45, .1, .5, 1)' });
    }
    if (now.small) window.scrollTo({ top: scroller.getBoundingClientRect().top + window.scrollY + rest(i)[1] - window.innerHeight * 0.3, behavior: fly && !calm.matches ? 'smooth' : 'auto' });
    if (last) playing = false;
    card.innerHTML = '<div class="ex-stop"><span class="label">' + (i + 1) + ' of ' + walk.length + (w.at || w.part ? ' · ' + esc(byId[w.at || w.part].name) : ' · ' + (i && !last ? 'At the table' : 'A player')) + '</span><h2>' + esc(w.title) + '</h2><p>' + esc(w.say).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>') + '</p></div>' +
      (w.fact ? '<div class="ex-fact"><b>' + esc(w.fact[0]) + '</b><span>' + esc(w.fact[1]) + '</span></div>' : '') +
      '<div class="ex-keys"><button type="button" data-walk="' + (i - 1) + '"' + (i ? '' : ' disabled') + '>Back</button><button type="button" data-hold>' + (last ? 'Play again' : playing ? 'Pause' : 'Play') + '</button><button type="button" class="next" data-walk="' + (i + 1) + '"' + (last ? ' disabled' : '') + '>Next</button></div>' +
      '<i class="ex-far" style="transform:scaleX(' + n((i + 1) / walk.length * 100) / 100 + ')"></i><button type="button" class="ex-close" data-close aria-label="Stop following the text">×</button>';
    if (playing) timer = setTimeout(function () { if (open && stop === i) walkTo(i + 1, true); }, far + 5200);
  }
  function walking(on) {
    if (on === stop >= 0) return;
    clearTimeout(timer); stop = -1; playing = on && !calm.matches;
    el.classList.toggle('walking', on); svg.classList.toggle('walked', on);
    card.hidden = ball.hidden = !on;
    svg.querySelector('.ex-trail').innerHTML = ''; card.innerHTML = ''; lit = '';
    if (on) { stop = 0; layout(); light(''); walkTo(0); } else layout();
  }
  function hold() {
    if (stop === walk.length - 1) { playing = !calm.matches; walkTo(0); return; }
    playing = !playing;
    if (playing) walkTo(stop + 1, true); else walkTo(stop);
  }

  function pick(id) {
    var hash = '#gym-exploded' + (id ? '-' + id : '');
    if (location.hash !== hash) location.hash = hash;
  }
  function show(id) {
    var first = !open;
    open = true; el.hidden = false;
    if (first) {
      window.scrollTo(0, 0);
      if (!svg) build();
      ask();
      // It opens packed together and comes apart; straight to the end when the address already names a part.
      entered = !!id || calm.matches;
      svg.classList.toggle('packed', !entered); svg.classList.toggle('opening', !entered);
      layout();
      if (!entered) {
        settle(false);
        void svg.getBoundingClientRect();
        svg.classList.remove('packed');
        settle(true);
        setTimeout(function () { entered = true; svg.classList.remove('opening'); }, 900);
      }
    }
    nightTrends.hide();
    var all = id === 'trends', was = !trends.hidden;
    trends.hidden = !all; scroller.hidden = all; el.classList.toggle('trends', all);
    if (all) { walking(false); picked = ''; sheet.hidden = true; if (!was) { window.scrollTo(0, 0); if (usage.asked) nightTrends.draw(trends); } return; }
    if (was) { window.scrollTo(0, 0); layout(); }
    walking(id === 'walk');
    if (stop >= 0) { picked = ''; tell(); return; }
    picked = parts.some(function (p) { return p.id === id; }) ? id : '';
    light(picked); tell();
    // Narrow: the picture its line ends in comes into view above the words.
    if (picked && now && now.small) { var p = parts.filter(function (x) { return x.id === picked; })[0]; if (p.home) window.scrollTo({ top: scroller.getBoundingClientRect().top + window.scrollY + now.gyms[p.home][1] - 341 * now.gyms[p.home][2] - 8, behavior: calm.matches ? 'auto' : 'smooth' }); }
  }
  function hide() { if (open) { walking(false); open = false; el.hidden = true; picked = ''; } }

  function under(e, what) { var t = e.target.closest && e.target.closest('[data-' + what + ']'); return t && el.contains(t) ? t.getAttribute('data-' + what) : ''; }
  el.addEventListener('click', function (e) {
    if (e.target.closest('[data-close]')) { pick(''); return; }
    if (e.target.closest('[data-hold]')) { hold(); return; }
    var to = under(e, 'walk');
    if (to) { if (stop < 0) pick('walk'); else { playing = false; walkTo(+to, +to > stop); } return; }
    if (e.target.closest('.ex-trends, .ex-starts') || e.target.closest('.ex-walk') || (stop >= 0 && !under(e, 'part'))) return;
    var p = under(e, 'part'), g = under(e, 'gym');
    if (p) pick(p === picked && !e.target.closest('.ex-sheet') ? '' : p); else if (g && !picked) location.hash = '#gym-' + g; else if (!e.target.closest('.ex-sheet')) pick('');
  });
  el.addEventListener('pointerover', function (e) { if (e.pointerType === 'mouse' && !e.target.closest('.ex-sheet') && svg && stop < 0) light(under(e, 'part') || picked); });
  el.addEventListener('pointerleave', function () { if (svg && stop < 0) light(picked); });
  document.addEventListener('keydown', function (e) {
    if (!open || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') pick('');
    else if (!trends.hidden) return;
    else if (stop >= 0 && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); var to = stop + (e.key === 'ArrowRight' ? 1 : -1); playing = false; if (walk[to]) walkTo(to, to > stop); }
    else if ((e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('svg.ex')) { e.preventDefault(); var p = under(e, 'part'), g = under(e, 'gym'); if (p) pick(p === picked ? '' : p); else if (g) location.hash = '#gym-' + g; }
  });
  if (window.ResizeObserver) new ResizeObserver(function () { if (open && svg && size !== scroller.clientWidth + (narrow.matches ? '' : 'x' + scroller.clientHeight)) { layout(); if (stop < 0) light(picked); } }).observe(el);
  return { show: show, hide: hide };
})();
