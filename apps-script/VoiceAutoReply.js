// Automatic answers to round robin texts (GitHub PR #75). On a round robin day, until sign-up closes, the desk's mail job
// (MailReader.js) runs these after every read that brought new texts, and answers each person once:
//   - a contact name that is exactly one desk player (or an alias of one): VOICE_LINKED_REPLY with their directory name;
//   - anyone else (a number with no contact name, a name that is no one or several people): VOICE_UNLINKED_REPLY;
//   - on a day the club site lists as closed, either of them: VOICE_CLOSED_REPLY, naming the next round robin.
// Linked and "says they are coming" are the same checks as the ✓ in Voice signups (voiceValidation_ in VoiceSuggestions.js).
// Questions, "can't make it", commands for the coaching and volunteer apps, and anyone with a coaching lesson that day are
// left for a person. The organizer still adds people to the round robin from Voice signups; a reply already in the thread
// stops the desk's own "Confirmed." from being sent twice.
//
// Off until the owner runs enableVoiceAutoReply(): the mail job runs whatever code was pushed last, including a /dev
// preview, so it must never start texting members by itself. disableVoiceAutoReply() turns it off again. There is no timer
// of its own (until October 2026 it had one firing every minute, all week): answerVoiceSignups is still callable from the
// editor.
var VOICE_AUTO_REPLY_KEY = 'CTTC_VOICE_AUTO_REPLY';
var VOICE_AUTO_REPLIED_KEY = 'CTTC_VOICE_AUTO_REPLIED';
// The newest text the answers have looked at, and the round robin day they last ran on.
var VOICE_ANSWER_CHECKED_KEY = 'CTTC_VOICE_ANSWER_CHECKED';
var VOICE_AUTO_REPLY_HANDLER = 'answerVoiceSignups';
var VOICE_LINKED_REPLY = 'Received - you\'re on the list, {name}! See you {when}.';
var VOICE_UNLINKED_REPLY = 'We\'re glad to have you! This number isn\'t linked to anyone in our club directory yet. Reply with your name and we\'ll add you.';
// On a day the club site lists as closed, the same texts get this instead ({next} is the next round robin the gym is open
// for, or nothing when none is listed in the next three weeks). Linked people are greeted by name.
var VOICE_CLOSED_REPLY = '{thanks} Heads up: the gym is closed today, so there\'s no round robin {when}.{next}';
// Round robin days (0 is Sunday), from 6 AM until sign-up closes, Pacific: 7:15 PM on Monday and Wednesday nights, 3:15 PM
// for the Saturday afternoon pilot (from October 31, 2026), whose linked answer says "today". The same days and times as
// the Tonight page (NIGHTS in turnout.js). A text before 6 AM is answered at 6.
// signup is how the closed-day answer describes a day as the next round robin.
var VOICE_REPLY_DAYS = {
  1: { until: 19 * 60 + 15, when: 'tonight', signup: '6:45 to 7:15 PM' },
  3: { until: 19 * 60 + 15, when: 'tonight', signup: '6:45 to 7:15 PM' },
  6: { until: 15 * 60 + 15, when: 'today', from: '2026-10-31', signup: '2:45 to 3:15 PM' }
};
var VOICE_REPLY_FROM = 6 * 60;
var VOICE_REPLIES_PER_RUN = 20;
var VOICE_CLOSURES_URL = 'https://concordtabletennisclub.com/data/closures.json';

// Returns what it did, for the editor and the tests.
function answerVoiceSignups() {
  return guardDesk_('voice_auto_reply', function () { return answerVoiceSignups_(new Date()); });
}

