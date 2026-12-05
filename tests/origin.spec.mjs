// Scenario: sprite.origin (#163, 2026-12-05): which point of the sprite its x and y mean.
//   'center' (default, nothing changes), 'corner'/'topLeft', 'top', 'topRight', 'left', 'right',
//   'bottomLeft', 'bottom', 'bottomRight'. The body, collider, drawing, overlaps, hit tests, joints,
//   explosions and culling all stay on the WHOLE sprite; only x, y, pos (and what moves by them) are the point's.
// Every check reads the sprite's real middle with `centerOfMass`, so an x and y that merely LOOK right cannot pass.
// Exercises the REAL surface (browser runner). Exit 0 only if every check prints PASS.
import { launch, serve, runSketch, waitFrames, captureErrors, frameErrors } from './harness.mjs';

const results = [];
function check(name, pass, detail) {
  results.push([name, pass, typeof detail === 'string' ? detail : JSON.stringify(detail)]);
}

const browser = await launch();
const srv = await serve(8263);

async function run(code, frames = 12) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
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
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;
const nearPt = (p, x, y, tol = 0.01) => near(p.x, x, tol) && near(p.y, y, tol);

const BLANK = `
  function setup() { new Canvas(400, 300); world.gravity.y = 0; }
  function draw() { background('#000'); }
`;

// ---- the default, and every origin on a box ----------------------------------------
{
  const t = await run(BLANK);
  const r = await t.frame.evaluate(() => {
    const out = {};
    const s = new Sprite(100, 100, 60, 40);
    out.def = { x: s.x, y: s.y, origin: s.origin, mid: s.centerOfMass, pos: [s.pos.x, s.pos.y] };
    const names = ['center', 'centre', 'corner', 'topLeft', 'top', 'topRight', 'left', 'right', 'bottomLeft', 'bottom', 'bottomRight', 'TOP-LEFT', 'bottom_right', ' Top Right '];
    out.each = {};
    for (const n of names) {
      s.origin = n;
      const m = s.centerOfMass;
      out.each[n] = { x: s.x, y: s.y, origin: s.origin, mx: m.x, my: m.y, w: s.w, h: s.h };
    }
    return out;
  });
  check('default: origin is center, x and y are the middle, as always', r.def.origin === 'center' && r.def.x === 100 && r.def.y === 100 && nearPt(r.def.mid, 100, 100) && r.def.pos[0] === 100, r.def);
  const want = { center: [100, 100], centre: [100, 100], corner: [70, 80], topLeft: [70, 80], top: [100, 80], topRight: [130, 80], left: [70, 100], right: [130, 100], bottomLeft: [70, 120], bottom: [100, 120], bottomRight: [130, 120], 'TOP-LEFT': [70, 80], bottom_right: [130, 120], ' Top Right ': [130, 80] };
  for (const [n, [x, y]] of Object.entries(want)) {
    const e = r.each[n];
    check(`origin '${n}': x, y read ${x}, ${y} and the sprite did not move or change size`, near(e.x, x) && near(e.y, y) && nearPt({ x: e.mx, y: e.my }, 100, 100) && e.w === 60 && e.h === 40, e);
  }
  check("'corner' and 'topLeft' read back as 'corner'; the others by their own name", r.each.corner.origin === 'corner' && r.each.topLeft.origin === 'corner' && r.each.bottomRight.origin === 'bottomRight' && r.each.centre.origin === 'center', r.each);
  await done('every origin', t);
}

