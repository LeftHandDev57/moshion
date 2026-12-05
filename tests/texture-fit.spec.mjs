// Scenario: sprite.textureFit (#164, 2026-12-05): how a picture fills its sprite.
//   'stretch' (the default, exactly as before): the picture is squeezed to the sprite's w x h.
//   'cover': it keeps its shape and fills the sprite, centred, the overflow cropped.
//   'contain': the whole picture shows, centred, with gaps where the shapes differ.
// Checked on real pixels, for a still texture, an animated sheet and a plain .image, a wide and a tall
// picture, a group default (members now and later), clone(), mirroring, hitboxes and the plain error.
// Exercises the REAL surface (browser runner). Exit 0 only if every check prints PASS.
import { launch, serve, runSketch, waitFrames, captureErrors, frameErrors } from './harness.mjs';

const results = [];
function check(name, pass, detail) {
  results.push([name, pass, typeof detail === 'string' ? detail : JSON.stringify(detail)]);
}

const browser = await launch();
const srv = await serve(8264);

async function run(code, frames = 20) {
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

// Pictures made in the sketch, so no file is needed:
//   wide  200 x 100: red 0-50, green 50-150, blue 150-200   (left to right)
//   tall  100 x 200: red 0-50, green 50-150, blue 150-200   (top to bottom)
//   sheet 400 x 100, two frames of 200 x 100: frame 0 is `wide`; frame 1 is all yellow
const PICTURES = `
  function bands(w, h, vertical) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const len = vertical ? h : w;
    const colors = ['#ff0000', '#00ff00', '#0000ff'];
    const edges = [0, len / 4, len * 3 / 4, len];
    for (let i = 0; i < 3; i++) {
      g.fillStyle = colors[i];
      if (vertical) g.fillRect(0, edges[i], w, edges[i + 1] - edges[i]);
      else g.fillRect(edges[i], 0, edges[i + 1] - edges[i], h);
    }
    return c;
  }
  function makePictures() {
    saveTexture('wide', bands(200, 100, false).toDataURL());
    saveTexture('tall', bands(100, 200, true).toDataURL());
    const sheet = document.createElement('canvas');
    sheet.width = 400; sheet.height = 100;
    const g = sheet.getContext('2d');
    g.drawImage(bands(200, 100, false), 0, 0);
    g.fillStyle = '#ffff00';
    g.fillRect(200, 0, 200, 100);
    saveTexture('sheet', sheet.toDataURL(), { frames: 2, frameDelay: 100000 });
  }
`;
const SKETCH = (body) => `
  ${PICTURES}
  let sprites = {};
  function setup() {
    new Canvas(600, 400);
    world.gravity.y = 0;
    makePictures();
    ${body}
  }
  function draw() { background('#000'); }
`;
// A sprite made at (x, y), 100 x 100 unless told otherwise, no physics.
const MAKE = `
  function make(name, x, y, w, h, texture, fit) {
    const s = new Sprite(x, y, w, h);
    s.collider = 'none';
    s.texture = texture;
    if (fit !== undefined) s.textureFit = fit;
    sprites[name] = s;
    return s;
  }
`;

// What colour is at a canvas point: 'r', 'g', 'b', 'y' (yellow), 'k' (black) or 'other'.
const PIXEL = (frame) => frame.evaluate(() => {
  const ctx = document.querySelector('canvas').getContext('2d');
  window.__px = (x, y) => {
    const d = ctx.getImageData(x, y, 1, 1).data;
    const near = (a, b) => Math.abs(a - b) < 40;
    if (near(d[0], 255) && near(d[1], 0) && near(d[2], 0)) return 'r';
    if (near(d[0], 0) && near(d[1], 255) && near(d[2], 0)) return 'g';
    if (near(d[0], 0) && near(d[1], 0) && near(d[2], 255)) return 'b';
    if (near(d[0], 255) && near(d[1], 255) && near(d[2], 0)) return 'y';
    if (near(d[0], 0) && near(d[1], 0) && near(d[2], 0)) return 'k';
    return 'other(' + Array.from(d).slice(0, 3).join(',') + ')';
  };
  return true;
});
const row = (frame, y, xs) => frame.evaluate(([yy, list]) => list.map((x) => window.__px(x, yy)).join(''), [y, xs]);
const col = (frame, x, ys) => frame.evaluate(([xx, list]) => list.map((y) => window.__px(xx, y)).join(''), [x, ys]);

// ---- a wide picture (200 x 100) on a square sprite (100 x 100) -------------------------
// Sprites are 100 x 100 at (60 + 120 i, 60), so x runs 10-110, 130-230, 250-350, ... y runs 10-110.
// Sample the middle of the bands.
{
  const t = await run(SKETCH(`
    ${MAKE}
    make('default', 60, 60, 100, 100, 'wide');
    make('stretch', 180, 60, 100, 100, 'wide', 'stretch');
    make('cover', 300, 60, 100, 100, 'wide', 'cover');
    make('contain', 420, 60, 100, 100, 'wide', 'contain');
  `), 25);
  await PIXEL(t.frame);
  // x samples across a sprite whose left edge is L: L+12 (0-25: first band when stretched), L+50 (middle), L+88
  const across = (L) => [L + 12, L + 50, L + 88];
  const r = {
    def: await row(t.frame, 60, across(10)),
    stretch: await row(t.frame, 60, across(130)),
    cover: await row(t.frame, 60, across(250)),
    contain: await row(t.frame, 60, across(370)),
    containTop: await col(t.frame, 420, [15, 30, 60, 90, 105]),
    stretchTop: await col(t.frame, 180, [15, 105]),
    fit: await t.frame.evaluate(() => [sprites.default.textureFit, sprites.stretch.textureFit, sprites.cover.textureFit, sprites.contain.textureFit]),
  };
  check("the default is 'stretch', read back as such", r.fit[0] === 'stretch' && r.fit[1] === 'stretch' && r.fit[2] === 'cover' && r.fit[3] === 'contain', r.fit);
  check('stretch (and the default): the whole picture is squeezed in, red-green-blue across, filling the sprite', r.def === 'rgb' && r.stretch === 'rgb' && r.stretchTop === 'gg', r);
  check('cover: the centre of the picture fills the sprite: all green across (the red and blue ends are cropped)', r.cover === 'ggg', r.cover);
  check('contain: the whole picture across, red-green-blue, but only 100 x 50 of the sprite is covered (black above and below)', r.contain === 'rgb' && r.containTop === 'kkgkk', r);
  await done('wide picture on a square sprite', t);
}

// ---- a tall picture (100 x 200) on a wide sprite (200 x 100) --------------------------------
{
  const t = await run(SKETCH(`
    ${MAKE}
    make('stretch', 110, 60, 200, 100, 'tall');
    make('cover', 330, 60, 200, 100, 'tall', 'cover');
    make('contain', 110, 200, 200, 100, 'tall', 'contain');
  `), 25);
  await PIXEL(t.frame);
  const r = {
    stretch: await col(t.frame, 110, [15, 60, 105]),
    cover: await col(t.frame, 330, [15, 60, 105]),
    containDown: await col(t.frame, 110, [155, 200, 245]),
    containAcross: await row(t.frame, 200, [20, 70, 110, 150, 200]),
    coverSides: await row(t.frame, 60, [235, 330, 425]),
  };
  check('stretch: top red, middle green, bottom blue, across the whole sprite', r.stretch === 'rgb', r.stretch);
  check('cover: the middle of the tall picture fills the sprite: green top to bottom and side to side', r.cover === 'ggg' && r.coverSides === 'ggg', r);
  check('contain: red-green-blue down the picture, shown 50 wide in the middle with black at the sides', r.containDown === 'rgb' && r.containAcross === 'kkgkk', r);
  await done('tall picture on a wide sprite', t);
}

// ---- an animated sheet, and a plain .image --------------------------------------------------
{
  const t = await run(SKETCH(`
    ${MAKE}
    make('sheetStretch', 60, 60, 100, 100, 'sheet');
    make('sheetCover', 180, 60, 100, 100, 'sheet', 'cover');
    make('sheetContain', 300, 60, 100, 100, 'sheet', 'contain');
    const im = new Sprite(420, 60, 100, 100);
    im.collider = 'none';
    im.image = texture_dataurl();
    im.textureFit = 'cover';
    sprites.image = im;
    const im2 = new Sprite(60, 200, 100, 100);
    im2.collider = 'none';
    im2.image = texture_dataurl();
    sprites.imageStretch = im2;
    sprites.sheetStretch.texture.frame = 1;   // the yellow frame on this one
  `.replace('texture_dataurl()', "bands(200, 100, false).toDataURL()").replace('texture_dataurl()', "bands(200, 100, false).toDataURL()")), 40);
  await PIXEL(t.frame);
  const r = {
    sheetStretch: await row(t.frame, 60, [30, 60, 90]),                // frame 1: all yellow, squeezed or not
    sheetCover: await row(t.frame, 60, [142, 180, 218]),                 // frame 0 centre: green
    sheetContain: await row(t.frame, 60, [262, 300, 338]),
    sheetContainDown: await col(t.frame, 300, [15, 60, 105]),
    image: await row(t.frame, 60, [382, 420, 458]),
    imageStretch: await row(t.frame, 200, [22, 60, 98]),
    frames: await t.frame.evaluate(() => [sprites.sheetCover.texture.frameCount, sprites.sheetCover.textureFit]),
  };
  check('animated sheet, stretch: the frame fills the sprite (this one is on its yellow second frame)', r.sheetStretch === 'yyy', r.sheetStretch);
  check('animated sheet, cover: the centre of one frame (not of the whole strip) fills the sprite: green', r.sheetCover === 'ggg' && r.frames[0] === 2, r);
  check('animated sheet, contain: one whole frame, red-green-blue, with black above and below', r.sheetContain === 'rgb' && r.sheetContainDown === 'kgk', r);
  check("a plain .image obeys it too: 'cover' is green all across, the default squeezes it to red-green-blue", r.image === 'ggg' && r.imageStretch === 'rgb', r);
  await done('sheet and image', t);
}

// ---- groups, clone, mirroring, hitbox, the error ----------------------------------------------
{
  const t = await run(SKETCH(`
    const g = new Group();
    g.w = 100; g.h = 100;
    g.collider = 'none';
    g.texture = 'wide';
    const early = new g.Sprite(60, 60);
    g.textureFit = 'cover';                          // existing members get it ...
    const late = new g.Sprite(180, 60);              // ... and so do members made later
    sprites.early = early; sprites.late = late; sprites.g = g;
    const c = late.clone();
    c.x = 300; c.y = 60;
    sprites.clone = c;
    const m = new Sprite(420, 60, 100, 100);         // mirrored: scale.x = -1 flips it left to right
    m.collider = 'none'; m.texture = 'wide'; m.scale.x = -1;
    sprites.mirror = m;
    const mc = new Sprite(540, 60, 100, 100);        // mirrored and covering: still the centre, still green
    mc.collider = 'none'; mc.texture = 'tall'; mc.scale.x = -1; mc.textureFit = 'contain';
    sprites.mirrorContain = mc;
    const neg = new Sprite(60, 320, 100, 100);       // a negative width draws without error whatever the fit
    neg.collider = 'none'; neg.texture = 'wide'; neg.w = -100; neg.textureFit = 'cover';
    sprites.neg = neg;
    const h = new Sprite(60, 200, 100, 100, 'static');
    h.texture = 'wide'; h.textureFit = 'contain';
    sprites.hit = h;
    sprites.errors = {};
    for (const bad of ['fill', 5, null]) {
      try { sprites.late.textureFit = bad; sprites.errors[String(bad)] = 'no error'; } catch (e) { sprites.errors[String(bad)] = e.constructor.name + ': ' + e.message; }
    }
    try { new Group().textureFit = 'zoom'; sprites.errors.group = 'no error'; } catch (e) { sprites.errors.group = e.constructor.name + ': ' + e.message; }
    sprites.upper = (() => { const s = new Sprite(300, 200, 100, 100); s.collider = 'none'; s.texture = 'wide'; s.textureFit = ' COVER '; return s; })();
  `), 25);
  await PIXEL(t.frame);
  const r = {
    early: await row(t.frame, 60, [22, 60, 98]),
    late: await row(t.frame, 60, [142, 180, 218]),
    clone: await row(t.frame, 60, [262, 300, 338]),
    mirror: await row(t.frame, 60, [382, 420, 458]),
    mirrorContain: await col(t.frame, 540, [15, 60, 105]),
    negCover: await row(t.frame, 320, [22, 60, 98]),
    upper: await row(t.frame, 200, [262, 300, 338]),
    fits: await t.frame.evaluate(() => [sprites.early.textureFit, sprites.late.textureFit, sprites.clone.textureFit, sprites.g.textureFit, sprites.upper.textureFit]),
    hit: await t.frame.evaluate(() => { const h = sprites.hit; const p = new Sprite(60, 160, 4, 4); p.collider = 'none'; const top = h.overlaps(p); p.remove(); return { w: h.w, h: h.h, top, shape: h.shape }; }),
    errors: await t.frame.evaluate(() => sprites.errors),
  };
  check("group.textureFit = 'cover' reaches the member that was already there and the one made later", r.early === 'ggg' && r.late === 'ggg' && r.fits[0] === 'cover' && r.fits[1] === 'cover' && r.fits[3] === 'cover', r);
  check('clone() copies the fit', r.clone === 'ggg' && r.fits[2] === 'cover', r);
  check('scale.x = -1 still mirrors a stretched picture: blue-green-red', r.mirror === 'bgr', r.mirror);
  check("scale.x = -1 with 'contain' on a tall picture: still red-green-blue down the middle (only left and right swap)", r.mirrorContain === 'rgb', r.mirrorContain);
  check("a negative width with 'cover' draws the centre, no error", r.negCover === 'ggg', r.negCover);
  check("the name is not fussy about case or spaces (' COVER ')", r.upper === 'ggg' && r.fits[4] === 'cover', r);
  check('the hitbox is the sprite, not the picture: contain leaves the 100 x 100 sprite as it was', r.hit.w === 100 && r.hit.h === 100 && r.hit.top === true, r.hit);
  for (const k of ['fill', '5', 'null']) {
    check(`textureFit = ${k} is refused in plain words, naming the three`, /^TypeError: sprite\.textureFit must be 'stretch', 'cover' or 'contain'/.test(r.errors[k]), r.errors[k]);
  }
  check('a group refuses a bad one at once, by its own name', /^TypeError: group\.textureFit must be 'stretch', 'cover' or 'contain'/.test(r.errors.group), r.errors.group);
  await done('groups, clone and the rest', t);
}

// ---- the student's case: a 200 x 200 picture on an 800 x 800 sprite ---------------------------
{
  const t = await run(`
    function setup() {
      new Canvas(900, 900);
      world.gravity.y = 0;
      const c = document.createElement('canvas');
      c.width = 200; c.height = 200;
      const g = c.getContext('2d');
      g.fillStyle = '#ff0000'; g.fillRect(0, 0, 100, 100);
      g.fillStyle = '#00ff00'; g.fillRect(100, 0, 100, 100);
      g.fillStyle = '#0000ff'; g.fillRect(0, 100, 100, 100);
      g.fillStyle = '#ffff00'; g.fillRect(100, 100, 100, 100);
      saveTexture('pixelart', c.toDataURL());
      const s = new Sprite(450, 450, 800, 800);
      s.collider = 'none';
      s.texture = 'pixelart';
      s.textureFit = 'cover';
      window.__s = s;
    }
    function draw() { background('#000'); }
  `, 20);
  await PIXEL(t.frame);
  const r = { quad: await t.frame.evaluate(() => [window.__px(150, 150), window.__px(750, 150), window.__px(150, 750), window.__px(750, 750)]) };
  check('200 x 200 on 800 x 800 with cover: four quadrants, each 400 px, picture neither tiny nor cropped (square on square fills it either way)', r.quad.join('') === 'rgby', r.quad);
  await done('the student\'s case', t);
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
