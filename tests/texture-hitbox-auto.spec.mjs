// Scenario: a saved texture's painted hitbox is the sprite's collider AUTOMATICALLY (2026-12-02).
//   Setting the texture (sprite.texture =, a group default, a clone) puts its hitbox in with no call;
//   switching to a texture without one, or to null, brings the ordinary box back;
//   sprite.useTextureHitbox(false) turns it off for that sprite and keeps it off; (true) turns it back on.
//   A sprite whose textures have no hitbox is never touched (its collider is not even rebuilt).
// Exercises the REAL surface (browser runner). Exit 0 only if every check prints PASS.
import { launch, serve, runSketch, waitFrames, captureErrors, frameErrors } from './harness.mjs';

const results = [];
function check(name, pass, detail) {
  results.push([name, pass, typeof detail === 'string' ? detail : JSON.stringify(detail)]);
}

// 2 x 2, four colours. The picture does not matter here: the hitbox is in the meta.
const URL2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGO4o6GhseAOw68TcjYnogApvAYPvPI98QAAAABJRU5ErkJggg==';

// 3 x 3 masks, row by row.
//   ell   X . .     ellR  . . X
//         X . .           . . X
//         X X X           X X X
const SAVES = `
  saveTexture('ell', '${URL2}', { hitbox: { w: 3, h: 3, mask: '100100111' } });
  saveTexture('ellR', '${URL2}', { hitbox: { w: 3, h: 3, mask: '001001111' } });
  saveTexture('plain', '${URL2}');
  saveTexture('plain2', '${URL2}', { smooth: true });
  saveTexture('ellAnim', '${URL2}', { frames: 2, frameDelay: 4, hitbox: { w: 3, h: 3, mask: '100100111' } });
  saveTexture('full', '${URL2}', { hitbox: { w: 2, h: 2, mask: '1111' } });
  saveTexture('full1', '${URL2}', { hitbox: { w: 1, h: 1, mask: '1' } });
  saveTexture('badMask', '${URL2}', { hitbox: { w: 3, h: 3, mask: '10' } });
`;

const browser = await launch();
const srv = await serve(8251);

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

// ---- falling balls: the gap is really open, with no call -------------------
{
  // Each wall is 180 x 180 (60 px cells). A ball dropped over the top-right cell
  // falls through the ell's gap to the bottom row (rests at y about 275);
  // over a plain box it rests on the top (y about 155).
  const t = await run(`
    function setup() {
      new Canvas(1000, 400);
      world.gravity.y = 10;
      ${SAVES}
      auto = new Sprite(150, 250, 180, 180, 'static');
      auto.texture = 'ell';                       // no useTextureHitbox() call
      off = new Sprite(400, 250, 180, 180, 'static');
      off.texture = 'ell';
      offReturn = off.useTextureHitbox(false);
      walls = new Group();
      walls.collider = 'static';
      walls.texture = 'ell';                      // a group default, set before the sprite exists
      grouped = new walls.Sprite(650, 250, 180, 180);
      plainWall = new Sprite(900, 250, 180, 180, 'static');
      plainWall.texture = 'plain';
      balls = [210, 460, 710, 960].map((x) => new Sprite(x, 40, 10));
    }
    function draw() { background('#222'); }
  `, 200);
  const r = await t.frame.evaluate(() => ({ ys: balls.map((b) => Math.round(b.y * 10) / 10), offReturn }));
  check('auto: a ball falls through the gap of an L hitbox with no call (rests near y 275)', Math.abs(r.ys[0] - 275) < 3, r);
  check('useTextureHitbox(false): the same texture is a plain box again (rests near y 155)', Math.abs(r.ys[1] - 155) < 3, r);
  check('useTextureHitbox(false) returns true', r.offReturn === true, r);
  check('group default: a new group sprite gets the hitbox (rests near y 275)', Math.abs(r.ys[2] - 275) < 3, r);
  check('a texture without a hitbox stays a box (rests near y 155)', Math.abs(r.ys[3] - 155) < 3, r);
  await done('falling balls', t);
}

