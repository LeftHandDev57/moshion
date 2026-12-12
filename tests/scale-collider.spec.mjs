// Scenario (shCode #189): a sprite's collider follows its .scale, the way the art does.
//   sprite.scale = 3 and sprite.scale.x = 2 both make the collider bigger; a negative scale only mirrors
//   (the collider keeps its size); overlaps(), hover tests and the debug outline agree with the collider;
//   a texture hitbox scales; a clone and a tween keep it. A sprite at scale 1 is exactly as before.
// Exercises the REAL surface (browser runner). Exit 0 only if every check prints PASS.
import { launch, serve, runSketch, waitFrames, captureErrors, frameErrors } from './harness.mjs';

const results = [];
function check(name, pass, detail) {
  results.push([name, pass, typeof detail === 'string' ? detail : JSON.stringify(detail)]);
}

const URL2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGO4o6GhseAOw68TcjYnogApvAYPvPI98QAAAABJRU5ErkJggg==';

const browser = await launch();
const srv = await serve(8253);

async function run(code, frames = 20) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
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

// ---- sizes of the physics shape, read off the real fixture --------------------
{
  const t = await run(`
    function setup() {
      new Canvas(800, 400);
      world.gravity.y = 0;
      saveTexture('ell', '${URL2}', { hitbox: { w: 3, h: 3, mask: '100100111' } });
    }
    function draw() { background('#222'); }
  `, 5);
  const r = await t.frame.evaluate(() => {
    // The collider's size in pixels, from the fixtures themselves (not from w / h).
    const size = (s) => {
      const fx = s._hitboxFixtures || [s._fixture];
      let l = 1e9, r = -1e9, t = 1e9, b = -1e9;
      for (const f of fx) {
        const sh = f.getShape();
        if (sh.m_type === 'circle') { const k = sh.m_radius * 30; l = Math.min(l, -k); r = Math.max(r, k); t = Math.min(t, -k); b = Math.max(b, k); continue; }
        for (const v of sh.m_vertices) { l = Math.min(l, v.x * 30); r = Math.max(r, v.x * 30); t = Math.min(t, v.y * 30); b = Math.max(b, v.y * 30); }
      }
      return [Math.round(r - l), Math.round(b - t)];
    };
    const out = {};
    const a = new Sprite(100, 100, 40, 40); out.plain = size(a);
    a.scale = 3; out.setter = size(a); out.wh = [a.w, a.h];
    a.scale = 1; out.back = size(a);
    a.scale.x = 2; out.dotX = size(a);
    a.scale.y = 0.5; out.dotXY = size(a);
    a.scale = { x: -1, y: 1 }; out.mirror = size(a);
    a.scale.x = -3; out.mirror3 = size(a);
    a.scale = 1; a.scaleBy(2); out.scaleBy = size(a);
    a.scale = [2, 3]; out.array = size(a);
    const c = new Sprite(300, 100, 40); out.circle = size(c);
    c.scale = 2; out.circle2 = size(c);
    c.scale = { x: 2, y: 4 }; out.circleLarger = size(c);
    const g = new Group(); g.scale = 2; const m = new g.Sprite(500, 100, 40, 40); out.group = size(m);
    const cl = a.clone(); out.clone = size(cl);
    const z = new Sprite(600, 100, 40, 40); z.scale.x = 0; out.zero = size(z);
    const h = new Sprite(700, 100, 90, 90, 'static'); h.texture = 'ell'; out.hbPlain = size(h);
    h.scale = 2; out.hb = size(h);
    const w = new Sprite(100, 300, 40, 40);
    w.scale = 2; w.tween('scale', 0.2, 4); window.__tw = w;
    return out;
  });
  check('scale 1: the collider is w x h as always', r.plain[0] === 40 && r.plain[1] === 40, r.plain);
  check('sprite.scale = 3 makes the collider 120 x 120, w and h stay 40', r.setter[0] === 120 && r.setter[1] === 120 && r.wh[0] === 40 && r.wh[1] === 40, r);
  check('scale back to 1 gives the 40 x 40 collider back', r.back[0] === 40 && r.back[1] === 40, r.back);
  check('sprite.scale.x = 2 (the property form) widens only the width', r.dotX[0] === 80 && r.dotX[1] === 40, r.dotX);
  check('sprite.scale.y = 0.5 shrinks only the height', r.dotXY[0] === 80 && r.dotXY[1] === 20, r.dotXY);
  check('scale.x = -1 only mirrors: the collider keeps its size (40 x 40)', r.mirror[0] === 40 && r.mirror[1] === 40, r.mirror);
  check('a negative scale.x = -3 is as wide as 3 (120)', r.mirror3[0] === 120, r.mirror3);
  check('scaleBy(2) doubles the collider', r.scaleBy[0] === 80 && r.scaleBy[1] === 80, r.scaleBy);
  check('scale = [2, 3] (the array form) is 80 x 120', r.array[0] === 80 && r.array[1] === 120, r.array);
  check('a circle: diameter 40 at scale 1, 80 at scale 2', r.circle[0] === 40 && r.circle2[0] === 80, [r.circle, r.circle2]);
  check('a circle takes the larger axis (scale 2 x 4 -> 160)', r.circleLarger[0] === 160, r.circleLarger);
  check('a group default scale of 2 makes new members 80 x 80', r.group[0] === 80 && r.group[1] === 80, r.group);
  check('clone() keeps the scaled collider (the original was 80 x 120)', r.clone[0] === 80 && r.clone[1] === 120, r.clone);
  check('scale.x = 0 (it vanishes) shrinks that axis to the same 0.01 the setter uses, the other axis keeps 40', r.zero[0] <= 1 && r.zero[1] === 40, r.zero);
  check('a texture hitbox is its picture at scale 1 (90 x 90) and scaled at 2 (180 x 180)', r.hbPlain[0] === 90 && r.hb[0] === 180 && r.hb[1] === 180, [r.hbPlain, r.hb]);
  await waitFrames(t.frame, 30);
  const tw = await t.frame.evaluate(() => {
    const f = __tw._fixture.getShape(); let l = 1e9, r = -1e9;
    for (const v of f.m_vertices) { l = Math.min(l, v.x * 30); r = Math.max(r, v.x * 30); }
    return { scale: __tw.scale.x, width: Math.round(r - l) };
  });
  check('a scale tween ends with the collider at the final size (scale 4 -> 160)', tw.scale === 4 && tw.width === 160, tw);
  await done('sizes', t);
}

