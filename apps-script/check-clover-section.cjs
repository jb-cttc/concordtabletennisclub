// The desk's Clover card payments section (Index.html), run in jsdom with the desk's real queue and payment buttons:
// matches show as Credit ✓ on the players' buttons, the organizer ticks who a payment is for, every change goes through
// the queue, and the dry run only shows. All names, cards and amounts are made up.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync(__dirname + '/Index.html', 'utf8');
function block(marker) {
  const at = html.indexOf(marker);
  assert.ok(at > 0, 'missing script: ' + marker);
  return html.slice(html.lastIndexOf('<script>', at) + 8, html.indexOf('</script>', at));
}
const outboxCode = block("var KEY = 'cttc-outbox-v1'");
const paymentsCode = block("var CACHE_PREFIX = 'cttc-payment-overview-v1:'");
const cloverCode = block('function paymentSource(');
const DATE = '2026-09-28';
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
// Values made in the page's window compare as plain data.
const plain = value => JSON.parse(JSON.stringify(value));

const item = (id, extra) => Object.assign({ id, time: Date.parse('2026-09-29T02:00:00Z'), clock: '7:00 PM', amount: 10, net: 10, kind: 'card', card: 'VISA \u2022\u20221234', cardholder: '', customer: '',
  state: 'unmatched', reason: '', payerId: '', playerIds: [], note: '', notePlayerId: '', suggestions: [], notCheckedIn: [], verdicts: [], recorded: false, changed: [] }, extra);
function night(enabled, items) {
  return { connected: true, enabled, date: DATE, checkedAt: Date.now(), pageUrl: 'https://script.google.com/macros/s/X/dev?view=clover',
    names: { p1: 'Avery Park', p2: 'Blake Stone', p3: 'Casey Stone', p4: 'Drew Lane' }, fees: { p1: 10, p2: 10, p3: 5, p4: 10 }, items };
}
const tonight = enabled => night(enabled, [
  item('A', { state: 'matched', reason: 'card', playerIds: ['p1'], recorded: enabled, clock: '7:02 PM' }),
  item('B', { net: 15, amount: 15, state: 'needs-action', payerId: 'p2', playerIds: ['p2'], reason: 'card', note: 'Paid $15, fee is $10: $5 more. Who else does it cover?', suggestions: ['p3'] }),
  item('C', { note: 'No player found', suggestions: ['p4'] }),
  item('D', { state: 'ignored', note: 'Refunded' }),
  item('R', { state: 'ignored', note: 'Refunded on Clover after it was matched: Credit taken back', playerIds: ['p4'] })
]);

