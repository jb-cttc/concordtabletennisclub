// How much each app is used, week by week, for the Exploded view: the words around the numbers in data/activity.json, which
// the club's workflow counts again after every published night (scripts/build-activity.js). The page reads that file when it
// opens and runs this function on it, so nothing here goes out of date: never type a number, a month or "up" and "down".
//
// Recent means the last 4 whole weeks; a change is against the 4 before. Never a running total: it only ever goes up.
//
// measures: what is charted. { name, group, app, of: a measure in the file, or [part, whole, times]: a share or a rate;
//   unit: said after the number, per: 'week' when the weeks are averaged as a count, as: how the number is written }
// apps: { size: how big its part is drawn (3 used by everyone, every night; 2; 1 now and then), main: the measure under its
//   name and in its chart, short: the words there ('#' is the number), also: more measures in its panel, about: a fixed line }
//   A main measure with nothing counted yet says so in amber, until its first week is in the file.
module.exports = function nightUsage(activity) {
  var empty = { taken: '', weeks: [], months: [], week: {}, month: {}, arrivals: {} }, file = activity || empty;
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function plus(date, days) { return new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10); }
  function day(date) { return MONTHS[+date.slice(5, 7) - 1].slice(0, 3) + ' ' + +date.slice(8, 10); }
  function whole(v) { return Math.round(v).toLocaleString('en-US'); }
  function short(v) { return v < 10 && Math.round(v * 10) % 10 ? (Math.round(v * 10) / 10).toFixed(1) : whole(v); }
  function percent(v) { return whole(v) + '%'; }
  function time(v) { return v < 90 ? whole(v) + ' seconds' : short(v / 60) + ' minutes'; }

  var measures = {
    signins: { name: 'Sign-ins', group: 'Playing', app: 'desk', of: ['signins', 'nights', 1], unit: 'a night' },
    players: { name: 'Different players', group: 'Playing', app: 'desk', of: 'players', unit: 'a week' },
    newPlayers: { name: 'New to the desk', group: 'Playing', app: 'desk', of: 'newPlayers', unit: 'a week' },
    matches: { name: 'Matches', group: 'Playing', app: 'records', of: ['matches', 'nights', 1], unit: 'a night' },
    openPlay: { name: 'Open play sign-ins', group: 'Playing', app: 'desk', of: 'openPlay', unit: 'a week' },
    nights: { name: 'Round robins', group: 'Playing', app: 'publish', of: 'nights', unit: 'a week' },

    passes: { name: 'Active Zeffy passes', group: 'Paying', app: 'zeffy', of: 'passes', unit: 'at the week’s highest' },
    passPlayed: { name: 'Pass holders who played', group: 'Paying', app: 'zeffy', of: 'passPlayed', unit: 'a week' },
    card: { name: 'Paid by card', group: 'Paying', app: 'clover', of: ['card', 'nights', 1], unit: 'a night' },
    venmo: { name: 'Paid by Venmo', group: 'Paying', app: 'venmo', of: ['venmo', 'nights', 1], unit: 'a night' },
    cash: { name: 'Paid in cash', group: 'Paying', app: 'cash', of: ['cash', 'nights', 1], unit: 'a night' },
    matched: { name: 'Cards matched by themselves', group: 'Paying', app: 'clover', of: ['cardItself', ['cardItself', 'cardHand'], 100], as: percent, unit: 'of card payments' },
    payAhead: { name: 'Paid ahead by card', group: 'Paying', app: 'pay', of: 'payAhead', unit: 'a week' },
    payAheadFailed: { name: 'Pay ahead tries that failed', group: 'Paying', app: 'pay', of: 'payAheadFailed', unit: 'a week' },

    textedAhead: { name: 'Texted ahead', group: 'Before they come', app: 'texts', of: ['textedAhead', 'nights', 1], unit: 'sign-ups a night' },
    texts: { name: 'Texts to the club', group: 'Before they come', app: 'texts', of: 'texts', unit: 'a week' },
    answerSeconds: { name: 'Text to answer', group: 'Before they come', app: 'texts', of: 'answerSeconds', as: time, unit: 'typically' },
    forecastOff: { name: 'Tonight forecast off by', group: 'Before they come', app: 'tonight', of: 'forecastOff', unit: 'people, typically' },
    volunteers: { name: 'Volunteer spots filled', group: 'Before they come', app: 'volunteer', of: 'volunteers', unit: 'a week' },
    lessons: { name: 'Lessons confirmed', group: 'Before they come', app: 'coaching', of: 'lessons', unit: 'a week' },

    signedFromText: { name: 'Signed in from their text', group: 'At the desk', app: 'desk', of: ['signedFromText', 'signins', 100], as: percent, unit: 'of sign-ins' },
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

    // Said on the walk only.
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
    // The bucket today falls in is not whole yet: drawn paler, and left out of every comparison.
    var open = keys.length && file.taken < (at === 'week' ? plus(keys[keys.length - 1], 6) : plus(plus(file.taken.slice(0, 8) + '01', 32).slice(0, 8) + '01', -1));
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
    for (i = each.length - 1; i >= 0 && !each[i]; i--) quiet++;
    if (quiet === each.length) { out.idle = quiet; out.trend = 'Not used since counting began'; return out; }
    if (quiet > (at === 'week' ? 2 : 1)) { out.idle = quiet; out.trend = 'Not used for ' + quiet + ' ' + word + 's' + (open && out.values[out.values.length - 1] ? ' before this one' : ''); return out; }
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
  Object.keys(measures).forEach(function (id) {
    var m = measures[id];
    m.id = id; m.say = m.as || short; m.week = read(m, 'week'); m.month = read(m, 'month');
    m.counted = m.week.values.some(function (v) { return v !== null; });
  });
  function number(id) { var m = measures[id]; return m.week.recent === null ? '' : m.say(m.week.recent); }
  function fact(id, words) { return number(id) ? [number(id), words] : null; }

  // ---- The apps ----
  var opens = 'How often this page is opened, with nothing about who.';
  var apps = {
    home: { size: 2, main: 'visitsHome', short: 'Opened # times a week', gap: opens },
    visit: { size: 1, main: 'visitsFirst', short: 'Opened # times a week', gap: opens },
    join: { size: 1, main: 'visitsJoin', short: 'Opened # times a week', gap: opens },
    tonight: { size: 2, main: 'forecastOff', short: 'Forecast off by #', also: ['visitsTonight'] },
    pay: { size: 1, main: 'payAhead', short: '# a week', also: ['payAheadFailed'] },
    volunteer: { size: 2, main: 'volunteers', short: '# spots a week', gap: 'How many spots are filled each week. The count begins with the week of December 28.' },
    coaching: { size: 2, main: 'lessons', short: '# lessons a week', also: ['visitsCoaching'] },
    results: { size: 3, main: 'visitsResults', short: 'Opened # times a week', gap: opens },
    email: { size: 2, main: 'emailed', short: '# subscribers', also: ['emailSeconds'] },
    desk: { size: 3, main: 'signins', short: '# sign-ins a night', also: ['players', 'newPlayers', 'signedFromText', 'saveSeconds'], arrivals: true },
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
    publish: { size: 2, main: 'liveSeconds', short: 'Live in #', also: ['nights'] },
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

  // One text, from a phone to the results email. at: an app's part, or gym: a place in the play picture. to: where the ball
  // goes next is the next stop. fact: the number for this stop, over the last 4 weeks.
  var walk = [
    { gym: 'left-b2', title: 'A player texts the club', say: '“Joining tonight”, to the club’s one number, from wherever they are.', fact: fact('textedAhead', 'sign-ups texted ahead each night') },
    { at: 'texts', title: 'Google Voice takes it', say: 'One number for players, volunteers and coaches. Voice passes every text on to the club’s Gmail.', fact: fact('texts', 'texts of every kind each week') },
    { at: 'mail', title: 'The mail reader finds it', say: 'One reader looks for every app: each minute in the four hours before sign-up closes.', fact: fact('gmailReads', 'Gmail reads on a typical day, of the 20,000 Google allows') },
    { at: 'texts', title: 'The answer goes back', say: '“Received - you’re on the list!” A number it does not know is asked for a name.', fact: fact('answerSeconds', 'from the text to its answer, typically') },
    { at: 'tonight', title: 'It counts on the Tonight page', say: 'Everyone can see how many are coming, by rating, before they leave home.', fact: fact('forecastOff', 'people between the forecast and who came, typically') },
    { at: 'desk', title: 'One click signs them in', say: 'The text waits under Voice signups. The organizer clicks **RR** when they walk in.', fact: fact('signedFromText', 'of sign-ins are one click on a text') || fact('signins', 'sign-ins on a typical night') },
    { gym: 'board', part: 'projector', title: 'Their name is on the wall', say: 'The projector’s computer asks the desk what changed every 10 seconds.', fact: fact('projectorHours', 'hours on the wall each night') },
    { gym: 'left-b2', title: 'They play someone near their level', say: 'Groups go by rating, so most matches are close ones.', fact: fact('apart', 'rating points between the two players, typically') },
    { at: 'desk', title: 'The score goes in', say: 'From the group’s paper sheet to the desk. The wall shows it a moment later.', fact: fact('matches', 'matches scored each night') },
    { at: 'records', title: 'Finalize works out the ratings', say: 'Every change is kept in the club’s records, with its time.', fact: fact('ratingMove', 'points up or down for one player’s night, typically') },
    { at: 'publish', title: 'The night is published', say: 'GitHub reads the finished night, checks it and builds the site’s pages again.', fact: fact('liveSeconds', 'from Finalize to live, typically') },
    { at: 'results', title: 'The whole night is on the site', say: 'Every group, score and rating, and a page for each player.', fact: fact('visitsResults', 'times a week someone opens the results') || fact('players', 'different players each week') },
    { at: 'email', title: 'The results are emailed', say: 'Each table’s winner, the biggest movers and a link to the rest, to everyone who signed up for it.', fact: fact('emailed', 'subscribers') },
    { gym: 'left-b2', title: 'And back to their phone', say: 'It started as a text. For everyone who signed up for the email, it ends as the night’s results.', fact: fact('emailSeconds', 'from Finalize to the email, typically') }
  ];
  return { ready: !!activity, through: file.taken ? day(file.taken) + ', ' + file.taken.slice(0, 4) : '', measures: measures, apps: apps, outside: outside, walk: walk, arrivals: file.arrivals, day: day, monthName: function (key) { return MONTHS[+key.slice(5, 7) - 1]; } };
};
