# Venmo payments

Venmo emails the club account each time someone pays the club's Venmo. The desk
reads those emails and matches each payment to a player the way it matches
[Clover card payments](clover-payments.md): a player who already paid shows
**Venmo ✓** as soon as they are checked in, and one who pays after checking in
turns Venmo ✓ at the desk's next check, about once a minute while tonight's date
is open. The organizer only handles the payments the desk could not match with
confidence, and a Venmo payment brings more to go on than a card: the payer's
Venmo name and the note they wrote.

Code: `apps-script/VenmoPayments.js` (reading Venmo's emails and the desk's server
functions), the matching rules shared with Clover in
`apps-script/CloverPayments.js`, and the **Cashless payments** section of
`apps-script/Index.html` (one list with the card payments).

## 1. Setup

Nothing to set up in Google. Venmo's emails reach the club account, and the
desk's one mail reader (`apps-script/MailReader.js`) already reads that mailbox:
`from:venmo.com` is part of its one search.

The first time the desk opens on tonight's date, it reads the
last 14 days of Venmo email once, so payments from before this went live are in
the list too. Until Venmo matching is turned on (section 3), the section only
shows what it would do and records nothing.

## 2. How a payment is matched

The mail reader records each email about a payment to the club in the private
`VenmoPayments` tab: who paid (their Venmo name), the amount, the note, Venmo's
transaction id, and when the email came. Payments the club made, requests,
sign-in notices and anything else Venmo sends are left out. An email that says
someone paid but whose payer or amount cannot be read is kept as `unreadable`,
and the section says so.

A payment is matched by itself only when the evidence points to exactly one
player, in this order (the Clover rules, with the Venmo name in place of the
card):

1. the Venmo name is linked to one player (`VenmoLinks`): learned from a match
   made at the desk with **Remember this Venmo account** on, or from an earlier
   match by name. A Venmo name that has paid for two different players stops
   matching;
2. the Venmo name is exactly one player's name or saved alias;
3. the same last name and a first name, nickname (Bob for Robert) or initial that
   fits exactly one active player.

The amount then has to be that player's fee, or the fees of a payer and the
players a `pays_for` link (or a junior link) says they pay for. Anything else
waits for the organizer: a wrong amount, a second payment for the player (by
Venmo, or already marked Credit or Cash), a Zeffy pass holder, or a payer who is
not a player.

**The note.** The desk looks for players the note names: a full name or saved
alias anywhere in it, or a first name only one player on tonight's lists has.
Those players are offered first, and when the payer is not a player and the note
names exactly one player whose fee is the amount, that player is ticked
(*Likely Casey Stone: named in the note, and the amount is their fee*). The note
never matches a payment by itself: someone looks first.

The other clues are Clover's: a player marked **Venmo** on their button with no
Venmo payment yet is ticked for a payment at their fee (nearest in time first),
what the same Venmo account paid for on earlier nights, and pairs whose fees add
up for one person paying for two.

Matches are recorded by themselves only on tonight's date (or last night's, for
a desk still open after midnight). On an earlier night, a match waits, ticked,
for **Match**.

## 3. At the desk

Venmo payments are in **Cashless payments**, above the Zeffy play passes, in one
list with the card payments (see [Clover card payments](clover-payments.md),
section 3). Each shows the amount, **Venmo**, the payer's Venmo name, the time,
and the note in quotes (*No note with this payment* when there is
none), with the players the note names.

- **Paid, not checked in**: players a Venmo payment is for who are on none of
  tonight's lists, with **RR** and **Open** to add them, as for Clover and Voice
  signups.
- **Match**: tick who the payment is for (one payment can cover several players;
  **Fees $x of $y** shows whether they add up), then Match. **Remember this
  Venmo account** (on by default) links the payer's Venmo name to the player, or
  to **Whose Venmo account?** when several are ticked, so the next one matches
  by itself.
- **Not a desk fee**: a payment for dues, a lesson or anything but a night.
- **Undo**: under Matched; Venmo goes back to unpaid (unless it was changed by
  hand since), the Venmo name stops pointing to the player, and the payment
  waits for the organizer, never matching by itself again.
- **Turn on Venmo matching…**: in the dry-run note. It explains what changes;
  **Confirm: turn on** switches it on (the `VENMO_ENABLED` script property, set
  by the desk itself) and records it in the desk log (`venmo_matching_on`, with
  who did it in the audit log). **Turn off Venmo matching**, at the foot of the
  section once it is on, works the same way. Matches already recorded stay.

Every change goes through the desk's queue, like the card payments'.

The **Finalize RR Results** confirmation also says how many Venmo payments are
still to match and how many players are marked Venmo with no Venmo payment.

## 4. Where it is kept

| Tab | Rows |
| --- | --- |
| `VenmoPayments` | One row per Venmo email about a payment to the club: `message_id`, `payment_id` (Venmo's transaction id), `paid_at`, `kind` (`paid` or `unreadable`), `payer`, `amount`, `memo`, `text` (the email's text, up to 1,000 characters, so a new layout can be checked) and `created_at`. Written by the mail reader only. The desk reads the note again from `text` each time, so a reader that learns a new layout corrects the notes it recorded before (the first reader took Venmo's December 2026 amount, printed over four lines, for the note); `memo` keeps what was read when the email came in. |
| `SessionPayments` | A match is the usual `venmo` row, so the cash flow page and payment totals count it as Venmo. |
| `VenmoMatches` | As `CloverMatches`: one row per payment and player matched (`how` is the rule, or `hand`), or one with no player for a payment undone (`held`) or set aside (`ignored`). The `card` column holds *Venmo* and the payer's name. |
| `VenmoLinks` | As `CloverLinks`: `link_key` is `venmo:` and the payer's name in lower case. An empty `player_id` means that name paid for two different players. To make the desk forget one, use **Undo** at the desk, never the Sheet. |

Names and notes stay in the private Sheet and the owner-only desk. The audit log
records each match, undo, set-aside and switch with the player and how many
players; the public desk log gets only codes and counts.

## 5. When something goes wrong

| What you see | What to do |
| --- | --- |
| *N Venmo emails on this date could not be read: check the Venmo app.* | Venmo changed its email. Check the payment in the Venmo app and choose Venmo on the player's button. Then report it on GitHub (no names): the reader learns the new layout, and raising `VENMO_READER_VERSION_` reads the last 14 days again. |
| A Venmo payment is not in the list at all | The mail reader reads every 5 minutes by day (each minute while the desk is open on the night). Press **Refresh**. If it still does not come, check the email reached the club account (not a personal one). |
| *Venmo matching is off* | Turn it on from the section (section 3). |
| A Venmo name was remembered for the wrong person | **Undo** that night's match: the link is forgotten. |

Venmo has no API the club can use, which is why the desk reads its emails.
Refunds are not read: a refunded Venmo payment's match is undone by hand.
