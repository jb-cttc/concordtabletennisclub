// The guide's Moments view: three fixed pictures of the gym (drawn by gym.js), and for each the times around it. A time
// never changes the picture: it lights part of it, moves in, and says how that part is prepared, run or reported.
//
// anchor: { id, name, short (on a phone), when, base (what the wall shows), shots }
// shot:   { id, time, label, part: before|arrive|now|after (in that order), title, text, why, light: tags, cam: tags to frame when not the lit ones,
//           pins: [{ at: spot, name, text, go: shot id, to: [x, y] in pixels }], steps: step ids, wall, gold: tag,
//           numbers, bubbles: [[spot, words]], path: [[spot, spot, ...]] (two spots make an arc, more a walk along the floor),
//           ghost: spot, night, jump: [anchor, shot, words],
//           away: { as: the spot of the person it is, title, say: [['me' | 'club' | 'a' | 'b' | 'c', words] or ['page', name, words]] }: what
//             happens away from the club, on someone's phone above the wall; in the gym they are a ghost at their place,
//           flow: [[app, what it does here]] in the order things pass between them (apps.js) }
// What does not connect yet is a known issue: write it once, on the finding (its `moments`), and it shows here.
// Tags and spots come from gym.js; the build fails when one, or a step id, does not exist. **bold** is a button or label on a screen.
module.exports = [
  {
    id: 'play', name: 'Play night', when: '7:30 PM', base: 'live', whyLabel: 'Why it matters at 7:30',
    shots: [
      {
        id: 'all', time: '7:30 PM', label: 'The whole gym', part: 'now', title: 'This is what it’s all for',
        text: 'A round robin night in full swing: six groups, two tables each. Everything the club does before this moment helps it start on time. Everything after makes it count.',
        pins: [
          { at: 'board', name: 'The wall', text: 'Live scores for everyone, with nobody touching it', go: 'scores', to: [120, -70] },
          { at: 'table-b3', name: 'The matches', text: 'Each group plays at its own two tables', go: 'match', to: [40, -110] },
          { at: 'sheets', name: 'Score sheets', text: 'One paper sheet for each group', go: 'print', to: [70, 95] },
          { at: 'desk', name: 'The desk', text: 'Sign-in, payments, groups and scores', go: 'signin', to: [-30, 110] }
        ],
        steps: ['board-3-follow', 'finish-1-score']
      },
      {
        id: 'crew', time: 'Days before', label: 'The crew', part: 'before', title: 'Someone said yes to all of this',
        text: 'Sixteen tables, a staffed desk and a working projector only happen because volunteers picked this night on the calendar and confirmed by email.',
        why: 'With no one to open, there is no night. That is why the calendar marks a night **Needs people** all week.',
        light: ['table', 'desk', 'crew'],
        pins: [
          { at: 'table-c2', name: 'Table/barrier setup', text: 'One to four people put every table out', to: [60, -100] },
          { at: 'organizer', name: 'Desk organizer', text: 'Opens the gym and runs the desk', to: [10, -120] },
          { at: 'money', name: 'Money collector', text: 'Checks people in and takes payments', to: [10, 105] }
        ],
        flow: [['volunteer', 'Holds each confirmed job'], ['desk', 'Lists tonight’s crew at sign-in']],
        steps: ['staff-1-pick', 'staff-3-status'], jump: ['setup', 'all', 'See the crew at work']
      },
      {
        id: 'calendar', time: 'All week', label: 'Is it on?', part: 'before', title: 'Is there play tonight?',
        text: 'The home page calendar shows every open night, closure and holiday. It comes from one list, and the other apps read that same list.',
        why: 'Change the list once, and the calendar, the volunteer signups, the coaching page, the Tonight page and the answers to texts all agree.',
        light: ['wall'], wall: 'notices',
        away: { title: 'At home', say: [['page', 'Gym calendar', 'Tonight: open 7 to 10'], ['me', 'Let’s go!']] },
        pins: [
          { at: 'away', name: 'The home page', text: 'Where most people look before they drive over', to: [-10, 110] },
          { at: 'board', name: 'The same news on the wall', text: 'The desk suggests closures as **Club notices**', to: [-60, 130] }
        ],
        flow: [['home', 'Keeps the one list of closures and holidays'], ['volunteer', 'Takes no signups on a closed night'], ['coaching', 'Offers no lesson times that day'], ['tonight', 'Skips ahead to the next open night'], ['texts', 'Answers “the gym is closed today”'], ['desk', 'Suggests the notice for the wall']],
        steps: ['staff-3-status', 'signin-6-notices']
      },
      {
        id: 'text', time: 'That day', label: 'Text ahead', part: 'before', title: '“I’ll join CTTC’s RR today”',
        text: 'Players text the club from the site or the **Text CTTC** icon on their phone. The message is already written; they press Send.',
        why: 'Every text ahead is one less person to look up at 6:45, and an early sign of how many groups to expect.',
        light: ['table-b2'],
        away: { as: 'left-b2', title: 'At home, that afternoon', say: [['me', 'I’ll join tonight!']] },
        pins: [
          { at: 'away', name: 'One player, one text', text: 'Near sign-up time, the club has it within a minute', to: [-10, 110] },
          { at: 'left-b2', name: 'Their place tonight', text: 'Running late? A text asks the club to hold it', to: [-70, 120] }
        ],
        flow: [['tonight', '**Text us** opens the message, filled in'], ['texts', 'It arrives at the club’s number'], ['mail', 'Picks it up, once, for every app'], ['desk', 'Waiting under **Voice signups**']],
        steps: ['text-1-send', 'text-2-read']
      },
      {
        id: 'answer', time: 'Minutes later', label: 'Text answered', part: 'before', title: '“You’re on the list!”',
        text: 'If the sender matches one player, the club texts back by itself. If the number is new, it asks for their name.',
        why: 'Everyone hears back, and nobody at the club has to pick up a phone.',
        light: ['table-b2'],
        away: { as: 'left-b2', title: 'A minute later', say: [['me', 'I’ll join tonight!'], ['club', 'You’re on the list!']] },
        pins: [
          { at: 'away', name: 'A name the club knows', text: 'A new number is asked for a name instead', to: [-10, 110] },
          { at: 'left-b2', name: 'On the list', text: 'Ready to sign in when they arrive', to: [-70, 120] }
        ],
        flow: [['mail', 'Passes on the new text'], ['desk', 'Matches the contact to one player'], ['texts', 'Sends the answer, once a day, until sign-up closes']],
        steps: ['text-3-answer']
      },
      {
        id: 'tonight', time: 'All day', label: 'Who’s coming', part: 'before', title: 'The gym floor, before the gym opens',
        text: 'The Tonight page draws its own gym, with a court for each rating level. Texts, sign-ins and people who paid ahead fill it, along with the regulars who usually come.',
        why: 'Players can see that people at their level are coming. The club can see how many groups to expect.',
        light: ['player'],
        away: { as: 'left-b2', title: 'Still at home', say: [['page', 'Tonight page', '14 playing so far'], ['me', 'See you at 7!']] },
        pins: [
          { at: 'away', name: 'Counts, never names', text: 'How many at each level', to: [-10, 110] },
          { at: 'left-c2', name: 'People at their level', text: 'Texts, sign-ins and likely regulars', to: [70, 120] }
        ],
        flow: [['texts', 'Each “I’ll join” counts'], ['pay', 'So does paying ahead'], ['results', 'Past nights supply the forecast'], ['desk', 'Sign-ins count as they happen'], ['tonight', 'Shows it all, up to date each minute']],
        steps: ['text-4-tonight']
      },
      {
        id: 'ahead', time: 'Until 8:30 PM', label: 'Pay ahead', part: 'before', title: 'Paid before they park',
        text: 'A small pilot: a player picks their name and fee on the club site and pays by card. They count on the Tonight page at once, and at the desk they only have to check in.',
        why: 'One less stop at the busiest table of the night.',
        light: ['desk', 'crew'],
        away: { as: 'runner', title: 'On the way', say: [['page', 'Pay for tonight', 'Paid ✓ $10']] },
        pins: [
          { at: 'away', name: 'Paid by card', text: 'On the club site, before leaving home', to: [-10, 110] },
          { at: 'organizer', name: 'Paid, not checked in', text: 'Listed at the desk with **RR** and **Open**', to: [10, -110] }
        ],
        flow: [['pay', 'Takes the name, the fee and the night'], ['clover', 'Takes the card payment'], ['tonight', 'Counts them as playing, no text needed'], ['desk', 'Matches it to exactly that player']],
        steps: ['text-1-prepay', 'text-4-tonight']
      },
      {
        id: 'pass', time: 'Once a month', label: 'Monthly pass', part: 'before', title: 'Some players never stop to pay',
        text: 'Each payment for a Zeffy play pass covers 31 days of nights. The desk reads Zeffy’s emails and marks pass holders **Zeffy ✓** by itself.',
        why: 'Nobody keeps a list of who has a pass, and nobody gets asked twice.',
        light: ['desk', 'crew', 'group-2'],
        pins: [
          { at: 'money', name: 'Nothing to collect', text: 'Their payment button already reads **Zeffy ✓**', to: [0, 105] },
          { at: 'left-a4', name: 'A pass holder', text: 'Signs in and plays', to: [70, -110] }
        ],
        flow: [['zeffy', 'Emails the club about each payment'], ['mail', 'Finds the pass emails'], ['desk', 'Marks the holder as covered'], ['volunteer', 'Leaves the free spots for people who pay'], ['cash', 'Counts them at $0']],
        steps: ['signin-4-pay']
      },
      {
        id: 'signin', time: '6:45 PM', label: 'Sign in', part: 'arrive', title: 'Every player came past this desk',
        text: 'A quick search and one press of **RR** puts a player in the round robin. **Open** signs in someone who is here for open play on a Saturday.',
        why: 'There is about half an hour to sign everyone in before the sheets print.',
        light: ['desk', 'crew', 'runner'],
        pins: [
          { at: 'organizer', name: 'Desk organizer', text: 'Finds the name and presses **RR**', to: [-20, -120] },
          { at: 'money', name: 'Money collector', text: 'Takes payment at the same table', to: [10, 105] }
        ],
        flow: [['results', 'Sends over the latest ratings'], ['desk', '**RR** adds the player and rebuilds the groups'], ['projector', 'The name appears on the wall'], ['tonight', 'Counts them as playing']],
        steps: ['signin-1-rr', 'staff-5-desk']
      },
      {
        id: 'voice', time: '6:45 PM', label: 'Texts to names', part: 'arrive', title: 'Half the list is already here',
        text: '**Voice signups** lists everyone who texted, matched to the player directory. **Add all ✓** signs in every clear match at once.',
        why: 'Each name texted ahead is one less search while the line grows.',
        light: ['desk', 'crew', 'enter'], path: [['enter', 'desk']],
        pins: [
          { at: 'organizer', name: 'A clear match', text: 'Goes in with everyone else', to: [-20, -120] },
          { at: 'desk', name: 'Not sure who?', text: 'A note says why, and someone decides', to: [30, 110] }
        ],
        flow: [['mail', 'Brings in the latest texts'], ['desk', 'Matches each one to a player'], ['texts', 'Says “Confirmed.” to anyone not answered yet']],
        steps: ['text-5-desk', 'signin-2-voice']
      },
      {
        id: 'new', time: 'Any time', label: 'First visit', part: 'arrive', title: 'Someone new walks in',
        text: 'Type a name and a rating under **Add a player**, and they can be in a group tonight. The wall greets them: “1st visit · welcome!”',
        why: 'A first night against people at the right level is what brings someone back.',
        light: ['table-c1'],
        away: { as: 'left-c1', title: 'At home, curious', say: [['page', 'Your First Visit', 'Come by 6:45'], ['me', 'I’ll give it a try']] },
        pins: [
          { at: 'away', name: 'They read up first', text: 'When to come, what it costs, what to bring', to: [-10, 110] },
          { at: 'left-c1', name: 'A group that fits', text: 'Placed by the rating the desk gives them', to: [-110, 60] }
        ],
        flow: [['visit', 'Answers their questions at home'], ['desk', 'Adds them, at the first-visit fee'], ['projector', 'Welcomes them on the wall'], ['results', 'Starts their page and rating history'], ['whatsapp', 'The site invites them to join the chat']],
        steps: ['signin-3-new']
      },
      {
        id: 'pay', time: 'At sign-in', label: 'Payments', part: 'arrive', title: 'Every way to pay, one list',
        text: 'Card and Venmo payments look for their player by themselves. Cash and Zelle are marked by hand, in two taps.',
        why: 'At the end of the night nobody has to remember who paid.',
        light: ['desk', 'crew'],
        pins: [
          { at: 'cash', name: 'Card reader', text: 'Tonight’s card payments show up each minute', to: [120, 80] },
          { at: 'organizer', name: 'Paying for a friend?', text: 'A saved link matches it next time', to: [-20, -120] },
          { at: 'money', name: 'Cash box', text: 'Counted at closing', to: [0, 105] }
        ],
        flow: [['clover', 'Reports each card payment'], ['venmo', 'Emails the club about each payment'], ['mail', 'Finds the Venmo emails'], ['desk', 'Matches payments to players, asks when unsure'], ['cash', 'Adds up the night']],
        steps: ['signin-4-pay']
      },
      {
        id: 'join', time: 'Any night', label: 'Join the club', part: 'arrive', title: 'Visitor in, member out',
        text: 'The membership form is on the site, and on paper at the front desk. Bring it back to the same desk with the fee, on any club night. One click changes **V** to **M** beside the name.',
        why: 'A member’s night costs $10 instead of $15, and one membership covers the household.',
        light: ['desk', 'crew', 'runner'],
        pins: [
          { at: 'runner', name: 'The paper form', text: 'Printed at home, or picked up here', to: [120, -50] },
          { at: 'money', name: 'The yearly fee', text: 'Cash, check, Zelle or Venmo', to: [0, 105] },
          { at: 'organizer', name: 'One click: V to M', text: 'Tonight’s fee and every night after', to: [-20, -120] }
        ],
        flow: [['join', 'Has the form, the price and the benefits'], ['desk', 'Marks the player a member'], ['cash', 'Expects the member fee from then on']],
        steps: ['signin-4-join']
      },
      {
        id: 'groups', time: '7:00 PM', label: 'Groups', part: 'arrive', title: 'Six groups, sorted by rating',
        text: 'The desk builds the groups while people sign in: players of a similar rating together, with last week’s group winners moved up one. Some Saturdays could be an **Equalizer** instead: the same night, with head starts for lower-rated players.',
        why: 'Good groups mean close matches. Until the sheets print, a new sign-in can still reshuffle them.',
        light: ['match', 'wall'], cam: ['match', 'wall'], numbers: true, wall: 'names',
        pins: [
          { at: 'board', name: 'Signing in', text: 'Names appear on the wall as groups fill up', to: [130, -60] },
          { at: 'left-a5', name: 'Group 1', text: 'The highest ratings of the night play here', to: [-90, -70] }
        ],
        flow: [['results', 'Tonight’s ratings and last week’s winners'], ['desk', 'Builds the groups'], ['projector', 'Shows them filling up']],
        steps: ['signin-1-rr', 'signin-5-move']
      },
      {
        id: 'notices', time: 'Before 7:25', label: 'Club notices', part: 'arrive', title: 'The wall has news, too',
        text: '**Club notices** puts a closure, a special night or your own words on the wall for 15 seconds each minute, next to the gym calendar.',
        why: 'Everyone looks at the wall while they wait for their group.',
        light: ['wall', 'desk', 'organizer'], wall: 'notices', path: [['desk', 'wall']],
        pins: [
          { at: 'desk', name: 'Projector Controls', text: 'Tick a suggestion or type your own', to: [30, 110] },
          { at: 'board', name: 'On the wall', text: 'Until the sheets print', to: [130, -60] }
        ],
        flow: [['home', 'Supplies closures and special nights'], ['desk', 'Someone picks what to show'], ['projector', 'Shows it, then goes back to the groups']],
        steps: ['signin-6-notices']
      },
      {
        id: 'print', time: '7:25 PM', label: 'Sheets + map', part: 'arrive', title: 'Sheets out, everyone finds a table',
        text: '**Print RR Sheets** makes one page for each group. The wall plays the logo show, then shows each group where to go.',
        why: 'Thirty-some people hear their name, look up, and walk to the right table.',
        light: ['sheets', 'writer', 'wall', 'group-3'], gold: 'group-3', wall: 'map', path: [['sheets', 'aisle', 'aisle-3']],
        pins: [
          { at: 'board', name: 'The table map', text: '“Group 3 plays here”, with its two tables lit', to: [130, -60] },
          { at: 'table-b3', name: 'The same two tables', text: 'The map matches the real floor', to: [150, 20] },
          { at: 'sheets', name: 'The RR sheets table', text: 'At 7:28 the names are read out from the sheets', to: [60, 90] }
        ],
        flow: [['records', 'The night is saved first'], ['desk', 'Prints one sheet for each group'], ['projector', 'Plays the logo show, then the table map']],
        steps: ['print-1-print', 'print-6-table-map']
      },
      {
        id: 'match', time: '7:30 PM', label: 'The matches', part: 'now', title: 'Everyone plays everyone in their group',
        text: 'Two matches run at once in each group. When one ends, the players write down the games each side won, and the next pair on the sheet steps up.',
        why: 'The sheet decides who plays next, so nobody has to run each group.',
        light: ['group-3'], gold: 'group-3',
        pins: [
          { at: 'left-a3', name: 'One match', text: 'Best of 5 games', to: [-60, -80] },
          { at: 'right-b3', name: 'Another at the same time', text: 'The rest of the group waits its turn', to: [80, 80] }
        ],
        flow: [['desk', 'Sets the order of play on each sheet'], ['projector', 'Shows who is leading each group']],
        steps: ['print-1-print']
      },
      {
        id: 'scores', time: 'All night', label: 'Scores', part: 'now', title: 'From paper to the wall in seconds',
        text: 'Someone at the desk taps in each result from the sheets. It saves to the laptop, then to Google, and the projector picks it up by itself.',
        why: 'Players can check the wall between matches and see who is leading their group.',
        light: ['sheets', 'writer', 'runner', 'desk', 'organizer', 'wall'], path: [['sheets', 'desk'], ['desk', 'wall']],
        pins: [
          { at: 'sheets', name: 'On paper', text: 'Players write the result on their group’s sheet', to: [60, 90] },
          { at: 'desk', name: 'At the desk', text: 'Tap the games each player won', to: [-20, 110] },
          { at: 'board', name: 'On the wall', text: 'About 10 to 20 seconds later', to: [130, -60] }
        ],
        flow: [['desk', 'Each score is tapped in'], ['records', 'Saved a moment later'], ['projector', 'On the wall by itself']],
        steps: ['finish-1-score', 'save-1-normal', 'board-3-follow']
      },
      {
        id: 'late', time: 'Any time', label: 'Late + leaving', part: 'now', title: 'Plans change after the sheets print',
        text: 'A late arrival joins the group their rating gives them, and only that group gets a new order of play. If someone leaves, only their matches go.',
        why: 'Every other group’s paper stays right.',
        light: ['group-5', 'desk', 'organizer', 'runner'], gold: 'group-5',
        pins: [
          { at: 'runner', name: 'A late add', text: 'Signed in as usual, with a **Late add** label', to: [110, -50] },
          { at: 'table-c2', name: 'Their group', text: 'Gets a fresh sheet; nobody else moves', to: [80, 80] }
        ],
        flow: [['desk', 'Redraws one group’s order'], ['projector', 'Shows the new name'], ['records', 'Other laptops catch up within a minute']],
        steps: ['print-3-late', 'print-4-remove', 'print-5-labels', 'print-2-share']
      },
      {
        id: 'screens', time: 'All night', label: 'Wall layouts', part: 'now', title: 'Run the wall from the main desk',
        text: '**Projector Controls** picks the picture: **Wall** for every group, **Carousel** for two at a time, or **Spotlight** for one large group and a list of names.',
        why: 'Nobody has to walk over to the projector laptop in the middle of the night.',
        light: ['wall', 'desk', 'organizer'], wall: 'spotlight', path: [['desk', 'wall']],
        pins: [
          { at: 'desk', name: 'Projector Controls', text: 'Layouts, notices, refresh and the logo show', to: [30, 110] },
          { at: 'board', name: 'Spotlight + names', text: 'Find your name, then your group', to: [130, -60] }
        ],
        flow: [['desk', 'Someone picks a layout'], ['projector', 'Changes within about 10 seconds']],
        steps: ['board-1-layouts', 'board-2-strip', 'board-3-follow', 'board-4-release']
      },
      {
        id: 'offline', time: 'Any time', label: 'Wifi drops', part: 'now', title: 'No wifi, no panic',
        text: 'Every change is kept on the laptop first. Keep entering scores, and the desk sends them to Google when the connection comes back.',
        why: 'A score is always on paper, too. One failure never loses the night.',
        light: ['desk', 'organizer', 'runner', 'sheets', 'writer'],
        pins: [
          { at: 'desk', name: 'Kept on this laptop', text: 'The desk says so until Google has it', to: [30, 110] },
          { at: 'sheets', name: 'The paper copy', text: 'Still the first record of every match', to: [60, 90] }
        ],
        flow: [['desk', 'Keeps working on its own'], ['records', 'Gets everything when wifi returns'], ['projector', 'Catches up by itself']],
        steps: ['save-2-offline', 'save-3-two', 'open-4-draft']
      },
      {
        id: 'rules', time: '9:00 PM', label: 'All tables open', part: 'now', title: 'The wall keeps the evening moving',
        text: 'At 9:00 any group may use any table. From 9:25, new matches are best of 3. The projector counts down to each by itself, five minutes ahead.',
        why: 'The last matches finish before closing, and nobody has to shout over play. On Saturdays it is 5:00 and 5:25.',
        light: ['wall', 'table'], wall: 'rules',
        pins: [
          { at: 'board', name: 'The notice', text: 'Flashes for two minutes, then stays up', to: [130, -60] },
          { at: 'table-c5', name: 'Any free table', text: 'Groups spread out to finish sooner', to: [70, 70] }
        ],
        flow: [['projector', 'Watches the clock and counts down by itself']],
        steps: ['board-5-night-rules']
      },
      {
        id: 'final', time: 'Last match', label: 'Finalize', part: 'after', title: 'One button closes the night',
        text: '**Finalize RR Results** checks that every match is in and saved. Then it works out every rating change and locks the night.',
        why: 'Until this is pressed, tonight’s matches change nobody’s rating.',
        light: ['desk', 'organizer', 'runner'],
        pins: [
          { at: 'organizer', name: 'Finalize', text: 'It stops if a match is missing a score', to: [-20, -120] },
          { at: 'runner', name: 'The last sheet', text: 'Check any odd score against the paper first', to: [120, -50] }
        ],
        flow: [['desk', 'Checks every match, then works out ratings'], ['records', 'Written down, and the night is locked'], ['publish', 'Starts about two minutes later']],
        steps: ['finish-2-finalize']
      },
      {
        id: 'results', time: 'Minutes later', label: 'Results out', part: 'after', title: 'The circle closes',
        text: 'About two minutes after finalizing, the results and new ratings start on their way to the club site.',
        why: 'Next week’s groups are built from the ratings these matches just changed.',
        light: ['group-3'],
        away: { as: 'left-a3', title: 'Home again', say: [['page', 'Your new rating', '1214 (+14)'], ['me', 'I won my group!']] },
        pins: [
          { at: 'away', name: 'Every player', text: 'Results, ratings and history on the site', to: [-10, 110] },
          { at: 'left-a3', name: 'Next week', text: 'The groups start from tonight’s ratings', to: [-60, 110] }
        ],
        flow: [['publish', 'Reads the finished night'], ['results', 'Scores, ratings, leaderboard and hall of fame'], ['desk', 'Next week’s groups start from here']],
        steps: ['finish-3-publish']
      },
      {
        id: 'email', time: 'That night', label: 'Results email', part: 'after', title: 'The whole night in one email',
        text: 'Subscribers get the winner of every group, the biggest rating changes and a link to the rest, once the results are on the site.',
        why: 'It reaches the people who could not come, too.',
        light: ['group-5'],
        away: { as: 'left-c2', title: 'Before bed', say: [['page', 'Email: CTTC Results', 'Winners and big movers'], ['b', 'Did you see the email?']] },
        pins: [
          { at: 'away', name: 'Every subscriber', text: 'Subscribe on the Round Robins page', to: [-10, 110] },
          { at: 'left-c2', name: 'Could not come?', text: 'The email reaches them just the same', to: [-50, 130] }
        ],
        flow: [['results', 'The site is updated first'], ['publish', 'Builds and sends the email'], ['email', 'One to each subscriber'], ['results', 'Links back to the full results']],
        steps: ['finish-3-publish']
      },
      {
        id: 'chat', time: 'Between nights', label: 'Group chat', part: 'after', title: 'The conversation carries on',
        text: 'The club’s WhatsApp group is where members talk between nights: who is going, how the matches went, club news. The home page and the First Visit page both invite people in.',
        why: 'A club is more than its matches. This is the part no app runs.',
        light: ['group-4'],
        away: { as: 'right-b1', title: 'In the WhatsApp group', say: [['a', 'Great matches tonight!'], ['b', 'Anyone going Saturday?'], ['me', 'I’ll be there']] },
        pins: [
          { at: 'away', name: 'Join from the home page', text: 'One link, open to every member and visitor', to: [-10, 110] },
          { at: 'right-b1', name: 'Next time', text: 'The chat fills tables, too', to: [-60, 120] }
        ],
        flow: [['home', '**Join our WhatsApp group** opens the invitation'], ['visit', 'Invites first-timers, too'], ['whatsapp', 'Members talk among themselves']],
        steps: []
      },
      {
        id: 'cash', time: 'At closing', label: 'Money count', part: 'after', title: 'Does the box agree?',
        text: '**Cash flow** works out what tonight should have brought in from who played and how each one paid. The money collector enters the count beside it.',
        why: 'A difference shows up tonight, while people still remember.',
        light: ['desk', 'crew'],
        pins: [
          { at: 'cash', name: 'The count', text: 'Entered once, at closing', to: [120, 80] },
          { at: 'money', name: 'Money collector', text: 'Checks it against what the page expects', to: [0, 105] }
        ],
        flow: [['desk', 'Who played, and how each one paid'], ['zeffy', 'Passes count as $0'], ['cash', 'Expected next to counted']],
        steps: ['finish-2-cash', 'signin-4-pay']
      },
      {
        id: 'fix', time: 'Next day', label: 'Fix a score', part: 'after', title: 'A wrong score can be put right',
        text: '**Correct a result** shows the score and both ratings, before and after. One confirmation fixes the night, the ratings and the site.',
        why: 'It works until the next night is finalized, and it does not send the email again.',
        light: ['desk', 'organizer', 'sheets', 'writer'],
        pins: [
          { at: 'organizer', name: 'Review, then confirm', text: 'Nothing changes until both are done', to: [-20, -120] },
          { at: 'sheets', name: 'Check the paper', text: 'The sheet settles any question', to: [60, 90] }
        ],
        flow: [['desk', 'Rescores the one match'], ['records', 'Keeps a record of the change'], ['publish', 'Updates the site at once'], ['results', 'Shows the right score in a few minutes']],
        steps: ['finish-5-correct', 'finish-4-review']
      }
    ]
  },
  {
    id: 'setup', name: 'Set up + pack up', when: '6:40 + 10 PM', base: 'off', whyLabel: 'Why it matters',
    shots: [
      {
        id: 'all', time: '6:40 PM', label: 'The whole gym', part: 'now', title: 'Before the fun, the furniture',
        text: 'Fifty minutes before the first match, the gym is an empty floor. A handful of volunteers turn it into a table tennis club, and turn it back again at 10.',
        pins: [
          { at: 'stack', name: 'Tables and barriers', text: 'Everything comes out of the storage room', go: 'out', to: [-60, -110] },
          { at: 'volunteer', name: 'Volunteers', text: 'Each one picked this job days ago', go: 'pick', to: [60, -110] },
          { at: 'desk', name: 'The desk', text: 'Opens while the tables go out', go: 'wake', to: [-20, 110] },
          { at: 'board', name: 'The projector', text: 'Dark now; the board joins the desk soon', go: 'wake', to: [120, -70] }
        ],
        steps: ['staff-5-desk', 'open-1-reach']
      },
      {
        id: 'pick', time: 'Days before', label: 'Pick a night', part: 'before', title: 'Four jobs, claimed days ahead',
        text: 'Volunteers find their name, pick nights on the calendar and choose a job. The spot is held for them at once.',
        why: 'Everyone in this picture knew their job before they walked in.',
        light: ['volunteer', 'carry'],
        away: { as: 'volunteer', title: 'At home, days before', say: [['page', 'Volunteer signups', 'Friday: table setup'], ['me', 'I’ll take that one']] },
        pins: [
          { at: 'away', name: 'Anyone on the player list', text: 'Finds their name, a night and a job', to: [-10, 110] },
          { at: 'volunteer', name: 'Their job on Friday', text: 'Held from the moment they pick it', to: [-60, 80] }
        ],
        flow: [['home', '**Volunteer signups** opens the calendar'], ['desk', 'Supplies the list of players to pick from'], ['volunteer', 'Holds the spot at once']],
        steps: ['staff-1-pick']
      },
      {
        id: 'confirm', time: 'Within 24 hours', label: 'The YES', part: 'before', title: 'A pick becomes a promise',
        text: 'One email lists every night picked, and replying **YES** confirms them all. **YES except Nov 4** leaves one out. A reminder comes the day before.',
        why: 'A pick nobody confirms opens up again after 24 hours, so no one is counted on by mistake.',
        light: ['volunteer', 'carry'],
        away: { as: 'volunteer', title: 'By email, or by text', say: [['club', 'Please confirm your nights'], ['me', 'YES']] },
        pins: [
          { at: 'away', name: 'My nights', text: 'A link in the email to see or give back any night', to: [-10, 110] },
          { at: 'volunteer', name: 'Counted on', text: 'From the moment the YES is read', to: [-60, 80] }
        ],
        flow: [['volunteer', 'Emails one list of every pick'], ['mail', 'Reads the YES that comes back'], ['texts', 'Reads CONFIRM or RELEASE'], ['volunteer', 'Confirms, and reminds the day before']],
        steps: ['staff-2-confirm']
      },
      {
        id: 'gap', time: 'All week', label: 'Spot the gap', part: 'before', title: 'The missing person shows up early',
        text: 'The calendar counts only confirmed volunteers and marks each night **Needs people**, **Minimum crew** or **Fully staffed**.',
        why: 'A gap seen on Tuesday is a message to the club group. A gap found at 6:40 is a late start.',
        light: ['volunteer', 'carry'], ghost: 'gap',
        pins: [
          { at: 'gap', name: 'Still needed', text: 'This night has no one for this job yet', to: [90, -60] }
        ],
        flow: [['volunteer', 'Counts confirmed people only'], ['home', 'Marks each night on the calendar']],
        steps: ['staff-3-status']
      },
      {
        id: 'share', time: 'As needed', label: 'WhatsApp', part: 'before', title: 'Ask where people already talk',
        text: '**Share to WhatsApp** writes the message: what is still needed, who is confirmed, and the link to sign up. You choose the club group and press Send.',
        why: 'A gap filled on Tuesday is a night that opens on time.',
        light: ['volunteer', 'carry'],
        away: { as: 'gap', title: 'In the WhatsApp group', say: [['a', 'One more for Friday?'], ['b', 'I can’t this week'], ['me', 'I can! Signing up']] },
        pins: [
          { at: 'away', name: 'Someone in the group', text: 'Taps the link and picks the job', to: [-10, 110] },
          { at: 'gap', name: 'Still needed', text: 'Held as soon as they pick it', to: [90, 60] }
        ],
        flow: [['volunteer', 'Writes the message'], ['whatsapp', 'Goes out from your own phone'], ['home', 'The link opens the calendar'], ['volunteer', 'The new pick is held']],
        steps: ['staff-3-status']
      },
      {
        id: 'admin', time: 'As needed', label: 'Volunteer Admin', part: 'before', title: 'Who can open the doors?',
        text: 'The club records who is trained, adds someone to an open spot, and names a point of contact for each weekday. Every change is reviewed before it is saved.',
        why: 'The desk, the money and the keys only go to people who have been shown how.',
        light: ['crew', 'desk', 'early', 'enter'],
        pins: [
          { at: 'organizer', name: 'Trained', text: 'For the desk, the front desk and the keys', to: [-10, -120] },
          { at: 'early', name: 'Key access', text: 'Only trained names can pick lock-up', to: [110, -20] }
        ],
        flow: [['voladmin', 'The club reviews and confirms a change'], ['volunteer', 'Grays out jobs that need training'], ['mail', 'Emails give the point of contact']],
        steps: ['staff-6-admin']
      },
      {
        id: 'free', time: 'Until Dec 31', label: 'Free spots', part: 'before', title: 'Help early, play free',
        text: 'On Friday and Saturday specials, the first two people to sign up to open and the first two to close play free. The calendar marks a free spot with a ★.',
        why: 'The hardest nights to staff fill up first.',
        light: ['volunteer', 'carry', 'desk', 'organizer'],
        away: { as: 'barrier', title: 'By email', say: [['club', '★ You play free'], ['me', 'Nice!']] },
        pins: [
          { at: 'away', name: 'Told by email', text: 'Again in the reminder the day before', to: [-10, 110] },
          { at: 'organizer', name: 'At the desk', text: 'Their payment button reads **★ FREE**', to: [-10, -120] }
        ],
        flow: [['volunteer', 'Works out who was first'], ['zeffy', 'Pass holders already play free, so they are skipped'], ['desk', 'Shows **★ FREE** by the name'], ['cash', 'Counts them at $0']],
        steps: ['staff-4-free']
      },
      {
        id: 'closed', time: 'Any time', label: 'Gym closed', part: 'before', title: 'One change calls it off',
        text: 'When the gym closes a date, the volunteer app cancels that night’s jobs and the coaching app its lessons, and each person is emailed once. The calendar, the Tonight page and the text answers follow.',
        why: 'Nobody drives to a dark gym.',
        light: ['enter', 'door', 'storage'], night: true,
        away: { title: 'At home', say: [['me', 'I’ll join tonight!'], ['club', 'The gym is closed today']] },
        pins: [
          { at: 'away', name: 'Told in time', text: 'The home page says so, and so does the answer', to: [-10, 110] },
          { at: 'enter', name: 'Closed tonight', text: 'No crew, no players', to: [-60, -90] }
        ],
        flow: [['home', 'The date goes on the list of closures'], ['volunteer', 'Cancels the jobs and emails everyone'], ['coaching', 'Cancels the lessons and tells both sides'], ['tonight', 'Skips to the next open night'], ['texts', 'Says the gym is closed']],
        steps: ['staff-3-status', 'coach-2-before', 'text-3-answer']
      },
      {
        id: 'ready', time: 'All day', label: 'Behind the scenes', part: 'before', title: 'The apps get ready, too',
        text: 'Timers read the mail, copy over new ratings and watch for replies. New versions go out between nights, after a look at the real desk.',
        why: 'At 6:40 the desk should open with everything already in it.',
        light: ['desk', 'crew', 'wall'], wall: 'names',
        pins: [
          { at: 'desk', name: 'Every hour', text: 'New ratings arrive from the club site', to: [30, 110] },
          { at: 'board', name: 'A new version', text: 'Shows once a laptop is reloaded', to: [130, -60] }
        ],
        flow: [['publish', 'Checks every change to the code'], ['results', 'Hands over new ratings each hour'], ['mail', 'Looks for texts and replies all day'], ['volunteer', 'Woken when a reply comes in'], ['coaching', 'Woken the same way']],
        steps: ['ops-1-timers', 'ops-2-release', 'ops-3-precheck']
      },
      {
        id: 'doors', time: '6:40 PM', label: 'Doors + lights', part: 'now', title: 'First one in',
        text: 'The desk organizer has the key lockbox. The doors, side door and storage room open, then the lights and AC go on.',
        why: 'Nothing else in this picture can start until the storage room is open.',
        light: ['enter', 'storage', 'door', 'organizer', 'desk'],
        pins: [
          { at: 'enter', name: 'The entrance', text: 'Open for the crew, then for players', to: [-50, -110] },
          { at: 'storage', name: 'Storage room', text: 'Tables, barriers and nets live here', to: [-90, -80] },
          { at: 'door', name: 'Side door', text: 'Unlocked too', to: [40, -90] }
        ],
        flow: [['volunteer', 'Names who opens and who has the key']],
        steps: ['staff-1-pick', 'staff-5-desk']
      },
      {
        id: 'out', time: '6:45 PM', label: 'Tables out', part: 'now', title: 'Out of storage, onto the floor',
        text: 'Barriers, tables and nets come out, and each table goes where the club’s floor map puts it.',
        why: 'The projector’s table map later tonight is only right if the tables are.',
        light: ['storage', 'stack', 'volunteer', 'carry', 'table', 'barrier'], path: [['floor-in', 'floor-mid', 'floor-out']],
        pins: [
          { at: 'stack', name: 'Folded tables', text: 'Each one comes out folded and opens in its place', to: [-70, -90] },
          { at: 'table-c3', name: 'Up to 16 tables', text: 'Two rows of five and one of six', to: [60, 90] },
          { at: 'barrier', name: 'Barriers', text: 'They keep balls inside each court', to: [10, 110] }
        ],
        flow: [['projector', 'Its table map expects this layout']],
        steps: ['staff-1-pick', 'print-6-table-map']
      },
      {
        id: 'wake', time: '6:45 PM', label: 'Desk + wall', part: 'now', title: 'The desk opens, the wall wakes up',
        text: 'The organizer opens the desk on tonight’s date, and players and ratings load. The second laptop clicks **Player board** and follows the main one.',
        why: 'By the time the first player reaches the desk, their text may already be on the list.',
        light: ['desk', 'crew', 'wall'], wall: 'names', path: [['desk', 'wall']],
        pins: [
          { at: 'desk', name: 'Main laptop', text: 'Signs in, takes payments, keeps score', to: [-20, 110] },
          { at: 'board', name: 'Projector laptop', text: 'Follows along, about 10 seconds behind', to: [130, -60] }
        ],
        flow: [['desk', 'Opens on tonight’s date'], ['results', 'Sends ratings and last week’s winners'], ['records', 'Loads anything already started'], ['projector', 'Follows the main laptop']],
        steps: ['open-1-reach', 'open-2-date', 'open-3-load', 'open-5-board-laptop']
      },
      {
        id: 'help', time: 'Any time', label: 'First time?', part: 'now', title: 'The desk explains itself',
        text: 'Rest the mouse on a button to see what it does. Press **?** for a tour on an example night. The next step of the night is the blue button.',
        why: 'A new volunteer can practice with nothing at stake.',
        light: ['desk', 'crew'],
        pins: [
          { at: 'organizer', name: 'Learning the desk', text: 'The tour never touches a real night', to: [-10, -120] },
          { at: 'desk', name: 'Follow the blue', text: 'One button at a time', to: [30, 110] }
        ],
        flow: [['desk', 'Tips, a tour and one next step']],
        steps: ['open-6-help']
      },
      {
        id: 'crewin', time: '6:50 PM', label: 'Crew signs in', part: 'now', title: 'The people working are players too',
        text: 'Setup volunteers get busy and forget to sign in, so the desk lists tonight’s crew with **RR** and **Open** beside each name.',
        why: 'Nobody who carried tables gets left out of the round robin.',
        light: ['volunteer', 'desk', 'organizer'],
        pins: [
          { at: 'organizer', name: 'Tonight’s volunteers', text: 'One press signs each of them in', to: [-10, -120] },
          { at: 'barrier', name: 'Still working', text: 'Not in the round robin until someone adds them', to: [60, 90] }
        ],
        flow: [['volunteer', 'Knows who is on tonight'], ['desk', 'Lists them with **RR** and **Open**']],
        steps: ['staff-5-desk']
      },
      {
        id: 'back', time: 'After play', label: 'Pack up', part: 'after', title: 'The same picture, backwards',
        text: 'Tables fold, nets go back in the basket, and everything returns to storage. These are closing jobs, picked on the same calendar.',
        why: 'Two people can do it; five make it quick. If only one signs up, it is a long night for them.',
        light: ['storage', 'stack', 'volunteer', 'carry', 'table', 'barrier'], path: [['floor-out', 'floor-mid', 'floor-in']],
        pins: [
          { at: 'table-c3', name: 'Fold up', text: 'Tables first, once the last match ends', to: [60, 90] },
          { at: 'stack', name: 'Back to storage', text: 'Tables, barriers and the net basket', to: [-70, -90] }
        ],
        flow: [['volunteer', 'Lists tonight’s closing crew']],
        steps: ['staff-1-pick', 'finish-2-finalize']
      },
      {
        id: 'lock', time: '10:00 PM', label: 'Last one out', part: 'after', title: 'Lights off',
        text: 'The lock-up volunteer checks that everyone has left, restrooms included, then that every door is locked. Lights and AC go off.',
        why: 'It needs someone with key access, so it is its own job on the calendar.',
        light: ['enter', 'door', 'restrooms', 'storage', 'early'], night: true,
        pins: [
          { at: 'restrooms', name: 'Everyone out', text: 'Restrooms too', to: [-40, -90] },
          { at: 'early', name: 'Lock-up', text: 'The last person to leave', to: [90, 90] },
          { at: 'door', name: 'Every door', text: 'Including the side door', to: [40, -90] }
        ],
        flow: [['volunteer', 'Names who locks up']],
        steps: ['staff-1-pick', 'staff-3-status']
      },
      {
        id: 'morning', time: 'Next morning', label: 'Daily summary', part: 'after', title: 'What still needs someone?',
        text: 'One email each morning lists what is waiting: volunteers who have not said YES, coaches who have not answered, and what happened yesterday.',
        why: 'A loose end turns up over breakfast, not at the door.',
        light: ['volunteer', 'carry'],
        away: { as: 'gap', title: 'At breakfast', say: [['page', 'Daily summary', '1 waiting for a YES']] },
        pins: [
          { at: 'away', name: 'One email', text: 'What is waiting, and what happened yesterday', to: [-10, 110] },
          { at: 'gap', name: 'Still waiting', text: 'A pick with no YES yet', to: [60, 90] }
        ],
        flow: [['volunteer', 'Adds its part every hour'], ['coaching', 'Adds bookings, then sends it after 7 AM'], ['summary', 'One email for both']],
        steps: ['coach-5-watch', 'staff-2-confirm']
      }
    ]
  },
  {
    id: 'coaching', name: 'Coaching + open play', short: 'Coaching', when: 'Fri + Sat', base: 'plain', whyLabel: 'Why it matters',
    shots: [
      {
        id: 'all', time: 'Fri 7:20 PM', label: 'The whole gym', part: 'now', title: 'Coaching and open play',
        text: 'A different kind of night. Coaches work with their students on two rows of tables, and open play fills the third. No round robin, no score sheets.',
        pins: [
          { at: 's1', name: 'Coaching', text: 'Every one of these lessons was booked online', go: 'lesson', to: [150, -190] },
          { at: 'table-c4', name: 'Open play', text: 'Turn up, sign in, find a game', go: 'open', to: [100, 90] },
          { at: 'desk', name: 'The desk', text: 'Already knows who has a lesson', go: 'desk', to: [-30, 110] }
        ],
        steps: ['coach-3-desk', 'coach-4-tables']
      },
      {
        id: 'who', time: 'First', label: 'Who can coach', part: 'before', title: 'Every coach was checked first',
        text: 'A coach shows on the site once USATT certifies them, or when the club makes an exception. Then they confirm an email, a mobile number and their rates.',
        why: 'Students can book anyone on the page without asking around.',
        light: ['coach', 'lesson'],
        pins: [
          { at: 'coach-s1', name: 'The green ✓', text: 'Email, mobile and both rates are set', to: [-120, -20] },
          { at: 'coach-s4', name: 'Answer from anywhere', text: 'One **COACH** text turns on replies by phone', to: [110, 40] }
        ],
        flow: [['usatt', 'Says who is certified'], ['publish', 'Updates the coaching page'], ['coachadmin', 'Handles exceptions and mobile numbers'], ['coaching', 'Offers only the coaches on the page']],
        steps: ['coach-1-offer', 'coach-5-watch']
      },
      {
        id: 'offer', time: 'Weeks before', label: 'Coaches offer', part: 'before', title: 'It starts with a coach’s free evening',
        text: 'Coaches pick their open times and tables on the coaching page, up to two months ahead. They reply **YES** to one email and the times appear for booking.',
        why: 'Every court here was an open time on a calendar before it was a lesson.',
        light: ['court-s1'],
        away: { as: 'coach-s1', title: 'The coach, at home', say: [['page', 'Your coaching times', 'Fridays at 7:00'], ['me', 'YES']] },
        pins: [
          { at: 'away', name: 'The coach', text: 'Sets their times, table and lesson rates', to: [-10, 110] },
          { at: 's1', name: 'A time on offer', text: 'The app never gives one table to two coaches', to: [-70, 120] }
        ],
        flow: [['coaching', 'Emails the coach their list of times'], ['mail', 'Reads the YES'], ['coaching', 'Opens the times for booking']],
        steps: ['coach-1-offer']
      },
      {
        id: 'book', time: 'Any time before', label: 'Students book', part: 'before', title: 'Pick a coach, pick a time',
        text: 'A student picks a lesson length and an open time, checks the details in the confirm box and sends the request. The coach hears about it at once.',
        why: 'Nobody has to know the coach, or catch them at the gym, to get a lesson.',
        light: ['court-s1'],
        away: { as: 'student-s1', title: 'The student, at home', say: [['page', 'Coaching', 'Coach R, Friday 7:00'], ['me', 'That one, please']] },
        pins: [
          { at: 'away', name: 'The student', text: 'Chooses 25 or 50 minutes', to: [-10, 110] },
          { at: 'coach-s1', name: 'The coach', text: 'Any rate they list shows before booking', to: [50, -110] }
        ],
        flow: [['coaching', 'Holds the time and asks the coach'], ['texts', 'A text too, if the coach set that up']],
        steps: ['coach-2-book']
      },
      {
        id: 'answer', time: 'Within two days', label: 'Coach answers', part: 'before', title: 'One word settles it: YES',
        text: 'The coach replies **YES** or **NO** by email or text. Then both get *Lesson confirmed*, with each other’s contact details.',
        why: 'Both people walk in knowing who, when and where. Nobody sorts it out at the door.',
        light: ['court-s1'],
        away: { as: 'coach-s1', title: 'The coach, at work', say: [['club', 'Lesson Friday at 7:00?'], ['me', 'YES']] },
        pins: [
          { at: 'away', name: 'No answer?', text: 'The coach gets one reminder after two hours', to: [-10, 110] },
          { at: 's1', name: 'Lesson confirmed', text: 'The time leaves the booking board', to: [-20, 120] }
        ],
        flow: [['mail', 'Reads the coach’s email'], ['texts', 'Or their text'], ['coaching', 'Tells both sides'], ['desk', 'Has the lesson for that night']],
        steps: ['coach-2-book']
      },
      {
        id: 'change', time: 'Any time before', label: 'Plans change', part: 'before', title: 'A cancelled time is an open time',
        text: 'Students cancel or move a lesson themselves. The coach is told, and the time opens up for someone else. Change of heart? **UNDO** puts it back while the time is still free.',
        why: 'An empty court this Friday can still be filled today.',
        light: ['court-s2'],
        away: { as: 'student-s2', title: 'The student, stuck at work', say: [['page', 'My lessons', 'Friday 7:00 cancelled'], ['club', 'Reply UNDO to keep it']] },
        pins: [
          { at: 'away', name: 'Plans change', text: 'Cancel or move without calling anyone', to: [-10, 110] },
          { at: 's2', name: 'This court', text: 'Cancelled at noon, booked again by dinner', to: [-10, 130] },
          { at: 'coach-s2', name: 'The coach', text: 'Hears about every change by email', to: [40, -110] }
        ],
        flow: [['coaching', 'Frees the time and tells the coach'], ['mail', 'Reads **UNDO**, or the YES for a move'], ['coaching', 'Emails anyone waiting for that time']],
        steps: ['coach-2-book']
      },
      {
        id: 'remind', time: 'The day before', label: 'The reminder', part: 'before', title: 'See you tomorrow',
        text: 'From 9 AM the day before, the student and the coach each get one reminder of tomorrow’s lessons. If the gym closes that day, both hear that there is no lesson instead.',
        why: 'A lesson booked weeks ago is easy to forget. Told in time, someone else can take the court.',
        light: ['court-s2'],
        away: { as: 'student-s2', title: 'The student, the day before', say: [['page', 'Email: Reminder', 'Your lesson tomorrow, 7:00'], ['me', 'I’ll be there']] },
        pins: [
          { at: 'away', name: 'The student', text: 'Coach, table, time, and how to cancel', to: [-10, 110] },
          { at: 'coach-s2', name: 'The coach', text: 'One list of everyone coming tomorrow', to: [40, -110] }
        ],
        flow: [['home', 'Keeps the list of closed nights'], ['coaching', 'Reminds both, or cancels and tells both'], ['texts', 'For a coach with no email on file']],
        steps: ['coach-2-before']
      },
      {
        id: 'watch', time: 'All week', label: 'Nothing stuck', part: 'before', title: 'The club sees every booking',
        text: '**Coach Admin** lists every lesson and what it is waiting for, with anything **Stuck** at the top. The club can remind a coach, or answer for one who asked.',
        why: 'A forgotten request would be a student standing here with no coach.',
        light: ['lesson'],
        pins: [
          { at: 's1', name: 'Every court', text: 'Waiting, confirmed, or stuck, at a glance', to: [-110, 110] },
          { at: 's4', name: 'Every change on record', text: 'Look up any booking by its code', to: [40, 130] }
        ],
        flow: [['coaching', 'Keeps every step of every booking'], ['coachadmin', 'Shows what is waiting and what is stuck'], ['summary', 'Sends the short version each morning']],
        steps: ['coach-5-watch']
      },
      {
        id: 'desk', time: '7:00 PM', label: 'At the desk', part: 'now', title: 'The desk already has their names',
        text: 'Under **Open Play / Coaching** the desk lists every coach and student with a confirmed lesson tonight, and the time.',
        why: 'Two fees, kept apart: the night’s play fee is paid here, the lesson fee goes straight to the coach.',
        light: ['desk', 'crew', 'arriving'],
        pins: [
          { at: 'organizer', name: 'Tonight’s lessons', text: 'Coach, student and time, marked **Confirmed**', to: [-10, -110] },
          { at: 'arriving', name: 'A student arrives', text: 'Pays the play fee like everyone else', to: [110, 60] }
        ],
        flow: [['coaching', 'Supplies tonight’s confirmed lessons'], ['desk', 'Lists each coach, student and time'], ['clover', 'Card payments match as on any night'], ['cash', 'Counts the play fee, never the lesson']],
        steps: ['coach-3-desk', 'signin-4-pay']
      },
      {
        id: 'lesson', time: '7:00 PM', label: 'The lessons', part: 'now', title: 'This is what all the emails were for',
        text: 'One coach, one student, one table. One feeds ball after ball from a basket, one guides the stroke by hand, one sets out cones for footwork.',
        why: 'With times, tables and changes settled by the app, the coach only has to coach.',
        light: ['lesson'],
        pins: [
          { at: 's1', name: 'Ball after ball', text: 'The same shot until it sticks', to: [-110, 100] },
          { at: 's2', name: 'Hands on', text: 'A coach beside the student', to: [-120, 90] },
          { at: 's4', name: 'Footwork', text: 'Getting to the ball in time', to: [60, 130] }
        ],
        flow: [['coaching', 'Settled who, when and which table']],
        steps: ['coach-3-desk', 'coach-4-tables']
      },
      {
        id: 'open', time: 'All evening', label: 'Open play', part: 'now', title: 'And everyone else just plays',
        text: 'Open play runs beside the lessons all evening. Players sign in at the desk with **Open**, take a free table and rotate.',
        why: 'A regular, a beginner and someone just off work can all come without a plan.',
        light: ['openplay'],
        pins: [
          { at: 'table-c2', name: 'A game in progress', text: 'Bring a friend or find a partner', to: [70, -110] },
          { at: 'table-c4', name: 'A free table', text: 'The layout shifts with the night', to: [90, 80] }
        ],
        flow: [['pay', 'Paying ahead works on Fridays, too'], ['desk', '**Open** adds the player'], ['zeffy', 'Pass holders just sign in'], ['cash', 'Counts open play with the rest']],
        steps: ['signin-4-pay', 'coach-4-tables']
      },
      {
        id: 'saturday', time: 'Sat 3 PM', label: 'Saturdays', part: 'now', title: 'Everything at once',
        text: 'On Saturdays, lessons and open play share the gym with a round robin that needs 12 tables. Count out the lesson tables before the groups go to theirs.',
        why: 'A coach and a round robin group should never both expect the same table.',
        light: ['lesson', 'openplay', 'desk', 'organizer'],
        pins: [
          { at: 's3', name: 'Lesson tables', text: 'Booked for a time, and a table', to: [60, -150] },
          { at: 'organizer', name: 'The desk organizer', text: 'Keeps them free when lessons start', to: [0, -110] },
          { at: 'table-c3', name: 'Everyone else', text: 'Open play fits around both', to: [90, 90] }
        ],
        flow: [['coaching', 'Knows the table for each lesson'], ['desk', 'Shows the coach, the student and the time'], ['projector', 'Sends each group to its tables']],
        steps: ['coach-4-tables']
      },
      {
        id: 'next', time: 'Afterwards', label: 'The next one', part: 'after', title: 'See you next week?',
        text: 'The student pays the coach directly, and the next lesson is a few taps away on the same page.',
        why: 'Regular lessons are what turn a first visit into a member who stays.',
        light: ['court-s1', 'court-s2'], bubbles: [['student-s1', 'Same time next week?'], ['coach-s2', 'Much better!']],
        pins: [
          { at: 's1', name: 'Book again', text: 'New times open as coaches add them', to: [60, 130] }
        ],
        flow: [['coaching', 'Shows every open time'], ['home', 'And the calendar shows every night']],
        steps: ['coach-2-book', 'coach-1-offer']
      }
    ]
  }
];
