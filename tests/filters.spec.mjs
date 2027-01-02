// Scenario: filter() and sprite.tint (#165, 2026-12-09): p5-style filters for the whole canvas (GRAY, INVERT,
// THRESHOLD, POSTERIZE, BLUR) and a colour multiplied over one sprite's picture.
// Checked on real pixels: every filter's arithmetic, sprites included, see-through pixels kept, the camera
// ignored, nothing sticking from one frame to the next, the plain errors; and for tint: a plain sprite, a texture,
// a see-through colour, a circle's corners staying see-through, scale, rotation, math origin (upright), group
// defaults, clone(), and an untinted sprite drawing exactly as before.
// Exercises the REAL surface (browser runner). Exit 0 only if every check prints PASS.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, serve, runSketch, waitFrames, captureErrors, frameErrors, ROOT } from './harness.mjs';

const results = [];
function check(name, pass, detail) {
  results.push([name, pass, typeof detail === 'string' ? detail : JSON.stringify(detail)]);
}

const browser = await launch();
const srv = await serve(8265);

async function run(code, frames = 12) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  const errors = captureErrors(page);
  const frame = await runSketch(page, srv.base, code);
  await waitFrames(frame, frames);
  await frame.evaluate(() => {
    const ctx = document.querySelector('canvas').getContext('2d');
    window.__px = (x, y) => { try { return Array.from(ctx.getImageData(x, y, 1, 1).data); } catch (e) { return ['tainted']; } };
    return true;
  });
  return { page, frame, errors };
}
async function done(label, { page, errors }) {
  const errs = [...errors, ...(await frameErrors(page))];
  check(`${label}: no errors`, errs.length === 0, errs);
  await page.close();
}
const px = (t, x, y) => t.frame.evaluate(([a, b]) => window.__px(a, b), [x, y]);
const near = (got, want, tol = 3) => got.length >= want.length && want.every((v, i) => Math.abs(got[i] - v) <= tol);

// ---- A. the names ------------------------------------------------------------------------------
{
  const t = await run(`
    function setup() { new Canvas(100, 100); window.__names = [GRAY, INVERT, THRESHOLD, POSTERIZE, BLUR, typeof filter]; }
    function draw() { background('#000'); }
  `, 3);
  const names = await t.frame.evaluate(() => window.__names);
  check('the five names and filter() are globals', names.join() === 'gray,invert,threshold,posterize,blur,function', names);
  await done('names', t);
}

