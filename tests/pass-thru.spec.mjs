// Scenario: sprite.passThru(other) / group.passThru(other) (#161, 2026-12-05).
//   Two kinds of projectile fly through each other but both still hit walls and the player:
//   the pair does not collide (colliding/collides/collided stay 0), overlaps() still sees the crossing,
//   everything else collides as usual. Sprite-sprite, sprite-group, group-group, both directions,
//   a group with itself, members that join later, undo with (other, false), argument errors.
// Exercises the REAL surface (browser runner). Exit 0 only if every check prints PASS.
import { launch, serve, runSketch, waitFrames, captureErrors, frameErrors } from './harness.mjs';

const results = [];
function check(name, pass, detail) {
  results.push([name, pass, typeof detail === 'string' ? detail : JSON.stringify(detail)]);
}

const browser = await launch();
const srv = await serve(8261);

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

// A head-on crossing: `a` goes right, `b` goes left, same height, bouncy, no gravity.
// `setup` is spliced in after the two sprites exist. The sketch records per frame
// whether the pair collided / overlapped and the final order of the two.
const CROSS = (mid) => `
  let a, b, collided = 0, collides = 0, overlapped = 0;
  function setup() {
    new Canvas(800, 300);
    world.gravity.y = 0;
    a = new Sprite(100, 150, 40, 40); a.vel.x = 4; a.bounciness = 1; a.color = 'orange';
    b = new Sprite(700, 150, 40, 40); b.vel.x = -4; b.bounciness = 1; b.color = 'skyblue';
    ${mid}
  }
  function update() {
    if (a.colliding(b)) collided++;
    if (a.collides(b)) collides++;
    if (a.overlaps(b)) overlapped++;
  }
  function draw() { background('#222'); }
`;
const read = (f) => f.evaluate(() => ({ ax: a.x, bx: b.x, avx: a.vel.x, bvx: b.vel.x, collided, collides, overlapped }));

// ---- the control: with no passThru() they collide and bounce back ------------
{
  const t = await run(CROSS(''), 170);
  const r = await read(t.frame);
  check('control: without passThru the two collide (collides() fired) and turn back', r.collides > 0 && r.avx < 0 && r.bvx > 0, r);
  await done('control', t);
}

// ---- sprite with sprite, both directions -----------------------------------
for (const [label, call] of [['a.passThru(b)', 'a.passThru(b);'], ['b.passThru(a)', 'b.passThru(a);']]) {
  const t = await run(CROSS(call), 170);
  const r = await read(t.frame);
  check(`${label}: they cross (a ends right of b) at full speed`, r.ax > r.bx && Math.abs(r.avx - 4) < 0.01 && Math.abs(r.bvx + 4) < 0.01, r);
  check(`${label}: colliding(), collides() never fire`, r.collided === 0 && r.collides === 0, r);
  check(`${label}: overlaps() still reports the crossing`, r.overlapped > 5, r);
  await done(label, t);
}

// ---- sprite with a group, group with a group --------------------------------
{
  const t = await run(`
    let shots, rocks, hit = 0, ov = 0;
    function setup() {
      new Canvas(800, 300);
      world.gravity.y = 0;
      shots = new Group(); rocks = new Group();
      for (const g of [shots, rocks]) { g.w = 30; g.h = 30; g.bounciness = 1; }
      for (let i = 0; i < 3; i++) {
        const s = new shots.Sprite(100, 60 + i * 80); s.vel.x = 4;
        const r = new rocks.Sprite(700, 60 + i * 80); r.vel.x = -4;
      }
      shots.passThru(rocks);
    }
    function update() { if (shots.colliding(rocks)) hit++; if (shots.overlaps(rocks)) ov++; }
    function draw() { background('#222'); }
  `, 170);
  const r = await t.frame.evaluate(() => ({ hit, ov, sx: shots.map((s) => s.x), rx: rocks.map((s) => s.x), svx: shots.map((s) => s.vel.x) }));
  check('group.passThru(group): every shot crosses every rock', r.sx.every((x, i) => x > r.rx[i]) && r.svx.every((v) => Math.abs(v - 4) < 0.01), r);
  check('group.passThru(group): no collision counted, overlaps() sees it', r.hit === 0 && r.ov > 5, r);
  await done('group with group', t);
}
{
  // sprite.passThru(group) and group.passThru(sprite), the second written the other way round
  const t = await run(`
    let one, shots, hit = 0, ov = 0;
    function setup() {
      new Canvas(800, 300);
      world.gravity.y = 0;
      one = new Sprite(700, 150, 40, 40); one.vel.x = -4; one.bounciness = 1;
      shots = new Group(); shots.w = 30; shots.h = 30; shots.bounciness = 1;
      const s = new shots.Sprite(100, 150); s.vel.x = 4;
      shots.passThru(one);
    }
    function update() { if (one.colliding(shots)) hit++; if (one.overlaps(shots)) ov++; }
    function draw() { background('#222'); }
  `, 170);
  const r = await t.frame.evaluate(() => ({ hit, ov, ox: one.x, sx: shots[0].x }));
  check('group.passThru(sprite): crosses, no collision, overlaps sees it', r.hit === 0 && r.ov > 5 && r.sx > r.ox, r);
  await done('group with sprite', t);
}
{
  const t = await run(`
    let one, shots, hit = 0, ov = 0;
    function setup() {
      new Canvas(800, 300);
      world.gravity.y = 0;
      shots = new Group(); shots.w = 30; shots.h = 30; shots.bounciness = 1;
      const s = new shots.Sprite(100, 150); s.vel.x = 4;
      one = new Sprite(700, 150, 40, 40); one.vel.x = -4; one.bounciness = 1;
      one.passThru(shots);
    }
    function update() { if (shots.colliding(one)) hit++; if (shots.overlaps(one)) ov++; }
    function draw() { background('#222'); }
  `, 170);
  const r = await t.frame.evaluate(() => ({ hit, ov, ox: one.x, sx: shots[0].x }));
  check('sprite.passThru(group): crosses, no collision, overlaps sees it', r.hit === 0 && r.ov > 5 && r.sx > r.ox, r);
  await done('sprite with group', t);
}

