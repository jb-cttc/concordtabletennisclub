# The storyboard (Club Night Guide)

On the site the page is titled **Club Night Guide**; in the repository and to agents it is the storyboard.

A night at the club, step by step: the volunteers who sign up to open and
close, players texting ahead and the Tonight page, coaching lessons, then the
round robin desk from opening to results on the site. Each step has what a
person does and sees, what is going on underneath, what can go wrong and what
to do, and a technical layer: the functions involved, what is read and written,
what must stay true, which tests cover it and which do not, and how to simulate
it.

- **Page:** [`storyboard.html`](../../storyboard.html), on the site at
  <https://concordtabletennisclub.com/storyboard.html> (linked from About).
- **Plain data, for agents:** [`night.json`](night.json). The same content as
  the page, one object per step.

## Using it

**Read one part, not the whole file.** From the repository:

```sh
npm run guide                          # every part, step, moment, app and known issue, by id
npm run guide -- signin-4-join         # one step: the story, what must stay true, the code, its moments
npm run guide -- play-join             # one moment, with what its steps say
npm run guide -- venmo                 # one app: its part in the night, and what passes to and from it
npm run guide -- turnout-app/Prepay.js # the steps that cite a file
npm run guide -- closed                # everything that mentions a word
```

**Before a night, or before calling something "working".** Walk the parts the
change touches. Each step's `tech.invariants` are the things that must stay true
(for example "After print, a group keeps its printed number for the rest of the
night"); `tech.untested` lists the ones no check asserts yet. A passing
`npm test` proves only what a test asserts, so check the untested ones by hand
or with the simulator before reporting a change as working.

**Simulating a step.** `tech.simulate` says how: most steps run in the desk
simulator (`scripts/lib/desk-sim.js`, used by `apps-script/check-*.cjs`), and
anything visual in a real browser against the offline preview
(`PORT=3100 node scripts/desk-preview.js`, made-up back end). Neither touches
Google or the club's data.

**Findings.** Each part ends with what the walk turned up, most severe first,
with how it was confirmed. The scripts that reproduce them are in
[`repro/`](repro/); run one with `node docs/storyboard/repro/<name>.cjs`.
`repro/measure-board.js` measures the Player board in a real browser (see its
first lines). When a finding is fixed, add a test for it, mark the step's
exception handled, remove the finding, and make its repro print `FIXED`.

## Changing it

The content is two files: [`night-club.js`](night-club.js) (volunteers,
texting ahead, coaching, and the map of how the apps connect) and
[`night-desk.js`](night-desk.js) (the round robin night). The page is
[`template.html`](template.html), and the drawings of each screen are
[`pictures.js`](pictures.js) and [`pictures.css`](pictures.css). Colors, font
and icons come from the desk itself (`apps-script/DeskTheme.html`), so a change
to the desk's theme needs a rebuild here too. After editing any of them:

```sh
npm run build:storyboard   # writes storyboard.html and docs/storyboard/night.json
npm run guide -- --stale   # what to read again because of it
npm run check:storyboard   # both are up to date and agree, every cited file exists
```

### Its views, one guide

The steps and the Moments tell the same night, so they are kept from saying
different things ([`scripts/lib/guide-sync.js`](../../scripts/lib/guide-sync.js),
tested by `scripts/check-guide-sync.js`). `npm test` runs all of this, and a
pull request cannot pass while any of it fails.

- **Written once.** A known issue is written on its finding, with the words
  each moment shows (`moments: { 'coaching-saturday': '…' }`). Remove the
  finding when it is fixed and it leaves both views. The links between a step
  and its moments, and between a row of the map and the moment that shows it,
  are worked out at each build.
- **Checked by the build.**
  - Every step has a moment. Every moment has a step, or a known issue saying
    why not. Every app has a part in one, and every row of the map is in one
    (its last item names the two apps it joins).
  - Everything in **bold** is on a screen somewhere in the apps' code, so a
    renamed button fails the build. Use bold only for what a screen says.
  - A clock time, a price or a length of time in a moment is also in one of
    its steps.
  - The gym's tables are where the Player board's table map has them.
- **Read again when either side changes.** [`checked.json`](checked.json) holds
  a fingerprint of what each moment and its steps said, and of the functions
  each step cites, when they were last read together. Change a step and its
  moments are listed; change a moment and it is listed; change what a cited
  function does (not its comments or spacing) and its steps are listed:

  ```sh
  npm run guide -- --stale                              # what to read again, and why
  npm run guide -- play-ahead                           # the moment beside its steps
  npm run guide -- --confirm play-ahead text-1-prepay   # read, and true
  ```

  Confirm only what you have read: it is the one part a machine cannot check.
  Never edit `checked.json` by hand.

**Moments** (`storyboard.html#gym`) shows the same night over three pictures of
the gym that never change: a round robin at 7:30, set up and pack up, and a
coaching and open play night. Each time button lights and frames one part of the picture and
says how it is prepared, run or reported, with links to the steps.

- [`moments.js`](moments.js): the words, and what each time lights, frames and
  points at. The build fails if a time names a step, a thing or a place that
  does not exist, so removing or renaming a step means fixing its moment.
- [`apps.js`](apps.js): every app, page and service, and what the pictures leave
  out and why. A time's `flow` says how they hand over to one another, and **Follow an
  app** walks through every time one of them has a part in. The build fails when a step has no time, an app no
  part, or a new page or Apps Script project is not listed.
- What happens away from the club (a text, a booking, the WhatsApp group) is an
  `away` in the time: that person is on their phone in the space above the
  projector wall, and a ghost at their place in the gym. Speech bubbles in the
  gym are only for things people say there.
- [`gym.js`](gym.js): draws the gym from the Player board's table map (`FLOOR`
  in `apps-script/PlayerBoard.html`). If the club's floor changes there, the
  build fails until it changes here too.