// ---- B. each filter's arithmetic, on flat blocks and a sprite -------------------------------------------
// Blocks 50 x 50 at x = 0, 60, 120, ...; the sprite sits at (330, 25).
const BLOCKS = (mode, amount) => `
  window.__on = true;
  function setup() {
    new Canvas(400, 100);
    world.gravity.y = 0;
    const s = new Sprite(330, 25, 50, 50);
    s.collider = 'none';
    s.color = 'rgb(0, 255, 0)';
  }
  function draw() {
    background('#000');
    noStroke();
    const cols = ['rgb(255, 0, 0)', 'rgb(0, 0, 255)', 'rgb(128, 128, 128)', 'rgb(127, 127, 127)', 'rgb(64, 64, 64)'];
    for (let i = 0; i < cols.length; i++) { fill(cols[i]); rect(i * 60, 0, 50, 50); }
  }
  function drawTop() { if (window.__on) { filter(${mode}${amount === undefined ? '' : ', ' + amount}); } }
`;
{
  const t = await run(BLOCKS('GRAY'));
  check('GRAY: red becomes 76 grey', near(await px(t, 25, 25), [76, 76, 76, 255]), await px(t, 25, 25));
  check('GRAY: blue becomes 29 grey', near(await px(t, 85, 25), [29, 29, 29, 255]), await px(t, 85, 25));
  check('GRAY: a sprite is filtered too (green becomes 150 grey)', near(await px(t, 330, 25), [150, 150, 150, 255]), await px(t, 330, 25));
  check('GRAY: black stays black', near(await px(t, 380, 80), [0, 0, 0, 255]), await px(t, 380, 80));
  await done('GRAY', t);
}
{
  const t = await run(BLOCKS('INVERT'));
  check('INVERT: red becomes cyan', near(await px(t, 25, 25), [0, 255, 255, 255]), await px(t, 25, 25));
  check('INVERT: the green sprite becomes magenta', near(await px(t, 330, 25), [255, 0, 255, 255]), await px(t, 330, 25));
  check('INVERT: black becomes white', near(await px(t, 380, 80), [255, 255, 255, 255]), await px(t, 380, 80));
  await done('INVERT', t);
}
{
  const t = await run(BLOCKS('THRESHOLD'));
  check('THRESHOLD (0.5): 128 grey is white, 127 grey is black', near(await px(t, 145, 25), [255, 255, 255]) && near(await px(t, 205, 25), [0, 0, 0]), [await px(t, 145, 25), await px(t, 205, 25)]);
  check('THRESHOLD (0.5): pure red (luminance 76) is black, the green sprite (150) is white', near(await px(t, 25, 25), [0, 0, 0]) && near(await px(t, 330, 25), [255, 255, 255]));
  await done('THRESHOLD', t);
}
{
  const t = await run(BLOCKS('THRESHOLD', 0.2));
  check('THRESHOLD, 0.2: 64 grey (above 51) is white, red (76) is white, blue (29) is black',
    near(await px(t, 265, 25), [255, 255, 255]) && near(await px(t, 25, 25), [255, 255, 255]) && near(await px(t, 85, 25), [0, 0, 0]),
    [await px(t, 265, 25), await px(t, 25, 25), await px(t, 85, 25)]);
  await done('THRESHOLD 0.2', t);
}
{
  const t = await run(BLOCKS('POSTERIZE', 2));
  check('POSTERIZE, 2: 128 grey becomes 255, 127 grey becomes 0, 64 grey becomes 0, red stays red',
    near(await px(t, 145, 25), [255, 255, 255]) && near(await px(t, 205, 25), [0, 0, 0]) && near(await px(t, 265, 25), [0, 0, 0]) && near(await px(t, 25, 25), [255, 0, 0]),
    [await px(t, 145, 25), await px(t, 205, 25), await px(t, 265, 25), await px(t, 25, 25)]);
  await done('POSTERIZE 2', t);
}
{
  const t = await run(BLOCKS('POSTERIZE'));
  check('POSTERIZE, default 4 levels: 64 grey becomes 85, 128 grey becomes 170', near(await px(t, 265, 25), [85, 85, 85]) && near(await px(t, 145, 25), [170, 170, 170]), [await px(t, 265, 25), await px(t, 145, 25)]);
  await done('POSTERIZE default', t);
}

// ---- C. BLUR ----------------------------------------------------------------------------------
{
  const t = await run(`
    function setup() { new Canvas(120, 120); }
    function draw() { background('#000'); noStroke(); fill('#fff'); rect(40, 40, 40, 40); }
    function drawTop() { filter(BLUR, 3); }
  `);
  const centre = await px(t, 60, 60), edge = await px(t, 40, 60), outside = await px(t, 38, 60), far = await px(t, 5, 5), corner = await px(t, 40, 40);
  check('BLUR: the middle of a big white square stays white', near(centre, [255, 255, 255]), centre);
  check('BLUR: the square\'s edge is softened (neither white nor black)', edge[0] > 60 && edge[0] < 220, edge);
  check('BLUR: just outside the square picked up some light, far away stays black', outside[0] > 10 && near(far, [0, 0, 0], 2), { outside, far });
  check('BLUR: a corner of the square is dimmer than its edge (it is blurred both ways)', corner[0] < edge[0], { corner, edge });
  await done('BLUR', t);
}
// A radius larger than either dimension repeats both end pixels. With
// premultiplied colours the transparent end contributes no blue or black.
for (const [w, h] of [[3, 1], [1, 3]]) {
  const t = await run(`
    function setup() { new Canvas(${w}, ${h}); }
    function draw() {
      const pixels = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 0]);
      const ctx = document.querySelector('canvas').getContext('2d');
      ctx.putImageData(new ImageData(pixels, ${w}, ${h}), 0, 0);
    }
    function drawTop() { filter(BLUR, 4); }
  `, 3);
  // The nine samples contain 5, 4 or 3 opaque reds and one half-opaque green.
  const want = [[232, 23, 0, 156], [227, 28, 0, 128], [218, 37, 0, 99]];
  const got = await Promise.all(want.map((_, i) => px(t, i % w, Math.floor(i / w))));
  check(`BLUR: repeated edges and alpha on ${w}x${h}`, got.every((p, i) => near(p, want[i], 2)), got);
  await done(`BLUR ${w}x${h}`, t);
}
{
  const t = await run(`
    function setup() { new Canvas(60, 60); }
    function draw() { background('#fff'); noStroke(); fill('#000'); rect(0, 0, 30, 60); }
    function drawTop() { filter(BLUR, 0); }
  `);
  check('BLUR, 0: nothing changes', near(await px(t, 29, 30), [0, 0, 0]) && near(await px(t, 30, 30), [255, 255, 255]), [await px(t, 29, 30), await px(t, 30, 30)]);
  await done('BLUR 0', t);
}

