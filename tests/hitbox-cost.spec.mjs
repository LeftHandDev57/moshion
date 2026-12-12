// Scenario (shCode #191): a texture hitbox of a few hundred shapes must be cheap to BUILD and to TEST.
//   Before: planck worked the body's mass out again after every shape added or removed (the square of the count), and
//   every pair of sprites whose boxes overlapped had every shape tested against every shape each frame, so six static
//   walls with 230 shapes each ran at 2 fps with nothing moving.
//   What has to hold: the answers are EXACTLY the old ones (overlaps() against a test of every pair of shapes, on random
//   placements, rotated and not), the mass still follows the hitbox's area, and the cost is reasonable (generous floors).
// Exercises the REAL surface (browser runner). Exit 0 only if every check prints PASS.
import { launch, serve, runSketch, waitFrames, captureErrors, frameErrors } from './harness.mjs';

const results = [];
function check(name, pass, detail) {
  results.push([name, pass, typeof detail === 'string' ? detail : JSON.stringify(detail)]);
}
const URL2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGO4o6GhseAOw68TcjYnogApvAYPvPI98QAAAABJRU5ErkJggg==';

const browser = await launch();
const srv = await serve(8255);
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

// A 128 x 128 mask in blocks of `k` cells, on or off at random: about 230 shapes at k = 4.
const blocks = (k, seed) => `(() => { let s = ${seed}; const B = 128 / ${k}, c = [];
  for (let i = 0; i < B * B; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; c.push((s >> 16) & 1); }
  return Array.from({ length: 128 * 128 }, (_, i) => c[Math.floor(Math.floor(i / 128) / ${k}) * B + Math.floor((i % 128) / ${k})] ? '1' : '0').join(''); })()`;

// ---- 1. the answers are the same as testing every pair of shapes ----------------------------------
{
  const t = await run(`
    function setup() {
      new Canvas(900, 700);
      world.gravity.y = 0;
      saveTexture('mapA', '${URL2}', { hitbox: { w: 128, h: 128, mask: ${blocks(4, 3)} } });
      saveTexture('mapB', '${URL2}', { hitbox: { w: 128, h: 128, mask: ${blocks(8, 9)} } });
      saveTexture('small', '${URL2}', { hitbox: { w: 8, h: 8, mask: '1011010111100110101101101011010111100110101101101010110110101101'.slice(0, 64) } });
    }
    function draw() { background('#222'); }
  `, 10);
  const r = await t.frame.evaluate(() => {
    const pl = window.planck;
    const ref = (a, b) => {
      const xa = a._body.getTransform(), xb = b._body.getTransform();
      const fa = a._hitboxFixtures || [a._fixture], fb = b._hitboxFixtures || [b._fixture];
      return fa.some((f) => fb.some((g) => pl.testOverlap(f.getShape(), 0, g.getShape(), 0, xa, xb)));
    };
    let seed = 17; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000; };
    const kinds = [['mapA', 400], ['mapB', 300], ['small', 60]];
    let tried = 0, differ = 0, trues = 0, falses = 0; const sample = [];
    for (let i = 0; i < 400; i++) {
      const [ta, sa] = kinds[Math.floor(rnd() * 3)], [tb, sb] = kinds[Math.floor(rnd() * 3)];
      const a = new Sprite(300 + rnd() * 300, 300 + rnd() * 100, sa, sa, 'static'); a.texture = ta; a.rotation = rnd() < 0.5 ? 0 : rnd() * 360;
      // a plain sprite too, now and then: a box or a circle against a hitbox
      const plain = rnd() < 0.25;
      const b = plain ? new Sprite(250 + rnd() * 400, 250 + rnd() * 200, rnd() < 0.5 ? 30 : 50, rnd() < 0.5 ? 30 : 50, 'static')
        : new Sprite(250 + rnd() * 400, 250 + rnd() * 200, sb, sb, 'static');
      if (!plain) { b.texture = tb; b.rotation = rnd() < 0.5 ? 0 : rnd() * 360; }
      const got = a.overlaps(b), want = ref(a, b);
      tried++; if (got !== want) { differ++; if (sample.length < 3) sample.push([ta, tb, plain, got, want]); }
      want ? trues++ : falses++;
      a.remove(); b.remove();
    }
    return { tried, differ, trues, falses, sample };
  });
  check('overlaps() gives exactly the answer of testing every pair of shapes: 400 random placements, rotated and not, hitbox and plain', r.differ === 0 && r.tried === 400, r);
  check('...and the placements really cover both answers (so this cannot pass by always saying one thing)', r.trues > 50 && r.falses > 50, r);
  await done('same answers', t);
}

