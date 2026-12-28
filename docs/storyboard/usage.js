// How much each app is used, week by week, for the Exploded view: the words around the numbers in data/activity.json, which
// the club's workflow counts again after every published night (scripts/build-activity.js). The page reads that file when it
// opens and runs this function on it, so nothing here goes out of date: never type a number, a month or "up" and "down".
//
// Recent means the last 4 whole weeks; a change is against the 4 before. Never a running total: it only ever goes up.
//
// measures: what is charted. { name, group, app, of: a measure in the file, or [part, whole, times]: a share or a rate;
//   unit: said after the number, per: 'week' when the weeks are averaged as a count, as: how the number is written }
//   split: a night's measure, said for Mondays and Wednesdays and for Saturdays too. tone: t-open or t-coach (trends.css), the colour of open play
//   or coaching wherever it is drawn. full: its name where its group's heading is not beside it. lead: its group's large chart,
//   and the words above it; none: what weeks of zeros are called }
// came: who came on each day of the week the club is open, as round robin, open play and coaching.
// apps: { size: how big its part is drawn (3 used by everyone, every night; 2; 1 now and then), main: the measure under its
//   name and in its chart, short: the words there ('#' is the number), also: more measures in its panel, about: a fixed line }
//   A main measure with nothing counted yet says so in amber, until its first week is in the file.
module.exports = function nightUsage(activity) {
  var empty = { taken: '', weeks: [], months: [], nights: [], week: {}, month: {}, night: {}, arrivals: {} }, file = Object.assign({}, empty, activity);
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function plus(date, days) { return new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10); }
  function day(date) { return MONTHS[+date.slice(5, 7) - 1].slice(0, 3) + ' ' + +date.slice(8, 10); }
  function whole(v) { return Math.round(v).toLocaleString('en-US'); }
  function short(v) { return v < 10 && Math.round(v * 10) % 10 ? (Math.round(v * 10) / 10).toFixed(1) : whole(v); }
  function percent(v) { return whole(v) + '%'; }
  function time(v) { return v < 90 ? whole(v) + ' seconds' : short(v / 60) + ' minutes'; }
  function hours(v) { return short(v / 60) + (short(v / 60) === '1' ? ' hour' : ' hours'); }

  // ---- The nights, added up for some days of the week ----
  // matchesMW is the matches of a week's Mondays and Wednesdays and matchesMWn how many of those nights there were; FS is
  // Friday and Saturday, and 1, 3, 5 and 6 one day. came is everyone: round robin, open play and lessons.
  var CAME = ['signins', 'openPlay', 'coached'], DAYS = { MW: [1, 3], FS: [5, 6], 1: [1], 3: [3], 5: [5], 6: [6] };
  function weekday(date) { return new Date(date + 'T00:00:00Z').getUTCDay(); }
  file.night = Object.assign({ came: file.nights.map(function (date, i) {
    var here = CAME.map(function (name) { return (file.night[name] || [])[i]; }).filter(function (v) { return v !== null && v !== undefined; });
    return here.length ? here.reduce(function (sum, v) { return sum + v; }, 0) : null;
  }) }, file.night);
  ['week', 'month'].forEach(function (at) {
    var keys = file[at + 's'], row = file[at] = Object.assign({}, file[at]);
    var into = file.nights.map(function (date) { return keys.indexOf(at === 'month' ? date.slice(0, 7) : plus(date, -((weekday(date) + 6) % 7))); });
    Object.keys(file.night).forEach(function (name) {
      Object.keys(DAYS).forEach(function (days) {
        var sum = row[name + days] = keys.map(function () { return null; }), nights = row[name + days + 'n'] = keys.map(function () { return 0; });
        file.night[name].forEach(function (v, i) {
          if (v === null || DAYS[days].indexOf(weekday(file.nights[i])) < 0 || into[i] < 0) return;
          sum[into[i]] += v; nights[into[i]]++;
        });
      });
    });
    // A week the gym was closed both Monday and Wednesday is not a week when nobody came.
    row.playersMW = (row.playersMW || []).map(function (v, i) { return row.signinsMWn && !row.signinsMWn[i] ? null : v; });
    row.came = keys.map(function (key, i) { return row.cameMW[i] === null && row.cameFS[i] === null ? null : row.cameMW[i] + row.cameFS[i]; });
  });

  var measures = {
    signinsMW: { name: 'Sign-ins', full: 'Sign-ins, Mon and Wed', group: 'Mondays and Wednesdays', app: 'desk', of: ['signinsMW', 'signinsMWn', 1], unit: 'a night' },
    playersMW: { name: 'Different players', full: 'Different players, Mon and Wed', group: 'Mondays and Wednesdays', app: 'desk', of: 'playersMW', unit: 'a week' },
    matchesMW: { name: 'Matches', full: 'Matches, Mon and Wed', group: 'Mondays and Wednesdays', app: 'records', of: ['matchesMW', 'matchesMWn', 1], unit: 'a night' },
    newMW: { name: 'New to the desk', full: 'New to the desk, Mon and Wed', group: 'Mondays and Wednesdays', app: 'desk', of: 'newPlayersMW', unit: 'a week' },

    signins6: { name: 'Saturday round robin', group: 'Fridays and Saturdays', app: 'desk', of: ['signins6', 'signins6n', 1], unit: 'sign-ins a Saturday' },
    openFS: { name: 'Open play', full: 'Open play, Fri and Sat', group: 'Fridays and Saturdays', app: 'desk', of: 'openPlayFS', unit: 'sign-ins a week', tone: 't-open', none: 'None signed in' },
    lateOnly: { name: 'Only came on a Saturday', group: 'Fridays and Saturdays', app: 'desk', of: 'lateOnly', unit: 'players a week' },
    newFS: { name: 'New to the desk', full: 'New to the desk, Fri and Sat', group: 'Fridays and Saturdays', app: 'desk', of: 'newPlayersFS', unit: 'a week' },

    coached: { name: 'Players coached', group: 'Coaching', app: 'coaching', of: 'coached', unit: 'a week', tone: 't-coach', lead: 'Different people who had a lesson. Someone with two lessons counts once.' },
    lessons: { name: 'Lessons', group: 'Coaching', app: 'coaching', of: 'lessons', unit: 'a week', tone: 't-coach' },
    lessonMinutes: { name: 'Time on the table', full: 'Lesson time', group: 'Coaching', app: 'coaching', of: 'lessonMinutes', as: hours, unit: 'a week', tone: 't-coach' },
    newCoached: { name: 'First lesson ever', group: 'Coaching', app: 'coaching', of: 'newCoached', unit: 'players a week', tone: 't-coach' },
    coachesTaught: { name: 'Coaches teaching', group: 'Coaching', app: 'coaching', of: 'coachesTaught', unit: 'a week', tone: 't-coach' },

    passes: { name: 'Active Zeffy passes', group: 'Paying', app: 'zeffy', of: 'passes', unit: 'at the week’s highest', lead: 'People with an active play pass, at each week’s highest.' },
    passPlayed: { name: 'Pass holders who played', group: 'Paying', app: 'zeffy', of: 'passPlayed', unit: 'a week' },
    card: { name: 'Paid by card', group: 'Paying', app: 'clover', of: ['card', 'nights', 1], unit: 'a night', split: 'card' },
    venmo: { name: 'Paid by Venmo', group: 'Paying', app: 'venmo', of: ['venmo', 'nights', 1], unit: 'a night', split: 'venmo' },
    cash: { name: 'Paid in cash', group: 'Paying', app: 'cash', of: ['cash', 'nights', 1], unit: 'a night', split: 'cash' },
    matched: { name: 'Cards matched by themselves', group: 'Paying', app: 'clover', of: ['cardItself', ['cardItself', 'cardHand'], 100], as: percent, unit: 'of card payments' },
    payAhead: { name: 'Paid ahead by card', group: 'Paying', app: 'pay', of: 'payAhead', unit: 'a week' },
    payAheadFailed: { name: 'Pay ahead tries that failed', group: 'Paying', app: 'pay', of: 'payAheadFailed', unit: 'a week' },

    textedAhead: { name: 'Texted ahead', group: 'Before they come', app: 'texts', of: ['textedAhead', 'nights', 1], unit: 'sign-ups a night', split: 'textedAhead' },
    texts: { name: 'Texts to the club', group: 'Before they come', app: 'texts', of: 'texts', unit: 'a week' },
    answerSeconds: { name: 'Text to answer', group: 'Before they come', app: 'texts', of: 'answerSeconds', as: time, unit: 'typically' },
    forecastOff: { name: 'Tonight forecast off by', group: 'Before they come', app: 'tonight', of: 'forecastOff', unit: 'people, typically' },
    volunteers: { name: 'Volunteer spots filled', group: 'Before they come', app: 'volunteer', of: 'volunteers', unit: 'a week' },

    signedFromText: { name: 'Signed in from their text', group: 'At the desk', app: 'desk', of: ['signedFromText', 'signins', 100], as: percent, unit: 'of sign-ins' },
    signedFromPayment: { name: 'Signed in from their payment', group: 'At the desk', app: 'desk', of: ['signedFromPayment', 'signins', 100], as: percent, unit: 'of sign-ins' },
    projectorHours: { name: 'Projector on the wall', group: 'At the desk', app: 'projector', of: ['projectorHours', 'nights', 1], unit: 'hours a night' },
    saveSeconds: { name: 'Desk save', group: 'At the desk', app: 'desk', of: 'saveSeconds', as: function (v) { return short(v) + ' seconds'; }, unit: 'typically' },
    problems: { name: 'Hiccups the desk logged', group: 'At the desk', app: 'desk', of: 'problems', unit: 'a week' },
    cashOpened: { name: 'Cash flow page opened', group: 'At the desk', app: 'cash', of: 'cashOpened', unit: 'times a week' },
    volunteerAdmin: { name: 'Volunteer Admin changes', group: 'At the desk', app: 'voladmin', of: 'volunteerAdmin', unit: 'a week' },
    coachAdmin: { name: 'Coach Admin actions', group: 'At the desk', app: 'coachadmin', of: 'coachAdmin', unit: 'a week' },
    gmailReads: { name: 'Gmail reads', group: 'At the desk', app: 'mail', of: 'gmailReads', unit: 'a day (limit 20,000)' },

    liveSeconds: { name: 'Finalize to live', group: 'Afterwards', app: 'publish', of: 'liveSeconds', as: time, unit: 'typically' },
    emailed: { name: 'Results email reaches', group: 'Afterwards', app: 'email', of: 'emailed', unit: 'subscribers' },
    emailSeconds: { name: 'Finalize to email', group: 'Afterwards', app: 'email', of: 'emailSeconds', as: time, unit: 'typically' },
    emailList: { name: 'Email list opened for an update', group: 'Afterwards', app: 'outside1', of: 'emailList', unit: 'times a week' },

    visitsHome: { name: 'Home page', group: 'Site pages opened', app: 'home', of: 'visitsHome', unit: 'times a week' },
    visitsTonight: { name: 'Tonight page', group: 'Site pages opened', app: 'tonight', of: 'visitsTonight', unit: 'times a week' },
    visitsResults: { name: 'Results and ratings', group: 'Site pages opened', app: 'results', of: 'visitsResults', unit: 'times a week' },
    visitsCoaching: { name: 'Coaching page', group: 'Site pages opened', app: 'coaching', of: 'visitsCoaching', unit: 'times a week' },
    visitsFirst: { name: 'First Visit and Rules', group: 'Site pages opened', app: 'visit', of: 'visitsFirst', unit: 'times a week' },
    visitsJoin: { name: 'Membership page', group: 'Site pages opened', app: 'join', of: 'visitsJoin', unit: 'times a week' },
    visitsText: { name: 'Text CTTC page', group: 'Site pages opened', app: 'texts', of: 'visitsText', unit: 'times a week' },
    visitsAbout: { name: 'About, Contact and Pictures', group: 'Site pages opened', app: 'outside2', of: 'visitsAbout', unit: 'times a week' },
    visitsGuide: { name: 'This guide', group: 'Site pages opened', app: 'outside3', of: 'visitsGuide', unit: 'times a week' },

    // Every night together: in the parts' own panels, not in Trends, which keeps the two kinds of night apart.
    signins: { name: 'Sign-ins', app: 'desk', of: ['signins', 'nights', 1], unit: 'a night' },
    players: { name: 'Different players', app: 'desk', of: 'players', unit: 'a week' },
    newPlayers: { name: 'New to the desk', app: 'desk', of: 'newPlayers', unit: 'a week' },
    matches: { name: 'Matches', app: 'records', of: ['matches', 'nights', 1], unit: 'a night' },
    openPlay: { name: 'Open play sign-ins', app: 'desk', of: 'openPlay', unit: 'a week' },

    // Said on the walk through one night only (journey.js).
    nights: { of: 'nights' },
    apart: { of: 'apart' },
    ratingMove: { of: 'ratingMove' }
  };

  // ---- A measure's weeks and months, and what they say ----
  function parts(m, name, at, i) {
    var row = file[at][name];
    return row && row[i] !== null && row[i] !== undefined ? row[i] : null;
  }
  // One bucket: [the value on top, what it is divided by].
  function piece(m, at, i) {
    if (typeof m.of === 'string') { var v = parts(m, m.of, at, i); return v === null ? null : [v, 1]; }
    var top = parts(m, m.of[0], at, i), under = [].concat(m.of[1]).map(function (name) { return parts(m, name, at, i); });
    if (top === null || under.every(function (v) { return v === null; })) return null;
    var sum = under.reduce(function (all, v) { return all + (v || 0); }, 0);
    return sum ? [top * m.of[2], sum] : null;
  }
  function over(list) { // several buckets as one value: rates by their sums, the rest as an average
    var have = list.filter(Boolean);
    if (!have.length) return null;
    return have.reduce(function (sum, p) { return sum + p[0]; }, 0) / have.reduce(function (sum, p) { return sum + p[1]; }, 0);
  }
  function read(m, at) {
    var keys = file[at === 'week' ? 'weeks' : 'months'], all = keys.map(function (key, i) { return piece(m, at, i); });
    // The bucket today falls in is not whole yet: drawn paler, and left out of every comparison. One day of a week is whole
    // once it has come.
    var open = m.day && at === 'week' ? all.length && !all[all.length - 1] : keys.length && file.taken < (at === 'week' ? plus(keys[keys.length - 1], 6) : plus(plus(file.taken.slice(0, 8) + '01', 32).slice(0, 8) + '01', -1));
    var done = open ? all.slice(0, -1) : all, span = at === 'week' ? 4 : 1, word = at === 'week' ? 'week' : 'month';
    while (done.length && !done[0]) done = done.slice(1);
    // Counting began partway through its first week or month: drawn, never compared.
    if (done.length > 1) done = done.slice(1);
    var recent = over(done.slice(-span)), before = done.length > span ? over(done.slice(-span * 2, -span)) : null, out = {
      keys: keys, open: !!open, recent: recent, values: all.map(function (p) { return p ? p[0] / p[1] : null; }), trend: '', arrow: ''
    };
    var flat = 0, quiet = 0, i;
    if (recent === null) return out;
    var each = done.map(function (p) { return p ? p[0] / p[1] : null; });
    // A week with no such night (the gym was closed) says nothing either way.
    var held = each.filter(function (v) { return v !== null; });
    for (i = held.length - 1; i >= 0 && !held[i]; i--) quiet++;
    if (quiet === held.length) { out.idle = quiet; out.trend = 'Not used since counting began'; return out; }
    if (quiet > (at === 'week' ? 2 : 1)) { out.idle = quiet; out.trend = (m.none || 'Not used') + ' for ' + quiet + ' ' + word + 's' + (open && out.values[out.values.length - 1] ? ' before this one' : ''); return out; }
    if (at === 'week' ? done.length < 5 : done.length < 2) { out.trend = 'Too new to compare'; return out; }
    var change = before ? (recent - before) / before : 1, small = Math.abs(recent - before) < (m.as === time ? 5 : 0.75);
    if (Math.abs(change) >= 0.1 && !small) {
      out.arrow = change > 0 ? 'up' : 'down';
      out.trend = (change > 0 ? 'Up' : 'Down') + (before ? ' ' + (change > 2 ? 'from ' + (m.as || short)(before) : percent(Math.abs(change) * 100)) : '') + (at === 'week' ? ' on the 4 weeks before' : ' on the month before');
      return out;
    }
    for (i = each.length - 1; i >= 0 && each[i] !== null && Math.abs(each[i] - recent) <= Math.max(0.12 * recent, 0.75); i--) flat++;
    out.arrow = 'level';
    out.trend = flat > 4 ? 'Steady for ' + flat + ' ' + word + 's' : 'About the same as before';
    return out;
  }
  function ready(m, id) {
    m.id = id; m.say = m.as || short; m.full = m.full || m.name; m.week = read(m, 'week'); m.month = read(m, 'month');
    m.counted = m.week.values.some(function (v) { return v !== null; });
    return m;
  }
  Object.keys(measures).forEach(function (id) { ready(measures[id], id); });
  Object.keys(measures).forEach(function (id) {
    var m = measures[id];
    if (m.split) m.halves = [['Mon & Wed', 'MW'], ['Sat', '6']].map(function (one) { return { name: one[0], of: ready({ of: [m.split + one[1], m.split + one[1] + 'n', 1] }, id) }; });
  });

  // ---- Who came, by day: each day's own weeks (its one night) and months (its typical night), and all days together ----
  function kinds(days, at) { // each bucket as [round robin, open play, coaching], null where that was not counted
    return file[at + 's'].map(function (key, i) {
      return CAME.map(function (name) {
        var row = file[at], v = days ? row[name + days] && row[name + days][i] : row[name + 'MW'] && (row[name + 'MW'][i] === null && row[name + 'FS'][i] === null ? null : row[name + 'MW'][i] + row[name + 'FS'][i]);
        return v === null || v === undefined ? null : days ? v / (row['came' + days + 'n'][i] || 1) : v;
      });
    });
  }
  function together(m, days) { ready(m, 'came' + days); m.kinds = { week: kinds(days, 'week'), month: kinds(days, 'month') }; return m; }
  var came = {
    kinds: [{ name: 'Round robin', tone: '' }, { name: 'Open play', tone: 't-open' }, { name: 'Coaching', tone: 't-coach' }],
    days: [['Monday', 1], ['Wednesday', 3], ['Friday', 5], ['Saturday', 6]].map(function (one) { return together({ name: one[0], day: one[1], of: ['came' + one[1], 'came' + one[1] + 'n', 1], unit: 'came', none: 'Nobody' }, one[1]); }),
    all: together({ name: 'Everyone who came', of: 'came', unit: 'a week' }, '')
  };
  came.of = function (id) { return came.all.id === id ? came.all : came.days.filter(function (m) { return m.id === id; })[0]; };
  function number(id) { var m = measures[id]; return m.week.recent === null ? '' : m.say(m.week.recent); }
  function fact(id, words) { return id && number(id) ? [number(id), words] : null; }

  // ---- The apps ----
  var opens = 'How often this page is opened, with nothing about who.';
  var apps = {
    home: { size: 2, main: 'visitsHome', short: 'Opened # times a week', gap: opens },
    visit: { size: 1, main: 'visitsFirst', short: 'Opened # times a week', gap: opens },
    join: { size: 1, main: 'visitsJoin', short: 'Opened # times a week', gap: opens },
    tonight: { size: 2, main: 'forecastOff', short: 'Forecast off by #', also: ['visitsTonight'] },
    pay: { size: 1, main: 'payAhead', short: '# a week', also: ['payAheadFailed'] },
    volunteer: { size: 2, main: 'volunteers', short: '# spots a week', gap: 'How many spots are filled each week. The count begins with the week of December 28.' },
    coaching: { size: 2, main: 'coached', short: '# players a week', also: ['lessons', 'visitsCoaching'] },
    results: { size: 3, main: 'visitsResults', short: 'Opened # times a week', gap: opens },
    email: { size: 2, main: 'emailed', short: '# subscribers', also: ['emailSeconds'] },
    desk: { size: 3, main: 'signins', short: '# sign-ins a night', also: ['players', 'newPlayers', 'signedFromText', 'signedFromPayment', 'saveSeconds'], arrivals: true },
    projector: { size: 3, main: 'projectorHours', short: '# hours a night' },
    cash: { size: 1, main: 'cashOpened', short: 'Opened # times a week', also: ['cash'], gap: 'How often it is opened.' },
    voladmin: { size: 1, main: 'volunteerAdmin', short: '# changes a week' },
    coachadmin: { size: 1, main: 'coachAdmin', short: '# actions a week' },
    texts: { size: 3, main: 'textedAhead', short: '# sign-ups a night', also: ['answerSeconds', 'texts', 'visitsText'] },
    mail: { size: 2, main: 'gmailReads', short: '# reads a day' },
    whatsapp: { size: 1, about: 'WhatsApp’s own app' },
    clover: { size: 2, main: 'card', short: '# payments a night', also: ['matched'] },
    venmo: { size: 1, main: 'venmo', short: '# payments a night' },
    zeffy: { size: 2, main: 'passes', short: '# active passes', also: ['passPlayed'] },
    records: { size: 2, main: 'matches', short: '# matches a night' },
    publish: { size: 2, main: 'liveSeconds', short: 'Live in #' },
    usatt: { size: 1, gap: 'When it last looked, and what changed.' },
    summary: { size: 1, about: 'One email every morning' }
  };
  // In the order of `outside` in apps.js.
  var outside = [{ gap: 'How often the meeting app is used.' }, { main: 'emailList', short: 'Opened # times a week' }, { main: 'visitsAbout', short: 'Opened # times a week', gap: opens }, { main: 'visitsGuide', short: 'Opened # times a week', gap: opens }];
  Object.keys(apps).map(function (id) { return apps[id]; }).concat(outside).forEach(function (use) {
    var m = measures[use.main];
    if (m && m.counted) {
      // Rounded to nothing over the last 4 weeks: say when it was used, not "0 a week".
      use.arrow = m.week.arrow;
      use.words = m.week.recent === null ? 'Counting since ' + day(file.weeks[m.week.values.findIndex(function (v) { return v !== null; })]) : m.week.idle ? (/before this one/.test(m.week.trend) ? 'Used this week' : /since/.test(m.week.trend) ? 'Not used yet' : 'Idle for ' + m.week.idle + ' weeks') : use.short.replace('#', number(use.main));
      delete use.gap;
    } else use.words = use.about || (activity ? 'Not counted yet' : '');
    use.charts = [use.main].concat(use.also || []).filter(function (id) { return id && measures[id].counted; });
  });

  return { ready: !!activity, through: file.taken ? day(file.taken) + ', ' + file.taken.slice(0, 4) : '', measures: measures, apps: apps, outside: outside, fact: fact, arrivals: file.arrivals, came: came, taken: file.taken, nights: file.nights, night: file.night, short: short, plus: plus, day: day, monthName: function (key) { return MONTHS[+key.slice(5, 7) - 1]; } };
};
