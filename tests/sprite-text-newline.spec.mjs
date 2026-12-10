// Scenario: a '\n' inside a sprite's .text starts a new line (#186, 2026-12-10), the way it already did in text().
// Before, the canvas call drew the whole label on one line and the newline came out as a space.
// Checked on real pixels: a two-line label puts ink above and below the sprite's middle and none ON it, three lines
// keep the middle line on the middle, a one-line label is exactly where it always was, a number still draws, the
// outline (textStroke) is drawn per line, and nothing throws.
// Exercises the REAL surface (browser runner). Exit 0 only if every check prints PASS.
import { launch, serve, runSketch, waitFrames, captureErrors, frameErrors } from './harness.mjs';

const results = [];
function check(name, pass, detail) {
  results.push([name, pass, typeof detail === 'string' ? detail : JSON.stringify(detail)]);
}

const browser = await launch();
const srv = await serve(8266);

// A white sprite on a white canvas with black 24px text, so every dark pixel is label ink. Centre (100, 100).
const sketch = (label, extra = '') => `
  function setup() {
    new Canvas(200, 200);
    world.gravity.y = 0;
    const s = new Sprite(100, 100, 190, 190);
    s.collider = 'none';
    s.color = 'white';
    s.stroke = 'white';
    s.textColor = 'black';
    s.textSize = 24;
    ${extra}
    s.text = ${label};
  }
  function draw() { background('white'); }
`;
async function inkRows(label, extra) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  const errors = captureErrors(page);
  const frame = await runSketch(page, srv.base, sketch(label, extra));
  await waitFrames(frame, 8);
  const rows = await frame.evaluate(() => {
    const c = document.querySelector('canvas');
    const ctx = c.getContext('2d');
    const s = c.width / 200; // the runner may scale the canvas; sample in sketch units
    const out = [];
    for (let y = 0; y < 200; y++) {
      const d = ctx.getImageData(0, Math.round(y * s), c.width, 1).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 100 && d[i + 3] > 200) n++;
      out.push(n);
    }
    return out;
  });
  const errs = [...errors, ...(await frameErrors(page))];
  await page.close();
  return { rows, errs };
}
const sum = (rows, a, b) => rows.slice(a, b).reduce((x, y) => x + y, 0);
const inkSpan = (rows) => { const ys = rows.map((n, y) => (n ? y : -1)).filter((y) => y >= 0); return ys.length ? [ys[0], ys[ys.length - 1]] : null; };

// ---- A. two lines --------------------------------------------------------------------------------
{
  const { rows, errs } = await inkRows("'II\\nII'");
  const span = inkSpan(rows);
  check('two lines: ink above the middle', sum(rows, 60, 98) > 0, span);
  check('two lines: ink below the middle', sum(rows, 102, 140) > 0, span);
  check('two lines: none ON the middle (the gap between the lines)', sum(rows, 98, 102) === 0, rows.slice(94, 106));
  check('two lines: the block is centred on the sprite', span && Math.abs((span[0] + span[1]) / 2 - 100) <= 4, span);
  check('two lines: no errors', errs.length === 0, errs);
}
// ---- B. three lines: the middle one stays on the middle --------------------------------------------
{
  const { rows, errs } = await inkRows("'II\\nII\\nII'");
  const span = inkSpan(rows);
  check('three lines: ink on the middle', sum(rows, 96, 104) > 0, rows.slice(94, 106));
  check('three lines: ink above and below', sum(rows, 50, 80) > 0 && sum(rows, 120, 150) > 0, span);
  check('three lines: centred', span && Math.abs((span[0] + span[1]) / 2 - 100) <= 4, span);
  check('three lines: no errors', errs.length === 0, errs);
}
// ---- C. a one-line label is exactly where it always was ----------------------------------------------
{
  const one = await inkRows("'II II'");
  const span = inkSpan(one.rows);
  check('one line: centred on the middle, as before', span && Math.abs((span[0] + span[1]) / 2 - 100) <= 4, span);
  check('one line: still a single band of ink (under 24 px tall)', span && span[1] - span[0] < 24, span);
  // A label that is a number still draws (0 is a label too).
  const zero = await inkRows('0');
  check('the number 0 still draws', sum(zero.rows, 0, 200) > 0, inkSpan(zero.rows));
}
// ---- D. the outline is drawn per line ------------------------------------------------------------------
{
  const plain = await inkRows("'II\\nII'");
  const outlined = await inkRows("'II\\nII'", "s.textStroke = 'black'; s.textStrokeWeight = 3;");
  check('outline: the outlined label has more ink than the plain one', sum(outlined.rows, 0, 200) > sum(plain.rows, 0, 200), [sum(plain.rows, 0, 200), sum(outlined.rows, 0, 200)]);
  check('outline: both lines are outlined (ink above and below the middle)', sum(outlined.rows, 60, 98) > sum(plain.rows, 60, 98) && sum(outlined.rows, 102, 140) > sum(plain.rows, 102, 140));
  check('outline: no errors', outlined.errs.length === 0, outlined.errs);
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