- [`moments-view.js`](moments-view.js) and [`moments.css`](moments.css): the
  camera, the light and the callouts.
- **The pictures hold still.** Anything that moves inside one makes the browser
  draw the whole gym again for every frame, which froze the page on ordinary
  computers in December 2026. What moves (the balls, the beads on the dotted
  lines) is a small piece of its own over the picture, moved by `transform`
  only; the check fails if a drawing or its CSS animates without end. The
  steps stay laid out, and skipped, while another view is open
  (`content-visibility` in `moments.css`).

**Exploded view** (`storyboard.html#gym-exploded`) shows everything at once: the
three pictures, and every app pulled out of them as a part made of its real
source files, one tower a file, with a line to where it lands in the gym.
The bigger a part, the more it is used; under its name is a number from the club's
own logs, and an amber ring marks something nobody records yet. **Follow one text**
(`#gym-exploded-walk`, or `#gym-exploded-walk-tie` for one scene) is one made-up player's
whole night in short moving scenes, from the text to the results email. Picking a part shows what was counted, what it does in each picture, its longest files and the
apps it works with; `#gym-exploded-mail` opens on one.

- [`journey.js`](journey.js) holds the scenes of Follow one text: the words, the steps and
  apps behind each, and how it is drawn (once for a wide page, once for a phone).
  [`journey-view.js`](journey-view.js) plays them. `check-guide-sync.js` puts the group's
  matches through `standings.js` and `rating-engine.js`, compares the messages and the wall's
  words with the apps', and fails if a made-up name is a real player's. When a step a scene
  tells changes, `npm run guide -- --stale` lists it as `walk-<scene>`.
- Its logo show is `assets/logo-show-short.mp4`, a small copy of the film:
  `node scripts/film-logo-show.js --short` makes it again.
- Nothing in it is written twice: what an app does and works with comes from the
  Moments and the map, and [`guide-code.js`](../../scripts/lib/guide-code.js)
  finds and measures the files at each build.
- In [`apps.js`](apps.js), `at` is where an app's lines end and `code` is which
  files are its own. A new file goes to the app that owns its folder without
  being listed. The build fails when an app has no place or no code, or points
  into a picture where no time gives it a part.
- `check:storyboard` asks for a new build when a file is added, removed or
  changes length by more than a fifth, not at every edit.
- **The numbers are counted, never typed, and keep themselves up to date.** The
  *Update Data and Deploy* workflow runs `npm run build:activity`
  ([`build-activity.js`](../../scripts/build-activity.js)) after every published
  night: it reads the desk Sheet and the apps (read only) and writes
  [`data/activity.json`](../../data/activity.json), one value a week and a month
  for each measure. The page reads that file when it opens, so new numbers need no
  build. A week once counted stays in the file after its source has dropped the
  rows. The file is public: totals, typical times and dates only, which the check
  enforces.
- **Weeks and months, never totals to date.** [`usage.js`](usage.js) names each
  measure, says which app it belongs to, and works out the recent value (the last 4
  whole weeks), the change against the 4 before, and *Idle for 3 weeks* when a tool
  is no longer used. To follow something new, log it, count it in
  `build-activity.js` and name it in `usage.js`; the build fails when one is
  missing. A measure with nothing counted yet shows in amber until its first week.
- **Mondays and Wednesdays never mix with Fridays and Saturdays.** The file also
  keeps each club night on its own (`nights` and `night`), and `usage.js` adds them
  up by day of the week: a measure ending in `MW`, `FS` or a day's number (`6` is
  Saturday). Only different people cannot be added up, so `build-activity.js` counts
  those for each. *Who came* stacks round robin, open play and coaching for each day,
  or for the whole week. A coaching student who also plays that night counts in both
  (it happened once in the first three months).
- **An empty list is not an empty gym.** A night the desk was not used is `null`,
  never 0. Friday open play has never been signed in at the desk (December 2026), so
  Fridays show lessons only and the page says so. Signing players in with **Open** on
  a Friday makes them, and the right words, appear by themselves.
- **Coaching counts lessons on the day they are held**, from the coaching app's
  `?counts` address (totals only): confirmed, and not cancelled.
- [`trends.js`](trends.js) and [`trends.css`](trends.css) draw the charts, in each
  part's panel and all together at `#gym-exploded-trends`. Blue is the round robin and
  any plain count, green open play, orange coaching, everywhere.
- [`exploded.js`](exploded.js) and [`exploded.css`](exploded.css) draw it. On a
  wide page `ROWS` says where each part stands; keep the lanes clear so no line
  runs through a name. Narrow pages number the parts instead.

File references are `path:line` and link to that line at `meta.commit` in
`night-desk.js`, so they stay right as the code moves on. After committing a
code change, `npm run build:storyboard -- --advance` moves every reference to
the new commit through git's diff and lists those whose lines changed: re-read
each in the code and fix the step by hand. The check also confirms each entry
point's name is on its cited line.

The full procedure (finding the steps a change touches, invariants and tests,
adding a part for a new app, the life of a finding) is the
[CTTC storyboard skill](../../.github/skills/cttc-storyboard/SKILL.md).

**Keep it public-safe.** The page is on the public site. Use made-up names only
(Ana Reyes, Ben Okafor, Coach Lee …), never a member's name, email, phone,
payment, Sheet id, script id, token or private link. Describe a data fix as a
desk control (see AGENTS.md, *Never edit the Sheets by hand*).
