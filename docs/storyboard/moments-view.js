// The Moments view: one picture of the gym at a time (gym.js), and a camera, a light and callouts that move over it as
// the times (moments.js) are pressed. The address keeps the place: #gym-play-scores. Steps link in and out.
(function () {
  'use strict';
  var DATA = JSON.parse(document.getElementById('story-data').textContent);
  var el = document.getElementById('moments');
  var anchors = DATA.moments;
  var VIEW = nightGym.VIEW;
  var PART = { before: 'Getting ready', arrive: 'Arriving', now: 'As it happens', after: 'Afterwards' };
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function rich(v) { return esc(v).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<em>$1</em>'); }
  function ic(name) { return '<i class="ic" style="--i:var(--i-' + name + ')"></i>'; }
  var steps = {};
  DATA.phases.forEach(function (p, i) { p.steps.forEach(function (s, j) { steps[s.id] = { n: (i + 1) + '.' + (j + 1), title: s.title }; }); });

  // Every app, and the times it has a part in, picture by picture.
  var apps = {};
  DATA.apps.groups.forEach(function (g) { g.apps.forEach(function (a) { apps[a.id] = { name: a.name, what: a.what, tour: [] }; }); });
  anchors.forEach(function (a) { a.shots.forEach(function (s) { (s.flow || []).forEach(function (f) { var tour = apps[f[0]].tour; if (!tour.some(function (t) { return t.shot === s; })) tour.push({ anchor: a, shot: s }); }); }); });

  el.innerHTML = '<div class="mo-anchors" role="group" aria-label="The three pictures">' + anchors.map(function (a) { return '<button type="button" data-anchor="' + a.id + '"><b>' + (a.short ? '<i class="full">' + esc(a.name) + '</i><i class="brief">' + esc(a.short) + '</i>' : esc(a.name)) + '</b><span>' + esc(a.when) + '</span></button>'; }).join('') + '<button type="button" class="mo-apps" data-apps><b>' + ic('link') + 'Follow an app</b><span>' + Object.keys(apps).length + ' of them, end to end</span></button></div>' +
    '<div class="mo-hold"><div class="stage" id="stage"><div class="cam" id="cam-gym"></div><div class="veil"></div><div class="cam" id="cam-glow"></div><div class="cam balls" id="cam-balls"></div><div class="cam" id="cam-over"></div><div class="pins" id="pins"></div><button type="button" class="whole" id="whole">' + ic('home') + 'Whole gym</button></div>' +
    '<div class="mo-times" id="mo-times" role="group" aria-label="Times"></div></div>' +
    '<div class="mo-panel" id="mo-panel" aria-live="polite"></div>';
  var stage = document.getElementById('stage'), gymCam = document.getElementById('cam-gym'), glowCam = document.getElementById('cam-glow');
  // Each picture is drawn once and holds still, which costs a browser nothing. What moves is apart from it: the balls
  // and the beads on the dotted lines, small pieces the graphics chip moves by itself, and over them the bubbles.
  var ballCam = document.getElementById('cam-balls'), overCam = document.getElementById('cam-over'), cams = [gymCam, glowCam, ballCam, overCam];
  var pins = document.getElementById('pins'), panel = document.getElementById('mo-panel'), times = document.getElementById('mo-times'), whole = document.getElementById('whole');
  var scenes = {}, anchor = null, shot = null, view = null, timer = 0, open = false;
  var follow = '', listing = false; // the app being followed; the list of apps in the panel

  function svg(inner, cls) { return '<svg class="' + cls + '" viewBox="' + [view.x, view.y, view.w, view.h].join(' ') + '" aria-hidden="true">' + inner + '</svg>'; }
  function has(item, tags) { return tags.some(function (t) { return item.tags.indexOf(t) >= 0; }); }

  // ---- The camera: a box of the picture, shaped like the stage ----
  function fit(b, room) {
    var r = stage.clientWidth / stage.clientHeight || 1.6, w = b.w * room, h = b.h * room;
    if (w / h < r) w = h * r; else h = w / r;
    return { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w: w, h: h };
  }
  function target() {
    var tags = shot.cam || shot.light;
    if (!tags) return fit(VIEW, 1);
    var b = shot.away ? nightGym.AWAY.box.slice() : [1e9, 1e9, -1e9, -1e9], here = ghosted();
    scenes[anchor.id].items.forEach(function (i) { if (i === here || has(i, tags)) { b[0] = Math.min(b[0], i.box[0]); b[1] = Math.min(b[1], i.box[1]); b[2] = Math.max(b[2], i.box[2]); b[3] = Math.max(b[3], i.box[3]); } });
    var small = stage.clientWidth < 700, least = small ? 330 : 470;
    var w = Math.max(b[2] - b[0], least), h = Math.max(b[3] - b[1], least * 0.55);
    var box = fit({ x: (b[0] + b[2] - w) / 2, y: (b[1] + b[3] - h) / 2, w: w, h: h }, shot.away ? 1.1 : small ? 1.3 : 1.42);
    var full = fit(VIEW, 1);
    if (box.w >= full.w * 0.94) return full;
    // Never look past the gym by more than a little.
    box.x = Math.min(Math.max(box.x, full.x - 20), full.x + full.w - box.w + 20);
    box.y = Math.min(Math.max(box.y, full.y - 20), full.y + full.h - box.h + 20);
    return box;
  }
  function bake(b) {
    view = b;
    cams.forEach(function (c) {
      c.style.transition = 'none'; c.style.transform = '';
      if (c !== ballCam) [].forEach.call(c.children, function (s) { s.setAttribute('viewBox', [b.x, b.y, b.w, b.h].join(' ')); });
    });
    placeBalls();
  }
  // Moves by a transform, which costs little, then draws the picture again at the new place so it is sharp.
  function moveTo(b) {
    clearTimeout(timer);
    var m = /matrix\(([^)]+)\)/.exec(getComputedStyle(gymCam).transform);
    if (m) {
      // Caught on the way: start from where it is.
      m = m[1].split(',').map(Number);
      var u = view.w / stage.clientWidth;
      bake({ x: view.x - m[4] * u / m[0], y: view.y - m[5] * u / m[0], w: view.w / m[0], h: view.h / m[0] });
    }
    if (calm.matches || !stage.clientWidth || (Math.abs(b.w - view.w) < 1 && Math.abs(b.x - view.x) < 1 && Math.abs(b.y - view.y) < 1)) { bake(b); return 0; }
    var s = view.w / b.w, px = stage.clientWidth / view.w;
    void gymCam.offsetWidth;
    cams.forEach(function (c) {
      c.style.transition = 'transform .95s cubic-bezier(.5, .05, .2, 1)';
      c.style.transform = 'translate(' + -(b.x - view.x) * px * s + 'px,' + -(b.y - view.y) * px * s + 'px) scale(' + s + ')';
    });
    timer = setTimeout(function () { bake(b); }, 1000);
    return 560;
  }

  // ---- The balls: all of them over the whole gym, or those that are lit. And beads along the dotted lines ----
  function placeBalls() {
    var field = ballCam.firstElementChild, k = stage.clientWidth / view.w;
    if (field) field.style.transform = 'scale(' + k + ') translate(' + -view.x + 'px,' + -view.y + 'px)';
  }
  function balls() {
    var up = scenes[anchor.id].items.filter(function (i) { return i.flight && (!shot.light || has(i, shot.light)); }).map(function (i) { return i.flight; });
    if (!calm.matches) [].forEach.call(glowCam.querySelectorAll('.glow:not(.out) .flow'), function (line) {
      var long = line.getTotalLength(), many = Math.max(1, Math.round(long / 130)), way = [], secs = long / 75;
      for (var i = 0; i <= 24; i++) { var q = line.getPointAtLength(long * i / 24); way.push([+q.x.toFixed(1), +q.y.toFixed(1)]); }
      for (var k = 0; k < many; k++) up.push({ way: way, secs: secs, late: secs * k / many, bead: true });
    });
    ballCam.innerHTML = '<div>' + up.map(function (f) { return '<i' + (f.bead ? ' class="bead"' : '') + ' style="transform:translate(' + f.way[0].join('px,') + 'px)"></i>'; }).join('') + '</div>';
    placeBalls();
    if (calm.matches) return;
    [].forEach.call(ballCam.firstElementChild.children, function (node, k) {
      var f = up[k];
      if (node.animate) node.animate(f.way.map(function (p) { return { transform: 'translate(' + p.join('px,') + 'px)' }; }), { duration: f.secs * 1000, delay: -f.late * 1000, iterations: Infinity });
    });
  }

  // ---- The light ----
  function arc(spots, names) {
    var p = names.map(function (k) { return spots[k]; });
    if (p.length > 2) return 'M' + p.map(function (q) { return q.join(' '); }).join('L');
    var a = p[0], b = p[1];
    return 'M' + a.join(' ') + 'Q' + (a[0] + b[0]) / 2 + ' ' + (Math.min(a[1], b[1]) - 70) + ' ' + b.join(' ');
  }
  // Words and numbers inside the picture are drawn larger on a phone.
  function grow() { return stage.clientWidth < 700 ? 1.45 : 1; }
  // The person a moment shows away from the club: a ghost at the place they will have in the gym.
  function ghosted() {
    var sc = scenes[anchor.id], at = shot.away && shot.away.as && sc.spots[shot.away.as].join();
    return at ? sc.items.filter(function (i) { return i.at === at; })[0] : null;
  }
  // Their messages, as on a phone: me on the right, the club or a friend on the left, or a page they have open.
  var FACES = { a: ['#a86f45', '#111'], b: ['#f0cdaa', '#777'], c: ['#e2b48c', '#3b2a20'] };
  function messages(say, title) {
    var at = nightGym.AWAY.say, y = 0, s = '', left = -232;
    for (var i = say.length - 1; i >= 0; i--) {
      var from = say[i][0], mine = from === 'me', card = from === 'page', w = Math.max(card ? say[i][2].length : 0, say[i][1].length) * 7.5 + 24, h = card ? 42 : 27, x = mine ? -w : left + (card ? 0 : 27);
      y -= h;
      s = '<g class="pop" style="animation-delay:' + (0.45 + i * 0.5) + 's"><rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + (card ? 7 : 13) + '" fill="' + (mine ? '#1f7cf2' : '#fff') + '"/>' +
        (mine ? '<path d="M-14 ' + (y + h - 7) + 'q4 7 13 8q-6-6-5-16z" fill="#1f7cf2"/>' : '') +
        (card ? '<text x="' + (x + 12) + '" y="' + (y + 16) + '" font-size="11.5" font-weight="700" fill="#0b57c2">' + esc(say[i][1]) + '</text><text x="' + (x + 12) + '" y="' + (y + 33) + '" font-size="14" font-weight="700" fill="#14213a">' + esc(say[i][2]) + '</text>' :
          '<text x="' + (x + w / 2) + '" y="' + (y + 18.4) + '" text-anchor="middle" font-size="14" font-weight="650" fill="' + (mine ? '#fff' : '#14213a') + '">' + esc(say[i][1]) + '</text>') +
        (from === 'club' ? '<circle cx="' + (left + 11) + '" cy="' + (y + 14) + '" r="11" fill="#17386d" stroke="#fff" stroke-width="1.2"/><circle cx="' + (left + 11) + '" cy="' + (y + 14) + '" r="4.4" fill="#f58220"/>' : '') +
        (FACES[from] ? '<circle cx="' + (left + 11) + '" cy="' + (y + 14) + '" r="11" fill="' + FACES[from][0] + '"/><path d="M' + left + ' ' + (y + 12) + 'a11 11 0 0 1 22 0z" fill="' + FACES[from][1] + '"/>' : '') + '</g>' + s;
      y -= 6;
    }
    // Large enough to read however far out the camera is.
    var big = Math.max(1, grow() > 1 ? Math.min(1.6, target().w / stage.clientWidth * 0.82) : Math.min(1.4, target().w / 760));
    return '<g transform="translate(' + at[0] + ' ' + (at[1] + (big - 1) * 45) + ') scale(' + big.toFixed(2) + ')"><text x="' + left + '" y="' + (y - 2) + '" font-size="12.5" font-weight="700" fill="#ffe2a0">' + esc(title) + '</text>' + s + '</g>';
  }
  // A place nobody has taken yet.
  function missing(q) { return '<g class="ghost" transform="translate(' + q[0] + ' ' + (q[1] + 48) + ')" fill="#ffffff26" stroke="#ffd36b" stroke-width="2" stroke-dasharray="4 3"><path d="M-7-15V0M7-15V0"/><rect x="-8" y="-36" width="16" height="21" rx="7"/><circle cy="-43" r="7"/></g>'; }
  function outside(line) {
    if (!shot.away) return '';
    var here = ghosted(), to = shot.away.as && scenes[anchor.id].spots[shot.away.as], s = '', from = [nightGym.AWAY.x - 30, nightGym.AWAY.y - 8];
    if (to && line) {
      var d = 'M' + from.join(' ') + 'Q' + (from[0] * 0.55 + to[0] * 0.45) + ' ' + (Math.max(from[1], to[1] - 40) + 14) + ' ' + (to[0] + 9) + ' ' + (to[1] - 4);
      return '<path class="flow-under" d="' + d + '"/><path class="flow" d="' + d + '"/>';
    }
    if (line) return '';
    if (here) s += '<g class="ghosted">' + here.svg + '</g>'; else if (to) s += missing(to);
    return s + '<g class="faraway">' + nightGym.away(here && here.who) + '</g>' + messages(shot.away.say, shot.away.title);
  }
  function bubble(at, words, i) {
    var w = words.length * 7.3 + 22;
    return '<g transform="translate(' + at[0] + ' ' + (at[1] - 8) + ') scale(' + grow() + ')"><g class="pop" style="animation-delay:' + (0.5 + i * 0.35) + 's"><path d="M-5-9L0 0L6-9z" fill="#fff"/><rect x="' + -w / 2 + '" y="-33" width="' + w + '" height="25" rx="12" fill="#fff"/><text y="-16" text-anchor="middle" font-size="13.5" font-weight="650" fill="#14213a">' + esc(words) + '</text></g></g>';
  }
  // What is lit, and what is drawn over it.
  function glow() {
    if (!shot.light) return ['', ''];
    var sc = scenes[anchor.id], lit = '', s = '', here = ghosted();
    sc.items.forEach(function (i) {
      if (i === here || !has(i, shot.light)) return;
      var group = shot.numbers && i.tags[0] === 'table' && (/group-(\d)/.exec(i.tags.join(' ')) || [])[1];
      var cls = group ? 'g' + group : shot.gold && i.tags[0] === 'table' && i.tags.indexOf(shot.gold) >= 0 ? 'gold' : '';
      lit += (cls ? '<g class="' + cls + '">' : '') + (i.tags[0] === 'wall' ? nightGym.wall(shot.wall || anchor.base) : i.svg) + (cls ? '</g>' : '');
    });
    (shot.path || []).forEach(function (names) { var d = arc(sc.spots, names); lit += '<path class="flow-under" d="' + d + '"/><path class="flow" d="' + d + '"/>'; });
    if (shot.numbers) Object.keys(nightGym.GROUPS).forEach(function (id) {
      var g = nightGym.GROUPS[id], p = sc.spots['table-' + id];
      s += '<g transform="translate(' + p[0] + ' ' + (p[1] - 6) + ') scale(' + grow() + ')"><g class="pop" style="animation-delay:' + (0.35 + g * 0.13) + 's"><circle r="13" fill="#fff" stroke="#0c2347" stroke-width="1.5"/><text y="5.6" text-anchor="middle" font-size="16" font-weight="800" fill="#0c2347">' + g + '</text></g></g>';
    });
    if (shot.ghost) s += missing(sc.spots[shot.ghost]);
    (shot.bubbles || []).forEach(function (b, i) {
      // A coach's words go above the nameplate.
      var at = sc.spots[b[0]], up = /^coach/.test(b[0]) ? 22 * (grow() > 1 ? 1.5 : 1) : 0;
      s += bubble([at[0], at[1] - up], b[1], i);
    });
    return [lit + outside(true), s + outside()];
  }
  function light() {
    var inner = glow(), fresh = [];
    [glowCam, overCam].forEach(function (cam, k) {
      [].forEach.call(cam.children, function (old) { old.classList.add('out'); setTimeout(function () { old.remove(); }, 560); });
      if (!inner[k]) return;
      cam.insertAdjacentHTML('beforeend', svg(inner[k], 'glow out ' + anchor.id));
      fresh.push(cam.lastElementChild);
    });
    if (fresh.length) void stage.offsetWidth;
    fresh.forEach(function (now) { now.classList.remove('out'); });
    balls();
    stage.setAttribute('data-anchor-scene', anchor.id);
    stage.classList.toggle('lit', !!shot.light);
    stage.classList.toggle('night', !!shot.night);
    var base = gymCam.lastElementChild;
    // Someone who is not here yet is not in the still picture either.
    var here = shot.light && ghosted(), k = here ? scenes[anchor.id].items.indexOf(here) : -1;
    [].forEach.call(base.querySelectorAll('[data-who]'), function (g) { g.style.visibility = +g.getAttribute('data-who') === k ? 'hidden' : ''; });
  }
  function empty() { cams.forEach(function (c) { c.innerHTML = ''; }); }
  function scene() {
    var sc = scenes[anchor.id] || (scenes[anchor.id] = nightGym.draw(anchor.id));
    [].forEach.call(gymCam.children, function (old) { old.classList.add('out'); setTimeout(function () { old.remove(); }, 520); });
    gymCam.insertAdjacentHTML('beforeend', svg(sc.room + sc.items.map(function (i, k) { return i.tags[0] === 'wall' ? nightGym.wall(anchor.base) : i.who ? '<g data-who="' + k + '">' + i.svg + '</g>' : i.svg; }).join(''), 'gym out ' + anchor.id));
    var now = gymCam.lastElementChild;
    void now.getBoundingClientRect();
    now.classList.remove('out');
  }

  // ---- The callouts: labels on a wide stage, numbers on a phone (the words are in the panel) ----
  function drawPins(b) {
    var W = stage.clientWidth, H = stage.clientHeight, spots = scenes[anchor.id].spots, small = W < 700, lines = '', html = '';
    var at = (shot.pins || []).map(function (p) { var s = spots[p.at], feet = shot.away && shot.away.as === p.at ? 44 : 0; return [(s[0] - b.x) / b.w * W, (s[1] + feet - b.y) / b.h * H]; });
    (shot.pins || []).forEach(function (p, i) {
      var tag = p.go ? 'button type="button" data-go="' + p.go + '"' : 'span';
      html += small ? '<' + tag + ' class="dot" style="transform:translate(' + Math.round(Math.min(Math.max(at[i][0], 16), W - 16)) + 'px,' + Math.round(Math.min(Math.max(at[i][1], 16), H - 16)) + 'px)"' + (p.go ? ' aria-label="' + esc(p.name) + '"' : '') + '>' + (i + 1) + '</' + tag.split(' ')[0] + '>' :
        '<' + tag + ' class="pin"><i>' + (i + 1) + '</i>' + esc(p.name) + '</' + tag.split(' ')[0] + '>';
    });
    pins.innerHTML = '<svg aria-hidden="true"></svg>' + html;
    if (small) return;
    var put = [];
    [].forEach.call(pins.querySelectorAll('.pin'), function (node, i) {
      var to = shot.pins[i].to || [0, -80], w = node.offsetWidth, h = node.offsetHeight;
      var x = Math.min(Math.max(at[i][0] + to[0] - w / 2, 12), W - w - 12), y = Math.min(Math.max(at[i][1] + to[1] - h / 2, 12), H - h - 12);
      if (!whole.hidden && y < 58 && x < 150) y = 58;
      put.forEach(function (o) { if (x < o.x + o.w + 8 && x + w + 8 > o.x && y < o.y + h + 6 && y + h + 6 > o.y) y = o.y + (y >= o.y ? h + 8 : -h - 8); });
      put.push({ x: x, y: y, w: w });
      node.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
      var end = [Math.min(Math.max(at[i][0], x + 18), x + w - 18), y + h / 2];
      lines += '<path d="M' + at[i].map(Math.round).join(' ') + 'L' + end.map(Math.round).join(' ') + '" stroke="#ffd36b" stroke-width="2"/><circle cx="' + Math.round(at[i][0]) + '" cy="' + Math.round(at[i][1]) + '" r="5" fill="#ffd36b" stroke="#0c2347" stroke-width="1.6"/>';
    });
    pins.firstElementChild.innerHTML = lines;
  }
  var pinTimer = 0;
  function showPins(b, wait) {
    clearTimeout(pinTimer);
    pins.classList.add('out');
    pinTimer = setTimeout(function () { drawPins(b); pins.classList.remove('out'); }, wait);
  }

  // ---- The words ----
  // What Next and Back walk through: the picture's times, or those of the app being followed.
  function list() { return follow ? apps[follow].tour : anchor.shots.map(function (s) { return { anchor: anchor, shot: s }; }); }
  function place() { var l = list(); for (var i = 0; i < l.length; i++) if (l[i].shot === shot) return i; return 0; }
  // On a phone the words are under the picture, which stays in view: a new time starts from its first line.
  function toTop(always) {
    if (window.innerWidth > 860) return;
    var top = panel.getBoundingClientRect().top - (always ? stage.parentNode.offsetHeight : times.getBoundingClientRect().bottom);
    if (always || top < 0) window.scrollBy({ top: top - 12, behavior: calm.matches || !always ? 'auto' : 'smooth' });
  }
  function drawApps() {
    panel.innerHTML = '<div class="mo-when">Follow an app</div><h2>Every app in a club night</h2><p>Pick one to walk through every time it has a part in, across the three pictures.</p>' +
      DATA.apps.groups.map(function (g) { return '<div class="mo-group"><span class="label">' + esc(g.name) + '</span>' + g.apps.map(function (a) { var n = apps[a.id].tour.length; return '<button type="button" data-app="' + a.id + '"><b>' + esc(a.name) + '</b><i>' + n + (n === 1 ? ' time' : ' times') + '</i><span>' + esc(a.what) + '</span></button>'; }).join('') + '</div>'; }).join('') +
      '<div class="mo-group"><span class="label">Not in these pictures</span>' + DATA.apps.outside.map(function (o) { return '<p><b>' + esc(o.name) + '</b> ' + esc(o.why) + '</p>'; }).join('') + '</div>' +
      '<div class="mo-move one"><button type="button" data-apps>Close the list</button></div>';
    panel.scrollTop = 0;
  }
  function drawFlow() {
    if (!shot.flow) return '';
    return '<div class="mo-chain"><span class="label">How it connects</span><ol>' + shot.flow.map(function (f) { return '<li' + (f[0] === follow ? ' class="on"' : '') + '><button type="button" data-app="' + f[0] + '" title="Follow this app">' + esc(apps[f[0]].name) + '</button><span>' + rich(f[1]) + '</span></li>'; }).join('') + '</ol></div>';
  }
  // Known issues of the guide that this time shows, in the words written with the issue.
  function drawIssues() {
    return (shot.issues || []).map(function (i) { return '<p class="mo-gap"><a class="label" href="#issue-' + i.id + '">' + (i.kind === 'design-gap' ? 'Not connected yet' : 'Known issue') + '</a> ' + rich(i.text) + '</p>'; }).join('');
  }
  function drawPanel() {
    if (listing) { drawApps(); return; }
    var i = place(), n = list().length;
    panel.innerHTML = '<div class="mo-when"><span class="part ' + shot.part + '">' + PART[shot.part] + '</span>' + esc(shot.time) + '</div><h2>' + esc(shot.title) + '</h2><p>' + rich(shot.text) + '</p>' +
      '<ol class="mo-list">' + shot.pins.map(function (p, k) { return '<li><i>' + (k + 1) + '</i><span><b>' + esc(p.name) + '</b> ' + rich(p.text) + '</span></li>'; }).join('') + '</ol>' +
      drawFlow() + drawIssues() +
      (shot.why ? '<p class="mo-why"><span class="label">' + esc(anchor.whyLabel) + '</span> ' + rich(shot.why) + '</p>' : '') +
      (shot.jump ? '<a class="mo-jump" href="#gym-' + shot.jump[0] + '-' + shot.jump[1] + '">' + esc(shot.jump[2]) + '</a>' : '') +
      (shot.steps.length ? '<div class="mo-steps"><span class="label">In the step-by-step guide</span>' + shot.steps.map(function (id) { return '<a href="#' + id + '"><b>' + steps[id].n + '</b><span>' + esc(steps[id].title) + '</span></a>'; }).join('') + '</div>' : '') +
      '<div class="mo-move"><button type="button" data-move="-1"' + (i ? '' : ' disabled') + '>Back</button><button type="button" class="next" data-move="1">' + (i < n - 1 ? 'Next' : 'Whole gym') + '</button></div>';
    panel.scrollTop = 0;
  }
  // The bar: the whole gym, then each part of the evening, with the times of the part being read opened out. While an
  // app is followed, only its times, with the picture each one is in.
  var drawn = '';
  function drawTimes() {
    var key = follow || anchor.id + shot.part;
    if (key === drawn) return;
    drawn = key;
    function time(s, a) { return '<button type="button" class="k-' + s.part + '" data-shot="' + s.id + '" data-in="' + a.id + '"><b>' + esc(s.label) + '</b><span>' + esc(follow ? a.short || a.name : s.time) + '</span></button>'; }
    if (follow) times.innerHTML = '<button type="button" class="mo-stop" data-stop><b>' + esc(apps[follow].name) + '</b><span>Stop following</span></button>' + apps[follow].tour.map(function (t) { return time(t.shot, t.anchor); }).join('');
    else times.innerHTML = time(anchor.shots[0], anchor) + Object.keys(PART).map(function (part) {
      var in_ = anchor.shots.filter(function (s) { return s.part === part && s.id !== 'all'; });
      if (!in_.length) return '';
      return part === shot.part ? '<div class="mo-part" role="group" aria-label="' + PART[part] + '">' + in_.map(function (s) { return time(s, anchor); }).join('') + '</div>' : '<button type="button" class="mo-fold k-' + part + '" data-shot="' + in_[0].id + '" data-in="' + anchor.id + '" data-fold><b>' + PART[part] + '</b><span>' + in_.length + (in_.length === 1 ? ' time' : ' times') + '</span></button>';
    }).join('');
    times.scrollLeft = 0;
  }
  function press() {
    [].forEach.call(el.querySelectorAll('[data-anchor]'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-anchor') === anchor.id)); });
    var appsButton = el.querySelector('.mo-apps');
    appsButton.setAttribute('aria-pressed', String(listing || !!follow));
    appsButton.lastElementChild.textContent = follow ? 'Now: ' + apps[follow].name : Object.keys(apps).length + ' of them, end to end';
    [].forEach.call(times.querySelectorAll('[data-shot]:not([data-fold])'), function (b) {
      var on = b.getAttribute('data-shot') === shot.id && b.getAttribute('data-in') === anchor.id;
      b.setAttribute('aria-pressed', String(on));
      if (on) times.scrollTo({ left: times.scrollLeft + b.getBoundingClientRect().left - times.getBoundingClientRect().left - (times.clientWidth - b.offsetWidth) / 2, behavior: calm.matches ? 'auto' : 'smooth' });
    });
    whole.hidden = !shot.light;
  }

  function show(anchorId, shotId, app) {
    var a = anchors.filter(function (x) { return x.id === anchorId; })[0] || anchors[0];
    var s = a.shots.filter(function (x) { return x.id === shotId; })[0] || a.shots[0];
    app = apps[app] && apps[app].tour.some(function (t) { return t.shot === s; }) ? app : '';
    var turned = a !== anchor, same = !turned && s === shot;
    if (same && app === follow && !listing) return;
    anchor = a; shot = s; follow = app; listing = false;
    if (!view) view = fit(VIEW, 1);
    if (turned) scene();
    drawTimes(); press(); drawPanel(); toTop(false);
    if (same) return;
    light();
    var b = target();
    showPins(b, Math.max(moveTo(b), 60));
  }
  function go(a, s, app) {
    var hash = '#gym-' + a + (s && s !== 'all' ? '-' + s : '') + (app ? '-' + app : '');
    if (location.hash !== hash) location.hash = hash; else show(a, s, app);
  }
  // Follow an app from here when it has a part in this time, else from its first.
  function start(app) {
    var tour = apps[app].tour, t = tour.filter(function (x) { return x.shot === shot && !listing; })[0] || tour[0];
    go(t.anchor.id, t.shot.id, app);
  }
  function step(by) {
    var l = list(), t = l[place() + by];
    if (t) go(t.anchor.id, t.shot.id, follow); else if (by > 0) go(anchor.id);
  }

  // ---- Which view: #gym… is this one, anything else the steps ----
  var looks = document.querySelectorAll('.look a'), exploded = false;
  function route() {
    var m = /^#gym(?:-(\w+))?(?:-(\w+))?(?:-(\w+))?$/.exec(location.hash), was = open, before = open || exploded;
    exploded = !!m && m[1] === 'exploded';
    open = !!m && !exploded;
    document.body.classList.toggle('moments', open || exploded);
    document.body.classList.toggle('exploded', exploded);
    el.hidden = !open;
    var here = exploded ? '#gym-exploded' : open ? '#gym' : '#steps';
    [].forEach.call(looks, function (a) { if (a.getAttribute('href') === here) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (was && !open) {
      clearTimeout(timer); clearTimeout(pinTimer);
      empty(); anchor = shot = null;
    }
    if (exploded) nightExploded.show(m[2], m[3]); else nightExploded.hide();
    if (open) {
      if (!was) { window.scrollTo(0, 0); view = null; anchor = shot = null; drawn = ''; empty(); }
      show(m[1], m[2], m[3]);
    } else if (before && !exploded) {
      var to = document.getElementById(location.hash.slice(1));
      if (to) to.scrollIntoView(); else window.scrollTo(0, 0);
    }
  }
  el.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) { if (e.target.closest('#stage') && shot.light) go(anchor.id); return; }
    if (b.id === 'whole') go(anchor.id);
    else if (b.hasAttribute('data-apps')) { listing = !listing; drawPanel(); press(); toTop(listing); }
    else if (b.dataset.app) start(b.dataset.app);
    else if (b.hasAttribute('data-stop')) go(anchor.id, shot.id);
    else if (b.dataset.anchor) go(b.dataset.anchor);
    else if (b.dataset.shot) go(b.dataset.in, b.dataset.shot, follow);
    else if (b.dataset.go) go(anchor.id, b.dataset.go);
    else if (b.dataset.move) step(+b.dataset.move);
  });
  document.addEventListener('keydown', function (e) {
    if (!open || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'Escape') go(anchor.id);
  });
  // A swipe across the picture goes to the next time.
  var from = null;
  stage.addEventListener('touchstart', function (e) { from = e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
  stage.addEventListener('touchend', function (e) {
    if (!from) return;
    var dx = e.changedTouches[0].clientX - from[0], dy = e.changedTouches[0].clientY - from[1];
    from = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > 2 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
  }, { passive: true });
  if (window.ResizeObserver) new ResizeObserver(function () { if (open && shot && stage.clientWidth) { clearTimeout(timer); var b = target(); bake(b); showPins(b, 0); } }).observe(stage);
  window.addEventListener('hashchange', route);
  route();
})();