// ---- D. see-through stays see-through, case does not matter ----------------------------------------------
{
  const t = await run(`
    function setup() { new Canvas(60, 60); }
    function draw() { clear(); noStroke(); fill('rgba(255, 0, 0, 0.5)'); rect(0, 0, 30, 60); }
    function drawTop() { filter('Invert'); }
  `);
  const left = await px(t, 15, 30), right = await px(t, 45, 30);
  check('a see-through pixel keeps its alpha (0) and a half-see-through one keeps about half', right[3] === 0 && left[3] > 110 && left[3] < 145, { left, right });
  check("a mode in any case works: 'Invert'", left[0] < 80, left);
  await done('alpha and case', t);
}

// ---- E. the camera does not matter, and nothing sticks ----------------------------------------------
{
  const t = await run(`
    window.__on = true;
    function setup() { new Canvas(200, 200); }
    function draw() { camera.x = 500; camera.y = 400; background('rgb(255, 0, 0)'); }
    function drawTop() { if (window.__on) { filter(GRAY); } }
  `);
  check('a moved camera: the whole canvas is still filtered (corner and middle both grey)', near(await px(t, 2, 2), [76, 76, 76]) && near(await px(t, 100, 100), [76, 76, 76]) && near(await px(t, 197, 197), [76, 76, 76]), [await px(t, 2, 2), await px(t, 100, 100), await px(t, 197, 197)]);
  await t.frame.evaluate(() => { window.__on = false; });
  await waitFrames(t.frame, 5);
  check('nothing sticks: the next frame without filter() is red again', near(await px(t, 100, 100), [255, 0, 0]), await px(t, 100, 100));
  await done('camera and sticking', t);
}
{
  const t = await run(`
    window.__on = true;
    function setup() { new Canvas(200, 200); world.origin = 'math'; }
    function draw() { background('rgb(255, 0, 0)'); }
    function drawTop() { filter(INVERT); }
  `);
  check("world.origin = 'math': the whole canvas is filtered", near(await px(t, 2, 2), [0, 255, 255]) && near(await px(t, 197, 197), [0, 255, 255]), [await px(t, 2, 2), await px(t, 197, 197)]);
  await done('math origin filter', t);
}

// ---- F. the plain errors ------------------------------------------------------------------------
{
  const t = await run(`
    window.__errs = [];
    function setup() {
      new Canvas(50, 50);
      const tries = [() => filter('sepia'), () => filter(), () => filter(THRESHOLD, 2), () => filter(THRESHOLD, 'x'),
        () => filter(POSTERIZE, 1), () => filter(POSTERIZE, 300), () => filter(BLUR, -1), () => filter(BLUR, 'a'), () => filter(GRAY, 1)];
      for (const f of tries) {
        try { f(); window.__errs.push('ok'); } catch (e) { window.__errs.push(e.constructor.name + ': ' + e.message); }
      }
    }
    function draw() { background('#000'); }
  `, 3);
  const errs = await t.frame.evaluate(() => window.__errs);
  check('an unknown mode, no mode, a THRESHOLD out of 0-1, a POSTERIZE under 2 or over 255, a negative or text BLUR all throw TypeError',
    errs.slice(0, 8).every((e) => e.startsWith('TypeError: filter(')), errs);
  check('the error says what to write', /GRAY, INVERT, THRESHOLD, POSTERIZE or BLUR/.test(errs[0]) && /from 0 to 1/.test(errs[2]) && /from 2 to 255/.test(errs[4]), errs);
  check('GRAY ignores a second number rather than throwing', errs[8] === 'ok', errs[8]);
  await done('errors', t);
}