// ---- writing x and y with an origin: the whole sprite moves, the shape does not --------
{
  const t = await run(BLANK);
  const r = await t.frame.evaluate(() => {
    const s = new Sprite(100, 100, 100, 50);
    s.origin = 'corner';
    s.x = 0; s.y = 0;                                  // top-left to the canvas corner
    const mid = s.centerOfMass;
    const probe = (x, y) => { const p = new Sprite(x, y, 2, 2); p.collider = 'none'; const o = s.overlaps(p); p.remove(); return o; };
    const out = { mid, w: s.w, h: s.h, xy: [s.x, s.y], inA: probe(2, 2), inB: probe(98, 48), outA: probe(-4, -4), outB: probe(106, 30), outC: probe(50, 56) };
    s.pos = createVector(200, 150);
    out.afterPos = { mid: s.centerOfMass, xy: [s.x, s.y] };
    s.pos.x = 10;                                        // one axis at a time
    out.afterAxis = { mid: s.centerOfMass, xy: [s.x, s.y] };
    s.position = [20, 30];
    out.afterAlias = { mid: s.centerOfMass };
    s.pos.add(5, 5);                                     // a Vector method on the live vector
    out.afterAdd = { mid: s.centerOfMass, xy: [s.x, s.y] };
    s.x += 7;
    out.afterPlus = { mid: s.centerOfMass, xy: [s.x, s.y] };
    return out;
  });
  check("corner at (0, 0): the middle of a 100 x 50 sprite is (50, 25)", nearPt(r.mid, 50, 25) && r.w === 100 && r.h === 50 && r.xy[0] === 0 && r.xy[1] === 0, r);
  check('its shape is where the box is: just inside both corners overlaps, just outside does not', r.inA && r.inB && !r.outA && !r.outB && !r.outC, r);
  check('pos = createVector(200, 150) puts the corner there (middle 250, 175)', nearPt(r.afterPos.mid, 250, 175) && near(r.afterPos.xy[0], 200, 1e-6) && near(r.afterPos.xy[1], 150, 1e-6), r.afterPos);
  check('pos.x = 10 moves one axis of the corner', nearPt(r.afterAxis.mid, 60, 175) && near(r.afterAxis.xy[0], 10, 1e-6) && near(r.afterAxis.xy[1], 150, 1e-6), r.afterAxis);
  check('position = [20, 30], pos.add(5, 5) and x += 7 all work on the corner', nearPt(r.afterAlias.mid, 70, 55) && nearPt(r.afterAdd.mid, 75, 60) && near(r.afterAdd.xy[0], 25, 1e-6) && nearPt(r.afterPlus.mid, 82, 60) && near(r.afterPlus.xy[0], 32, 1e-6), r);
  await done('writing x and y', t);
}

// ---- rotation turns about the middle; the origin point goes round with it ---------------
{
  const t = await run(BLANK);
  const r = await t.frame.evaluate(() => {
    const s = new Sprite(100, 100, 60, 40);
    s.origin = 'corner';
    const out = { at0: [s.x, s.y] };
    s.rotation = 90;  out.at90 = { xy: [s.x, s.y], mid: s.centerOfMass };
    s.rotation = 180; out.at180 = [s.x, s.y];
    s.rotation = 270; out.at270 = [s.x, s.y];
    s.rotation = 90;
    s.x = 200; s.y = 200;                               // put the (turned) corner at (200, 200)
    out.moved = { mid: s.centerOfMass, xy: [s.x, s.y], rot: s.rotation };
    const c = new Sprite(300, 100, 60, 40);
    c.origin = 'right'; c.rotation = 90;
    out.right90 = [c.x, c.y];
    return out;
  });
  check('rotation 0: the corner is where it was', nearPt({ x: r.at0[0], y: r.at0[1] }, 70, 80), r.at0);
  check('rotation 90 (clockwise): the corner went round to (120, 70), the middle did not move', nearPt({ x: r.at90.xy[0], y: r.at90.xy[1] }, 120, 70, 0.05) && nearPt(r.at90.mid, 100, 100), r.at90);
  check('rotation 180 and 270 put it opposite and a quarter further round', nearPt({ x: r.at180[0], y: r.at180[1] }, 130, 120, 0.05) && nearPt({ x: r.at270[0], y: r.at270[1] }, 80, 130, 0.05), [r.at180, r.at270]);
  check('writing x, y while turned puts the turned corner there: the middle is (180, 230)', nearPt(r.moved.mid, 180, 230, 0.05) && near(r.moved.xy[0], 200, 0.05) && near(r.moved.xy[1], 200, 0.05) && near(r.moved.rot, 90, 0.01), r.moved);
  check("'right' turned 90 clockwise points straight down from the middle", nearPt({ x: r.right90[0], y: r.right90[1] }, 300, 130, 0.05), r.right90);
  await done('rotation', t);
}