// Run by the mail job after each read: answers only when a text came in since the last look, or once on each round robin
// day when sign-up opens (a text from before 6 AM is answered at 6). Nothing is marked as looked at until it was looked at
// within sign-up hours, so a text that came in at night is still answered in the morning.
function answerNewTexts_(now) {
  var properties = PropertiesService.getScriptProperties();
  if (properties.getProperty(VOICE_AUTO_REPLY_KEY) !== 'on') return { skipped: 'off' };
  var date = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var newest = Number(properties.getProperty(MAIL_LAST_TEXT_KEY_)) || 0;
  var checked = null;
  try { checked = JSON.parse(properties.getProperty(VOICE_ANSWER_CHECKED_KEY) || 'null'); } catch (error) { checked = null; }
  checked = checked || { newest: 0, date: '' };
  if (newest <= checked.newest && checked.date === date) return { skipped: 'nothing new' };
  var result = guardDesk_('voice_auto_reply', function () { return answerVoiceSignups_(now); });
  if (!result.skipped) properties.setProperty(VOICE_ANSWER_CHECKED_KEY, JSON.stringify({ newest: newest, date: date }));
  return result;
}

function answerVoiceSignups_(now) {
  var properties = PropertiesService.getScriptProperties();
  if (properties.getProperty(VOICE_AUTO_REPLY_KEY) !== 'on') return { skipped: 'off' };
  var zone = Session.getScriptTimeZone();
  var date = Utilities.formatDate(now, zone, 'yyyy-MM-dd');
  var minutes = Number(Utilities.formatDate(now, zone, 'H')) * 60 + Number(Utilities.formatDate(now, zone, 'm'));
  var day = VOICE_REPLY_DAYS[new Date(date + 'T12:00:00Z').getUTCDay()];
  if (!day || (day.from && date < day.from) || minutes < VOICE_REPLY_FROM || minutes >= day.until) return { skipped: 'not now' };
  var closures = voiceClosures_();
  var closed = closures[date] === 'full';
  // The document lock, like sendVoiceConfirmation: score saves wait on the script lock and must not wait on Gmail.
  var lock = LockService.getDocumentLock() || LockService.getScriptLock();
  if (!lock.tryLock(1000)) return { skipped: 'busy' };
  try {
    var done = voiceAnswered_(properties, date);
    var senders = voiceSenders_(date);
    var exact = voiceExactMatcher_();
    var coaching = {};
    try {
      coachingLessons_(date).forEach(function (person) {
        coaching[voiceNameKey_(person.name)] = true;
        if (coachingPhoneKey_(person.phone)) coaching[coachingPhoneKey_(person.phone)] = true;
      });
    } catch (error) {
      console.warn('Coaching lessons unavailable: ' + error);
    }
    var sent = [];
    Object.keys(senders).forEach(function (key) {
      if (sent.length >= VOICE_REPLIES_PER_RUN || done.keys.indexOf(key) >= 0) return;
      if ((senders[key].known && coaching[senders[key].senderKey]) || coaching[senders[key].phoneKey]) return;
      var check = voiceValidation_(senders[key], exact);
      var latest = check.latest;
      if (!latest || !check.saysComing) return;
      var replyTo = String(latest.message.getReplyTo() || latest.message.getFrom() || '');
      if (!/@txt\.voice\.google\.com\b/i.test(replyTo)) return;
      var latestAt = latest.message.getDate().getTime();
      var replied = latest.message.getThread().getMessages().some(function (message) {
        return message.getDate().getTime() > latestAt && !/@txt\.voice\.google\.com\b/i.test(String(message.getFrom() || ''));
      });
      // Recorded before sending: a send that fails part way is never repeated, and a person is never texted twice.
      done.keys.push(key);
      properties.setProperty(VOICE_AUTO_REPLIED_KEY, JSON.stringify(done));
      if (replied) return;
      var player = check.player;
      latest.message.reply(closed ? voiceClosedReply_(player, day, date, closures)
        : player ? VOICE_LINKED_REPLY.replace('{name}', player.name).replace('{when}', day.when) : VOICE_UNLINKED_REPLY);
      var detail = { sessionDate: date, linked: !!player };
      if (closed) detail.closed = true;
      appendAudit_('voice_auto_reply', 'player', player ? player.playerId : '', detail);
      sent.push(player ? 'linked' : 'unlinked');
    });
    return closed ? { sent: sent, closed: true } : { sent: sent };
  } finally {
    lock.releaseLock();
  }
}