// ---- overlaps(), the mouse test and a real fall agree with the collider ---------
{
  const t = await run(`
    function setup() {
      new Canvas(800, 400);
      world.gravity.y = 10;
      saveTexture('ell', '${URL2}', { hitbox: { w: 3, h: 3, mask: '100100111' } });
      floor = new Sprite(200, 390, 400, 20, 'static');
      small = new Sprite(100, 100, 40, 40);
      big = new Sprite(300, 100, 40, 40);
      big.scale = 3;
    }
    function draw() { background('#222'); }
  `, 150);
  const r = await t.frame.evaluate(() => {
    const out = { smallY: small.y, bigY: big.y };
    // overlaps() is its own geometry test: a 10 px probe 50 px right of a 40 px box at 100 / 300.
    const probe = (x, y) => { const p = new Sprite(x, y, 10, 'none'); const o = [small.overlaps(p), big.overlaps(p)]; p.remove(); return o; };
    big.collider = 'static'; small.collider = 'static';
    small.x = 100; small.y = 100; big.x = 300; big.y = 100;
    out.probeSmall = probe(150, 100);     // 50 px away: 40 px box ends at 120, a 3x box (120 wide) ends at 160 -> overlaps only when scaled
    out.probeBig = probe(350, 100);
    // sprite.mouse's point test uses the same size
    out.nearSmall = world.getSpriteAt(145, 100) === small;
    out.nearBig = world.getSpriteAt(345, 100) === big;
    // circles
    const c1 = new Sprite(500, 100, 40, 'static'), c2 = new Sprite(560, 100, 40, 'static');
    out.circleBefore = c1.overlaps(c2);
    c1.scale = 2;
    out.circleAfter = c1.overlaps(c2);
    // a texture hitbox at scale 2: 90 px picture, 30 px cells -> 60 px cells. the bottom-middle cell is 60 px below the middle
    const h = new Sprite(650, 100, 90, 90, 'static'); h.texture = 'ell';
    const hp = (dx, dy) => { const p = new Sprite(h.x + dx, h.y + dy, 6, 'none'); const o = h.overlaps(p); p.remove(); return o; };
    out.hbBefore = [hp(0, 60), hp(60, -60)];
    h.scale = 2;
    out.hbAfter = [hp(0, 60), hp(60, -60), hp(-60, -60)];
    return out;
  });
  const floorTop = 380;
  check('a 40 px sprite rests on the floor at y 360, the same sprite at scale 3 rests 60 px up at y 320', Math.abs(r.smallY - (floorTop - 20)) < 2 && Math.abs(r.bigY - (floorTop - 60)) < 2, r);
  check('overlaps(): a probe 50 px away misses the plain box and hits the scale 3 one', r.probeSmall[0] === false && r.probeBig[1] === true, [r.probeSmall, r.probeBig]);
  check('the mouse / getSpriteAt test uses the scaled size too', r.nearSmall === false && r.nearBig === true, r);
  check('two circles 60 px apart miss at scale 1 and touch once one is scale 2', r.circleBefore === false && r.circleAfter === true, r);
  check('texture hitbox: the bottom-middle cell is 60 px out only after scale 2; the empty top-right stays empty', r.hbBefore[0] === false && r.hbAfter[0] === true && r.hbAfter[1] === false && r.hbAfter[2] === true, [r.hbBefore, r.hbAfter]);
  await done('overlaps and falling', t);
}

