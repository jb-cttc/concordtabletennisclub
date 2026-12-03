// The Correct a result window (CorrectResultWindow.html) on the whole-desk simulator: the real page and server files.
// What the confirm step shows is what Google ends up holding, and nothing changes before Confirm. Synthetic players only.
const assert = require('node:assert/strict');
const sim = require('../scripts/lib/desk-sim');

const DATE = '2026-10-14';
const SESSION = 'session-' + DATE;
const run = (world, ms) => world.clock.run(ms);

(async () => {
  const world = sim.createWorld({ seed: 41, players: 8 });
  const tab = world.device().open();
  await run(world, 15000);
  world.players.slice(0, 3).forEach(p => tab.addPlayer(p.player_id));
  await run(world, 20000);
  const button = tab.$('#correct-result');
  assert.equal(button.hidden, true, 'no Correct a result before the night is finalized');
  for (let i = 0; i < tab.matchCount(); i += 1) {
    tab.scoreMatch(i, 'one', 1);
    await run(world, 4000);
  }
  await run(world, 20000);
  tab.finalize();
  await run(world, 60000);
  assert.equal(sim.googleSession(world, DATE).status, 'finalized');
  assert.equal(button.hidden, false, 'the button shows beside the lock on a finalized round robin');
  // A finalized night dims the workspace and stops clicks on it (.locked); the button must be exempt, as the lock is.
  // pointer-events is inherited from .locked; the page's styles decide what a person can click.
  const clickable = node => tab.window.getComputedStyle(node).pointerEvents !== 'none';
  assert.ok(tab.$('.workspace').classList.contains('locked'), 'the finalized night is locked');
  assert.equal(clickable(tab.$('#finalize')), true, 'the lock can be clicked');
  assert.equal(clickable(button), true, 'Correct a result can be clicked on a locked night');
  assert.equal(clickable(tab.$('#save')), false, 'while Save to Sheets cannot (the check sees the lock)');

  const box = tab.$('.correct-result');
  tab.click(button);
  assert.equal(box.hidden, false);
  const form = box.querySelector('form');
  const select = form.elements.match;
  const target = sim.googleSession(world, DATE).matches[0];
  assert.ok(Array.from(select.options).some(option => option.value === target.matchId), 'every match is listed');
  select.value = target.matchId;
  select.dispatchEvent(new tab.window.Event('change', { bubbles: true }));
  assert.equal(form.elements.one.value, String(target.playerOneGames), 'the recorded score is filled in');
  // The same score is refused on the page, before asking Google.
  tab.click(box.querySelector('[data-correct-review]'));
  assert.match(box.querySelector('[data-step="pick"] .player-editor-error').textContent, /already recorded/);

  const ratingsBefore = Object.fromEntries(world.server.rows('Players').map(row => [row.player_id, Number(row.current_rating)]));
  const winnerGames = Math.max(target.playerOneGames, target.playerTwoGames);
  form.elements.one.value = String(target.playerTwoGames);
  form.elements.two.value = String(target.playerOneGames);
  tab.click(box.querySelector('[data-correct-review]'));
  await run(world, 5000);
  const confirmStep = box.querySelector('[data-step="confirm"]');
  assert.equal(confirmStep.hidden, false, 'Review shows the confirm step');
  const shown = Array.from(confirmStep.querySelectorAll('.player-editor-changes li')).map(li => li.textContent);
  assert.match(shown[0], /^Score/);
  assert.match(shown[1], /^Winner/);
  const ratingRows = shown.filter(text => /^Rating: /.test(text));
  assert.equal(ratingRows.length, 2, 'both players\' ratings are shown');
  assert.deepEqual(Object.fromEntries(world.server.rows('Players').map(row => [row.player_id, Number(row.current_rating)])), ratingsBefore, 'Review changes nothing');
  assert.equal(world.server.rows('Matches').find(row => row.match_id === target.matchId).player_one_games, target.playerOneGames);

  tab.click(box.querySelector('[data-correct-confirm]'));
  await run(world, 20000);
  assert.equal(box.hidden, true, 'the window closes once Google confirms');
  const match = world.server.rows('Matches').find(row => row.match_id === target.matchId);
  assert.deepEqual([match.player_one_games, match.player_two_games], [target.playerTwoGames, target.playerOneGames]);
  assert.equal(Math.max(match.player_one_games, match.player_two_games), winnerGames);
  // The handshake: each rating the confirm step showed is the rating Google now holds, and the record says the same.
  const names = Object.fromEntries(world.players.map(p => [p.display_name, p.player_id]));
  const players = Object.fromEntries(world.server.rows('Players').map(row => [row.player_id, Number(row.current_rating)]));
  ratingRows.forEach(text => {
    const found = /^Rating: (.+?)(\d+) → (\d+)$/.exec(text);
    assert.ok(found, 'a rating row reads name, before and after: ' + text);
    const id = names[found[1]];
    assert.equal(Number(found[2]), ratingsBefore[id]);
    assert.equal(players[id], Number(found[3]), 'Google holds the rating the confirm step showed');
  });
  const records = world.server.rows('ResultCorrections');
  assert.equal(records.length, 1);
  assert.equal(records[0].session_id, SESSION);
  assert.equal(Number(records[0].revision_after), Number(records[0].revision_before) + 1);
  const session = sim.googleSession(world, DATE);
  assert.equal(session.status, 'finalized', 'the night stays finalized');
  assert.equal(Number(session.revision), Number(records[0].revision_after));
  assert.equal(box.querySelector('[data-step="confirm"] .player-editor-error').textContent, '');
  assert.match(tab.status(), /Result corrected: .* won/);
  assert.match(tab.status(), /with this night's publication, which is still waiting/, 'finalized a moment ago, the night\'s own publication carries the correction');
  assert.ok(world.server.audit.some(entry => entry.action === 'result_corrected'));
  assert.deepEqual(tab.errors, [], 'no page errors');
  console.log('Correct a result window checks passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