// ---- 2. the physics is unchanged: a dynamic hitbox sprite's mass follows the hitbox's area -------------
{
  const t = await run(`
    function setup() {
      new Canvas(600, 400);
      world.gravity.y = 0;
      saveTexture('ell', '${URL2}', { hitbox: { w: 3, h: 3, mask: '100100111' } });   // 5 of 9 cells solid
      a = new Sprite(100, 100, 180, 180); a.texture = 'ell';
      b = new Sprite(400, 100, 180, 180);
      c = new Sprite(250, 300, 180, 180); c.density = 3; c.texture = 'ell';
      a.w = 240; a.w = 180;                                                                 // rebuilt twice
    }
    function draw() { background('#222'); }
  `, 10);
  const r = await t.frame.evaluate(() => ({ a: a.mass, b: b.mass, c: c.mass }));
  // 180 px = 6 m: a plain box is 36 kg at density 1; the L covers 5/9 of it
  check('a hitbox sprite weighs its hitbox: 5/9 of a plain box (20 of 36), after being rebuilt twice', Math.abs(r.a - 20) < 0.05 && Math.abs(r.b - 36) < 0.05, r);
  check('...and its density still counts (3 x 20 = 60)', Math.abs(r.c - 60) < 0.2, r);
  await done('mass', t);
}

// ---- 3. cost ------------------------------------------------------------------------------------------
{
  // six static walls of about 230 shapes, side by side so their boxes overlap, nothing else going on
  const t = await run(`
    function setup() {
      new Canvas(1600, 900);
      saveTexture('big', '${URL2}', { hitbox: { w: 128, h: 128, mask: ${blocks(4, 3)} } });
      walls = [];
      for (let i = 0; i < 6; i++) { const w = new Sprite(150 + i * 250, 450, 400, 400, 'static'); w.texture = 'big'; walls.push(w); }
      n0 = 0;
    }
    function draw() { background('#222'); }
  `, 30);
  const r = await t.frame.evaluate(() => new Promise((res) => {
    const f0 = frameCount, t0 = performance.now();
    setTimeout(() => res({ pieces: walls[0]._hitbox.length, fps: Math.round((frameCount - f0) / ((performance.now() - t0) / 1000)) }), 2000);
  }));
  check('six overlapping static walls of 230 shapes run at 25 fps or better (they ran at 2)', r.pieces > 150 && r.fps >= 25, r);
  await done('six walls', t);
}
{
  // a moving sprite whose hitbox is rebuilt every frame (its width changes: scale does the same where it exists)
  const t = await run(`
    function setup() {
      new Canvas(800, 500);
      world.gravity.y = 10;
      saveTexture('big', '${URL2}', { hitbox: { w: 128, h: 128, mask: ${blocks(4, 3)} } });
      floor = new Sprite(400, 490, 800, 20, 'static');
      walker = new Sprite(300, 300, 200, 200); walker.texture = 'big';
      ms = [];
    }
    function update() { const t0 = performance.now(); walker.w = 200 + 20 * Math.sin(frameCount / 6); ms.push(performance.now() - t0); }
    function draw() { background('#222'); }
  `, 120);
  const r = await t.frame.evaluate(() => {
    const a = ms.slice(5).sort((x, y) => x - y);
    return { pieces: walker._hitbox.length, median: +a[Math.floor(a.length / 2)].toFixed(2), n: a.length };
  });
  check('rebuilding a 230-shape hitbox every frame costs 8 ms or less (it cost 14)', r.pieces > 150 && r.median <= 8 && r.n > 40, r);
  await done('rebuilt every frame', t);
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