// Senders already answered today, as {date, keys}. A new day starts an empty list.
function voiceAnswered_(properties, date) {
  var done = null;
  try { done = JSON.parse(properties.getProperty(VOICE_AUTO_REPLIED_KEY) || 'null'); } catch (error) { done = null; }
  return done && done.date === date && Array.isArray(done.keys) ? done : { date: date, keys: [] };
}

// The closed-day answer: thanks (by directory name when linked), the gym is closed, and the next round robin day.
function voiceClosedReply_(player, day, date, closures) {
  var next = voiceNextRoundRobin_(date, closures);
  return VOICE_CLOSED_REPLY
    .replace('{thanks}', player ? 'Thanks, ' + player.name + '!' : 'Thanks for the text!')
    .replace('{when}', day.when)
    .replace('{next}', next ? ' The next one is ' + next + '.' : '');
}

// The next round robin day after date that the club site does not list as closed, within three weeks, as
// "Saturday, Dec 12 (sign-up 2:45 to 3:15 PM)", or '' when there is none.
function voiceNextRoundRobin_(date, closures) {
  var weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var noon = new Date(date + 'T12:00:00Z').getTime();
  for (var ahead = 1; ahead <= 21; ahead++) {
    var when = new Date(noon + ahead * 86400000);
    var day = when.toISOString().slice(0, 10);
    var hours = VOICE_REPLY_DAYS[when.getUTCDay()];
    if (!hours || (hours.from && day < hours.from) || closures[day] === 'full') continue;
    return weekdays[when.getUTCDay()] + ', ' + months[when.getUTCMonth()] + ' ' + when.getUTCDate() + ' (sign-up ' + hours.signup + ')';
  }
  return '';
}

// The club site's closures (data/closures.json) as { 'yyyy-MM-dd': 'full' | 'partial' | 'holiday' }, cached for an hour.
// If the site cannot be read, every night is assumed open.
function voiceClosures_() {
  var cache = CacheService.getScriptCache();
  var days = null;
  try { days = JSON.parse(cache.get('voice-closures') || 'null'); } catch (error) { days = null; }
  if (!days) {
    try {
      var response = UrlFetchApp.fetch(VOICE_CLOSURES_URL, { muteHttpExceptions: true });
      days = response.getResponseCode() === 200 ? (JSON.parse(response.getContentText()).days || {}) : {};
      cache.put('voice-closures', JSON.stringify(days), 3600);
    } catch (error) {
      days = {};
    }
  }
  return days;
}

// Owner only, from the editor or the desk: turns automatic answers on. They run with the mail job, so this makes sure its
// timers are set.
function enableVoiceAutoReply() {
  PropertiesService.getScriptProperties().setProperty(VOICE_AUTO_REPLY_KEY, 'on');
  ensureMailJob_();
  appendAudit_('voice_auto_reply_enabled', 'database', VOICE_AUTO_REPLY_HANDLER, {});
  return voiceAutoReplyStatus();
}

function disableVoiceAutoReply() {
  PropertiesService.getScriptProperties().setProperty(VOICE_AUTO_REPLY_KEY, 'off');
  appendAudit_('voice_auto_reply_disabled', 'database', VOICE_AUTO_REPLY_HANDLER, {});
  return voiceAutoReplyStatus();
}

function voiceAutoReplyStatus() {
  return {
    on: PropertiesService.getScriptProperties().getProperty(VOICE_AUTO_REPLY_KEY) === 'on',
    mailJob: ScriptApp.getProjectTriggers().some(function (trigger) { return trigger.getHandlerFunction() === MAIL_READER_HANDLER; })
  };
}