// ---- math mode: top is the larger y --------------------------------------------------------
{
  const t = await run(`
    function setup() { new Canvas(400, 300); world.origin = 'math'; world.gravity.y = 0; }
    function draw() { background('#000'); }
  `);
  const r = await t.frame.evaluate(() => {
    const s = new Sprite(0, 0, 60, 40);
    const out = {};
    for (const n of ['corner', 'top', 'bottomRight', 'left']) { s.origin = n; out[n] = [s.x, s.y]; }
    s.origin = 'corner'; s.x = -100; s.y = 100;
    out.placed = s.centerOfMass;
    return out;
  });
  check("math mode: 'corner' is the top-left, so (-30, +20) above and left of the middle", nearPt({ x: r.corner[0], y: r.corner[1] }, -30, 20), r.corner);
  check("math mode: 'top' is +20, 'bottomRight' is (30, -20), 'left' is (-30, 0)", near(r.top[1], 20) && nearPt({ x: r.bottomRight[0], y: r.bottomRight[1] }, 30, -20) && nearPt({ x: r.left[0], y: r.left[1] }, -30, 0), r);
  check('math mode: putting the top-left at (-100, 100) puts the middle at (-70, 80)', nearPt(r.placed, -70, 80), r.placed);
  await done('math mode', t);
}

// ---- circles: the box around them --------------------------------------------------------
{
  const t = await run(BLANK);
  const r = await t.frame.evaluate(() => {
    const c = new Sprite(200, 150, 50);                  // a circle, 50 across
    c.origin = 'corner';
    const out = { corner: [c.x, c.y], shape: c.shape, d: c.d };
    c.origin = 'bottom'; out.bottom = [c.x, c.y];
    c.origin = 'corner'; c.x = 0; c.y = 0;
    out.mid = c.centerOfMass;
    const probe = (x, y) => { const p = new Sprite(x, y, 2); p.collider = 'none'; const o = c.overlaps(p); p.remove(); return o; };   // a tiny circle: circle against circle is exact
    out.centre = probe(25, 25); out.cornerOfBox = probe(1, 1);     // the box's corner is NOT part of a circle
    out.hit = world.getSpriteAt(25, 25) === c; out.missBox = world.getSpriteAt(2, 2) === c;
    c.diameter = 100;                                    // growing it keeps the corner at (0, 0)
    out.grown = { xy: [c.x, c.y], mid: c.centerOfMass };
    return out;
  });
  check('a circle of 50 with origin corner: x, y are the box corner (175, 125); bottom is (200, 175)', nearPt({ x: r.corner[0], y: r.corner[1] }, 175, 125) && nearPt({ x: r.bottom[0], y: r.bottom[1] }, 200, 175) && r.shape === 'circle', r);
  check('placing its corner at (0, 0) puts the middle at (25, 25); the disc, not the box, is the hit area', nearPt(r.mid, 25, 25) && r.centre && !r.cornerOfBox && r.hit && !r.missBox, r);
  check('diameter = 100 keeps the corner still and moves the middle to (50, 50)', nearPt(r.grown.mid, 50, 50) && r.grown.xy[0] === 0 && r.grown.xy[1] === 0, r.grown);
  await done('circles', t);
}

// ---- w and h keep the origin point still (a bar that grows from its left edge) -------------
{
  const t = await run(BLANK);
  const r = await t.frame.evaluate(() => {
    const out = {};
    const bar = new Sprite(100, 100, 100, 20);
    bar.origin = 'left'; bar.x = 20; bar.y = 100;
    out.bar0 = { xy: [bar.x, bar.y], mid: bar.centerOfMass };
    bar.w = 200;
    out.bar1 = { xy: [bar.x, bar.y], mid: bar.centerOfMass, w: bar.w };
    bar.width = 40;
    out.bar2 = { xy: [bar.x, bar.y], mid: bar.centerOfMass };
    const top = new Sprite(100, 200, 40, 40);
    top.origin = 'top';
    top.h = 100;
    out.top = { xy: [top.x, top.y], mid: top.centerOfMass };
    const mid = new Sprite(300, 200, 40, 40);            // the default: the middle stays
    mid.w = 100;
    out.mid = { xy: [mid.x, mid.y], mid: mid.centerOfMass };
    return out;
  });
  check("origin 'left' at x = 20: a 100 wide bar's middle is 70; w = 200 keeps x = 20 (middle 120); width = 40 too", nearPt(r.bar0.mid, 70, 100) && nearPt(r.bar1.mid, 120, 100) && r.bar1.xy[0] === 20 && r.bar1.w === 200 && nearPt(r.bar2.mid, 40, 100) && r.bar2.xy[0] === 20, r);
  check("origin 'top': h = 100 keeps the top edge (y 180) still, the middle goes to 230", near(r.top.xy[1], 180) && nearPt(r.top.mid, 100, 230) && r.top.xy[0] === 100, r.top);
  check('the default origin: w = 100 keeps the middle still, as always', nearPt(r.mid.mid, 300, 200) && r.mid.xy[0] === 300, r.mid);
  await done('size changes', t);
}