// Each page's minute check is a timer: the pages are closed at the end so the check can finish.
const opened = [];
// venmo: what the Venmo section's check answers (the same section, built for Venmo); a quiet night by default.
const quietVenmo = () => ({ connected: true, enabled: true, date: DATE, checkedAt: Date.now(), names: {}, fees: {}, items: [], onNight: [], unreadable: 0 });
function boot(desk, venmo) {
  venmo = venmo || quietVenmo();
  const names = desk.names || night(true, []).names;
  const reads = [];
  const server = [];
  const saved = [];
  const dom = new JSDOM('<!doctype html><body><input id="date" value="' + DATE + '"><button id="load"></button><div id="status"></div><span id="network-activity"></span>' +
    '<aside class="sidebar"><section class="section zeffy-passes"><h2>Zeffy</h2></section></aside>' +
    '<div id="groups"><ul class="group-list">' + ['p1', 'p2', 'p3', 'p4'].map(id => '<li><div class="identity"><strong>' + names[id] + '</strong></div><div class="move"><button data-move="' + id + '"></button></div></li>').join('') + '</ul></div>' +
    '<div id="open-roster"></div></body>', { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://example.test/' });
  const window = dom.window;
  opened.push(window);
  window.cttcTab = { retired: () => false, onRetire() {}, onResume() {} };
  // The desk's RR and Open Play lists, as far as the section uses them: each add puts the player's row on the page.
  const added = [];
  const row = (id, html) => { const node = window.document.createElement(html ? 'div' : 'li'); if (html) node.className = 'roster-row'; node.innerHTML = '<div class="identity"><strong>' + names[id] + '</strong></div>' + (html || '<div class="move"><button data-move="' + id + '"></button></div>'); return node; };
  window.cttcDesk = {
    has: id => !!window.document.querySelector('#groups [data-move="' + id + '"]'),
    event: () => ({ short: 'RR', placed: 'In RR', target: 'the RR draft' }),
    add(id, source) { added.push(['rr', id, source]); window.document.querySelector('#groups .group-list').appendChild(row(id)); return true; }
  };
  window.cttcOpenPlay = { add(id) { added.push(['open', id]); window.document.getElementById('open-roster').appendChild(row(id, '<button data-open-remove="' + id + '"></button>')); return true; } };
  window.cttcRequest = (name, ...args) => {
    reads.push(name);
    if (name === 'getPrivatePaymentOverview') return Promise.resolve({ methods: Object.assign({}, desk.handMethods || {}), coveredIds: [], passes: [] });
    if (name === 'getCloverDesk') return Promise.resolve(JSON.parse(JSON.stringify(desk)));
    if (name === 'addCloverPaysFor') { saved.push(args); return Promise.resolve({ added: args[1].length }); }
    if (name === 'getVenmoDesk') return Promise.resolve(JSON.parse(JSON.stringify(venmo)));
    // Switched on, the night's matches are recorded at that check.
    if (name === 'setVenmoMatching') {
      saved.push([name].concat(args));
      const after = Object.assign(JSON.parse(JSON.stringify(venmo)), { enabled: args[0] });
      after.items.forEach(entry => { if (entry.state === 'matched') entry.recorded = args[0]; });
      return Promise.resolve(after);
    }
    return Promise.reject(new Error('unexpected ' + name));
  };
  window.google = { script: { run: { withSuccessHandler: ok => ({ withFailureHandler: bad => new Proxy({}, { get: (_, name) => (...args) => server.push({ name, args, ok, bad }) }) }) } } };
  if (!window.CSS) window.CSS = {};
  if (!window.CSS.escape) window.CSS.escape = value => String(value).replace(/["\\]/g, '\\$&');
  window.eval(outboxCode);
  window.eval(paymentsCode);
  window.eval(cloverCode);
  const $ = selector => window.document.querySelector(selector);
  const $$ = selector => Array.from(window.document.querySelectorAll(selector));
  return { window, reads, server, added, saved, $, $$, button: id => $('[data-payment-player="' + id + '"] .payment-trigger') };
}

(async () => {
  // Live: placed with the other payment sections, with only what needs the organizer in the open list.
  let page = boot(tonight(true));
  await tick();
  const section = page.$('.cashless-payments');
  assert.equal(page.$$('.sidebar > section').length, 2, 'one section for card and Venmo');
  assert.equal(section.querySelector('h2').firstChild.textContent, 'Cashless payments ');
  assert.ok(section.nextElementSibling.classList.contains('zeffy-passes'), 'just above the Zeffy play passes');
  assert.equal(section.querySelector('h2 .count').textContent, '2');
  assert.deepEqual(plain(page.$$('.cashless-payments > ul > li').map(li => li.getAttribute('data-clover-payment'))), ['B', 'C']);
  assert.match(page.$('.cashless-payments > p.hint').textContent, /1 matched, 2 to match by hand\. Checked/);
  assert.equal(page.$('.clover-matched-group').hidden, false);
  assert.equal(page.$('.clover-aside-group summary').textContent, 'Refunds and set aside (2)');
  assert.equal(page.$('.clover-aside-group li[data-clover-payment="R"] .clover-who').textContent, 'Refunded on Clover after it was matched: Credit taken back from Drew Lane');
  assert.equal(page.$('.clover-footer a').href, 'https://script.google.com/macros/s/X/dev?view=clover');

  // A recorded match is Credit ✓ on the player's own button, with when and how much.
  assert.equal(page.button('p1').textContent, 'Credit \u2713');
  assert.match(page.button('p1').title, /^Paid by credit \(Clover 7:02 PM, \$10\)/);
  assert.equal(page.button('p2').textContent, 'Payment');

  // The overpayment: the likely payer is ticked, the second player is offered, and the fees add up as they are ticked.
  const overpaid = () => page.$('li[data-clover-payment="B"]');
  const ticked = li => Array.from(li.querySelectorAll('input[data-player]')).filter(input => input.checked).map(input => input.getAttribute('data-player'));
  assert.deepEqual(plain(ticked(overpaid())), ['p2']);
  assert.equal(overpaid().querySelector('.clover-sum').textContent, 'Fees $10 of $15');
  assert.ok(overpaid().querySelector('.clover-sum').classList.contains('off'));
  overpaid().querySelector('input[data-player="p3"]').click();
  assert.deepEqual(plain(ticked(overpaid())), ['p2', 'p3']);
  assert.equal(overpaid().querySelector('.clover-sum').textContent, 'Fees $15 of $15');
  assert.ok(!overpaid().querySelector('.clover-sum').classList.contains('off'));
  assert.equal(page.window.document.activeElement.getAttribute('data-player'), 'p3', 'focus stays on the box just ticked');
  // One payment for two: whose card it is, starting with the card's known owner, and the card remembered as theirs.
  assert.equal(overpaid().querySelector('[data-clover-payer]').value, 'p2');
  assert.deepEqual(plain(Array.from(overpaid().querySelectorAll('[data-clover-payer] option')).map(option => option.textContent)), ['Not sure', 'Blake Stone', 'Casey Stone']);
  assert.equal(overpaid().querySelector('.clover-actions label').textContent, 'Remember as Blake Stone\u2019s card');
  assert.deepEqual(plain(Array.from(overpaid().querySelectorAll('select[aria-label="Someone else checked in tonight"] option')).map(option => option.textContent)), ['Someone else checked in\u2026', 'Drew Lane'],
    'everyone else checked in and unpaid can be chosen (Avery already paid)');

  // Matching sends one queued change; the players' buttons show Credit ✓ while it is on its way.
  overpaid().querySelector('.clover-actions button.small:not(.clover-aside)').click();
  await tick();
  const sent = page.server.filter(call => call.name === 'matchCloverPayment');
  assert.equal(sent.length, 1);
  assert.deepEqual(plain(sent[0].args), [DATE, 'B', ['p2', 'p3'], true, 'p2']);
  assert.match(page.$('.clover-matched-group li.saving').textContent, /Matching Blake Stone \+ Casey Stone/);
  assert.equal(page.button('p2').textContent, 'Credit \u2713');
  assert.ok(page.$('[data-payment-player="p2"]').classList.contains('unsynced'), 'not yet confirmed by Google');
  assert.equal(JSON.parse(page.window.localStorage.getItem('cttc-outbox-v1'))[0].fn, 'matchCloverPayment', 'kept on this device until Google confirms it');

  // Google confirms with the night as it now stands.
  const after = tonight(true);
  Object.assign(after.items[1], { state: 'matched', reason: 'hand', playerIds: ['p2', 'p3'], recorded: true, note: '' });
  sent[0].ok(after);
  await tick();
  assert.deepEqual(plain(page.$$('.cashless-payments > ul > li').map(li => li.getAttribute('data-clover-payment'))), ['C']);
  assert.match(page.$('.clover-matched-group summary').textContent, /Matched \(2\)/);
  assert.equal(page.window.localStorage.getItem('cttc-outbox-v1'), null);
  assert.ok(page.reads.filter(name => name === 'getPrivatePaymentOverview').length >= 2, 'the payment buttons are read again from Google');

  // One player picked from tonight's list, remembered by default.
  const unmatched = () => page.$('li[data-clover-payment="C"]');
  assert.equal(unmatched().querySelector('.clover-actions button').disabled, true, 'nothing to match until someone is ticked');
  unmatched().querySelector('input[data-player="p4"]').click();
  assert.equal(unmatched().querySelector('.clover-actions label input').checked, true, 'Remember this card is on');
  unmatched().querySelector('.clover-actions button').click();
  await tick();
  assert.deepEqual(plain(page.server.filter(call => call.name === 'matchCloverPayment')[1].args), [DATE, 'C', ['p4'], true]);

  // Undo sends its own change, and the button goes back to Payment while it is sent.
  page.$('.clover-matched-group li[data-clover-payment="A"] .clover-undo').click();
  await tick();
  assert.equal(page.button('p1').textContent, 'Payment');
  page.server.filter(call => call.name === 'matchCloverPayment')[1].ok(after);
  await tick();
  assert.deepEqual(plain(page.server.filter(call => call.name === 'unmatchCloverPayment')[0].args), [DATE, 'A']);

  // Not a desk fee.
  page = boot(tonight(true));
  await tick();
  page.$('li[data-clover-payment="C"] .clover-aside').click();
  await tick();
  assert.deepEqual(plain(page.server.filter(call => call.name === 'setAsideCloverPayment')[0].args), [DATE, 'C']);

  // A change Google turns down is reported, and the list is read again.
  page.server.filter(call => call.name === 'setAsideCloverPayment')[0].bad(new Error('This Clover payment is matched: undo the match first.'));
  await tick();
  assert.match(page.window.document.getElementById('sync-note').textContent, /Setting a Clover payment aside was not saved/);
  assert.ok(page.reads.filter(name => name === 'getCloverDesk').length >= 2);

  // Dry run: shows what it would do; nothing can be pressed and no button changes.
  page = boot(tonight(false));
  await tick();
  assert.match(page.$('p.hint[data-source="clover"]').textContent, /^Dry run/);
  assert.equal(page.$('.cashless-payments input, .cashless-payments .clover-undo'), null);
  assert.match(page.$('li[data-clover-payment="B"]').textContent, /Likely Blake Stone \(card used before\)/);
  assert.match(page.$('.clover-matched-group summary').textContent, /Would match \(1\)/);
  assert.match(page.$('.clover-matched-group li').textContent, /would be Credit, by card used before/);
  assert.equal(page.button('p1').textContent, 'Payment', 'nothing recorded, so no Credit');

  // A match changed by hand afterwards waits for the organizer, who can undo it.
  const changed = tonight(true);
  changed.items[0].changed = [{ playerId: 'p1', method: 'Venmo' }];
  page = boot(changed);
  await tick();
  assert.match(page.$('li[data-clover-payment="A"]').textContent, /Avery Park was matched to this payment, then marked Venmo by hand/);
  assert.ok(page.$('li[data-clover-payment="A"] .clover-undo'));

  // Paid by a known card, or ahead online, but not on tonight's lists: offered at the top of the section with RR and Open,
  // as Voice signups are. A match (made or, in the dry run, would be) and a payer whose amount needs a look count; a
  // payment no single player fits does not.
  const arriving = enabled => {
    const desk = tonight(enabled);
    Object.assign(desk.names, { p5: 'Emery Fox', p6: 'Finley Reyes', p7: 'Gray Moss', p8: 'Harper Lane' });
    Object.assign(desk.fees, { p5: 10, p6: 15, p7: 10, p8: 5 });
    desk.items.unshift(
      item('H', { state: 'matched', reason: 'prepay', playerIds: ['p8'], notCheckedIn: ['p8'], recorded: enabled, clock: '10:05 AM', net: 5, card: 'VISA ••4242', prepay: { kind: 'Under 18', name: 'Harper Lane' } }),
      item('E', { state: 'matched', reason: 'card', playerIds: ['p5'], notCheckedIn: ['p5'], recorded: enabled, clock: '7:10 PM' }),
      item('F', { state: 'needs-action', reason: 'name', payerId: 'p6', playerIds: ['p6'], note: 'Paid $10, fee is $15', clock: '7:08 PM' }),
      item('G', { note: 'No player found', suggestions: ['p7'], clock: '7:06 PM' }));
    return desk;
  };
  page = boot(arriving(true));
  await tick();
  const arrivals = page.$('.clover-arrivals');
  assert.equal(arrivals.previousElementSibling.tagName, 'H2', 'at the top of the section');
  assert.equal(arrivals.hidden, false);
  assert.equal(arrivals.querySelector('.clover-arrivals-title').textContent, 'Paid, not checked in (3)');
  assert.deepEqual(plain(page.$$('[data-clover-arrival]').map(li => li.getAttribute('data-clover-arrival'))), ['p8', 'p5', 'p6']);
  assert.match(page.$('[data-clover-arrival="p5"]').textContent, /Emery Fox.*Paid \$10 by card at 7:10 PM/);
  assert.match(page.$('[data-clover-arrival="p8"]').textContent, /Harper Lane.*Paid ahead online, \$5 \(Under 18\) at 10:05 AM/, 'paid ahead says so, with the fee they chose');
  assert.ok(page.$('[data-clover-rr="p8"]') && page.$('[data-clover-open="p8"]'), 'with RR and Open like the rest');
  assert.match(page.$('li[data-clover-payment="H"] .clover-card').textContent, /^Paid ahead online · VISA ••4242$/, 'the payment itself is marked paid ahead');
  // Paid ahead with the wrong fee: waits with the player ticked, and Remember this card starts off (a parent's card?).
  const wrongFee = tonight(true);
  wrongFee.items.unshift(item('W', { state: 'needs-action', reason: 'prepay', payerId: 'p1', playerIds: ['p1'], notePlayerId: 'p1', note: 'Paid ahead online as \u201cAvery Park\u201d (Member): paid $10, {player}\u2019s fee is $15. Check it, then Match.', prepay: { kind: 'Member', name: 'Avery Park' } }));
  const wrongPage = boot(wrongFee);
  await tick();
  const waiting = wrongPage.$('li[data-clover-payment="W"]');
  assert.match(waiting.textContent, /Paid ahead online as “Avery Park” \(Member\): paid \$10, Avery Park’s fee is \$15\. Check it, then Match\./);
  assert.equal(waiting.querySelector('input[type="checkbox"][value="p1"], input[type="checkbox"]').checked, true, 'the player is ticked');
  const rememberBox = [...waiting.querySelectorAll('label')].find(label => /Remember this card/.test(label.textContent));
  assert.equal(rememberBox.querySelector('input').checked, false, 'Remember this card starts off for a paid-ahead payment');
  page.$('[data-clover-open="p8"]').click();
  page.added.length = 0;
  assert.equal(page.$('[data-clover-rr="p5"]').title, 'Add Emery Fox to the RR draft');
  page.$('[data-clover-rr="p5"]').click();
  assert.deepEqual(plain(page.added), [['rr', 'p5', 'Clover payment']]);
  assert.deepEqual(plain(page.$$('[data-clover-arrival]').map(li => li.getAttribute('data-clover-arrival'))), ['p6'], 'gone once in RR');
  page.$('[data-clover-open="p6"]').click();
  assert.deepEqual(plain(page.added[1]), ['open', 'p6']);
  assert.equal(page.$('.clover-arrivals').hidden, true, 'everyone who paid is on a list');
  assert.equal(page.server.length, 0, 'adding someone changes no Clover payment');
  // The dry run offers them too: adding a player records nothing on Clover.
  page = boot(arriving(false));
  await tick();
  assert.deepEqual(plain(page.$$('[data-clover-arrival]').map(li => li.getAttribute('data-clover-arrival'))), ['p8', 'p5', 'p6']);
  // Someone already saved on the night is never offered, even before the desk has drawn its lists.
  const saved = arriving(true);
  saved.onNight = ['p1', 'p2', 'p3', 'p4', 'p6', 'p8'];
  page = boot(saved);
  await tick();
  assert.deepEqual(plain(page.$$('[data-clover-arrival]').map(li => li.getAttribute('data-clover-arrival'))), ['p5']);
  page = boot(arriving(false));
  await tick();
  // A payment being set aside is not anyone's.
  page.window.cttcOutbox.enqueue('clover:' + DATE + ':E', 'setAsideCloverPayment', [DATE, 'E']);
  await tick();
  assert.deepEqual(plain(page.$$('[data-clover-arrival]').map(li => li.getAttribute('data-clover-arrival'))), ['p8', 'p6']);

  // The organizer's Credit marks. A payment no card fits is ticked for the person marked Credit at about that time, with
  // why; a $20 one offers pairs whose fees add up; players marked Credit by hand come first among everyone else.
  const clues = tonight(true);
  clues.handMethods = { p4: 'credit' };
  clues.items = [
    item('L', { note: 'No player found', likely: 'p4', likelyAt: Date.parse('2026-09-29T02:03:00Z'), suggestions: ['p4'] }),
    item('W', { net: 20, amount: 20, note: 'No player found', pairs: [['p3', 'p1'], ['p1', 'p2']] }),
    item('O', { state: 'matched', reason: 'hand', playerIds: ['p2', 'p3'], recorded: true, offer: { payerId: 'p2', playerIds: ['p3'], times: 2 } })
  ];
  page = boot(clues);
  await tick();
  const likely = page.$('li[data-clover-payment="L"]');
  assert.deepEqual(plain(ticked(likely)), ['p4'], 'ticked to start with');
  assert.equal(likely.querySelector('.clover-likely').textContent, 'Likely Drew Lane: marked Credit at 7:03 PM, with no card payment yet');
  const twenty = () => page.$('li[data-clover-payment="W"]');
  assert.deepEqual(plain(Array.from(twenty().querySelectorAll('select[aria-label="Someone else checked in tonight"] optgroup')).map(group => [group.label, Array.from(group.children).map(option => option.textContent)])),
    [['Marked Credit by hand', ['Drew Lane']], ['Not paid yet', ['Avery Park']]], 'Blake and Casey are paid by payment O');
  assert.deepEqual(plain(Array.from(twenty().querySelectorAll('[data-clover-pair]')).map(choice => choice.textContent)), ['Casey Stone + Avery Park', 'Avery Park + Blake Stone']);
  twenty().querySelector('[data-clover-pair="p3,p1"]').click();
  assert.deepEqual(plain(ticked(twenty())), ['p3', 'p1'], 'one press ticks both');
  assert.equal(twenty().querySelector('[data-clover-payer]').value, '', 'whose card: not known yet');
  assert.equal(twenty().querySelector('.clover-actions label'), null, 'no card to remember until whose it is is chosen');
  twenty().querySelector('[data-clover-payer]').value = 'p3';
  twenty().querySelector('[data-clover-payer]').dispatchEvent(new page.window.Event('change'));
  assert.equal(twenty().querySelector('.clover-actions label').textContent, 'Remember as Casey Stone\u2019s card');
  twenty().querySelector('.clover-actions button.small:not(.clover-aside)').click();
  await tick();
  assert.deepEqual(plain(page.server.filter(call => call.name === 'matchCloverPayment').pop().args), [DATE, 'W', ['p3', 'p1'], true, 'p3']);
  // When a card has covered the same people before: offered at the top, saved only after Review and Confirm.
  const offer = () => page.$('.clover-offers .clover-offer');
  assert.equal(page.$('.clover-offers').previousElementSibling.className, 'clover-arrivals', 'at the top, under who paid but is not checked in');
  assert.equal(offer().querySelector('p').textContent, 'Blake Stone\u2019s card has paid for Casey Stone 2 times. Save that Blake Stone pays for them?');
  Array.from(offer().querySelectorAll('button')).find(node => node.textContent === 'Review').click();
  assert.match(offer().textContent, /Save \u201cBlake Stone pays for Casey Stone\u201d\? From the next check/);
  assert.equal(page.saved.length, 0, 'nothing saved before Confirm');
  Array.from(offer().querySelectorAll('button')).find(node => node.textContent === 'Confirm and save').click();
  await tick();
  assert.deepEqual(plain(page.saved), [['p2', ['p3']]]);
  assert.match(offer().textContent, /^Saved: Blake Stone pays for Casey Stone/);
  // Not now hides it on this device for the night.
  page = boot(clues);
  await tick();
  Array.from(offer().querySelectorAll('button')).find(node => node.textContent === 'Not now').click();
  assert.equal(page.$('.clover-offers').hidden, true);
  assert.deepEqual(JSON.parse(page.window.localStorage.getItem('cttc-clover-offers-v1')), { [DATE]: { 'p2>p3': true } }, 'kept for this date on this device, so a reload keeps it hidden');
  // In the dry run nothing is offered: saving a link changes what the desk records.
  const dry = JSON.parse(JSON.stringify(clues));
  dry.enabled = false;
  page = boot(dry);
  await tick();
  assert.equal(page.$('.clover-offers').hidden, true);

  // A Zeffy pass holder's card paying for someone else: whose card it is is shown and kept, never ticked; the card is
  // remembered as theirs, not as the player's it paid for.
  const passCard = tonight(true);
  passCard.items = [item('Z', { net: 5, amount: 5, state: 'needs-action', payerCovered: true, payerId: 'p2', reason: 'card', note: '{player} has a Zeffy play pass, so their card paid for someone else. Who?', notePlayerId: 'p2', suggestions: ['p3'] })];
  page = boot(passCard);
  await tick();
  const zeffyCard = () => page.$('li[data-clover-payment="Z"]');
  assert.match(zeffyCard().textContent, /Blake Stone has a Zeffy play pass, so their card paid for someone else\. Who\?/);
  assert.equal(zeffyCard().querySelector('input[data-player="p2"]'), null, 'the pass holder is not a box to tick');
  assert.deepEqual(plain(ticked(zeffyCard())), [], 'nobody ticked until the organizer says who');
  zeffyCard().querySelector('input[data-player="p3"]').click();
  assert.deepEqual(plain(Array.from(zeffyCard().querySelectorAll('[data-clover-payer] option')).map(option => option.textContent)), ['Not sure', 'Blake Stone (Zeffy pass)', 'Casey Stone']);
  assert.equal(zeffyCard().querySelector('[data-clover-payer]').value, 'p2');
  assert.equal(zeffyCard().querySelector('.clover-actions label').textContent, 'Remember as Blake Stone\u2019s card');
  zeffyCard().querySelector('.clover-actions button.small:not(.clover-aside)').click();
  await tick();
  assert.deepEqual(plain(page.server.filter(call => call.name === 'matchCloverPayment').pop().args), [DATE, 'Z', ['p3'], true, 'p2']);
  const passDry = JSON.parse(JSON.stringify(passCard));
  passDry.enabled = false;
  page = boot(passDry);
  await tick();
  assert.match(page.$('li[data-clover-payment="Z"]').textContent, /Blake Stone\u2019s card \(card used before\), paying for someone else/);
  // A card known as Blake's, with only someone else ticked: still remembered as Blake's.
  page = boot(tonight(true));
  await tick();
  const blakes = () => page.$('li[data-clover-payment="B"]');
  blakes().querySelector('input[data-player="p2"]').click();
  assert.deepEqual(plain(ticked(blakes())), [], 'Blake unticked');
  blakes().querySelector('input[data-player="p3"]').click();
  assert.equal(blakes().querySelector('[data-clover-payer]').value, 'p2');
  assert.equal(blakes().querySelector('.clover-actions label').textContent, 'Remember as Blake Stone\u2019s card');

  // Earlier nights: why someone is ticked, who else the card paid for, who usually pays by card, and whoever pays for a
  // ticked player offered as whose card it is.
  const pastNights = tonight(true);
  pastNights.usualCard = ['p4'];
  pastNights.payersOf = { p3: ['p2'] };
  pastNights.items = [item('H', { note: 'No player found', likely: 'p3', likelyWhy: 'history', suggestions: ['p3', 'p4'],
    history: [{ playerId: 'p3', dates: ['2026-09-14', '2026-09-21'] }, { playerId: 'p4', dates: ['2026-09-07'] }] })];
  page = boot(pastNights);
  await tick();
  const fromPast = () => page.$('li[data-clover-payment="H"]');
  assert.equal(fromPast().querySelector('.clover-likely').textContent, 'Likely Casey Stone: this card paid for them on Sep 14 and Sep 21');
  assert.match(fromPast().textContent, /This card paid before for Drew Lane \(Sep 7\)/);
  assert.equal(fromPast().querySelector('input[data-player="p4"]').closest('label').querySelector('.clover-usual').textContent, 'usually card');
  assert.deepEqual(plain(Array.from(fromPast().querySelectorAll('[data-clover-payer] option')).map(option => option.textContent)), ['Not sure', 'Blake Stone', 'Casey Stone'], 'Blake pays for Casey: maybe his card');
  assert.equal(fromPast().querySelector('[data-clover-payer]').value, '', 'not sure until the organizer says');
  assert.equal(fromPast().querySelector('.clover-actions label'), null, 'nothing remembered while not sure');

  // What the finalize confirmation says: payments still waiting, and Credit marks no Clover payment covers.
  const counted = tonight(true);
  counted.handMethods = { p4: 'credit', p1: 'credit' };
  page = boot(counted);
  await tick();
  assert.deepEqual(plain(page.window.cttcClover.openCount()), { payments: 2, credit: 1 }, 'B and C wait; Drew is marked Credit, Avery is covered by payment A');
  page = boot(tonight(false));
  await tick();
  assert.equal(page.window.cttcClover.openCount(), null, 'nothing in the dry run');

  // Credit chosen on a payment button: once Google has it, the section checks Clover again instead of waiting a minute.
  page = boot(tonight(true));
  await tick();
  const checks = () => page.reads.filter(name => name === 'getCloverDesk').length;
  const before = checks();
  page.window.cttcPayments.choose('p4', 'credit');
  await tick();
  assert.equal(checks(), before, 'not while the change is still on its way');
  page.server.filter(call => call.name === 'setSessionPayment').pop().ok('credit');
  await new Promise(resolve => setTimeout(resolve, 1700));
  assert.equal(checks(), before + 1, 'checked again once saved');

  // Not connected: says what to set.
  page = boot({ connected: false, enabled: false, date: DATE, problem: 'Add CLOVER_API_TOKEN in the script\'s Project Settings > Script Properties.' });
  await tick();
  assert.match(page.$('p.hint[data-source="clover"]').textContent, /^Clover is not connected: Add CLOVER_API_TOKEN/);

  // Venmo payments: the same section, built for Venmo, below Clover's. Recorded matches are Venmo ✓ on the buttons, the
  // note is shown with the players it names offered first, a payer not on tonight's lists is flagged with RR and Open,
  // and changes go through the queue as Venmo's own.
  const venmoItem = (id, extra) => item(id, Object.assign({ kind: 'venmo', card: 'Venmo Avery Park', cardholder: 'Avery Park', memo: '', named: [] }, extra));
  const venmoNight = enabled => Object.assign(quietVenmo(), { enabled, names: { p1: 'Avery Park', p2: 'Blake Stone', p3: 'Casey Stone', p4: 'Drew Lane', p5: 'Emery Fox' }, fees: { p1: 10, p2: 10, p3: 5, p4: 10, p5: 10 }, items: [
    venmoItem('venmo-1', { state: 'matched', reason: 'name', payerId: 'p1', playerIds: ['p1'], recorded: enabled, clock: '7:05 PM', memo: 'RR' }),
    venmoItem('venmo-2', { net: 5, amount: 5, cardholder: 'Morgan Stone', card: 'Venmo Morgan Stone', memo: 'for Casey tonight', named: ['p3'], likely: 'p3', likelyWhy: 'memo', note: 'No player has this Venmo name', suggestions: ['p3'] }),
    venmoItem('venmo-3', { state: 'matched', reason: 'venmo', payerId: 'p5', playerIds: ['p5'], notCheckedIn: ['p5'], recorded: enabled, cardholder: 'Emery Fox', card: 'Venmo Emery Fox', clock: '7:20 PM' })
  ] });
  page = boot(night(true, []), venmoNight(true));
  await tick();
  const venmo = page.$('.cashless-payments');
  assert.equal(venmo.querySelector('h2').firstChild.textContent, 'Cashless payments ');
  assert.equal(venmo.querySelector('h2 .count').textContent, '1');
  const memoItem = venmo.querySelector('li[data-clover-payment="venmo-2"]');
  assert.match(memoItem.querySelector('.clover-card').textContent, /^Morgan Stone$/, 'who paid, by their Venmo name');
  assert.equal(memoItem.querySelector('.clover-memo').textContent, '\u201cfor Casey tonight\u201d', 'with the note they wrote');
  assert.match(memoItem.textContent, /The note names Casey Stone/);
  assert.match(memoItem.querySelector('.clover-likely').textContent, /Likely Casey Stone: named in the note/);
  assert.deepEqual(plain(ticked(memoItem)), ['p3'], 'the player the note names at the amount is ticked');
  assert.ok([...memoItem.querySelectorAll('label')].some(label => /Remember this Venmo account/.test(label.textContent)));
  memoItem.querySelector('.clover-actions button.small:not(.clover-aside)').click();
  await tick();
  const venmoSent = page.server.filter(call => call.name === 'matchVenmoPayment');
  assert.deepEqual(plain(venmoSent[0].args), [DATE, 'venmo-2', ['p3'], true]);
  assert.equal(page.button('p3').textContent, 'Venmo \u2713', 'Venmo \u2713 on the button while it is on its way');
  assert.equal(page.server.filter(call => call.name === 'matchCloverPayment').length, 0, 'a Venmo match is never a Clover one');
  // Paid by Venmo, not on tonight's lists: flagged in the Venmo section, with RR and Open.
  assert.equal(venmo.querySelector('.clover-arrivals-title').textContent, 'Paid, not checked in (1)');
  assert.match(venmo.querySelector('[data-clover-arrival="p5"]').textContent, /Emery Fox.*Paid \$10 by Venmo at 7:20 PM/);
  page.added.length = 0;
  venmo.querySelector('[data-clover-rr="p5"]').click();
  assert.deepEqual(plain(page.added), [['rr', 'p5', 'Venmo payment']]);
  // A recorded Venmo match shows on the player's button with when and how much.
  const venmoOnly = venmoNight(true);
  page = boot(night(true, []), venmoOnly);
  await tick();
  assert.equal(page.button('p1').textContent, 'Venmo \u2713');
  assert.match(page.button('p1').title, /^Paid by venmo \(Venmo 7:05 PM, \$10\)/);
  page.window.cttcPayments.choose('p4', 'venmo');
  await tick();
  page.server.filter(call => call.name === 'setSessionPayment').pop().ok('venmo');
  await tick();
  assert.deepEqual(plain(page.window.cttcVenmo.openCount()), { payments: 1, credit: 1 }, 'for the finalize confirmation: one payment waits, and Drew is marked Venmo with no Venmo payment');
  // An email that says someone paid but cannot be read is said, so the organizer checks the Venmo app.
  const unread = venmoNight(true);
  unread.unreadable = 1;
  page = boot(night(true, []), unread);
  await tick();
  assert.match(page.$('p.hint[data-source="venmo"]').textContent, /^1 Venmo email on this date could not be read: check the Venmo app\./);

  // The dry run: nothing recorded, and Venmo matching is turned on from the section after a Review step.
  const cloverQuiet = night(true, []);
  page = boot(cloverQuiet, venmoNight(false));
  await tick();
  const dryVenmo = page.$('.cashless-payments');
  assert.match(dryVenmo.querySelector('p.hint[data-source="venmo"]').textContent, /^Dry run: the desk shows what it would match and records nothing until Venmo matching is turned on\. 3 Venmo payments on this date\./);
  assert.equal(page.button('p1').textContent, 'Payment', 'nothing on the buttons in the dry run');
  assert.match(dryVenmo.querySelector('li[data-clover-payment="venmo-1"]').textContent, /would be Venmo, by name on Venmo/);
  assert.equal(dryVenmo.querySelector('.clover-footer button:nth-child(2)').hidden, true, 'no Turn off while it is off');
  dryVenmo.querySelector('[data-venmo-switch="review"]').click();
  assert.match(dryVenmo.querySelector('.clover-switch p').textContent, /^Turn on Venmo matching\? From the next check/);
  assert.equal(page.saved.length, 0, 'nothing changes before Confirm');
  // Google now has the matches recorded as Venmo, as the payment buttons read back.
  cloverQuiet.handMethods = { p1: 'venmo', p5: 'venmo' };
  dryVenmo.querySelector('[data-venmo-switch="on"]').click();
  await tick();
  assert.deepEqual(plain(page.saved), [['setVenmoMatching', true, DATE]]);
  assert.equal(dryVenmo.querySelector('.clover-switch').hidden, true);
  assert.match(dryVenmo.querySelector('p.hint').textContent, /^2 matched, 1 to match by hand\./);
  assert.equal(page.button('p1').textContent, 'Venmo \u2713', 'the matches show on the buttons once on');
  const turnOffButton = [...dryVenmo.querySelectorAll('.clover-footer button')].find(node => node.textContent === 'Turn off Venmo matching');
  assert.equal(turnOffButton.hidden, false);
  turnOffButton.click();
  assert.match(dryVenmo.querySelector('.clover-switch p').textContent, /^Turn off Venmo matching\?/);
  dryVenmo.querySelector('[data-venmo-switch="off"]').click();
  await tick();
  assert.deepEqual(plain(page.saved[1]), ['setVenmoMatching', false, DATE]);
  // Clover has no switch here: it is CLOVER_ENABLED.
  assert.equal(page.$$('.clover-switch').length, 1);

  // Card and Venmo in one list: newest first, each marked, counted together, with All, Card and Venmo to show one kind.
  const at = (hour, minute) => Date.parse('2026-09-29T00:00:00Z') + (hour * 60 + minute) * 60000;
  const both = () => [night(true, [
    item('C1', { time: at(1, 0), note: 'No player found', suggestions: ['p2', 'p4'], pairs: [['p2', 'p4'], ['p1', 'p4']] }),
    item('C2', { time: at(2, 0), state: 'matched', reason: 'card', playerIds: ['p5'], notCheckedIn: ['p5'], recorded: true, clock: '7:00 PM' })
  ]), Object.assign(venmoNight(true), { items: [
    venmoItem('venmo-7', { time: at(1, 30), net: 5, amount: 5, note: 'No player has this Venmo name', cardholder: 'Morgan Stone' }),
    venmoItem('venmo-8', { time: at(1, 10), state: 'matched', reason: 'venmo', payerId: 'p5', playerIds: ['p5'], notCheckedIn: ['p5'], recorded: true, clock: '6:10 PM' }),
    venmoItem('venmo-9', { time: at(0, 50), net: 20, amount: 20, state: 'needs-action', reason: 'name', payerId: 'p2', playerIds: ['p2'], note: 'Paid $20, fee is $10' })
  ] })];
  const [cards, venmos] = both();
  cards.names.p5 = 'Emery Fox';
  page = boot(cards, venmos);
  await tick();
  const listed = () => plain(page.$$('.cashless-payments > ul > li').map(li => li.getAttribute('data-clover-payment')));
  assert.deepEqual(listed(), ['venmo-7', 'C1', 'venmo-9'], 'one list, newest first');
  assert.deepEqual(plain(page.$$('.cashless-payments > ul .clover-tag').map(tag => tag.textContent)), ['Venmo', 'Card', 'Venmo']);
  assert.equal(page.$('.cashless-payments h2 .count').textContent, '3');
  assert.match(page.$('.cashless-payments > p.hint').textContent, /^2 matched, 3 to match by hand\. Checked/);
  assert.equal(page.$('.clover-matched-group summary').textContent, 'Matched (2)');
  assert.equal(page.$$('[data-clover-arrival="p5"]').length, 1, 'someone who paid both ways is offered once');
  assert.match(page.$('[data-clover-arrival="p5"]').textContent, /by card at 7:00 PM/, 'by their latest payment');
  // Blake's Venmo waits for a look, so Blake is not suggested for the card payment, alone or in a pair.
  assert.deepEqual(plain(Array.from(page.$$('li[data-clover-payment="C1"] input[data-player]')).map(input => input.getAttribute('data-player'))), ['p4']);
  assert.deepEqual(plain(page.$$('li[data-clover-payment="C1"] [data-clover-pair]').map(choice => choice.getAttribute('data-clover-pair'))), ['p1,p4']);
  assert.deepEqual(plain(page.$$('.clover-kinds button').map(node => node.textContent)), ['All 3', 'Card 1', 'Venmo 2']);
  page.$('[data-kind="venmo"]').click();
  assert.deepEqual(listed(), ['venmo-7', 'venmo-9']);
  assert.equal(page.$('[data-kind="venmo"]').getAttribute('aria-pressed'), 'true');
  assert.equal(page.$('.clover-matched-group summary').textContent, 'Matched (1)');
  assert.equal(page.$('.cashless-payments h2 .count').textContent, '3', 'the count is always everything left');
  page.$('.clover-footer button').click();
  await tick();
  assert.deepEqual(listed(), ['venmo-7', 'venmo-9'], 'Refresh keeps the kind chosen');
  page.$('[data-kind=""]').click();
  assert.deepEqual(listed(), ['venmo-7', 'C1', 'venmo-9']);
  // A card match is saved as a card match, from the same list.
  page.$('li[data-clover-payment="C1"] input[data-player="p4"]').click();
  page.$('li[data-clover-payment="C1"] .clover-match').click();
  await tick();
  assert.equal(page.button('p4').textContent, 'Credit \u2713');
  assert.deepEqual(plain(page.server.filter(call => /match(Clover|Venmo)Payment/.test(call.name)).map(call => call.name)), ['matchCloverPayment']);
  // One source out of reach: it says so, and the other carries on.
  page = boot({ connected: false, enabled: false, date: DATE, problem: 'Clover did not answer.' }, both()[1]);
  await tick();
  assert.match(page.$('p.hint[data-source="clover"]').textContent, /^Clover is not connected: Clover did not answer\./);
  assert.deepEqual(listed(), ['venmo-7', 'venmo-9']);
  assert.match(page.$('.cashless-payments > p.hint').textContent, /^1 matched, 2 to match by hand/);
  assert.equal(page.$('.clover-kinds').hidden, true, 'nothing to choose between');
  // Venmo still in its dry run beside a live Clover: each payment says which it is, and only the live ones count.
  const half = both()[1];
  half.enabled = false;
  half.items.forEach(entry => { entry.recorded = false; });
  page = boot(both()[0], half);
  await tick();
  assert.equal(page.$('.cashless-payments h2 .count').textContent, '1');
  assert.equal(page.$('.clover-matched-group summary').textContent, 'Matched (1), would match (1)');
  assert.match(page.$('p.hint[data-source="venmo"]').textContent, /^Dry run: .* 3 Venmo payments on this date\./);

  opened.forEach(window => window.close());
  console.log('Clover section checks passed');
})().catch(error => { console.error(error); process.exit(1); });
