// Films the logo show (apps-script/PlayerBoardIntro.html) for computers whose graphics cannot draw it smoothly:
//
//   node scripts/film-logo-show.js [--frames <folder outside the repository>]
//
// It draws every frame with the show's own code, 60 for each second, writes them as assets/logo-show.mp4, and puts the
// film's fingerprint and the outline of the burn (so the board can appear behind the flames) in PlayerBoardIntro.html.
// Run it after any change to how the show is drawn: check-player-board.cjs fails until the film matches. About 5 minutes;
// frames already in the folder are used again, so start with an empty one. Needs Playwright and ffmpeg.
//
//   node scripts/film-logo-show.js --short
//
// Only makes the short copy again (a few seconds): the last part of the film, small, a little faster and dark once the
// flames are gone, for the Club Night Guide (docs/storyboard/journey.js). The full run makes it too.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const SOURCE = path.join(ROOT, 'apps-script', 'PlayerBoardIntro.html');
const FILM = path.join(ROOT, 'assets', 'logo-show.mp4');
const SHORT = path.join(ROOT, 'assets', 'logo-show-short.mp4');
const WIDTH = 1920, HEIGHT = 1080, FPS = 60, WORKERS = 3;
// The burn's outline: a line of points down the picture every second frame, each two base-36 digits (0 to SPAN) across it.
const ROWS = 80, EVERY = 2, SPAN = 1295;

// How the show is drawn, without how it is played: what the film is of.
function drawing(html) {
  const from = html.indexOf('  var LOGO = {'), to = html.indexOf('  // ---- Playing it ----');
  if (from < 0 || to < from) throw new Error('PlayerBoardIntro.html: the drawing was not found');
  return html.slice(from, to);
}
function fingerprint(html) { return crypto.createHash('sha256').update(drawing(html)).digest('hex').slice(0, 12); }

async function stagePage(browser, html) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.setContent('<body></body>');
  await page.addScriptTag({ content: html.replace(/^<script[^>]*>/, '').replace(/<\/script>\s*$/, '') });
  return page;
}
const frameFile = (folder, index) => path.join(folder, 'f' + String(index).padStart(5, '0') + '.png');

async function drawFrames(browser, html, folder, count, first) {
  const page = await stagePage(browser, html);
  await page.evaluate(([w, h]) => { window.c = document.createElement('canvas'); window.c.width = w; window.c.height = h; }, [WIDTH, HEIGHT]);
  for (let i = first; i < count; i += WORKERS) {
    if (fs.existsSync(frameFile(folder, i))) continue;
    const data = await page.evaluate(t => {
      window.cttcBoardIntro.still(window.c, t);
      return window.c.toDataURL('image/png').split(',')[1];
    }, (i + 0.5) / FPS);
    fs.writeFileSync(frameFile(folder, i) + '.part', Buffer.from(data, 'base64'));
    fs.renameSync(frameFile(folder, i) + '.part', frameFile(folder, i));
  }
  await page.close();
}

// Where the picture ends on each row, frame by frame, from the moment the scene starts to burn away.
async function outline(browser, folder, count, first) {
  const page = await browser.newPage();
  let text = '';
  for (let i = first; i < count; i += EVERY) {
    const png = fs.readFileSync(frameFile(folder, i)).toString('base64');
    const ends = await page.evaluate(async ([data, rows]) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const w = image.width, h = image.height, canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, w, h).data, out = [];
      for (let r = 0; r <= rows; r += 1) {
        const y = Math.min(h - 1, Math.round(r * h / rows));
        let end = 0, gap = 0;
        // The first real gap ends the picture; sparks and loose flames past it are left out.
        for (let x = 0; x < w && gap < 10; x += 1) { if (pixels[(y * w + x) * 4 + 3] > 127) { end = x + 1; gap = 0; } else gap += 1; }
        out.push(end / w);
      }
      return out;
    }, [png, ROWS]);
    // The whole picture has burnt: one empty line ends the outline.
    const line = ends.map(end => Math.round(end * SPAN).toString(36).padStart(2, '0')).join('');
    text += line;
    if (/^0+$/.test(line)) break;
  }
  await page.close();
  return text;
}

function run(command, args) {
  return new Promise((done, fail) => spawn(command, args, { stdio: 'inherit' }).on('error', fail).on('exit', code => code ? fail(new Error(command + ' stopped with ' + code)) : done()));
}

const shorten = () => run('ffmpeg', ['-v', 'error', '-y', '-ss', '6', '-i', FILM, '-vf', 'setpts=PTS/1.25,fps=30,scale=800:-2', '-c:v', 'libx264', '-preset', 'slow', '-crf', '30', '-movflags', '+faststart', '-an', SHORT]);

async function main() {
  if (process.argv.includes('--short')) return shorten();
  const at = process.argv.indexOf('--frames');
  const folder = path.resolve(at > 0 ? process.argv[at + 1] : fs.mkdtempSync(path.join(os.tmpdir(), 'cttc-logo-show-')));
  if (folder.startsWith(ROOT + path.sep)) throw new Error('Keep the frames outside the repository.');
  fs.mkdirSync(folder, { recursive: true });
  const html = fs.readFileSync(SOURCE, 'utf8');
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  let burn = '', from = 0;
  try {
    const page = await stagePage(browser, html);
    const times = await page.evaluate(() => window.cttcBoardIntro.times);
    await page.close();
    const count = Math.ceil(times.end * FPS);
    await Promise.all(Array.from({ length: WORKERS }, (_, worker) => drawFrames(browser, html, folder, count, worker)));
    console.log(count + ' frames in ' + folder);
    from = Math.floor((times.reveal - 0.4) * FPS / EVERY) * EVERY;
    burn = await outline(browser, folder, count, from);
  } finally { await browser.close(); }
  // Where the picture has holes (the burn) the film is nearly black, like the smoke.
  await run('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', path.join(folder, 'f%05d.png'),
    '-filter_complex', 'color=c=0x0b0a10:s=' + WIDTH + 'x' + HEIGHT + ':r=' + FPS + '[b];[b][0:v]overlay=shortest=1:format=auto,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-x264-params', 'aq-mode=3:keyint=60', '-movflags', '+faststart', '-an', FILM]);
  await shorten();
  const line = "  var FILM = { of: '" + fingerprint(html) + "', rows: " + ROWS + ', every: ' + EVERY / FPS + ', from: ' + (from + 0.5) / FPS + ", edge: '" + burn + "' };";
  const next = html.replace(/^ {2}var FILM = \{.*\};$/m, () => line);
  if (!next.includes(line)) throw new Error('PlayerBoardIntro.html: the FILM line was not found');
  fs.writeFileSync(SOURCE, next);
  console.log('assets/logo-show.mp4: ' + (fs.statSync(FILM).size / 1e6).toFixed(1) + ' MB; burn outline ' + burn.length + ' characters');
}

module.exports = { fingerprint };
if (require.main === module) main().catch(error => { console.error(error.message || error); process.exit(1); });