// ---- collisions, drawing and hit tests are on the whole sprite ----------------------------
{
  // dropped boxes land the same whatever their origin; 'bottom' reads the floor's top edge
  const t = await run(`
    let boxes = {}, floor, floorHits = {};
    function setup() {
      new Canvas(600, 400);
      world.gravity.y = 10;
      floor = new Sprite(300, 390, 600, 20, 'static');
      const mk = (name, x, o) => { const s = new Sprite(x, 100, 40, 40); s.origin = o; s.x = x; s.y = 100; boxes[name] = s; floorHits[name] = 0; };
      mk('center', 60, 'center'); mk('corner', 160, 'corner'); mk('bottom', 260, 'bottom'); mk('right', 360, 'right'); mk('bottomRight', 460, 'bottomRight');
    }
    function update() { for (const k in boxes) if (boxes[k].colliding(floor)) floorHits[k]++; }
    function draw() { background('#000'); }
  `, 200);
  const r = await t.frame.evaluate(() => {
    const out = { mids: {}, xy: {}, hits: floorHits };
    for (const k in boxes) { out.mids[k] = boxes[k].centerOfMass; out.xy[k] = [boxes[k].x, boxes[k].y]; }
    return out;
  });
  check('every box comes to rest on the floor (middle y 360) whatever its origin', Object.values(r.mids).every((m) => Math.abs(m.y - 360) < 1.5), r.mids);
  check("colliding(floor) counts for each of them", Object.values(r.hits).every((n) => n > 20), r.hits);
  check("origin 'bottom' reads the floor's top edge (y 380); 'bottomRight' too", Math.abs(r.xy.bottom[1] - 380) < 1.5 && Math.abs(r.xy.bottomRight[1] - 380) < 1.5 && Math.abs(r.xy.corner[1] - 340) < 1.5, r.xy);
  check("the middles are 20 from the point: 'right' at x 360 has its middle at 340, 'corner' at 160 at 180", Math.abs(r.mids.right.x - 340) < 1.5 && Math.abs(r.mids.corner.x - 180) < 1.5, r.mids);
  await done('landing', t);
}
{
  // drawing: read pixels
  const t = await run(`
    let a, b, c;
    function setup() {
      new Canvas(400, 300);
      world.gravity.y = 0;
      a = new Sprite(300, 60, 100, 50); a.color = 'red'; a.collider = 'none';           // the middle at (300, 60): x 250-350, y 35-85
      b = new Sprite(20, 150, 100, 50); b.color = 'lime'; b.collider = 'none';
      b.origin = 'corner'; b.x = 20; b.y = 150;                                        // x 20-120, y 150-200
      c = new Sprite(250, 200, 100, 40); c.color = 'blue'; c.collider = 'none';
      c.origin = 'corner'; c.x = 250; c.y = 200; c.rotation = 90;                        // turns about its middle (300, 220): x 280-320, y 170-270
    }
    function draw() { background('#000'); }
  `, 20);
  const r = await t.frame.evaluate(() => {
    const ctx = document.querySelector('canvas').getContext('2d');
    const px = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3).join(',');
    return {
      aIn: px(255, 40), aOut: px(245, 60), aOut2: px(300, 30),
      bIn: px(25, 155), bInFar: px(115, 195), bOutL: px(15, 175), bOutT: px(60, 145), bOutB: px(60, 205),
      cIn: px(300, 175), cIn2: px(300, 265), cWasBox: px(260, 205), cOut: px(270, 220),
    };
  });
  check('a default sprite is drawn about its middle (red box x 250-350, y 35-85)', r.aIn === '255,0,0' && r.aOut === '0,0,0' && r.aOut2 === '0,0,0', r);
  check("origin 'corner' at (20, 150): the lime box covers x 20-120, y 150-200 and nothing outside", r.bIn === '0,255,0' && r.bInFar === '0,255,0' && r.bOutL === '0,0,0' && r.bOutT === '0,0,0' && r.bOutB === '0,0,0', r);
  check('a rotated corner-origin sprite is drawn turned about its middle (x 280-320, y 170-270), not about the corner', r.cIn === '0,0,255' && r.cIn2 === '0,0,255' && r.cOut === '0,0,0' && r.cWasBox === '0,0,0', r);
  await done('drawing', t);
}
{
  // overlaps, hit tests, the broadphase (40+ sprites), a hitbox texture, culling
  const t = await run(`
    function setup() { new Canvas(800, 600); world.gravity.y = 0; }
    function draw() { background('#000'); }
  `);
  const r = await t.frame.evaluate(() => {
    const out = {};
    // 40 far-away sprites make _updateOverlaps use its broadphase sweep
    for (let i = 0; i < 40; i++) { const f = new Sprite(20 + (i % 10) * 70, 500 + Math.floor(i / 10) * 20, 10, 10); f.collider = 'none'; }
    const a = new Sprite(0, 0, 200, 100); a.origin = 'corner'; a.x = 400; a.y = 100;   // x 400-600, y 100-200
    const b = new Sprite(580, 190, 50, 50); b.collider = 'none';                         // x 555-605, y 165-215: overlaps a's bottom-right corner
    const c = new Sprite(350, 100, 50, 50); c.collider = 'none';                         // x 325-375: left of a, no overlap
    const d = new Sprite(500, 100, 40, 40); d.collider = 'none';                         // inside a
    const e = new Sprite(500, 50, 30, 30); e.collider = 'none';                          // y 35-65: above a, no overlap (a's origin point is 400,100)
    out.live = [a.overlaps(b), a.overlaps(c), a.overlaps(d), a.overlaps(e)];
    out.hit = [world.getSpriteAt(590, 190) === a || world.getSpriteAt(590, 190) === b, world.getSpriteAt(405, 105) === a, world.getSpriteAt(390, 95) === a];
    out.near = [world.getSpritesAt(380, 100, 25).includes(a), world.getSpritesAt(380, 100, 10).includes(a)];
    window.__a = a; window.__b = b; window.__c = c; window.__d = d; window.__e = e;
    // hitbox texture + corner origin
    const URL2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGO4o6GhseAOw68TcjYnogApvAYPvPI98QAAAABJRU5ErkJggg==';
    saveTexture('ell', URL2, { hitbox: { w: 3, h: 3, mask: '100100111' } });
    const h = new Sprite(0, 0, 180, 180); h.collider = 'static'; h.texture = 'ell';
    h.origin = 'corner'; h.x = 100; h.y = 300;                                            // x 100-280, y 300-480; only the left column and the bottom row are solid
    const pFilled = new Sprite(120, 320, 10, 10); pFilled.collider = 'none';             // top-left cell: solid
    const pGap = new Sprite(250, 330, 10, 10); pGap.collider = 'none';                   // top-right cell: the gap
    out.hitbox = [h.overlaps(pFilled), h.overlaps(pGap)];
    return out;
  });
  check('overlaps() uses the sprite\'s box, not its origin point: corner-origin 200 x 100 at (400, 100)', r.live[0] === true && r.live[1] === false && r.live[2] === true && r.live[3] === false, r.live);
  check('getSpriteAt() and getSpritesAt() see the whole sprite (20 px from its left edge is within 25, not within 10)', r.hit[1] === true && r.hit[2] === false && r.near[0] === true && r.near[1] === false, r);
  check('a hitbox texture on a corner-origin sprite still overlaps by its picture, with the broadphase on', r.hitbox[0] === true && r.hitbox[1] === false, r.hitbox);
  await new Promise((res) => setTimeout(res, 500));
  const live = await t.frame.evaluate(() => ({
    overlapping: [__a.overlapping(__b) > 0, __a.overlapping(__c) > 0, __a.overlapping(__d) > 0, __a.overlapping(__e) > 0],
  }));
  check('overlapping() counters (the broadphase) agree with the live answers', live.overlapping[0] && !live.overlapping[1] && live.overlapping[2] && !live.overlapping[3], live);
  await done('overlaps and hit tests', t);
}
{
  // culling, explosions, joints, tweens, clone, group default, errors
  const t = await run(`
    function setup() { new Canvas(400, 300); world.gravity.y = 0; }
    function draw() { background('#000'); }
  `);
  const r = await t.frame.evaluate(() => {
    const out = {};
    // cull: the middle is on screen, the corner is far off to the left
    const g = new Group();
    const wide = new g.Sprite(100, 100, 800, 20); wide.origin = 'corner'; wide.x = -300; wide.y = 100;
    const gone = new g.Sprite(-500, 100, 20, 20);
    out.cullMid = wide.centerOfMass;
    out.culled = g.cull(0); out.wideAlive = !wide.removed; out.goneAlive = !gone.removed;
    // explodeAt: pushes from the middle
    const boom = new Sprite(100, 100, 60, 40); boom.origin = 'corner'; boom.x = 70; boom.y = 80;    // the middle stays (100, 100)
    world.explodeAt(100, 200, undefined, 10);
    out.boomVel = [boom.vel.x, boom.vel.y];
    // distance joint default length is middle to middle
    const p = new Sprite(100, 250, 40, 40); p.origin = 'corner'; p.x = 80; p.y = 230;               // middle (100, 250)
    const q = new Sprite(200, 250, 40, 40);
    const j = new DistanceJoint(p, q);
    out.jointLength = j.length;
    // clone keeps origin and place
    const o = new Sprite(300, 100, 60, 40); o.origin = 'bottomRight'; o.rotation = 30;
    const oc = o.clone();
    out.clone = { origin: oc.origin, same: [Math.abs(oc.x - o.x) < 1e-6, Math.abs(oc.y - o.y) < 1e-6], mid: oc.centerOfMass, rot: oc.rotation };
    out.cloneMid = o.centerOfMass;
    // tween an origin point there
    const tw = new Sprite(0, 0, 60, 40); tw.origin = 'corner'; tw.x = 0; tw.y = 0; tw.collider = 'none';
    tw.tween('x', 0.2, 300);
    window.__tw = tw;
    // prevPos: setting origin is not a jump
    const pv = new Sprite(100, 100, 60, 40);
    pv._prevPos = { x: 100, y: 100 }; pv.origin = 'corner';
    out.prev = pv.prevPos;
    // a sprite's own field called origin, an invalid name
    const own = new Sprite(10, 10); own.origin = { x: 1, y: 2 };
    out.own = { origin: own.origin, mid: own.centerOfMass, x: own.x };
    const grab = (fn) => { try { fn(); return 'no error'; } catch (e) { return e.constructor.name + ': ' + e.message; } };
    out.errSprite = grab(() => { new Sprite(5, 5).origin = 'middle'; });
    out.errGroup = grab(() => { new Group().origin = 'cornr'; });
    return out;
  });
  check('group.cull() judges the body\'s middle: a wide sprite whose corner is off screen stays', r.culled === 1 && r.wideAlive === true && r.goneAlive === false && nearPt(r.cullMid, 100, 110), r);
  check("explodeAt() pushes from the body's middle: straight up from a blast below it (no sideways push)", Math.abs(r.boomVel[0]) < 1e-6 && r.boomVel[1] < 0, r.boomVel);
  check("a joint's default length is middle to middle (100), not corner to middle", near(r.jointLength, 100, 0.01), r.jointLength);
  check('clone() keeps the origin, the middle and the turn (so x, y match too)', r.clone.origin === 'bottomRight' && r.clone.same[0] && r.clone.same[1] && nearPt(r.clone.mid, r.cloneMid.x, r.cloneMid.y, 1e-6) && near(r.clone.rot, 30, 1e-6), r);
  check('setting the origin is not a jump in prevPos', nearPt(r.prev, 70, 80), r.prev);
  check('a sprite\'s own non-string field called origin is kept as it is; the sprite is not moved', r.own.origin && r.own.origin.x === 1 && nearPt(r.own.mid, 10, 10) && r.own.x === 10, r.own);
  check('a bad origin name is refused in words, for a sprite and for a group', /TypeError: sprite\.origin must be 'center', 'corner'/.test(r.errSprite) && /"middle"/.test(r.errSprite) && /TypeError: group\.origin must be/.test(r.errGroup), [r.errSprite, r.errGroup]);
  await new Promise((res) => setTimeout(res, 500));
  const tw = await t.frame.evaluate(() => ({ xy: [__tw.x, __tw.y], mid: __tw.centerOfMass }));
  check('tween(\'x\') carries the origin point: the corner ends at 300 (middle 330)', near(tw.xy[0], 300, 1e-6) && nearPt(tw.mid, 330, 20, 1e-6), tw);
  await done('the rest', t);
}

