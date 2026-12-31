# Round-robin data and operations

## Systems

- **Public site** (GitHub Pages, `concordtabletennisclub.com`). Reads committed
  `data/*.json`. The workflow publishes finalized sessions from the private
  Google Sheet (`scripts/publish-finalized-sessions.js`); the first live session
  is `CTTC_LIVE_START_DATE`. Sessions through September 28, 2026 were imported from
  the club's MS Access reports (`scripts/fetch-and-parse.js`).
- **Owner desk** (`apps-script/`, Google Apps Script bound to the round-robin
  Sheet, deployed for the club account only). Rosters, groups, scores, Open
  Play, payments, membership, Voice signups, and the club's one Gmail reader
  (below). Push with
  `npx --no-install @google/clasp push` from `apps-script/`, then create a
  version and redeploy the existing `/exec` deployment.

The jb-cttc repository now serves `concordtabletennisclub.com`. The workflow
runs only where the repository variable `CTTC_DEPLOY_ENABLED` is `true` (set
in jb-cttc on 2026-09-30), so forks cannot deploy or email. Seth's workflow
must stay disabled so only one repository deploys and emails.

## Finding your way around the desk

- **Colours mean one thing.** Blue is something to press, green is done or paid,
  amber needs a look, red removes something or failed. At most one button in the
  toolbar is filled blue: the next step of the night (**Print RR Sheets**, later
  **Finalize**).
- **Hover for an explanation.** Resting the mouse on a control (or reaching it with
  Tab) shows a short description; the **(i)** beside a section heading does the same
  with a tap. **?** in the header starts the tour.
- The desk notes the time and way each player is signed in tonight (directory, their text,
  their payment, the volunteer list, or as new) in the private `CheckIns` tab. It
  goes in the background and never holds up a sign-in; the club's Trends page
  shows the busiest minutes, with no names.
- **⋯** beside Finalize holds **Save on device** and **Clear roster**.
- **On a phone** the desk shows one part at a time: **Check-in**, **Groups** or
  **Scores**.

For developers: colours, icons and button styles are in `apps-script/DeskTheme.html`,
and the hover words, the ⋯ menu and the phone tabs in `apps-script/DeskTips.html`.
The cash flow, Clover, Volunteer Admin, Coach Admin and Email list pages carry their
own copy of the colours, because they are served without includes. The Player board
wears the same colours and font, from its own copy at the top of `apps-script/PlayerBoard.html`
(it is a separate window), with sizes made for reading across the gym. Its **Dark** look is the same
colours on navy.

## Club and Year Records

The private Google Sheet holds the raw `AccessPlayers` import and a separate, record-only `RecordArchive` baseline with `RecordArchiveEvents`. Match records are wins/losses, not games won/lost. They are keyed by `player_id`, never matched by display name. The Access `Player` counters are the historical authority; they do not need to be reconstructed by summing old matches. Access league 17 is the 2026 season. The printed year follows the selected session date.

The 1,642 imported Access player counters were last current through September 21, 2026. The local Access file includes 60 more matches on September 23, of which 58 are non-forfeits. Subtracting those 58 outcomes from the local Access counters reproduces the Sheet's **per-player** SHA-256 fingerprint exactly. The one-time archive seed verifies both fingerprints before writing the September 21 baselines and dated September 23 outcomes. For a sheet dated September 23, the printed records therefore exclude that day's matches; a later sheet includes them. Only finalized desk matches **after** September 23 contribute subsequently, with forfeits excluded. Drafts and the selected session itself never contribute.

Run `recordArchiveStatus()` in the Apps Script editor to verify the archive, its cutoff, and player coverage. At migration time, 26 operational `Players` IDs had no matching Access Player ID. Their records remain unavailable (`--/--`) until independently verified; do not assign zero by assumption. After checking a player's source, `addVerifiedRecordBaseline(playerId, clubWins, clubLosses, yearWins, yearLosses, evidence)` stores the four counters and provenance in the private archive. `recordArchiveStatus()` reports whether any player lacks a baseline and whether the archive ends before the latest Access session; it no longer gates finalizing. Records print as `--/--` for a player without a baseline and leave out any Access session after September 23 until its matches are added to `RecordArchiveEvents`. Because every entry is dated, adding them later corrects earlier printouts. Historical year-specific records before 2026 are not imported and will remain unavailable for historical print dates.

The raw Access Match history and original VBA calculation code are not in the desk Sheet. The stored Access Player counters are reproduced for the current season, and future win/loss updates follow the non-forfeit match rule verified against league 17; this does **not** claim every older Access counter can be reconstructed from match rows (28 older club totals differed in the comparison). The rating engine is a separate calculation and must be verified on its own terms.

## Ratings

Until cutover, the club's session reports are the rating authority.
`RatingSync.js` pulls `data/players.json` from the live site hourly (and each
time the desk loads) and updates `Players.current_rating` for exact name or
`Aliases` matches, then records the latest posted session date as
`CTTC_RATINGS_SYNCED_THROUGH`. A finalized session publishes about 2 minutes
after it is finalized (or at once with Publish now), so ratings are current
within minutes. Consequences:

- Finalizing a desk session dated on or before that date is refused, since
  those matches are already counted in the club's results.