// ---- the origin point and the debug outline follow --------------------------------
{
  const t = await run(`
    function setup() {
      new Canvas(400, 300);
      world.gravity.y = 0;
      box = new Sprite(200, 150, 40, 40);
      box.origin = 'corner';       // x, y mean the top-left of the sprite
      box.x = 100; box.y = 100;
      box.scale = 2;
      box.debug = true;
    }
    function draw() { background('#222'); }
  `, 5);
  const r = await t.frame.evaluate(() => {
    const c = box._centre();
    return { x: box.x, y: box.y, cx: c.x, cy: c.y };
  });
  check("a corner-origin sprite keeps its corner still when it is scaled (x, y stay 100, 100; the middle is 40 px away)", Math.abs(r.x - 100) < 0.01 && Math.abs(r.y - 100) < 0.01 && Math.abs(r.cx - 140) < 0.5 && Math.abs(r.cy - 140) < 0.5, r);
  await done('origin', t);
}

// ---- hiding a sprite with scale = 0 (very common) and tweening it away must stay sane ----------------
{
  const t = await run(`
    function setup() {
      new Canvas(600, 400);
      world.gravity.y = 10;
      floor = new Sprite(300, 390, 600, 20, 'static');
      a = new Sprite(100, 300, 40, 40);  a.scale = 0;            // the setter's own zero
      b = new Sprite(200, 300, 40, 40);  b.scale.x = 0; b.scale.y = 0;   // written straight onto the axes
      c = new Sprite(300, 300, 40, 40);  c.tween('scale', 0.3, 0.01);
      d = new Sprite(400, 300, 40);      d.scale = 0;
      e = new Sprite(500, 300, 40, 40);  e.scale = 0.001;
    }
    function draw() { background('#222'); }
  `, 90);
  const r = await t.frame.evaluate(() => {
    const out = {};
    for (const [n, s] of Object.entries({ a, b, c, d, e })) {
      out[n] = { y: Math.round(s.y * 10) / 10, x: Math.round(s.x * 10) / 10, vy: Math.round(s.vel.y * 100) / 100, ok: Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.vel.y) };
    }
    // and growing back from 0 must work and not explode
    a.scale = 2; out.regrown = Math.round(a.w * 2);
    return out;
  });
  check('scale = 0 (and 0.001, and a tween to 0.01) never makes a NaN or a runaway speed', Object.values(r).filter((v) => typeof v === 'object').every((v) => v.ok && Math.abs(v.vy) < 30), r);
  check('a sprite scaled away still rests on the floor (it does not fall through, y stays above 400)', ['a', 'b', 'c', 'd', 'e'].every((k) => r[k].y > 300 && r[k].y < 400), r);
  await done('scale zero', t);
}

