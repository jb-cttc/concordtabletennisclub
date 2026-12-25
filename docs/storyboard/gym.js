// The gym, drawn by code for the guide's Moments view: three fixed pictures (a round robin night, set up and pack up, coaching
// and open play). The room follows the table map on the Player board (FLOOR in apps-script/PlayerBoard.html, 960 x 710),
// so tables, doors, the sign-in desk and the RR sheets table are where the projector shows them. Everyone is made up.
// Each thing drawn is an item with tags; docs/storyboard/moments.js names the tags to light and the spots to point at,
// and the build fails when a name is not in the picture.
var nightGym = (function () {
  'use strict';
  var C = 0.866, U = 25, OX = 505, OY = 205;
  var F = 33.6; // map units to one unit of floor
  function mx(x) { return (x - 90) / F; }
  function my(y) { return (y - 60) / F; }
  var W = 25, D = 18.75, TW = 3.4, TD = 1.6;
  // Each table's place on the Player board's map: [id, x, y, height]. The build fails when the two differ.
  var FLOOR = [['a', 140, [100, 185, 270, 355, 440], 66], ['b', 395, [100, 185, 270, 355, 440], 66], ['c', 660, [92, 172, 252, 332, 412, 492], 62]].reduce(function (all, col) {
    return all.concat(col[2].map(function (y, i) { return [col[0] + (i + 1), col[1], y, col[3]]; }));
  }, []);
  var TABLES = {};
  FLOOR.forEach(function (t) { TABLES[t[0]] = { x: mx(t[1] + 100) - TW / 2, y: my(t[2] + t[3] / 2) - TD / 2 }; });
  var GROUPS = { a5: 1, b5: 1, a4: 2, b4: 2, a3: 3, b3: 3, b1: 4, b2: 4, c1: 5, c2: 5, c3: 6, c4: 6 };
  var IDS = Object.keys(TABLES);
  var SKIN = ['#e2b48c', '#a86f45', '#f0cdaa', '#7a4c2e'], HAIR = ['#3b2a20', '#111', '#b98a4a', '#777'];
  var SHIRT = ['#0b57c2', '#b92e0c', '#17713f', '#6b4bb8', '#22304d'];
  var CREW = '#e0a21b', COACH = '#17713f';

  // Every point drawn widens the current item's box, which the camera uses to frame what is lit.
  var box = null;
  function P(x, y, z) {
    var p = [OX + (x - y) * C * U, OY + (x + y) * 0.5 * U - (z || 0) * U];
    if (box) { box[0] = Math.min(box[0], p[0]); box[1] = Math.min(box[1], p[1]); box[2] = Math.max(box[2], p[0]); box[3] = Math.max(box[3], p[1]); }
    return p;
  }
  function n(v) { return +v.toFixed(1); }
  function pts(list) { return list.map(function (p) { return n(p[0]) + ',' + n(p[1]); }).join(' '); }
  function poly(list, fill, stroke, extra) { return '<polygon points="' + pts(list) + '" fill="' + fill + '"' + (stroke ? ' stroke="' + stroke + '" stroke-width="1.4" stroke-linejoin="round"' : '') + (extra ? ' ' + extra : '') + '/>'; }
  function line(a, b, stroke, width) { return '<path d="M' + n(a[0]) + ' ' + n(a[1]) + 'L' + n(b[0]) + ' ' + n(b[1]) + '" stroke="' + stroke + '" stroke-width="' + width + '" stroke-linecap="round"/>'; }
  // A box standing on the floor at z: top, front and side.
  function block(x, y, z, w, d, h, top, front, side, stroke) {
    return poly([P(x, y + d, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x, y + d, z + h)], front, stroke) +
      poly([P(x + w, y, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x + w, y, z + h)], side, stroke) +
      poly([P(x, y, z + h), P(x + w, y, z + h), P(x + w, y + d, z + h), P(x, y + d, z + h)], top, stroke);
  }
  function shadow(x, y, w, d) { return poly([P(x + 0.2, y + 0.3), P(x + w + 0.4, y + 0.3), P(x + w + 0.4, y + d + 0.4), P(x + 0.2, y + d + 0.4)], '#0c234722'); }

  // The sign-in desk stands at an angle in the corner: u runs along it, v toward the corner.
  var turn = 24 * Math.PI / 180;
  function dq(u, v) { return [mx(112) + (u * Math.cos(turn) - v * Math.sin(turn)) / F, my(590) + (u * Math.sin(turn) + v * Math.cos(turn)) / F]; }
  function rect(u, v, w, d) { return [dq(u, v), dq(u + w, v), dq(u + w, v + d), dq(u, v + d)]; }
  function prism(base, z, h, top, sides, stroke) {
    var faces = base.map(function (p, i) { var q = base[(i + 1) % base.length]; return { p: p, q: q, nx: q[1] - p[1], v: q[1] - p[1] + p[0] - q[0] }; }).filter(function (f) { return f.v > 0.01; });
    faces.sort(function (a, b) { return (a.p[0] + a.p[1] + a.q[0] + a.q[1]) - (b.p[0] + b.p[1] + b.q[0] + b.q[1]); });
    return faces.map(function (f) { return poly([P(f.p[0], f.p[1], z), P(f.q[0], f.q[1], z), P(f.q[0], f.q[1], z + h), P(f.p[0], f.p[1], z + h)], f.nx > 0 ? sides[1] : sides[0], stroke); }).join('') +
      poly(base.map(function (p) { return P(p[0], p[1], z + h); }), top, stroke);
  }

  // ---- The screen on the wall, in the phases the Player board really has ----
  function wall(phase) {
    box = null;
    var a = P(7.5, 0, 4.95), w = 11 * U, h = 3.9 * U, g = '<g transform="matrix(' + C + ',.5,0,1,' + n(a[0]) + ',' + n(a[1]) + ')"><rect x="-5" y="-5" width="' + (w + 10) + '" height="' + (h + 10) + '" fill="#14213a"/>';
    // Nothing is shown on a coaching night: the plain screen.
    if (phase === 'plain') return g.replace('#14213a', '#c9d4e6') + '<rect width="' + w + '" height="' + h + '" fill="#fbfcfe"/></g>';
    if (phase === 'off') return g + '<rect width="' + w + '" height="' + h + '" fill="#22304d"/></g>';
    var pill = { names: 'Signing in', map: 'Sheets printed', live: 'Live scores', rules: '', notices: 'Club notices', spotlight: 'Live scores' }[phase];
    g += '<rect width="' + w + '" height="' + h + '" fill="#f2f5fa"/><rect width="' + w + '" height="17" fill="#0c2347"/><circle cx="11" cy="8.5" r="5" fill="#f58220"/><text x="21" y="12.5" font-size="10.5" font-weight="800" fill="#fff">Round Robin</text>' +
      (pill ? '<rect x="' + (w - 72) + '" y="3.5" width="66" height="10" rx="5" fill="#ffffff26"/><circle cx="' + (w - 65) + '" cy="8.5" r="2" fill="#5fd39a"/><text x="' + (w - 60) + '" y="11.3" font-size="7.5" font-weight="700" fill="#fff">' + pill + '</text>' : '');
    var i, r;
    if (phase === 'rules') {
      return g + '<rect x="14" y="26" width="' + (w - 28) + '" height="62" rx="5" fill="#0c2347"/><circle cx="34" cy="50" r="5" fill="#e5533a"/><text x="48" y="55" font-size="17" font-weight="800" fill="#fff">All tables open</text><text x="48" y="73" font-size="11" fill="#c9d8f0">Play on any table</text></g>';
    }
    if (phase === 'notices') {
      g += '<rect x="8" y="25" width="128" height="62" rx="4" fill="#0c2347"/><text x="17" y="44" font-size="12.5" font-weight="800" fill="#ffd36b">This Saturday</text><text x="17" y="60" font-size="11.5" font-weight="700" fill="#fff">10 tables max</text><text x="17" y="76" font-size="9" fill="#c9d8f0">Round robin at 3:30</text><rect x="144" y="25" width="123" height="62" rx="4" fill="#fff"/>';
      for (r = 0; r < 4; r++) for (i = 0; i < 7; i++) g += '<rect x="' + (149 + i * 16.4) + '" y="' + (31 + r * 13.4) + '" width="14" height="11" rx="2" fill="' + (r === 2 && i === 6 ? '#f3c14b' : i === 1 || i === 3 || i > 4 ? '#bfe3cd' : '#e6ebf3') + '"' + (r === 1 && i === 3 ? ' stroke="#c8452a" stroke-width="2"' : '') + '/>';
      return g + '</g>';
    }
    if (phase === 'spotlight') {
      g += '<rect x="6" y="22" width="178" height="70" rx="2" fill="#fff"/><rect x="6" y="22" width="178" height="14" fill="#17386d"/><text x="12" y="32.4" font-size="9.5" font-weight="800" fill="#fff">Group 3</text><rect x="190" y="22" width="79" height="70" rx="2" fill="#fff"/>';
      for (r = 0; r < 5; r++) g += '<rect x="13" y="' + (42 + r * 9.6) + '" width="' + (66 + (r * 19) % 36) + '" height="5.4" rx="1" fill="' + (r ? '#33415c' : '#17713f') + '"/><rect x="160" y="' + (42 + r * 9.6) + '" width="17" height="5.4" rx="1" fill="#f3c14b"/>';
      for (r = 0; r < 9; r++) g += '<rect x="195" y="' + (27 + r * 7.1) + '" width="' + (32 + (r * 13) % 20) + '" height="3" fill="#8d9ab0"/><rect x="257" y="' + (27 + r * 7.1) + '" width="7" height="3" fill="#0b57c2"/>';
      return g + '</g>';
    }
    if (phase === 'map') {
      g += '<rect x="6" y="22" width="112" height="70" rx="2" fill="#fff"/><rect x="6" y="22" width="112" height="13" fill="#17386d"/><text x="11" y="31.6" font-size="8.5" font-weight="800" fill="#fff">Group 3</text>';
      for (r = 0; r < 6; r++) g += '<rect x="12" y="' + (40 + r * 8.4) + '" width="' + (52 + (r * 17) % 34) + '" height="4.4" rx="1" fill="#33415c"/>';
      g += '<rect x="124" y="22" width="145" height="70" rx="2" fill="#fff"/><rect x="124" y="22" width="145" height="13" fill="#17386d"/><text x="129" y="31.6" font-size="8.5" font-weight="800" fill="#fff">Group 3 plays here</text>';
      IDS.forEach(function (id) {
        var t = TABLES[id];
        g += '<rect x="' + n(134 + t.x * 5) + '" y="' + n(37 + t.y * 3.1) + '" width="20" height="4.6" rx="1" fill="' + (GROUPS[id] === 3 ? '#e0a21b' : '#b3bfd2') + '"' + (GROUPS[id] === 3 ? '' : '') + '/>';
      });
      return g + '</g>';
    }
    for (i = 0; i < 6; i++) {
      var x = 6 + (i % 3) * 90, y = 22 + Math.floor(i / 3) * 38;
      g += '<rect x="' + x + '" y="' + y + '" width="84" height="35" rx="2" fill="#fff"/><rect x="' + x + '" y="' + y + '" width="84" height="8.5" fill="#17386d"/><text x="' + (x + 4) + '" y="' + (y + 7) + '" font-size="6.6" font-weight="700" fill="#fff">Group ' + (i + 1) + '</text>';
      for (r = 0; r < (phase === 'names' ? 2 + (i * 5) % 3 : 4); r++) {
        g += '<rect x="' + (x + 4) + '" y="' + (y + 12 + r * 5.6) + '" width="' + (36 + (i * 7 + r * 11) % 18) + '" height="2.7" fill="' + (phase === 'live' && !r ? '#17713f' : '#8d9ab0') + '"/>';
        if (phase === 'live') g += '<rect x="' + (x + 70) + '" y="' + (y + 12 + r * 5.6) + '" width="9" height="2.7" fill="' + (r % 2 ? '#f3c14b' : '#c2ccdb') + '"' + (i === 2 && r === 1 ? '' : '') + '/>';
      }
    }
    return g + '</g>';
  }

  // Curves through c (end, bend, end, bend, end…) as 33 points, each as far along as the last.
  function even(c) {
    var fine = [c[0]], far = [0], out = [], k = 0;
    for (var i = 0; i + 2 < c.length; i += 2) for (var s = 1; s <= 24; s++) {
      var u = s / 24, v = 1 - u, last = fine[fine.length - 1], p = [0, 1].map(function (a) { return v * v * c[i][a] + 2 * u * v * c[i + 1][a] + u * u * c[i + 2][a]; });
      far.push(far[far.length - 1] + Math.sqrt(Math.pow(p[0] - last[0], 2) + Math.pow(p[1] - last[1], 2))); fine.push(p);
    }
    for (var j = 0; j <= 32; j++) {
      while (k < far.length - 2 && far[k + 1] < far[far.length - 1] * j / 32) k++;
      var w = (far[far.length - 1] * j / 32 - far[k]) / (far[k + 1] - far[k] || 1);
      out.push([n(fine[k][0] + (fine[k + 1][0] - fine[k][0]) * w), n(fine[k][1] + (fine[k + 1][1] - fine[k][1]) * w)]);
    }
    return out;
  }

  // ---- People ----
  // A person standing at 0,0: body, head, and what they hold or wear.
  function figure(shirt, o) {
    var tall = o.tall || 1, h = o.sit ? 21.6 : 30, skin = o.skin || SKIN[0], hair = o.hair || HAIR[0], s = '';
    s += '<path d="M-3.4-1V' + -h * 0.5 + 'M3.4-1V' + -h * 0.5 + '" stroke="#22304d" stroke-width="4.4" stroke-linecap="round"/><rect x="-7" y="' + n(-h - 5) + '" width="14" height="' + n(h * 0.62) + '" rx="6" fill="' + shirt + '"/>';
    s += '<circle cy="' + n(-h - 11) + '" r="' + (tall < 1 ? 7.4 : 6.3) + '" fill="' + skin + '"/>' + (tall < 1 ? '<path d="M-7.4 ' + n(-h - 12) + 'a7.4 7.4 0 0 1 14.8 0z" fill="' + hair + '"/>' : '<path d="M-6.3 ' + n(-h - 12) + 'a6.3 6.3 0 0 1 12.6 0z" fill="' + hair + '"/>');
    if (o.coach) s += '<path d="M-3 ' + n(-h - 5) + 'L0 ' + n(-h) + 'L3 ' + n(-h - 5) + 'z" fill="#0b57c2"/><path d="M-7 ' + n(-h + 9) + 'h14" stroke="#0b57c2" stroke-width="2.4"/>';
    if (o.long) s += '<path d="M-6.6 ' + n(-h - 12) + 'v7a2 2 0 0 0 3 1M6.6 ' + n(-h - 12) + 'v7a2 2 0 0 1-3 1" fill="none" stroke="' + hair + '" stroke-width="2.6" stroke-linecap="round"/>';
    if (o.coach) {
      var c = -h - 13, d = o.arm || o.reach || 1;
      s += '<path d="M' + 3 * d + ' ' + (c + 0.4) + 'h' + 10 * d + 'q0 2.6 ' + -2.6 * d + ' 2.6h' + -6 * d + 'z" fill="#f3c14b" stroke="#0c2347" stroke-width=".5"/><path d="M-7.3 ' + (c + 1.8) + 'v-3a7.3 7.6 0 0 1 14.6 0v3z" fill="#0c2347" stroke="#fff" stroke-width=".9"/><circle cy="' + n(c - 8.9) + '" r="1.1" fill="#f3c14b"/><text y="' + n(c - 0.9) + '" text-anchor="middle" font-size="4.7" font-weight="800" fill="#ffd36b">CTTC</text>';
    }
    if (o.arm) s += '<g><path d="M' + o.arm * 5 + ' ' + (-h + 2) + 'L' + o.arm * 13 + ' ' + (-h - 1) + '" stroke="' + skin + '" stroke-width="3.6" stroke-linecap="round"/><circle cx="' + o.arm * 17 + '" cy="' + (-h - 4) + '" r="5" fill="#d23c22"/></g>';
    if (o.reach) s += '<path d="M' + o.reach * 5 + ' ' + (-h + 2) + 'L' + o.reach * 14 + ' ' + (-h + 6) + '" stroke="' + skin + '" stroke-width="3.6" stroke-linecap="round"/>';
    if (o.paper) s += '<path d="M5 ' + (-h + 2) + 'l8 3" stroke="' + skin + '" stroke-width="3.6"/><rect x="9" y="' + (-h - 4) + '" width="11" height="14" fill="#fff" stroke="#8793a7" transform="rotate(8 9 ' + -h + ')"/>';
    if (o.phone) s += '<path d="M-5 ' + (-h + 2) + 'L-13 ' + (-h + 1) + 'M5 ' + (-h + 2) + 'L-9 ' + (-h + 4) + '" stroke="' + skin + '" stroke-width="3.6" stroke-linecap="round" fill="none"/><rect x="-18" y="' + (-h - 8) + '" width="7" height="12" rx="1.4" fill="#0c2347" stroke="#dbe6f8" stroke-width=".8" transform="rotate(-10 -15 ' + -h + ')"/>';
    return s;
  }
  // The same person away from the club, on their phone, in the space above the wall with the projector.
  var AWAY = { x: 1005, y: 262, box: [712, 58, 1068, 300], say: [944, 182] };
  function away(who) {
    who = who || { shirt: SHIRT[3], o: { skin: SKIN[2], hair: HAIR[2] } };
    var o = Object.assign({}, who.o, { sit: 0, arm: 0, reach: 0, paper: 0, phone: 1 });
    return '<circle cx="' + AWAY.x + '" cy="' + (AWAY.y - 52) + '" r="88" fill="#ffffff14"/><circle cx="' + AWAY.x + '" cy="' + (AWAY.y - 52) + '" r="68" fill="#ffffff1c"/><ellipse cx="' + AWAY.x + '" cy="' + AWAY.y + '" rx="25" ry="10" fill="#08173066"/>' +
      '<g transform="translate(' + AWAY.x + ' ' + AWAY.y + ') scale(' + 2.35 * (o.tall || 1) + ')">' + figure(who.shirt, o, '0s') + '</g>';
  }

  // ---- One picture ----
  function draw(kind) {
    var items = [], spots = {}, seed = 0, place = Object.assign({}, TABLES);
    // depth orders the drawing, back to front; tags is a space-separated list.
    function item(tags, depth, make) {
      box = [1e9, 1e9, -1e9, -1e9];
      var svg = make();
      items.push({ tags: tags.split(' '), depth: depth, svg: svg, box: box.map(n) });
      box = null;
    }
    function spot(name, x, y, z) { spots[name] = P(x, y, z).map(n); }

    // The room. Its doors are items so they can be lit.
    var room = poly([P(0, 0), P(W, 0), P(W, D), P(0, D)], '#e9cfa0', '#fff');
    for (var i = 1; i < D; i++) room += line(P(0, i), P(W, i), '#d9b980', 1);
    room += poly([P(0, 0), P(0, D), P(0, D, 5.4), P(0, 0, 5.4)], '#dbe6f8', '#fff') + poly([P(0, 0), P(W, 0), P(W, 0, 5.4), P(0, 0, 5.4)], '#eef3fb', '#fff');
    function door(tag, side, a, b, h, fill, label) {
      item(tag, -9, function () {
        var at = function (v, z) { return side === 'left' ? P(0, v, z) : P(v, 0, z); };
        var mid = at((a + b) / 2, h + 0.35);
        return poly([at(a), at(b), at(b, h), at(a, h)], fill, '#fff') + '<text transform="matrix(' + C + ',' + (side === 'left' ? '-.5' : '.5') + ',0,1,' + n(mid[0]) + ',' + n(mid[1]) + ')" text-anchor="middle" font-size="15" font-weight="700" class="sign" fill="#33507f">' + label + '</text>';
      });
      spots[tag] = (side === 'left' ? P(0, (a + b) / 2, h * 0.55) : P((a + b) / 2, 0, h * 0.55)).map(n);
    }
    door('enter', 'back', 0.35, 3.05, 3.5, '#17386d', 'Enter');
    door('door', 'back', 21.95, 24.6, 3.5, '#93a8cb', 'Door');
    door('storage', 'left', my(210), my(360), 3.7, '#93a8cb', 'Storage');
    door('restrooms', 'left', my(400), my(600), 3.1, '#aebcd6', 'Restrooms');
    item('wall', -8, function () { P(7.5, 0, 4.95); P(18.5, 0, 1); return ''; });
    spots.away = [AWAY.x, AWAY.y - 14];
    spot('wall', 13, 0, 3.2); spot('board', 17.9, 0, 1.7);

    function table(id, tags, look) {
      var x = place[id].x, y = place[id].y;
      item('table table-' + id + (tags ? ' ' + tags : ''), x + 1 + y + TD / 2, function () {
        var s = shadow(x, y, TW, TD);
        [[0.3, 0.3], [TW - 0.4, 0.3], [0.3, TD - 0.3], [TW - 0.4, TD - 0.3]].forEach(function (leg) { s += line(P(x + leg[0], y + leg[1]), P(x + leg[0], y + leg[1], 0.95), '#33415c', 2.6); });
        s += '<g class="top' + (look ? ' ' + look : '') + '">' + block(x, y, 0.95, TW, TD, 0.1, 'var(--t)', 'var(--e)', 'var(--e)', '#fff') + '</g>';
        s += line(P(x, y + TD / 2, 1.05), P(x + TW, y + TD / 2, 1.05), '#fff', 1);
        return s + poly([P(x + TW / 2, y - 0.12, 1.05), P(x + TW / 2, y + TD + 0.12, 1.05), P(x + TW / 2, y + TD + 0.12, 1.36), P(x + TW / 2, y - 0.12, 1.36)], '#ffffffb0', '#fff');
      });
      spot('table-' + id, x + TW / 2, y + TD / 2, 1.3);
    }
    // o: tall (1; a child about .74), sit, arm (1 or -1, a paddle), paper, k (nudges the depth), lift (sitting up on something).
    function person(tags, x, y, shirt, o) {
      o = o || {};
      var tall = o.tall || 1;
      item('person ' + tags, x + y + 0.2 + (o.k || 0), function () {
        var p = P(x, y, o.lift || 0), a = p[0], b = p[1], h = o.sit ? 21.6 : 30, s = '';
        P(x, y, (o.lift || 0) + 1.9 * tall);
        if (!o.lift) s += '<ellipse cx="' + n(a) + '" cy="' + n(b) + '" rx="' + n(9 * tall) + '" ry="' + n(4.6 * tall) + '" fill="#0c234733"/>';
        s += '<g transform="translate(' + n(a) + ' ' + n(b) + ')' + (tall !== 1 ? ' scale(' + tall + ')' : '') + '"><g>';
        s += figure(shirt, o);
        s += '</g>';
        if (o.coach) {
          s += '<g transform="translate(0 ' + n(-h - 25) + ')"><g class="plate"><path d="M-3-2.5L0 1.5L3-2.5z" fill="#0c2347"/><rect x="-27" y="-18" width="54" height="16" rx="4" fill="#0c2347" stroke="#f3c14b" stroke-width="1.6"/><text y="-6.2" text-anchor="middle" font-size="11" font-weight="800" letter-spacing=".2" fill="#fff">' + o.coach + '</text></g></g>';
        }
        return s + '</g>';
      });
      seed += 1;
      var top = P(x, y, (o.lift || 0) + 1.95 * tall * (o.sit ? 0.82 : 1)).map(n), it = items[items.length - 1];
      it.who = { shirt: shirt, o: o };
      it.at = top.join();
      return top;
    }
    // Two players and a ball: over the net, off the far half, and back.
    function rally(id, tags, left, right) {
      var t = place[id], x = t.x, y = t.y, k = seed, i = IDS.indexOf(id);
      var look = function (o, arm) { var c = seed; return Object.assign({ arm: arm, skin: SKIN[c % 4], hair: HAIR[(c * 3) % 4] }, o); };
      spots['left-' + id] = person(tags + ' player', x - 0.6, y + 0.95, (left && left.shirt) || SHIRT[(k + 1) % 5], look(left, 1));
      spots['right-' + id] = person(tags + ' player', x + TW + 0.6, y + 0.75, (right && right.shirt) || SHIRT[(k + 2) % 5], look(right, -1));
      flight(id, tags, 1.5 + (i % 4) * 0.13, (i * 0.37) % 1.5 + 0.2);
    }
    function flight(id, tags, secs, late) {
      var x = place[id].x, y = place[id].y;
      // Its way over the net and back, as points at an even pace: the page moves it (moments-view.js).
      item(tags + ' ball', x + y + 4, function () { return ''; });
      var q = function (dx, z) { return P(x + dx, y + 0.8, z); };
      items[items.length - 1].flight = { secs: secs, late: late, way: even([q(-0.1, 1.55), q(1.6, 2.6), q(2.7, 1.12), q(3.2, 1.75), q(3.5, 1.55), q(1.8, 2.6), q(0.7, 1.12), q(0.2, 1.75), q(-0.1, 1.55)]) };
    }
    function desk(two) {
      item('desk', dq(75, 0)[0] + dq(75, 0)[1], function () {
        var s = poly(rect(4, -14, 150, 44).map(function (p) { return P(p[0], p[1]); }), '#0c234722') + prism(rect(0, -22, 150, 44), 0, 1.05, '#b07a48', ['#7d5230', '#6b4526'], '#fff');
        (two ? [16, 64] : [16]).forEach(function (u) {
          var b = rect(u, -4, 30, 18), l = dq(u, -9), r = dq(u + 30, -9);
          s += prism(b, 1.05, 0.05, '#c2ccdb', ['#8793a7', '#8793a7']) + poly([P(b[0][0], b[0][1], 1.1), P(b[1][0], b[1][1], 1.1), P(r[0], r[1], 1.95), P(l[0], l[1], 1.95)], '#22304d', '#fff');
        });
        return s + prism(rect(108, -8, 24, 18), 1.05, 0.28, '#2f9b62', ['#17713f', '#125a32'], '#fff');
      });
      spot('desk', dq(60, 0)[0], dq(60, 0)[1], 1.6);
      spot('cash', dq(120, 0)[0], dq(120, 0)[1], 1.4);
    }
    function crew() {
      var o = dq(34, 44), m = dq(110, 44);
      spots.organizer = person('organizer crew', o[0], o[1], '#0c2347', { sit: 1, k: 0.4, hair: HAIR[3] });
      spots.money = person('money crew', m[0], m[1], CREW, { sit: 1, k: 0.4, skin: SKIN[1] });
    }
    function sheets(full) {
      var x = mx(430), y = my(566), w = 150 / F, d = 40 / F;
      item('sheets', x + w / 2 + y + d / 2, function () {
        var s = shadow(x, y, w, d);
        [[0.2, 0.2], [w - 0.2, 0.2], [0.2, d - 0.2], [w - 0.2, d - 0.2]].forEach(function (leg) { s += line(P(x + leg[0], y + leg[1]), P(x + leg[0], y + leg[1], 0.85), '#33415c', 2.6); });
        s += block(x, y, 0.85, w, d, 0.12, '#f7f9fd', '#c2ccdb', '#aab6c9', '#8793a7');
        for (var i = 0; full && i < 6; i++) {
          var a = x + 0.25 + i * 0.7;
          s += poly([P(a, y + 0.25, 0.98), P(a + 0.5, y + 0.25, 0.98), P(a + 0.5, y + 0.95, 0.98), P(a, y + 0.95, 0.98)], '#fff', '#8793a7') + line(P(a + 0.1, y + 0.5, 0.98), P(a + 0.41, y + 0.5, 0.98), '#8793a7', 1) + line(P(a + 0.1, y + 0.7, 0.98), P(a + 0.41, y + 0.7, 0.98), '#8793a7', 1);
        }
        return s;
      });
      spot('sheets', x + w / 2, y + d / 2, 1);
      spot('aisle', mx(367), my(586), 0.1); spot('aisle-3', mx(367), my(303), 0.1);
    }
    var bx = mx(250), by = my(628), bw = 470 / F, back = bx + bw / 2 - 6.5 + by + 0.6;
    item('bleachers', back, function () { return block(bx, by, 0, bw, 0.62, 0.5, '#dfe7f3', '#aab6c9', '#93a2ba', '#fff') + block(bx, by + 0.62, 0, bw, 0.68, 0.95, '#cfd9e8', '#aab6c9', '#93a2ba', '#fff'); });
    // Someone on the bleachers, at a distance along them.
    function seated(tags, along, shirt, o) { return person(tags, bx + along, by + 0.4, shirt, Object.assign({ sit: 1, lift: 0.45, k: back + 0.1 + along * 0.001 - (bx + along + by + 0.4) - 0.2 }, o)); }
    function loose(p) { var q = P(p[0], p[1], 0.1); return '<circle cx="' + n(q[0]) + '" cy="' + n(q[1]) + '" r="2.8" fill="#ffb02e"/>'; }
    function fold(tags, x, y) { item(tags, x + y + 1.2, function () { return poly([P(x, y), P(x + 1.4, y), P(x + 1.4, y + TD), P(x, y + TD)], '#0c234722') + '<g>' + block(x + 0.35, y, 0.25, 0.18, TD, 1.9, '#4a8be6', '#1d63c4', '#1a57ad', '#fff') + block(x + 0.85, y, 0.25, 0.18, TD, 1.9, '#4a8be6', '#1d63c4', '#1a57ad', '#fff') + '</g>'; }); }
    function barrier(tags, x, y, len, along) { item('barrier ' + tags, x + y + 0.2, function () { return '<g>' + (along ? block(x, y, 0, 0.12, len, 0.9, '#4a8be6', '#17386d', '#1f4a8f', '#7cc0f7') : block(x, y, 0, len, 0.12, 0.9, '#4a8be6', '#1f4a8f', '#17386d', '#7cc0f7')) + '</g>'; }); }

    // A low barrier around a coaching court, some with the club's letters.
    function panel(tags, x, y, len, along, letters) {
      item(tags + ' barrier', x + y + len / 2, function () {
        var s = along ? block(x, y, 0, 0.1, len, 0.85, '#6fa3ea', '#17386d', '#1f4a8f', '#cfe4ff') : block(x, y, 0, len, 0.1, 0.85, '#6fa3ea', '#1f4a8f', '#17386d', '#cfe4ff');
        if (!letters) return s;
        var q = along ? P(x + 0.1, y + len / 2, 0.24) : P(x + len / 2, y + 0.1, 0.24);
        return s + '<text transform="matrix(' + C + ',' + (along ? '-.5' : '.5') + ',0,1,' + n(q[0]) + ',' + n(q[1]) + ')" text-anchor="middle" font-size="12.5" font-weight="800" letter-spacing="1" fill="#fff">CTTC</text>';
      });
    }

    if (kind === 'play') {
      desk(true); crew(); sheets(true);
      IDS.forEach(function (id) {
        var g = GROUPS[id];
        table(id, g ? 'match group-' + g : 'spare');
        if (g || id === 'a1') rally(id, g ? 'match group-' + g : 'spare');
      });
      var ask = dq(60, -52);
      spots.runner = person('runner', ask[0], ask[1], '#6b4bb8', { paper: 1, skin: SKIN[2], hair: HAIR[1] });
      spots.writer = person('writer', mx(455), my(618), '#17713f', { paper: 1, skin: SKIN[1] });
      person('writer', mx(545), my(620), '#b92e0c', { skin: SKIN[2] });
      seated('resting', 4.2, '#0b57c2'); seated('resting', 6.1, '#b92e0c', { skin: SKIN[1], long: 1 }); seated('resting', 10.6, '#17713f', { hair: HAIR[2], skin: SKIN[2] });
    } else if (kind === 'setup') {
      desk(true); crew(); sheets(false);
      IDS.forEach(function (id) { if (id[0] === 'c' || /^b[123]$/.test(id)) table(id, 'out'); });
      for (var f = 0; f < 3; f++) fold('stack', 0.9 + f * 1.5, 5.3);
      spot('stack', 3, 6, 2.1);
      fold('carry', 8.6, 9.7);
      spots.pusher = person('volunteer', 8.1, 10.3, CREW, { skin: SKIN[1] });
      spots.volunteer = person('volunteer', 10.7, 10.2, CREW, { hair: HAIR[2], skin: SKIN[2], long: 1 });
      barrier('standing', 7.6, 2, 4.2, true);
      person('volunteer', 6.2, 13.3, CREW, { skin: SKIN[3], hair: '#111' });
      barrier('carry', 6.6, 13.5, 3);
      spots.barrier = person('volunteer', 10, 13.4, CREW, {});
      spots.early = person('early', 1.7, 1.2, '#17713f', { skin: SKIN[2] });
      spot('gap', 13.2, 9.4, 1.95); spot('floor-in', 1, 6.6, 0.4); spot('floor-mid', 9.6, 7.6, 0.4); spot('floor-out', 16.4, 8.4, 0.4);
    } else {
      // Coaching fills two thirds of the floor: two courts in the row by the storage wall, two in the next, open play in
      // the third. Each court has its own mat, barriers, baskets and a coach; where they stand on a real night varies.
      desk(false); crew();
      var courts = { s1: [0.95, 1.7], s2: [0.95, 8.05], s3: [8.95, 1.7], s4: [8.95, 8.05] }, cw = 7.2, cd = 5.7;
      Object.keys(courts).forEach(function (id) {
        var x = courts[id][0], y = courts[id][1], tags = 'lesson court court-' + id, k;
        place[id] = { x: x + 1.95, y: y + 2.15 };
        item(tags, -5, function () {
          var inner = [P(x + 0.25, y + 0.25), P(x + cw - 0.25, y + 0.25), P(x + cw - 0.25, y + cd - 0.25), P(x + 0.25, y + cd - 0.25)];
          return poly([P(x, y), P(x + cw, y), P(x + cw, y + cd), P(x, y + cd)], '#b9503c', '#8f3a2a') + poly(inner, 'none', '#ffffff8c');
        });
        for (k = 0; k < 3; k++) panel(tags, x + 0.05 + k * 2.4, y, 2.3, false, k === 1);
        for (k = 0; k < 2; k++) panel(tags, x, y + 0.3 + k * 2.7, 2.6, true, k === 0);
        spot(id, x + cw / 2, y + cd / 2 + 1, 0.4);
      });
      Object.keys(courts).forEach(function (id) { table(id, 'lesson court-' + id); });
      IDS.forEach(function (id, i) { if (id[0] === 'c') { table(id, 'openplay'); if (id !== 'c4') rally(id, 'openplay'); } });
      var basket = function (id, x, y) {
        item('lesson basket court-' + id, x + y + 0.6, function () {
          var s = block(x, y, 0, 0.62, 0.62, 0.8, '#e9eef7', '#c2ccdb', '#8793a7', '#fff');
          [[0.16, 0.2], [0.4, 0.14], [0.3, 0.4], [0.5, 0.42], [0.12, 0.46]].forEach(function (b) { var q = P(x + b[0], y + b[1], 0.84); s += '<circle cx="' + n(q[0]) + '" cy="' + n(q[1]) + '" r="3" fill="#ffb02e"/>'; });
          return s;
        });
      };
      var scatter = function (id, list) { item('lesson loose court-' + id, -4, function () { return list.map(function (p) { return loose([courts[id][0] + p[0], courts[id][1] + p[1]]); }).join(''); }); };
      var coach = function (id, plate, x, y, o) { spots['coach-' + id] = person('lesson coach court-' + id, x, y, '#fff', Object.assign({ coach: plate, tall: 1.16 }, o)); };
      var student = function (id, x, y, shirt, o) { spots['student-' + id] = person('lesson student court-' + id, x, y, shirt, o); };
      var s1 = place.s1, s2 = place.s2, s3 = place.s3, s4 = place.s4;
      // Feeding ball after ball from the basket.
      coach('s1', 'Coach R', s1.x - 0.75, s1.y + 0.95, { arm: 1, skin: SKIN[1], hair: HAIR[1] });
      student('s1', s1.x + TW + 0.7, s1.y + 0.8, '#0b57c2', { arm: -1, skin: SKIN[0], hair: HAIR[0] });
      flight('s1', 'lesson court-s1', 1.5, 0.2); flight('s1', 'lesson court-s1', 1.5, 0.95);
      basket('s1', s1.x - 1.5, s1.y - 0.35);
      scatter('s1', [[6.4, 0.9], [6.7, 1.7], [5.2, 4.7], [6.6, 4.4]]);
      // Side by side, a hand on the stroke.
      student('s2', s2.x - 0.65, s2.y + 1.25, '#6b4bb8', { arm: 1, skin: SKIN[2], hair: HAIR[2], long: 1 });
      coach('s2', 'Coach P', s2.x - 1, s2.y + 0.1, { reach: 1, skin: SKIN[0], hair: HAIR[0], long: 1 });
      basket('s2', s2.x + 0.4, s2.y - 1.2);
      scatter('s2', [[5.9, 1.2], [6.5, 2.4], [6.1, 3.7], [6.7, 4.6], [5.4, 4.9]]);
      // A rally, the student on their toes.
      coach('s3', 'Coach T', s3.x - 0.75, s3.y + 0.95, { arm: 1, skin: SKIN[3], hair: HAIR[1] });
      student('s3', s3.x + TW + 0.6, s3.y + 0.8, '#f58220', { arm: -1, skin: SKIN[0], hair: HAIR[0], tall: 0.76 });
      flight('s3', 'lesson court-s3', 1.9, 0.5);
      basket('s3', s3.x - 1.5, s3.y - 0.35);
      scatter('s3', [[6.5, 1], [5.6, 4.6], [6.6, 4.7]]);
      // Footwork through the cones beside the table.
      student('s4', s4.x + TW + 0.75, s4.y + 1.9, '#7cc0f7', { arm: -1, skin: SKIN[1], hair: HAIR[1], tall: 0.76, long: 1 });
      coach('s4', 'Coach D', s4.x + TW + 0.85, s4.y - 0.1, { reach: -1, skin: SKIN[2], hair: HAIR[2] });
      item('lesson cones court-s4', -3, function () {
        return [0, 1, 2, 3].map(function (c) { var q = P(s4.x + 0.5 + c * 0.95, s4.y + 2.65); return '<path d="M' + n(q[0] - 5) + ' ' + n(q[1]) + 'L' + n(q[0]) + ' ' + n(q[1] - 12) + 'L' + n(q[0] + 5) + ' ' + n(q[1]) + 'z" fill="#ffb02e" stroke="#fff" stroke-width="1"/>'; }).join('');
      });
      basket('s4', s4.x - 1.2, s4.y + 0.2);
      seated('watching', 3.4, '#b92e0c', { skin: SKIN[0], long: 1 }); seated('watching', 8.2, '#22304d', { skin: SKIN[1], hair: HAIR[1] });
      var pay = dq(124, -44);
      spots.arriving = person('arriving', pay[0], pay[1], '#0b57c2', { skin: SKIN[3], hair: HAIR[1] });
      spots.checkin = spots['student-s2'];
    }
    items.sort(function (a, b) { return a.depth - b.depth; });
    return { room: room, items: items, spots: spots };
  }

  return { draw: draw, wall: wall, away: away, figure: figure, AWAY: AWAY, GROUPS: GROUPS, FLOOR: FLOOR, VIEW: { x: 70, y: 50, w: 1006, h: 722 } };
})();
if (typeof module !== 'undefined') module.exports = nightGym;
