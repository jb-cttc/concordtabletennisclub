const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// A syntax slip in one inline script silently disables only that feature in the browser, so parse every block.
let blocks = 0;
for (const file of ['Index.html', 'Ask.html', 'Organizer.html', 'Print.html', 'EqualizerPrint.html', 'Equalizer.html', 'EqualizerGuide.html', 'Standings.html', 'Clover.html', 'PlayerBoard.html', 'VolunteerAdminPage.html', 'EmailListPage.html']) {
  const html = fs.readFileSync(path.join(__dirname, file), 'utf8');
  for (const match of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    blocks += 1;
    try {
      new Function(match[1]);
    } catch (error) {
      assert.fail(file + ' has an inline script with a syntax error: ' + error.message + '\n' + match[1].slice(0, 80));
    }
  }
}
// The Player board's own page and its logo show are kept as text here and run in the board's window.
for (const [file, id] of [['PlayerBoard.html', 'player-board-page'], ['PlayerBoardIntro.html', 'player-board-intro']]) {
  const html = fs.readFileSync(path.join(__dirname, file), 'utf8');
  const match = html.match(new RegExp('<script type="text/plain" id="' + id + '">([\\s\\S]*?)</script>'));
  assert.ok(match, file + ' holds ' + id);
  blocks += 1;
  try { new Function(match[1]); } catch (error) { assert.fail(file + ', ' + id + ': ' + error.message); }
}
assert.ok(blocks >= 12, 'expected to find the desk inline scripts');
console.log('Inline script syntax checks passed: ' + blocks + ' blocks');
