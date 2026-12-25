// What the club's own records say about each app, for the Exploded view: how big it is drawn, the number under its name,
// what else was counted, and what nobody records yet. And the walk: one text followed from a player's phone to the
// results email. The numbers come from stats.json (npm run guide:stats counts them again): never type one here.
//
// app: { size: 3 used by everyone, every night; 2; 1 now and then,
//   short: the number under its name (none: "Not counted yet", in amber),
//   facts: [[number, what it is]], gap: what is not recorded, and what recording it would tell }
module.exports = stats => {
  const n = v => v.toLocaleString('en-US');
  const day = date => new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const time = seconds => seconds < 90 ? seconds + ' seconds' : Math.floor(seconds / 60) + ' min' + (seconds % 60 ? ' ' + seconds % 60 + ' s' : '');
  const minutes = seconds => Math.round(seconds / 60) + ' minutes';
  const one = v => String(Math.round(v * 10) / 10);
  const s = stats, d = s.desk, t = s.texts, visits = 'Visits to this page. A daily count, with nothing about who, would show whether people find it.';
  const inThree = 'about 1 for every ' + Math.round(t.signins / t.ahead) + ' sign-ins';
  const apps = {
    home: { size: 2, gap: visits },
    visit: { size: 1, gap: visits },
    join: { size: 1, gap: visits },
    tonight: { size: 2, short: 'Forecast off by ' + s.tonight.off, facts: [[s.tonight.off + ' people', 'how far its last forecast is from who came, on a typical night'], [n(s.tonight.nights), 'nights forecast']], gap: visits },
    pay: { size: 1, short: 'Pilot: ' + s.pay.started + ' checkout' + (s.pay.started === 1 ? '' : 's'), facts: [[n(s.pay.started), 'card checkout opened'], [n(s.pay.refused), 'tries Clover refused']], gap: 'A refused checkout is logged, but nobody is told. An alert would catch it the same day.' },
    volunteer: { size: 2, short: n(s.volunteer.filled) + ' spots filled ahead', facts: [[n(s.volunteer.filled), 'volunteer spots filled for the nights ahead']], gap: 'How many nights were fully staffed. A count kept each night would show whether it is getting better.' },
    coaching: { size: 2, short: n(s.coaching.lessons) + ' lessons since ' + day(s.coaching.since), facts: [[n(s.coaching.lessons), 'lessons confirmed since ' + day(s.coaching.since)]], gap: 'Its log keeps only the last 300 lines, about three weeks. A monthly total would last.' },
    results: { size: 3, short: n(s.results.nights) + ' nights', facts: [[n(s.results.nights), 'round robins since ' + new Date(s.results.since + 'T12:00:00Z').getUTCFullYear()], [n(s.results.players), 'players with a page']], gap: visits },
    email: { size: 2, short: n(s.email.subscribers) + ' subscribers', facts: [[n(s.email.subscribers), 'subscribers, up from ' + s.email.first + ' in September'], [n(s.email.delivered), 'emails sent, over ' + s.email.sends + ' nights'], [minutes(s.email.afterSeconds), 'from Finalize to the email, typically']], gap: 'How many it went to is only in GitHub’s run logs, which are deleted after 90 days. A line in the desk log would keep it.' },
    desk: { size: 3, short: n(d.signins) + ' sign-ins', facts: [[n(d.signins), 'sign-ins by ' + n(d.players) + ' players, over ' + d.nights + ' nights'], [n(d.matches), 'matches in ' + n(d.groups) + ' groups'], [n(d.saves), 'saves, ' + one(d.saveMs / 1000) + ' seconds each, typically']], gap: 'Whether a sign-in came from a text or at the desk, and when. It would show when the line builds up, and how much texting ahead shortens it.' },
    projector: { size: 3, short: n(s.projector.hours) + ' hours on the wall', facts: [[n(s.projector.hours) + ' hours', 'following the desk from its own computer, over ' + s.projector.nights + ' nights']], gap: 'Which layouts are shown, and whether the pictures play smoothly on that computer.' },
    cash: { size: 1, gap: 'How often it is opened. One line in the desk log each time would tell.' },
    voladmin: { size: 1, short: 'Used ' + s.voladmin.changes + ' times', facts: [[n(s.voladmin.changes), 'changes sent']] },
    coachadmin: { size: 1, short: 'Used ' + s.coachadmin.actions + ' times', facts: [[n(s.coachadmin.actions), 'actions taken']] },
    texts: { size: 3, short: n(t.all) + ' texts', facts: [[n(t.all), 'texts since ' + day(t.since)], [n(t.ahead), 'sign-ups ahead, ' + inThree], [time(t.answerSeconds), 'from a text to its answer, typically']], gap: 'Whether an answer reached the phone. Google Voice does not say.' },
    mail: { size: 2, short: n(s.mail.readsADay) + ' reads a day', facts: [[n(s.mail.readsADay), 'Gmail reads on a typical day, of the 20,000 Google allows']] },
    whatsapp: { size: 1, short: 'WhatsApp’s own app' },
    clover: { size: 2, short: n(s.clover.itself + s.clover.hand) + ' cards matched', facts: [[n(s.clover.itself), 'card payments matched to a player by itself'], [n(s.clover.hand), 'matched by hand at the desk']] },
    venmo: { size: 1, short: n(s.venmo.read) + ' payments read', facts: [[n(s.venmo.read), 'payment emails read']] },
    zeffy: { size: 1, short: n(s.zeffy.read) + ' emails read', facts: [[n(s.zeffy.read), 'play pass emails read']] },
    records: { size: 2, short: n(s.records.changes) + ' changes kept', facts: [[n(s.records.changes), 'changes kept, each with its time'], [n(s.records.ratings), 'ratings worked out, ' + s.records.move + ' points up or down, typically']], gap: 'When a match starts and ends. It would show how long matches take and which tables wait.' },
    publish: { size: 2, short: 'Live in ' + time(s.publish.liveSeconds), facts: [[time(s.publish.liveSeconds), 'from Finalize to results on the site, typically'], [n(s.publish.nights) + ' of ' + d.nights, 'nights published']] },
    usatt: { size: 1, gap: 'When it last looked, and what changed.' },
    summary: { size: 1, short: n(s.coaching.summaries) + ' since ' + day(s.coaching.since), facts: [[n(s.coaching.summaries), 'morning emails since ' + day(s.coaching.since)]] }
  };
  // In the order of `outside` in apps.js.
  const outside = [
    { short: s.meetings.held + ' meeting so far', facts: [[n(s.meetings.held), 'meeting run with it so far']] },
    { short: 'Opened ' + s.ecemail.opened + ' times', facts: [[n(s.ecemail.opened), 'times the email list was opened']] },
    { gap: visits },
    { gap: visits }
  ];

  // One text, from a phone to the results email. at: an app's part, or gym: a place in the play picture. to: where the ball
  // goes next is the next stop. fact: the number for this stop.
  const walk = [
    { gym: 'left-b2', title: 'A player texts the club', say: '“Joining tonight”, to the club’s one number, from wherever they are.', fact: [n(t.ahead), 'sign-ups texted ahead over ' + t.nights + ' nights: ' + inThree] },
    { at: 'texts', title: 'Google Voice takes it', say: 'One number for players, volunteers and coaches. Voice passes every text on to the club’s Gmail.', fact: [n(t.all), 'texts of every kind since ' + day(t.since)] },
    { at: 'mail', title: 'The mail reader finds it', say: 'One reader looks for every app: each minute in the four hours before sign-up closes.', fact: [n(s.mail.readsADay), 'Gmail reads on a typical day, of the 20,000 Google allows'] },
    { at: 'texts', title: 'The answer goes back', say: '“Received - you’re on the list!” A number it does not know is asked for a name.', fact: [time(t.answerSeconds), 'from the text to its answer, typically'] },
    { at: 'tonight', title: 'It counts on the Tonight page', say: 'Everyone can see how many are coming, by rating, before they leave home.', fact: [s.tonight.off + ' people', 'how far the forecast is from who came, typically'] },
    { at: 'desk', title: 'One click signs them in', say: 'The text waits under Voice signups. The organizer clicks **RR** when they walk in.', fact: [n(d.signins), 'sign-ins over ' + d.nights + ' nights'], gap: 'The desk does not record which of these came from a text.' },
    { gym: 'board', part: 'projector', title: 'Their name is on the wall', say: 'The projector’s computer asks the desk what changed every 10 seconds.', fact: [n(s.projector.hours) + ' hours', 'on the wall, over ' + s.projector.nights + ' nights'] },
    { gym: 'left-b2', title: 'They play someone near their level', say: 'Groups go by rating, so most matches are close ones.', fact: [n(d.apart) + ' points', 'between the two players’ ratings, typically'], gap: 'Nothing records when a match starts or ends.' },
    { at: 'desk', title: 'The score goes in', say: 'From the group’s paper sheet to the desk. The wall shows it a moment later.', fact: [n(d.matches), 'matches scored'] },
    { at: 'records', title: 'Finalize works out the ratings', say: 'Every change is kept in the club’s records, with its time.', fact: [s.records.move + ' points', 'up or down for one player’s night, typically'] },
    { at: 'publish', title: 'The night is published', say: 'GitHub reads the finished night, checks it and builds the site’s pages again.', fact: [time(s.publish.liveSeconds), 'from Finalize to live, typically'] },
    { at: 'results', title: 'The whole night is on the site', say: 'Every group, score and rating, and a page for each player.', fact: [n(s.results.nights), 'nights to look up, back to ' + new Date(s.results.since + 'T12:00:00Z').getUTCFullYear()], gap: 'Nothing counts how many people look.' },
    { at: 'email', title: 'The results are emailed', say: 'Each table’s winner, the biggest movers and a link to the rest, to everyone who signed up for it.', fact: [n(s.email.subscribers), 'subscribers, up from ' + s.email.first + ' in September'] },
    { gym: 'left-b2', title: 'And back to their phone', say: 'It started as a text. For everyone who signed up for the email, it ends as the night’s results.', fact: [minutes(s.email.afterSeconds), 'from Finalize to the email, typically'] }
  ];
  return { from: day(d.from), through: day(d.through), year: d.through.slice(0, 4), apps, outside, walk };
};
