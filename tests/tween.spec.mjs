// Scenario: sprite.tween(property, seconds, target, type, loops), tweening(), stopTween() (#162, 2026-12-05).
//   Properties x, y, rotation, scale, opacity, w, h; five easings; loops count trips (1 stays, 2 there and
//   back, 0 for ever); a new tween on a property replaces the old one, the very same call is a no-op;
//   it runs on the engine's frame clock; physics: a dynamic sprite under gravity, a static platform with
//   a box on it, removal mid-tween; the promise it returns; plain-words argument errors.
// Exercises the REAL surface (browser runner). Exit 0 only if every check prints PASS.
import { launch, serve, runSketch, waitFrames, captureErrors, frameErrors } from './harness.mjs';

const results = [];
function check(name, pass, detail) {
  results.push([name, pass, typeof detail === 'string' ? detail : JSON.stringify(detail)]);
}

const browser = await launch();
const srv = await serve(8262);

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
const near = (a, b, tol = 0.6) => Math.abs(a - b) <= tol;

// ---- easings, on the frame clock ------------------------------------------------
// Five gravity-free sprites, one per easing, each x 100 -> 400 in 1 second (60 frames).
// update() records x on every frame, indexed by frames since the tween started.
{
  const t = await run(`
    const kinds = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'bounce'];
    const logs = {}, ds = {};
    let sprites = [], startFrame = -1, doneAt = {};
    function setup() {
      new Canvas(600, 400);
      world.gravity.y = 0;
      kinds.forEach((k, i) => {
        const s = new Sprite(100, 40 + i * 70, 20, 20);
        s.collider = 'none';
        sprites.push(s);
        logs[k] = [];
      });
    }
    function update() {
      if (startFrame < 0) {
        startFrame = frameCount;
        kinds.forEach((k, i) => { sprites[i].tween('x', 1, 400, k).then((v) => { doneAt[k] = [frameCount, v]; }); });
      }
      kinds.forEach((k, i) => logs[k].push(sprites[i].x));
    }
    function draw() { background('#222'); }
  `, 150);
  const r = await t.frame.evaluate(() => ({ logs, doneAt, final: sprites.map((s) => s.x), tw: sprites.map((s) => s.tweening('x')), startFrame }));
  // logs[k][0] is the value at the START of the first frame (before the tween's first step): 100.
  // The tween places x after update(), so logs[k][n] is the value after n steps.
  const at = (k, n) => r.logs[k][n];
  check('linear: halfway after 30 frames', near(at('linear', 30), 250), at('linear', 30));
  check('easeIn: slow start (a quarter of the way at the half)', near(at('easeIn', 30), 175), at('easeIn', 30));
  check('easeOut: fast start (three quarters at the half)', near(at('easeOut', 30), 325), at('easeOut', 30));
  check('easeInOut: halfway at the half, slow at both ends', near(at('easeInOut', 30), 250) && at('easeInOut', 6) < at('linear', 6), [at('easeInOut', 30), at('easeInOut', 6), at('linear', 6)]);
  check('bounce: ends on the target but has been past 250 early (bounces)', near(r.final[4], 400, 0.01) && at('bounce', 20) > 250, [r.final[4], at('bounce', 20)]);
  check('every easing ends exactly on the target and stops tweening', r.final.every((x) => x === 400) && r.tw.every((b) => b === false), r);
  const frames = Object.values(r.doneAt).map((d) => d[0] - r.startFrame);
  check('the promise resolves true, 60 frames after the call (the frame clock, not wall time)', Object.values(r.doneAt).length === 5 && Object.values(r.doneAt).every((d) => d[1] === true) && frames.every((f) => f >= 59 && f <= 61), [r.doneAt, r.startFrame]);
  check('a linear tween moves at an even pace', near(at('linear', 10) - at('linear', 0), 50) && near(at('linear', 50) - at('linear', 40), 50), [at('linear', 0), at('linear', 10), at('linear', 40), at('linear', 50)]);
  await done('easings', t);
}