// ---- the rule, probed with overlaps() ---------------------------------------
{
  const t = await run(`
    function setup() {
      new Canvas(400, 400);
      world.gravity.y = 0;
      ${SAVES}
    }
    function draw() { background('#222'); }
  `, 10);
  const r = await t.frame.evaluate(() => {
    // A 180 x 180 static wall at (200, 200): cells are 60 px, the top-right cell is
    // centred on (260, 140), the top-left on (140, 140), the bottom-middle on (200, 260).
    const at = (x, y) => new Sprite(x, y, 10, 'none');
    const probe = (wall, x, y) => { const p = at(wall.x + x - 200, wall.y + y - 200); const o = wall.overlaps(p); p.remove(); return o; };
    const shape = (w) => ({ tl: probe(w, 140, 140), tr: probe(w, 260, 140), bm: probe(w, 200, 260) });
    const out = {};
    const s = new Sprite(200, 200, 180, 180, 'static');
    out.none = shape(s);
    s.texture = 'ell'; out.ell = shape(s);
    s.texture = 'ellR'; out.ellR = shape(s);
    s.texture = 'plain'; out.plain = shape(s);
    s.texture = 'ell'; out.ell2 = shape(s);
    s.texture = null; out.nul = shape(s);
    s.texture = 'ell'; out.ell3 = shape(s);
    s.texture = textureNames().find((n) => n === 'crate') || textureNames()[0];
    out.builtinName = s.texture && s.texture.name; out.builtin = shape(s);
    s.texture = 'ellAnim'; out.anim = shape(s); out.animIsAni = !!(s.ani && s.ani.frameCount === 2);
    s.texture = 'badMask'; out.bad = shape(s);
    s.texture = 'ell';
    s.image = '🧱'; out.image = shape(s);       // an image instead of a texture: no texture, no hitbox

    // existing members get the hitbox when the group default is set later
    const g = new Group();
    const m = new g.Sprite(200, 200, 180, 180, 'static');
    g.texture = 'ell'; out.groupLater = shape(m);
    m.remove();

    // useTextureHitbox(false) is sticky across texture changes; (true) turns it back on
    const k = new Sprite(200, 200, 180, 180, 'static');
    k.texture = 'ell';
    out.offRet = k.useTextureHitbox(false); out.off1 = shape(k);
    k.texture = 'ellR'; out.off2 = shape(k);
    k.texture = 'plain'; k.texture = 'ell'; out.off3 = shape(k);
    const copyOff = k.clone(); copyOff.x = 200;
    copyOff.texture = 'ellR'; out.cloneOff = shape(copyOff); copyOff.remove();
    out.onRet = k.useTextureHitbox(true); out.on1 = shape(k);
    k.texture = 'ellR'; out.on2 = shape(k);
    out.againRet = k.useTextureHitbox(); out.again = shape(k);
    k.texture = 'plain';
    out.noBoxRet = k.useTextureHitbox(); out.noBox = shape(k);
    k.texture = 'ell'; out.afterNoBox = shape(k);    // still on: the next hitbox texture is used
    k.texture = null;
    out.noTexRet = k.useTextureHitbox();
    k.remove();

    // a clone keeps the hitbox, and follows its own texture afterwards
    const src = new Sprite(200, 200, 180, 180, 'static');
    src.texture = 'ell';
    const c = src.clone();
    src.remove();
    out.clone = shape(c);
    c.texture = 'ellR'; out.cloneSwitch = shape(c);
    c.texture = 'plain'; out.clonePlain = shape(c);
    c.remove();
    s.remove();
    return out;
  });
  const ELL = { tl: true, tr: false, bm: true }, ELLR = { tl: false, tr: true, bm: true }, BOX = { tl: true, tr: true, bm: true };
  const is = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  check('no texture: the ordinary box', is(r.none, BOX), r.none);
  check('setting a hitbox texture uses its hitbox at once (no call)', is(r.ell, ELL), r.ell);
  check('switching to another hitbox texture uses that one', is(r.ellR, ELLR), r.ellR);
  check('switching to a texture without a hitbox brings the box back', is(r.plain, BOX), r.plain);
  check('and back to the hitbox texture', is(r.ell2, ELL), r.ell2);
  check('.texture = null brings the box back', is(r.nul, BOX), r.nul);
  check('.texture = null, then a hitbox texture again', is(r.ell3, ELL), r.ell3);
  check(`a built-in texture (${r.builtinName}) has no hitbox: the box`, is(r.builtin, BOX) && !!r.builtinName, r);
  check('an animated texture uses its one hitbox', is(r.anim, ELL) && r.animIsAni, r);
  check('a broken mask is ignored: the box', is(r.bad, BOX), r.bad);
  check('.image instead of a texture: the box', is(r.image, BOX), r.image);
  check('group.texture set later gives existing members the hitbox', is(r.groupLater, ELL), r.groupLater);
  check('useTextureHitbox(false) returns true and gives the box', r.offRet === true && is(r.off1, BOX), r);
  check('it stays off when the texture changes', is(r.off2, BOX) && is(r.off3, BOX), r);
  check('a clone of a sprite with it off stays off', is(r.cloneOff, BOX), r.cloneOff);
  check('useTextureHitbox(true) returns true and puts the current hitbox back', r.onRet === true && is(r.on1, ELL), r);
  check('and it follows texture changes again', is(r.on2, ELLR), r.on2);
  check('useTextureHitbox() on a sprite already using it: true, unchanged', r.againRet === true && is(r.again, ELLR), r);
  check('useTextureHitbox() with a texture without a hitbox returns false', r.noBoxRet === false && is(r.noBox, BOX), r);
  check('...but it is on: the next hitbox texture is used', is(r.afterNoBox, ELL), r.afterNoBox);
  check('useTextureHitbox() with no texture returns false', r.noTexRet === false, r);
  check('a clone keeps the hitbox', is(r.clone, ELL), r.clone);
  check('a clone switches with its own texture', is(r.cloneSwitch, ELLR) && is(r.clonePlain, BOX), r);
  await done('the rule', t);
}

