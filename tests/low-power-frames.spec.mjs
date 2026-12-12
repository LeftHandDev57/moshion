// Scenario (shCode #193): in Low Power Mode (a phone, or a Chromebook on battery saver) the browser throttles requestAnimationFrame to
// about 30 ticks a second, and the loop ran ONE game frame per tick, so every game ran at half speed. Every unit in this engine is per
// FRAME, so a game is the same game at any display rate: when ticks come late and the machine has time to spare, the engine now runs the
// frames that are due (at most 3 a tick) and paints once.
//
// What has to hold:
//   - 60 Hz, 144 Hz and a plain 30 Hz screen: 60 game frames a second, the same as before;
//   - a throttled 30 Hz tick: still 60 game frames a second (it ran 30), and the game state at frame N is the same as at 60 Hz;
//   - a machine that is genuinely slow (each frame takes 25 ms) does NOT run ahead: it slows down, as before;
//   - a tab that comes back after seconds away runs one frame, not a burst;
//   - noLoop() inside a frame stops the frames still due that tick;
//   - frameRate() still reports the game's rate.
// Exercises the REAL surface (browser runner). Exit 0 only if every check prints PASS.
import { launch, serve, runSketch, captureErrors, frameErrors } from './harness.mjs';

const results = [];
function check(name, pass, detail) {
  results.push([name, pass, typeof detail === 'string' ? detail : JSON.stringify(detail)]);
}

const browser = await launch();
const srv = await serve(8257);

// Make requestAnimationFrame tick every `ms` milliseconds (null = the browser's own), as Low Power Mode does. `gapAt` holds one tick back
// for `gapMs` once, like a hidden tab coming back.
async function scenario(label, { ms = null, gapMs = 0, code, seconds = 3 }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = captureErrors(page);
  if (ms) {
    await page.addInitScript(`(() => {
      const ms = ${ms}; let gapLeft = ${gapMs};
      window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), gapLeft > 0 && (window.__gap === true) ? (gapLeft = 0, ${gapMs}) : ms);
    })();`);
  }
  const frame = await runSketch(page, srv.base, code);
  const r0 = await frame.evaluate(() => window.__result());
  await page.waitForTimeout(seconds * 1000);
  const r1 = await frame.evaluate(() => window.__result());
  // frames counted over exactly the `seconds` measured (the sketch also ran during the harness's start-up wait)
  const r = { ...r1, frames: r1.frames - r0.frames };
  const errs = [...errors, ...(await frameErrors(page))];
  check(`${label}: no errors`, errs.length === 0, errs);
  await page.close();
  return { r };
}

const COUNT = `
  function setup() {
    new Canvas(400, 300);
    world.gravity.y = 10;
    ball = new Sprite(200, 20, 20);        // falls: its height at frame N does not depend on how the frames were scheduled
    runner = new Sprite(20, 200, 10, 'kinematic'); runner.vel.x = 3;
    box = new Sprite(100, 100, 40, 40, 'static'); box.color = 'red';   // painted by the engine, after draw()
    frames = 0; at120 = null; rates = [];
    window.__result = () => ({ frames, frameCount, runnerX: Math.round(runner.x), at120, rate: Math.round(frameRate()),
      pixel: Array.from(document.querySelector('canvas').getContext('2d').getImageData(100, 100, 1, 1).data).slice(0, 3) });
  }
  function update() {
    frames++;
    if (frames === 120) at120 = { y: Math.round(ball.y * 100) / 100, x: Math.round(runner.x * 100) / 100 };
  }
  function draw() { background('#222'); }
`;

// ---- the display rates -------------------------------------------------------------------------------
const sixty = (await scenario('60 Hz screen', { code: COUNT })).r;
const fps144 = (await scenario('144 Hz screen', { ms: 7, code: COUNT })).r;
const plain30 = (await scenario('30 Hz screen, no spare time asked', { ms: 33, code: COUNT })).r;
check('60 Hz: about 60 game frames a second (170-190 in 3 s)', sixty.frames >= 160 && sixty.frames <= 195, sixty);
check('144 Hz: still about 60 game frames a second, not 144', fps144.frames >= 160 && fps144.frames <= 195, fps144);
check('a 30 Hz tick: the game still runs 60 frames a second (it used to run 30)', plain30.frames >= 150 && plain30.frames <= 195, plain30);
check('...and a game at frame 120 is in the same place at 30 Hz as at 60 Hz (the same game)', JSON.stringify(plain30.at120) === JSON.stringify(sixty.at120), [plain30.at120, sixty.at120]);
check('...and at 144 Hz', JSON.stringify(fps144.at120) === JSON.stringify(sixty.at120), [fps144.at120, sixty.at120]);
check('the picture is painted at a 30 Hz tick: the red box is on the canvas (a skipped paint would leave the draw() background)', plain30.pixel[0] > 200 && plain30.pixel[1] < 60 && plain30.pixel[2] < 60, plain30.pixel);
check('frameRate() reads the game rate under a 30 Hz tick (50-70), not 30', plain30.rate >= 50 && plain30.rate <= 70, plain30);