// ---- every property -----------------------------------------------------------
{
  const t = await run(`
    let s, d, c, sq, events = [];
    function setup() {
      new Canvas(400, 400);
      world.gravity.y = 0;
      s = new Sprite(100, 100, 40, 20); s.collider = 'none';
      s.tween('y', 0.5, 300);
      s.tween('rotation', 0.5, 90);
      s.tween('scale', 0.5, 2);
      s.tween('opacity', 0.5, 0.25);
      s.tween('w', 0.5, 80);
      s.tween('height', 0.5, 60);                      // an alias of h
      c = new Sprite(300, 300, 40); c.collider = 'none';
      c.tween('w', 0.5, 80);                           // a circle has one size
      sq = new Sprite(200, 50, 20, 20); sq.collider = 'none';
      sq.tween('scale', 0.5, 0.5);
      events.push(s.tweening(), s.tweening('y'), s.tweening('x'));
    }
    function draw() { background('#222'); }
  `, 90);
  const r = await t.frame.evaluate(() => ({
    y: s.y, rot: s.rotation, sx: s.scale.x, sy: s.scale.y, op: s.opacity, w: s.w, h: s.h, cw: c.w, ch: c.h, cshape: c.shape,
    sqx: sq.scale.x, tw: s.tweening(), events,
  }));
  check('y, rotation, scale (both axes), opacity, w, h (and the height alias) reach their targets', near(r.y, 300, 0.01) && near(r.rot, 90, 0.01) && near(r.sx, 2, 0.001) && near(r.sy, 2, 0.001) && near(r.op, 0.25, 0.001) && near(r.w, 80, 0.01) && near(r.h, 60, 0.01), r);
  check('a tween can shrink the scale too', near(r.sqx, 0.5, 0.001), r.sqx);
  check('a circle tweened in w stays a circle with both sizes', r.cw === 80 && r.ch === 80 && r.cshape === 'circle', r);
  check('tweening() is true for the moving properties, false for one that is not, false when over', r.events[0] === true && r.events[1] === true && r.events[2] === false && r.tw === false, r);
  await done('properties', t);
}

// ---- loops --------------------------------------------------------------------
{
  const t = await run(`
    let a, b, c, d, results = {}, minC = 1e9, maxC = -1e9, cStopped = null;
    function setup() {
      new Canvas(600, 400);
      world.gravity.y = 0;
      const mk = (y) => { const s = new Sprite(100, y, 20, 20); s.collider = 'none'; return s; };
      a = mk(50); b = mk(120); c = mk(190); d = mk(260);
      a.tween('x', 0.25, 300, 'linear', 1).then((v) => { results.a = v; });   // there, stays
      b.tween('x', 0.25, 300, 'linear', 2).then((v) => { results.b = v; });   // there and back
      d.tween('x', 0.25, 300, 'linear', 3).then((v) => { results.d = v; });   // there, back, there
      c.tween('x', 0.25, 300, 'linear', 0);                                   // for ever
    }
    function update() {
      minC = Math.min(minC, c.x); maxC = Math.max(maxC, c.x);
      if (frameCount === 100) { cStopped = c.x; c.stopTween('x'); }
    }
    function draw() { background('#222'); }
  `, 160);
  const r = await t.frame.evaluate(() => ({ a: a.x, b: b.x, d: d.x, c: c.x, cTw: c.tweening('x'), results, minC, maxC, cStopped }));
  check('loops 1 (the default): goes there and stays', near(r.a, 300, 0.01), r.a);
  check('loops 2: there and back, ending where it started', near(r.b, 100, 0.01), r.b);
  check('loops 3: there, back and there again, ending on the target', near(r.d, 300, 0.01), r.d);
  check('loops 0: keeps going back and forth between the two, never settles', r.minC < 110 && r.maxC > 290, [r.minC, r.maxC]);
  check('stopTween() leaves it where it is, no longer tweening; it stays there', r.cTw === false && near(r.c, r.cStopped, 4), [r.c, r.cStopped]);
  check('promises: true when it finished, and the forever one never resolved true', r.results.a === true && r.results.b === true && r.results.d === true, r.results);
  await done('loops', t);
}
{
  // Infinity is for ever too; a stopped tween's promise is false
  const t = await run(`
    let s, r = {};
    function setup() {
      new Canvas(400, 200);
      world.gravity.y = 0;
      s = new Sprite(50, 100, 20, 20); s.collider = 'none';
      s.tween('x', 0.2, 350, 'easeInOut', Infinity).then((v) => { r.stopped = v; });
    }
    function update() { if (frameCount === 90) s.stopTween(); }
    function draw() { background('#222'); }
  `, 130);
  const r = await t.frame.evaluate(() => ({ tw: s.tweening(), stopped: r.stopped }));
  check('loops Infinity runs until stopTween(), and the promise then says false', r.tw === false && r.stopped === false, r);
  await done('infinity', t);
}

