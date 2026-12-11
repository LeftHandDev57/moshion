// Scenario: syncTimer(fn, ms, repeat?) and asyncTimer(fn, ms, repeat?).
//   syncTimer: fires once after ms on the game clock, repeats when asked, stop() and active, never in the
//   frame that made it, pauses with noLoop() (asyncTimer does not), at most once per frame, plain-words
//   argument errors. asyncTimer: once, repeat, stop().
// Exercises the REAL surface (browser runner). Exit 0 only if every check prints PASS.
import { launch, serve, runSketch, waitFrames, captureErrors, frameErrors } from './harness.mjs';

const results = [];
function check(name, pass, detail) {
  results.push([name, pass, typeof detail === 'string' ? detail : JSON.stringify(detail)]);
}

const browser = await launch();
const srv = await serve(8263);

async function run(code, frames = 60) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
  const errors = captureErrors(page);
  const frame = await runSketch(page, srv.base, code);
  await waitFrames(frame, frames);
  return { page, frame, errors };
}
async function done(label, { page, errors }) {
  const errs = [...errors, ...(await frameErrors(page))];
  check(`${label}: no errors`, errs.length === 0, errs);
  await page.close();
}

// ---- syncTimer: once, repeat, stop, active, never in the frame that made it -------
{
  const t = await run(`
    window.log = { once: [], rep: [], zero: [], dflt: [], explicit: [], stopped: 0 };
    let h, st;
    function setup() {
      new Canvas(200, 200);
      syncTimer(() => log.once.push(frameCount), 500, false);
      syncTimer(() => log.rep.push(frameCount), 200);
      syncTimer(() => log.zero.push(frameCount), 0, false);
      syncTimer(() => log.dflt.push(frameCount), 200);
      syncTimer(() => log.explicit.push(frameCount), 200, true);
      h = syncTimer(() => log.stopped++, 300);
      h.stop();
      window.handle = h;
      window.activeAtStart = syncTimer(() => {}, 100000).active;
    }
    function update() {}
  `, 120);
  const log = await t.frame.evaluate(() => window.log);
  const info = await t.frame.evaluate(() => ({ handle: window.handle.active, start: window.activeAtStart }));
  // 60 frames a second: 500 ms is about frame 30; allow a few frames of slack either way.
  check('syncTimer once: fires exactly once', log.once.length === 1, log.once);
  check('syncTimer once: about 500 ms in (frame 28-34)', log.once[0] >= 28 && log.once[0] <= 34, log.once);
  const lastFrame = await t.frame.evaluate(() => frameCount);
  const expected = Math.floor(lastFrame / 12); // 200 ms = 12 frames at 60 a second
  check('syncTimer repeat: fires about every 200 ms (within 1 of frames / 12)', Math.abs(log.rep.length - expected) <= 1, { fires: log.rep.length, expected, lastFrame });
  check('syncTimer: repeat is the default (no third value = same fires as true)', log.dflt.length > 1 && log.dflt.join() === log.explicit.join() && log.dflt.join() === log.rep.join(), { dflt: log.dflt, explicit: log.explicit });
  check('syncTimer repeat: gaps are 10-14 frames', log.rep.slice(1).every((f, i) => f - log.rep[i] >= 10 && f - log.rep[i] <= 14), log.rep);
  check('syncTimer 0 ms: fires once, after the frame that made it (frame >= 1)', log.zero.length === 1 && log.zero[0] >= 1, log.zero);
  check('syncTimer stop(): a stopped timer never fires', log.stopped === 0, log.stopped);
  check('syncTimer stop(): active is false', info.handle === false, info);
  check('syncTimer: a new timer is active', info.start === true, info);
  await done('syncTimer basics', t);
}

// ---- pauses with noLoop(); asyncTimer does not -----------------------------------
{
  const t = await run(`
    window.log = { sync: 0, async: 0, frames: 0 };
    function setup() {
      new Canvas(200, 200);
      syncTimer(() => log.sync++, 300, false);
      asyncTimer(() => log.async++, 300, false);
    }
    function update() {
      log.frames = frameCount;
      if (frameCount === 3) noLoop();
    }
  `, 4);
  await t.page.waitForTimeout(900);
  const log = await t.frame.evaluate(() => window.log);
  check('noLoop(): the game stopped at frame 3', log.frames === 3, log);
  check('noLoop(): syncTimer is paused and has not fired', log.sync === 0, log);
  check('noLoop(): asyncTimer still fired on the real clock', log.async === 1, log);
  await done('pause', t);
}

// ---- asyncTimer: once, repeat, stop ----------------------------------------------
{
  const t = await run(`
    window.log = { once: 0, rep: 0, stopped: 0, repStopAt: -1, dflt: 0 };
    let r;
    function setup() {
      new Canvas(200, 200);
      asyncTimer(() => log.once++, 100, false);
      const d = asyncTimer(() => { if (++log.dflt === 3) d.stop(); }, 60);
      r = asyncTimer(() => { log.rep++; if (log.rep === 3) { r.stop(); log.repStopAt = log.rep; } }, 60, true);
      asyncTimer(() => log.stopped++, 150).stop();
    }
    function update() {}
  `, 5);
  await t.page.waitForTimeout(800);
  const log = await t.frame.evaluate(() => ({ ...window.log, active: r.active }));
  check('asyncTimer once: fires exactly once', log.once === 1, log);
  check('asyncTimer repeat: stop() from inside the callback ends it at 3', log.rep === 3 && log.repStopAt === 3, log);
  check('asyncTimer: repeat is the default (no third value keeps firing until stopped)', log.dflt === 3, log);
  check('asyncTimer repeat: active is false after stop()', log.active === false, log);
  check('asyncTimer stop(): a stopped timer never fires', log.stopped === 0, log);
  await done('asyncTimer basics', t);
}

// ---- argument errors, in plain words ---------------------------------------------
{
  const t = await run(`
    window.errs = [];
    function setup() {
      new Canvas(200, 200);
      const tries = [
        () => syncTimer(500, () => {}),
        () => syncTimer(() => {}),
        () => syncTimer(() => {}, -5),
        () => syncTimer(() => {}, 'soon'),
        () => syncTimer(() => {}, 100, 'yes'),
        () => asyncTimer(500, () => {}),
        () => asyncTimer('x', 100),
        () => asyncTimer(() => {}, NaN),
      ];
      for (const f of tries) { try { f(); window.errs.push('no error'); } catch (e) { window.errs.push(e.name + ': ' + e.message); } }
    }
    function update() {}
  `, 3);
  const errs = await t.frame.evaluate(() => window.errs);
  check('errors: all eight bad calls are a TypeError naming the function',
    errs.length === 8 && errs.every((e, i) => e.startsWith(i < 5 ? 'TypeError: syncTimer(' : 'TypeError: asyncTimer(')), errs);
  check('errors: swapped arguments say the function comes first', /function comes first/.test(errs[0]) && /function comes first/.test(errs[5]), errs);
  await done('argument errors', t);
}

await browser.close();
srv.close();

let failed = 0;
for (const [name, pass, detail] of results) {
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : '  -> ' + detail}`);
  if (!pass) failed++;
}
console.log(failed ? `\n${failed} FAILED` : `\nall ${results.length} PASS`);
process.exit(failed ? 1 : 0);
