// moSHion docs: Input. Built into docs/data/moshion-docs.js by scripts/build-docs.mjs.
// A page's id is its permanent address (#input/<id>); never rename one, add a new page instead.

export default {
  slug: 'input',
  title: "Input",
  pages: [
    {
      id: 'keyboard',
      title: "Keyboard basics",
      body: `The global kb object reports keyboard state every frame.

\`kb.pressing(key)\`
\`kb.presses(key)\`

Pass a key name such as 'left' or 'space'. Use \`pressing()\` for an action that repeats while the key is held, such as walking. Use \`presses()\` for an action that happens once per press, such as jumping.

Key names are lowercase strings: 'left', 'right', 'up', 'down', 'a', 'w', 'enter', 'shift', 'escape', and either 'space' or ' ' for the space bar. Spelling is forgiving — 'space', 'ArrowRight' and 'arrowright' all find the key they name.

'left', 'right', 'up' and 'down' answer for the arrow key OR its WASD twin, so \`kb.pressing('left')\` is \`true\` whether the player pressed the left arrow or 'a'. You get both control schemes without writing either one twice.

Two players on one keyboard need the opposite: W must move only one of them. Name the arrow itself and it answers for the arrow only: '\`arrowUp\`', '\`arrowDown\`', '\`arrowLeft\`' and '\`arrowRight\`' for one player, 'w', 'a', 's' and 'd' for the other.

There are shorthand properties too: \`kb.space\`, \`kb.enter\`, \`kb.shift\`, \`kb.arrowUp\` and friends are \`true\` or \`false\`, the same answer \`kb.pressing()\` would give.

Arrow keys and space bar are automatically prevented from scrolling the page.`,
      code: `let player;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;
  player = new Sprite(200, 200, 40, 40);
  player.color = 'deepskyblue';
}

function update() {
  if (kb.pressing('left')) {
    player.vel.x = -4;
  } else if (kb.pressing('right')) {
    player.vel.x = 4;
  } else {
    player.vel.x = 0;
  }

  if (kb.presses(' ')) {
    player.color = 'gold';
  }
}

function draw() {
  background('#222');
}`,
    },
    {
      id: 'holding-a-key',
      title: "Holding a key",
      body: `\`kb.pressing('key')\` is \`true\` or \`false\`: is the key down right now? To time how long it has been held, for a charge-up shot, use the hold verbs below.

\`kb.holds('key')\` fires exactly once, the frame the hold crosses \`kb.holdThreshold\` (12 frames by default — about a fifth of a second at 60fps). \`kb.holding('key')\` is the frame count while held past that threshold (0 before it). \`kb.held('key')\` fires exactly once, the frame the key comes back up after having been held past the threshold — use it to tell a quick tap apart from a held press.

\`kb.released('key')\` fires on the frame the key comes back up, however long it was held. Compare it with \`kb.held()\`: \`released()\` fires for a quick tap too, while \`held()\` fires only after a long hold. (\`kb.releases()\` and \`kb.pressed()\` are older names for it.)

mouse has the same four hold verbs: \`mouse.holds()\`, \`mouse.holding()\`, \`mouse.held()\`, \`mouse.holdThreshold\`. They have their own page, "Holding a mouse button".

You can change \`kb.holdThreshold\`. \`kb.holdThreshold = 30\` makes a hold count only after half a second.

In the example, hold space for a charge. The last two lines show what the key did when you let go: \`released()\` answers for every release, \`held()\` only for a long one.`,
      code: `let charge = 0;
let lastRelease = 'nothing yet';

function setup() {
  new Canvas(400, 200);
  kb.holdThreshold = 30; // a hold counts after 30 frames
}

function update() {
  if (kb.holds(' ')) {
    charge = 0;
  }
  if (kb.holding(' ')) {
    charge = kb.holding(' ');
  }
  if (kb.held(' ')) {
    console.log('released a full charge:', charge);
  }

  // released() fires on every release, a tap or a long hold
  if (kb.released(' ')) {
    lastRelease = 'the key came up';
  }
  if (kb.held(' ')) {
    lastRelease = 'the key came up after a long hold';
  }
}

function draw() {
  background('#222');
  fill('gold');
  textSize(16);
  text('hold space — charge: ' + charge, 14, 24);
  text('a hold counts after ' + kb.holdThreshold + ' frames', 14, 48);
  text('last release: ' + lastRelease, 14, 72);
}`,
    },
    {
      id: 'named-keys',
      title: "Named keys: space, shift, arrows and more",
      body: `Every special key has its own name on kb. Each one is \`true\` while that key is held and \`false\` otherwise, the same answer \`kb.pressing()\` would give.

\`kb.space\`, \`kb.enter\`, \`kb.escape\`, \`kb.tab\`, \`kb.backspace\` and \`kb.capsLock\` are single keys.

\`kb.shift\` is the Shift key. \`kb.alt\` is the Alt key, and \`kb.opt\` and \`kb.option\` are other names for it (Option on a Mac). \`kb.ctrl\` and \`kb.control\` are the Control key.

\`kb.cmd\`, \`kb.command\`, \`kb.meta\`, \`kb.win\` and \`kb.windows\` all mean the Command key on a Mac or the Windows key on a PC.

\`kb.arrowUp\`, \`kb.arrowDown\`, \`kb.arrowLeft\` and \`kb.arrowRight\` are the four arrow keys on their own. Unlike 'up' and 'left', they do not answer to W and A.

The example lists every name and lights it up while you hold that key. The browser may keep a few of these, like Tab or the Windows key, for itself.`,
      code: `let names = [
  'space', 'enter', 'escape', 'tab', 'backspace', 'capsLock', 'shift',
  'alt', 'opt', 'option', 'ctrl', 'control', 'cmd', 'command',
  'meta', 'win', 'windows', 'arrowUp', 'arrowDown', 'arrowLeft', 'arrowRight',
];
let states = [];

function setup() {
  new Canvas(400, 260);
}

function update() {
  // one true or false for each name above, in the same order
  states = [
    kb.space, kb.enter, kb.escape, kb.tab, kb.backspace, kb.capsLock, kb.shift,
    kb.alt, kb.opt, kb.option, kb.ctrl, kb.control, kb.cmd, kb.command,
    kb.meta, kb.win, kb.windows, kb.arrowUp, kb.arrowDown, kb.arrowLeft, kb.arrowRight,
  ];
}

function draw() {
  background('#222');
  textSize(14);
  for (let i = 0; i < names.length; i++) {
    let column = Math.floor(i / 7);
    let row = i % 7;
    if (states[i]) {
      fill('gold');
    } else {
      fill('#666');
    }
    text('kb.' + names[i], 20 + column * 125, 40 + row * 30);
  }
}`,
    },
    {
      id: 'mouse',
      title: "Mouse position and buttons",
      body: `\`mouse.x\` and \`mouse.y\` are the cursor's position in world coordinates (already camera-aware).

\`mouse.pressing()\` returns \`true\` while any mouse button is held. \`mouse.presses()\` is \`true\` only on the first frame of a click — use it for single-shot actions. \`mouse.released()\` is \`true\` on the frame the button is released.

To tell the buttons apart, give the button's name: \`mouse.presses('right')\` is the first frame of a right-click, \`mouse.pressing('left')\` is \`true\` while the left button is held, and the same works for 'center' and for \`released()\`. With nothing in the brackets they answer for any button. Right-clicking the canvas does not open the browser's menu, so the right button is free for your game. \`mouse.left\`, \`mouse.center\` and \`mouse.right\` also count how many frames each button has been held. \`mouse.pos\` is the cursor as an {x, y} object, handy for passing straight to a method that takes a target.

\`mouse.x\` and \`mouse.y\` are world coordinates — they already include the camera, so comparing them to a sprite's x and y always works. \`mouse.canvasPos\` is the same cursor measured in screen pixels instead. Use it for anything pinned to the screen rather than the world, like a HUD button: once the camera scrolls, \`mouse.x\` is somewhere out in the level while \`canvasPos\` is still where the cursor looks like it is.

Combine mouse position with \`world.getSpriteAt(x, y)\` to build click-to-select or drag interactions.

The example shows the position three ways (\`mouse.x\` and \`mouse.y\`, \`mouse.pos\` and \`mouse.canvasPos\`) and counts how many frames the left and right buttons have been held with \`mouse.left\` and \`mouse.right\`. With a camera that has not moved, the world position and \`canvasPos\` match. Hold each button and watch its number climb.`,
      code: `let dot;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;
  dot = new Sprite(200, 200, 24);
  dot.color = 'white';
  dot.collider = 'none';
}

function update() {
  dot.x = mouse.x;
  dot.y = mouse.y;

  if (mouse.pressing()) {
    dot.color = 'gold';
  } else {
    dot.color = 'white';
  }
}

function draw() {
  background('#222');
  fill('white');
  textSize(14);
  text('x: ' + Math.round(mouse.x) + '  y: ' + Math.round(mouse.y), 14, 22);
  text('pos: ' + Math.round(mouse.pos.x) + ', ' + Math.round(mouse.pos.y), 14, 44);
  text('canvasPos: ' + Math.round(mouse.canvasPos.x) + ', ' + Math.round(mouse.canvasPos.y), 14, 66);
  text('left button held for: ' + mouse.left + ' frames', 14, 88);
  text('right button held for: ' + mouse.right + ' frames', 14, 110);
}`,
    },
    {
      id: 'mouse-and-sprite',
      title: "The mouse and a sprite: hover, click, hide the pointer",
      body: `Every sprite has a \`.mouse\` that answers questions about the mouse and that one sprite.

\`button.mouse.hovering()\` is \`true\` while the pointer is over the sprite. \`button.mouse.hovers()\` is \`true\` only on the first frame it gets there, and \`button.mouse.hovered()\` only on the first frame after it leaves: handy for a sound or a grow effect that should happen once.

\`button.mouse.presses()\` is \`true\` on the frame a click starts on the sprite. \`button.mouse.pressing()\` stays \`true\` while the button is held down, even if the pointer slides off the sprite, which is just what dragging needs. \`button.mouse.released()\` is \`true\` on the frame you let go. Like \`mouse.presses()\`, each can take 'left', 'center' or 'right'.

\`button.mouse.dragging()\` counts the frames the pointer has moved while a press that began on the sprite is held, and is 0 when there is no such drag. Use it to carry a sprite along with the pointer.

To hide the pointer, for a game with its own crosshair sprite, write \`mouse.visible = false\`. \`mouse.visible = true\` brings it back. \`mouse.pressing()\` (no sprite) is \`true\` while any mouse button is down anywhere.`,
      code: `let button, crosshair;
let hoverCount = 0;
let releaseCount = 0;
let dragFrames = 0;

function setup() {
  new Canvas(400, 300);
  mouse.visible = false; // the crosshair sprite is the pointer now

  button = new Sprite(200, 150, 160, 60, 'static');
  button.color = 'slateblue';
  button.text = 'Click me';

  crosshair = new Sprite(0, 0, 12);
  crosshair.collider = 'none';
  crosshair.color = 'white';
  crosshair.layer = 10;
}

function update() {
  crosshair.x = mouse.x;
  crosshair.y = mouse.y;

  if (button.mouse.hovering()) {
    button.color = 'mediumslateblue';
  } else {
    button.color = 'slateblue';
  }

  if (button.mouse.pressing()) {
    button.scale = 0.9;
  } else {
    button.scale = 1;
  }

  if (button.mouse.presses()) {
    button.text = 'Clicked!';
  }

  // released() is true once, on the frame you let go of the button
  if (button.mouse.released()) {
    releaseCount += 1;
  }

  // dragging() counts the frames the pointer moved while pressing the button
  dragFrames = button.mouse.dragging();

  // hovers() is true once, on the frame the pointer arrives
  if (button.mouse.hovers()) {
    hoverCount += 1;
  }

  // hovered() is true once, on the frame the pointer leaves
  if (button.mouse.hovered()) {
    button.text = 'Click me';
  }
}

function draw() {
  background('#222');
}

function drawTop() {
  fill('white');
  textSize(14);
  text('times the pointer arrived: ' + hoverCount, 14, 24);
  text('times you let go on the button: ' + releaseCount, 14, 44);
  text('frames dragging from the button: ' + dragFrames, 14, 64);
}`,
    },
    {
      id: 'holding-the-mouse',
      title: "Holding a mouse button",
      body: `The mouse has the same four hold verbs as the keyboard ("Holding a key"), and each takes a button name: 'left', 'center' or 'right'. With nothing in the brackets they answer for any button.

\`mouse.holds()\` fires exactly once, the frame the button has been held for \`mouse.holdThreshold\` frames (12 by default, about a fifth of a second). \`mouse.holding()\` is the number of frames the button has been held past that threshold, and is 0 before it. \`mouse.held()\` fires exactly once, the frame the button comes back up after a long hold. A quick click never fires \`held()\`, which is how you tell a click from a press-and-hold.

You can change \`mouse.holdThreshold\`. \`mouse.holdThreshold = 30\` makes a hold count only after half a second.

The example grows a circle while you hold the left button and shows each answer. Let go after a long hold and the circle stays as big as it got. A quick click does nothing, because the hold never started.`,
      code: `let ball;
let message = 'press and hold the left button';

function setup() {
  new Canvas(400, 300);
  world.gravity.y = 0;
  mouse.holdThreshold = 30; // a hold counts after 30 frames
  ball = new Sprite(200, 150, 30);
  ball.color = 'tomato';
  ball.collider = 'none';
}

function update() {
  if (mouse.holds('left')) {
    message = 'the hold just started';
  }
  if (mouse.holding('left') > 0) {
    ball.diameter = 30 + mouse.holding('left');
  }
  if (mouse.held('left')) {
    message = 'let go after a long hold';
  }
}

function draw() {
  background('#222');
}

function drawTop() {
  fill('white');
  textSize(14);
  text(message, 14, 24);
  text('holding: ' + mouse.holding('left') + ' frames', 14, 44);
  text('a hold counts after ' + mouse.holdThreshold + ' frames', 14, 64);
}`,
    },
    {
      id: 'hit-testing',
      title: "Hit-testing with the mouse",
      body: `\`world.getSpriteAt(x, y)\` returns the top-most sprite at that world position, or \`undefined\` if nothing is there: the highest layer, and between two on the same layer, the one made later (the one drawn on top). It checks both circles (radius test) and rectangles (bounding box). It also takes a point, \`world.getSpriteAt(mouse)\`, and it finds a \`screenSpace\` HUD sprite where it is drawn, even after the camera has scrolled.

\`world.getSpritesAt(x, y)\` returns every sprite there, top-most first.

This is the pattern for click-to-select: on \`mouse.presses()\`, call \`world.getSpriteAt(mouse.x, mouse.y)\` and remember the result. Then you can drag it, change its color, or delete it.`,
      code: `let selected;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;
  for (let i = 0; i < 6; i++) {
    let s = new Sprite(60 + i * 55, 200, 40, 40);
    s.color = 'steelblue';
  }
}

function update() {
  if (mouse.presses()) {
    if (selected) {
      selected.color = 'steelblue';
    }
    selected = world.getSpriteAt(mouse.x, mouse.y);
    if (selected) {
      selected.color = 'tomato';
    }
  }
}

function draw() {
  background('#222');
}`,
    },
    {
      id: 'more-mouse',
      title: "More about the mouse: drags, scroll, cursor",
      body: `\`mouse.position\` is another name for \`mouse.pos\`. \`mouse.isOnCanvas\` is \`true\` while the pointer is over the canvas.

\`mouse.drags()\` is \`true\` on the first frame of a drag, \`mouse.dragging()\` counts the frames the pointer has been moving with a button held, and \`mouse.dragged()\` is \`true\` on the frame the drag ends. Each takes a button name: 'left', 'center' or 'right'.

\`mouse.scrollDelta\` has an x and a y for how far the wheel moved since the last frame, and is 0 when it did not move. \`mouse.cursor\` changes the shape of the pointer over the canvas, with a CSS cursor name: \`mouse.cursor = 'pointer'\` gives a pointing hand, and \`mouse.cursor = 'none'\` hides it. (\`mouse.visible = false\` also hides it; see "The mouse and a sprite".)

\`mouse.drag\` is the raw counter behind those three. \`mouse.drag('left')\` gives its number for a button, and \`mouse.drag.left\`, \`mouse.drag.center\` and \`mouse.drag.right\` read each one directly. It counts up while the pointer moves with the button held, and is negative for one frame when the drag ends. Most games use \`dragging()\` instead.

\`mouse.center\` counts how many frames the middle button has been held (\`mouse.left\` and \`mouse.right\` do the same for their buttons), and is 0 when it is up.

\`mouse.pressed(button)\` and \`mouse.releases(button)\` are old names, like the kb ones: use \`presses()\` and \`released()\`.

The example below follows the pointer with \`mouse.position\`, grows and shrinks a circle with the wheel (\`mouse.scrollDelta.y\`), shows the drag and the middle button, and turns the pointer into a hand while it is over the canvas.`,
      code: `let ball;
let dragFrames = 0;
let message = 'drag, scroll or press the middle button';

function setup() {
  new Canvas(400, 300);
  world.gravity.y = 0;
  mouse.cursor = 'pointer'; // the pointer becomes a hand
  ball = new Sprite(200, 150, 60);
  ball.color = 'tomato';
  ball.collider = 'none';
}

function update() {
  // follow the pointer, but only while it is over the canvas
  if (mouse.isOnCanvas) {
    ball.x = mouse.position.x;
    ball.y = mouse.position.y;
  }

  // the wheel makes the ball bigger or smaller
  if (mouse.scrollDelta.y !== 0) {
    ball.diameter = ball.diameter - mouse.scrollDelta.y / 10;
    ball.diameter = constrain(ball.diameter, 20, 150);
  }

  // the three drag questions
  if (mouse.drags('left')) {
    message = 'the drag just started';
  }
  dragFrames = mouse.dragging('left');
  if (mouse.dragged('left')) {
    message = 'the drag just ended';
  }
}

function draw() {
  background('#222');
}

function drawTop() {
  fill('white');
  textSize(14);
  text(message, 14, 24);
  text('frames dragging: ' + dragFrames, 14, 44);
  text('mouse.drag(): ' + mouse.drag('left') + '  mouse.drag.right: ' + mouse.drag.right, 14, 104);
  text('middle button held for: ' + mouse.center + ' frames', 14, 64);
  text('ball size: ' + Math.round(ball.diameter), 14, 84);
}`,
    },
    {
      id: 'touch',
      title: "Touch: a finger drives the mouse",
      body: `A single touch drives exactly the same mouse properties — \`mouse.x\`, \`mouse.y\`, \`mouse.presses()\`, \`mouse.pressing()\`, \`mouse.released()\`. A sketch written against the mouse works on a phone or tablet with no changes at all.

Three things a tap does, all at once: it moves the cursor to where you touched, it starts a press (so \`mouse.presses()\` fires on that frame, reading the touch position), and it stops the page from scrolling or zooming out from under the canvas. Dragging a finger across the canvas keeps the press held and keeps \`mouse.x\`/y following the finger, like holding the left button down.

Multi-touch is deliberately not mapped. A second finger changes nothing, and there is no touch gesture that stands in for the right mouse button — a sketch that needs two buttons needs a keyboard as well. \`mouse.isActive\` also turns \`true\` on the first touch, exactly as it does on the first mouse move.`,
      code: `let dot;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;
  dot = new Sprite(200, 200, 40);
  dot.color = 'white';
  dot.collider = 'none';
}

function update() {
  dot.x = mouse.x;
  dot.y = mouse.y;
  if (mouse.pressing()) {
    dot.color = 'gold';
  } else {
    dot.color = 'white';
  }
}

function draw() {
  background('#222');
}

function drawTop() {
  fill('white');
  textSize(14);
  text('tap or drag anywhere', 14, 22);
}`,
    },
  ],
};