// ---- replacing, and the same call twice -----------------------------------------------
{
  const t = await run(`
    let s, r = {}, p1, p2;
    function setup() {
      new Canvas(600, 200);
      world.gravity.y = 0;
      s = new Sprite(50, 100, 20, 20); s.collider = 'none';
      p1 = s.tween('x', 2, 500);
      p1.then((v) => { r.first = v; });
    }
    function update() {
      if (frameCount === 20) { p2 = s.tween('x', 0.5, 100); p2.then((v) => { r.second = v; }); }
    }
    function draw() { background('#222'); }
  `, 150);
  const r = await t.frame.evaluate(() => ({ x: s.x, first: r.first, second: r.second }));
  check('a second tween on x replaces the first (it ends false) and the new one finishes', r.first === false && r.second === true && near(r.x, 100, 0.01), r);
  await done('replace', t);
}
{
  // the same call written every frame inside update() is not a restart each time
  const t = await run(`
    let s, calls = 0, finishedAt = -1;
    function setup() {
      new Canvas(600, 200);
      world.gravity.y = 0;
      s = new Sprite(50, 100, 20, 20); s.collider = 'none';
    }
    function update() {
      if (frameCount < 80) { calls++; s.tween('x', 1, 350).then(() => { if (finishedAt < 0) finishedAt = frameCount; }); }
    }
    function draw() { background('#222'); }
  `, 150);
  const r = await t.frame.evaluate(() => ({ x: s.x, calls, finishedAt }));
  check('the same tween() call every frame does not restart it: it still finishes (frame ~61)', near(r.x, 350, 0.01) && r.finishedAt > 0 && r.finishedAt < 70, r);
  await done('same call', t);
}

// ---- seconds = 0 and a deleted sprite ---------------------------------------------------
{
  const t = await run(`
    let s, g, r = {};
    function setup() {
      new Canvas(400, 300);
      world.gravity.y = 0;
      s = new Sprite(50, 100, 20, 20); s.collider = 'none';
      s.tween('x', 0, 300, 'linear', Infinity).then((v) => { r.zero = v; });
      g = new Sprite(50, 200, 20, 20); g.collider = 'none';
      g.tween('x', 5, 300).then((v) => { r.deleted = v; });
    }
    function update() { if (frameCount === 20) g.remove(); }
    function draw() { background('#222'); }
  `, 60);
  const r = await t.frame.evaluate(() => ({ x: s.x, tw: s.tweening(), r }));
  check('0 seconds jumps there at once, even with loops 0, and is over', near(r.x, 300, 0.01) && r.tw === false && r.r.zero === true, r);
  check('a sprite removed mid-tween ends the tween (false), no errors', r.r.deleted === false, r);
  await done('zero and removed', t);
}

