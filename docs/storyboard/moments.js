// The guide's Moments view: three fixed pictures of the gym (drawn by gym.js), and for each the times around it. A time
// never changes the picture: it lights part of it, moves in, and says how that part is prepared, run or reported.
//
// anchor: { id, name, when, off, base (what the wall shows), shots }
// shot:   { id, time, label, part: before|now|after, title, text, why, light: tags, cam: tags to frame when not the lit ones,
//           pins: [{ at: spot, name, text, go: shot id, to: [x, y] in pixels }], steps: step ids, wall, gold: tag,
//           numbers, bubbles: [[spot, words]], path: [[spot, spot, ...]] (two spots make an arc, more a walk along the floor),
//           ghost: spot, night, jump: [anchor, shot, words] }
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
        steps: ['staff-1-pick', 'staff-3-status'], jump: ['setup', 'all', 'See the crew at work']
      },
      {
        id: 'text', time: 'That day', label: 'Text ahead', part: 'before', title: '“I’ll join CTTC’s RR today”',
        text: 'Players text the club from the Tonight page. The text is read, matched to a name and answered, usually before they leave home.',
        why: 'Every text ahead is one less person to look up at 6:45, and an early sign of how many groups to expect.',
        light: ['enter', 'spare', 'group-4'], cam: ['enter', 'table-a1', 'table-b2'],
        bubbles: [['right-a1', 'I’ll join tonight!'], ['right-b1', 'See you at 7!']],
        pins: [
          { at: 'left-b2', name: 'A player texts', text: 'One tap on the site opens the message, ready to send', to: [-30, 120] },
          { at: 'enter', name: 'Expected at the door', text: 'The Tonight page counts who is coming, never names', to: [150, -20] }
        ],
        steps: ['text-1-send', 'text-3-answer', 'text-4-tonight']
      },
      {
        id: 'signin', time: '6:45 PM', label: 'Sign in + pay', part: 'before', title: 'Every player came past this desk',
        text: 'Names from texts are already waiting, so **Add all ✓** signs in every clear match at once. Everyone else is a quick search and one press of **RR**.',
        why: 'About half an hour to sign everyone in. Each name texted ahead is time given back to play.',
        light: ['desk', 'crew', 'runner'],
        pins: [
          { at: 'organizer', name: 'Sign-in', text: '**RR** adds a player, and the groups rebuild by rating', to: [-20, -120] },
          { at: 'cash', name: 'Payment', text: 'Card and Venmo payments match themselves to names; cash and Zelle take two taps', to: [120, 80] }
        ],
        steps: ['signin-1-rr', 'signin-2-voice', 'signin-4-pay']
      },
      {
        id: 'groups', time: '7:00 PM', label: 'Groups', part: 'before', title: 'Six groups, sorted by rating',
        text: 'The desk builds the groups while people sign in: players of a similar rating together, with last week’s group winners moved up one.',
        why: 'Good groups mean close matches. Until the sheets print, a new sign-in can still reshuffle them.',
        light: ['match', 'wall'], cam: ['match', 'wall'], numbers: true, wall: 'names',
        pins: [
          { at: 'board', name: 'Signing in', text: 'Names appear on the wall as groups fill up', to: [130, -60] },
          { at: 'left-a5', name: 'Group 1', text: 'The highest ratings of the night play here', to: [-90, -70] }
        ],
        steps: ['signin-1-rr', 'signin-5-move']
      },
      {
        id: 'print', time: '7:10 PM', label: 'Sheets + map', part: 'before', title: 'Sheets out, everyone finds a table',
        text: '**Print RR Sheets** makes one page for each group. The wall plays the logo show, then shows each group where to go.',
        why: 'Thirty-some people walk to the right table without anyone calling out names.',
        light: ['sheets', 'writer', 'wall', 'group-3'], gold: 'group-3', wall: 'map', path: [['sheets', 'aisle', 'aisle-3']],
        pins: [
          { at: 'board', name: 'The table map', text: '“Group 3 plays here”, with its two tables lit', to: [130, -60] },
          { at: 'table-b3', name: 'The same two tables', text: 'The map matches the real floor', to: [150, 20] },
          { at: 'sheets', name: 'The RR sheets table', text: 'Each group picks up its sheet here', to: [60, 90] }
        ],
        steps: ['print-1-print', 'print-6-table-map']
      },
      {
        id: 'match', time: '7:30 PM', label: 'The matches', part: 'now', title: 'Everyone plays everyone in their group',
        text: 'Two matches run at once in each group. When one ends, the players write down the games each side won, and the next pair on the sheet steps up.',
        why: 'The sheet decides who plays next. If someone arrives late, the desk redraws only that group’s order.',
        light: ['group-3'], gold: 'group-3',
        pins: [
          { at: 'left-a3', name: 'One match', text: 'Best of 5 games', to: [-60, -80] },
          { at: 'right-b3', name: 'Another at the same time', text: 'The rest of the group waits its turn', to: [80, 80] }
        ],
        steps: ['print-1-print', 'print-3-late', 'print-4-remove']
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
        steps: ['finish-1-score', 'save-1-normal', 'board-3-follow']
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
        steps: ['finish-2-finalize']
      },
      {
        id: 'results', time: 'Minutes later', label: 'Results out', part: 'after', title: 'Home before the results are cold',
        text: 'About two minutes after finalizing, the results and new ratings start on their way to the club site. The results email follows.',
        why: 'Next week’s groups are built from the ratings these matches just changed. The circle closes.',
        light: ['player', 'resting'], cam: ['group-3', 'group-4', 'group-5'],
        bubbles: [['left-a3', 'I won my group!'], ['left-c2', 'Up 14 points']],
        pins: [
          { at: 'right-b2', name: 'Every player', text: 'Results, ratings and history on the site', to: [40, 130] }
        ],
        steps: ['finish-3-publish', 'finish-5-correct']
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
        text: 'Volunteers find their name, pick nights on the calendar and choose a job. One email lists every pick, and replying **YES** confirms them all.',
        why: 'Everyone in this picture knew their job before they walked in.',
        light: ['volunteer', 'carry', 'crew', 'desk'],
        pins: [
          { at: 'volunteer', name: 'Table/barrier setup', text: 'One to four people; no training needed', to: [70, -90] },
          { at: 'organizer', name: 'Desk organizer', text: 'Trained, with key access', to: [-10, -120] },
          { at: 'money', name: 'Money collector', text: 'Trained for the front desk', to: [0, 95] }
        ],
        steps: ['staff-1-pick', 'staff-2-confirm']
      },
      {
        id: 'gap', time: 'All week', label: 'Spot the gap', part: 'before', title: 'The missing person shows up early',
        text: 'The calendar counts only confirmed volunteers and marks each night **Needs people**, **Minimum crew** or **Fully staffed**. The day before, everyone confirmed gets a reminder.',
        why: 'A gap seen on Tuesday is a message to the club group. A gap found at 6:40 is a late start.',
        light: ['volunteer', 'carry'], ghost: 'gap',
        pins: [
          { at: 'gap', name: 'Still needed', text: '**Share to WhatsApp** writes the message asking for help', to: [90, -60] }
        ],
        steps: ['staff-3-status', 'staff-6-admin']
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
        steps: ['open-2-date', 'open-3-load', 'open-5-board-laptop']
      },
      {
        id: 'crewin', time: '6:50 PM', label: 'Crew signs in', part: 'now', title: 'The people working are players too',
        text: 'Setup volunteers get busy and forget to sign in, so the desk lists tonight’s crew with **RR** and **Open** beside each name.',
        why: 'Nobody who carried tables gets left out of the round robin.',
        light: ['volunteer', 'desk', 'organizer'],
        pins: [
          { at: 'organizer', name: 'Tonight’s volunteers', text: 'One press signs each of them in', to: [-10, -120] },
          { at: 'barrier', name: 'Still working', text: 'On special nights, the first two to sign up play free', to: [60, 90] }
        ],
        steps: ['staff-5-desk', 'staff-4-free']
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
        steps: ['staff-1-pick', 'staff-3-status']
      }
    ]
  },
  {
    id: 'coaching', name: 'Coaching day', when: 'Fri + Sat', base: 'off', whyLabel: 'Why it matters',
    shots: [
      {
        id: 'all', time: 'Fri 7:20 PM', label: 'The whole gym', part: 'now', title: 'Lessons and open play, side by side',
        text: 'A Friday night: coaches with adults in one row, coaches with kids in the next, and open play on every other table. No round robin tonight.',
        pins: [
          { at: 'table-a4', name: 'Adult lessons', text: 'One coach, one student, one table', go: 'adults', to: [-150, -70] },
          { at: 'table-b5', name: 'Kids’ lessons', text: 'Booked by a parent or guardian', go: 'kids', to: [90, 150] },
          { at: 'table-c2', name: 'Open play', text: 'Everyone else, on the other tables', go: 'open', to: [60, -110] },
          { at: 'desk', name: 'The desk', text: 'Already knows who has a lesson', go: 'desk', to: [-30, 110] }
        ],
        steps: ['coach-3-desk', 'coach-4-tables']
      },
      {
        id: 'offer', time: 'Weeks before', label: 'Coaches offer', part: 'before', title: 'It starts with a coach’s free evening',
        text: 'Coaches pick their open times and tables on the coaching page, up to two months ahead. They reply **YES** to one email and the times appear for booking.',
        why: 'Each gold table was a time slot weeks before it was a lesson.',
        light: ['lesson'], bubbles: [['coach-a', 'Fridays at 7? Yes.']],
        pins: [
          { at: 'coach-c', name: 'Coaches', text: 'Times, table and an optional rate', to: [-80, 30] },
          { at: 'table-b5', name: 'Up to four tables', text: 'The app never gives one table to two coaches', to: [70, 90] }
        ],
        steps: ['coach-1-offer']
      },
      {
        id: 'book', time: 'Any time before', label: 'Students book', part: 'before', title: 'Pick a coach, pick a time',
        text: 'A student chooses an open time and sends a request. The coach answers **YES** or **NO**, and both then get *Lesson confirmed* with each other’s contact details.',
        why: 'Everyone arrives knowing who, when and which coach. No one sorts it out at the door.',
        light: ['lesson', 'parent'], bubbles: [['kid-b', '7:00, 25 minutes']],
        pins: [
          { at: 'kid-a', name: 'Under 18', text: 'The form asks for a parent or guardian', to: [80, 50] },
          { at: 'adult-a', name: 'Adults', text: 'Lessons run 25 or 50 minutes', to: [70, -90] }
        ],
        steps: ['coach-2-book']
      },
      {
        id: 'watch', time: 'Any time', label: 'Nothing stuck', part: 'before', title: 'No request gets forgotten',
        text: 'A coach who has not answered gets a reminder. **Coach Admin** shows the club every booking, with anything **Stuck** at the top.',
        why: 'A request nobody answered would be a student standing here with no coach.',
        light: ['lesson'],
        pins: [
          { at: 'adult-a', name: 'Waiting on a coach', text: 'Reminded once, after two hours', to: [60, -100] },
          { at: 'coach-d', name: 'The club can step in', text: 'Remind, accept or decline for a coach who asked', to: [30, 130] }
        ],
        steps: ['coach-5-watch']
      },
      {
        id: 'desk', time: '7:00 PM', label: 'At the desk', part: 'now', title: 'The desk already has their names',
        text: 'Under **Open Play / Coaching** the desk lists every coach and student with a confirmed lesson tonight, and the time.',
        why: 'Two fees, kept apart: the night’s play fee is paid here, the lesson fee goes straight to the coach.',
        light: ['desk', 'crew', 'arriving'],
        pins: [
          { at: 'organizer', name: 'Tonight’s lessons', text: 'Coach, student and time, marked **Confirmed**', to: [-10, -110] },
          { at: 'arriving', name: 'A student arrives', text: 'Pays the play fee like everyone else', to: [110, -40] }
        ],
        steps: ['coach-3-desk', 'signin-4-pay']
      },
      {
        id: 'adults', time: '7:00 PM', label: 'The adults’ row', part: 'now', title: 'Working on one thing at a time',
        text: 'At one table a coach feeds ball after ball from a basket. At the next, a coach stands beside the student and guides the stroke.',
        why: 'This is what the booking pages are for: a coach and a student who both show up ready.',
        light: ['adults', 'coach'],
        pins: [
          { at: 'coach-a', name: 'Coach', text: 'Feeding from the basket', to: [-70, -80] },
          { at: 'coach-b', name: 'Coach', text: 'Side by side, fixing the stroke', to: [-20, -110] },
          { at: 'adult-b', name: 'Student', text: 'Books again when it clicks', to: [70, 110] }
        ],
        steps: ['coach-3-desk', 'coach-4-tables']
      },
      {
        id: 'kids', time: '7:00 PM', label: 'The kids’ row', part: 'now', title: 'The club’s next players',
        text: 'Kids’ lessons run in the row by the bleachers, where parents can sit and watch. Expect hopping, and a lot of balls on the floor.',
        why: 'The booking carries the parent or guardian’s name, so the coach knows who to talk to.',
        light: ['kids', 'parent', 'bleachers'], cam: ['kids', 'parent'],
        pins: [
          { at: 'coach-c', name: 'Coach', text: 'One coach for each table', to: [-60, -70] },
          { at: 'kid-b', name: 'A junior player', text: 'A 25-minute lesson is an option too', to: [80, 20] },
          { at: 'parent', name: 'Parents', text: 'Right behind the action', to: [-30, 90] }
        ],
        steps: ['coach-2-book', 'coach-3-desk']
      },
      {
        id: 'open', time: 'All evening', label: 'Open play', part: 'now', title: 'Everyone else just plays',
        text: 'On Fridays the rest of the floor is open play. On Saturdays the round robin needs 12 tables, and lessons and open play share what is left.',
        why: 'The desk shows lesson times but not table numbers. On Saturdays, count lesson tables out before the groups go to theirs.',
        light: ['openplay'],
        pins: [
          { at: 'table-c3', name: 'Open play', text: 'Sign in at the desk with **Open**', to: [60, 90] },
          { at: 'table-b2', name: 'Free tables', text: 'Bring a friend or find a partner', to: [-30, -120] }
        ],
        steps: ['coach-4-tables']
      },
      {
        id: 'next', time: 'Afterwards', label: 'The next one', part: 'after', title: 'The next lesson books itself',
        text: 'Students book again, move or cancel from their own list. When a lesson is cancelled, its time opens up for someone else.',
        why: 'An empty gold table next Friday can still be filled this week.',
        light: ['lesson'], bubbles: [['adult-a', 'Same time next week?']],
        pins: [
          { at: 'table-a5', name: 'A cancelled time', text: 'Goes back on the board while it is still ahead', to: [-60, 100] },
          { at: 'coach-d', name: 'The coach', text: 'Told by email whenever something changes', to: [80, 120] }
        ],
        steps: ['coach-2-book', 'coach-5-watch']
      }
    ]
  }
];