// ---- the whole point: they pass each other but still hit a wall and the player ---
{
  const t = await run(`
    let arrows, bolts, wall, player, arrowWall = 0, boltPlayer = 0, arrowBolt = 0;
    function setup() {
      new Canvas(800, 300);
      world.gravity.y = 0;
      wall = new Sprite(790, 80, 20, 160, 'static');
      player = new Sprite(10, 220, 20, 120, 'static');
      arrows = new Group(); arrows.w = 30; arrows.h = 14; arrows.bounciness = 1; arrows.color = 'orange';
      bolts = new Group(); bolts.w = 30; bolts.h = 14; bolts.bounciness = 1; bolts.color = 'skyblue';
      arrows.passThru(bolts);
      const a = new arrows.Sprite(300, 80); a.vel.x = 5;     // flies right, meets the wall
      const b = new bolts.Sprite(500, 220); b.vel.x = -5;    // flies left, meets the player
      const a2 = new arrows.Sprite(300, 150); a2.vel.x = 5;  // crosses the bolt on its way (same row as b2)
      const b2 = new bolts.Sprite(500, 150); b2.vel.x = -5;
    }
    function update() {
      if (arrows.colliding(wall)) arrowWall++;
      if (bolts.colliding(player)) boltPlayer++;
      if (arrows.colliding(bolts)) arrowBolt++;
    }
    function draw() { background('#222'); }
  `, 170);
  const r = await t.frame.evaluate(() => ({ arrowWall, boltPlayer, arrowBolt, a0vx: arrows[0].vel.x, b0vx: bolts[0].vel.x, a1x: arrows[1].x, b1x: bolts[1].x }));
  check('the arrow still hits the wall and bounces back', r.arrowWall > 0 && r.a0vx < 0, r);
  check('the bolt still hits the player and bounces back', r.boltPlayer > 0 && r.b0vx > 0, r);
  check('the arrow and the bolt in the same row crossed each other', r.a1x > r.b1x && r.arrowBolt === 0, r);
  await done('wall and player still count', t);
}

// ---- a group with itself ------------------------------------------------------
{
  const t = await run(`
    let shots, hit = 0;
    function setup() {
      new Canvas(800, 300);
      world.gravity.y = 0;
      shots = new Group(); shots.w = 30; shots.h = 30; shots.bounciness = 1;
      const a = new shots.Sprite(100, 150); a.vel.x = 4;
      const b = new shots.Sprite(700, 150); b.vel.x = -4;
      shots.passThru(shots);
    }
    function update() { if (shots[0].colliding(shots[1])) hit++; }
    function draw() { background('#222'); }
  `, 170);
  const r = await t.frame.evaluate(() => ({ hit, a: shots[0].x, b: shots[1].x, avx: shots[0].vel.x }));
  check('shots.passThru(shots): members of one group pass through each other', r.hit === 0 && r.a > r.b && Math.abs(r.avx - 4) < 0.01, r);
  await done('group with itself', t);
}

