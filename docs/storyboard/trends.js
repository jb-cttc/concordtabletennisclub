// The charts of the Exploded view and its Trends page (#gym-exploded-trends): what usage.js says about data/activity.json,
// drawn as one column a week or a month. A column is a plain box, so a year of weeks fits any width. exploded.js opens it.
var nightTrends = (function () {
  'use strict';
  var MOST = { week: 52, month: 36 }, at = 'week', usage = null, tip = null, page = null;
  try { if (localStorage.getItem('cttc-trends') === 'month') at = 'month'; } catch (error) { /* weeks it is */ }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function clock(minutes) { return (Math.floor(minutes / 60) + 11) % 12 + 1 + ':' + ('0' + minutes % 60).slice(-2); }
  function when(row, i, by) { var key = row.keys[i]; return (by === 'week' ? 'Week of ' + usage.day(key) : usage.monthName(key) + ' ' + key.slice(0, 4)) + (row.open && i === row.keys.length - 1 ? ', so far' : ''); }
  function said(m, by) { var t = m[by].trend; return t && '<span class="tr-way">' + (m[by].arrow === 'up' ? '<i aria-hidden="true">▲</i> ' : m[by].arrow === 'down' ? '<i aria-hidden="true">▼</i> ' : '') + esc(t) + '</span>'; }
  // Three round lines up the side: 0, half, top.
  function top(max) { var step = Math.pow(10, Math.floor(Math.log10(max / 2 || 1))), half = [1, 2, 2.5, 5, 10].map(function (k) { return k * step; }).filter(function (v) { return v * 2 >= max; })[0]; return half * 2; }

  // One measure's columns. big: with the lines and dates of a chart that stands alone.
  function chart(m, by, big) {
    var row = m[by], from = Math.max(0, row.values.findIndex(function (v) { return v !== null; }), row.keys.length - MOST[by]);
    var values = row.values.slice(from), max = Math.max.apply(null, values.concat(0.001)), high = big ? top(max) : max, peak = values.lastIndexOf(max), months = {};
    var bars = values.map(function (v, i) {
      var k = from + i, last = i === values.length - 1, says = big && v !== null && (i === peak || (last && peak < i - 1));
      return '<span data-i="' + k + '"' + (row.open && last ? ' class="open"' : '') + '><i' + (v === null ? ' class="none"' : '') + ' style="height:' + (v === null ? 0 : (v / high * 100).toFixed(1)) + '%">' + (says ? '<b>' + esc(m.say(v)) + '</b>' : '') + '</i></span>';
    }).join('');
    var dates = values.map(function (v, i) {
      var key = row.keys[from + i], name = usage.monthName(key).slice(0, 3);
      if (by === 'week' ? months[key.slice(0, 7)] : i && +key.slice(5, 7) % 3 !== 1 && values.length > 12) return '<span></span>';
      months[key.slice(0, 7)] = 1;
      return '<span>' + name + (by === 'month' && (!i || key.slice(5, 7) === '01') ? ' ' + key.slice(0, 4) : '') + '</span>';
    }).join('');
    return '<div class="tr-plot' + (big ? ' big' : '') + '" data-measure="' + m.id + '" data-by="' + by + '" tabindex="0" role="img" aria-label="' + esc(m.name + ', each ' + by + ': ' + (row.recent === null ? 'counting began' : m.say(row.recent) + ' ' + m.unit + '. ' + row.trend)) + '">' +
      (big ? '<div class="tr-lines">' + [high, high / 2, 0].map(function (v) { return '<span>' + esc(m.say(v)) + '</span>'; }).join('') + '</div>' : '') +
      '<div class="tr-bars">' + bars + '</div>' + (big ? '<div class="tr-dates">' + dates + '</div>' : '') + '</div>';
  }

  // When people sign in, over a typical night.
  function curve(a, name) {
    if (!a) return '';
    var W = 380, H = 190, L = 30, B = 24, T = 26, high = top(Math.max.apply(null, a.people)), peak = a.people.indexOf(Math.max.apply(null, a.people)), step = (W - L - 8) / a.people.length;
    function x(i) { return L + step * (i + 0.5); } function y(v) { return H - B - v / high * (H - B - T); }
    var pts = a.people.map(function (v, i) { return [x(i), y(v)]; }), d = 'M' + pts[0].map(Math.round).join(' ');
    // Level where it turns, so the curve never goes above or below what was counted.
    for (var i = 1; i < pts.length; i++) { var mid = (pts[i - 1][0] + pts[i][0]) / 2; d += 'C' + mid.toFixed(1) + ' ' + pts[i - 1][1].toFixed(1) + ' ' + mid.toFixed(1) + ' ' + pts[i][1].toFixed(1) + ' ' + pts[i][0].toFixed(1) + ' ' + pts[i][1].toFixed(1); }
    var says = clock(a.start + peak * a.step) + ' to ' + clock(a.start + (peak + 1) * a.step);
    return '<figure class="tr-curve"><figcaption>' + (name ? '<b>' + name + '</b> ' : '') + 'Busiest ' + says + '</figcaption><svg viewBox="0 0 ' + W + ' ' + H + '" data-curve="' + (a === usage.arrivals.evening ? 'evening' : 'saturday') + '" tabindex="0" role="img" aria-label="' + esc('Most sign in from ' + says) + '">' +
      [high, high / 2, 0].map(function (v) { return '<path class="line" d="M' + L + ' ' + y(v) + 'H' + W + '"/><text x="' + (L - 7) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v + '</text>'; }).join('') +
      a.people.map(function (v, i) { var t = a.start + i * a.step; return t % 30 ? '' : '<text x="' + (x(i) - step / 2) + '" y="' + (H - 5) + '" text-anchor="middle">' + clock(t) + '</text>'; }).join('') +
      '<path class="wash" d="' + d + 'V' + y(0) + 'H' + pts[0][0].toFixed(1) + 'Z"/><path class="curve" d="' + d + '"/><circle cx="' + pts[peak][0] + '" cy="' + pts[peak][1] + '" r="4.5"/><text class="most" x="' + pts[peak][0] + '" y="' + (pts[peak][1] - 11) + '" text-anchor="middle">' + a.people[peak] + '</text>' +
      '<path class="hair" d=""/><rect width="' + W + '" height="' + H + '" fill="#0000"/></svg></figure>';
  }

  // ---- The number under the pointer, or under the arrow keys ----
  function show(box, i) {
    var words = '', x, y, r = box.getBoundingClientRect();
    if (box.hasAttribute('data-curve')) {
      var a = usage.arrivals[box.getAttribute('data-curve')], step = 342 / a.people.length, k = r.width / 380;
      i = Math.max(0, Math.min(a.people.length - 1, i)); x = r.left + (30 + step * (i + 0.5)) * k; y = r.top + 14 * k;
      box.querySelector('.hair').setAttribute('d', 'M' + (30 + step * (i + 0.5)) + ' 26V166');
      words = '<b>' + a.people[i] + '</b> sign in, ' + clock(a.start + i * a.step) + ' to ' + clock(a.start + (i + 1) * a.step);
    } else {
      var m = usage.measures[box.getAttribute('data-measure')], by = box.getAttribute('data-by'), bars = box.querySelectorAll('[data-i]');
      i = Math.max(0, Math.min(bars.length - 1, i));
      var bar = bars[i], j = +bar.getAttribute('data-i'), q = bar.getBoundingClientRect(), v = m[by].values[j];
      hide(); bar.classList.add('on'); x = q.left + q.width / 2; y = r.top;
      words = (v === null ? 'Not counted' : '<b>' + esc(m.say(v)) + '</b>') + ' ' + esc(when(m[by], j, by));
    }
    box.at = i;
    if (!tip) { tip = document.createElement('div'); tip.className = 'tr-tip'; document.getElementById('exploded').appendChild(tip); }
    tip.innerHTML = words; tip.hidden = false;
    var w = tip.offsetWidth; tip.style.left = Math.max(6, Math.min(document.documentElement.clientWidth - w - 6, x - w / 2)) + 'px'; tip.style.top = Math.max(4, y - tip.offsetHeight - 6) + 'px';
  }
  function hide() {
    if (tip) tip.hidden = true;
    [].forEach.call(document.querySelectorAll('.tr-plot .on'), function (b) { b.classList.remove('on'); });
    [].forEach.call(document.querySelectorAll('.tr-curve .hair'), function (b) { b.setAttribute('d', ''); });
  }
  function under(e) { return e.target.closest && e.target.closest('.tr-plot, [data-curve]'); }
  function listen(el) {
    function point(e) {
      var box = under(e), i;
      if (!box) { hide(); return; }
      if (box.hasAttribute('data-curve')) { var r = box.getBoundingClientRect(); i = Math.floor(((e.clientX - r.left) / r.width * 380 - 30) / 342 * usage.arrivals[box.getAttribute('data-curve')].people.length); }
      else { var bars = box.querySelector('.tr-bars').getBoundingClientRect(); i = Math.floor((e.clientX - bars.left) / bars.width * box.querySelectorAll('[data-i]').length); }
      show(box, i);
    }
    el.addEventListener('pointermove', point); el.addEventListener('pointerdown', point); el.addEventListener('pointerleave', hide);
    window.addEventListener('scroll', hide, { passive: true });
    el.addEventListener('focusout', hide);
    el.addEventListener('keydown', function (e) {
      var box = under(e), by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!box || !by || document.activeElement !== box) return;
      e.preventDefault(); e.stopPropagation(); show(box, (box.at === undefined ? 1e4 : box.at) + (box.at === undefined ? 0 : by));
    });
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-by]');
      if (!b || b.tagName !== 'BUTTON') return;
      at = b.getAttribute('data-by');
      try { localStorage.setItem('cttc-trends', at); } catch (error) { /* for this visit only */ }
      draw(page); page.querySelector('button[data-by="' + at + '"]').focus();
    });
  }

  // ---- The page ----
  function card(m) {
    var row = m[at];
    return '<article class="tr-card"><h4><a href="#gym-exploded-' + m.app + '">' + esc(m.name) + '</a></h4><p class="tr-now">' + (row.recent === null ? '<b>First ' + at + '</b> still going' : '<b>' + esc(m.say(row.recent)) + '</b> ' + esc(m.unit.replace(/a week/, at === 'month' ? 'a month' : 'a week').replace('the week’s', 'the ' + at + '’s'))) + '</p>' + chart(m, at) + '<p>' + (said(m, at) || '&nbsp;') + '</p></article>';
  }
  function wide(m, words) { return '<article class="tr-card tr-wide"><h3>' + esc(m.name) + '</h3><p>' + words + '</p><p class="tr-now"><b>' + esc(m.say(m[at].recent)) + '</b> ' + (at === 'week' ? 'over the last 4 weeks' : 'last month') + '. ' + said(m, at) + '</p>' + chart(m, at, true) + '</article>'; }
  function draw(el) {
    page = el;
    if (!usage || !usage.ready) { el.innerHTML = '<div class="tr-head"><div><h2>Trends</h2><p>The numbers did not load. Reload the page to try again.</p></div><a class="tr-back" href="#gym-exploded">Exploded view</a></div>'; return; }
    var all = Object.keys(usage.measures).map(function (id) { return usage.measures[id]; }).filter(function (m) { return m.group; }), groups = [], a = usage.arrivals || {};
    all.forEach(function (m) { if (m.counted && groups.indexOf(m.group) < 0) groups.push(m.group); });
    var soon = all.filter(function (m) { return !m.counted; }).map(function (m) { return m.name; }), rows = usage.measures.signins[at].keys.map(function (key, i) { return i; }).reverse(), listed = all.filter(function (m) { return m.counted; });
    el.innerHTML = '<div class="tr-head"><div><h2>Trends</h2><p>What the club and its apps did each ' + at + ', through ' + esc(usage.through) + '. The number is ' + (at === 'week' ? 'typical of the last 4 whole weeks, against the 4 before' : 'the last whole month, against the one before') + '. The pale column is still going.</p></div>' +
      '<div class="tr-by" role="group" aria-label="Each column is">' + ['week', 'month'].map(function (by) { return '<button type="button" data-by="' + by + '" aria-pressed="' + (by === at) + '">' + (by === 'week' ? 'Weeks' : 'Months') + '</button>'; }).join('') + '</div><a class="tr-back" href="#gym-exploded">Exploded view</a></div>' +
      '<div class="tr-top">' + (usage.measures.passes.counted ? wide(usage.measures.passes, 'People with an active play pass, at each ' + at + '’s highest.') : '') +
      [['evening', 'Sign-ins on an evening'], ['saturday', 'Sign-ins on a Saturday']].map(function (one) { var c = a[one[0]]; return c ? '<article class="tr-card tr-wide"><h3>' + one[1] + '</h3><p>People in each ' + c.step + ' minutes, typical of the last ' + c.nights + '.</p>' + curve(c, '') + '</article>' : ''; }).join('') + '</div>' +
      groups.map(function (g) { return '<section><h3>' + esc(g) + '</h3><div class="tr-grid">' + listed.filter(function (m) { return m.group === g && m.id !== 'passes'; }).map(card).join('') + '</div></section>'; }).join('') +
      (soon.length ? '<p class="tr-soon"><b>Not counted yet:</b> ' + esc(soon.join(', ')) + '. Each appears here once its first ' + at + ' is in.</p>' : '') +
      '<details class="tr-table"><summary>Every number as a table</summary><div><table><thead><tr><th scope="col">' + (at === 'week' ? 'Week of' : 'Month') + '</th>' + listed.map(function (m) { return '<th scope="col">' + esc(m.name) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (i) { return '<tr><th scope="row">' + esc(when(usage.measures.signins[at], i, at).replace('Week of ', '')) + '</th>' + listed.map(function (m) { var v = m[at].values[i]; return '<td>' + (v === null ? '' : esc(m.say(v))) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div></details>';
  }
  return { listen: listen, draw: draw, chart: chart, curve: curve, said: said, hide: hide, use: function (u) { usage = u; } };
})();