// ---- an on-time tick owes exactly one frame, and ordinary jank is not "caught up" -----------------------------
{
  const code = `
    function setup() { new Canvas(200, 200); seen = []; last = -1; bad = 0; window.__result = () => ({ frames: frameCount, bad, frameCount }); }
    function update() { if (last >= 0 && frameCount - last !== 1) bad++; last = frameCount; }
    function draw() { background('#222'); }
  `;
  const r = (await scenario('60 Hz exactly once per frame', { code, seconds: 2 })).r;
  check('at 60 Hz every frame is the next one: frameCount never jumps by two in a tick (the old loop ran exactly one per tick)', r.bad === 0 && r.frames > 80, r);
  const j = (await scenario('a 25 ms tick', { ms: 25, code, seconds: 2 })).r;
  check('a tick that is only 25 ms apart (about 1.5 frames, ordinary jank) runs one frame, as it always did: no double frames', j.bad === 0, j);
}

// ---- a genuinely slow machine must still slow down, not run ahead ------------------------------------------
const SLOW = COUNT.replace('frames++;', 'frames++; { const t = performance.now(); while (performance.now() - t < 25); }');
const slow = (await scenario('slow machine at a 30 Hz tick', { ms: 33, code: SLOW })).r;
check('a frame that takes 25 ms at a 30 Hz tick runs one frame a tick (no catching up): at most 100 in 3 s', slow.frames <= 100, slow);
// A game that costs 8 ms a frame has room for two in a 33 ms tick (it used to be stuck at half speed); one that costs 14 ms does not.
const MODERATE = COUNT.replace('frames++;', 'frames++; { const t = performance.now(); while (performance.now() - t < 8); }');
const moderate = (await scenario('8 ms frames at a 30 Hz tick', { ms: 33, code: MODERATE })).r;
check('a game that costs 8 ms a frame catches up too at a 30 Hz tick (at least 150 frames in 3 s)', moderate.frames >= 150, moderate);
const HEAVY = COUNT.replace('frames++;', 'frames++; { const t = performance.now(); while (performance.now() - t < 14); }');
const heavy = (await scenario('14 ms frames at a 30 Hz tick', { ms: 33, code: HEAVY })).r;
check('a game that costs 14 ms a frame does not: no more than one frame a tick (at most 100 in 3 s)', heavy.frames <= 100, heavy);
const slow60 = (await scenario('slow machine at 60 Hz', { code: SLOW })).r;
check('a slow machine at 60 Hz is no faster than before (25 ms a frame: at most 130 in 3 s)', slow60.frames <= 130, slow60);

// ---- a hidden tab coming back --------------------------------------------------------------------------
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.addInitScript(`(() => { const real = window.requestAnimationFrame.bind(window); window.__hold = 0;
    window.requestAnimationFrame = (cb) => real((t) => { if (window.__hold > performance.now()) { setTimeout(() => cb(performance.now()), window.__hold - performance.now()); } else cb(t); }); })();`);
  const frame = await runSketch(page, srv.base, COUNT);
  await page.waitForTimeout(1500);
  const before = await frame.evaluate(() => window.__result().frames);
  await frame.evaluate(() => { window.__hold = performance.now() + 3000; });   // the next tick comes 3 s late
  await page.waitForTimeout(3300);
  const after = await frame.evaluate(() => window.__result().frames);
  const gained = after - before;
  // 3.3 s: about 3 s of nothing, then the frames since. A burst to catch up the missing 3 s would be about 180 more.
  check('a tab that was away for 3 s does not run a burst of frames when it comes back (fewer than 40 in the 3.3 s)', gained < 40, { before, after, gained });
  await page.close();
}

// ---- noLoop() inside a frame stops the frames still due ------------------------------------------------------
{
  const code = `
    function setup() { new Canvas(200, 200); n = 0; window.__result = () => ({ n, frameCount }); }
    function update() { n++; if (n === 10) noLoop(); }
    function draw() { background('#222'); }
  `;
  const r = (await scenario('noLoop', { ms: 100, code, seconds: 2 })).r;     // a tick every 100 ms owes 3 frames each
  check('noLoop() at frame 10 stops at exactly frame 10, even when a tick owes several frames', r.n === 10 && r.frameCount === 10, r);
}

await browser.close();
srv.close();

let failed = 0;
for (const [name, pass, detail] of results) {
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : '  ' + detail}`);
  if (!pass) failed++;
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