// ---- members that join later are covered, members that leave are not ---------
{
  const t = await run(`
    let shots, rocks, late, early, hit = 0, lateHit = 0, outsider, outHit = 0;
    function setup() {
      new Canvas(800, 300);
      world.gravity.y = 0;
      shots = new Group(); rocks = new Group();
      for (const g of [shots, rocks]) { g.w = 30; g.h = 30; g.bounciness = 1; }
      shots.passThru(rocks);                         // both groups are still empty
      early = new shots.Sprite(100, 80); early.vel.x = 4;
      late = new rocks.Sprite(700, 80); late.vel.x = -4;          // made after the rule
      // a plain sprite put into a group later with push()
      outsider = new Sprite(100, 200, 30, 30); outsider.bounciness = 1; outsider.vel.x = 4;
      shots.push(outsider);
      const r2 = new Sprite(700, 200, 30, 30); r2.bounciness = 1; r2.vel.x = -4;
      rocks.push(r2);
    }
    function update() {
      if (early.colliding(late)) hit++;
      if (outsider.colliding(rocks[1])) outHit++;
    }
    function draw() { background('#222'); }
  `, 170);
  const r = await t.frame.evaluate(() => ({ hit, outHit, ex: early.x, lx: late.x, ox: outsider.x, rx: rocks[1].x }));
  check('sprites made by new group.Sprite() after the rule pass through', r.hit === 0 && r.ex > r.lx, r);
  check('a sprite added with group.push() after the rule passes through too', r.outHit === 0 && r.ox > r.rx, r);
  await done('future members', t);
}
{
  // leaving the group puts the collision back
  const t = await run(`
    let shots, rocks, a, b, hit = 0;
    function setup() {
      new Canvas(800, 300);
      world.gravity.y = 0;
      shots = new Group(); rocks = new Group();
      a = new shots.Sprite(100, 150, 30, 30); a.bounciness = 1; a.vel.x = 4;
      b = new rocks.Sprite(700, 150, 30, 30); b.bounciness = 1; b.vel.x = -4;
      shots.passThru(rocks);
      rocks.remove(b);                               // no longer a rock: collides with shots again
    }
    function update() { if (a.collides(b)) hit++; }
    function draw() { background('#222'); }
  `, 170);
  const r = await t.frame.evaluate(() => ({ hit, avx: a.vel.x }));
  check('a sprite taken out of the group collides again', r.hit > 0 && r.avx < 0, r);
  await done('leaving a group', t);
}

{
  // joining a group that a rule names ends a contact that already exists
  const t = await run(`
    let shots, rocks, rock, box, hitAfter = 0, joined = false;
    function setup() {
      new Canvas(800, 300);
      world.gravity.y = 10;
      new Sprite(400, 290, 800, 20, 'static');
      shots = new Group(); rocks = new Group();
      shots.passThru(rocks);
      rock = new rocks.Sprite(400, 250, 60, 60);                  // rests on the floor
      box = new Sprite(400, 180, 40, 40);                         // rests on the rock
    }
    function update() {
      if (frameCount === 60) { shots.push(box); joined = true; }
      if (joined && frameCount > 70 && box.colliding(rock)) hitAfter++;
    }
    function draw() { background('#222'); }
  `, 150);
  const r = await t.frame.evaluate(() => ({ hitAfter, boxY: box.y, rockY: rock.y }));
  check('push() into a group a rule names ends a contact that was already there', r.hitAfter === 0 && r.boxY > r.rockY - 10, r);
  await done('push while touching', t);
}

// ---- undo: passThru(other, false) --------------------------------------------
{
  const t = await run(CROSS(`
    a.passThru(b);
    after(5, () => a.passThru(b, false));            // changes its mind before they meet
  `), 170);
  const r = await read(t.frame);
  check('passThru(other, false) before they meet: they collide and turn back', r.collides > 0 && r.avx < 0 && r.bvx > 0, r);
  await done('undo before meeting', t);
}
{
  // undone while they are crossing: contacts that exist are asked again
  const t = await run(`
    let a, b, collidedAfter = 0, off = false;
    function setup() {
      new Canvas(800, 300);
      world.gravity.y = 0;
      a = new Sprite(300, 150, 60, 60); b = new Sprite(330, 150, 60, 60);   // already overlapping
      a.passThru(b);
    }
    function update() {
      if (frameCount === 40) { a.passThru(b, false); off = true; }
      if (off && a.colliding(b)) collidedAfter++;
    }
    function draw() { background('#222'); }
  `, 120);
  const r = await t.frame.evaluate(() => ({ collidedAfter, dx: Math.abs(a.x - b.x) }));
  check('undone while overlapping: the two are pushed apart again', r.collidedAfter > 0 && r.dx > 55, r);
  await done('undo while overlapping', t);
}
{
  // turned on while touching: the contact goes away at once
  const t = await run(`
    let a, b, before = 0, after = 0;
    function setup() {
      new Canvas(800, 300);
      world.gravity.y = 10;
      new Sprite(400, 290, 800, 20, 'static');
      a = new Sprite(400, 260, 40, 40); b = new Sprite(400, 200, 40, 40);   // b rests on a
    }
    function update() {
      if (frameCount < 60 && b.colliding(a)) before++;
      if (frameCount === 60) a.passThru(b);
      if (frameCount > 70 && b.colliding(a)) after++;
    }
    function draw() { background('#222'); }
  `, 150);
  const r = await t.frame.evaluate(() => ({ before, after, ay: a.y, by: b.y }));
  check('turned on while one rests on the other: it sinks through (floor still holds both)', r.before > 10 && r.after === 0 && r.by > r.ay - 5, r);
  await done('on while touching', t);
}

