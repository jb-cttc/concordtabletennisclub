// The charts of the Exploded view and its Trends page (#gym-exploded-trends): what usage.js says about data/activity.json,
// drawn as one column a week or a month. A column is a plain box, so a year of weeks fits any width. exploded.js opens it.
// Trends keeps the two kinds of night apart: who came is drawn for each day (or the whole week), stacked as round robin, open
// play and coaching, and Mondays and Wednesdays have their own charts, as do Fridays and Saturdays, and coaching. One colour
// means one thing everywhere: blue the round robin (and any plain count), green open play, orange coaching.
var nightTrends = (function () {
  'use strict';
  var MOST = { week: 52, month: 36 }, MOST_DAY = { week: 26, month: 24 }, at = 'week', whole = false, usage = null, tip = null, page = null;
  try { if (localStorage.getItem('cttc-trends') === 'month') at = 'month'; whole = localStorage.getItem('cttc-trends-days') === 'whole'; } catch (error) { /* weeks, each day */ }
  function keep(name, value) { try { localStorage.setItem(name, value); } catch (error) { /* for this visit only */ } }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function clock(minutes) { return (Math.floor(minutes / 60) + 11) % 12 + 1 + ':' + ('0' + minutes % 60).slice(-2); }
  function when(row, i, by) { var key = row.keys[i]; return (by === 'week' ? 'Week of ' + usage.day(key) : usage.monthName(key) + ' ' + key.slice(0, 4)) + (row.open && i === row.keys.length - 1 ? ', so far' : ''); }
  function said(m, by) { var t = m[by].trend; return t && '<span class="tr-way">' + (m[by].arrow === 'up' ? '<i aria-hidden="true">▲</i> ' : m[by].arrow === 'down' ? '<i aria-hidden="true">▼</i> ' : '') + esc(t) + '</span>'; }
  // Three round lines up the side: 0, half, top.
  function top(max) { var step = Math.pow(10, Math.floor(Math.log10(max / 2 || 1))), half = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 10].map(function (k) { return k * step; }).filter(function (v) { return v * 2 >= max; })[0]; return half * 2; }

  // One measure's columns. big: with the lines and dates of a chart that stands alone; a number: charts side by side share it as
  // their top. A measure with kinds (usage.came) stacks them in each column.
  function chart(m, by, big) {
    var row = m[by], most = m.day ? MOST_DAY[by] : MOST[by], first = m.day ? usage.came.days.map(function (d) { return start(d[by], most); }).sort(function (a, b) { return a - b; })[0] : start(row, most);
    var values = row.values.slice(first), max = Math.max.apply(null, values.concat(0.001)), high = big > 1 ? big : big ? top(max) : max, peak = values.lastIndexOf(max), months = {};
    var bars = values.map(function (v, i) {
      var k = first + i, last = i === values.length - 1, says = big && v !== null && (i === peak || (last && v && peak < i - 1));
      return '<span data-i="' + k + '"' + (row.open && last ? ' class="open"' : '') + '><i' + (v === null ? ' class="none"' : m.kinds ? ' class="kinds"' : '') + ' style="height:' + (v === null ? 0 : (v / high * 100).toFixed(1)) + '%">' + (v !== null && m.kinds ? stack(m.kinds[by][k]) : '') + (says ? '<b>' + esc(m.say(v)) + '</b>' : '') + '</i></span>';
    }).join('');
    // A month's name goes under the first column in it; the one the chart begins with gives way when the next is too close.
    var days = values.map(function (v, i) { var key = row.keys[first + i]; return m.day && by === 'week' ? usage.plus(key, (m.day + 6) % 7) : key; });
    var dates = days.map(function (key, i) {
      var month = key.slice(0, 7), name = usage.monthName(key).slice(0, 3), blank = by === 'week' ? months[month] || (!i && days.slice(1, 3).some(function (next) { return next.slice(0, 7) !== month; })) : i && +key.slice(5, 7) % 3 !== 1 && values.length > 12;
      months[month] = 1;
      return '<span>' + (blank ? '' : name + (by === 'month' && !m.day && (!i || key.slice(5, 7) === '01') ? ' ' + key.slice(0, 4) : '')) + '</span>';
    }).join('');
    return '<div class="tr-plot' + (big ? ' big' : '') + (m.tone ? ' ' + m.tone : '') + '" data-measure="' + m.id + '" data-by="' + by + '" tabindex="0" role="img" aria-label="' + esc(m.full + ', each ' + by + ': ' + (row.recent === null ? 'counting began' : m.say(row.recent) + ' ' + m.unit + '. ' + row.trend)) + '">' +
      (big ? '<div class="tr-lines">' + [high, high / 2, 0].map(function (v) { return '<span>' + esc(m.say(v)) + '</span>'; }).join('') + '</div>' : '') +
      '<div class="tr-bars">' + bars + '</div>' + (big ? '<div class="tr-dates">' + dates + '</div>' : '') + '</div>';
  }
  function start(row, most) { return Math.max(0, row.values.findIndex(function (v) { return v !== null; }), row.keys.length - most); }
  function stack(parts) { return '<em>' + parts.map(function (v, i) { return v ? '<u class="' + usage.came.kinds[i].tone + '" style="flex-grow:' + v + '"></u>' : ''; }).join('') + '</em>'; }

  // When people sign in, over a typical night. W: how wide it will be drawn, so its words keep their size.
  function curve(a, name, W) {
    if (!a) return '';
    W = W || 380;
    var H = Math.round(Math.min(245, W / 2)), L = 30, B = 24, T = 26, high = top(Math.max.apply(null, a.people)), peak = a.people.indexOf(Math.max.apply(null, a.people)), step = (W - L - 8) / a.people.length;
    function x(i) { return L + step * (i + 0.5); } function y(v) { return H - B - v / high * (H - B - T); }
    var pts = a.people.map(function (v, i) { return [x(i), y(v)]; }), d = 'M' + pts[0].map(Math.round).join(' ');
    // Level where it turns, so the curve never goes above or below what was counted.
    for (var i = 1; i < pts.length; i++) { var mid = (pts[i - 1][0] + pts[i][0]) / 2; d += 'C' + mid.toFixed(1) + ' ' + pts[i - 1][1].toFixed(1) + ' ' + mid.toFixed(1) + ' ' + pts[i][1].toFixed(1) + ' ' + pts[i][0].toFixed(1) + ' ' + pts[i][1].toFixed(1); }
    var says = clock(a.start + peak * a.step) + ' to ' + clock(a.start + (peak + 1) * a.step);
    return '<figure class="tr-curve"><figcaption>' + (name ? '<b>' + name + '</b> ' : '') + 'Busiest ' + says + '</figcaption><svg viewBox="0 0 ' + W + ' ' + H + '" data-w="' + W + '" data-curve="' + (a === usage.arrivals.evening ? 'evening' : 'saturday') + '" tabindex="0" role="img" aria-label="' + esc('Most sign in from ' + says) + '">' +
      [high, high / 2, 0].map(function (v) { return '<path class="line" d="M' + L + ' ' + y(v) + 'H' + W + '"/><text x="' + (L - 7) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v + '</text>'; }).join('') +
      a.people.map(function (v, i) { var t = a.start + i * a.step; return t % 30 ? '' : '<text x="' + (x(i) - step / 2) + '" y="' + (H - 5) + '" text-anchor="middle">' + clock(t) + '</text>'; }).join('') +
      '<path class="wash" d="' + d + 'V' + y(0) + 'H' + pts[0][0].toFixed(1) + 'Z"/><path class="curve" d="' + d + '"/><circle cx="' + pts[peak][0] + '" cy="' + pts[peak][1] + '" r="4.5"/><text class="most" x="' + pts[peak][0] + '" y="' + (pts[peak][1] - 11) + '" text-anchor="middle">' + a.people[peak] + '</text>' +
      '<path class="hair" d=""/><rect width="' + W + '" height="' + H + '" fill="#0000"/></svg></figure>';
  }

  // ---- The number under the pointer, or under the arrow keys ----
  function show(box, i) {
    var words = '', x, y, r = box.getBoundingClientRect();
    if (box.hasAttribute('data-curve')) {
      var a = usage.arrivals[box.getAttribute('data-curve')], W = +box.getAttribute('data-w'), step = (W - 38) / a.people.length, k = r.width / W;
      i = Math.max(0, Math.min(a.people.length - 1, i)); x = r.left + (30 + step * (i + 0.5)) * k; y = r.top + 14 * k;
      box.querySelector('.hair').setAttribute('d', 'M' + (30 + step * (i + 0.5)) + ' 26V' + (box.viewBox.baseVal.height - 24));
      words = '<b>' + a.people[i] + '</b> sign in, ' + clock(a.start + i * a.step) + ' to ' + clock(a.start + (i + 1) * a.step);
    } else {
      var id = box.getAttribute('data-measure'), m = usage.measures[id] || usage.came.of(id), by = box.getAttribute('data-by'), bars = box.querySelectorAll('[data-i]');
      i = Math.max(0, Math.min(bars.length - 1, i));
      var bar = bars[i], j = +bar.getAttribute('data-i'), q = bar.getBoundingClientRect(), v = m[by].values[j];
      hide(); bar.classList.add('on'); x = q.left + q.width / 2; y = r.top;
      words = m.kinds ? came(m, by, j) : (v === null ? 'Not counted' : '<b>' + esc(m.say(v)) + '</b>') + ' ' + esc(when(m[by], j, by));
    }
    box.at = i;
    if (!tip) { tip = document.createElement('div'); tip.className = 'tr-tip'; document.getElementById('exploded').appendChild(tip); }
    tip.innerHTML = words; tip.hidden = false;
    var w = tip.offsetWidth; tip.style.left = Math.max(6, Math.min(document.documentElement.clientWidth - w - 6, x - w / 2)) + 'px'; tip.style.top = Math.max(4, y - tip.offsetHeight - 6) + 'px';
  }
  // Everyone who came in one column, and as what.
  function came(m, by, i) {
    var key = m[by].keys[i], v = m[by].values[i], date = m.day && usage.plus(key, (m.day + 6) % 7);
    var name = !m.day ? when(m[by], i, by) : by === 'week' ? m.name + ', ' + usage.day(date) : 'A ' + m.name + ' in ' + when(m[by], i, by);
    if (v === null) return esc(name) + '<br>' + (by === 'week' && date > usage.taken ? 'Still to come' : 'Closed, or nobody signed in');
    return '<b>' + esc(m.say(v)) + '</b> ' + esc(name) + usage.came.kinds.map(function (kind, k) {
      var one = m.kinds[by][i][k];
      return one === null ? '' : '<br><s class="' + kind.tone + '"></s><b>' + esc(usage.short(one)) + '</b> ' + kind.name;
    }).join('');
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
      if (box.hasAttribute('data-curve')) { var r = box.getBoundingClientRect(), W = +box.getAttribute('data-w'); i = Math.floor(((e.clientX - r.left) / r.width * W - 30) / (W - 38) * usage.arrivals[box.getAttribute('data-curve')].people.length); }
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
      var b = e.target.closest('button[data-by], button[data-days]'), days = b && b.getAttribute('data-days');
      if (!b) return;
      if (days) { whole = days === 'whole'; keep('cttc-trends-days', days); } else { at = b.getAttribute('data-by'); keep('cttc-trends', at); }
      draw(page); page.querySelector(days ? 'button[data-days="' + days + '"]' : 'button[data-by="' + at + '"]').focus();
    });
  }

  // ---- The page ----
  // What a group's heading says under it, and the large chart it begins with.
  var ABOUT = {
    'Mondays and Wednesdays': function () { return 'Round robin nights.'; },
    'Fridays and Saturdays': function () { return 'Friday is open play and coaching. Saturday adds a round robin.' + (fridays() ? '' : ' <b>Friday open play is missing:</b> nobody has been signed in for it at the desk, so Fridays show lessons only.'); },
    Coaching: function () { return 'Lessons on the day they were held, from the coaching app: confirmed, and not cancelled.'; }
  };
  function fridays() { return usage.nights.some(function (date, i) { return new Date(date + 'T00:00:00Z').getUTCDay() === 5 && usage.night.openPlay[i]; }); }
  function per(unit) { return unit.replace(/a week/, at === 'month' ? 'a month' : 'a week').replace('the week’s', 'the ' + at + '’s'); }
  function now(m) { var row = m[at]; return '<p class="tr-now">' + (row.recent === null ? '<b>First ' + at + '</b> still going' : '<b>' + esc(m.say(row.recent)) + '</b> ' + esc(per(m.unit))) + '</p>'; }
  function card(m) {
    var halves = (m.halves || []).filter(function (one) { return one.of[at].recent !== null; });
    return '<article class="tr-card"><h4><a href="#gym-exploded-' + m.app + '">' + esc(m.name) + '</a></h4>' + now(m) + chart(m, at) + '<p>' + (said(m, at) || '&nbsp;') + '</p>' +
      (halves.length > 1 ? '<p class="tr-halves">' + halves.map(function (one) { return esc(one.name) + ' <b>' + esc(m.say(one.of[at].recent)) + '</b>'; }).join(' · ') + '</p>' : '') + '</article>';
  }
  function wide(m) { return '<article class="tr-card tr-wide"><h4><a href="#gym-exploded-' + m.app + '">' + esc(m.name) + '</a></h4><p>' + esc(m.lead.replace('each week’s', 'each ' + at + '’s')) + '</p>' + now(m) + chart(m, at, true) + '<p>' + (said(m, at) || '&nbsp;') + '</p></article>'; }
  function arriving(c, name) { return c ? '<article class="tr-card tr-wide"><h4>When they sign in</h4><p>People in each ' + c.step + ' minutes, typical of the last ' + c.nights + ' ' + name + '.</p>' + curve(c, '', Math.round(page.clientWidth > 1000 ? page.clientWidth / 2 - 40 : Math.max(300, page.clientWidth - 62))) + '</article>' : ''; }
  function buttons(name, label, list, on) { return '<div class="tr-by" role="group" aria-label="' + label + '">' + list.map(function (one) { return '<button type="button" data-' + name + '="' + one[0] + '" aria-pressed="' + (one[0] === on) + '">' + one[1] + '</button>'; }).join('') + '</div>'; }

  // Who came: the four days side by side, all to one height, or the whole week as one chart.
  function who() {
    var c = usage.came, all = c.all, high = top(Math.max.apply(null, c.days.map(function (m) { return Math.max.apply(null, m[at].values.slice(start(m[at], MOST_DAY[at])).concat(0.001)); })));
    // The last 4 whole weeks (or the last whole month) of each kind, beside its colour.
    var row = all[at], done = all.kinds[at].slice(0, row.open ? -1 : undefined).slice(at === 'week' ? -4 : -1);
    function typical(k) { var have = done.map(function (one) { return one[k]; }).filter(function (v) { return v !== null; }); return have.length ? ' <b>' + esc(usage.short(have.reduce(function (sum, v) { return sum + v; }, 0) / have.length)) + '</b> a ' + at : ''; }
    return '<section class="tr-card tr-who"><div class="tr-whohead"><div><h3>Who came</h3><p>' + (whole ? 'Everyone in a ' + at + ', every night added up.' : at === 'week' ? 'One column a week for each day the club is open.' : 'A typical night of each day, one column a month.') + ' A lesson counts its student.</p></div>' +
      buttons('days', 'Show', [['each', 'Each day'], ['whole', 'Whole ' + at]], whole ? 'whole' : 'each') + '</div>' +
      '<p class="tr-key">' + c.kinds.map(function (kind, k) { return '<span><s class="' + kind.tone + '"></s>' + kind.name + (whole ? typical(k) : '') + '</span>'; }).join('') + '</p>' +
      (whole ? '<div class="tr-all">' + now(all) + chart(all, at, true) + '<p>' + said(all, at) + '</p></div>' :
        '<div class="tr-days">' + c.days.map(function (m) { return '<div><h4>' + m.name + '</h4><p class="tr-now">' + (m[at].recent === null ? '<b>–</b>' : '<b>' + esc(m.say(m[at].recent)) + '</b> ' + (m.day === 5 && !fridays() ? 'lesson students' : 'came')) + '</p>' + chart(m, at, high) + '<p>' + (said(m, at) || '&nbsp;') + '</p></div>'; }).join('') + '</div>') + '</section>';
  }
  function table(head, rows) { return '<div><table><thead><tr>' + head.map(function (name) { return '<th scope="col">' + esc(name) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.map(function (row) { return '<tr>' + row.map(function (v, i) { return i ? '<td>' + esc(v) + '</td>' : '<th scope="row">' + esc(v) + '</th>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>'; }
  function nightly() {
    var show = [['signins', 'Round robin'], ['openPlay', 'Open play'], ['coached', 'Students coached'], ['lessons', 'Lessons'], ['matches', 'Matches'], ['newPlayers', 'New to the desk']].filter(function (one) { return usage.night[one[0]]; });
    return table(['Night'].concat(show.map(function (one) { return one[1]; })), usage.nights.map(function (date, i) {
      return [new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }) + ', ' + usage.day(date) + ', ' + date.slice(0, 4)].concat(show.map(function (one) { var v = usage.night[one[0]][i]; return v === null ? '' : usage.short(v); }));
    }).reverse());
  }
  function draw(el) {
    page = el;
    if (!usage || !usage.ready) { el.innerHTML = '<div class="tr-head"><div><h2>Trends</h2><p>The numbers did not load. Reload the page to try again.</p></div><a class="tr-back" href="#gym-exploded">Exploded view</a></div>'; return; }
    var all = Object.keys(usage.measures).map(function (id) { return usage.measures[id]; }).filter(function (m) { return m.group; }), groups = [], a = usage.arrivals || {};
    all.forEach(function (m) { if (m.counted && groups.indexOf(m.group) < 0) groups.push(m.group); });
    var soon = all.filter(function (m) { return !m.counted; }).map(function (m) { return m.full; }), rows = usage.measures.signins[at].keys.map(function (key, i) { return i; }).reverse(), listed = all.filter(function (m) { return m.counted; });
    var first = { 'Mondays and Wednesdays': arriving(a.evening, 'nights'), 'Fridays and Saturdays': arriving(a.saturday, 'Saturdays') };
    el.innerHTML = '<div class="tr-head"><div><h2>Trends</h2><p>What the club and its apps did each ' + at + ', through ' + esc(usage.through) + '. The number is ' + (at === 'week' ? 'typical of the last 4 whole weeks, against the 4 before' : 'the last whole month, against the one before') + '. The pale column is still going.</p></div>' +
      buttons('by', 'Each column is', [['week', 'Weeks'], ['month', 'Months']], at) + '<a class="tr-back" href="#gym-exploded">Exploded view</a></div>' + who() +
      groups.map(function (g) {
        var mine = listed.filter(function (m) { return m.group === g; });
        return '<section><h3>' + esc(g) + '</h3>' + (ABOUT[g] ? '<p>' + ABOUT[g]() + '</p>' : '') + '<div class="tr-grid">' + (first[g] || '') + mine.map(function (m) { return m.lead ? wide(m) : card(m); }).join('') + '</div></section>';
      }).join('') +
      (soon.length ? '<p class="tr-soon"><b>Not counted yet:</b> ' + esc(soon.join(', ')) + '. Each appears here once its first ' + at + ' is in.</p>' : '') +
      '<details class="tr-table"><summary>Every night as a table</summary>' + nightly() + '</details>' +
      '<details class="tr-table"><summary>Every ' + at + ' as a table</summary>' + table([at === 'week' ? 'Week of' : 'Month'].concat(listed.map(function (m) { return m.full; })), rows.map(function (i) {
        return [when(usage.measures.signins[at], i, at).replace('Week of ', '')].concat(listed.map(function (m) { var v = m[at].values[i]; return v === null ? '' : m.say(v); }));
      })) + '</details>';
  }
  return { listen: listen, draw: draw, chart: chart, curve: curve, said: said, hide: hide, use: function (u) { usage = u; } };
})();