// ---- no needless rebuilds, and no change for no-hitbox sprites --------------
{
  const t = await run(`
    function setup() {
      new Canvas(400, 400);
      world.gravity.y = 0;
      ${SAVES}
      counted = (s) => { s._builds = 0; const real = s._buildFixture; s._buildFixture = function () { this._builds++; return real.call(this); }; return s; };
      same = counted(new Sprite(100, 100, 60, 60, 'static')); same.texture = 'ell'; same._builds = 0;
      alt = counted(new Sprite(200, 100, 60, 60, 'static')); alt.texture = 'ell'; alt._builds = 0;
      firstBoxes = alt._hitbox;
      plainS = counted(new Sprite(300, 100, 60, 60));
      plainFixture = plainS._fixture;
      tick = 0;
    }
    function update() {
      tick++;
      same.texture = 'ell';                           // the same texture every frame
      alt.texture = tick % 2 ? 'ellR' : 'ell';        // two hitbox textures, alternating
      plainS.texture = tick % 2 ? 'plain' : 'plain2'; // two textures without hitboxes, alternating
      if (tick % 3 === 0) plainS.texture = null;
      if (tick % 5 === 0) plainS.image = '🙂';
      if (tick === 7) plainS.addAni('walk', 'plain', 1);
    }
    function draw() { background('#222'); }
  `, 40);
  const r = await t.frame.evaluate(() => {
    const before = alt._builds;
    alt.texture = 'ellR'; alt.texture = 'ell';
    return {
      tick, same: same._builds, alt: before, plainBuilds: plainS._builds,
      plainSameFixture: plainS._fixture === plainFixture, plainHitbox: plainS._hitbox,
      boxesShared: alt._hitbox === firstBoxes,
    };
  });
  check('setting the same hitbox texture every frame never rebuilds the collider', r.same === 0, r);
  check('alternating two hitbox textures rebuilds once per switch', r.alt > 10 && r.alt <= r.tick + 1, r);
  check('the parsed hitbox is cached: switching back gives the very same boxes', r.boxesShared === true, r);
  check('textures without a hitbox, null, .image and addAni never rebuild a plain sprite', r.plainBuilds === 0 && r.plainSameFixture && r.plainHitbox === null, r);
  await done('no needless rebuilds', t);
}