// ---- sensors are left alone ---------------------------------------------------
{
  const t = await run(`
    let a, b, feet, seen = 0;
    function setup() {
      new Canvas(800, 300);
      world.gravity.y = 0;
      a = new Sprite(100, 150, 40, 40); a.vel.x = 4;
      b = new Sprite(700, 150, 40, 40); b.vel.x = -4;
      feet = a.addSensor(0, 0, 60, 60);
      a.passThru(b);
    }
    function update() { if (feet.overlaps(b)) seen++; }
    function draw() { background('#222'); }
  `, 170);
  const r = await t.frame.evaluate(() => ({ seen, ax: a.x, bx: b.x }));
  check('an addSensor() box still sees a sprite its owner passes through', r.seen > 5 && r.ax > r.bx, r);
  await done('sensors', t);
}

// ---- the call itself ----------------------------------------------------------
{
  const t = await run(`
    let a, b, g, out = {};
    function setup() {
      new Canvas(200, 200);
      a = new Sprite(50, 50, 20, 20); b = new Sprite(150, 50, 20, 20); g = new Group();
      const grab = (name, fn) => { try { fn(); out[name] = 'no error'; } catch (e) { out[name] = e.constructor.name + ': ' + e.message; } };
      grab('string', () => a.passThru('bullets'));
      grab('nothing', () => a.passThru());
      grab('null', () => a.passThru(null));
      grab('self', () => a.passThru(a));
      grab('flag', () => a.passThru(b, 'no'));
      grab('groupString', () => g.passThru(5));
      out.returnsSprite = a.passThru(b) === a;
      out.returnsGroup = g.passThru(b) === g;
      grab('groupSelf', () => g.passThru(g));
      grab('undoNotSet', () => a.passThru(g, false));
    }
    function draw() { background('#222'); }
  `, 10);
  const r = await t.frame.evaluate(() => out);
  const errName = (s) => typeof s === 'string' && s.startsWith('TypeError: ');
  check('a string is refused: TypeError that names the call', errName(r.string) && /sprite\.passThru\(other\)/.test(r.string) && /sprite or a group/.test(r.string) && /"bullets"/.test(r.string), r.string);
  check('no argument and null are refused', errName(r.nothing) && errName(r.null) && /null/.test(r.null), [r.nothing, r.null]);
  check('a sprite passing through itself is refused in plain words', errName(r.self) && /itself/.test(r.self), r.self);
  check('a flag that is not true/false is refused', errName(r.flag) && /true or false/.test(r.flag), r.flag);
  check('group.passThru names group.passThru in its error', errName(r.groupString) && /group\.passThru\(other\)/.test(r.groupString), r.groupString);
  check('passThru returns the sprite or the group, for chaining', r.returnsSprite === true && r.returnsGroup === true, r);
  check('a group with itself and undoing a rule that was never set are fine', r.groupSelf === 'no error' && r.undoNotSet === 'no error', r);
  await done('the call', t);
}

// ---- a deleted sprite takes its rules with it, others are unaffected ----------
{
  const t = await run(`
    let a, b, c, hit = 0;
    function setup() {
      new Canvas(800, 300);
      world.gravity.y = 0;
      a = new Sprite(100, 150, 30, 30); a.bounciness = 1; a.vel.x = 4;
      b = new Sprite(700, 150, 30, 30); b.bounciness = 1; b.vel.x = -4;
      a.passThru(b);
      c = new Sprite(500, 60, 30, 30); c.passThru(a);
      c.remove();
    }
    function update() { if (a.collides(b)) hit++; }
    function draw() { background('#222'); }
  `, 170);
  const r = await t.frame.evaluate(() => ({ hit, ax: a.x, bx: b.x }));
  check('deleting an unrelated sprite that had a rule leaves the other rule alone', r.hit === 0 && r.ax > r.bx, r);
  await done('delete', t);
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