// ---- physics ----------------------------------------------------------------------------
{
  // a dynamic sprite under gravity: x tweened, y still falls; once over it falls normally (no stale speed)
  const t = await run(`
    let box, floor, log = [], endX = null, endFrame = -1;
    function setup() {
      new Canvas(600, 600);
      world.gravity.y = 10;
      floor = new Sprite(300, 590, 600, 20, 'static');
      box = new Sprite(100, 50, 30, 30);
      box.tween('x', 0.5, 400).then(() => { endX = box.x; endFrame = frameCount; });
    }
    function update() { log.push([box.x, box.y, box.vel.x, box.vel.y]); }
    function draw() { background('#222'); }
  `, 160);
  const r = await t.frame.evaluate(() => ({ endX, endFrame, y: box.y, vx: box.vel.x, log: log.slice(0, 40), last: log[log.length - 1] }));
  check('dynamic sprite: x tween lands on 400 (gravity does not drag the tweened axis off)', r.endX !== null && near(r.endX, 400, 0.2), r.endX);
  check('dynamic sprite: no sideways speed is left behind once the tween ends', Math.abs(r.vx) < 0.05, r.vx);
  check('dynamic sprite: y falls the whole time (gravity still works on the other axis)', r.log[29][1] > r.log[5][1] + 5 && r.y > 400, [r.log[5][1], r.log[29][1], r.y]);
  await done('dynamic x under gravity', t);
}
{
  // y tween on a dynamic sprite under gravity: reaches the target, then falls normally
  const t = await run(`
    let box, ys = [], endFrame = -1;
    function setup() {
      new Canvas(600, 600);
      world.gravity.y = 10;
      box = new Sprite(300, 100, 30, 30);
      box.tween('y', 1, 300).then(() => { endFrame = frameCount; });
    }
    function update() { ys.push([box.y, box.vel.y]); }
    function draw() { background('#222'); }
  `, 180);
  const r = await t.frame.evaluate(() => ({ ys, endFrame, y: box.y }));
  const i = r.endFrame; // the frame the tween ended; ys[i-1] was recorded at the start of that frame
  check('dynamic sprite: a y tween under gravity ends within a pixel of the target', near(r.ys[i][0], 300, 1), [r.endFrame, r.ys[i]]);
  check('dynamic sprite: while it tweens the fall speed does not pile up', Math.abs(r.ys[30][1]) < 0.5, r.ys[30]);
  check('dynamic sprite: after it ends it falls normally (starting slowly, speeding up)', r.y > 330 && r.ys[i + 10][1] > 0 && r.ys[i + 30][1] > r.ys[i + 10][1], [r.y, r.ys[i + 10], r.ys[i + 30]]);
  await done('dynamic y under gravity', t);
}
{
  // a static platform tweened away: the box that rested on it (asleep by then) falls
  const t = await run(`
    let plat, box, floor, rested = null, tweened = false;
    function setup() {
      new Canvas(600, 500);
      world.gravity.y = 10;
      floor = new Sprite(300, 490, 600, 20, 'static');
      plat = new Sprite(150, 300, 200, 20, 'static');
      box = new Sprite(150, 270, 30, 30);
    }
    function update() {
      if (frameCount === 150) { rested = [box.y, box.sleeping]; plat.tween('x', 0.5, 450); tweened = true; }
    }
    function draw() { background('#222'); }
  `, 330);
  const r = await t.frame.evaluate(() => ({ rested, platX: plat.x, platStatic: plat.collider, boxY: box.y }));
  check('static platform: it was moved to the target and is still static', near(r.platX, 450, 0.01) && r.platStatic === 'static', r);
  check('static platform: the box had settled on it (and had gone to sleep), then fell to the floor when it left', r.rested[0] > 265 && r.rested[0] < 275 && r.boxY > 440, r);
  await done('static platform', t);
}
{
  // a static sprite tweened sideways into a dynamic box shoves it? No: it is placed; the box is pushed out by the solver
  const t = await run(`
    let wall, box, startedAt = -1;
    function setup() {
      new Canvas(600, 300);
      world.gravity.y = 0;
      wall = new Sprite(50, 150, 20, 200, 'static');
      box = new Sprite(200, 150, 40, 40);
      wall.tween('x', 1, 300);
    }
    function draw() { background('#222'); }
  `, 150);
  const r = await t.frame.evaluate(() => ({ wx: wall.x, bx: box.x }));
  check('static wall tweened into a box: the wall gets there and the box is pushed ahead of it, not buried', near(r.wx, 300, 0.01) && r.bx > r.wx, r);
  await done('wall into box', t);
}
{
  // rotation on a dynamic sprite does not leave it spinning
  const t = await run(`
    let s;
    function setup() {
      new Canvas(400, 400);
      world.gravity.y = 0;
      s = new Sprite(200, 200, 60, 20);
      s.tween('rotation', 0.5, 180);
    }
    function draw() { background('#222'); }
  `, 100);
  const r = await t.frame.evaluate(() => ({ rot: s.rotation, av: s.angularVelocity }));
  check('rotation tween ends at the angle with no spin left over', near(r.rot, 180, 0.01) && Math.abs(r.av) < 0.01, r);
  await done('rotation', t);
}

