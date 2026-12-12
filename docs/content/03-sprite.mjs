// moSHion docs: Sprites. Built into docs/data/moshion-docs.js by scripts/build-docs.mjs.
// A page's id is its permanent address (#sprite/<id>); never rename one, add a new page instead.

export default {
  slug: 'sprite',
  title: "Sprites",
  pages: [
    {
      id: 'first-sprite',
      title: "Your first sprite",
      body: `A \`Sprite\` is the basic building block of any moSHion game. Every sprite has a position, a size, and (usually) a physics body that moves and collides automatically.

\`new Sprite(x, y, width, height)\`

This creates a rectangular sprite centered on (x, y). With no extra argument it's dynamic, meaning gravity pulls it and it bumps into other sprites. Gravity starts at 0, so this one stays where you put it until you set \`world.gravity.y\`.

Store the sprite in a variable declared outside \`setup()\` so \`update()\` and \`draw()\` can reach it later. Without a reference, you can't move it or check its state.`,
      code: `let player;

function setup() {
  new Canvas(400, 400);
  player = new Sprite(200, 180, 40, 40);
  player.color = 'deepskyblue';
}

function draw() {
  background('#222');
}`,
    },
    {
      id: 'collider-types',
      title: "Collider types: dynamic, static, kinematic, none",
      body: `Every sprite has a physics type. You set it by passing a string as the last argument to \`new Sprite\`, or later with \`sprite.collider = '...'\`.

'dynamic' is the default — gravity pulls it, other sprites push it. Use it for players, enemies, projectiles.

'static' never moves and never reacts. Use it for floors, walls, and platforms. 'kinematic' moves only when you set its velocity — gravity ignores it. Use it for moving platforms and doors. 'none' turns physics off entirely — the sprite still draws, but nothing collides with it. Use it for cursors, UI, and decorations. A sprite with collider = 'none' is a sensor: you can still detect overlaps, but there's no physical pushback.

The type works on circles too: \`new Sprite(x, y, 30, 'static')\` is a static ball. Capital letters are fine ('Static'), and so is the first letter alone ('s'). A misspelt type such as 'statik' stops the sketch with an error that lists the four real ones, instead of quietly making a dynamic sprite. \`sprite.body\` and \`sprite.physicsType\` are older names for the same setting.

There are also constants for the words: \`STATIC\`, \`DYNAMIC\` and \`KINEMATIC\` are exactly the strings 'static', 'dynamic' and 'kinematic', so \`s.collider = STATIC\` is the same as \`s.collider = 'static'\`. \`STA\`, \`DYN\` and \`KIN\` are shorter spellings of the same three. The example uses the words in quotes, and the line of text at the top prints all six constants so you can see they are only those strings.`,
      code: `let elevator;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 10;

  new Sprite(200, 100, 40, 40);                    // dynamic (default)
  new Sprite(200, 380, 400, 20, 'static');         // static floor
  new Sprite(100, 260, 80, 10, 'static');          // static platform

  elevator = new Sprite(320, 260, 60, 10, 'kinematic');
  elevator.vel.y = -1;

  const hint = new Sprite(200, 30, 10, 10);
  hint.collider = 'none';
  hint.color = 'gold';
}

function draw() {
  background('#222');
}

function drawTop() {
  fill('white');
  textSize(10);
  text(STATIC + ' ' + DYNAMIC + ' ' + KINEMATIC + ' ' + STA + ' ' + DYN + ' ' + KIN, 14, 60);
}`,
    },
    {
      id: 'position-rotation-scale',
      title: "Position, rotation, scale",
      body: `\`.x\` and \`.y\` are the center of the sprite, not the top-left corner. A sprite at (200, 200) has its middle at (200, 200). (If you would rather count from a corner or an edge, see \`origin\` on the next page.)

\`.rotation\` is in degrees. 90 is a quarter turn, 180 is a half turn, 360 is a full turn.

\`.scale\` grows or shrinks how the sprite is drawn: \`sprite.scale = 2\` doubles it both ways, and \`sprite.scale.x\` and \`sprite.scale.y\` stretch one way at a time. A negative scale mirrors the picture: \`sprite.scale.x = -1\` flips it left to right, so a player can face the other way, and \`sprite.scale.y = -1\` flips it upside down. The physics body grows and shrinks with it, so a sprite drawn three times bigger is hit three times bigger (a circle uses the larger of its two scales). A negative scale only mirrors the picture: the body keeps its size. \`.w\` and \`.h\` still read the size you made it at.

\`sprite.scaleBy(2)\` multiplies the scale you have now instead of replacing it, so calling it three times with 1.25 makes the sprite 1.25 × 1.25 × 1.25 times bigger. Like \`.scale\` it only changes how the sprite is drawn.

\`sprite.pos\` holds \`.x\` and \`.y\` together. Give it a pair like \`createVector(100, 220)\` to move the sprite there in one step. \`sprite.prevPos\` is where the sprite was at the end of the last frame, and \`sprite.prevRotation\` is its angle at the end of the last frame. They are read-only, and useful for working out how far something moved or turned.`,
      code: `let box, spinner;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;

  box = new Sprite(120, 200, 40, 60);
  box.rotation = 30;
  box.pos = createVector(100, 220);

  spinner = new Sprite(280, 200, 40, 40);
  spinner.collider = 'none';
  spinner.color = 'gold';
}

function update() {
  spinner.rotation += 3;
  spinner.scale.x = 1 + 0.3 * Math.sin(frameCount / 20);
  spinner.scale.y = spinner.scale.x;

  // scaleBy() multiplies the current scale; start over once the box gets big
  if (frameCount % 30 === 0) {
    box.scaleBy(1.25);
  }
  if (box.scale.x > 2) {
    box.scale = 1;
  }
}

function drawTop() {
  fill('white');
  textSize(13);
  text('box scale: ' + box.scale.x.toFixed(2), 14, 22);
  text('last frame rotation: ' + spinner.prevRotation.toFixed(0), 14, 42);
  text('last frame x: ' + spinner.prevPos.x.toFixed(0), 14, 62);
}

function draw() {
  background('#222');
}`,
    },
    {
      id: 'origin',
      title: "origin: which point x and y mean",
      body: `By default a sprite's \`x\` and \`y\` are its middle. \`sprite.origin\` changes which point of the sprite they mean. The choices are 'center' (the default), 'corner' (the top-left corner, also spelt 'topLeft'), 'top', 'topRight', 'left', 'right', 'bottomLeft', 'bottom' and 'bottomRight'.

With \`origin = 'corner'\`, a sprite at x = 0, y = 0 has its top-left corner on the corner of the canvas, and reading \`sprite.x\` gives its left edge. With 'bottom', \`sprite.y\` is the bottom edge, which is handy for something that stands on the ground: put it at the height of the floor and it stands on it.

Only the numbers change. The sprite is still the same shape and size, it collides, overlaps and is drawn exactly as before, and it still turns about its middle when you rotate it. The point you chose goes round with it, so \`x\` and \`y\` change while a corner-origin sprite spins.

Setting \`origin\` on a sprite that already exists does not move it: it stays where it is on the screen, and \`x\` and \`y\` simply start to mean the new point. To put the new point somewhere, set \`x\` and \`y\` afterwards. On a group, \`origin\` is a default like \`color\` is: \`new bricks.Sprite(0, 0, 100, 50)\` puts the point at (0, 0), so a group with the corner origin is made from its top-left corner. (\`Tiles\` builds the same way, so a corner group starts its grid at the corner.)

Changing \`w\` or \`h\` keeps your point still and moves the rest of the sprite, so a health bar with origin 'left' shrinks and grows from its left edge. A circle has no corners, so its point is on the square box around it. In math mode (\`world.origin = 'math'\`, y going up) 'top' is the bigger y.

In the example the blue box has the normal origin and the red box has the 'corner' origin. Both were given x = 100, y = 100, so the white dot (at 100, 100) is the middle of the blue box and the top-left corner of the red one. The green bar has origin 'left', and its width is tweened, so it shrinks toward its left end.`,
      code: `let centred, cornered, bar;

function setup() {
  new Canvas(400, 300);
  world.gravity.y = 0;

  centred = new Sprite(100, 100, 120, 60);
  centred.color = 'deepskyblue';
  centred.collider = 'none';

  cornered = new Sprite(0, 0, 120, 60);
  cornered.color = 'tomato';
  cornered.collider = 'none';
  cornered.origin = 'corner';
  cornered.x = 100;
  cornered.y = 100;
  cornered.opacity = 0.6;

  const dot = new Sprite(100, 100, 8);
  dot.color = 'white';
  dot.collider = 'none';
  dot.layer = 5;

  bar = new Sprite(0, 0, 300, 24);
  bar.color = 'lightgreen';
  bar.collider = 'none';
  bar.origin = 'left';
  bar.x = 40;
  bar.y = 250;
  bar.tween('w', 3, 30, 'easeInOut', 0);
}

function draw() {
  background('#222');
}

function drawTop() {
  fill('white');
  textSize(13);
  text('red x, y: ' + cornered.x.toFixed(0) + ', ' + cornered.y.toFixed(0), 14, 22);
  text('bar x: ' + bar.x.toFixed(0) + '  width: ' + bar.w.toFixed(0), 14, 280);
}`,
    },
    {
      id: 'color-visibility-layer',
      title: "Color, visibility, and layer",
      body: `\`.color\` sets the fill. You can use CSS names ('red'), hex ('#ff8800'), or rgb strings.

\`.stroke\` is the outline color and \`.strokeWeight\` is its thickness in pixels. Set \`strokeWeight\` to 0 for no outline.

\`.visible = false\` hides a sprite without removing it — physics still runs. \`.layer\` controls \`draw\` order — higher layer values \`draw\` on top.

\`.opacity\` fades a sprite from 0 (invisible) to 1 (fully solid, the default) — good for a hit-flash, a fade-out before \`delete()\`, or a ghosted preview. \`.debug = true\` draws the sprite's actual physics collider as a lime outline, which is the fastest way to check whether the shape you're seeing matches the shape you're colliding with.`,
      code: `function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;

  const back = new Sprite(180, 200, 120, 120);
  back.color = '#4455aa';
  back.layer = 0;

  const front = new Sprite(220, 200, 120, 120);
  front.color = 'gold';
  front.stroke = 'black';
  front.strokeWeight = 3;
  front.layer = 1;
  front.opacity = 0.6;

  const ball = new Sprite(340, 200, 40);
  ball.color = 'tomato';
  ball.debug = true; // outlines the real collider, useful while tuning shapes
}

function draw() {
  background('#222');
}`,
    },
    {
      id: 'shape-options',
      title: "Shape options",
      body: `\`new Sprite(x, y)\`
\`new Sprite(x, y, diameter)\`
\`new Sprite(x, y, width, height)\`
\`new Sprite(x, y, width, height, collider)\`

Two numbers make a 50×50 square, three make a circle, and four make a rectangle. Every form places the center at (x, y). Add a collider such as 'static' after the numbers to choose how the sprite behaves in physics.

\`new Sprite()\` with no numbers at all makes a 50×50 square in the middle of what the camera shows.

You can change the size later: \`.w\` and \`.h\` (or \`.width\` and \`.height\`, or \`.diameter\` for a circle) resize the sprite AND its collider, so what you see is what bumps into things. On a circle, setting either \`.w\` or \`.h\` sets both, because a circle has one size. \`.scale\` works on top of them: it multiplies \`.w\` and \`.h\` for the drawing AND the collider, so a 40 x 40 sprite with \`scale = 2\` is drawn and hit like an 80 x 80 one, and \`.w\` still reads 40.

You can read \`.shape\` to check whether a sprite is 'circle' or 'rect', and set it to switch ('box' means the same as 'rect').`,
      code: `let ball;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 10;

  new Sprite(90, 120, 40, 60);

  ball = new Sprite(200, 120, 40);
  ball.color = 'tomato';

  new Sprite(200, 380, 400, 20, 'static');
}

function update() {
  // every 90 frames, switch between a circle and a rectangle
  if (frameCount % 90 === 0) {
    if (ball.shape === 'circle') {
      ball.shape = 'rect';
    } else {
      ball.shape = 'circle';
    }
  }
  ball.text = ball.shape;
}

function draw() {
  background('#222');
}`,
    },
    {
      id: 'size-names',
      title: "Size names: w, h, d, r and friends",
      body: `A sprite's size has several names, and they all change the same thing. Use whichever one reads best.

\`.w\` and \`.h\` are the width and height. \`.hw\` and \`.hh\` are half of them, and \`.halfWidth\` and \`.halfHeight\` are longer spellings of \`.hw\` and \`.hh\`. They are handy when you want the distance from the middle to an edge.

\`.d\` is the diameter of a circle, how far it is across. \`.r\` and \`.radius\` are half of that, the distance from the middle to the edge. Set any of them and the other two follow.

Setting a size changes the collider too, so the shape you see is the shape that bumps into things. The example prints one of each name for the box and the ball. Every 60 frames the box gets wider (\`.w\`) and taller (\`.hh\`) and the ball's radius (\`.r\`) grows. Every 120 frames \`.halfWidth\`, \`.halfHeight\` and \`.radius\` are set back to the starting sizes, so the shapes go back to how they began and then grow again.`,
      code: `let box, ball;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;

  box = new Sprite(100, 200, 60, 40);
  box.color = 'deepskyblue';

  ball = new Sprite(300, 200, 40);
  ball.color = 'tomato';
}

function update() {
  if (frameCount % 60 === 0) {
    box.w += 10;
    box.hh += 5;
    ball.r += 5;
  }
  if (frameCount % 120 === 0) {
    box.halfWidth = 30;
    box.halfHeight = 20;
    ball.radius = 20;
  }
}

function draw() {
  background('#222');
}

function drawTop() {
  fill('white');
  textSize(13);
  text('w ' + box.w + '   h ' + box.h, 14, 22);
  text('hw ' + box.hw + '   hh ' + box.hh, 14, 42);
  text('halfWidth ' + box.halfWidth + '   halfHeight ' + box.halfHeight, 14, 62);
  text('d ' + ball.d + '   r ' + ball.r + '   radius ' + ball.radius, 14, 82);
}`,
    },
    {
      id: 'speed-direction',
      title: "Speed, direction, and moveTowards",
      body: `\`.speed\` and \`.direction\` are another way to read and set \`.vel\`, in polar form instead of x/y. \`.speed\` is how fast the sprite is moving (pixels per frame, always 0 or positive — a negative speed just points direction the other way). \`.direction\` is the heading in degrees, where 0 points right, 90 points down, matching \`.rotation\`'s convention.

Setting \`.speed\` keeps the current direction; setting \`.direction\` keeps the current speed. That makes "turn without slowing down" or "speed up without turning" a one-line change instead of redoing the vector math.

\`sprite.moveTowards(x, y, tracking)\` nudges a sprite toward a point without touching physics at all — each call moves it tracking (default 0.1, so 10%) of the remaining distance. Call it once per \`update()\` frame for a smooth chase that naturally slows down as it arrives.`,
      code: `let hunter, target;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;

  hunter = new Sprite(60, 200, 30);
  hunter.color = 'tomato';
  hunter.collider = 'none';

  target = new Sprite(340, 200, 16);
  target.color = 'gold';
  target.collider = 'none';
}

function update() {
  target.x = 200 + Math.cos(frameCount / 40) * 150;
  target.y = 200 + Math.sin(frameCount / 40) * 150;
  hunter.moveTowards(target.x, target.y, 0.05);
}

function draw() {
  background('#222');
}`,
    },
    {
      id: 'speed-and-direction-together',
      title: "Setting speed and direction together",
      body: `\`sprite.setSpeedAndDirection(speed, direction)\`

This sets both at once, speed in pixels per frame, direction in degrees (0 points right, 90 points down). It is the same as setting \`.speed\` and \`.direction\` one after the other, in one line.

\`sprite.isMoving\` is \`true\` while the sprite has any speed at all and \`false\` once it stands still. It is read-only. Use it to switch a walking picture on and off, or to wait until something has stopped.

\`sprite.speed\` and \`sprite.direction\` can also be read at any time. The example launches a ball, lets drag slow it down, and prints what these say.`,
      code: `let ball;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;

  ball = new Sprite(60, 200, 30);
  ball.color = 'tomato';
  ball.drag = 1;
  ball.setSpeedAndDirection(6, 20);
}

function update() {
  // click to launch again, a little differently each time
  if (mouse.presses()) {
    ball.x = 60;
    ball.y = 200;
    ball.setSpeedAndDirection(6, random(-40, 40));
  }
  if (ball.isMoving === false) {
    ball.color = 'gold';
  } else {
    ball.color = 'tomato';
  }
}

function draw() {
  background('#222');
}

function drawTop() {
  fill('white');
  textSize(13);
  text('speed: ' + ball.speed.toFixed(2), 14, 22);
  text('direction: ' + ball.direction.toFixed(0), 14, 42);
  text('isMoving: ' + ball.isMoving, 14, 62);
  text('click to launch again', 14, 382);
}`,
    },
    {
      id: 'chasing',
      title: "Chasing, fleeing, and pulling",
      body: `Two questions come first: how far away is it, and which way is it? \`sprite.distanceTo(other)\` gives the straight-line distance in pixels, and \`sprite.angleTo(other)\` gives the direction in degrees, measured the same way as \`sprite.rotation\`. Both take a pair of numbers or anything with x and y — another sprite, or mouse.

\`moveTowards\` has three relatives that work the same way, and all four accept either a pair of numbers or a target with \`.x\` and \`.y\` — so \`enemy.moveTowards(player, 0.02)\` is a complete chase.

\`moveTowards\`(target, tracking) closes that fraction of the remaining gap each call. \`moveAway\`(target, repel) is its mirror: it opens the gap by the same fraction. Both set position directly, so they ignore physics — the sprite arrives no matter what is in the way.

\`attractTo\`(target, force) works through physics instead, applying a real force in newtons toward the point. The sprite accelerates, keeps its momentum, and bounces off whatever it hits on the way. Use it when the pull should feel like gravity or magnetism rather than a leash. Its mirror, \`repelFrom\`, has its own page next.

\`rotateTowards\`(target, tracking) turns to face a point over several frames by setting a spin speed — unlike \`rotateTo\`, which steps or snaps the angle directly. Like \`rotateTo\`, it always turns the short way round.

Passing mouse itself (not \`mouse.x\` and \`mouse.y\`) is worth doing: the sprite then ignores the cursor until it has actually moved over the canvas, instead of lunging at the top-left corner on the first frame.

The example prints \`distanceTo\` and \`angleTo\`: the gold sprite runs from the cursor, and the red one chases it and turns to face it.`,
      code: `let hunter, prey, magnet;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;

  prey = new Sprite(200, 120, 18);
  prey.color = 'gold';
  prey.collider = 'none';

  hunter = new Sprite(60, 120, 22);
  hunter.color = 'tomato';
  hunter.collider = 'none';

  magnet = new Sprite(200, 300, 20);
  magnet.color = 'deepskyblue';
}

function update() {
  // prey runs from the cursor, hunter chases the prey
  prey.moveAway(mouse, 0.04);
  hunter.moveTowards(prey, 0.03);
  hunter.rotateTowards(prey, 0.2);

  // the blue one is pulled by physics, so it overshoots and swings back
  magnet.attractTo(mouse, 30);
}

function draw() {
  background('#222');
}

function drawTop() {
  fill('white');
  textSize(13);
  text('move the mouse', 14, 22);
  text('distance to prey: ' + hunter.distanceTo(prey).toFixed(0), 14, 42);
  text('angle to prey: ' + hunter.angleTo(prey).toFixed(0), 14, 62);
}`,
    },
    {
      id: 'repel-and-face',
      title: "Pushing away and turning to face",
      body: `\`repelFrom\`(target, force) is the mirror of \`attractTo\`. It works through physics, applying a real force in newtons away from the point, so the sprite accelerates, keeps its momentum and bounces off whatever it hits. Pass mouse itself and the sprite ignores the cursor until it has moved over the canvas.

Two helpers answer "how far must I turn?". \`sprite.angleToFace(target)\` is the turn needed to face the target, in degrees, positive or negative, the short way round. \`sprite.rotationToFace(target)\` is the absolute rotation that would face it, ready to assign to \`.rotation\`.

In the example the purple ball is pushed away from your cursor with \`repelFrom\`, and drag slows it down again. The red arrow snaps to face the gold dot with \`rotationToFace\`. The blue arrow turns a tenth of the way each frame with \`angleToFace\`, so it trails behind, and the text prints how many degrees it still has to turn.`,
      code: `let pusher, snapper, easer, dot;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;

  dot = new Sprite(200, 120, 16);
  dot.color = 'gold';
  dot.collider = 'none';

  pusher = new Sprite(200, 300, 20);
  pusher.color = 'orchid';
  pusher.drag = 2;

  snapper = new Sprite(60, 200, 50, 16);
  snapper.color = 'tomato';
  snapper.collider = 'none';

  easer = new Sprite(340, 200, 50, 16);
  easer.color = 'deepskyblue';
  easer.collider = 'none';
}

function update() {
  // the gold dot circles around the middle
  dot.x = 200 + Math.cos(frameCount / 40) * 120;
  dot.y = 200 + Math.sin(frameCount / 40) * 120;

  // the purple one is pushed away from the cursor by physics
  pusher.repelFrom(mouse, 10);
  if (pusher.x < 0 || pusher.x > 400 || pusher.y < 0 || pusher.y > 400) {
    pusher.x = 200;
    pusher.y = 300;
    pusher.vel.x = 0;
    pusher.vel.y = 0;
  }

  // the red arrow snaps to face the dot
  snapper.rotation = snapper.rotationToFace(dot);

  // the blue arrow turns a tenth of the turn it still needs, every frame
  easer.rotation += easer.angleToFace(dot) * 0.1;
}

function draw() {
  background('#222');
}

function drawTop() {
  fill('white');
  textSize(13);
  text('move the mouse close to the purple ball', 14, 22);
  text('blue arrow still has to turn: ' + easer.angleToFace(dot).toFixed(0), 14, 42);
}`,
    },
    {
      id: 'angular-velocity',
      title: "Angular velocity",
      body: `\`sprite.angularVelocity\` is the rotation speed in degrees per frame. Positive spins clockwise, negative spins counter-clockwise.

You can read it to see how fast a sprite is spinning, or write it to give a sprite a spin kick — like a pendulum that gets pushed on a mouse click. The value is in degrees per frame, just as vel is in pixels per frame.`,
      code: `let rod, anchor;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 10;

  anchor = new Sprite(200, 80, 12, 12, 'static');
  rod = new Sprite(200, 180, 12, 160);
  rod.color = 'khaki';

  new HingeJoint(anchor, rod);
}

function update() {
  if (mouse.presses()) {
    rod.angularVelocity = 6;
  }
}

function draw() {
  background('#222');
}`,
    },
    {
      id: 'rotate-to',
      title: "rotateTo",
      body: `\`sprite.rotateTo(angle, speed)\` turns a sprite toward angle, in degrees, using the shorter direction. Pass speed to cap how many degrees it turns per call — call it every \`update()\` frame and it eases into the target angle instead of snapping. Leave speed out and it snaps immediately, same as setting \`.rotation\` directly.

It returns a Promise, so await \`sprite.rotateTo(90)\` works if you like that style — but the rotation itself already happened by the time you'd await it, so most lesson code just calls it and moves on.`,
      code: `let turret;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;
  turret = new Sprite(200, 200, 60, 16);
  turret.color = 'slategray';
}

function update() {
  const dx = mouseX - turret.x, dy = mouseY - turret.y;
  const angleToMouse = Math.atan2(dy, dx) * 180 / Math.PI;
  turret.rotateTo(angleToMouse, 4); // turns at most 4°/frame toward the mouse
}

function draw() {
  background('#222');
}`,
    },
    {
      id: 'tween',
      title: "tween: glide to a new value",
      body: `\`sprite.tween(property, seconds, target, type, loops)\` makes a property glide from the value it has now to a new one, so you do not have to write the maths in \`update()\`. The order is easy to remember if you read it out loud: \`player.tween('x', 1.5, 400, 'easeInOut', 3)\` means "tween x, over 1.5 seconds, to 400, easing in and out, 3 trips".

The property goes in quotes: 'x', 'y', 'rotation', 'scale' (both ways at once), 'opacity', 'w' (width) or 'h' (height). The last two are optional: \`sprite.tween('x', 2, 300)\` is a two second slide to x = 300.

\`type\` says how the glide feels. 'linear' (the one you get if you leave it out) is the same speed all the way. 'easeIn' starts slowly and speeds up, 'easeOut' starts fast and slows down, 'easeInOut' does both, and 'bounce' lands on the target and bounces a few times before it settles.

\`loops\` counts trips. Each trip takes the number of seconds you gave. 1 (the default) goes there and stays. 2 goes there and back. 3 goes there, back and there again, and so on, turning round each time like a yoyo. An odd number ends on the target, an even number back at the start. 0 (or \`Infinity\`) never stops: a guard that paces up and down for ever is \`guard.tween('x', 2, 300, 'easeInOut', 0)\`.

A sprite can have one tween on each property at the same time (move and spin and fade together). Starting a new tween on a property that is already tweening replaces the old one. If you write the very same \`tween()\` line over and over, for example inside \`update()\`, it does nothing the second time, so it does not start over every frame. \`sprite.tweening('x')\` tells you if x is still gliding (with no property it asks about all of them), and \`sprite.stopTween('x')\` stops it where it is (with no property it stops them all).

\`tween()\` also gives back a promise: it says true when the glide reached its end and false when it was stopped or replaced. You can ignore it, or use it as \`await sprite.tween('x', 1, 300)\` inside an async function to do something afterwards.

Time is counted in game frames (60 a second), so a tween freezes with the sketch and stops if the sprite is removed. A tween of x, y or rotation places the sprite, it does not push it: a falling sprite whose x is tweened keeps falling, and when the tween ends gravity takes over normally. A platform with 'static' physics can be tweened too; things resting on it fall if it slides away from under them. A dynamic sprite that is tweened into a wall is pushed back out by the physics rather than going through.`,
      code: `let ball, box, star;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;

  ball = new Sprite(60, 80, 40);
  ball.color = 'tomato';
  ball.collider = 'none';
  ball.tween('x', 1.5, 340, 'easeInOut', 0);

  box = new Sprite(200, 200, 60, 60);
  box.color = 'deepskyblue';
  box.collider = 'none';
  box.tween('rotation', 2, 180, 'easeInOut', 0);
  box.tween('scale', 2, 1.6, 'easeInOut', 0);

  star = new Sprite(200, 320, 50, 50);
  star.color = 'gold';
  star.collider = 'none';
  star.tween('opacity', 1, 0.15, 'linear', 0);
  star.tween('y', 1, 260, 'bounce', 2);
}

function update() {
  if (mouse.presses()) {
    ball.stopTween('x');
  }
}

function draw() {
  background('#222');
}

function drawTop() {
  fill('white');
  textSize(13);
  text('click to stop the ball', 14, 62);
  text('ball tweening x: ' + ball.tweening('x'), 14, 22);
  text('star tweening y: ' + star.tweening('y'), 14, 42);
}`,
    },
    {
      id: 'removing',
      title: "Removing and cleaning up sprites",
      body: `\`sprite.delete()\` removes a sprite from the world. After deleting, it stops drawing, stops updating, and its physics body is gone. It also removes itself from every group it belongs to, including \`allSprites\`, the group every sprite is in. There is no undo — if you only want to hide a sprite, set \`.visible = false\` instead.

Watch out for \`group.remove(sprite)\`: it only takes the sprite out of that group. \`coins.remove(c)\` leaves the coin on screen, still drawing and still bumping into things, and the console says so the first time. To get rid of a coin, call it on the coin itself: \`c.delete()\` (\`c.remove()\` is the same).

When you delete sprites while looping through a \`Group\`, iterate a copy with [...group]. Otherwise the array shrinks under your feet and you'll skip items.

Two read-only helpers describe a sprite's place in the game. \`sprite.removed\` is \`true\` once the sprite has been deleted, so code that still holds on to it can check before using it. \`sprite.groups\` is a list of every group the sprite is in (\`allSprites\` is always one of them). It is a copy, so changing it does nothing to the sprite. The example prints both: groups for the newest bullet, and removed for the first bullet.`,
      code: `let bullets, newest, oldest;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;
  bullets = new Group();
  bullets.color = 'gold';
  bullets.diameter = 10;
  bullets.collider = 'none';
}

function update() {
  if (frameCount % 10 === 0) {
    const b = new bullets.Sprite(20, 200);
    b.vel.x = 4;
    if (oldest === undefined) {
      oldest = b;
    }
    newest = b;
  }
  for (const b of [...bullets]) {
    if (b.x > 400) {
      b.delete();
    }
  }
}

function draw() {
  background('#222');
  fill('white');
  textSize(14);
  text('Live bullets: ' + bullets.length, 14, 24);
  if (newest !== undefined) {
    text('newest is in ' + newest.groups.length + ' groups', 14, 44);
  }
  if (oldest !== undefined) {
    text('first bullet removed: ' + oldest.removed, 14, 64);
  }
}`,
    },
    {
      id: 'sprite-switches',
      title: "Sprite switches: screenSpace, visualOnly, autoUpdate",
      body: `Some sprite settings are on/off switches for how a sprite takes part in the game.

\`sprite.screenSpace = true\` pins a sprite to the screen instead of the world. It ignores the camera and draws after everything else, which is what you want for a score badge or a health bar. \`sprite.canvasPos\` is the sprite's position in screen pixels with the camera taken out, so you can see where it really is on the canvas. It is read-only. For a sprite that is not pinned, \`canvasPos\` changes whenever the camera moves.

\`sprite.visualOnly = true\` leaves the sprite drawn but takes it out of the physics. Nothing bumps into it, and gravity does not pull it. Set it back to \`false\` and it returns to the simulation. It is the same switch as \`sprite.physicsEnabled\` read the other way round: \`visualOnly\` = \`true\` means \`physicsEnabled\` = \`false\`.

\`sprite.autoUpdate = false\` stops that sprite's own \`update()\` function from running each frame. The sprite still draws and still moves with whatever speed it has.

In the example the camera follows the red worker, so the world scrolls past while the gold badge stays in its corner. The text prints the purple ghost's \`canvasPos\`, which changes as the camera moves. Press the mouse to flip \`visualOnly\` on the ghost and \`autoUpdate\` on the worker, and read the labels.`,
      code: `let badge, ghost, worker;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 10;

  badge = new Sprite(340, 30, 80, 30, 'static');
  badge.color = 'gold';
  badge.screenSpace = true;

  new Sprite(300, 390, 800, 20, 'static');
  for (let x = 0; x <= 800; x += 100) {
    const post = new Sprite(x, 350, 8, 40, 'static');
    post.color = 'gray';
  }

  ghost = new Sprite(250, 100, 40, 40);
  ghost.color = 'orchid';
  ghost.visualOnly = true;

  worker = new Sprite(300, 200, 30, 30, 'kinematic');
  worker.color = 'tomato';
  worker.vel.x = 1.5;
  worker.update = function () {
    this.rotation += 5;
  };
}

function update() {
  if (mouse.presses()) {
    ghost.visualOnly = !ghost.visualOnly;
    worker.autoUpdate = !worker.autoUpdate;
  }
  if (worker.x > 450 || worker.x < 150) {
    worker.vel.x = -worker.vel.x;
  }
  camera.x = worker.x; // the world scrolls, the badge does not
}

function draw() {
  background('#222');
}

function drawTop() {
  fill('white');
  textSize(13);
  text('ghost.visualOnly: ' + ghost.visualOnly, 14, 22);
  text('worker.autoUpdate: ' + worker.autoUpdate, 14, 42);
  text('ghost canvasPos: ' + ghost.canvasPos.x.toFixed(0) + ', ' + ghost.canvasPos.y.toFixed(0), 14, 62);
  text('click to flip the switches', 14, 382);
}`,
    },
  ],
};