// ---- physics carries on through a switch -------------------------------------
{
  const t = await run(`
    function setup() {
      new Canvas(600, 400);
      world.gravity.y = 10;
      ${SAVES}
      floor = new Sprite(300, 300, 400, 40, 'static');
      floor.texture = 'full';
      crate = new Sprite(300, 200, 40, 40);
      crate.texture = 'full';
      crate.rotationLock = true;
      ghost = new Sprite(100, 100, 40, 40, 'none');
      ghost.texture = 'ell';
      mover = new Sprite(100, 50, 30, 30, 'kinematic');
      mover.texture = 'ell';
      mover.vel.x = 1;
      counts = [];
      tick = 0;
    }
    function update() {
      tick++;
      if (tick > 90) {
        // swap the resting pair's hitboxes every 4 frames while they touch
        if (tick % 4 === 0) { floor.texture = floor.texture.name === 'full' ? 'full1' : 'full'; crate.texture = crate.texture.name === 'full' ? 'full1' : 'full'; }
        counts.push(crate.colliding(floor));
      }
      if (tick % 6 === 0) { ghost.texture = ghost.texture.name === 'ell' ? 'ellR' : 'ell'; mover.texture = mover.texture.name === 'ell' ? 'ellR' : 'ell'; }
    }
    function draw() { background('#222'); }
  `, 160);
  const r = await t.frame.evaluate(() => {
    let rising = counts.length > 20;
    for (let i = 1; i < counts.length; i++) if (counts[i] !== counts[i - 1] + 1) rising = false;
    return {
      n: counts.length, first: counts[0], last: counts[counts.length - 1], rising,
      crateY: crate.y, crateVy: crate.vel.y, crateRot: crate.rotation, crateHitbox: !!crate._hitbox,
      ghostCollider: ghost.collider, ghostY: ghost.y, ghostSensor: ghost._hitboxFixtures && ghost._hitboxFixtures.every((f) => f.isSensor()),
      moverCollider: mover.collider, moverVx: mover.vel.x, moverY: mover.y,
      floorCollider: floor.collider,
    };
  });
  check('colliding() keeps counting up while both hitboxes are swapped mid-contact', r.rising, r);
  check('the resting crate stays put (no jump, no sinking)', Math.abs(r.crateY - 260) < 2 && Math.abs(r.crateVy) < 0.5 && r.crateRot === 0 && r.crateHitbox, r);
  check("collider 'none' stays a sensor that ignores gravity through switches", r.ghostCollider === 'none' && r.ghostSensor === true && r.ghostY === 100, r);
  check("a kinematic sprite keeps its collider and its velocity through switches", r.moverCollider === 'kinematic' && Math.abs(r.moverVx - 1) < 1e-6 && r.moverY === 50, r);
  check("a static sprite stays static", r.floorCollider === 'static', r);
  await done('physics through a switch', t);
}