// ---- the call ----------------------------------------------------------------------------
{
  const t = await run(`
    let s, out = {};
    function setup() {
      new Canvas(200, 200);
      s = new Sprite(100, 100, 20, 20);
      const grab = (name, fn) => { try { fn(); out[name] = 'no error'; } catch (e) { out[name] = e.constructor.name + ': ' + e.message; } };
      grab('prop', () => s.tween('speed', 1, 5));
      grab('propNumber', () => s.tween(3, 1, 5));
      grab('seconds', () => s.tween('x', 'fast', 5));
      grab('negative', () => s.tween('x', -1, 5));
      grab('target', () => s.tween('x', 1, '400'));
      grab('nan', () => s.tween('x', 1, NaN));
      grab('type', () => s.tween('x', 1, 5, 'wobble'));
      grab('loops', () => s.tween('x', 1, 5, 'linear', -2));
      grab('loopsWord', () => s.tween('x', 1, 5, 'linear', 'twice'));
      grab('tweeningBad', () => s.tweening('speed'));
      grab('stopBad', () => s.stopTween('speed'));
      grab('okCase', () => s.tween('X', 1, 5, 'EASEINOUT'));
      out.returnsPromise = s.tween('y', 1, 5) instanceof Promise;
    }
    function draw() { background('#222'); }
  `, 10);
  const r = await t.frame.evaluate(() => out);
  const te = (s) => typeof s === 'string' && s.startsWith('TypeError: ') && /sprite\.tween\(property, seconds, target, type, loops\)/.test(s) && /player\.tween\('x', 1\.5, 400, 'easeInOut', 3\)/.test(s);
  check('an unknown property is refused in words, naming the call and an example', te(r.prop) && /'x', 'y', 'rotation', 'scale', 'opacity', 'w' or 'h'/.test(r.prop) && /"speed"/.test(r.prop), r.prop);
  check('a property that is not a word is refused', te(r.propNumber), r.propNumber);
  check('seconds must be a number, not negative', te(r.seconds) && te(r.negative), [r.seconds, r.negative]);
  check('target must be a number (not "400", not NaN)', te(r.target) && te(r.nan), [r.target, r.nan]);
  check('an unknown type names the five', te(r.type) && /'linear', 'easeIn', 'easeOut', 'easeInOut' or 'bounce'/.test(r.type), r.type);
  check('loops must be a number of trips', te(r.loops) && te(r.loopsWord), [r.loops, r.loopsWord]);
  check('tweening() and stopTween() refuse an unknown property too', /TypeError/.test(r.tweeningBad) && /TypeError/.test(r.stopBad), [r.tweeningBad, r.stopBad]);
  check('property and type are not case sensitive; tween() returns a promise', r.okCase === 'no error' && r.returnsPromise === true, r);
  await done('the call', t);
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
