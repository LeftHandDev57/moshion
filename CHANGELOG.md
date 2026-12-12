# Changelog

moSHion follows [semantic versioning](https://semver.org/). Releases are git
tags (`v0.1.0`) with a GitHub Release. The public site
(<https://moshion.lefthanddev.com/>) deploys from `main`, so it can be ahead of
the latest tag.

## Unreleased

- **Games keep their speed in Low Power Mode** (shCode #193). A phone or a Chromebook on battery saver slows the screen to about 30 updates a
  second, and the loop ran one game frame per update, so every game ran at half speed. The loop now runs the frames that came due (at most 3 a
  tick) and paints once, but only when the computer has time to spare: the extra frames must fit in 60% of the time the tick gave, by what a
  frame has been costing. A slow computer still slows down rather than running ahead, a tab that comes back after seconds away runs one
  frame (not a burst), `noLoop()` stops the frames still due, and 60 Hz and 144 Hz screens are exactly as before. `frameRate()` reads the
  game's rate (about 60), not the screen's.

- **`sprite.scale` now scales the collider too** (shCode #189), as p5play's does.
  `sprite.scale = 3` on a 40 x 40 sprite is drawn AND hit like 120 x 120, in the
  physics, `overlaps()`, the mouse tests, a texture's hitbox and the `debug`
  outline; `.w` and `.h` still read 40. A negative scale only mirrors (the
  collider keeps its size), a circle takes the larger axis, and a scale of 0 (a hidden
  sprite) shrinks the collider to the same 0.01 the setter clamps to. `clone()`, group scales, `scaleBy()` and the
  `'scale'` tween follow; a corner `origin` stays put while the scale changes.
  **Behaviour change:** a sketch that used scale as a pure visual effect
  (a pulsing sprite, a squash) now has a collider that pulses with it.
- **A texture's hitbox may be up to 128 x 128** (shCode #191; it was 64 x 64), in `saveTexture(name, url, { hitbox })`.
  The game makes one physics shape per rectangle of solid squares, and a hitbox of more than 2048 rectangles (the most a
  64 x 64 mask could ever make, a checkerboard) is ignored with a note in the console, so a picture shared in a class
  cannot slow every game that uses it.
  **A hitbox with many rectangles is cheap now.** Building or rebuilding its shapes took the square of their number
  (planck worked the mass out again after each one) and every pair of sprites whose boxes overlapped had every shape
  tested against every shape each frame. Six static walls of 230 shapes each ran at 2 fps with nothing moving, now 50;
  a 230-shape hitbox rebuilt every frame cost 14 ms, now 1. The answers are exactly the same.

- `syncTimer(fn, ms, repeat?)` and `asyncTimer(fn, ms, repeat?)`: call a function
  every `ms` milliseconds (`repeat` is `true` unless you pass `false`, which calls
  it just once).
  Both return the same `{ active, stop() }` handle as `every()`/`after()`.
  `syncTimer` runs in the game loop at the same spot as `every()` (after
  `update()`, before physics) on a clock that only moves while frames run, so it
  pauses with `noLoop()` and a hidden tab; it fires at most once per frame and
  never in the frame that made it. `asyncTimer` is `setTimeout`/`setInterval` on
  the real clock and keeps going through `noLoop()`. Plain TypeErrors for a
  swapped or missing argument.

- `sprite.filter(mode, amount?)` applies any of the five canvas filters to one
  sprite's art after its tint. The filter lasts until replaced or cleared with
  `sprite.filter(null)`, and `clone()` copies it.

- `filter()` and `sprite.tint` (#165): p5-style filters and a colour for one
  sprite. `filter(GRAY)`, `filter(INVERT)`, `filter(THRESHOLD, 0.5)`,
  `filter(POSTERIZE, 4)` and `filter(BLUR, 3)` change the pixels already on the
  canvas, whatever the camera is doing, keep see-through pixels see-through and
  throw a plain TypeError for a bad mode or an amount out of range. Sprites are
  drawn after `draw()`, so call it in `drawTop()` to filter everything; nothing
  sticks from one frame to the next. It reads the whole canvas (BLUR most of
  all), so the docs say to use it on purpose. `sprite.tint = 'lightblue'`
  multiplies a colour over the sprite's picture or plain colour (a see-through
  colour is a weaker tint, `null` is none), keeping the sprite's own see-through
  parts. It is a group default, is copied by `clone()`, and a sprite over about
  2000 pixels across is drawn untinted. No other drawing changes.

  Pictures are now fetched in CORS mode first (`loadArt_`): the sketch runs in a
  sandboxed frame, so a picture loaded by URL used to taint the canvas, and
  `filter()` (which reads the pixels) threw `SecurityError` on the built-in
  textures there. A site that does not allow it fails that first request and is
  asked again the plain way, so such a picture still draws as before; `filter()`
  then says in plain words why it cannot read the canvas.

- `sprite.textureFit` (#164): how a picture fills its sprite. 'stretch' (the
  default, exactly as before) squeezes it to the sprite's w x h, 'cover' keeps
  its shape and fills the sprite (centred, the overflow cropped) and 'contain'
  shows all of it (centred, with gaps). Works for textures, images and animated
  sheets, is a group default, and is copied by `clone()`. Hitboxes, sizes and
  image smoothing are unchanged.

- `sprite.origin` (#163): which point of the sprite its `x` and `y` mean.
  'center' (the default, nothing changes), 'corner' (also 'topLeft'), 'top',
  'topRight', 'left', 'right', 'bottomLeft', 'bottom', 'bottomRight'. Only the
  numbers change; the body, collider, drawing, overlaps, hit tests, joints and
  explosions stay on the whole sprite, and it still turns about its middle (the
  point goes round with it). Setting it on an existing sprite does not move it
  (`x`, `y` re-read as the new point); a group's `origin` is a default, and
  `new group.Sprite(x, y, ...)` puts the origin point at x, y. Changing `w` or
  `h` keeps the origin point still.

- `sprite.tween(property, seconds, target, type, loops)` (#162), for example
  `player.tween('x', 1.5, 400, 'easeInOut', 3)`: glides x, y, rotation, scale,
  opacity, w or h to a new value. Types: 'linear' (default), 'easeIn',
  'easeOut', 'easeInOut', 'bounce'. `loops` counts trips: 1 goes there and
  stays, 2 there and back, 3 there, back and there again, 0 or Infinity for
  ever. Runs on the frame clock (pauses with the sketch, ends when the sprite is
  removed); a new tween on a property replaces the old one (the very same call
  again does nothing). x, y and rotation are placed, not pushed, so gravity
  builds no stale speed against the tween. Also `sprite.tweening(property?)`,
  `sprite.stopTween(property?)`, and `tween()` returns a promise (true when it
  finished, false when stopped or replaced).

- `a.passThru(b)` on a sprite or a group (#161): `a` and `b`, each a sprite or a
  group, stop pushing each other but both still collide with everything else, so
  two kinds of projectile can fly through one another and still hit walls and
  the player. Works both ways, covers members that join later, a group may pass
  through itself, and `a.passThru(b, false)` undoes it. `colliding()`,
  `collides()` and `collided()` stay 0/false for the pair; `overlaps()` still
  sees the crossing.

- **Behaviour change:** a texture's hitbox is used automatically. Setting
  `sprite.texture` to a texture saved with a hitbox makes the sprite collide
  like the picture at once, with no `useTextureHitbox()` call. The same goes
  for a group's `texture` and for `clone()`. Switching to another texture uses
  that texture's hitbox, or the plain rectangle or circle when it has none;
  `sprite.texture = null` gives the plain shape back too. Before, the hitbox
  needed `sprite.useTextureHitbox()` after every texture change, and a sprite
  that switched textures kept the first texture's shape.
- `sprite.useTextureHitbox(false)` now turns hitboxes off for that sprite until
  `useTextureHitbox()` turns them back on, through any texture changes. The
  return values are as before: `true` when the sprite now collides like its
  picture, `false` when its texture has no hitbox; `(false)` returns `true`.
  Calling `useTextureHitbox()` is harmless, so older sketches keep working.
- Sketches whose textures have no hitbox (every built-in texture) are not
  affected: their colliders are never rebuilt.

## v0.2.0 — 2026-12-01

Ported from shCode, where these had been local patches on top of v0.1.0, so the
two now ship one engine. Then animation playback in one step, and docs that
teach animation through texture names.

- `sprite.useTextureHitbox()`: a sprite collides like its picture (an L, a
  ring, a gap) instead of a plain box or circle. It follows the sprite's size
  and rotation, survives `clone()`, and works for `overlaps()` too.
- `background('textureName')`: fills the canvas with a texture, cropped to
  cover, fixed while the camera moves, animated if the texture is.
- `saveTexture(name, dataUrl, { hitbox, smooth })`: new options. `hitbox:
  { w, h, mask }` saves the collision shape; `smooth: true` keeps a picture
  soft when scaled, for art drawn with curves.
- Docs: three new pages (hitbox, picture background, smooth option), each with a
  runnable example.
- `sprite.texture.play(n)`: plays an animated texture n times from its first
  frame, the count and the restart in one step. Asked again while it is still
  doing that, it does nothing, so it is safe in `update()`. `play()` with no
  number now also plays a finished animation again (it used to only resume after
  `pause()`).
- `sprite.texture.finished`: `true` once the animation has played all its times
  and its last frame has shown for its whole hold (a still texture reads `true`).
  `if (sprite.texture.finished) { sprite.texture = 'idle'; }`.
  `sprite.texture.loop` keeps working as before.
- Docs: the animation pages teach `play(n)` and `finished` in place of
  `loop = false` and `frame = 0`; the coin example spins once or three times and
  goes back to rest.
- Docs: animation is taught through texture names only (`sprite.texture =
  'run'`). `addAni()`, `changeAni()` and `sprite.ani` keep working for older
  programs but are no longer taught, and are hidden in the reference.
- Docs: every command named in the prose is styled as code.

## v0.1.0 — first release

The engine, its docs site and the starter games, as used by the shCode
JavaScript course.

### Engine
- Sprites, groups and a Box2D world (planck.js 1.5.0) behind a handful of
  globals: `Sprite`, `Group`, `world`, `camera`, `kb`, `mouse`. No imports, no
  build step: write `setup()` / `update()` / `draw()` / `drawTop()`.
- Colliders and sensors, joints (hinge with stiffness and limits, distance,
  slider, wheel, grabber, glue), `world.rayCast`, `sprite.jump()` with
  `maxJumps`, `sprite.clone()`, `world.maxSpeed`, `Tiles`, `Walls`, timers.
- Input: keyboard, mouse, `sprite.mouse` hover/drag state, and single-touch
  mapped to the mouse. Losing focus releases held keys and buttons.
- Drawing: text with fonts, layout and `textLayer(n)`, `drawTop()` for HUDs,
  `world.origin = 'math'` with `showGrid()` / `showMouse()`, render culling.
- Art and sound: 126 named pixel-art textures (21 animated), sprite sheets and
  `addAni`, `sprite.pattern`, 8-bit sound palette, `loadSound('coin')`,
  `preload()`, `deltaTime`.
- Saving: `storeItem` / `getItem` over a postMessage bridge; the sketch never
  rides the URL.
- Runs inside a sandboxed iframe without `allow-same-origin` (`runner.html`).

### Docs and site
- Docs site with a runnable example for every page and every name, generated
  from `docs/content/` and the typed reference in `docs/moshion.d.ts`.
- Live editor (`sandbox.html`) and a homepage demo panel.
- Starter games: asteroids, platformer, runner, portal, ray-siege, web-swinger,
  with on-screen touch controls.

### Known limits
- Gravity starts at 0; set `world.gravity.y` for things to fall.
- Tests need Playwright and a Chromium; see `docs/CLAUDE.md`.
