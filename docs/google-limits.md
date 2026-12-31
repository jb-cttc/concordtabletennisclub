# Google limits and scheduled jobs

Every club app runs as the one club Google account (a free gmail.com account), so
**all of them share one set of daily Google limits**. A limit that runs out stops
every app at once, not just the one that used it up. In October 2026 the Gmail
allowance ran out on round robin nights because four apps each searched the same
texts every minute; each app looked cheap on its own.

Before adding or changing anything that runs on a timer, reads Gmail, sends email,
or calls the web, check the budget below for **all** the apps together, and update
this page in the same pull request.

Limits from [Google's quota page](https://developers.google.com/apps-script/guides/services/quotas)
(free account, per day unless noted):

| Limit | Allowance | What uses it | Guard | Where to see it |
| --- | --- | --- | --- | --- |
| **Timer run time** | 90 minutes a day, every app's timers together | Each timer run, even one that finds nothing to do, including the run's own timer calls (each is slow). Page calls (`google.script.run`, web requests, the desk's wakes of coaching and staffing) do not count. | Timers wake only when work is due (below), and a quiet run changes no timer. Each run is measured; past 45 minutes the desk log warns (`trigger_time_high`), past 60 the desk reads mail a third as often for the rest of the day. | `JobRuntime` tab in the desk Sheet; desk log `job_runtime_day` |
| **Gmail reads** | 20,000 calls | The desk's mail reader (Voice texts, Zeffy and Venmo emails, in one search); replies to texts; coaching and staffing emailed YES/NO answers | One reader for every app, reading only new mail; a quiet read is one call. Past 6,000 calls it reads at most every 5 minutes and the desk log warns (`gmail_reads_high`). | `MailReader` tab (`gmail_calls`); desk log `mail_reader_day` |
| **Email recipients** (`MailApp`) | 100 | Coaching and staffing emails, club alerts; the owner's daily summary (1 a day, sent by coaching, with the volunteer app's part in it). A volunteer email listing everything waiting is likewise the same email with more in it. A coaching email that lists everything waiting for a student's YES is the same email as before with more in it, so it adds none, and one YES to it can save the separate replies and their follow-ups. The desk's mail job also copies, once an hour, who holds a Zeffy pass on the special nights ahead to the hidden `FreeNightPasses` tab (from the Zeffy tabs it already keeps; it writes only when the list changed); the volunteer app reads it at most every 10 minutes. No Gmail, email or web call. Volunteer Admin (the desk's `?view=volunteers`) sends one email per person whose shifts the club changed (added, moved or removed) in a submission, and refuses a submission that would leave fewer than the reserve (`MIN_QUOTA`) for the day. The Friday and Saturday special (November to December 2026) adds at most one *Good news: you play free* email per volunteer who moves up into a free spot after someone ahead drops or never confirms (a few a week at most); the confirmation and reminder emails say who plays free inside the email they already send. A new coaching request (November 2026) sends 2 emails at once, the coach's request and the student's copy, plus 2 more (coach reminder, student update) only if the coach has not answered in 2 hours; before, the student's confirm email, its reminder and the reply it needed added up to 2 more emails and a Gmail read per request. Cancelling a confirmed lesson (late November 2026) is done at once on the page: the student gets 1 email (the cancellation, with UNDO) instead of a confirm email and then the cancellation, and the coach 1 as before; an UNDO adds 2 (*Lesson back on* to each), or 1 saying why it could not be done. The coach setup checklist (December 2026) adds a test email a coach can send themselves from the coaching page (*Send me a test email*), at most one every 10 minutes and 3 a day per coach, only while their email is not yet confirmed; its reply is read in the same Gmail search as the other questions. Coach Admin's control center (late November 2026) sends only what the club asks for, one control at a time: a resend or a coach reminder (1 email), the daily summary on demand (1), a coach test email (the same one the coaching page sends, shared with its 10-minute spacing and 3 a day), and the emails an answer or cancel the club applies would send anyway; each control refuses at 10 left like every coaching email. Its **Run the sweep and the check** is a web call, not timer time. A lesson cancelled on the page is an open question for up to 3 days, so a check that finds nothing else open still makes its one Gmail search (at most one per check run, the same search the other questions use). Lesson reminders (late December 2026): the day before a coaching day, 1 email per student with a lesson and 1 per coach, however many lessons each has (about 10 to 20 on a full Friday or Saturday, and nothing on other days); a lesson cancelled because the gym closed sends 1 to the student and 1 to the coach, once | Both apps stop sending at 10 left (`MIN_QUOTA`); the hourly sweep retries for 3 days; the summary is skipped (and tried the next hour) below 10 | Coaching and staffing `Log` tabs (`daily-summary` for the summary) |
| Gmail sending (SMTP and Gmail itself) | about 500 recipients | The results email (`scripts/send-session-email.js`, from GitHub); executive committee updates sent by hand from the club's Gmail with the subscriber list in Bcc (copied from the desk's **Email list**, `?view=subscribers`; each address counts once) | One send per finalized session, to the subscriber list. The Email list page shows how many recipients an update uses and warns, once results and an update together would pass 80% of the allowance, to send updates on a day with no round robin. The page itself only reads one tab: no email, Gmail or web call | GitHub Actions run log; desk log `email_list_opened` (with the count) |
| Web requests (`UrlFetchApp`) | 20,000 calls | Clover API, the club site's data files, closures, GitHub dispatch; the desk waking coaching and staffing (at most one call per app per mail read, a few hundred a day at most); the desk reading the site's coach file for the coaching app (`CoachList.js`, 24 a day) and its list of closed nights (`GymClosures.js`, 24 a day, late December 2026; the coaching app then reads the copy, so it makes no web call); Volunteer Admin, 1 call when the page opens and 2 or 3 per Review and Submit (only when the club uses it); Coach Admin (December 2026), 1 call to the coaching app when the page opens and 1 per Review or Confirm of a mobile number (only when the club uses it); its control center (late November 2026) adds 1 call when the page opens or is refreshed and 2 per control used (Review and Confirm); its USATT status adds 1 read of the site's coach file when the page opens (held 5 minutes), and each USATT control 1 to 3 calls (the coach file, the coaching app, one GitHub call to start the data update, one at a time); the Clover section checks once more after Credit is chosen on a payment button (a few dozen a night at most, mostly answered from the 20-second day cache); paying ahead by card (the turnout app, November 2026), 1 call to Clover per checkout started (2 when it refuses the first), on round robin days and Fridays only (Fridays added December 2026, under the same 150-a-day cap); Correct a result (December 2026), 1 GitHub call to start publishing per confirmed correction (rare: a few a month), none for Review | Cached (site files 1 hour, closures 1 hour, coach file 1 hour, Clover customers 6 hours); wakes only when a text or an app's email reply came in; paying ahead stops at 150 checkouts a day, with `prepay_cap_near` in the turnout log at 120 | Executions page; desk log `app_wakes_day`, `coach_list_changed` |
| Settings reads and writes (`PropertiesService`) | 50,000 | Every app's timers and pages keep small state in script properties; the desk keeps each night's sheets-printed mark and its moved-up arrows in the Sheet's document properties (one read for both per desk load or once-a-minute refresh, about 240 a night per open desk; one write per print, Clear labels, Undo the print or move up a group); the turnout app keeps paying ahead's daily count (one read and one write per checkout started, at most 150 a day) and who paid by card (one write per payment, one read per count, at most once a minute while the Tonight page is open) | Each timer run reads a setting once, never in a loop (a 30-step loop at about 900 runs a day would be 27,000) | Not measured |
| One run | 6 minutes | Any timer or page call | Work is read in pages; slow steps take no lock | Executions page |
| Timers per app | 20 | Each app's timers | Each job keeps one repeating timer and at most one one-off timer, replacing it each run | Apps Script **Triggers** page |

Run time is measured from when our code starts, so Google's start-up time for each
run is not included: the real total is somewhat higher than `JobRuntime` shows.

**Page calls from the home page (November 2026).** The home page asks the
volunteer app for its calendar once per visit, as soon as it has loaded, so the
calendar is ready when someone taps Volunteer signups (see
[staffing-flow.md](staffing-flow.md#1-what-it-does), *How it opens fast*); the
page itself makes a second request only when the first has not answered in 6
seconds. A page call counts against none of the daily allowances above (not timer
run time, Gmail, email or web requests: the closures file it reads stays cached
for an hour). It is answered from one shared copy in the script cache, so it
opens the Sheet only after a sign-up changes or the copy lapses (at most every 10
minutes). Guard: more than 120 calendar requests in a minute get *The calendar
is busy right now* (`MAX_READS_PER_MINUTE`). Where to see it: the volunteer
app's Executions page.

The Equalizer ([operations](equalizer-operations.md)) adds no timers, Gmail reads,
emails or web requests: each change at the desk (the setup, a result, the Round
robin | Equalizer switch) is one page call, like a round robin save, and a page call
does not count toward timer run time.

The Player board (the desk's TV window) makes no Google calls at all: the desk page
draws it from what it already holds, and its slides run on the computer's own clock.
The desk shares the round robin's sheets-printed mark (`saveSessionPrint`): one
page call per print, and the mark rides along with the desk's existing
`getAppState` load and refresh, so it adds no calls, only the settings read above.

**Logs and trends** (December 2026) add no timer, no Gmail read and no regular
email:

- *Check-in list* (`CheckIns.js`): the desk page sends who was signed in and when
  in batches, at most one page call every 45 seconds while people arrive (about 10
  to 15 a night), apart from the saves. It waits on the document lock, never the
  script lock score saves use. One desk log line a batch.
- *Pay ahead watch* (`PrepayWatch.js`): inside the mail reader's own runs, at most
  every 10 minutes (about 80 short looks at the last 80 log rows a day, under half
  a minute of timer time in all). When paying ahead fails it emails the club
  account, at most once in 20 hours, and once when it works again (`GmailApp`).
- *Results email record* (`PublishTimer.js`): one more GitHub web request per
  results email.
- *Publishing token reminder* (`checkPublishToken` in `PublishTimer.js`): one GitHub
  web request about once a day, from the first desk to load that day, plus one for
  each **Check token** click. No timer. Each publish state read reads one more script
  property, and a check writes one.
- *Projector use*: carried by the `follow_mode` lines already sent every 30
  minutes, plus one line for each use of Projector Controls.
- *Site page counts* (`turnout-app/Visits.js`): one page call when a page of the
  site is opened, with one settings read and one write, and 1 to 15 Sheet rows a
  day. Counting stops at 5,000 a day (10,000 of the 50,000 settings operations) and
  the turnout log says so (`visits_cap_reached`).
- *Weekly and monthly numbers* (`scripts/build-activity.js`): counted on GitHub
  after each publish with the service account; one page call each to the coaching
  app's counts (`?counts`, one read of its Requests tab) and the volunteer calendar.

**Venmo payments** (December 2026, [Venmo payments](venmo-payments.md)) add no
Gmail search and no timer: Venmo's emails come in the mail reader's one search
(`from:venmo.com` joined its query), and each new one costs about 5 Gmail calls
to open (sender, subject, body, id, date), about 100 on a busy night. The first
check after a new reader version reads the last 14 days of Venmo email once (one
search and the same 5 calls per email). The desk checks its Venmo payments once a
minute while tonight's date is open, like the card payments: each check asks the
mail reader to read if it has not in the last minute (the same shared read the
Voice signups already ask for, so no extra search while they are open), reads
2 script properties (about 240 a night per open desk), and reads the night's tabs
only when that day has a Venmo payment. Turning Venmo matching on or off is one
settings write.

**Follow mode** (a second computer's Player board following the main desk) runs
only on a computer whose board was answered *Show the main laptop's desk* (asked
once per computer; *Follow the main desk* on the board changes it), and only while
that board is open. A board opened before its desk has loaded retries locally
with no Google calls; one opened before the main desk starts the night checks
from then on, so an early setup adds about six stamp checks a minute (once a
minute after 20 quiet minutes) until the night starts, within the same 6-hour
cap. The saves the
desk already makes also set a tiny change stamp in the script cache, after the
save lets go of the script lock (sessions, payments, the Equalizer, player
corrections; `touchDesk_` in `SessionIds.js`). A switch between the round robin
and the Equalizer also notes which event the main desk shows, in the same cache
(`noteDeskEvent`, one cache write per switch), so the follower shows the same one
even when the switch moves no players. **Projector Controls** on the main desk
(`setFollowScreen`) is one cache write per choice, returned with the same stamps,
so it adds no calls on the following desk. **Club notices** (`setFollowNotices`) are
the same: one cache write per send, returned with the same stamps; the desk reads the
site's `closures.json` from the browser, not from Google. The desk's directory (`listPlayers` with no rows) also reads the
small `EqualizerRatings` tab for EQ ratings: one extra Sheet read per directory
load, no new timers or mail. **Refresh projector** is one cache write per click
(`requestFollowRefresh`), returned with the same stamps; the follower then reads
the night once, as when follow mode starts. **The logo button** in the same panel
(`requestFollowLogo`) is one cache write per click, returned with the same stamps for
2 minutes; the follower reads nothing for it. The following desk asks for the
stamps (`getDeskStamps`, a cache read: no Sheet, Gmail or settings reads) every
10 seconds, once a minute after 20 quiet minutes, and reads only the part that
moved: the night's session and marks (`getFollowState`, which skips the player
directory and rating ledger `getAppState` reads), the payments without the Zeffy
mail, the Equalizer, or the directory. It never takes the script lock, has at
most one call in flight, and pauses that desk's own once-a-minute Open Play and
voice sign-up checks. It ends when the night is finalized or after 6 hours, and
logs its checks and reads to the desk log (`follow_mode`) every 30 minutes and
when it ends.

Measured on the desk simulator, a 2.8-hour round robin night (40 sign-ins, 40
payments, 95 matches) cost the following computer 997 stamp checks, 136 session
reads, 80 payment reads and 2 full loads (when follow mode started); the main
desk made exactly the calls it makes without follow mode. For 3 hours, 4 nights
a week, that is at most about 4,300 stamp checks and 900 reads a week:

| Limit | Follow mode adds | Allowance |
| --- | --- | --- |
| Timer run time | nothing (page calls only, no timers) | 90 min a day |
| Gmail reads, emails, web requests | nothing | 20,000 / 100 / 20,000 a day |
| Settings reads | about 140 a night (one per session read) | 50,000 a day |
| Settings writes | one per print and per move up | 50,000 a day |
| Script lock | never taken | (saves wait on it) |
| Desk log rows | about 7 a night | 2,000 kept |

**Executive committee meeting app** (`meeting-app/`, November 2026) runs as the
club account like the others, but uses no Sheet, Gmail, email, web requests or
timers, and needs no permission (scope). It keeps each meeting in its own
project's script properties and its following screens in the script cache. Only
while a meeting screen is open: the projector board asks `followTick` every 3
seconds (every 12 after 20 quiet minutes; it pauses after 4 quiet hours or while
its window is hidden), and each controller every 2.5 seconds when it has nothing
waiting to save (several laptops can run the meeting at once). A quiet beat is one cache read and no settings read; the
meeting is read only when it changed, from the cache. Each change on the
controller is one page call: about one settings write, plus a read of the
meeting and the meeting list. A 2-hour meeting with one board and one controller
is about 5,300 page calls (about 2,900 more for each extra controller) and a few hundred settings reads and writes. Those
page calls are a separate project's, so they do not touch the desk's lock or
its settings:

| Limit | Meeting app adds (a 2-hour meeting) | Allowance |
| --- | --- | --- |
| Timer run time | nothing (page calls only, no timers) | 90 min a day |
| Gmail reads, emails, web requests | nothing | 20,000 / 100 / 20,000 a day |
| Settings reads | a few per change, none on a quiet beat (a few hundred) | 50,000 a day |
| Settings writes | one per save (a few hundred at most) | 50,000 a day |
| Draft notes and club messages (`meeting-mailer/`) | 2 email recipients (`MailApp`) per meeting's draft notes (the secretary, and a copy to the club account); a club message the owner asks for (December 2026) is 1 to 20 people plus the club copy, so 2 to 21: usually the secretary (2), at most a whole committee. Sent only by a maintainer's script when asked; it refuses when the send would leave fewer than 10 for the other apps, so a 21-recipient message needs 31 left | 100 recipients a day |
| Follow-up tracker | opening or refreshing it reads every kept meeting (2 to 3 settings reads each, so about 100 for a year of monthly meetings); each change in it is one save | (within the settings rows above) |
| Script properties stored | at most 60 KB per meeting, 400 KB for every meeting kept (the app refuses past that and asks to delete an old meeting) | 500 KB per project |

## Scheduled jobs

Google can repeat a timer only at a fixed rate (1, 5, 10, 15 or 30 minutes, or
hours), and every timer call (listing, creating or deleting one) is slow and
counts toward the run that makes it. So a job whose needs change during the day
keeps **one repeating timer** at the pace due now and replaces it only when the
pace changes; a job whose work comes from mail has **no timer of its own** and
is woken by the desk's mail reader with a web request, which does not count.

| App | Job | Wakes | Runs a day (estimate) |
| --- | --- | --- | --- |
| Desk | Mail reader (`readMail`, one repeating timer), then automatic answers when a new text came in, then wakes coaching and staffing when something came in for them, then (hourly, inside the same run) copies who the coaching page shows to the hidden `CoachList` tab, which nights the gym is closed to the hidden `GymClosures` tab, and who holds a Zeffy pass on the special nights to the hidden `FreeNightPasses` tab | Every minute in the 4 hours before a round robin's sign-up closes (3:15 to 7:15 PM Mon/Wed; 11:15 AM to 3:15 PM Saturday pilot); every 5 minutes otherwise by day, and from 6 AM on a round robin day; every 30 minutes from 11 PM to 7 AM. The timer speeds up one run ahead of a busier stretch. | Mon/Wed and Saturday about 415; other days about 215 |
| Desk | Rating sync (`syncRatingsFromPublicSite`), if its hourly timer is on | Hourly | 24 |
| Desk | Publish backup (`publishDue`) | One-off, only after a session is finalized | 0 to 3 |
| Coaching | Sweep (`sweep`, which also switches club coaches on or off to match the desk's `CoachList` tab, one extra Sheet read, cancels lessons on a night the gym closed, and from 9 AM reminds people of tomorrow's lessons), then the reply check. The first sweep after 7 AM Pacific also sends the owner's daily summary (three Sheet reads it already makes; no Gmail reads) | Hourly. In between, the desk wakes the check (not timer time) when a text or an email reply came in. | 24 |
| Staffing | Sweep (`sweep`), then the reply check, then this app's part of the owner's daily summary (one write to a hidden `StaffingDigest` tab of the desk Sheet) | Same as coaching | 24 |
| Turnout | none | Only when the Tonight page asks (cached 60 seconds) | 0 timer runs |
| Meeting | none | Only while a meeting page is open | 0 timer runs |

**Measured before this design** (Wednesday 28 October 2026, a round robin day,
`JobRuntime` at 4:20 PM): desk 184 runs, 3.9 seconds each; coaching 86 runs, 9.2
seconds; staffing 66 runs, 5.9 seconds; 32 minutes by 4:20 PM and about 60 by
midnight. Runs took 2 to 5 times longer than first assumed, and most of them
found nothing to do. Coaching and staffing's own checks (every 2 to 15 minutes)
were 62% of it; every desk read also listed, deleted and made a timer.

**Expected now:** about 465 timer runs on a round robin day (415 desk, 24 each
for coaching and staffing) and about 265 on other days, against about 750 and
600 before. If a quiet desk read drops to 2 to 3 seconds without its timer
calls, and a coaching or staffing hourly run takes 10 to 15 seconds, a round
robin day is roughly 25 to 35 minutes of the 90 and another day 15 to 20, plus
a second or two of desk time for each wake. The `JobRuntime` tab shows the real
figure; Google's start-up time for each run is not in it, so the real total is
somewhat higher. If it regularly passes 45 minutes, look first at whichever
app's row is largest there.

## Things only the club account can do in Google

These cannot be done from code or from a Claude session, so a change that needs
one must say so in its pull request, before it is built:

- Script properties in each Apps Script project (for example `DESK_SHEET_ID`).
- Approving new permissions (scopes) when a project first asks for them.
- Sharing a Sheet with someone, or changing the service account's access.
- Turning on a Google API for the club's Google Cloud project.
