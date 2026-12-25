// Session ids: a round robin is session-YYYY-MM-DD; an Equalizer on the same date is session-YYYY-MM-DD-equalizer, so
// both can run on one day. Money and attendance (SessionPayments, OpenPlay, FirstVisits) stay keyed by the day,
// session-YYYY-MM-DD, whichever event a player plays. Anything that finds a night's players uses sessionDateOf_.
var EQUALIZER_SUFFIX = '-equalizer';
function sessionDateOf_(sessionId) {
  var match = /^session-(\d{4}-\d{2}-\d{2})(?:-equalizer)?$/.exec(String(sessionId));
  return match ? match[1] : '';
}
function isEqualizerSessionId_(sessionId) {
  return /^session-\d{4}-\d{2}-\d{2}-equalizer$/.test(String(sessionId));
}
function equalizerSessionId_(sessionDate) {
  return 'session-' + sessionDate + EQUALIZER_SUFFIX;
}

// Follow mode (a second computer showing the Player board, PlayerBoard.html): a tiny change stamp per night and area
// in the script cache, set by the saves the desk already makes. A following desk asks getDeskStamps every 10 seconds,
// a cache read with no Sheet, Gmail or settings reads, and reads the night itself only for the area that changed:
// s (groups, scores, the print mark, moves), p (payments, Zeffy passes, first visits), e (the Equalizer), d (a player's
// name or rating corrected in the directory). The cache
// keeps a stamp up to 6 hours; one lost or unreadable makes the follower read that area once.
// Beside the stamps, ev: the event the main desk last switched to (rr or equalizer). A switch that moves no players
// (one event already has results, or neither has players yet) changes no saved data, so this is how a follower knows.
var DESK_STAMP_AREAS_ = ['s', 'p', 'e', 'd'];
function deskStampKey_(sessionDate, area) { return 'desk-stamp:' + sessionDate + ':' + area; }
function touchDesk_(area, sessionDate) {
  try {
    var day = sessionDate || Utilities.formatDate(new Date(), 'America/Los_Angeles', 'yyyy-MM-dd');
    CacheService.getScriptCache().put(deskStampKey_(day, area), String(Date.now()), 21600);
  } catch (error) { /* a following desk falls back to reading the night once a minute */ }
}
function deskEventKey_(sessionDate) { return 'desk-stamp:' + sessionDate + ':ev'; }
function touchDeskEvent_(sessionDate, event) {
  try { CacheService.getScriptCache().put(deskEventKey_(sessionDate), event, 21600); } catch (error) { /* a following desk keeps its view */ }
}
// From the main desk when it switches between the round robin and the Equalizer: one cache write, no Sheet.
function noteDeskEvent(sessionDate, event) {
  validateSessionDate_(sessionDate);
  if (event !== 'rr' && event !== 'equalizer') throw new Error('Unknown event: ' + event);
  touchDeskEvent_(sessionDate, event);
  return true;
}
// The projector screen chosen on the main desk (Projector Controls, Index.html): the layout, slide time, look, payment
// checks and ratings a following board shows. Only what the desk chose is kept; one cache write per choice, returned
// with the stamps, so a follower reads it with no extra call.
function deskScreenKey_(sessionDate) { return 'desk-stamp:' + sessionDate + ':screen'; }
function cleanScreen_(choice) {
  var clean = {};
  if (!choice || typeof choice !== 'object') return clean;
  if (/^(carousel|wall|spot)$/.test(String(choice.concept))) clean.concept = String(choice.concept);
  if (/^(desk|green)$/.test(String(choice.look))) clean.look = String(choice.look);
  var secs = Number(choice.secs);
  if (Number.isInteger(secs) && secs >= 10 && secs <= 20) clean.secs = secs;
  if (typeof choice.pay === 'boolean') clean.pay = choice.pay;
  if (typeof choice.rating === 'boolean') clean.rating = choice.rating;
  return clean;
}
// Refresh projector on the main desk: a following desk reads the whole night again and redraws its board, and says so
// when it runs older desk code than the main desk (build: the main desk's deskBuild_). One cache write per click.
function deskRefreshKey_(sessionDate) { return 'desk-stamp:' + sessionDate + ':refresh'; }
function requestFollowRefresh(sessionDate, build) {
  validateSessionDate_(sessionDate);
  var mark = { at: Date.now(), build: /^[0-9a-f]{1,32}$/.test(String(build || '')) ? String(build) : '' };
  CacheService.getScriptCache().put(deskRefreshKey_(sessionDate), JSON.stringify(mark), 21600);
  noteProjectorControl_(sessionDate, 'refresh');
  return mark;
}
// The logo button in Projector Controls: a following board plays the logo show, and nothing else. It is not a print:
// no print mark, groups, scores or payments change. One cache write per click. A request is handed out for 2 minutes
// only, so a projector that was asleep or offline does not play it out of the blue later.
var DESK_LOGO_FRESH_MS_ = 2 * 60000;
function deskLogoKey_(sessionDate) { return 'desk-stamp:' + sessionDate + ':logo'; }
function requestFollowLogo(sessionDate) {
  validateSessionDate_(sessionDate);
  var at = Date.now();
  CacheService.getScriptCache().put(deskLogoKey_(sessionDate), String(at), DESK_LOGO_FRESH_MS_ / 1000);
  noteProjectorControl_(sessionDate, 'logo');
  return { at: at };
}
function setFollowScreen(sessionDate, choice) {
  validateSessionDate_(sessionDate);
  var clean = cleanScreen_(choice);
  if (!Object.keys(clean).length) throw new Error('Projector Controls: nothing to show.');
  // The time makes the same choice made again (after a change on the projector itself) count as new.
  clean.at = Date.now();
  CacheService.getScriptCache().put(deskScreenKey_(sessionDate), JSON.stringify(clean), 21600);
  noteProjectorControl_(sessionDate, 'screen', clean.concept ? { layout: clean.concept } : {});
  return clean;
}
// Club notices from the main desk (Projector Controls, Index.html): up to 4 short notices and whether to show the gym
// calendar, for the Player board while players sign in. Plain text, trimmed; kind colors the notice. Sending none
// clears them. One cache write per send, returned with the stamps, so a follower reads it with no extra call.
var DESK_NOTICES_MAX_ = 4;
function deskNoticesKey_(sessionDate) { return 'desk-stamp:' + sessionDate + ':notices'; }
function cleanNotices_(notices) {
  notices = notices && typeof notices === 'object' ? notices : {};
  var items = (Array.isArray(notices.items) ? notices.items : []).map(function (item) {
    item = item && typeof item === 'object' ? item : {};
    var head = String(item.head || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    var sub = String(item.sub || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    var kind = /^(full|partial|holiday|note)$/.test(String(item.kind)) ? String(item.kind) : 'note';
    return head ? { head: head, sub: sub, kind: kind } : null;
  }).filter(Boolean);
  return { items: items.slice(0, DESK_NOTICES_MAX_), calendar: notices.calendar === true };
}
function setFollowNotices(sessionDate, notices) {
  validateSessionDate_(sessionDate);
  if (notices && Array.isArray(notices.items) && notices.items.length > DESK_NOTICES_MAX_) throw new Error('Club notices: at most ' + DESK_NOTICES_MAX_ + ' at a time.');
  var clean = cleanNotices_(notices);
  clean.at = Date.now();
  CacheService.getScriptCache().put(deskNoticesKey_(sessionDate), JSON.stringify(clean), 21600);
  noteProjectorControl_(sessionDate, 'notices', { notices: clean.items.length, calendar: clean.calendar });
  return clean;
}
// After a desk action on a session id: the round robin's or the Equalizer's area (a switch between them, both).
function touchDeskSession_(sessionId, both) {
  var day = sessionDateOf_(sessionId);
  if (!day) return;
  if (both || !isEqualizerSessionId_(sessionId)) touchDesk_('s', day);
  if (both || isEqualizerSessionId_(sessionId)) touchDesk_('e', day);
}
// A button pressed on the main desk's Projector Controls, once it is on its way: one desk log line, so a projector that
// did not follow can be told from a button nobody pressed. Never the words of a notice, only how many.
function noteProjectorControl_(sessionDate, control, extra) {
  try { appendAudit_('projector_control', 'session', 'session-' + sessionDate, Object.assign({ control: control }, extra || {})); } catch (error) { /* a log line only */ }
}
// A following desk's usage, every 30 minutes and when it stops, as a desk log step (not a problem). All counted since it
// started following, so a night's last line is the whole night:
//   checks, reads, stamplessReads; missed: checks Google did not answer; drops, longestDropS: times the main desk could not
//   be reached for 30 seconds or more; slowestS: the slowest read of a change.
//   From the board window (usage in PlayerBoard.html): minutes on each screen (carouselMin ... signinMin), fullScreenMin,
//   coveredMin (minimized or behind another window), maySleepMin (the browser would not hold the screen on), its size,
//   logoFilm and logoLive (logo shows played as the film or drawn live), logoFps, logoLostPct (frames the film lost),
//   logoCut (stopped or failed before the end), logoCant (could not play here), and pageErrors.
var FOLLOW_NUMBERS_ = ['minutes', 'checks', 'reads', 'stamplessReads', 'missed', 'drops', 'longestDropS', 'slowestS', 'refreshes', 'screens', 'notices',
  'wallMin', 'carouselMin', 'spotlightMin', 'tableMapMin', 'signinMin', 'otherMin', 'fullScreenMin', 'coveredMin', 'maySleepMin', 'wide', 'high',
  'logoFilm', 'logoLive', 'logoFps', 'logoLostPct', 'logoCut', 'logoCant', 'pageErrors'];
function logFollowMode(sessionDate, stats) {
  validateSessionDate_(sessionDate);
  stats = stats || {};
  var clean = {};
  FOLLOW_NUMBERS_.forEach(function (key, i) {
    var value = Math.min(1e6, Math.max(0, Math.round(Number(stats[key]) || 0)));
    // Past the first four, only what happened: a line stays short enough to read.
    if (value || i < 4) clean[key] = value;
  });
  clean.status = /^(on|stopped|finalized|timed out)$/.test(String(stats.status)) ? String(stats.status) : 'on';
  appendAudit_('follow_mode', 'session', 'session-' + sessionDate, clean);
  return true;
}
// null when the cache cannot be read: the follower then reads the night once a minute instead.
function getDeskStamps(sessionDate) {
  validateSessionDate_(sessionDate);
  var keys = DESK_STAMP_AREAS_.map(function (area) { return deskStampKey_(sessionDate, area); });
  var found;
  try { found = CacheService.getScriptCache().getAll(keys.concat(deskEventKey_(sessionDate), deskScreenKey_(sessionDate), deskRefreshKey_(sessionDate), deskNoticesKey_(sessionDate), deskLogoKey_(sessionDate))) || {}; } catch (error) { return null; }
  var out = {};
  DESK_STAMP_AREAS_.forEach(function (area, i) { out[area] = found[keys[i]] || ''; });
  var event = found[deskEventKey_(sessionDate)];
  out.ev = event === 'rr' || event === 'equalizer' ? event : '';
  var screen = null;
  try { screen = JSON.parse(found[deskScreenKey_(sessionDate)] || 'null'); } catch (error) { screen = null; }
  if (screen) { var at = Number(screen.at) || 0; screen = cleanScreen_(screen); if (Object.keys(screen).length) { screen.at = at; out.screen = screen; } }
  var refresh = null;
  try { refresh = JSON.parse(found[deskRefreshKey_(sessionDate)] || 'null'); } catch (error) { refresh = null; }
  if (refresh && Number(refresh.at)) out.refresh = { at: Number(refresh.at), build: /^[0-9a-f]{1,32}$/.test(String(refresh.build || '')) ? String(refresh.build) : '' };
  var logo = Number(found[deskLogoKey_(sessionDate)]) || 0;
  if (logo && Date.now() - logo < DESK_LOGO_FRESH_MS_) out.logo = logo;
  var notices = null;
  try { notices = JSON.parse(found[deskNoticesKey_(sessionDate)] || 'null'); } catch (error) { notices = null; }
  if (notices && Number(notices.at)) { var sent = Number(notices.at); notices = cleanNotices_(notices); notices.at = sent; out.notices = notices; }
  return out;
}
