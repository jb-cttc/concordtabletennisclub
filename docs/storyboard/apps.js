// Every app, page and service a club night touches, for the Moments view: each time in moments.js shows how they hand
// over to one another (its `flow`), and "Follow an app" walks through every time one of them has a part in.
//
// app: { id, name, what, covers: the site pages and folders it stands for }
// The build fails when a page of the site or an Apps Script project is in neither list below, when an app has no time in
// the pictures, or when a step of the guide has none.
module.exports = {
  groups: [
    { name: 'On the club site', apps: [
      { id: 'home', name: 'Home page', what: 'The gym calendar, closures, fees and special nights', covers: ['index.html'] },
      { id: 'visit', name: 'First Visit page', what: 'When to come, what it costs, and the rules of play', covers: ['firstvisit.html', 'rules.html'] },
      { id: 'tonight', name: 'Tonight page', what: 'How many are coming, by rating', covers: ['tonight.html', 'turnout-app'] },
      { id: 'pay', name: 'Pay ahead page', what: 'Pay tonight’s fee by card before arriving (a pilot)', covers: ['pay.html'] },
      { id: 'volunteer', name: 'Volunteer signups', what: 'Who opens, runs the desk, sets up and closes', covers: ['staffing-app'] },
      { id: 'coaching', name: 'Coaching page', what: 'Coaches offer times, students book them', covers: ['coaching.html', 'coaching-app'] },
      { id: 'results', name: 'Results + ratings', what: 'Every round robin, the leaderboard, player pages and the hall of fame', covers: ['roundrobins.html', 'leaderboard.html', 'player.html', 'halloffame.html'] },
      { id: 'email', name: 'Results email', what: 'Sent to subscribers after every round robin', covers: ['subscribe-app', 'unsubscribe.html'] }
    ] },
    { name: 'Run by the club', apps: [
      { id: 'desk', name: 'The desk', what: 'Sign-in, payments, groups, sheets and scores', covers: ['desk.html', 'apps-script'] },
      { id: 'projector', name: 'Projector', what: 'The wall: names, the table map, live scores and notices', covers: [] },
      { id: 'equalizer', name: 'The Equalizer', what: 'A second kind of event on the same desk, with head starts', covers: [] },
      { id: 'cash', name: 'Cash flow', what: 'What each night should have brought in, beside the count', covers: ['cash.html'] },
      { id: 'voladmin', name: 'Volunteer Admin', what: 'Training, open spots and points of contact', covers: ['volunteer-admin.html'] },
      { id: 'coachadmin', name: 'Coach Admin', what: 'Every coach and every booking, with what is stuck', covers: ['coach-admin.html'] }
    ] },
    { name: 'Messages and payments', apps: [
      { id: 'texts', name: 'Club text line', what: 'Google Voice: players, volunteers and coaches text one number', covers: ['text.html'] },
      { id: 'mail', name: 'Club mail reader', what: 'Reads texts, replies and payment emails once, for every app', covers: [] },
      { id: 'whatsapp', name: 'WhatsApp group', what: 'Where members talk, and where the call for volunteers goes', covers: [] },
      { id: 'clover', name: 'Clover', what: 'Cards, at the front desk or paid ahead', covers: [] },
      { id: 'venmo', name: 'Venmo', what: 'Its payment emails are matched to players', covers: [] },
      { id: 'zeffy', name: 'Zeffy pass', what: 'The monthly play pass', covers: [] }
    ] },
    { name: 'Behind the scenes', apps: [
      { id: 'records', name: 'Club records', what: 'The club’s private Google Sheets, changed only by the apps', covers: [] },
      { id: 'publish', name: 'Publishing', what: 'GitHub: checks new code, then puts results on the site and sends the email', covers: ['.github'] },
      { id: 'usatt', name: 'USATT coach check', what: 'Looks up each coach’s certification', covers: [] },
      { id: 'summary', name: 'Daily summary', what: 'One email each morning on what is waiting', covers: [] }
    ] }
  ],
  // What the pictures leave out, and why.
  outside: [
    { name: 'Executive committee meetings', why: 'A meeting has its own agenda, screen and draft notes. It is not a club night.', covers: ['meeting.html', 'meeting-app', 'meeting-mailer'] },
    { name: 'Joining as a member', why: 'A paper form handed in at the front desk. The desk marks who is a member, but no app takes the form.', covers: ['membership.html'] },
    { name: 'Committee updates by email', why: 'Written by hand and sent to the subscribers whenever there is news, on any day.', covers: ['email-list.html'] },
    { name: 'About, Contact and Pictures', why: 'Pages to read. Nothing on them feeds a club night.', covers: ['about.html', 'contact.html', 'pictures.html'] }
  ]
};
