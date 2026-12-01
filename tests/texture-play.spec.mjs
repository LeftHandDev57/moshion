// Scenario: play an animated texture a number of times, and know when it ended (2026-12-01).
//  - sprite.texture.play(n) plays it n times from the first frame, the count and the
//    restart in one step (no `loop` to set after choosing the texture, no `frame = 0`).
//  - play(n) asked again while it is still doing exactly that does nothing (safe in
//    update()); it starts over once finished or paused, or with a different number.
//  - play() with no number carries on after pause() and replays a finished animation.
//  - sprite.texture.finished turns true only after the last frame has shown for its
//    whole hold, so "go back to idle when it ends" does not cut that frame short.
//  - a still texture reads finished true; `loop` keeps working as before.
// Exercises the REAL surface (browser runner). Exit 0 only if every check prints PASS.
import { launch, serve, runSketch, waitFrames } from './harness.mjs';

const results = [];
function check(name, pass, detail) {
  results.push([name, pass, typeof detail === 'string' ? detail : JSON.stringify(detail)]);
}

// batFly has 4 frames; with frameDelay 2 a pass is 8 game frames.
// draw() records [frame, finished] once per game frame for the sprite in __trk,
// and update() runs __upd if a check set one, so a call can be made "every frame".
const SKETCH = `
function setup() { new Canvas(300, 200); }
function update() { if (window.__upd) window.__upd(); }
function draw() {
  background('black');
  if (window.__trk) window.__trk.out.push([window.__trk.s.texture.frame, window.__trk.s.texture.finished, window.__trk.s.texture.name]);
}
`;

