// Every app, page and service a club night touches, for the Moments view: each time in moments.js shows how they hand
// over to one another (its `flow`), and "Follow an app" walks through every time one of them has a part in.
//
// app: { id, name, what, covers: the site pages and folders it stands for,
//   at:   where its line ends in each picture of the Exploded view, the picture it mostly belongs to first (spots of gym.js),
//   code: its source files; a name ending in / is everything in that folder. The longest match wins, so one file of a
//         folder can belong elsewhere; '*' takes what nothing else does (scripts/lib/guide-code.js). note: says it has none. }
// The build fails when a page of the site or an Apps Script project is in neither list below, when an app has no time in
// the pictures, or when a step of the guide has none.
module.exports = {
  groups: [
    { name: 'On the club site', apps: [
      { id: 'home', name: 'Home page', what: 'The gym calendar, closures, fees and special nights', covers: ['index.html'],
        at: { play: 'enter', setup: 'enter', coaching: 'enter' }, code: ['index.html', 'style.css', 'navtoggle.js', '*'] },
      { id: 'visit', name: 'First Visit page', what: 'When to come, what it costs, and the rules of play', covers: ['firstvisit.html', 'rules.html'],
        at: { play: 'left-c1' }, code: ['firstvisit.html', 'rules.html'] },
      { id: 'join', name: 'Membership page', what: 'What it costs, what it brings, and the form to hand in at the desk', covers: ['membership.html'],
        at: { play: 'runner' }, code: ['membership.html'] },
      { id: 'tonight', name: 'Tonight page', what: 'How many are coming, by rating', covers: ['tonight.html', 'turnout-app'],
        at: { play: 'left-c2', setup: 'early' }, code: ['tonight.html', 'turnout.js', 'tonight-launch.js', 'turnout-app/', 'scripts/turnout-backtest.js'] },
      { id: 'pay', name: 'Pay ahead page', what: 'Pay tonight’s fee by card before arriving (a pilot)', covers: ['pay.html'],
        at: { play: 'right-b2', coaching: 'right-c1' }, code: ['pay.html', 'pay.js', 'turnout-app/Prepay.js', 'scripts/pay-lock.js'] },
      { id: 'volunteer', name: 'Volunteer signups', what: 'Who opens, runs the desk, sets up and closes', covers: ['staffing-app'],
        at: { setup: 'volunteer', play: 'organizer' }, code: ['staffing-app/', 'apps-script/Volunteers.js', 'scripts/staffing-preview.js'] },
      { id: 'coaching', name: 'Coaching page', what: 'Coaches offer times, students book them', covers: ['coaching.html', 'coaching-app'],
        at: { coaching: 'coach-s1' }, code: ['coaching.html', 'coaching-app/', 'apps-script/Coaching.js', 'apps-script/CoachList.js', 'scripts/coaching-preview.js'] },
      { id: 'results', name: 'Results + ratings', what: 'Every round robin, the leaderboard, player pages and the hall of fame', covers: ['roundrobins.html', 'leaderboard.html', 'player.html', 'halloffame.html'],
        at: { play: 'left-a3', setup: 'board' }, code: ['roundrobins.html', 'leaderboard.html', 'player.html', 'halloffame.html', 'standings.js', 'rating-engine.js', 'round-robin.js', 'bracket.js', 'equalizer.js', 'handicap.js'] },
      { id: 'email', name: 'Results email', what: 'Sent to subscribers after every round robin', covers: ['subscribe-app', 'unsubscribe.html'],
        at: { play: 'right-a1' }, code: ['subscribe-app/', 'unsubscribe.html', 'scripts/build-session-email.js', 'scripts/build-latest-email.js', 'scripts/build-equalizer-email.js', 'scripts/send-session-email.js', 'scripts/lib/personalized-send.js', 'scripts/lib/unsubscribe-token.js'] }
    ] },
    { name: 'Run by the club', apps: [
      { id: 'desk', name: 'The desk', what: 'Sign-in, payments, groups, sheets and scores', covers: ['desk.html', 'apps-script'],
        at: { play: 'desk', setup: 'desk', coaching: 'desk' }, code: ['desk.html', 'apps-script/'] },
      { id: 'projector', name: 'Projector', what: 'The wall: names, the table map, live scores and notices', covers: [],
        at: { play: 'board', setup: 'board', coaching: 'table-c3' }, code: ['apps-script/PlayerBoard.html', 'apps-script/PlayerBoardIntro.html'] },
      { id: 'cash', name: 'Cash flow', what: 'What each night should have brought in, beside the count', covers: ['cash.html'],
        at: { play: 'cash', setup: 'organizer', coaching: 'cash' }, code: ['cash.html', 'apps-script/Cash.html', 'apps-script/CashFlow.js'] },
      { id: 'voladmin', name: 'Volunteer Admin', what: 'Training, open spots and points of contact', covers: ['volunteer-admin.html'],
        at: { setup: 'organizer' }, code: ['volunteer-admin.html', 'apps-script/VolunteerAdmin.js', 'apps-script/VolunteerAdminPage.html'] },
      { id: 'coachadmin', name: 'Coach Admin', what: 'Every coach and every booking, with what is stuck', covers: ['coach-admin.html'],
        at: { coaching: 'coach-s4' }, code: ['coach-admin.html', 'apps-script/CoachAdmin.js', 'apps-script/CoachAdminPage.html', 'scripts/coach-exception.js'] }
    ] },
    { name: 'Messages and payments', apps: [
      { id: 'texts', name: 'Club text line', what: 'Google Voice: players, volunteers and coaches text one number', covers: ['text.html'],
        at: { play: 'left-b2', setup: 'volunteer', coaching: 'coach-s2' }, code: ['text.html', 'apps-script/VoiceAutoReply.js', 'apps-script/VoiceSuggestions.js', 'scripts/make-text-icons.py'] },
      { id: 'mail', name: 'Club mail reader', what: 'Reads texts, replies and payment emails once, for every app', covers: [],
        at: { play: 'organizer', setup: 'desk', coaching: 'coach-s1' }, code: ['apps-script/MailReader.js'] },
      { id: 'whatsapp', name: 'WhatsApp group', what: 'Where members talk, and where the call for volunteers goes', covers: [],
        at: { setup: 'gap', play: 'right-b1' }, code: [], note: 'WhatsApp’s own app' },
      { id: 'clover', name: 'Clover', what: 'Cards, at the front desk or paid ahead', covers: [],
        at: { play: 'cash', coaching: 'arriving' }, code: ['apps-script/Clover.html', 'apps-script/CloverPayments.js'] },
      { id: 'venmo', name: 'Venmo', what: 'Its payment emails are matched to players', covers: [],
        at: { play: 'money' }, code: ['apps-script/VenmoPayments.js'] },
      { id: 'zeffy', name: 'Zeffy pass', what: 'The monthly play pass', covers: [],
        at: { play: 'left-a4', setup: 'organizer', coaching: 'left-c3' }, code: ['apps-script/ZeffyTracking.js', 'apps-script/FreeNightPasses.js'] }
    ] },
    { name: 'Behind the scenes', apps: [
      { id: 'records', name: 'Club records', what: 'The club’s private Google Sheets, changed only by the apps', covers: [],
        at: { play: 'sheets', setup: 'desk' }, code: ['apps-script/SessionService.js', 'apps-script/SessionIds.js', 'apps-script/RecordArchive.js', 'apps-script/ResultCorrections.js', 'apps-script/DeskLog.js', 'scripts/lib/google-sheets.js', 'scripts/sheet-read.js', 'scripts/desk-log.js'] },
      { id: 'publish', name: 'Publishing', what: 'GitHub: checks new code, then puts results on the site and sends the email', covers: ['.github'],
        at: { play: 'left-b5', setup: 'desk', coaching: 'coach-s3' }, code: ['.github/workflows/', 'apps-script/PublishTimer.js', 'server.js', 'scripts/'] },
      { id: 'usatt', name: 'USATT coach check', what: 'Looks up each coach’s certification', covers: [],
        at: { coaching: 'coach-s2' }, code: ['scripts/check-usatt-coaches.js'] },
      { id: 'summary', name: 'Daily summary', what: 'One email each morning on what is waiting', covers: [],
        at: { setup: 'gap', coaching: 's4' }, code: [], note: 'In the coaching app' }
    ] }
  ],
  // What the pictures leave out, and why.
  outside: [
    { name: 'Executive committee meetings', why: 'A meeting has its own agenda, screen and draft notes. It is not a club night.', covers: ['meeting.html', 'meeting-app', 'meeting-mailer'],
      short: 'EC meetings', code: ['meeting.html', 'meeting-app/', 'meeting-mailer/', 'scripts/meeting-draft-email.js', 'scripts/lib/meeting-email.js'] },
    { name: 'Committee updates by email', why: 'Written by hand and sent to the subscribers whenever there is news, on any day.', covers: ['email-list.html'],
      short: 'EC emails', code: ['email-list.html', 'apps-script/EmailList.js', 'apps-script/EmailListPage.html', 'scripts/club-email.js', 'scripts/lib/club-email.js'] },
    { name: 'About, Contact and Pictures', why: 'Pages to read. Nothing on them feeds a club night.', covers: ['about.html', 'contact.html', 'pictures.html'],
      short: 'About pages', code: ['about.html', 'contact.html', 'pictures.html', '404.html'] },
    { name: 'This guide', why: 'It describes the night; it does not run any of it.', covers: ['storyboard.html'],
      short: 'This guide', code: ['docs/storyboard/', 'scripts/build-storyboard.js', 'scripts/guide.js', 'scripts/lib/guide-sync.js', 'scripts/lib/guide-code.js'] }
  ]
};