// ---- G. tint ---------------------------------------------------------------------------------
const BANDS = `
  function bands(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const colors = ['#ff0000', '#00ff00', '#0000ff'];
    for (let i = 0; i < 3; i++) { g.fillStyle = colors[i]; g.fillRect(0, (h * i) / 3, w, h / 3 + 1); }
    return c;
  }
`;
{
  const t = await run(`
    function setup() {
      new Canvas(600, 300);
      world.gravity.y = 0;
      window.__s = [];
      const make = (x, tint) => { const s = new Sprite(x, 100, 80, 80); s.collider = 'none'; s.color = 'white'; if (tint !== undefined) s.tint = tint; window.__s.push(s); return s; };
      make(60);                                // untinted
      make(160, 'rgb(255, 0, 0)');             // strong red
      make(260, 'rgba(255, 0, 0, 0.5)');       // half-strength red
      make(360, 'lightblue');
      const circ = new Sprite(460, 100, 80);
      circ.collider = 'none';
      circ.color = 'white';
      circ.tint = 'rgb(255, 0, 0)';
      window.__circ = circ;
    }
    function draw() { background('#000'); }
  `, 15);
  const r = {
    plain: await px(t, 60, 100), red: await px(t, 160, 100), half: await px(t, 260, 100), pale: await px(t, 360, 100),
    circMid: await px(t, 460, 100), circCorner: await px(t, 460 - 36, 100 - 36), circEdgeCorner: await px(t, 460 + 38, 100 + 38),
  };
  check('an untinted sprite draws exactly as before (white)', near(r.plain, [255, 255, 255, 255]), r.plain);
  check("tint = 'rgb(255, 0, 0)': a white sprite becomes red", near(r.red, [255, 0, 0, 255]), r.red);
  check("a see-through colour is a weaker tint: 'rgba(255, 0, 0, 0.5)' on white is a pink", near(r.half, [255, 128, 128, 255], 6), r.half);
  check("a pale named colour: 'lightblue' on white is light blue (173, 216, 230)", near(r.pale, [173, 216, 230, 255]), r.pale);
  check("a circle's middle is tinted, and the corners of its box stay the background (see-through is kept)", near(r.circMid, [255, 0, 0, 255]) && near(r.circCorner, [0, 0, 0, 255]) && near(r.circEdgeCorner, [0, 0, 0, 255]), r);
  const reads = await t.frame.evaluate(() => [window.__s[0].tint, window.__s[1].tint, window.__s[3].tint]);
  check('tint reads back: null by default, the colour once set', reads[0] === null && reads[1] === 'rgb(255, 0, 0)' && reads[2] === 'lightblue', reads);
  await done('tint on plain sprites', t);
}
{
  const t = await run(`
    ${BANDS}
    function setup() {
      new Canvas(600, 300);
      world.gravity.y = 0;
      saveTexture('bands', bands(60, 90).toDataURL());
      const make = (x, tint) => { const s = new Sprite(x, 100, 60, 90); s.collider = 'none'; s.texture = 'bands'; if (tint !== undefined) s.tint = tint; return s; };
      make(60);
      make(160, 'rgb(255, 0, 0)');
      make(260, 'rgb(0, 255, 0)');
      make(360, 'rgb(0, 0, 255)');
      window.__scaled = make(480, 'rgb(255, 0, 0)');
      window.__scaled.scale = 2;
    }
    function draw() { background('#000'); }
  `, 15);
  const col = async (x) => [await px(t, x, 70), await px(t, x, 100), await px(t, x, 130)];
  const plain = await col(60), red = await col(160), green = await col(260), blue = await col(360);
  check('a texture, untinted: red, green, blue top to bottom', near(plain[0], [255, 0, 0]) && near(plain[1], [0, 255, 0]) && near(plain[2], [0, 0, 255]), plain);
  check('tint red: only the red band survives, the green and blue bands go black', near(red[0], [255, 0, 0]) && near(red[1], [0, 0, 0]) && near(red[2], [0, 0, 0]), red);
  check('tint green and tint blue keep only their own band', near(green[1], [0, 255, 0]) && near(green[0], [0, 0, 0]) && near(blue[2], [0, 0, 255]) && near(blue[0], [0, 0, 0]), { green, blue });
  // scale 2: the sprite covers 120 x 180 about (480, 100): its top band is y 10-70, so (480, 30) is red; 60 px out is still inside
  const big = [await px(t, 480, 25), await px(t, 480 + 55, 25), await px(t, 480, 100)];
  check('scale = 2: the tinted picture is drawn twice as big (the red band reaches 55 px to the side and 75 px up, the middle goes black)', near(big[0], [255, 0, 0]) && near(big[1], [255, 0, 0]) && near(big[2], [0, 0, 0]), big);
  await done('tint on a texture', t);
}
{
  // rotation, and math origin (the picture must still be upright)
  const SK = (origin) => `
    ${BANDS}
    function setup() {
      new Canvas(300, 300);
      ${origin ? "world.origin = 'math';" : ''}
      world.gravity.y = 0;
      saveTexture('bands', bands(60, 90).toDataURL());
      const s = new Sprite(${origin ? 0 : 150}, ${origin ? 0 : 150}, 60, 90);
      s.collider = 'none';
      s.texture = 'bands';
      s.tint = 'white';
      window.__s = s;
    }
    function draw() { background('#000'); }
  `;
  const t1 = await run(SK(false), 15);
  check("tint = 'white' changes nothing: red on top", near(await px(t1, 150, 125), [255, 0, 0]) && near(await px(t1, 150, 175), [0, 0, 255]), [await px(t1, 150, 125), await px(t1, 150, 175)]);
  await t1.frame.evaluate(() => { window.__s.rotation = 90; });
  await waitFrames(t1.frame, 5);
  // turned a quarter: the top band (red) is now on the right
  check('rotation 90: the red band moved round to one side, and it is still tinted-white (unchanged)', (near(await px(t1, 185, 150), [255, 0, 0]) && near(await px(t1, 115, 150), [0, 0, 255])) || (near(await px(t1, 115, 150), [255, 0, 0]) && near(await px(t1, 185, 150), [0, 0, 255])), [await px(t1, 185, 150), await px(t1, 115, 150)]);
  await done('tint with rotation', t1);
  const t2 = await run(SK(true), 15);
  check("world.origin = 'math': a tinted picture is still the right way up (red on top)", near(await px(t2, 150, 125), [255, 0, 0]) && near(await px(t2, 150, 175), [0, 0, 255]), [await px(t2, 150, 125), await px(t2, 150, 175)]);
  await done('tint in math origin', t2);
}

