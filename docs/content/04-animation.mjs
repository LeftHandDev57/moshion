// moSHion docs: Art & animation. Built into docs/data/moshion-docs.js by scripts/build-docs.mjs.
// A page's id is its permanent address (#animation/<id>); never rename one, add a new page instead.

export default {
  slug: 'animation',
  title: "Art & animation",
  pages: [
    {
      id: 'images-emoji',
      title: "Images and emoji on sprites",
      body: `\`sprite.image = 'player.png'\` loads an image from a URL and draws it in place of the default colored shape. The image stretches to fill the sprite's width and height.

If the string has no dot in it, moSHion treats it as an emoji: \`sprite.image = '🧍'\` draws that emoji character centered on the sprite at the sprite's height as the font size. This is a quick way to get a visible character without loading assets.

Assigning \`sprite.image\` clears the active texture. Assigning a texture clears \`sprite.image\`.`,
      code: `let player;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;

  player = new Sprite(200, 200, 64, 64);
  player.collider = 'none';
  player.image = '🦄';
}

function update() {
  if (kb.pressing('left')) {
    player.x -= 3;
  } else if (kb.pressing('right')) {
    player.x += 3;
  }
}

function draw() {
  background('#222');
}`,
    },
    {
      id: 'image-files',
      title: "Image files on sprites",
      body: `\`sprite.image = 'assets/star.webp'\` gives a sprite a picture from a file path, resolved against the runner's own URL — so a path like assets/star.webp finds the file in this repo's assets/ folder no matter which page hosts the preview.

A string with no dot in it is not a path but an emoji placeholder: \`sprite.image = '🦄'\` draws the character itself, sized to the sprite, no file needed. The two forms are mutually exclusive — setting one clears the other.

Reading \`sprite.image\` gives back what you set. Setting it clears any active texture.

To animate a horizontal strip of frames, save it as a named texture with \`saveTexture(name, dataUrl, { frames: frameCount })\`. Then assign the name to \`sprite.texture\`.

Images stretch to the sprite's w/h, whatever their natural pixel size. Pixel art scales up and stays crisp only if the browser is told not to smooth it; this engine smooths, so prefer art at (or near) the size you will display it — assets/star.webp at 270x264 on a 40x40 sprite will look soft rather than blocky.`,
      code: `let player, stars;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;

  player = new Sprite(200, 300, 48, 48);
  player.collider = 'none';
  player.image = 'assets/star.webp';

  stars = new Group();
  for (let i = 0; i < 5; i++) {
    const c = new stars.Sprite(60 + i * 70, 120, 32, 32);
    c.collider = 'none';
    c.image = 'assets/star.webp';
  }
}

function update() {
  if (kb.pressing('left')) {
    player.x -= 3;
  } else if (kb.pressing('right')) {
    player.x += 3;
  }

  for (let i = stars.length - 1; i >= 0; i--) {
    if (player.overlaps(stars[i])) {
      stars[i].remove();
    }
  }
}

function draw() {
  background('#222');
}`,
    },
    {
      id: 'textures',
      title: "Textures: named pixel art",
      body: `\`sprite.texture = 'coin'\` picks art by NAME instead of by URL. moSHion ships a catalog of pixel-art textures (the next page lists every name), so you can give a sprite a picture without finding, hosting, or spelling a file path.

Call \`textureNames()\` to print the list from inside a sketch, and \`hasTexture('coin')\` to check one name. A name that does not exist warns in the console and suggests near matches rather than failing silently, so a typo tells you what it was.

Names ending in Walk, Fly, Swim or Crawl are animated sprite sheets, and so are runner (a 6-frame run cycle) and runnerJump. Assigning one starts the animation. To switch between standing and walking, set the name for what the player is doing, every frame if you like: \`player.texture = 'playerWalk'\` while it moves, and \`player.texture = 'player'\` when it stops. The walk keeps playing, because setting the name a sprite already shows changes nothing (more on that below).

Reading \`sprite.texture\` gives back the texture itself. Read \`sprite.texture.name\` to check which texture is showing. An animated texture is controlled through the same name: \`sprite.texture.frameDelay\` is the speed (game frames per picture, lower is faster), \`sprite.texture.frame\` is the picture showing now, \`sprite.texture.play(1)\` plays it once and stops on the last picture (\`sprite.texture.play(3)\` plays it three times), \`sprite.texture.finished\` turns \`true\` when it has ended, and \`sprite.texture.frameCount\` says how many pictures it has. A sprite with no texture reads back \`null\`. Assigning a texture clears \`sprite.image\`.

Setting the texture a sprite already shows does nothing, so \`door.texture = 'openDoor'\` inside \`update()\` keeps the animation playing instead of starting it over every frame. Setting a different name starts that one at its first picture. To play the same one again from the start, call \`sprite.texture.play(1)\` once it has finished, or set \`sprite.texture.frame = 0\` at any time. A group takes it too: \`coins.texture = 'coin'\` dresses every coin that exists and every one you spawn later.

Textures draw with smoothing turned off, so a 21x21 texture stretched across a 50x50 sprite stays blocky instead of blurring. A plain \`.image\` still smooths. Textures are square, so give the sprite a roughly square shape; a very tall or wide sprite stretches the picture.

In code, \`saveTexture('myGuy', dataUrl)\` stores a data: URL under a name, and from then on \`sprite.texture = 'myGuy'\` finds it. A saved name beats a built-in one, so saving 'coin' replaces the built-in coin. Pass \`{ frames: 4 }\` as a third argument and the picture is read as a horizontal strip of 4 frames, which \`sprite.texture = 'myGuy'\` then plays. \`deleteTexture('myGuy')\` forgets it. Keep saved art small: each saved picture can be up to 64 KB, and the page running the game sets how much they may take up together.

Most of the built-in art is Kenney's "Platformer Art: Pixel Redux" pack, released under CC0 — public domain, free for classroom and commercial use alike. runner and runnerJump are original to moSHion.`,
      code: `let player, coins;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;

  player = new Sprite(200, 300, 48, 48);
  player.collider = 'none';
  player.texture = 'playerWalk'; // an animated sprite sheet

  coins = new Group();
  coins.texture = 'coin';
  for (let i = 0; i < 5; i++) {
    const c = new coins.Sprite(60 + i * 70, 120, 32, 32);
    c.collider = 'none';
  }

  console.log('textures available:', textureNames().length);
}

function update() {
  if (kb.pressing('left')) {
    player.x -= 3;
  } else if (kb.pressing('right')) {
    player.x += 3;
  }

  for (let i = coins.length - 1; i >= 0; i--) {
    if (player.overlaps(coins[i])) {
      coins[i].remove();
    }
  }
}

function draw() {
  background('#222');
}`,
    },
    {
      id: 'texture-fit',
      title: "textureFit: fitting a picture to its sprite",
      body: `By default a picture is squeezed into the sprite: whatever shape the picture has, it is stretched to the sprite's width and height. A square 200 by 200 picture on a long, thin sprite comes out long and thin too.

\`sprite.textureFit\` chooses what happens instead. It works for a texture, an \`image\` and an animated texture, and it only changes how the picture is drawn: the sprite's size, its hitbox and the sharp pixels of a pixel-art picture stay as they were.

'stretch' is the default: the picture is squeezed to the sprite's width and height. 'cover' keeps the picture's own shape and fills the whole sprite with it, centred; whatever sticks out past the sprite is cropped away, so nothing is left empty. 'contain' keeps the shape and shows all of the picture, as large as it fits and centred; where the picture and the sprite are different shapes there is an empty strip left over, and you can see through it.

Pick 'cover' for a background or a wall that must be covered edge to edge, and 'contain' when none of the picture may be cut off. On a group, \`textureFit\` is a default like \`texture\` is: it reaches the sprites that are in the group and the ones made later. Any other word is an error that lists the three.

In the example a banner 40 pixels wide and 20 tall (a gold circle, a red top and bottom, a blue left end and a green right end) is put on three square sprites. On the left it is stretched, in the middle it is covered (the blue and green ends are cropped away) and on the right it is contained (the whole banner, with grey above and below).`,
      code: `function setup() {
  new Canvas(500, 220);
  world.gravity.y = 0;
  saveTexture('banner', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAYAAAD/Rn+7AAAAU0lEQVR42mOQS3n2Hxnf0dAYUCy3JQAFMww5B/46oTGgeNSBIDDoHIgPDLgDiQED5kBSwKgDh5wDyQGjITjqwBFXDg6JmmRI1MV0bc2MtqhJdCAA7LrL3JbfB90AAAAASUVORK5CYII=');

  const modes = ['stretch', 'cover', 'contain'];
  for (let i = 0; i < 3; i++) {
    const back = new Sprite(90 + i * 160, 100, 130, 130);
    back.collider = 'none';
    back.color = 'dimgray';
    back.layer = -1;

    const s = new Sprite(90 + i * 160, 100, 130, 130);
    s.collider = 'none';
    s.texture = 'banner';
    s.textureFit = modes[i];
  }
}

function draw() {
  background('#222');
}

function drawTop() {
  fill('white');
  textSize(14);
  text('stretch', 55, 190);
  text('cover', 222, 190);
  text('contain', 370, 190);
}`,
    },
    {
      id: 'tint',
      title: "tint: colouring a sprite's picture",
      body: `\`sprite.tint\` multiplies a colour over a sprite's picture, the way a coloured piece of glass would: \`coin.tint = 'lightblue'\`. It works on a texture, an image, an animation and a plain coloured sprite. Only the sprite's own pixels change; the see-through parts of the picture stay see-through, so a round coin does not turn into a blue square.

Multiplying means the tint can only take colour away. A pale tint such as 'lightblue' or 'pink' keeps the detail and gives the picture a wash of that colour. A strong tint is much darker: 'blue' keeps only the blue part of every pixel, so most pictures go very dark. For a weaker effect give the colour an alpha, which is how strong it is from 0 to 1: \`'rgba(0, 0, 255, 0.4)'\` is a blue tint at 40 percent.

\`sprite.tint = null\` puts the picture back as it was, and that is the default. On a group, \`tint\` is a default like \`texture\`: it reaches the sprites in the group and the ones made later. A tint that is not a colour in quotes is an error. A sprite more than about 2000 pixels across is drawn without its tint, so a world-wide floor does not slow the game. (To change the whole canvas, including the background, see \`filter()\` in the Canvas section.)

In the example the same coin is drawn four times: untinted, with a pale blue tint, with a 'rgba' red at half strength, and with a strong 'blue'.`,
      code: `function setup() {
  new Canvas(500, 220);
  world.gravity.y = 0;
  const tints = [null, 'lightblue', 'rgba(255, 0, 0, 0.5)', 'blue'];
  for (let i = 0; i < 4; i++) {
    const s = new Sprite(70 + i * 120, 100, 80, 80);
    s.collider = 'none';
    s.texture = 'coin';
    s.tint = tints[i];
  }
}

function draw() {
  background('#eee');
}

function drawTop() {
  fill('#222');
  textSize(13);
  text('none', 55, 170);
  text('lightblue', 150, 170);
  text('red, half strength', 218, 170);
  text('blue', 415, 170);
}`,
    },
    {
      id: 'sprite-filter',
      title: 'filter(): change one sprite',
      body: `\`sprite.filter(GRAY)\` takes the colour out of one sprite. Set it once, for example in \`setup()\`, and the filter stays on as the sprite moves or its animation plays. Call it again to switch modes, or call \`sprite.filter(null)\` to clear it.

Use \`GRAY\` for grey, \`INVERT\` for opposite colours, \`THRESHOLD\` for black and white, \`POSTERIZE\` for fewer colour levels or \`BLUR\` for a soft edge. The amounts work as they do in the Canvas section: \`sprite.filter(THRESHOLD, 0.3)\` sets the cutoff (0 to 1, default 0.5), \`sprite.filter(POSTERIZE, 3)\` sets the number of levels (2 to 255, default 4), and \`sprite.filter(BLUR, 6)\` softens by that many pixels (0 to 100, default 3).

The filter changes the sprite's picture or coloured shape after tint. Its label stays sharp and its hitbox stays the same. The filter is copied by \`clone()\` and works with built-in and saved textures, images, animations and patterns. If you replace the sprite's own \`draw\` function, that function takes over drawing. For a giant sprite or an image from a website that won't let the browser read its pixels, the sprite is drawn without the filter.

In the example the coin on the left stays gold. Press space to change the filter on the coin on the right.`,
      code: `const modes = [GRAY, INVERT, THRESHOLD, POSTERIZE, BLUR, null];
const names = ['Grey', 'Invert', 'Threshold', 'Posterize', 'Blur', 'Original'];
let choice = 0;
let coin;

function setup() {
  new Canvas(360, 200);
  const original = new Sprite(95, 92, 100, 100, 'none');
  original.texture = 'coin';
  coin = new Sprite(265, 92, 100, 100, 'none');
  coin.texture = 'coin';
  coin.filter(modes[choice]);
}

function update() {
  if (kb.presses('space')) {
    choice = (choice + 1) % modes.length;
    coin.filter(modes[choice]);
  }
}

function draw() {
  background('#18304a');
}

function drawTop() {
  fill('white');
  textAlign(CENTER);
  text('Original', 95, 170);
  text(names[choice], 265, 170);
}`,
    },
    {
      id: 'texture-catalog',
      title: "Every texture name",
      body: `moSHion ships 126 pixel-art textures. Every name below works the same way: \`sprite.texture = 'coin'\`, \`sprite.texture = 'slime'\`.

94 are stills; 32 are animated sprite sheets that simply play when you assign the name (see below). The terrain, things, battle, numbers and candy groups are newer: ground to build levels from, flags and switches, swords and shields, the digits 0-9 for a score or a die, and candy.

The names, by group —

characters: player, playerBeige, playerBeigeJump, playerBeigeWalk, playerBlue, playerBlueJump, playerBlueWalk, playerJump, playerPink, playerPinkJump, playerPinkWalk, playerWalk, playerYellow, playerYellowJump, playerYellowWalk, runner, runnerJump

pickups: coin, coinBronze, coinBronzeSpin, coinSilver, coinSilverSpin, coinSpin, gem, gemGreen, gemGreenSparkle, gemOrange, gemOrangeSparkle, gemSparkle, gemYellow, gemYellowSparkle, heart, heartBlink, heartHalf, heartLose, key, keyBlue, keyGreen, keyOrange, star, starTwinkle

blocks: block, bomb, cactus, crate, crateX, door, exitSign, mushroom, mushroomBrown, torch, torchFlicker

creatures: bat, batFly, bee, beeFly, bird, fish, fishPink, fishSwim, frog, ghost, ladybug, ladybugWalk, monster, slime, slimeBlue, snail, snailCrawl, worm

terrain: brick, brickTan, bush, grass, ice, lava, lavaDeep, rock, sand, snow, spikes, stone, tree, water, waterDeep

things: apple, flag, flagBlue, flagBlueWave, flagGreen, flagGreenWave, flagRed, flagRedWave, flagWave, lever, lock, lockGreen, sign, signArrow, spring

battle: blaster, boom, burst, burstBlue, burstGreen, burstOrange, shield, shieldGold, shieldSilver, sword, swordGold

numbers: num0, num1, num2, num3, num4, num5, num6, num7, num8, num9

candy: candyGreen, candyOrange, candyYellow, swirl, swirlMint

Animated ones to try: coinSpin (and coinSilverSpin, coinBronzeSpin), starTwinkle, gemSparkle (and gemGreenSparkle, gemYellowSparkle, gemOrangeSparkle), heartBlink, playerJump (one per player colour, like playerBlueJump), flagWave (one per flag colour), torchFlicker and boom.

Every animation loops unless you call \`sprite.texture.play(1)\`, which plays it once and stops on the last picture. Two are made to play once: heartLose (a heart flashes, then shows half) and boom (an explosion that grows and fades). Play them once, then change the picture or remove the sprite when \`sprite.texture.finished\` turns \`true\`: \`heart.texture.play(1)\` when the heart is hit, then \`if (heart.texture.finished) { heart.texture = 'heartHalf'; }\` in \`update()\`. The same works for boom with \`blast.remove()\`.

The example below puts a few names on sprites in a row, and writes each name under its picture with \`text()\`. It also asks \`hasTexture(name)\` whether a name exists.`,
      code: `let names = ['coin', 'gem', 'heart', 'slime', 'coinSpin', 'torchFlicker'];

function setup() {
  new Canvas(400, 200);
  world.gravity.y = 0;

  for (let i = 0; i < names.length; i++) {
    const s = new Sprite(40 + i * 64, 90, 44, 44);
    s.collider = 'none';
    s.texture = names[i]; // pick the picture by its name
  }
}

function draw() {
  background('#222');
}

function drawTop() {
  fill('white');
  textSize(9);
  for (let i = 0; i < names.length; i++) {
    text(names[i], 18 + i * 64, 140);
  }
  textSize(13);
  text('hasTexture("coin"): ' + hasTexture('coin'), 14, 24);
  text('hasTexture("nope"): ' + hasTexture('nope'), 14, 44);
}`,
    },
    {
      id: 'patterns',
      title: "Patterns: ground that repeats",
      body: `A picture on a big sprite stretches. A floor 400 pixels wide made from one small tile picture comes out smeared. \`sprite.pattern\` repeats the picture at its real size instead, starting from the sprite's top-left corner, so the floor looks like many tiles side by side.

moSHion ships two 16 by 16 tiles for this: 'assets/ground_tile.png' and 'assets/grass_tile.png'. \`sprite.pattern\` also takes any other picture path, or a canvas you drew on yourself in code.

A group takes a pattern too: \`platforms.pattern = 'assets/grass_tile.png'\` covers every platform, each one repeating from its own top-left corner. If the picture fails to load, the sprite keeps its plain color instead of disappearing.

If a sprite has an \`.image\`, a \`.texture\` or an animation as well, that draws instead of the pattern. Use pattern for surfaces like floors and walls, and texture or image for characters and objects.`,
      code: `let ground, ledge;

function setup() {
  new Canvas(400, 300);
  world.gravity.y = 10;

  ground = new Sprite(200, 276, 400, 48, 'static');
  ground.pattern = 'assets/ground_tile.png';

  ledge = new Sprite(280, 170, 160, 16, 'static');
  ledge.pattern = 'assets/grass_tile.png';

  new Sprite(200, 20, 30, 30);
}

function draw() {
  background('#222');
}`,
    },
    {
      id: 'add-ani',
      title: "Switching and controlling animations",
      body: `Assign a texture name to choose what the sprite shows. In the example, \`bat.texture = 'batFly'\` plays the flying animation when you hold the right arrow. Releasing the key sets \`bat.texture = 'bat'\` to show the resting pose. Both names come from the built-in texture catalog.

A different name starts at frame \`0\`. Assigning the same name again keeps the current frame and playback settings, so you can choose the texture in \`update()\` on every game frame.

Set \`sprite.texture.frameDelay\` to choose how many game frames each picture holds. The default is 4. A texture with individual frame lengths uses \`sprite.texture.frameDelays\` for its timing. Set playback options after you select the texture they apply to.

An animation loops forever until you say otherwise. To play it a set number of times, call \`play()\` with that number. It starts from the first frame, plays that many times and holds the last frame.

\`sprite.texture.play(1)\` plays once.
\`sprite.texture.play(3)\` plays three times.
\`sprite.texture.finished\` is \`true\` once it has ended.

\`finished\` turns \`true\` only after the last frame has shown for its whole hold, so \`if (sprite.texture.finished) { sprite.texture = 'bat'; }\` does not cut the last picture short. It is never \`true\` while an animation loops forever.

Calling \`sprite.texture.play(3)\` again while it is still playing does nothing, so it is safe inside \`update()\`. Once it has finished, the same call plays it again from the start.

Use \`sprite.texture.pause()\` to freeze the current frame and \`sprite.texture.play()\` to carry on. \`play()\` with no number also plays a finished animation again. Read \`sprite.texture.paused\` to check whether playback is paused.

Set \`sprite.texture.frame = 2\` to jump to the third picture or set \`sprite.texture.frame = -1\` for the last picture. Each jump starts that picture at the beginning of its hold. Set \`sprite.texture.tick\` afterward to skip ahead within that hold. For example, setting \`sprite.texture.frame = 1\` and then \`sprite.texture.tick = 1\` starts on the second game frame of the second picture.`,
      code: `let bat;

function setup() {
  new Canvas(400, 400);
  bat = new Sprite(200, 200, 80, 80);
  bat.collider = 'none';
  bat.texture = 'bat';
}

function update() {
  if (kb.pressing('right')) {
    bat.texture = 'batFly';
    bat.texture.frameDelay = 3;
    bat.x += 2;
    if (bat.x > 440) {
      bat.x = -40;
    }
  } else {
    bat.texture = 'bat';
  }
}

function draw() {
  background('#222');
}`,
    },
    {
      id: 'play-once',
      title: "Playing an animation once from a key press",
      body: `Press Space to spin the coin once, or 3 to spin it three times. When the spin ends, the coin goes back to its resting picture.

To start the spin, assign \`coin.texture = 'coinSpin'\`, then call \`coin.texture.play(1)\` (or \`coin.texture.play(3)\`). \`kb.presses(' ')\` is \`true\` for just one game frame, and that is all \`play()\` needs: the spin carries on by itself until it has played that many times.

\`coin.texture.finished\` turns \`true\` when the spin is over, after its last picture has shown for its whole hold. Check the name too, so the code reads as "when the spin has finished". Then set \`coin.texture = 'coin'\` to go back to rest.`,
      code: `let coin;

function setup() {
  new Canvas(400, 200);
  coin = new Sprite(200, 100, 64, 64);
  coin.collider = 'none';
  coin.texture = 'coin';
}

function update() {
  if (kb.presses(' ')) {
    coin.texture = 'coinSpin';
    coin.texture.play(1);
  } else if (kb.presses('3')) {
    coin.texture = 'coinSpin';
    coin.texture.play(3);
  }

  if (coin.texture.name === 'coinSpin' && coin.texture.finished) {
    coin.texture = 'coin';
  }
}

function draw() {
  background('#222');
}`,
    },
    {
      id: 'procedural',
      title: "Procedural animation",
      body: `Not every animation needs a sprite sheet. The global \`frameCount\` increments every frame — combining it with \`Math.sin\`, \`Math.cos\`, and the modulo operator is enough for bobbing, spinning, pulsing, and color cycling.

\`Math.sin(frameCount / period)\` oscillates between -1 and 1. Multiply by an amplitude and add a baseline to shift it into the range you want.

Modulo (\`frameCount % n\`) cycles through integers 0..n-1 each n frames — great for flashing effects or phase changes.`,
      code: `let orb;

function setup() {
  new Canvas(400, 400);
  world.gravity.y = 0;
  orb = new Sprite(200, 200, 50);
  orb.collider = 'none';
}

function update() {
  orb.x = 200 + 120 * Math.cos(frameCount / 40);
  orb.y = 200 + 60 * Math.sin(frameCount / 20);
  orb.rotation = frameCount * 3;
  orb.scale.x = 1 + 0.25 * Math.sin(frameCount / 15);
  orb.scale.y = orb.scale.x;
  if (frameCount % 60 < 30) {
    orb.color = 'cyan';
  } else {
    orb.color = 'magenta';
  }
}

function draw() {
  background('#222');
}`,
    },
    {
      id: 'animation-objects',
      title: "Reading a sprite’s texture",
      body: `Reading \`sprite.texture\` gives you the texture object. Still and animated textures both have \`name\`, \`frame\`, \`frameCount\`, \`frameDelay\`, \`loop\` and \`finished\`. A still texture has \`frameCount\` 1, and its \`finished\` is always \`true\` because it has nothing to play. A sprite without a texture reads back \`null\`.

\`sprite.texture.frameDelays\` is an optional list with one number per frame, saying how many game frames to hold that frame for. It is \`null\` when every frame lasts \`frameDelay\` frames.

\`sprite.texture.spriteSheet\` is the loaded picture the frames are cut from. Printing a texture shows its name, so \`text('using ' + sprite.texture)\` displays using coin when the sprite shows the coin texture.

On an animated texture, \`sprite.texture.tick\` counts the game frames that the current picture has been showing. Call \`sprite.texture.pause()\` to freeze it and \`sprite.texture.play()\` to continue. Read \`sprite.texture.paused\` to see whether it is frozen.

In the example, press space to pause or play the spinning coin and watch \`tick\` stop counting. The numbers under it are read straight from the texture. \`loop\` reads \`true\` because the coin loops forever, so \`finished\` stays \`false\`. A built-in animation has no \`frameDelays\` list, so that line reads \`null\`.`,
      code: `let coin, still;

function setup() {
  new Canvas(400, 300);
  world.gravity.y = 0;

  coin = new Sprite(130, 90, 64, 64);
  coin.collider = 'none';
  coin.texture = 'coinSpin'; // several pictures

  still = new Sprite(270, 90, 64, 64);
  still.collider = 'none';
  still.texture = 'coin'; // one picture
}

function update() {
  if (kb.presses(' ')) {
    if (coin.texture.paused) {
      coin.texture.play();
    } else {
      coin.texture.pause();
    }
  }
}

function draw() {
  background('#222');
}

function drawTop() {
  fill('white');
  textSize(13);
  text('using ' + coin.texture.toString(), 14, 170);
  text('name: ' + coin.texture.name, 14, 190);
  text('frame ' + coin.texture.frame + ' of ' + coin.texture.frameCount, 14, 210);
  text('tick: ' + coin.texture.tick, 14, 230);
  text('paused: ' + coin.texture.paused, 14, 250);
  text('frameDelays: ' + coin.texture.frameDelays, 14, 270);
  text('sheet width: ' + coin.texture.spriteSheet.width, 200, 190);
  text('still: ' + still.texture.name, 200, 210);
  text('loop: ' + coin.texture.loop, 200, 230);
  text('finished: ' + coin.texture.finished, 200, 250);
  fill('#888');
  text('space = pause / play', 200, 270);
}`,
    },
  ],
};
