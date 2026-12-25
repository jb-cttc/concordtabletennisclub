// Plays "Follow one text" (#gym-exploded-walk, or #gym-exploded-walk-tie for one scene): the scenes of journey.js on a
// stage beside their words, with the times below, as in the Moments view. exploded.js decides when this is open.
// Each scene is a still picture made of pieces. What moves are the pieces, by transform and opacity, and only for as long
// as the scene's own beats last; with reduced motion every scene is shown as it ends.
var nightWalk = (function () {
  'use strict';
  var J = nightJourney(nightGym), scenes = J.scenes, DATA = JSON.parse(document.getElementById('story-data').textContent);
  var PART = { before: 'Before the night', arrive: 'Arriving', now: 'Playing', after: 'Afterwards' };
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  var usage = nightUsage(null), root, stage, panel, times, now = -1, playing = false, timers = [], next = 0, apps = {}, steps = {};
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function rich(v) { return esc(v).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>'); }
  DATA.apps.groups.forEach(function (g) { g.apps.forEach(function (a) { apps[a.id] = a.name; }); });
  DATA.phases.forEach(function (p, i) { p.steps.forEach(function (s, k) { steps[s.id] = { n: (i + 1) + '.' + (k + 1), title: s.title }; }); });

  function build(el) {
    root = el;
    root.innerHTML = '<div class="jo-stage" role="img" aria-label=""></div><div class="jo-panel" aria-live="polite"></div>' +
      '<div class="jo-times" role="group" aria-label="The scenes">' + Object.keys(PART).map(function (part) {
        return '<div class="jo-part k-' + part + '"><span>' + PART[part] + '</span><div>' + scenes.map(function (s, i) { return s.part === part ? '<button type="button" data-scene="' + i + '"><b>' + esc(s.label) + '</b><i>' + esc(s.time) + '</i></button>' : ''; }).join('') + '</div></div>';
      }).join('') + '</div><button type="button" class="ex-close jo-close" data-close aria-label="Back to every app">×</button>';
    stage = root.children[0]; panel = root.children[1]; times = root.children[2];
    root.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.scene) go(+b.dataset.scene, false);
      else if (b.dataset.move) go(now + +b.dataset.move, false);
      else if (b.hasAttribute('data-hold')) hold();
    });
    // A swipe across the picture goes to the next scene.
    var from = null;
    stage.addEventListener('touchstart', function (e) { from = e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
    stage.addEventListener('touchend', function (e) {
      if (!from) return;
      var dx = e.changedTouches[0].clientX - from[0], dy = e.changedTouches[0].clientY - from[1];
      from = null;
      if (Math.abs(dx) > 45 && Math.abs(dx) > 2 * Math.abs(dy)) go(now + (dx < 0 ? 1 : -1), false);
    }, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(function () { if (now >= 0 && stage.clientWidth) { if (small() !== stage.classList.contains('tall')) draw(); else fit(); } }).observe(stage);
  }
  function small() { return stage.clientWidth < 700; }
  function fit() {
    var t = stage.classList.contains('tall'), w = t ? 440 : 1000, h = t ? 540 : 600, k = Math.min(stage.clientWidth / w, stage.clientHeight / h);
    [].forEach.call(stage.children, function (c) { c.style.transform = 'translate(' + (stage.clientWidth - w * k) / 2 + 'px,' + (stage.clientHeight - h * k) / 2 + 'px) scale(' + k + ')'; });
  }

  // ---- A scene's beats: "900:in 2400:-in" as [ms, what] ----
  function beats(text) { var all = [], find = /(\d+):((?:(?!\s\d+:).)+)/g, m; while ((m = find.exec(text))) all.push([+m[1], m[2]]); return all; }
  function wait(ms, fn) { if (calm.matches || ms <= 0) fn(); else timers.push(setTimeout(fn, ms)); }
  function run(canvas) {
    [].forEach.call(canvas.querySelectorAll('[data-b]'), function (node) {
      beats(node.getAttribute('data-b')).forEach(function (one) { wait(one[0], function () { var off = one[1][0] === '-'; node.classList.toggle(off ? one[1].slice(1) : one[1], !off); }); });
    });
    [].forEach.call(canvas.querySelectorAll('[data-say]'), function (node) {
      beats(node.getAttribute('data-say')).forEach(function (one, i) { wait(one[0], function () { node.textContent = one[1]; if (i && !calm.matches && node.closest('.court, .stats')) { node.classList.remove('turn'); void node.offsetWidth; node.classList.add('turn'); } }); });
    });
    [].forEach.call(canvas.querySelectorAll('[data-go]'), function (node) {
      var slow = +node.getAttribute('data-slow') || 0, last = 0;
      beats(node.getAttribute('data-go')).forEach(function (one) {
        var far = one[0] - last; last = one[0];
        // Each place is reached at its time: set off that much before.
        wait(one[0] - far, function () { node.style.transition = far && !calm.matches ? 'transform ' + far + 'ms ' + (slow ? 'linear' : 'cubic-bezier(.5, .05, .3, 1)') : 'none'; node.style.transform = 'translate(' + one[1].split(',').join('px,') + 'px)'; if (!far) void node.offsetWidth; }); // placed first, or it would set off from the corner
      });
    });
    [].forEach.call(canvas.querySelectorAll('[data-fly]'), function (node) {
      var way = node.getAttribute('data-fly').split(' ').map(function (p) { return { transform: 'translate(' + p.split(',').join('px,') + 'px)' }; });
      node.style.transform = way[0].transform;
      if (!calm.matches && node.animate) node.animate(way, { duration: +node.getAttribute('data-secs') * 1000, iterations: Infinity });
    });
  }
  // A film starts from its first picture. If it cannot play, that picture stays until the beat that takes it away.
  function films(canvas) {
    [].forEach.call(canvas.querySelectorAll('video'), function (film) { film.muted = true; if (!calm.matches) wait(+film.getAttribute('data-play'), function () { var on = film.play(); if (on && on.catch) on.catch(function () {}); }); });
  }
  function stopBeats() { timers.forEach(clearTimeout); timers = []; clearTimeout(next); }

  function draw() {
    stopBeats();
    var s = scenes[now], t = small();
    stage.classList.toggle('tall', t);
    [].forEach.call(stage.children, function (old) { if (calm.matches) old.remove(); else { old.classList.add('leaving'); setTimeout(function () { old.remove(); }, 420); } });
    stage.insertAdjacentHTML('beforeend', '<div class="jc s-' + s.id + (t ? ' t' : '') + '">' + s.draw(t) + '</div>');
    stage.setAttribute('aria-label', s.title + '. ' + s.text.replace(/\*\*/g, ''));
    fit();
    var canvas = stage.lastElementChild;
    void canvas.offsetWidth;
    canvas.classList.add('here');
    run(canvas); films(canvas);
    if (playing) next = setTimeout(function () { if (now < scenes.length - 1) go(now + 1, true); else { playing = false; words(); } }, s.secs * 1000 + 2600);
  }
  function words() {
    var s = scenes[now], last = now === scenes.length - 1, fact = usage.fact(s.fact && s.fact[0], s.fact && s.fact[1]);
    panel.innerHTML = '<div class="mo-when"><span class="part ' + s.part + '">' + PART[s.part] + '</span>' + esc(s.time) + '<em>' + (now + 1) + ' of ' + scenes.length + '</em></div><h2>' + esc(s.title) + '</h2><p>' + rich(s.text) + '</p>' +
      (fact ? '<div class="jo-fact"><b>' + esc(fact[0]) + '</b><span>' + esc(fact[1]) + '</span></div>' : '') +
      '<div class="mo-chain"><span class="label">Behind it</span><ol>' + s.apps.map(function (a) { return '<li><a href="#gym-exploded-' + a[0] + '">' + esc(apps[a[0]]) + '</a><span>' + rich(a[1]) + '</span></li>'; }).join('') + '</ol></div>' +
      '<div class="mo-steps"><span class="label">In the step-by-step guide</span>' + s.steps.map(function (id) { return '<a href="#' + id + '"><b>' + steps[id].n + '</b><span>' + esc(steps[id].title) + '</span></a>'; }).join('') + '</div>' +
      '<a class="mo-jump" href="#gym-exploded">See every app at once</a>' +
      '<div class="jo-keys"><button type="button" data-move="-1"' + (now ? '' : ' disabled') + '>Back</button><button type="button" data-hold>' + (last && !playing ? 'Play again' : playing ? 'Pause' : 'Play') + '</button><button type="button" class="next" data-move="1"' + (last ? ' disabled' : '') + '>Next</button></div>';
    panel.scrollTop = 0;
    [].forEach.call(times.querySelectorAll('button'), function (b) {
      var i = +b.dataset.scene;
      b.setAttribute('aria-pressed', String(i === now)); b.classList.toggle('been', i < now);
      if (i === now) times.scrollTo({ left: times.scrollLeft + b.getBoundingClientRect().left - times.getBoundingClientRect().left - (times.clientWidth - b.offsetWidth) / 2, behavior: calm.matches ? 'auto' : 'smooth' });
    });
  }
  // auto: moved on by itself, so the walk keeps playing.
  function go(i, auto) {
    if (!scenes[i]) return;
    if (!auto) playing = false;
    now = i;
    draw(); words();
    // The address keeps the scene, without a page in the browser's history for each.
    var hash = '#gym-exploded-walk' + (i ? '-' + scenes[i].id : '');
    if (location.hash !== hash) history.replaceState(history.state, '', hash);
  }
  function hold() {
    if (playing) { playing = false; clearTimeout(next); words(); return; }
    playing = true;
    if (now === scenes.length - 1) go(0, true); else go(now + (calm.matches ? 1 : 0), true);
  }
  function show(el, id) {
    if (!root) build(el);
    var i = scenes.map(function (s) { return s.id; }).indexOf(id);
    if (now >= 0 && (i < 0 ? 0 : i) === now) return;
    playing = !id && !calm.matches;
    go(i < 0 ? 0 : i, playing);
  }
  function hide() { if (now < 0) return; stopBeats(); now = -1; playing = false; stage.innerHTML = panel.innerHTML = ''; }
  document.addEventListener('keydown', function (e) {
    if (now < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); go(now + (e.key === 'ArrowRight' ? 1 : -1), false); }
    else if (e.key === ' ' && !(e.target.closest && e.target.closest('button, a'))) { e.preventDefault(); hold(); }
  });
  // In a tab nobody is looking at, it waits.
  document.addEventListener('visibilitychange', function () { if (document.hidden && playing) hold(); });
  return { show: show, hide: hide, use: function (u) { usage = u; if (now >= 0) words(); } };
})();