// ---- H. errors, groups, clone --------------------------------------------------------------------
{
  const t = await run(`
    window.__errs = [];
    function setup() {
      new Canvas(400, 200);
      world.gravity.y = 0;
      const s = new Sprite(50, 50, 40, 40);
      for (const bad of [123, 'notacolour', '', {}, true]) {
        try { s.tint = bad; window.__errs.push('ok'); } catch (e) { window.__errs.push(e.constructor.name + ': ' + e.message); }
      }
      try { s.tint = null; window.__errs.push('null ok'); } catch (e) { window.__errs.push('null threw'); }
      const g = new Group();
      g.w = 40; g.h = 40;
      g.collider = 'none';
      g.color = 'white';
      window.__early = new g.Sprite(100, 100);
      g.tint = 'rgb(0, 255, 0)';
      window.__late = new g.Sprite(200, 100);
      try { g.tint = 5; window.__errs.push('group ok'); } catch (e) { window.__errs.push('group ' + e.constructor.name); }
      const c = window.__late.clone();
      c.x = 300; c.y = 100;
      c.collider = 'none';
      window.__clone = c;
    }
    function draw() { background('#000'); }
  `, 15);
  const errs = await t.frame.evaluate(() => window.__errs);
  check("a number, text that is not a colour, '', an object or true all throw TypeError, and null is fine",
    errs.slice(0, 5).every((e) => e.startsWith('TypeError: sprite.tint must be a colour in quotes')) && errs[5] === 'null ok', errs);
  check("a bad group.tint throws too (checked when the group is told)", errs[6] === 'group TypeError', errs[6]);
  check('group.tint reaches a member that was already there and one made later', near(await px(t, 100, 100), [0, 255, 0]) && near(await px(t, 200, 100), [0, 255, 0]), [await px(t, 100, 100), await px(t, 200, 100)]);
  check('clone() copies the tint', near(await px(t, 300, 100), [0, 255, 0]), await px(t, 300, 100));
  await done('errors, groups and clone', t);
}