// ---- a group default: new group.Sprite(x, y) puts the ORIGIN at x, y ----------------------------
{
  const t = await run(BLANK);
  const r = await t.frame.evaluate(() => {
    const out = {};
    const g = new Group();
    g.origin = 'corner';
    const a = new g.Sprite(0, 0, 100, 50);
    out.a = { mid: a.centerOfMass, xy: [a.x, a.y], origin: a.origin };
    g.w = 80; g.h = 40;                                       // a size default too, set after the origin
    const b = new g.Sprite(10, 10);
    out.b = { mid: b.centerOfMass, xy: [b.x, b.y] };
    const c = g.newSprite(200, 100);
    out.c = { mid: c.centerOfMass };
    const h = new Group();
    h.w = 60; h.h = 20; h.origin = 'bottom';                  // the size first, then the origin
    const d = new h.Sprite(300, 200);
    out.d = { mid: d.centerOfMass, xy: [d.x, d.y] };
    // existing members keep their place; x, y re-read
    const f = new Group();
    const e = new f.Sprite(100, 100, 40, 40);
    f.origin = 'corner';
    out.e = { mid: e.centerOfMass, xy: [e.x, e.y] };
    // Tiles from a corner group: the grid starts at the corner
    const walls = new Group(); walls.collider = 'static'; walls.origin = 'corner';
    const level = new Tiles(['##', '#'], 0, 0, 40, 40, { '#': walls });
    out.tiles = level.map((s) => [s.centerOfMass.x, s.centerOfMass.y, s.x, s.y]);
    // a Group made with a settings object
    const k = new Group({ origin: 'right' });
    const m = new k.Sprite(100, 100, 40, 40);
    out.k = { mid: m.centerOfMass, xy: [m.x, m.y] };
    return out;
  });
  check("group.origin = 'corner': new g.Sprite(0, 0, 100, 50) has its top-left at (0, 0)", nearPt(r.a.mid, 50, 25) && r.a.xy[0] === 0 && r.a.xy[1] === 0 && r.a.origin === 'corner', r.a);
  check('a size default set after the origin is applied first: 80 x 40 from (10, 10) has its middle at (50, 30)', nearPt(r.b.mid, 50, 30) && r.b.xy[0] === 10 && r.b.xy[1] === 10, r.b);
  check('newSprite() is the same factory', nearPt(r.c.mid, 240, 120), r.c);
  check("the size set BEFORE the origin gives the same: 60 x 20 'bottom' at (300, 200) has its middle at (300, 190)", nearPt(r.d.mid, 300, 190) && r.d.xy[1] === 200, r.d);
  check('existing members stay where they are when the group gets an origin; their x, y re-read', nearPt(r.e.mid, 100, 100) && r.e.xy[0] === 80 && r.e.xy[1] === 80, r.e);
  check('Tiles from a corner-origin group start at the corner: tile (0, 0) middle (20, 20), then (60, 20) and (20, 60)', nearPt({ x: r.tiles[0][0], y: r.tiles[0][1] }, 20, 20) && nearPt({ x: r.tiles[1][0], y: r.tiles[1][1] }, 60, 20) && nearPt({ x: r.tiles[2][0], y: r.tiles[2][1] }, 20, 60) && r.tiles[0][2] === 0 && r.tiles[1][2] === 40, r.tiles);
  check('new Group({ origin }) works', nearPt(r.k.mid, 80, 100) && r.k.xy[0] === 100, r.k);
  await done('group default', t);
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
