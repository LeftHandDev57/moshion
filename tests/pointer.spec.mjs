// A stationary pointer in the real runner. Use client coordinates directly:
// the harness's mouse helpers would undo the canvas offset and scale for us.
import { launch, serve, runSketch, waitFrames, captureErrors, frameErrors } from './harness.mjs';

let ok = true;
function check(name, pass, detail) {
  if (!pass) ok = false;
  console.log((pass ? 'PASS' : 'FAIL') + '  ' + name + '  -> ' + JSON.stringify(detail));
}

const srv = await serve(4818);
const browser = await launch();
try {
  for (const origin of ['screen', 'math']) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const errors = captureErrors(page);
    const frame = await runSketch(page, srv.base, `
      var target, hud, presses = [], releases = 0, ownership;
      function setup() {
        new Canvas(400, 300);
        world.origin = '${origin}';
        camera.x = 500;
        camera.y = 200;
        target = new Sprite(600, ${origin === 'math' ? 260 : 140}, 20, 20, 'static');
        hud = new Sprite(${origin === 'math' ? '-100, 60' : '100, 90'}, 20, 20, 'static');
        hud.screenSpace = true;
      }
      function update() {
        if (mouse.presses()) presses.push({
          x: mouse.x, y: mouse.y, on: mouse.isOnCanvas, active: mouse.isActive,
          hit: target.mouse.presses(), left: mouse.left, middle: mouse.center, right: mouse.right
        });
        if (target.mouse.released('left')) releases++;
        if (mouse.presses('left') && mouse.presses('right')) {
          ownership = {
            left: target.mouse.presses('left'), right: hud.mouse.presses('right'),
            wrong: hud.mouse.presses('left') || target.mouse.presses('right'),
            hover: hud.mouse.hovering(), x: mouse.x
          };
        }
      }
    `);
    const math = origin === 'math';
    const y = math ? 260 : 140;
    const initial = await frame.evaluate(() => {
      const canvas = document.querySelector('canvas');
      canvas.style.cssText = 'position:absolute;left:30px;top:40px;width:200px;height:100px';
      window.send = (type, button = 0, x = 180, y = 70) =>
        canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button, bubbles: true }));
      const before = !mouse.isActive && !mouse.isOnCanvas && mouseX === 0 && mouseY === 0;
      send('mousedown'); // no enter or move, at backing pixel (300, 90)
      return { before, pos: mouse.pos, on: mouse.isOnCanvas };
    });
    check(origin + ' first down updates the pointer immediately', initial.before && initial.on &&
      initial.pos.x === 600 && initial.pos.y === y, initial);
    await waitFrames(frame, 2);
    const first = await frame.evaluate(() => presses.slice());
    check(origin + ' one press belongs to the sprite under the cursor', first.length === 1 &&
      first[0].hit && first[0].left === 1 && first[0].on && first[0].active &&
      first[0].x === 600 && first[0].y === y, first);

    const moved = await frame.evaluate(() => {
      camera.x += 40; camera.y -= 10;
      return { x: mouseX, y: mouseY, pos: mouse.position, hud: mouse.canvasPos,
        hover: target.mouse.hovering(), held: target.mouse.pressing() };
    });
    check(origin + ' camera moves under a held pointer, including reads in the same frame',
      moved.x === 640 && moved.y === y - 10 && moved.pos.x === moved.x && moved.pos.y === moved.y &&
      moved.hud.x === (math ? 100 : 300) && moved.hud.y === (math ? 60 : 90) &&
      !moved.hover && moved.held, moved);

    await frame.evaluate(() => {
      Object.assign(document.querySelector('canvas').style, { left: '60px', top: '20px', width: '300px', height: '150px' });
    });
    await waitFrames(frame, 2);
    const resized = await frame.evaluate(() => ({ pos: mouse.pos, on: mouse.isOnCanvas, drag: mouse.drag() }));
    check(origin + ' layout changes reproject the same client point without dragging',
      resized.pos.x === 500 && resized.pos.y === (math ? 240 : 140) && resized.on && !resized.drag, resized);
    await frame.evaluate(() => { document.querySelector('canvas').style.left = '200px'; });
    await waitFrames(frame, 2);
    const outside = await frame.evaluate(() => ({ on: mouse.isOnCanvas, held: target.mouse.pressing() }));
    check(origin + ' canvas moved away, press still owned', !outside.on && outside.held, outside);

    await frame.evaluate(() => {
      window.dispatchEvent(new MouseEvent('mouseup'));
      send('mousedown', 2, 275, 45);
      send('mouseup', 2, 275, 45); // both edges before the next frame
    });
    await waitFrames(frame, 2);
    const right = await frame.evaluate(() => ({ presses, releases, idle: !mouse.pressing() }));
    const r = right.presses[1];
    check(origin + ' fresh right tap uses the new bounds and the previous owner saw release',
      right.releases === 1 && right.idle && right.presses.length === 2 && r.on &&
      r.right === 1 && !r.left && !r.middle && r.x === 440 && r.y === (math ? 290 : 90), right);

    await frame.evaluate(() => { send('mousedown', 1, 250, 60); send('mousemove', 1, 300, 65); });
    await waitFrames(frame, 3);
    const middle = await frame.evaluate(() => ({ button: presses[2], drags: mouse.drag('center'), held: mouse.pressing('middle') }));
    check(origin + ' middle movement starts a real drag', middle.button?.middle === 1 &&
      middle.drags === 1 && middle.held, middle);
    await frame.evaluate(() => {
      send('mouseup', 1, 300, 65);
      send('mouseleave');
      send('mousedown', 0, 250, 70); send('mousemove', 0, 260, 70); send('mouseup', 0, 260, 70);
      send('mouseleave');
    });
    await waitFrames(frame, 2);
    const end = await frame.evaluate(() => ({ on: mouse.isOnCanvas, left: mouse.drag(), middle: mouse.drag('middle') }));
    check(origin + ' leave persists and move + up between frames leaves no drag', !end.on && !end.left && !end.middle, end);

    // Two different presses and a move in one frame. The live pointer ends
    // over the HUD, while the left press began on the world sprite.
    await frame.evaluate(() => {
      camera.x = 500; camera.y = 200;
      document.querySelector('canvas').style.cssText = 'position:absolute;left:30px;top:40px;width:200px;height:100px';
      send('mousedown', 0, 180, 70);
      send('mousemove', 0, 80, 70);
      send('mousedown', 2, 80, 70);
      camera.x += 40;
    });
    await waitFrames(frame, 2);
    const owners = await frame.evaluate(() => ownership);
    check(origin + ' each button belongs to its down target while hover follows the live pointer',
      owners?.left && owners.right && !owners.wrong && owners.hover && owners.x === 440, owners);
    await frame.evaluate(() => { send('mouseup', 0, 80, 70); send('mouseup', 2, 80, 70); });

    // Let Chromium generate its own boundary events in the embedded runner.
    const box = await frame.locator('canvas').boundingBox();
    await page.mouse.move(box.x + 150, box.y + 30);
    await page.mouse.down();
    await frame.evaluate(() => { document.querySelector('canvas').style.left = '200px'; });
    await waitFrames(frame, 2);
    const left = await frame.evaluate(() => !mouse.isOnCanvas && mouse.pressing());
    await frame.evaluate(() => { document.querySelector('canvas').style.left = '60px'; });
    await waitFrames(frame, 2);
    const back = await frame.evaluate(() => ({ on: mouse.isOnCanvas, x: mouse.x, drag: mouse.drag() }));
    await page.mouse.up();
    check(origin + ' native mouse re-enters after layout moves the canvas back under it',
      left && back.on && Math.abs(back.x - 580) < 3 && !back.drag, { left, back });
    const errs = [...errors, ...await frameErrors(page)];
    check(origin + ' zero errors', !errs.length, errs);
    await page.close();
  }
} finally {
  await browser.close();
  srv.close();
}
process.exitCode = ok ? 0 : 1;