// ---- I. filter and tint together, and the cost of tint on many sprites ---------------------------------
{
  const t = await run(`
    function setup() {
      new Canvas(400, 300);
      world.gravity.y = 0;
      for (let i = 0; i < 60; i++) { const s = new Sprite(20 + (i % 20) * 18, 40 + Math.floor(i / 20) * 40, 14); s.collider = 'none'; s.color = 'white'; s.tint = i % 2 ? 'hotpink' : 'lightgreen'; }
    }
    function draw() { background('#102030'); }
    function drawTop() { filter(GRAY); }
  `, 30);
  const a = await px(t, 20, 40), b = await px(t, 38, 40);
  check('60 tinted sprites under filter(GRAY): each is grey and they differ (the two tints have different brightness)', a[0] === a[1] && a[1] === a[2] && b[0] === b[1] && b[1] === b[2] && a[0] !== b[0], { a, b });
  await done('many tinted sprites with a filter', t);
}

// ---- J. filters on one sprite ---------------------------------------------------------------
{
  const t = await run(`
    function setup() {
      new Canvas(360, 120);
      const make = (x, colour) => {
        const s = new Sprite(x, 60, 40);
        s.collider = 'none';
        s.color = colour;
        return s;
      };
      window.__gray = make(30, 'white');
      window.__gray.tint = 'red';
      window.__gray.filter(GRAY);
      const clone = window.__gray.clone();
      clone.x = 90;
      make(150, 'red').filter(INVERT);
      make(210, 'red').filter(THRESHOLD, 0.3);
      make(270, 'rgb(64, 128, 0)').filter(POSTERIZE, 4);
      make(330, 'red');
      window.__bad = [];
      for (const args of [['sepia'], [BLUR, -1], [POSTERIZE, 256], [THRESHOLD, '0.5']]) {
        try { window.__gray.filter(...args); } catch (err) { window.__bad.push(err.message); }
      }
    }
    function draw() { background('#123456'); }
  `);
  const samples = await Promise.all([30, 90, 150, 210, 270, 330].map((x) => px(t, x, 60)));
  const expected = [[76, 76, 76], [76, 76, 76], [0, 255, 255], [0, 0, 0], [85, 170, 0], [255, 0, 0]];
  check('sprite.filter: tint is applied first, clones inherit the filter, and modes affect only their own sprite',
    samples.every((p, i) => near(p, expected[i])), samples);
  check('sprite.filter keeps the transparent corners and background', near(await px(t, 14, 44), [18, 52, 86]));
  const bad = await t.frame.evaluate(() => window.__bad);
  check('sprite.filter rejects invalid modes and amounts without replacing the last valid effect',
    bad.length === 4 && bad.every((e) => e.startsWith('sprite.filter(')), bad);
  await t.frame.evaluate(() => window.__gray.filter(null));
  await waitFrames(t.frame, 6);
  check('sprite.filter(null) clears only the selected sprite, leaving its tint and the clone alone',
    near(await px(t, 30, 60), [255, 0, 0]) && near(await px(t, 90, 60), [76, 76, 76]));
  await done('sprite filter modes', t);
}
{
  const t = await run(`
    function setup() {
      new Canvas(120, 120);
      const s = new Sprite(60, 60, 40, 40, 'none');
      s.color = 'white';
      s.filter(BLUR, 6);
    }
    function draw() { background('black'); }
  `);
  const edge = await px(t, 38, 60), far = await px(t, 30, 60);
  check('sprite blur extends into transparent padding without blurring the rest of the canvas',
    edge[0] > 20 && edge[0] < 235 && near(far, [0, 0, 0]), [edge, far]);
  await done('sprite blur', t);
}