const browser = await launch();
const srv = await serve(8241);
try {
  const page = await browser.newPage();
  const warnings = [];
  page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
  const frame = await runSketch(page, srv.base, SKETCH);
  await waitFrames(frame, 5);

  // Start tracking a fresh batFly sprite after `setup` ran on it; wait for n records.
  async function track(setup, n) {
    await frame.evaluate((code) => {
      window.__upd = null;
      const s = new Sprite(150, 100, 30, 30); s.collider = 'none';
      s.texture = 'batFly'; s.texture.frameDelay = 2;
      window.__trk = { s, out: [] };
      (0, eval)('(function (s) {' + code + '})')(s);
    }, setup);
    return more(n);
  }
  async function more(n) {
    await frame.evaluate(() => { window.__trk.out = []; });
    await frame.waitForFunction((k) => window.__trk.out.length >= k, n, { timeout: 30000 });
    return frame.evaluate(() => window.__trk.out.slice());
  }
  const frames = (rec) => rec.map((r) => r[0]);
  const passes = (a) => a.filter((f, i) => i > 0 && f < a[i - 1]).length;

  // play(1): once, then finished after the last frame's whole hold.
  const once = await track('s.texture.play(1);', 30);
  const lastUnfinished = once.filter((r) => r[0] === 3 && !r[1]).length;
  const firstDone = once.findIndex((r) => r[1]);
  check('play(1) plays once from the first frame and stays on the last',
    once[0][0] === 0 && passes(frames(once)) === 0 && once[once.length - 1][0] === 3, frames(once));
  check('finished is false while it plays, true at the end, and stays true',
    firstDone > 0 && once.slice(0, firstDone).every((r) => !r[1]) && once.slice(firstDone).every((r) => r[1] && r[0] === 3), once);
  check('finished waits for the last frame to show for its whole hold (2 game frames)', lastUnfinished === 2, { lastUnfinished, once });

  // play(3): three times, then finished.
  const three = await track('s.texture.play(3);', 40);
  check('play(3) plays three times, then stays on the last frame, finished',
    passes(frames(three)) === 2 && three[three.length - 1][0] === 3 && three[three.length - 1][1] === true, frames(three));

  // play(n) every frame from update(): not frozen on frame 0, and the count is kept.
  await track('', 1);
  await frame.evaluate(() => { const s = window.__trk.s; window.__upd = () => s.texture.play(3); });
  const held = await more(23);
  await frame.evaluate(() => { window.__upd = null; });
  check('play(3) called every frame does not freeze on the first frame',
    new Set(frames(held)).size === 4, frames(held));
  check('play(3) called every frame still plays three passes, not one restart per frame',
    passes(frames(held).slice(1)) <= 2 && frames(held).slice(1, 9).join() !== '0,0,0,0,0,0,0,0', frames(held));

  // play() with no number after it finished: plays it again, all the way.
  await track('s.texture.play(1);', 20);
  const replay = await frame.evaluate(() => { const t = window.__trk.s.texture; const was = t.finished; t.play(); return { was, frame: t.frame, finished: t.finished }; });
  const replayed = await more(24);
  check('play() after it finished plays it again from the first frame',
    replay.was === true && replay.frame === 0 && replay.finished === false
      && replayed[0][0] <= 1 && replayed.some((r) => r[0] === 2) && replayed[replayed.length - 1][1] === true, { replay, replayed: frames(replayed) });

  // play() with no number after pause(): carries on from the same frame.
  await track('', 5);
  const pz = await frame.evaluate(() => { const t = window.__trk.s.texture; t.frame = 2; t.pause(); return t.frame; });
  await more(6);
  const resumed = await frame.evaluate(() => { const t = window.__trk.s.texture; t.play(); return { frame: t.frame, paused: t.paused }; });
  check('play() after pause() carries on from the same frame, not the first',
    pz === 2 && resumed.frame === 2 && resumed.paused === false, { pz, resumed });

  // play(n) while paused: starts over from the first frame, even with the same number.
  await track('s.texture.play(1);', 5);
  const pzRestart = await frame.evaluate(() => { const t = window.__trk.s.texture; t.frame = 2; t.pause(); t.play(1); return { frame: t.frame, paused: t.paused, loop: t.loop }; });
  check('play(n) while paused starts over from the first frame', pzRestart.frame === 0 && pzRestart.paused === false && pzRestart.loop === 1, pzRestart);

  // play(n) with a different number while it plays: starts over with the new count.
  await track('s.texture.play(3);', 5);
  const swap = await frame.evaluate(() => { const t = window.__trk.s.texture; t.frame = 2; t.play(1); return { frame: t.frame, loop: t.loop }; });
  const swapRec = await more(20);
  check('play(n) with a different number starts over with that count',
    swap.frame === 0 && swap.loop === 1 && passes(frames(swapRec)) === 0 && swapRec[swapRec.length - 1][1] === true, { swap, rec: frames(swapRec) });

  // The recipe the docs teach: play once, then go back to idle when it ends.
  await track('', 1);
  await frame.evaluate(() => {
    const s = window.__trk.s;
    s.texture = 'beeFly'; s.texture.frameDelay = 2;
    s.texture = 'batFly'; s.texture.frameDelay = 2; s.texture.play(1);
    window.__upd = () => { if (s.texture.name === 'batFly' && s.texture.finished) { s.texture = 'beeFly'; s.texture.frameDelay = 2; } };
  });
  const recipe = await more(24);
  await frame.evaluate(() => { window.__upd = null; });
  const batRows = recipe.filter((r) => r[2] === 'batFly');
  check("'if (texture.finished) texture = idle' goes back to idle after the last frame's whole hold",
    recipe[recipe.length - 1][2] === 'beeFly' && batRows.filter((r) => r[0] === 3).length >= 2, recipe);

  // Still texture, a string by mistake, loop still working, a clone of a finished one.
  const misc = await frame.evaluate(() => {
    const st = new Sprite(0, 0, 10, 10); st.texture = 'coin';
    let threw = false; try { st.texture.play(1); st.texture.play(); } catch (e) { threw = true; }
    const a = new Sprite(0, 0, 10, 10); a.texture = 'batFly'; a.texture.frame = 1;
    a.texture.play('swing');
    return { stillFinished: st.texture.finished, threw, strFrame: a.texture.frame, strLoop: a.texture.loop };
  });
  check('a still texture reads finished true, and play() on it does nothing', misc.stillFinished === true && misc.threw === false, misc);
  check("play('swing') does nothing and warns that it takes a number",
    misc.strFrame === 1 && misc.strLoop === true && warnings.some((w) => /play\(\) takes how many times/.test(w)), { misc, warnings });

  const legacy = await track('s.texture.loop = false;', 20);
  check('loop = false still plays once, and now reads finished at the end',
    passes(frames(legacy)) === 0 && legacy[legacy.length - 1][0] === 3 && legacy[legacy.length - 1][1] === true, frames(legacy));

  const cloned = await frame.evaluate(() => { const c = window.__trk.s.clone(); return { finished: c.texture.finished, frame: c.texture.frame }; });
  check('a clone of a finished animation is finished too', cloned.finished === true && cloned.frame === 3, cloned);

  const forever = await track('', 30);
  check('an animation that loops for ever never reads finished', forever.every((r) => !r[1]) && passes(frames(forever)) >= 2, frames(forever));
} finally {
  await browser.close();
  srv.close();
}

let ok = true;
for (const [name, pass, detail] of results) {
  console.log((pass ? 'PASS' : 'FAIL') + '  ' + name + '  -> ' + detail);
  if (!pass) ok = false;
}
process.exit(ok ? 0 : 1);
