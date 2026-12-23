// Writes data/latest-round-robin.json: the newest round robin's results on their own, for the home page. It is the same
// record as in the year's session details file, which is hundreds of times larger. An Equalizer has its own results.
'use strict';

const fs = require('fs');
const path = require('path');
const { latestSessionDate } = require('./build-session-email');

const DATA_DIR = path.join(__dirname, '..', 'data');
const OUTPUT = path.join(DATA_DIR, 'latest-round-robin.json');

function buildLatestResults() {
  const date = latestSessionDate();
  if (!date) throw new Error('No latest session date is available.');
  const sessions = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'session-details-' + date.slice(0, 4) + '.json'), 'utf8'));
  const session = sessions.find(function (s) { return s.date === date && s.variant !== 'equalizer'; });
  if (!session) throw new Error('No round robin results for ' + date + '.');
  return session;
}

module.exports = { buildLatestResults };

if (require.main === module) {
  const latest = buildLatestResults();
  fs.writeFileSync(OUTPUT, JSON.stringify(latest) + '\n');
  console.log('Wrote ' + path.relative(process.cwd(), OUTPUT) + ' for ' + latest.date);
}