// ---- K. pictures from FILES (the real sandbox) -------------------------------------------------
// The runner is a sandboxed iframe with no allow-same-origin, so every picture loaded by URL is cross-origin to it.
// Such a picture draws fine, but unless it was fetched in CORS mode (and the server allows it) it taints the canvas,
// and getImageData then throws. The built-in textures and any picture from a server that allows it must stay
// readable; a picture from a server that does not must still DRAW, and filter() must say why it cannot read it.
const COIN = readFileSync(join(ROOT, 'textures', 'coin.png'));
const picture = (cors) => (req, res) => {
  if (!req.url.startsWith('/pic.png')) return false;
  res.writeHead(200, { 'content-type': 'image/png', ...(cors ? { 'access-control-allow-origin': '*' } : {}) });
  res.end(COIN);
  return true;
};
const corsServer = await serve(8266, picture(true));
const plainServer = await serve(8267, picture(false));
const GRAY_SKETCH = (setup) => `
  window.__err = null;
  function setup() { new Canvas(200, 120); world.gravity.y = 0; ${setup} }
  function draw() { background('#8ecae6'); }
  function drawTop() { try { filter(GRAY); } catch (e) { window.__err = e.constructor.name + ': ' + e.message; } }
`;
const isGray = (p) => Math.abs(p[0] - p[1]) < 3 && Math.abs(p[1] - p[2]) < 3;
{
  const t = await run(GRAY_SKETCH(`const s = new Sprite(100, 60, 80, 80, 'none'); s.texture = 'coin'; window.__s = s;`), 25);
  const err = await t.frame.evaluate(() => window.__err);
  check('a built-in texture (a file from the site, seen from the sandbox) can be filtered: no error', err === null, err);
  const centre = await px(t, 100, 60);
  check('...and the coin really went grey (not left coloured, not blank)', isGray(centre) && centre[3] === 255 && !near(centre, [142, 202, 230], 6), centre);
  await done('a built-in texture under filter(GRAY)', t);
}
{
  const t = await run(GRAY_SKETCH(`const s = new Sprite(100, 60, 80, 80, 'none'); s.image = '${corsServer.base}/pic.png'; window.__s = s;`), 25);
  const err = await t.frame.evaluate(() => window.__err);
  check('a picture from ANOTHER site that allows it (CORS) can be filtered', err === null && isGray(await px(t, 100, 60)), err);
  await done('an image from a CORS-friendly site', t);
}
{
  const t = await run(GRAY_SKETCH(`const s = new Sprite(100, 60, 80, 80, 'none'); s.image = '${plainServer.base}/pic.png'; window.__s = s;`), 30);
  const err = await t.frame.evaluate(() => window.__err);
  check('a picture from a site that does NOT allow it still draws (the first, anonymous request fails and it is asked again the plain way)',
    await t.frame.evaluate(() => !window.__s._img._failed && window.__s._img.complete && window.__s._img.naturalWidth > 0), err);
  check('...filter() then says in plain words why it cannot read the canvas, instead of a raw SecurityError',
    typeof err === 'string' && /^Error: filter\(\)/.test(err) && /another website/.test(err) && !/SecurityError/.test(err), err);
  // a page without the filter still shows the picture
  const t2 = await run(`
    function setup() { new Canvas(200, 120); world.gravity.y = 0; const s = new Sprite(100, 60, 80, 80, 'none'); s.image = '${plainServer.base}/pic.png'; }
    function draw() { background('#8ecae6'); }
  `, 30);
  const c = await px(t2, 100, 60);
  check('and with no filter the other-site picture is on screen as before (not the background, not a failed-image block)', !near(c, [142, 202, 230], 6), c);
  await t2.page.close();
  await t.page.close();
}
{
  const t = await run(`
    window.__warnings = [];
    console.warn = (message) => window.__warnings.push(message);
    function setup() {
      new Canvas(240, 120);
      const s = new Sprite(60, 60, 80, 80, 'none');
      s.image = '${plainServer.base}/pic.png';
      s.tint = 'white';
      s.filter(GRAY);
      window.__blocked = s;
      const coin = new Sprite(180, 60, 80, 80, 'none');
      coin.texture = 'coin';
      coin.tint = 'white';
      coin.filter(GRAY);
    }
    function draw() { background('#8ecae6'); }
  `, 30);
  const warnings = await t.frame.evaluate(() => window.__warnings.filter((m) => m.startsWith('sprite.filter()')));
  check('unreadable sprite art still draws and warns once', warnings.length === 1 && (await px(t, 60, 60))[0] === 'tainted', warnings);
  check('unreadable art does not stop the sketch', (await frameErrors(t.page)).length === 0);
  await t.frame.evaluate(() => {
    window.__blocked.visible = false;
    const canvas = document.querySelector('canvas');
    canvas.width = canvas.width;
  });
  await waitFrames(t.frame, 6);
  const coin = await px(t, 180, 60);
  check('the next readable sprite still filters, including when both sprites use tint',
    isGray(coin) && coin[3] === 255 && !near(coin, [142, 202, 230]), coin);
  await t.page.close();
}
corsServer.close();
plainServer.close();

await browser.close();
srv.close();

let failed = 0;
for (const [name, pass, detail] of results) {
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : '  ' + detail}`);
  if (!pass) failed++;
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