- A finalized session can be reopened from the lock button (see
  [Finalizing and reopening](#finalizing-and-reopening)).
- Saving a draft refreshes every starting rating to the current rating, and
  finalizing is refused if a rating changed after the last save (the message
  names the player and both ratings).
- Once the desk has finalized a session newer than the site's latest, the
  sync stops overwriting ratings; the desk is then the authority.

Install once from the Apps Script editor by running `enableRatingSyncTrigger`
(in `RatingSync.gs`) and approving the external-request and trigger
permissions. `ratingSyncStatus` reports the installed trigger and last check.

## Groups, promotions, scoring, printing

`apps-script/Organizer.html` holds the rules, tested by `check-organizer.cjs`:

- Groups by rating in the organizer's chosen size: **Groups of 5, 6 or 7** in the
  desk toolbar (6 by default). On 5 or 6 it means groups of that size or one
  smaller, as few groups as possible. On 7, Groups 1–3 (tables 1–3) hold at
  most 6 and the other groups up to 7 (executive committee, November 2026): as
  few groups as hold everyone, as even as possible, with the larger groups from
  the lowest-rated up. 39 players are 6, 6, 6, 7, 7, 7; 40 are 5, 5, 6, 6, 6,
  6, 6. It never makes more groups than 6 would. Choosing a size rebuilds the
  groups like **Rebuild by rating**; late arrivals then fill groups up to those
  sizes. The desk flags any group outside the range (on 7: 5 or 6 in Groups
  1–3, 5 to 7 below). The choice is kept per night on that device; another
  device reads it off the saved groups (the size whose Rebuild gives those
  groups; failing that, all 5 or 4 means 5), and a new night starts at 6. A sheet for a group of 7 (21 matches) uses
  tighter match rows so it still prints on one page.
- Promotions: each winner (except Group 1) of the previous session on the same
  weekday, read from the public site, is guaranteed one group above the group
  they won: the winner moves up as if the up arrow were clicked. Any group
  then left larger than before gives its lowest-rated non-winner to the group
  below, so table sizes stay balanced and nobody else moves more than one
  group. A winner already rated into that group or higher is left alone. Promotions are saved per
  player (`SessionPlayers.promotion_from_group`).
- Once groups are saved or moved by hand, late arrivals are slotted in by
  rating rank without reshuffling anyone, and promoted players are never
  bumped down. **Rebuild by rating** resets groups and reapplies promotions.
- **After the sheets print** (Print on the RR sheet preview, on any device) or
  once a score is in, a late arrival only joins the group their rating gives
  them, even if that makes a group of 8: nobody else changes table, so the
  printed sheets stay right and the desk places the newcomer by hand with the
  arrows. A removal leaves the gap, and every group keeps the number on its
  sheet ("Table #") all night: if all of one table's players leave, that
  group goes and no other group is renumbered. Anyone signed in after the first print
  carries a **Late add** label on the desk and on the Player board (a reprint
  keeps it). Rebuild by rating and the group size buttons ask first. The print
  mark is saved to Google with the night, so every device follows it: a desk
  already open elsewhere (an officer's phone, a second laptop) picks it up within
  a minute, and one opened later knows at once. A print made offline is sent
  when the connection returns.
- **The play order stays as printed, except in a group that gains a player.** Once
  the sheets print, each group's matches keep the order on its sheet, in the scoring
  section and on any reprint. Removing a player takes only that player's matches out.
  A group that gains a player (a late arrival, or someone moved in with the arrows)
  gets a fresh round robin order so the newcomer's matches spread through the night;
  reprint only that group's sheet. Every other group keeps its paper order, and a
  player moved back puts the group back on its printed order. The printed order travels with the sheets-printed mark,
  so every device shows it, and it is reapplied whenever the desk loads. **Undo the
  print** goes back to the plain order for the groups as they are.
- **Print labels** appears beside the group summary only while a Late add or
  Updated label exists (taking a late add back off clears both, since the group
  matches its sheet again). It lists them and offers **Clear labels** (the groups
  as they are now count as printed; late arrivals still join in place) or **Undo
  the print** (for a print made by mistake: the desk acts as if the sheets never
  printed, so sign-ins rebuild by rating until a score is in). **Clear** after a
  print also undoes it, and a print mark counts only while someone on those
  sheets is still in the round robin.
- Matches follow a rotation schedule so a 6-player group uses three tables
  per round. Live standings show W-L, games, and projected rating in the
  order the players are listed, so rows never move while scores are entered;
  once all of a group's matches are complete the winner is marked (with a
  note when a tie-break decided it).
- **Print groups** and **Print sheets** produce the group list and one
  tournament sheet per group (club rating and record, instructions, match
  schedule with expected/upset points).

Group ranking (`standings.js`, used by the site, emails, and the desk):

1. Match points: a win is 2, a played loss 1, and a forfeited or unplayed
   match 0 for the loser (USATT Rule Interpretations 6.3). The winner of a
   forfeit gets 2 points and a 3-0 game credit for tie-breaks; a double
   forfeit gives neither player anything.
2. Two players tied on points: head-to-head result (a forfeit win counts).
3. Three or more tied, or two players whose match was not played (double
   forfeit): game ratio among the tied players, then the lowest rating before
   the session, then name.

The site shows an asterisk and a one-line note under a group only when its
winner needed more than the win count: same wins but different match points,
or a tie on points. Other places in the group follow the same rules without
a note.

The Access reports print `F` in both cells for any forfeit, so who forfeited
is lost. `data/forfeit-overrides.json` records it for sessions posted before
the desk took over (9/28 only); `fetch-and-parse.js` applies it on every
rebuild. Desk-finalized sessions carry `forfeit` and `forfeitedBy` on each
match. The desk runs a copy of `standings.js` (`apps-script/Standings.html`):
run `npm run sync:desk` after editing `standings.js`; `check-organizer.cjs`
fails when the copy is stale.

The desk records games won with clickable balls per player. Three games win a
match. If time runs short and a match is cut to best of 3, tap the 2 ball and
then the gray Winner badge under that player; the other player's games default
to 0 and can be changed to 1. The Matches sheet keeps this in `won_by`, it counts
as an ordinary played win for ratings and records, and a 2-game score without
a named winner cannot be finalized.

`rating-engine.js` (site) and `RatingEngine.js` (desk) use both players'
session-start ratings for every match adjustment, with a zero floor.

### Player board (the gym TV)

**Player board** in the desk toolbar opens a second window for the TV plugged into
the desk laptop: drag it to that screen and press **Full screen** in its settings
strip (it stays up until **Full screen** is clicked, in every layout; **Esc** leaves
full screen and brings it back). The window
follows this desk as it changes, saved to Google or not: who is signed in, their
group, a green payment check (never how they paid; a Zeffy pass counts), a
"1st visit" welcome, and a trophy or ▲ beside a player pushed up a group (last
time's group winner moved up, or a move up with the desk's arrows). After the
sheets print, or once a score is entered, it shows each group's grid as on the
printed sheet, filling in as scores are entered. A gold glow marks what just
changed, and the bar at the bottom names sign-ins, moves and results, never
payments.

- **Layouts**, in the settings strip and remembered by the window: *Carousel* (two
  groups at a time, the next sliding in every 10–20 seconds; a changed group slides
  in next; click a bar under the groups to show that group at once), *Wall* (every
  group at once: a sign-in flies in from the bottom left to its group, a player
  who changes group is picked up and carried to their new place while the other
  names make room, and the gold glow starts once everything lands) and *Spotlight + names* (one group large
  beside everyone A–Z with their group number; above 32 players the list shows half
  the alphabet at a time). *Desk* or *Dark* look; payment checks and ratings can be
  turned off.
- **Reprinting:** the desk remembers what it printed (on any device). A group whose
  players change afterwards shows **Updated · new sheet at the desk**, and the
  print preview names those groups; printing again clears the tags. On an
  Equalizer night this is still per device (the draw itself is saved to Google).
- **The Equalizer:** before the sheets print it shows the field A–Z (the random draw
  changes with each sign-in); then the groups with each match's head start, the Road
  to the Finals, and, once every group is decided, the single-elimination Finals with
  byes, ending with the champion. Double Elimination shows the matches up next, the
  Main Draw, the Survivor Trail and who is still unbeaten.
- **It needs the desk open on that computer.** The window is drawn by the desk page
  (`apps-script/PlayerBoard.html`), with no Google calls of its own. If the desk tab
  closes or reloads, the board keeps its last picture and says so; **Player board**
  reconnects it without opening a second window. If the browser blocks the window,
  the desk says so: allow pop-ups for the desk and click again.
- **Layout.** A computer that has never opened the board starts on **Wall** (every
  group at once). A layout picked in the settings strip is remembered on that computer.
- **Club notices while players sign in.** In **Projector Controls** on the main desk,
  **Club notices** suggests the closures from the home page for the next three weeks
  (for example *This Friday and Saturday: 10 tables max*, *Closed all next week*; a special
  night can bring its own words and emoji from there, `board` and `icon` in
  `data/closures.json`). Tick
  any, change their words, or type your own; tick **Show the gym calendar** for the
  home page's calendar; then **Send to projector**. Until the sheets print, the board
  shows them every minute for 15 seconds, then goes back to the groups; a following
  projector shows them too. Up to 4 at a time. **Clear from projector** stops them. They
  last for the night: send them again another night (the suggestions come back by
  themselves).
- **After printing: the logo show, then the table map.** Printing the round robin
  sheets plays a short logo show on the board (about 16 seconds; a click on the board or
  a key skips it), then a table map before the scores: each group in turn, its players by rating (as on the sheet)
  beside the gym floor, with its two tables lit and a path from the RR sheets table.
  It goes four times round the groups, 7.5 seconds a group (three minutes for 6 groups), then
  back to the chosen layout with live scores. A following
  projector plays it too. **Table map** in the settings strip plays it again, and
  **Logo show** the show; picking a layout skips both. A computer whose
  graphics are too slow to draw the show plays a film of it instead
  (`assets/logo-show.mp4`, 6 MB, fetched when the board opens): it switches by itself, during
  the first show if need be, and remembers for next time. After changing how the show is
  drawn, `node scripts/film-logo-show.js` films it again (the board's check says so). A
  computer set to reduce motion, or with neither 3D graphics nor the film, goes straight to
  the table map: click **Logo show** to see what the projector laptop does. The floor follows the laminated map at the desk: Open Play at the
  top left, Group 7's pair at the bottom right (Open Play on a smaller night), Group 8
  at the top left on a big night.
- **Late-night rules: 9:00 PM all tables open, 9:25 PM best of 3** (on a Saturday,
  when play runs 3 to 6 PM: 5:00 PM and 5:25 PM). The pill in the middle of the board's
  header shows them by itself (nothing to click), in Pacific time, each with a 5-minute
  heads-up:
  - 8:55 (Saturday 4:55): a gold countdown, **All tables open in 4:59**.
  - 9:00 (Saturday 5:00): a red dot, **All tables open** (*Play on any table*). From
    then on players may play games on any table, not only their group's.
  - 9:20 (Saturday 5:20): beside it, a gold countdown, **Best of 3 in 4:59**.
  - 9:25 (Saturday 5:25) to the end of the night: both with red dots, **All tables
    open** and **Best of 3** (*Matches starting 0–0 after 9:25*). A match that starts
    at 0–0 after then is best of 3; record it on the desk with the **Winner** badge as
    usual.

  As each countdown ends, its notice flashes red and white for 2 minutes, then holds
  steady. They show only while the board shows tonight's night, so a past night opened
  on the desk never shows them. The board uses the laptop's clock, so keep that clock
  right.
- **A second computer (follow mode).** For a projector on its own laptop, in either
  order with the main laptop: sign in to Google on the laptop, click **Organize** on
  the club site, click **Player board**, and click **Show the main laptop's desk**.
  - *What is this screen for?* is asked the first time the board opens on a computer
    and remembered there. **Show the main laptop's desk** turns on follow mode and goes
    full screen in the same click. **This laptop runs the desk** is for the main desk's
    own board (one laptop driving the TV). To change the answer later, use **Follow the
    main desk** in the settings strip (press **Esc** on that laptop to leave full
    screen, which brings the strip back).
  - If the laptop is not signed in to the club's Google account, the club site's
    `/desk` page shows a **Sign in with the club's Google account** button after about
    10 seconds. It opens Google's sign-in page, then the desk.
  - The order does not matter. A board answered before its own desk has finished
    opening keeps trying until it follows. Before the main laptop has started the
    night, the board waits, then shows the night once the main desk saves.
  - That desk then shows the main desk's changes (sign-ins, moves, scores, payment
    checks, the print) about 10 seconds behind, with the same animations. Editing is
    off there until **Stop following** (or unticking the box), which also turns the
    answer off.
  - It also follows the main desk's switch between **Round robin** and **Equalizer**,
    even when the switch moves no players.
  - **Projector Controls** on the main desk (next to **Player board**) changes the
    following board without going to that laptop: layout (Carousel, Wall, Spotlight +
    names), slide time, look, payment checks and ratings, within about 10 seconds.
    Only what is picked there is sent; a choice stays until the next one, on the desk
    or in that laptop's own settings strip, and a board that starts following later
    takes it too.
  - **Refresh projector** (in the same panel) makes the following laptop read the
    whole night again and redraw its board within about 10 seconds. If that laptop
    runs an older version of the desk than the main desk (opened before a release),
    its board says so: reload the desk page there and click **Player board**. A
    laptop left open across a release shows the night with the old code until then.
    The board window can stay open: the click writes the new board into the same
    window. Nothing on the main desk can reload that laptop's page; the reload has
    to be done on the laptop itself.
  - **The club logo with a play mark** (bottom right of the same panel) plays the logo
    show on this desk's own Player board, if it is open, and on the following laptop
    within about 10 seconds (up to a minute if the night has been quiet), then
    returns to what the board was showing. It only plays the graphic: unlike **Print
    RR Sheets** it leaves no print mark, starts no table map and changes nothing about
    the night. A laptop that was asleep or offline for more than 2 minutes skips it.
  - It checks only while follow mode is on: every 10 seconds, once a minute after 20
    quiet minutes. It ends when the night is finalized or after 6 hours; that end
    keeps the answer, so the board follows again the next time it opens. After a
    reload, clicking **Player board** follows again. See [Google limits](google-limits.md).
  - It shows the same marks as the main desk's board: payment checks, 1st visit,
    trophies, the ▲ for a move up (saved with the night, so it also survives a
    reload), Late add and Updated.
- **The screen stays on** while a Player board window is open, full screen or not:
  no sleep and no screen saver (the browser's screen wake lock). The settings strip
  says *Screen stays on*, or *Screen may sleep* where the browser cannot hold it;
  then set that computer not to sleep while the board is up.
- **The desk keeps its computer awake too**, while its tab is the one showing: on another
  tab, or minimized, the computer sleeps as usual. Phones keep their own screen lock. If the
  browser refuses, the club site's desk page says so at the bottom. Closing a laptop's lid or
  locking the computer still turns the screen off.

## Membership, linked names, juniors

Name links are kept in the private `NameLinks` sheet of the round-robin
Google Sheet (columns `kind`, `name`, `linked_name`, `updated_at`), never in
code, because this repository is public. The desk reads it on every load.
`LinkedNames.js` rejects any other `kind`. Never type into the sheet: junior
and pays-for links are set in the desk, in the player's pencil window
(**Links**), with Review and Confirm and a record in the desk log.

- `same_person`: the same person under two directory names; `name` is the
  record they play under. Linked names share membership status and Zeffy
  coverage; toggling either badge updates both. Player IDs, ratings, and
  attendance are never merged. Old spellings of a single record belong in the
  `Aliases` sheet instead. There is no desk control for this kind yet: it is
  a form still to be built (club account only, Review and Confirm, a record in
  the desk log), not a reason to edit the sheet.
- `junior` with a `linked_name`: a junior and the member account they belong
  to. Juniors show a **J** badge whose tooltip names the member. In the
  pencil window, tick **Junior** and choose the **Member account**, or add
  the junior under **Juniors on this account** in the member's window. A
  junior is on one account at most: adding them to another moves them.
- `junior` with a blank `linked_name`: a junior member with no linked adult
  account (J badge, "Junior member"): **Junior** ticked, no member account.
- `pays_for`: `name` regularly pays `linked_name`'s fee on the same Clover
  card payment. The desk then matches one payment to both when their fees add
  up to it (see [Clover card payments](clover-payments.md)). Set it under
  **Pays for** in the payer's pencil window; the window of the player paid
  for shows who pays for them.

A link applies only when each name matches exactly one active player;
otherwise it is listed as needing a directory match. Other players default to
V; a `MemberStatus` row or a badge click makes them M.

Keep member-specific data (links, payments, dues, Zeffy passes, contact
details) in the Sheet, and use made-up names in tests.

### Correcting a name, rating, email, or other names

The pencil beside a name in the player directory (active or archived) opens a
window with the player's name, rating, email address, and other names.
**Review changes**
lists every change as old → new; nothing is saved until **Confirm and save**.
It needs a connection to Google, and `PlayerEdits.js` refuses a change made
on another device after the window opened.

- **Name.** The `Players` row keeps its player ID, so ratings, records,
  payments, and membership stay with the player. The old and new names are
  added to the private `NameChanges` sheet, and `NameLinks` rows naming the old
  spelling are updated. The next publication (`publish:finalized`) reads
  `NameChanges` and shows the corrected name in every session the site already
  lists, Access-era and desk sessions alike, so the player's history stays
  under one name. A name that any player had before a correction is never
  given to another player (the desk refuses it), because the site could not
  tell whose results it names; if it happens anyway, publication stops with
  "Previously published session missing or changed" instead of guessing.
- **Rating.** Sets `Players.current_rating` for correcting a wrong rating.
  A rostered player's draft is saved again so the session starts from the new
  rating. The site shows it after the player's next finalized session.
  Changing the rating of a player in a finalized, not yet published session
  means that session can no longer be reopened.
- **Email.** Kept only in the private `PlayerEmails` sheet (`player_id`,
  `email`, `updated_at`), which publication never reads. The AuditLog records
  that it changed, not the address.
- **Other names.** The private `Aliases` sheet (`alias`, `player_id`,
  `created_at`): names the player goes by elsewhere, such as a Google Voice
  contact name, a Zeffy buyer or Clover cardholder name, or an old spelling.
  Voice signups and automatic answers, Zeffy passes, Clover payments, the cash
  page, and the staffing and turnout apps use them from their next read.
  Typing over a name corrects that row in place; **x** removes it; **+ Add
  another name** adds one. A player can have up to 20.
  - A name belongs to one player. The desk refuses a name that is already
    another player's other name, another player's directory name, or a name
    another player had before a correction. Case, spacing, punctuation and
    "Last, First" order do not matter. Adding or renaming a player to someone's
    other name is refused too.
  - Renaming a player keeps the old name as another name unless **Keep the old
    name as another name** is unticked, so Voice contacts, Zeffy and Clover
    still match.
  - Removing or correcting a name that links Zeffy payments or Voice texts
    today says so in the confirmation ("1 Zeffy payment under ... will no
    longer count").
  - The directory search also finds a player by another name, shown as "Also
    goes by ...". Search ignores case and accents: "darselo" finds "Dárselo".
  - The AuditLog records each name added, corrected or removed; the desk log
    only how many.

## Session fees and Zeffy

Members and visitors pay a per-session fee ($10 or $15), recorded per date in
`SessionPayments` as Venmo, Zelle, Cash, or Credit (or cleared back to unpaid).
Juniors pay $5. A player's **first visit** costs $10 (see the club site's First
Visit page). The desk works it out: a night is a first visit when the player's
directory record was created that day and they have no earlier night on the
desk, so a player added at the desk tonight shows a green **1st** badge in
place of V. Players from the older records were created on another day and
never count. If the desk gets it wrong (someone who came before but was never
recorded, or a record added the day before), the player's payment menu has a
**First visit $10** choice that changes it for that night only; the choice is
kept in the private `FirstVisits` tab, made by the first one. All fees come
from `apps-script/NightFees.js`, which the desk, the cash flow page and Clover
matching share. A player's status on an earlier night is the one they had
then, from the membership changes in the `AuditLog`: a visitor who joins
tonight is still a visitor on the nights before.

**Friday and Saturday special (November 13 to December 31, 2026).** On those
nights everyone pays **$5**: members, visitors, juniors and first visits alike,
so the payment menu has no First visit choice and the hover text says "$5
tonight". The **first 2 volunteers to sign up to open and the first 2 to sign
up to close** play **free**, passing over Zeffy pass holders (their pass already
covers them, so the spot goes to the next volunteer who pays): a gold **★** sits by their name on the roster, their
payment button is gold and reads **★ FREE**, and *Tonight's volunteers* tags
them **★ PLAYS FREE** (or **★ FREE if confirmed**
while their sign-up still waits for their YES), with a note saying how many
play free tonight. Nothing needs typing: the desk reads who they are from the
volunteer app's `Signups` tab (`Volunteers.js`, `freeSpots_`, the same rule
the volunteer app uses to tell them; see
[the staffing guide](staffing-flow.md#11-the-friday-and-saturday-special)). The
cash flow page counts them at $0 and marks them "volunteer, plays free". If
someone shown FREE pays anyway, record it as usual. The dates are
`SPECIAL_NIGHTS` in `NightFees.js`, `PERK_NIGHTS` in `staffing-app/Code.js`
and `data-until` on the home and First Visit pages; to end or extend the
special, change all of them together.

**Christmas Day 2026 (Friday, December 25) is free for everyone.** It is a $0
night in the same `SPECIAL_NIGHTS` list (`fee: 0`, with its `icon` and
`greeting`), and `FREE_FOR_ALL` in the volunteer app. Every payment button reads
**🎄 Free!** and opens no menu, a banner says there is nothing to collect, the
Player board shows nobody as unpaid, and the cash flow page counts everyone
under *Played free*. A payment that comes in anyway is not matched by itself:
refund it, or press **Not a desk fee**. A method recorded by mistake still shows
on the button, so it can be set back to Unpaid. Only the nightly fee is waived:
coaches charge for their lessons as usual. On the site the pay-ahead links give
way to *🎄 Play free today. Merry Christmas!*, the pay page shows no way to pay,
and the turnout app refuses to start a card checkout. The $5 special is back the
next day by itself.

Payment, Open Play and membership changes are kept on the device first and sync
to the Sheet in the background, so they keep working when the connection
drops. **Zeffy** is an optional monthly
play pass, tracked from Zeffy's payment emails to the club Gmail. The mail
reader (see [One Gmail reader](#one-gmail-reader)) reads new Zeffy mail and
records purchase, renewal
(`recurring payment` in the subject) and cancellation emails in the private
`ZeffyPayments` sheet, one row per person covered (a renewal covers everyone the
buyer first purchased for). An email counts as a play pass when its subject or
its order summary says "Playpass", so a renamed form still counts; donations and
other Zeffy mail are left alone. A play pass email whose buyer the desk cannot
find (Zeffy changed its wording) is recorded as `unreadable`, and for 90 days
the Zeffy list says how many there are, so the buyer can be looked up in Gmail
and covered by hand. When the reader learns a new format
(`ZEFFY_READER_VERSION_` in `apps-script/ZeffyTracking.js`), its first sync
reads the whole mailbox again and picks up the emails it skipped before. Zeffy names
match a directory player by display name or a private `Aliases` row; unmatched
buyers still appear in the list. A payment covers sessions through 31 days
after it was paid, inclusive, whatever the month's length; a payment made
before then (or up to 3 days late) continues the streak. The sidebar shows `(Nd left)` for active passes, a red
**(Expired)** for passes that lapsed (or were cancelled) within the past 90
days, and a superscript count of consecutive monthly payments. A cancellation
does not end a month already paid. Manual holders in `ZeffyPasses` by player ID
remain covered on every date unless Zeffy mail mentions them; archived players
keep their manual pass and appear in the sidebar list. Covered players show a
locked **Zeffy ✓**. Zeffy is not a membership payment: `MembershipDues` records
only the membership year.

## One Gmail reader

Gmail allows a free account about 20,000 reads a day, and every club app (desk,
coaching, staffing, turnout) shares that allowance. Until October 2026 each app
searched the same Google Voice texts on its own every minute, re-reading each
person's whole text history (Voice keeps all of a person's texts in one Gmail
thread), and the allowance ran out on round robin nights ("Service invoked too
many times for one day: gmail").

Now one job in the desk (`apps-script/MailReader.js`) reads only mail that
arrived since its last read, once. It wakes only as often as texts matter:
**every minute** in the 4 hours before a round robin's sign-up closes, when
most signups come in (3:15 to 7:15 PM on Mondays and Wednesdays; 11:15 AM to
3:15 PM for the Saturday pilot), **every 30 minutes** from 11 PM to 7 AM, and
**every 5 minutes** otherwise, including from 6 AM on a round robin day. Each
run costs timer run time, which every club app shares
([Google limits](google-limits.md)), and so does each change to a timer: the job
keeps **one repeating timer** (`readMail`) at the pace due now, and replaces it
only when the pace changes, a run ahead of a busier stretch so that stretch
starts on time. A quiet run makes no timer calls. A desk with Voice signups
open still reads within the minute. It records:

- forwarded Voice texts go to the private **`VoiceTexts`** tab (`message_id`,
  `received_at` in milliseconds, `from`, `subject`, `text` without Voice's
  links and footer), kept for 90 days;
- Zeffy play pass emails go to `ZeffyPayments`.

The desk's Voice signups and automatic answers, and the coaching, staffing and
turnout apps (which open this Sheet by their `DESK_SHEET_ID` script property)
read texts from `VoiceTexts`, never by searching Gmail. Gmail is opened only to
send a reply, by message id. A quiet read costs one Gmail search, so a day
with no texts costs a few hundred Gmail calls at most.

The **`MailReader`** tab has one row: when it last read (`read_at`), how far it
has read (`cursor`), and its Gmail calls today (`gmail_calls`). Past 6,000 calls
in a day it reads at most every 5 minutes and the desk log gets
a `gmail_reads_high` warning; each new day logs `mail_reader_day` with the
previous day's count. The desk sets up the timer the first time it reads mail
and puts it back if it goes missing (checked every 6 hours, and when automatic
answers are switched on); the job's first run of a new schedule removes the old
timers (the every-minute ones used until October 2026, then `readMailWatch`
and the one-off `readMail`). The desk reads mail itself when the job has not
read in the last minute. If `read_at` is more than 45 minutes old, the coaching
and staffing checks fail (and, when that lasts past 30 minutes, email the club
at their next hourly check) and the turnout log records `texts_not_collected`.

### Waking the coaching and staffing apps

The coaching and staffing apps wait for YES and NO answers by text and email.
Until November 2026 each looked every 2 to 15 minutes on timers of its own,
which spent most of the 90 minutes of timer run time a day every club app
shares. Now they have only their hourly `sweep` (which runs the check too), and
the mail reader **wakes** them when something they may be waiting for came in:

- every new text wakes both apps;
- an email reply to a coaching question (`[CTTC ref …]` in the subject) wakes
  coaching, and one to a staffing question (`[CTTC shift …]`) wakes staffing.
  The search includes those subjects; the replies are not recorded anywhere.
  Our own questions wake nothing, except the club's own reply from this
  account (it starts "Re:"), which approves a staffing request.

A wake is a call to the app's `/exec` address, so the app's work counts as a
web request, not timer time; the reader's run waits only for it, and calls both
apps at once. The call carries what came in (each text cut to its first 120
characters, at most 10 a call), so an app waiting on none of it (a round robin
sign-up, say) answers "nothing to check" without opening a Sheet. What the app
acts on, it still reads from `VoiceTexts` and Gmail, never from the call, and
the call must carry the desk's key, kept in this Sheet's hidden **`AppWake`**
tab (made by the desk the first time; the apps read it by `DESK_SHEET_ID`).
What a desk page's own read finds wakes the apps at the job's next run, so a
page never waits on them.

A call that fails is tried at the job's next two runs; after that the app's
hourly check picks up what came in, and the desk log gets an `app_wake_failed`
warning (at most hourly). Each new day logs `app_wakes_day` with the previous
day's calls by app (`coaching_failed` for failed calls). Because a wake goes to
the apps' `/exec` addresses, release coaching and staffing before the desk when
this changes.

## Voice signups

Google Voice forwards each text to the club Gmail from a
`@txt.voice.google.com` relay address, and the mail reader records it in
`VoiceTexts`. The desk lists every text received on
the selected date (Trash and Spam included), grouped by sender, newest first,
with a timestamp per message. It does not interpret the wording. Each sender
shows likely directory matches, including linked names; the organizer clicks
**RR** to add one to the local draft, then saves the draft. Senders without a
saved contact name show only the last four digits of their number.

Each sender's envelope carries a mark. **✓** means the latest text says they
are coming and their Voice contact name is exactly one active player (or an
`Aliases` name of one). **?** means look first; the line under the messages says
why ("Latest text doesn't say they're coming", "Contact name isn't exactly
one player", ...). These are the same checks as the
[automatic answers](#automatic-answers). **Add all ✓** adds every ✓ sender
not already in RR, Open Play or Coaching, exactly as pressing **RR** on each
would, including the **Confirmed.** text. A **?** is never added by it.

On Monday and Wednesday nights from 6:45 to 7:30 PM Pacific, and on
Saturdays from 2:45 to 3:30 PM (the [Saturday pilot](#saturday-pilot)), while today's
date is open and the tab is in view, the list checks for new texts every
minute by itself and briefly highlights anyone new. It skips a minute while
a message preview is open or the device is offline. **Refresh** still works
at any time.

## Tonight's volunteers

Under **Voice signups**, **Tonight's volunteers** lists everyone signed up in
the volunteer app (`staffing-app/`) to open or close on the selected date,
with their roles. A sign-up still waiting for its YES shows "waiting to
confirm"; released, expired, dropped and cancelled ones are left out. Each
person has **RR** and **Open** buttons that do exactly what the directory's
buttons do (add to the draft, or to Open Play), because volunteers are busy
setting up and often forget to sign in. Nothing is texted or emailed. Once
someone is placed the buttons give way to *In RR*, *In Open* or *Coaching*.
A name that is not an active directory player says so; find them in the
directory (Show archived players) or add them under **Add a player**.

The desk only reads the volunteer app's private Sheet (tab `Signups`, by
header name; never emails or phone numbers) and never writes to it
(`apps-script/Volunteers.js`). To connect it, set the desk's script property
`CTTC_STAFFING_DB_ID` to the id of the Sheet named "CTTC Staffing (private -
do not share)" (the part of its address after `/d/`); until then the section
says it is not connected and the rest of the desk works as before.

Volunteering does not count toward the Tonight page by itself: a volunteer
is at the gym, not necessarily in the round robin. Once one is added to RR
here they count as playing tonight like anyone signed in.

### Automatic answers

When switched on, the desk answers round robin texts by itself
(`apps-script/VoiceAutoReply.js`), on Mondays and Wednesdays from 6 AM until
sign-up closes at 7:15 PM Pacific, and on Saturdays from 6 AM until 3:15 PM.
They have no timer of their own:
the mail job runs them after each read that brought a new text (within a
minute in the last 4 hours of sign-up, within 5 minutes earlier in the day),
and once when sign-up opens, so a text from the night is answered by 6:05 AM. Each person gets at most one automatic answer a day:

| The Voice contact name is | The answer |
| --- | --- |
| exactly one active player, or an `Aliases` name of one | "Received - you're on the list, *directory name*! See you tonight." ("today" on a Saturday) |
| anything else: no contact name, several players, part of a name, someone not in the directory | "We're glad to have you! This number isn't linked to anyone in our club directory yet. Reply with your name and we'll add you." |

On a day the club site lists as closed (`data/closures.json`, `full`), the
same texts get one closed-day answer instead: "Thanks, *directory name*!
Heads up: the gym is closed today, so there's no round robin tonight. The
next one is Saturday, Dec 12 (sign-up 2:45 to 3:15 PM)." ("Thanks for the
text!" when the number is not linked). The next one is the next Monday,
Wednesday or Saturday the site does not list as closed, within three weeks;
with none, that sentence is left out. The log entry says `closed`.

Only texts that plainly say the person is coming are answered (the Tonight
page's tap-to-text fills in "I'll join CTTC's RR tonight"). Questions, "can't
make it", commands for the coaching and volunteer apps, and anyone with a
coaching lesson that day are left for a person, as is everything after sign-up closes.
A name sent back after the second answer is not read automatically: match
the sender in **Voice signups** as usual, and save their name as the contact
in Google Voice (or add it to the player's **Other names**, with the pencil in the directory) so their next text links. An
automatic answer counts as a reply, so **Confirmed.** is not sent on top of
it. Each answer is logged as `voice_auto_reply` with the player id when
linked, never the number or the text.

It is off until the owner turns it on, because the mail job runs whatever
code was pushed last, including a `/dev` preview. Run `enableVoiceAutoReply`
once in the Apps Script editor (it sets `CTTC_VOICE_AUTO_REPLY` to `on` and
makes sure the mail job's timers exist). `disableVoiceAutoReply` turns it off;
`voiceAutoReplyStatus` shows the state. Until October 2026 the answers had
their own timer firing every minute, all week; the mail job removes it.

## Saturday pilot

From October 31, 2026 the club is piloting a weekly Saturday afternoon round
robin. The gym is open 3 to 6 PM, so sign-up is 2:45 to 3:15 PM and play
starts at 3:30. It runs on the same desk, Sheet, publication and results
email as Monday and Wednesday; only the clock differs:

- **Desk.** Open the Saturday date and run it like any night. Promotions
  look at the previous *Saturday*, so the first one has none. Most players'
  ratings are known from weeknights; give anyone new a rating as usual.
- **Voice.** Automatic answers run until 3:15 PM and say "See you today."
  Voice signups refresh by themselves from 2:45 to 3:30 PM.
- **Publishing and email.** Finalizing starts the same 2-minute publish and
  results email. The scheduled fallback runs at 8:45 PM Saturday and 8 AM
  Sunday, Pacific.
- **Site.** The Round Robins page has a collapsible panel per day; the
  Saturday panel fills in once the first Saturday is published. The archive
  has a Saturday filter.
- **Tonight page.** Says "today" on Saturday, and until the first Saturday is
  published it expects 20 players with no ratings (see
  [Tonight page and turnout app](turnout-flow.md)).

## The Equalizer

The desk's second event, chosen with the **Round robin | Equalizer** switch:
head starts by rating, RR → Finals or Double Elimination, singles or doubles,
best of 3 or 5. It shares the roster, sidebar, payments and publication; see
[Equalizer operations](equalizer-operations.md).

## Finalizing and reopening

**Finalize RR Results** checks that every match is complete, updates every
player's rating, writes the rating ledger, and locks the session. The button
then reads **Finalized** with a lock. A banner starts a 2-minute countdown;
when it reaches zero the desk asks GitHub to run the "Update Data and Deploy"
workflow, which publishes the session and sends the session email. **Publish
now** in the banner skips the wait (after publishing, a session can no longer
be reopened here). The countdown is stored on the server, so it survives a
reload, and a backup trigger covers a closed tab. If publishing is not
connected (see below) or GitHub refuses the request, the banner says so and the
workflow's own fallback runs (11:45 PM and 8:00 AM Pacific after Mon/Wed nights,
8:45 PM and 8:00 AM after a Saturday) publish the session instead.

**Results email.** When the desk sees the club site list the session, the banner
starts a second 2-minute countdown. At zero (or with **Send now**) the desk
runs the workflow again with `send_email` on, which sends the session summary
email to the distribution list, then reports when that run finishes. Only that
run, and the scheduled fallback runs, send the email; pushes and plain manual
runs never do. The email's group winners and tie-breaker notes come from the
same `standings.js` as the Round Robins page, so ranking or wording changes
reach it automatically (`npm run check:email` enforces this). The distribution
list is the `Subscribers` tab of the private database Sheet, never the
repository. Visitors join with the green **Subscribe** button on the Round
Robins page, which opens a small form served by a separate public Apps Script
app (`subscribe-app/`, deployed with its own `/exec` address and a
`DATABASE_ID` script property). That app can only add one validated,
de-duplicated address; it cannot read the list or reach the desk. A new
address gets a welcome email with the latest results (the pipeline publishes
`data/latest-session-email.json` for this), and every results email ends with
an **Unsubscribe** link to `unsubscribe.html`. The link in a results or welcome
email is personal: it carries a token signed for that one address (valid a
year), so it opens a question page that names the address, and only a click on
**Yes** deletes the row and sends a confirmation email. A link that was altered,
forged, or signed with another secret does nothing, and merely opening it
removes nobody, so mail scanners are harmless. Someone without the email types
their address on `unsubscribe.html` instead: a link valid for 24 hours is emailed
to that address only (the page gives the same answer whether or not the address
is on the list). Links are signed with a `TOKEN_SECRET` script
property. The results job signs its links with the same secret, kept as the
GitHub Actions secret `UNSUBSCRIBE_TOKEN_SECRET`; set both to one long random
value (for example the output of `openssl rand -base64 48`, pasted into both
places and never into chat or a commit). Without the GitHub secret the results
emails fall back to the plain page where the address is typed. The results job
sends one message per subscriber and prints only counts and error codes, never
addresses, because the Actions log is public. The welcome and unsubscribe emails go out through
Apps Script `MailApp` from the account that owns the sign-up project, so after
this project gains the mail permission, open it in the editor and run
`authorizeEmail` once and approve the prompt; until then `/exec` must not be
redeployed. The daily mail quota is shared, and the last few messages are kept
for unsubscribe confirmations. To send a
check email without touching the sent marker, run the
"Send Test Email" workflow from the Actions tab (subject starts with
"[Test]"). Its scope defaults to **sender-only**, one message to the sending
account with a real personal link; choose **everyone** to send to the whole list.

**Connecting publishing (one time).** Create a fine-grained GitHub personal
access token for the `jb-cttc/concordtabletennisclub` repository only, with the
repository permission **Actions: Read and write** (nothing else), and save it
in the Apps Script project under Project Settings, Script properties, as
`CTTC_GITHUB_TOKEN`. Never put it in the repository or a chat. Then run
`checkPublishSetup` from the editor to confirm the token can see the workflow.

GitHub tokens run out on the date chosen when they are made. GitHub names the date on every reply, so
the desk knows it: about once a day the first desk to load asks (one small
request), and from 29 days before the date a bar under the status line says when
the token runs out, with links to GitHub's tokens page and the desk's settings in Google.
If GitHub no longer accepts the token (expired or deleted), the bar is red instead. To renew: make a
new token as above, replace the value of `CTTC_GITHUB_TOKEN`, and click **Check
token** on the bar (or just load the desk again). The bar clears itself once the
new token's date is far enough away, and the reminder starts again before that
one runs out. Check token proves the date and that GitHub accepts the token, not its
**Actions: Read and write** permission: only the next publish shows that.

Clicking the lock asks for confirmation and then **reopens** the session:
every rating change from that session is reversed from the ledger, the ledger
rows are removed, and the session is editable again. Finalize again after the
correction. Reopening is refused when

- the club site already lists the session (use **Correct a result** below
  to fix a score instead),
- publishing has started and the site does not list it yet (the workflow may
  already have read it; reopening then would keep the old version on the site
  and stop every later night from publishing). This lasts until the site lists
  the night, or 30 minutes if the run fails,
- a later session is already finalized (reopen the most recent one first), or
- a player's rating changed after the session was finalized.

The audit log records each reopen with the ratings it reversed.

### Correcting a result after finalizing

For a score entered wrong on a finalized round robin, including one the club
site already shows, click **Correct a result** beside the lock. Choose the
match, set the games each player won (3 to 0, 1 or 2; or 2 to 0 or 1 for a
match cut to best of 3), and click **Review**. The review shows the score,
the winner, and both players' ratings before and after; nothing changes until
**Confirm correction**. Then:

- the night stays finalized; the match is rescored, the night's rating ledger
  is rewritten from the same starting ratings, and the two players' ratings
  move by the difference (no one else's rating depends on that match);
- the correction is recorded in the private `ResultCorrections` tab (who,
  when, the score and ratings before and after) and the AuditLog;
- the desk starts publishing at once, or, if the night's own 2-minute hold is
  still running, that publication carries it. The results email is not sent
  again. Without a GitHub token, the next scheduled run publishes it;
- an open later night (tonight's draft, say) uses the corrected ratings from
  its next save, and the desk always saves before finalizing.

Only the **latest finalized night** can be corrected, so no later night's
ratings ever started from the wrong result. If the next night is already
finalized but not on the club site yet, reopen it with its lock, correct the
earlier result, and finalize the next night again. Once the next night is on
the club site, the earlier night is settled. The publisher
(`scripts/publish-finalized-sessions.js`) enforces the same rule: it accepts a
changed published night only when `ResultCorrections` leads from the revision
the site shows to the revision the Sheet holds, the same players are in the
same groups, and no later night is on the site.

A correction is refused, changing nothing, when the match was a forfeit (not
handled here yet), the night is an Equalizer (not handled here yet), the night
is being published right now (wait a few minutes), a player's rating changed
after the night was finalized, or the score is the one already recorded.

### When finalizing or reopening fails

The button is disabled and the status bar counts the seconds while Google
works, so a slow reply is not a reason to click again. Finalizing writes the
rating ledger first, then the player ratings, and marks the session finalized
last, in one write. If Google stops partway, the desk undoes what it wrote and
says *Nothing was changed*; click **Finalize RR Results** again. If Google
also refuses the undo, the ledger rows stay behind, and the next finalize
repairs that run: each player still at the ledger's `rating_before` or already
at its `rating_after` is put back to `rating_before` (and so is the session's
starting rating), so no rating change is applied twice. It refuses, and names
the player, only when a rating has moved to some third value since. Loading a
session that has such leftover rows shows a warning saying so. If the session
row itself may already read *finalized* when Google stops, the desk leaves the
ratings and ledger in place (a finalized session stays consistent) and asks
you to reload to see which it is. A reopen that stops before the session is
open puts the ratings back; one that stops later is finished by clicking the
lock again. Table rewrites (`replaceSessionRows_`) write the new rows before
clearing the old tail, so an interrupted rewrite never leaves a table empty.

After an error the page asks Google what actually happened: if the session did
finalize (or reopen) and only the reply was lost, it says so instead of
showing an error, and a repeated request with the same revision returns the
result rather than failing.

**Finding the cause later.** Every failed finalize or reopen, including
refusals, adds a `finalize_failed` or `reopen_failed` row to the `AuditLog`
sheet with the message, the step that failed, and whether the undo worked, and
the error on the desk ends with *(Reference XXXXXXXX)*: the first eight
characters of that row's `event_id`. Search the sheet for it. Each finalize
also logs `finalize_started` (with `repairing`, the number of leftover ledger
rows) before writing. Problems the page sees itself (a save Google did not
confirm, a device copy it could not restore, a finalize or reopen whose cause
it could not confirm, a save conflict, a save that found another tab's or
device's newer version and combined with it) are logged as `desk_problem` rows with
the time, session revision, connection state, and browser. Reports made
offline wait on the device and go with the next one.

Each `session_saved` row records `ms` (how long the save took) and `lockMs`
(how much of that was waiting for other desk work, such as payments). If the
desk says Google is slow, those two numbers show whether the save itself or
the queue behind other work was slow. The page waits up to a minute for a
save's reply and never sends a second save while one is still pending. Gmail
is never read while holding the script lock that saves wait on: Zeffy emails are
read first and only the new rows are added under the lock, and Voice
confirmations use the separate document lock.

### The desk log (`CTTC Desk Logs`)

The `CTTC Desk Logs` tab (made the first time the desk logs something) has one
row per key step or problem, readable without opening the Sheet:
**Actions → Desk log → Run workflow** on GitHub (optionally one session date,
or the Reference from a desk error). The report lists problems in the last 7
days, steps that should have followed a finalize and did not (site publish
started and confirmed, results email sent), a finalize that started and never
finished, the last time each key step happened, and the latest lines.

Columns: `at` (UTC), `level`, `what`, `session` (date), `ref`, `detail`.

- **`step`**: every row the desk adds to the `AuditLog` is copied here:
  session created and saved (with revision, player and match counts and
  timings), payments, member and open-play changes, finalize started and
  done, publish scheduled, started and confirmed, results email sent,
  ratings synced, reopen.
- **`error`**: a failed finalize or reopen (`ref` is the same *Reference* the
  desk showed, so the private `AuditLog` row is easy to find), a problem the
  page reported (`page: …`, including any error in the page itself), and a
  publish timer, hourly rating sync or page load that failed with nobody
  watching (`publish_timer_failed`, `rating_sync_failed`, `page_load_failed`).
- **`warn`**: a call to Google that failed or timed out (`page: call failed`,
  with which call). The desk retries these itself; the same failure is
  logged at most every 10 minutes, and a report Google kept but whose reply
  was lost is logged once.

The workflow's logs are public, so this tab never holds a name, email
address, phone number, payment method or member status: players appear only
as a code (`player=P1A2B3C`), and error text has addresses, numbers, quoted
text, player ids and long ids replaced. The full detail stays in the private
`AuditLog`. The tab keeps the latest 2,000 rows.

## Live publication cutover (go-live checklist)

> **The desk is the record.** Finalizing is always available. The club no longer
> uses MS Access.

1. Give the service account (`GOOGLE_SERVICE_ACCOUNT_EMAIL`) Viewer access to
   the round-robin Sheet and enable the Sheets API for its project.
2. In the deploying repository, set `CTTC_LIVE_START_DATE` (first live session,
   strictly after the last Drive report) and the
   `GOOGLE_ROUND_ROBIN_DATABASE_ID` secret.
3. Run `npm run preflight:live` with those settings in a trusted terminal.
   It only reads the Sheet and lists what it would publish.
4. Confirm the club site's ratings match the desk (`ratingSyncStatus` shows
   the last session on the site).
5. **Bring the record archive up to the last Access session** (not required
   to finalize). Until the 9/28 Access matches are added to
   `RecordArchiveEvents`, printed club and year records leave them out, and
   players without a baseline print `--/--`. Run `recordArchiveStatus()` to
   see the current values.
6. After the first live session, verify the archive, winner, scores,
   adjustments, and email against the desk's ledger.

`npm run refresh:data` is the historical Drive importer; do not run it after
cutover.

## Checks

`npm run check:app` (owner desk), `npm run check:ratings`,
`npm run check:standings`, `npm run check:publication`,
`npm run check:disposable`, and `npm run check:data`.

`npm run check:app` includes the whole-desk night checks
(`apps-script/check-night.cjs`): the real `Index.html` and server files run
against an in-memory Sheet with a modelled script lock, on a virtual clock, with
the connection slowed, cut, or losing replies. They check what the volunteer
sees and what the Sheet ends up holding. `npm run check:nights` runs longer
randomized nights. When a night goes wrong at the club, reproduce it there
first: a case that fails before the fix and passes after is the best guard
against the same problem coming back.
