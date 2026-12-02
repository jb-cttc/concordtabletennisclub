'use strict';
// Run: npm run desk:release [-- "what changed"]     (or -- --check: run every check, change nothing)
// Releases the desk to the live /exec link, after the merged main has been pushed to /dev and checked there
// (README, Deploying the desk). It refuses unless this checkout is origin/main with no local changes in apps-script/
// and Google's /dev code is exactly apps-script/. Then it creates an Apps Script version, reads its number from clasp's
// own "Created version N" line, redeploys the existing deployment that desk.html frames, and asks Google's API that
// the deployment is now on N. Prints one line to record: commit, version, deployment.
// Uses the clasp sign-in (~/.clasprc.json) and .claude/google-api.py, as npm run desk:google does.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DESK = path.join(ROOT, 'apps-script');
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd: cwd || ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const fail = message => { console.error('desk:release stopped: ' + message); process.exit(1); };

// 1. Only merged code: this checkout is origin/main, with nothing changed in apps-script/.
run('git', ['fetch', '-q', 'origin', 'main']);
const head = run('git', ['rev-parse', 'HEAD']).trim();
if (head !== run('git', ['rev-parse', 'origin/main']).trim()) fail('this checkout is not origin/main. Check out the merged main first.');
if (run('git', ['status', '--porcelain', '--', 'apps-script']).trim()) fail('apps-script/ has local changes.');

// 2. Google's /dev code is exactly apps-script/ (the files clasp pushes): push and check /dev first.
const scriptId = JSON.parse(fs.readFileSync(path.join(DESK, '.clasp.json'), 'utf8')).scriptId;
const ignored = new Set(fs.readFileSync(path.join(DESK, '.claspignore'), 'utf8').split('\n').map(s => s.trim()).filter(Boolean));
const local = fs.readdirSync(DESK).filter(f => /\.(js|gs|html|json)$/.test(f) && !f.startsWith('.') && !ignored.has(f)).sort();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-release-'));
try {
  run('clasp', ['clone', scriptId], tmp);
  const google = fs.readdirSync(tmp).filter(f => !f.startsWith('.')).sort();
  const missing = local.filter(f => google.indexOf(f) < 0);
  const extra = google.filter(f => local.indexOf(f) < 0);
  const differ = local.filter(f => google.indexOf(f) >= 0 && !fs.readFileSync(path.join(tmp, f)).equals(fs.readFileSync(path.join(DESK, f))));
  if (missing.length || extra.length || differ.length) {
    fail('Google /dev is not this commit (' + [missing.length ? 'not on Google: ' + missing.join(', ') : '', extra.length ? 'only on Google: ' + extra.join(', ') : '', differ.length ? 'different: ' + differ.join(', ') : ''].filter(Boolean).join('; ') +
      '). Push the merged main with clasp push from apps-script/, check /dev, then run this again.');
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

// 3. The live deployment: the one desk.html frames.
const match = /https:\/\/script\.google\.com\/macros\/s\/(AKfycb[\w-]+)\/exec/.exec(fs.readFileSync(path.join(ROOT, 'desk.html'), 'utf8'));
if (!match) fail('no /exec deployment found in desk.html.');
const deployment = match[1];

// --check: every check above, then stop before changing anything on Google.
const args = process.argv.slice(2);
if (args.includes('--check')) { console.log('Ready to release ' + head.slice(0, 7) + ' to ' + deployment.slice(0, 12) + '… (checked only; nothing changed).'); process.exit(0); }

// 4. Version, read from clasp's own line, then redeploy that deployment to it.
const subject = run('git', ['log', '-1', '--format=%s']).trim();
const description = (args[0] || subject).slice(0, 80) + ' (' + head.slice(0, 7) + ')';
const created = /Created version (\d+)/.exec(run('clasp', ['version', description], DESK));
if (!created) fail('clasp did not say which version it created; nothing was redeployed.');
const version = created[1];
run('clasp', ['redeploy', deployment, '-V', version, '-d', description], DESK);

// 5. Ask Google, not clasp, which version the live deployment is on.
const listed = JSON.parse(run('python3', ['-I', path.join(ROOT, '.claude', 'google-api.py'), 'https://script.googleapis.com/v1/projects/' + scriptId + '/deployments']));
const live = (listed.deployments || []).filter(d => d.deploymentId === deployment)[0];
const now = live && live.deploymentConfig && String(live.deploymentConfig.versionNumber);
if (now !== version) fail('Google says the live deployment is on version ' + now + ', not ' + version + '. Check it now: clasp redeploy ' + deployment.slice(0, 12) + '… -V ' + version);
console.log('Released ' + head.slice(0, 7) + ' as version ' + version + ' on ' + deployment.slice(0, 12) + '… (' + description + '). Check it: npm run desk:google -- --exec');