// ---- the size limit: 128 x 128 works (shCode #191), 129 does not ---------------------
{
  const t = await run(`
    function setup() {
      new Canvas(600, 400);
      world.gravity.y = 0;
      const solidLeft = (n) => Array.from({ length: n * n }, (_, i) => (i % n < n / 2 ? '1' : '0')).join('');
      saveTexture('big128', '${URL2}', { hitbox: { w: 128, h: 128, mask: solidLeft(128) } });
      saveTexture('big129', '${URL2}', { hitbox: { w: 129, h: 129, mask: '1'.repeat(129 * 129) } });
      big = new Sprite(200, 200, 180, 180, 'static'); big.texture = 'big128';
      tooBig = new Sprite(500, 200, 180, 180, 'static'); tooBig.texture = 'big129';
    }
    function draw() { background('#222'); }
  `, 10);
  const r = await t.frame.evaluate(() => {
    const probe = (wall, dx) => { const p = new Sprite(wall.x + dx, wall.y, 6, 'none'); const o = wall.overlaps(p); p.remove(); return o; };
    return {
      solidHalf: probe(big, -45), emptyHalf: probe(big, 45), hasBoxes: !!big._hitbox,
      tooBigBoxes: !!tooBig._hitbox, tooBigFallsBack: probe(tooBig, 45),
    };
  });
  check('a 128 x 128 hitbox is used: the solid left half is hit, the empty right half is not', r.hasBoxes && r.solidHalf === true && r.emptyHalf === false, r);
  check('a 129 x 129 hitbox is refused: the sprite stays a plain box', r.tooBigBoxes === false && r.tooBigFallsBack === true, r);
  await done('size limit', t);
}

// ---- the piece limit: 2048 rectangles (the most a 64 x 64 mask could ever make) is kept, more is a plain box ----------
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = captureErrors(page);
  const warnings = [];
  page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
  const frame = await runSketch(page, srv.base, `
    function setup() {
      new Canvas(600, 400);
      world.gravity.y = 0;
      const checker = (n) => Array.from({ length: n * n }, (_, i) => (((i % n) + Math.floor(i / n)) % 2 ? '1' : '0')).join('');
      saveTexture('chk64', '${URL2}', { hitbox: { w: 64, h: 64, mask: checker(64) } });    // 2048 rectangles
      saveTexture('chk128', '${URL2}', { hitbox: { w: 128, h: 128, mask: checker(128) } }); // 8192 rectangles
      ok = new Sprite(150, 200, 180, 180, 'static'); ok.texture = 'chk64';
      refused = new Sprite(450, 200, 180, 180, 'static'); refused.texture = 'chk128';
      refused2 = new Sprite(450, 100, 180, 180, 'static'); refused2.texture = 'chk128';   // a second sprite, the same texture
    }
    function draw() { background('#222'); }
  `);
  await waitFrames(frame, 10);
  const r = await frame.evaluate(() => ({
    okPieces: ok._hitbox ? ok._hitbox.length : 0, refusedPieces: refused._hitbox ? refused._hitbox.length : 0,
    refusedIsBox: refused.overlaps(new Sprite(450, 200, 4, 'none')),
  }));
  check('a 64 x 64 checkerboard (2048 rectangles, the most that was ever possible) is still a hitbox', r.okPieces === 2048, r);
  check('a 128 x 128 checkerboard (8192) is refused: the sprite is a plain box, so a point in its middle overlaps it', r.refusedPieces === 0 && r.refusedIsBox === true, r);
  const said = warnings.filter((w) => /chk128/.test(w));
  check('the refusal says so in the sketch console, once for two sprites, naming the texture, the count and the limit',
    said.length === 1 && /8192 rectangles/.test(said[0]) && /at most 2048/.test(said[0]) && /plain box/.test(said[0]), warnings);
  check('...and the 64 x 64 one, which is allowed, says nothing', !warnings.some((w) => /chk64/.test(w)), warnings);
  const errs = [...errors, ...(await frameErrors(page))];
  check('piece limit: no errors', errs.length === 0, errs);
  await page.close();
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
