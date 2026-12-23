# Concord Table Tennis Club

Website and round-robin tools for the Concord Table Tennis Club (CTTC):
the public site at [concordtabletennisclub.com](https://concordtabletennisclub.com)
and the owner-only Google desk used to run Monday and Wednesday round robins
(and, from October 31, 2026, a weekly Saturday afternoon pilot).

> [!IMPORTANT]
> **Hand-off in progress.** This project is moving from
> [Latkecrszy/concordtabletennisclub](https://github.com/Latkecrszy/concordtabletennisclub)
> (built by Seth) to this repository. Until the hand-off is complete:
>
> - **The site is now served from this repository.** `concordtabletennisclub.com`
>   is its GitHub Pages custom domain (HTTPS enforced) and its workflow is
>   enabled (`CTTC_DEPLOY_ENABLED=true`). Only one repository may publish and
>   email, so Seth's workflow must be off (see [Going live](#going-live)).
> - **The desk is the record from 2026-09-30.** The site, the session email,
>   and all rating changes come from sessions finalized in the desk. MS Access
>   is still entered in parallel and only used to double-check the desk
>   ([parallel operations](docs/parallel-operations.md)).

## What's in here

| Path | What it is |
| --- | --- |
| `*.html`, `style.css`, `standings.js`, `rating-engine.js` | Public static site (GitHub Pages). No build step. |
| `data/` | Published JSON: sessions, players, ratings. Updated by automation. |
| `scripts/` | Data import, publishing, email, and check scripts. |
| `apps-script/` | Owner desk (Google Apps Script): roster, groups, promotions, scoring, printing, payments, Voice signups, and the daily cash flow page (`?view=cash`, framed by `cash.html`). |
| `docs/round-robin-operations.md` | How the desk and site fit together, rating rules, and the go-live checklist. |
| `docs/equalizer-operations.md`, `equalizer.js` and friends | The Equalizer: the desk's second event (head starts by rating, RR → Finals or Double Elimination, singles or doubles), how to run it and fix things. Plan: [issue #104](https://github.com/jb-cttc/concordtabletennisclub/issues/104). |
| `coaching-app/`, `docs/coaching-flow.md` | Public coaching booking app (its own Apps Script project), and the guide to which step a booking is at and where it can get stuck. |
| `apps-script/CoachAdmin.js`, `CoachAdminPage.html`, `coach-admin.html` | Coach Admin: the club's page for the coaches' setup checklist (the green ✓ on the coaching page) and the one place a coach's mobile number is set, after Review and Confirm, inside the owner-only desk (`?view=coaches`); see [coaching flow, section 5](docs/coaching-flow.md#the-setup-checklist-the-green--and-coach-admin). |
| `apps-script/VolunteerAdmin.js`, `VolunteerAdminPage.html`, `volunteer-admin.html` | Volunteer Admin: the club's page for the volunteer schedule (every name, add, move and remove people, one email per person on Submit) and training, inside the owner-only desk (`?view=volunteers`); see [staffing flow, section 12](docs/staffing-flow.md#12-volunteer-admin-the-clubs-page). |
| `staffing-app/`, `docs/staffing-flow.md` | Public volunteer sign-ups to open and close the club (its own Apps Script project, shown on the home page in place of the closures calendar), and the guide to setting it up, importing the existing open/close list, and where a sign-up can get stuck. |
| `tonight.html`, `turnout.js`, `tonight-launch.js`, `turnout-app/`, `docs/turnout-flow.md` | The Tonight page: who to expect at the next round robin by rating, drawn as a gym floor; the forecast it shares with the public turnout app (its own Apps Script project), which counts desk sign-ins and today's Voice texts without ever returning names; and the guide to setting it up. |
| `text.html`, `assets/text.webmanifest`, `assets/icons/text-*.png`, `scripts/make-text-icons.py`, `navtoggle.js` | Text CTTC: a second Home Screen icon beside CTTC's. The header's Add to Home Screen button asks which icon; this one opens Messages with "I'll join CTTC's RR today" filled in (or shows one big button, if the phone wants a tap). Its icon is drawn by `python3 scripts/make-text-icons.py [A|B|C]`. |
| `meeting-mailer/`, `scripts/meeting-draft-email.js`, `scripts/club-email.js` | The draft notes email after an executive committee meeting: the script reads the meeting and sends the secretary a `[DRAFT NOTES]` summary through the mailer (its own Apps Script project, club account only). The same mailer sends short `[CTTC]` club messages the owner asks for (`npm run club:email`). Every email is copied to the club account. |
| `meeting-app/`, `meeting.html`, `docs/meeting-app.md` | The executive committee's meeting app (its own Apps Script project, club account only, opened from the Membership page's locked **Executive Committee Meeting** button): agenda, check-in from the player directory, follow-ups with owners, minutes, and a ping pong themed projector board that follows the controls. |
| `docs/parallel-operations.md` | Running Access and the desk side by side: the admin-only comparison and every expected difference. |
| `apps-script/CloverPayments.js`, `docs/clover-payments.md` | Clover card payments: the desk reads the club's Clover payments and marks the player Credit ✓, with a sidebar list of the few it cannot match and the `?view=clover` page for checking every night and saving cards learned from the records. |
| `apps-script/VenmoPayments.js`, `docs/venmo-payments.md` | Venmo payments: the mail reader records Venmo's emails to the club account, and the desk matches them with the Clover rules and marks the player Venmo ✓, showing the payer's note for the few it cannot match. |

Keeping the public site light and consistent:

- The site deploy publishes the data files without spaces (`scripts/compact-site-data.js`), and the home page reads the
  newest round robin from its own small file, `data/latest-round-robin.json` (`scripts/build-latest-results.js`).
- After a `style.css` change visitors must see at once, raise `STYLE_VERSION` in `scripts/sync-nav.js` and run
  `npm run sync:nav`. Size new photos to about 640 pixels wide; `npm run check:site` stops any over 150 KB.

## Request an app or website change

The long-term home for the club's website and Google desk code is
[jb-cttc/concordtabletennisclub](https://github.com/jb-cttc/concordtabletennisclub).
Keeping code there lets the club review changes, test them, and recover an
earlier version. You do not need to know how to code to suggest an improvement.

1. Open [New issue](https://github.com/jb-cttc/concordtabletennisclub/issues/new)
      and sign in to GitHub (or create a free account).
2. Describe what you were doing, what happened, and what you would like instead.
      Screenshots can help, but do **not** post private member, contact, or payment
      information: this repository and its issues are public.
3. A maintainer will discuss the request, make a branch, check the changes,
      and submit a pull request for review. You do not need to edit the Google
      script or open a pull request yourself.

Merging code on GitHub does not update the Google desk: a maintainer tests
the script and deploys a numbered Google version separately.

## Agentic Development Context & Tips

New to all this? The Claude Code starter seed
([Markdown](docs/claude-code-starter-seed.md) for Claude,
[HTML](docs/claude-code-starter-seed.html) to read; same content) is a
tutorial to give to Claude in your own app. It walks you through contributing
to this repository or setting up your own, linked to Claude the way ours is.
`npm run check:starter-seed` keeps the two files matching.

Agents and people work from the same source: this GitHub repository. The
tools have different jobs, and knowing which one changes *code* versus *live
data* prevents surprises:

| Tool | Use it for | What it does not do |
| --- | --- | --- |
| Git and GitHub | Branches, issue discussions, pull requests, review, and a recoverable code history. | Merging a PR does not deploy the Google desk. |
| Local editor and Node.js checks | Edit `apps-script/` and site files, run `npm test`, and preview the website with `npm start`. | A local preview does not change either live app. |
| [clasp](https://github.com/google/clasp) | Push local Apps Script files to the Google project's latest code for testing at `/dev`; after approval, version and redeploy the live `/exec` app. | A push alone does not release a new live version; Google editor changes do not automatically flow back to GitHub. |
| Browser (manually or with an agent) | Inspect the real desk and site, check a release, and enter session data through the app's existing controls. | Browser automation is not the normal way to write or deploy source code. Saving a roster changes the private Google Sheet, not Git history. |

For effective agent-assisted changes:

1. Give the agent a specific behavior to improve and a way to tell whether it
      worked. Include the page or workflow and whether you mean the website,
      Google desk, or private Sheet. Ask it to check the owning code and nearby
      tests before editing, then keep the change focused.
2. Work on a branch, run `npm run test:changed`, and review the diff in a PR. Test visible
      changes in a browser as well; passing code checks cannot show whether a
      tutorial is clear or a screen is crowded. See [Contributing](#contributing).
3. Keep private names, contact details, payments, credentials, and Sheet
      exports out of public issues, prompts shared with collaborators, test
      fixtures, and commits. Use synthetic examples when describing a bug.
4. Distinguish a code release from a live-data edit. Before an agent changes
      a real session, have it inspect what is already saved and verify the result
      afterward. Never use **Finalize RR Results** as a test action.
5. Have a maintainer release only approved source: check the merged commit at
      `/dev`, create an Apps Script version, redeploy the existing `/exec` URL,
      and verify it there. Note the Git commit and Apps Script version in the
      release record. See [Deploying the desk](#deploying-the-desk) and
      [round-robin operations](docs/round-robin-operations.md).

### Prototype at `/dev`, release at `/exec`

For a UI change, a maintainer can approve **preview pushes** from a feature
branch with clasp for the duration of its development. Check Google HEAD for
other editors' changes and run the plan's checks (`npm run test:changed`) before each push. The push updates
the script's latest code, which
project editors can open at the existing `/dev` URL. The agent and organizer
can try the real Google-hosted page, compare it with the requested behavior,
and iterate before the PR is approved. This is how we can prototype quickly
without editing source through the browser. A preview push is not a release:
the versioned `/exec` deployment remains on its previous code.

`/dev` is not an isolated test database. It still runs against the club's
Google Sheet and services, so use read-only checks or disposable test data;
do not finalize ratings, change real payments, or overwrite a real session
while previewing. A preview push also changes the shared project's latest
code for other editors, so coordinate it and do not push without the owner's
go-ahead. Once the PR is approved and merged, push the **merged commit** again,
verify `/dev`, create a numbered version, redeploy `/exec`, and check the live
page. A GitHub merge by itself never updates either Google URL.
Use the [CTTC dev preview skill](.github/skills/cttc-dev-preview/SKILL.md)
for the full branch preview and release sequence.

The shared club Google login can still edit scripts directly. These are
collaboration practices, not a technical access restriction; if someone makes
an urgent editor-side fix, bring it back into Git for review before the next
release.

## How results, ratings, and email work

**Ratings today:** MS Access session reports are the authority until cutover.
The importer reads those reports from Google Drive, records each player's
reported before/after rating in `data/session-details-*.json`, and derives
the latest rating and history in `data/players.json`. GitHub Pages serves
that JSON to the leaderboard and archive. The Google desk copies the public
ratings into the private round-robin Sheet's `Players.current_rating` when it
loads (and via an hourly trigger if enabled). The saved September 23 roster,
for example, did not recalculate or publish ratings.

**Printed match records:** The private Sheet's `RecordArchive` stores verified
Access Player win/loss baselines through September 21, 2026; dated
`RecordArchiveEvents` add the non-forfeit September 23 Access results.
Subsequent *finalized* desk matches contribute only after that cutoff. Print
sheets show records before the selected session. Cutover remains blocked while
26 operational player IDs still lack verified archive baselines. See
[record archive operations](docs/round-robin-operations.md#club-and-year-records).

**Since 2026-09-30:** The desk's `RatingEngine.js` uses both players' ratings at
the start of the session to award points per match (forfeits award zero). On
finalization, `SessionService.js` updates `Players.current_rating` and records
the changes in `RatingLedger`. The lock button on a finalized session reopens
it and reverses those changes until the site publishes it. GitHub Actions
reads *finalized*
Sheet sessions, checks them against the matching `rating-engine.js` rule, and
publishes public JSON through GitHub Pages. A saved draft alone is never
published. See [round-robin operations](docs/round-robin-operations.md#ratings).

**Connection-loss trial:** Open the desk and load the session online before
going to the club. Roster, group, and score edits are saved to Google Sheets
automatically a moment after each change, and also kept in that browser's
device storage until Google confirms them. While everything works there is no
notice, and a single save that fails and then goes through on its own retry
stays quiet too. If Google still cannot be reached the yellow notice says the
draft is kept on the device; the desk then checks what Google holds before
sending again (a write that did arrive is not repeated, and a version made
elsewhere is never overwritten), retries on its own for a few minutes, and
sends as soon as the connection returns. After repeated failures it stops and asks you to
click **Save to Sheets**. **Save on device** (under **⋯**, beside Finalize) still confirms a local copy even
if Wi-Fi appears connected but Google is unreachable. Payments, Clover matches,
Open Play, membership badges and Voice confirmations use a separate queue that also syncs
by itself. The yellow notice distinguishes a device copy from a
confirmed Google Sheets save. Round-robin sheets can be previewed and printed
offline, but club/year record figures show `--/--` when Google cannot supply
them; the match schedule, names, and ratings remain. The logo may not load
offline unless the browser has cached it. If a tab is reloaded, reconnect
first. A device copy that matches what Google already holds is dropped
quietly, and edits Google never confirmed (the tab closed mid-save) are put
back on top of Google's version by themselves.

**More than one tab or device:** the desk combines changes match by match. Each
device remembers what Google held when it last synced, so when another tab or
device has saved in between, results entered on different matches are all
kept and nothing needs choosing. A device with nothing waiting to be saved
checks Google every minute and shows the other device's scores and players.
Only when the same match was recorded two different ways (or both rearranged
the groups) does the desk stop and ask: the notice compares the two (players,
scored matches, and how many results, group placements or promotions differ)
and pauses Finalize until you choose **Use this device's copy** (it replaces
the Sheet's version) or **Keep Google's version**; **Download copy** saves it
for review first. A finalized session is never replaced by a device copy.
Within one browser only the newest desk tab works: an older tab covers itself
with *The desk is open in another tab* and **Use this tab instead**, because
tabs share the device copy and would otherwise overwrite each other. Use a trusted club device, avoid private
browsing or clearing site data, and discard device copies when no longer
needed. Player creation and finalization still require internet. Opening the
desk from scratch while offline is unsupported.

**Session email:** The scheduled workflow refreshes published results, then
`scripts/build-session-email.js` makes the summary from `data/*.json` and
`scripts/send-session-email.js` sends it by Gmail SMTP using a GitHub Actions
secret. Each subscriber gets their own message, so the Unsubscribe link in it carries a signed token for that address; a sent-date marker prevents repeat sends for
the same session. The recipients are the `Subscribers` tab of the private
database Sheet (column A, one address per row); visitors add themselves with
the green **Subscribe** button on the Round Robins page, served by the
separate public app in `subscribe-app/`. The "Send Test Email" workflow sends
to the sending account only (or the whole list if you choose "everyone") with a "[Test]" subject and without advancing the
sent-date marker. The roster, membership status, and subscriber list are
separate: joining a round robin does not subscribe someone to email.

To remove a recipient, a subscriber uses the **Unsubscribe** link at the
bottom of their results email. It opens `unsubscribe.html` with their address
already known (the link is signed, so it cannot be changed or forged), asks
"Unsubscribe?", and a click on **Yes** removes the address and sends a
confirmation. Anyone without the email can still type their address there and
we email a 24-hour link to that address only.
New subscribers get a welcome email that includes the most recent results
(`data/latest-session-email.json`, built by the data workflow). A maintainer
can still delete a row in the private `Subscribers` tab. Never put
addresses in an issue, commit, or the published `data/` directory.

**Email list and club updates:** subscribing also signs people up for the
executive committee's occasional updates, which the club sends by hand from its
Gmail. The **Email list** lock button on the Membership page opens
`email-list.html`, which frames the released desk with `?view=subscribers`
(`apps-script/EmailList.js`), so it opens only for the club's Google account.
The page is read-only: it shows the current list with **Copy all for Bcc**, a
ready-made unsubscribe line to end each update with, and how much of the
club's daily Gmail allowance an update uses ([Google limits](docs/google-limits.md)).
Copy it fresh for each update, so people who unsubscribed are left out.

## Backlog and roadmap

Use [GitHub Issues](https://github.com/jb-cttc/concordtabletennisclub/issues)
in `jb-cttc` for feature requests and bugs. Describe the problem and desired
outcome without private records; a maintainer can label issues and group
larger work into milestones or a GitHub Project if the backlog grows.

Tracked in [issue #2](https://github.com/jb-cttc/concordtabletennisclub/issues/2):
replace the manually maintained 2026 membership document with a private,
easier-to-use member/visitor registry and a clearer, access-limited history
of membership dues and per-session payments. The desk already keeps
`MemberStatus`, `MembershipDues`, and `SessionPayments` in a private Sheet,
but those are not a unified membership-management workflow. Any proposal
should cover reconciliation with the existing document, who may edit records,
and how payment corrections are audited. Track *requirements* in a public
issue; keep actual names, transactions, and documents in Google, not GitHub.

## Run it locally

You need [Node.js 24](https://nodejs.org/) and Git.

```sh
git clone https://github.com/<you>/concordtabletennisclub.git
cd concordtabletennisclub
npm install
npm start
```

Open <http://localhost:3000>. The server serves the files in this folder, so
edits to HTML, CSS, or JS show up on reload. Set `PORT` to use another port.

The **Organize** button on the Round Robins page opens the Google desk. The
desk only opens for the club's Google account; collaborators can review and
change its code in `apps-script/`, but a maintainer deploys it (see below).

Before opening a pull request, run the checks your change needs:

```sh
npm run test:plan      # what you touched, what it shares with other apps, the storyboard steps, and the checks
npm run test:changed   # runs those checks
```

GitHub runs the whole suite (`npm test`) on every pull request, so you only
need it yourself when the plan says *full*. See *Size the checks to the
change* in [AGENTS.md](AGENTS.md).

`npm test` runs the desk, rating, standings, and publication checks. None of
them touch the network or change tracked files. The desk checks include
`apps-script/check-night.cjs`, which runs the real desk page and server code
against a simulated Google on a virtual clock (`scripts/lib/desk-sim.js`) and
plays out club-night trouble: slow or lost replies, Wi-Fi drops, a tab closed
mid-save, a second tab or device, slow Gmail. `npm run check:nights` plays
longer randomized nights with those faults mixed (about a minute each; pass a
first seed and a count to choose them).

## Contributing

All changes go through pull requests. Nobody pushes directly to `main`.

1. **Get a copy.**
   Collaborators with write access: create a branch in this repo.
   Everyone else: fork this repo on GitHub and clone your fork.
2. **Branch from the latest `main`** with a short descriptive name, e.g.
   `fix/leaderboard-sort` or `feat/print-scorecards`.
   ```sh
   git switch main && git pull
   git switch -c fix/leaderboard-sort
   ```
3. **Make a focused change** and run `npm run test:changed`. Check pages you touched in
   the browser at <http://localhost:3000>.
4. **Commit** with a clear message, ideally in
   [Conventional Commits](https://www.conventionalcommits.org/) style
   (`fix: ...`, `feat: ...`, `docs: ...`).
5. **Push and open a pull request** against `main`. Describe what changed, why,
   and how you tested it. Add screenshots for visual changes.
6. **Wait for review.** A maintainer reviews, merges, and deploys.

Please don't:

- Commit changes to `data/` or `.cache/` unless the PR is about data. Those
  files are regenerated by automation; `npm run refresh:data` rewrites them.
- Commit secrets, passwords, service-account keys, or members' contact or
  payment details. Configuration lives in GitHub secrets and the desk's
  Google Sheet, never in the repo.
- Rename or delete the `CNAME` file; it controls the domain.

## Deploying the desk (maintainers)

The desk is a Google Apps Script project bound to the club's round-robin
Google Sheet. With [clasp](https://github.com/google/clasp) signed in to the
club account:

```sh
cd apps-script
npx --no-install @google/clasp push   # updates the test (/dev) version
# test at the /dev URL, then, from the merged main, release to the live link:
cd .. && npm run desk:release          # add -- --check to only check
```

`desk:release` refuses unless the checkout is `origin/main` with no local changes in `apps-script/` and Google's
`/dev` code matches it. It creates the version, redeploys the deployment `desk.html` frames, and asks Google that the
live deployment is on the new version.

See [round-robin operations](docs/round-robin-operations.md) for details.

**Claude Code cloud sessions:** `.claude/hooks/session-start.sh` installs packages and clasp. If the cloud
environment's variables include `CLASPRC_B64` (the base64 of a signed-in `~/.clasprc.json`), it also writes that
file with private permissions, so the session can push to `/dev` without signing in again. The same sign-in opens
the Google-hosted desk: `npm run desk:google -- [--exec] [--date YYYY-MM-DD] [--selector CSS] --out <dir>` loads
`/dev` (or `/exec`) in headless Chromium without clicking anything and saves screenshots, so an agent can see what
it pushed. Those screenshots show real member data; keep them outside the repository. Keep the sign-in in
the environment's settings only, never in this public repository. It stays valid until it is removed under the
club account's Google Account → Security → third-party access; after that, sign in again with
`clasp login --no-localhost` and update the variable. The hook then prints what the session can reach (the desk,
the private Sheet through the read-only service account, clasp, read-only Google APIs); the same list, with the
commands, is in [AGENTS.md](AGENTS.md#what-this-session-can-access).

**Daily cash flow:** `cash.html` (served at `/cash`, linked from the Membership page) frames the same released desk
`/exec` address with `?view=cash`, so like the desk it opens only for the club's Google account. It totals each club day
from the round robin roster, Open Play, `SessionPayments`, Zeffy passes and member status (Junior $5, Member $10,
Visitor $15, $10 on a first visit, Zeffy $0; $5 for everyone and $0 for a free volunteer on the Friday and Saturday special nights; `apps-script/NightFees.js`) and keeps the money collector's count in the private `CashCounts` tab. It goes live with the
next desk release; until then the button opens a page `/exec` does not know.

**Volunteer signups:** `staffing-app/` is a separate Apps Script project, like `coaching-app/`. To set it up, follow
[the staffing guide](docs/staffing-flow.md): create the project with clasp, set its script properties, run `setup()`,
deploy it, then set `APP_URL` in `index.html` so the home page's **Volunteer signups** button appears.

**Executive committee meetings:** `meeting-app/` is a separate Apps Script project, released like the desk (push to `/dev`, then version and deploy only merged code); after its first release, set `APP_URL` in `meeting.html`. See [the meeting app guide](docs/meeting-app.md).

**Mode pill:** the desk header shows `/dev` or `/exec` beside the session date as a plain label.

**Desk page on the club site:** `desk.html` (served at `/desk`) shows the live desk inside a frame, which
hides the blue "created by a Google Apps Script user" banner that Google adds to a web app opened
directly. Users open `/desk` on the club site; `?date=YYYY-MM-DD` opens a given session. It frames the
released `/exec` address, never `/dev`: a released deployment frames fine, but Google refuses to
frame `/dev` ("You need access", tested in the VS Code browser), so `/dev` keeps its banner. To
allow framing, `doGet` uses `ALLOWALL`, which would let any website frame your signed-in desk, so the
desk covers itself unless it is opened directly or framed by `https://concordtabletennisclub.com`
(or `localhost`, for testing). If the desk moves to another address, update that list in
`apps-script/Index.html`. Google will not show its sign-in page inside a frame, so a computer that is
not signed in to the club's account (or a browser that blocks third-party cookies: Safari, Firefox, private
windows) gets a blank frame. The framed desk tells `desk.html` it opened (a `postMessage` to the club
site); if it has not within 10 seconds, the page covers the frame with a sign-in card whose button opens
the desk directly, where Google shows its sign-in page and then the desk. The
frame works only after `/exec` is redeployed with this code; until then `/exec` refuses framing.

**Which tab is which:** the desk code always runs on Google, never on localhost, and `/dev` and
`/exec` both use the same real Sheet. `/dev` is whatever was last pushed from the working branch;
`/exec` changes only when a merged version is released. Keep two plain tabs open. The `/dev` tab is
titled "DEV - CTTC Desk", has an amber strip across the header and an amber `/dev` pill; the `/exec`
tab is titled "LIVE - CTTC Desk" with a green `/exec` pill.

**Forfeits:** a match records who forfeited in the private Sheet's `Matches.forfeited_by`
column: a player id (the other player wins, no score needed) or `both` (never played: no
winner, games or points). Following the USATT Tournament Guide, a forfeit win counts as a
win and a loss in the group standings; it carries no games and, as in the club's Access
records, moves no rating points and is left out of club/year records. The desk requires
any score entered to agree with the forfeiter and, at finalization, requires the forfeiter
to be named. The first desk save after this release adds the column to an existing
`Matches` sheet (header only, nothing reordered or overwritten); a sheet with any other
header is left untouched and the save stops. Publication still reads a `Matches` sheet
that has not been upgraded yet.

## Session data

Until go-live, the scheduled workflow (after each Monday and Wednesday
session, 11:45 PM Pacific with an 8 AM fallback; 8:45 PM after a Saturday) reads the club's Google
Drive session reports, rebuilds `data/`, deploys the site, and emails
subscribers. `npm run refresh:data` does the same import locally.

After go-live it publishes finalized desk sessions from the Google Sheet
instead (`npm run publish:finalized`). Session-list updates reject missing
existing dates by default; set `CTTC_ALLOW_SESSION_REMOVALS=true` only when
intentionally removing sessions.

## Going live

These steps finish the hand-off. Details are in the
[go-live checklist](docs/round-robin-operations.md#live-publication-cutover-go-live-checklist).
Track the single-sender email, subscriber, and credential transfer in
[handoff issue #4](https://github.com/jb-cttc/concordtabletennisclub/issues/4).

- [x] Domain: `concordtabletennisclub.com` is this repository's Pages custom
      domain, the DNS check passes, and HTTPS is enforced (2026-09-30).
- [x] Secrets and switch (2026-09-30): the Google service account, Gmail,
      subscriber Sheet access secrets are set, and
      `CTTC_DEPLOY_ENABLED` is `true`. The workflow runs only where this
      variable is set, so it never runs in forks.
      The first run here deployed the site successfully.
- [x] Publishing from the desk (2026-09-30): the
      `GOOGLE_ROUND_ROBIN_DATABASE_ID` secret is set, the service account has
      Viewer access to the round-robin Sheet, and `CTTC_LIVE_START_DATE` is
      `2026-09-30`. Still to do: run the workflow once to confirm it can read
      the Sheet.
- [ ] Confirm Seth's scheduled and manual workflow is disabled so only one
      repository deploys and emails. Reconcile
      `.cache/last-emailed-session.json` with the last email actually sent,
      and test with the "Send Test Email" workflow before any real send.
      The `TEST_EMAIL_OVERRIDE` secret is no longer used and can be deleted.
- [ ] **Parallel operations:** keep entering results in MS Access and review
      every session with `npm run compare:parallel` until the comparison has
      been clean for the period you agree on
      ([guide](docs/parallel-operations.md)). Stop Access entry only after that.
- [ ] **Bring the record archive up to 9/28** (printed records only; not
      required to finalize).
- [x] The desk's go-live switch is removed: **Finalize RR Results** is always
      available, and the lock button reopens a finalized session until the
      site publishes it.
- [x] Remove the hard-coded `Latkecrszy/concordtabletennisclub` exception from
      `.github/workflows/update-data.yml`.

## Credits

The original site, session archive, leaderboard, and email system were
built by Seth ([@Latkecrszy](https://github.com/Latkecrszy)).