// ---- a scaled-up player can still stand and jump (the foot sensor follows the collider) -----------
{
  const t = await run(`
    function setup() {
      new Canvas(600, 400);
      world.gravity.y = 10;
      floor = new Sprite(300, 390, 600, 20, 'static');
      p1 = new Sprite(100, 300, 30, 40); p1.rotationLock = true;
      p3 = new Sprite(300, 200, 30, 40); p3.rotationLock = true; p3.scale = 3;     // 90 x 120
      p3.onGround; p1.onGround;                                                       // the foot sensors exist from setup, as in a platformer
      pLate = new Sprite(500, 300, 30, 40); pLate.rotationLock = true;
      pLate.onGround;                                                                 // the foot sensor is made at scale 1 ...
      pLate.scale = 2;                                                                // ... and the scale changes after
    }
    function draw() { background('#222'); }
  `, 120);
  const r = await t.frame.evaluate(() => {
    const out = { ground: [p1.onGround, p3.onGround, pLate.onGround], y: [p1.y, p3.y, pLate.y].map((v) => Math.round(v)) };
    out.jumped = [p1.jump(), p3.jump(), pLate.jump()];
    out.vy = [p1.vel.y, p3.vel.y, pLate.vel.y].map((v) => Math.round(v * 10) / 10);
    return out;
  });
  check('on the floor: onGround is true at scale 1, at scale 3 and when the scale changed after the first onGround', r.ground.every((v) => v === true), r);
  check('they rest where their colliders say: bottom at the floor top (380): y 360, 320, 340', r.y[0] === 360 && Math.abs(r.y[1] - 320) <= 1 && Math.abs(r.y[2] - 340) <= 1, r.y);
  check('jump() works at every scale and lifts each one', r.jumped.every((v) => v === true) && r.vy.every((v) => v < -3), r);
  await done('scaled jumpers', t);
}

// ---- scale that changes EVERY frame (the docs pulse it; so does the Trail demo) -----------------------
{
  const t = await run(`
    function setup() {
      new Canvas(800, 400);
      world.gravity.y = 10;
      floor = new Sprite(400, 390, 800, 20, 'static');
      box = new Sprite(100, 300, 40, 40); box.rotationLock = true;
      pulse = [box];
      jumper = new Sprite(200, 300, 30, 40); jumper.rotationLock = true; pulse.push(jumper);
      jumper.onGround;
      grp = new Group();
      for (let i = 0; i < 50; i++) { const s = new grp.Sprite(20 + i * 15, 100, 10, 10); s.collider = 'none'; pulse.push(s); }
      saveTexture('ell', '${URL2}', { hitbox: { w: 8, h: 8, mask: '1'.repeat(64) } });
      hb = new Sprite(600, 300, 40, 40, 'static'); hb.texture = 'ell'; pulse.push(hb);
      ys = []; t0 = performance.now(); n0 = frameCount; lost = 0;
    }
    function update() {
      const k = 1 + 0.25 * Math.sin(frameCount / 6);
      for (const s of pulse) s.scale = k;
      ys.push([box.y, 380 - 20 * k, Math.abs(box.vel.y)]);
      if (jumper.jumpsLeft < 1 && jumper.onGround) lost++;                 // standing on the floor but told it has no jump
    }
    function draw() { background('#222'); }
  `, 360);
  const r = await t.frame.evaluate(() => {
    const tail = ys.slice(60);
    return {
      frames: frameCount, fps: Math.round((frameCount - n0) / ((performance.now() - t0) / 1000)),
      boxFinite: ys.every((v) => v.every(Number.isFinite)),
      // how far the box is from where its scale says it should rest (the floor top is 380, its half height is 20 x scale)
      worstGap: Math.round(Math.max(...tail.map(([y, want]) => Math.abs(y - want))) * 10) / 10,
      belowFloor: Math.max(...tail.map(([y, want]) => y - want)),
      fastest: Math.round(Math.max(...tail.map((v) => v[2])) * 100) / 100,
      lost, jumperCanJump: jumper.jumpsLeft, jumped: jumper.jump(),
    };
  });
  check('a box on a floor pulsing 0.75-1.25 for 300 frames never sinks into it (never more than 1 px below where its scale puts it)', r.boxFinite && r.belowFloor <= 1, r);
  check('...and follows the floor: never more than 6 px from where its scale puts it (a shrinking box falls the gap under gravity)', r.worstGap <= 6, r);
  check('...and gains no energy: its fastest speed stays under 3 px a frame', r.fastest < 3, r);
  check('a jumper pulsing its scale never loses its jump while on the floor, and can still jump', r.lost === 0 && r.jumped === true, r);
  check('53 pulsing sprites (a 50-member group, a jumper, a box and a texture hitbox) still run at 25 fps or better (it is there to catch a disaster, not to measure)', r.fps >= 25, r);
  await done('pulsing scale', t);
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
