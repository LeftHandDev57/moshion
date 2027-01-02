/* moSHion v0.2.0 — a beginner-friendly 2D game engine, physics via planck.js (Box2D).
 * (File header originally written as "teaching-engine.js", the API spike.)
 *
 * Goal: prove we can reimplement the exact API surface Q2 of the curriculum
 * already teaches, license-clean (our facade is MIT; planck.js is MIT, a
 * pure-JS/TS rewrite of Box2D by Ali Shakiba — vendored in vendor/planck.min.js).
 *
 * Facade — the student-facing API (audited exhaustively against all 86 real
 * lessons/.../script.js + solution.js, plus content.md/lesson.json prose):
 *   new Canvas(w, h)          setup()/update()/draw() hooks
 *   new Sprite(x,y[,w,h[,bodyType]])   (x,y,d) is a circle; (x,y) is 50x50
 *                             .pos .vel .color .rotation .layer .shape .scale
 *                             .body / .collider ('dynamic'|'static'|'kinematic'|'none' sensor)
 *                             .diameter .visible .stroke .strokeWeight
 *                             .bounciness .friction .applyForce
 *                             .overlaps(other[, cb]) .colliding(other) .delete()/.remove()
 *   new Group()               array-like, shared property defaults,
 *                             new groupName.Sprite(...) factory (W10)
 *   allSprites                implicit group every sprite auto-joins
 *   kb.pressing('left')       kb.presses('space')   (edge-triggered)
 *   mouse.x/y                 mouse.pressing()  mouse.presses()  (edge)
 *   world.gravity.y           frameCount        world.getSpriteAt(x,y)
 *   background(color)         camera.x / camera.y
 *   fill(c) textSize(px) textAlign(CENTER|LEFT|RIGHT)   text(str,x,y)
 *   square(x,y,s)  cos/sin  mouseX/mouseY  width/height  noLoop()
 *   storeItem/getItem         (localStorage)
 *   sprite.addAni/changeAni   (2.4.x minimal sprite-sheet animation)
 *   sprite.image = url        (still image / <img> / <canvas>; a string with no '.' is an
 *                             emoji placeholder instead of a URL, e.g. '🧍'; group.image = x
 *                             sets it on every member and on new groupName.Sprite()s)
 *   sprite.pattern = url      (repeats at natural size inside the shape instead of stretching,
 *                             for ground/walls; also a group default)
 *   sprite.texture = 'coin'   (a NAMED pixel-art picture from textures/, or one saved with
 *                             saveTexture(); textureNames() lists them; also a group default.
 *                             Reads back the texture: .name, .frame, .frameDelay,
 *                             .play(n) to play it n times, .finished when it has ended)
 *   new HingeJoint(a,b,opt)   new DistanceJoint(a,b,opt)   joint.delete()
 *   new SliderJoint(a,b,opt)  new WheelJoint(a,b,opt)  new GrabberJoint(a,b,opt)
 *   new GlueJoint(a,b)        joint.length (DistanceJoint, settable post-construction)
 *   world.origin = 'math'     opt-in coordinate mode: origin at the canvas CENTRE, y UP,
 *                             angles counter-clockwise (default 'screen': top-left, y down)
 *   showGrid(step) showMouse() draw-time helpers that label the active coordinates
 *
 * Physics: REAL Box2D (via planck.js), not arcade.
 *   - Stacking, sleeping, actual circle colliders, joints (W17) all work.
 *   - Units: the FACADE speaks pixels-per-frame (vel.x=4 → 240 px/s at 60fps,
 *     matching what Q2 teaches and A10.2 asks students to compute). The adapter
 *     converts to Box2D meters behind the scenes.
 *   - `overlaps()` is a manual bounding-box query (sensor-style, for
 *     `collider = 'none'` sprites). `colliding()` reads planck's real contact
 *     list (solid-body physics contact) — they are NOT aliases of each other.
 *
 * SCOPE (2D only — 3D is out of scope by design): see bottom of this header.
 */

(function (global) {
  'use strict';

  if (!global.planck) {
    throw new Error('planck.js missing — include vendor/planck.min.js before engine.js');
  }
  const pl = global.planck;

  // Pixels per Box2D meter. 30px = 1m keeps world objects human-sized.
  const PXM = 30;
  const FPS = 60;

  // ---- globals every sketch sees ---------------------------------------

  let CANVAS_ = null;    // HTMLCanvasElement
  let CTX_ = null;       // 2d context
  let W_ = 0, H_ = 0;

  let FRAME_ = 0;
  let START_TIME_ = 0;   // performance.now() right before setup() runs, for millis()
  // While preload() runs: the files it asked for, as {label, promise}. Every
  // loader pushes onto it; null the rest of the time, so a loader called in
  // setup() or draw() loads in the background exactly as it always has.
  let LOAD_PENDING_ = null;
  function _joinPreload_(label, promise) {
    if (LOAD_PENDING_) LOAD_PENDING_.push({ label: String(label), promise: promise });
  }
  let FPS_ = 0;           // 1 / last frame's dt, for frameRate()
  // deltaTime (shCode #104, 2026-11-12): milliseconds since the previous frame,
  // as in p5 -- about 16.7 at 60 frames a second, more on a slow computer. A
  // sketch that moves by `speed * deltaTime / 1000` moves `speed` pixels a
  // second whatever the frame rate, and times things in seconds instead of in
  // 60ths. 0 until the first frame.
  let DELTA_MS_ = 0;
  let ALL_ = [];         // all sprites, in creation order
  let WORLD_ = null;     // planck World, lazily created
  let JOINTS_ = [];      // all joints, so they survive sprite GC

  // ---- input state ------------------------------------------------------

  // Each input (keyboard key, mouse button) is one signed frame counter —
  // the same state machine the reference API uses (the reference implementation// ~6672-6730 InputDevice, ~8118-8122 the per-frame sweep):
  //   0 idle | 1..N frame count while held | -3 pressed+released same frame
  //   -1 released before holdThreshold | -2 released after holdThreshold
  // Rising/falling edges are set by the DOM handlers below; the
  // continuation (++ while held, decay to 0 one frame after going negative)
  // happens once per frame in loop()'s post-draw sweep — see the comment
  // there for why it must run AFTER update/draw.
  const KEYS_ = {};
  // The state a counter drops to when its key/button comes up: -2 if it was
  // held past the threshold, -1 if held more than a frame, -3 if pressed and
  // released before a frame could count it. Every release path uses this.
  function _releasedState(v, threshold) { return v >= threshold ? -2 : v > 1 ? -1 : -3; }
  const MOUSE = {
    // Store the point in the fixed frame. A sketch can move the camera
    // and read the world point again in the very same update().
    canvasX: 0, canvasY: 0,
    get x() { return this._seen ? this.canvasX + _frameOrigin().x : 0; },
    get y() { return this._seen ? this.canvasY + _frameOrigin().y : 0; },
    _c: 0, _bl: 0, _bc: 0, _br: 0, _seen: false,
    _onCanvas: false,
    scrollDelta: { x: 0, y: 0 },
    // drag counters (see mouse.drag/dragging/drags/dragged) and the
    // per-frame "moved while held" flags the mousemove handler sets, read
    // and cleared once per frame in loop()'s sweep.
    _dl: 0, _dc: 0, _dr: 0,
    _mvl: false, _mvc: false, _mvr: false,
  };

  // A key has three spellings and the engine has to accept all of them: what
  // the DOM reports ('ArrowRight', ' '), what the reference API's docs print
  // ('arrowRight'), and what this course teaches ('right', 'space').
  //
  // Before this existed there was no normalisation at all: `kb.pressing()`
  // read KEYS_['right'] while the keydown handler wrote KEYS_['arrowright'],
  // so 166 call sites across 31 lessons — 5-1-20-moshion-move-keys among them —
  // were permanently false. Nothing threw, so the corpus gate (which never
  // presses a key) stayed green through the whole gauntlet.
  const KEY_ALIASES_ = {
    space: ' ', spacebar: ' ', esc: 'escape', ctrl: 'control',
    cmd: 'meta', command: 'meta', win: 'meta', windows: 'meta',
    opt: 'alt', option: 'alt', del: 'delete', return: 'enter',
  };
  // Pressing an arrow OR its WASD twin bumps the same direction name, so
  // `kb.pressing('left')` answers for both — the reference API's _simpleKeyControls
  // (the reference implementation), which is why its docs can say "arrows or WASD".
  const KEY_DIRS_ = {
    arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right',
    w: 'up', s: 'down', a: 'left', d: 'right',
    i: 'up2', k: 'down2', j: 'left2', l: 'right2',
  };
  // Single chars pass through as-is (so ' ' stays ' '); longer names lose
  // spaces/underscores/hyphens, matching the reference API's _ac().
  function _key(name) {
    if (typeof name !== 'string') return name;
    const k = name.length === 1 ? name.toLowerCase() : name.replace(/[ _-]/g, '').toLowerCase();
    return KEY_ALIASES_[k] || k;
  }

  // A plain-words console note shown once per run for each `key`, for code
  // that works but very likely does not do what its writer meant.
  const WARNED_ONCE_ = new Set();
  // Sprites taken out of a group with group.remove(s) this frame; checked
  // after drawTop() by _noteGroupRemovals().
  const REMOVED_FROM_GROUP_ = [];
  function _noteGroupRemovals() {
    for (const [s, group, before] of REMOVED_FROM_GROUP_) {
      // Destroyed after all, put back, or moved into a group it was not in
      // when it was removed (alive.remove(s); dead.push(s);): nothing to say.
      // Still being in some other group it was in all along says nothing
      // about a move, so coins.remove(s) still notes it.
      const movedIn = (s._groups || []).some((g) => !before.includes(g));
      if (!s._dead && !group.includes(s) && !movedIn) {
        _warnOnce('group.remove', 'group.remove(sprite) only takes the sprite out of the group; it is still on screen. ' +
          'To get rid of it, use sprite.delete().');
        break;
      }
    }
    REMOVED_FROM_GROUP_.length = 0;
  }
  function _warnOnce(key, msg) {
    if (WARNED_ONCE_.has(key)) return;
    WARNED_ONCE_.add(key);
    console.warn(msg);
  }

  const kb = {
    holdThreshold: 12,
    // Boolean, matching the course (5.1.5/6.3.3: "returns true every frame
    // the key is held down") — not the raw frame count. Use holding(key) if
    // you need the count; nothing in the curriculum reads pressing() as a
    // number, and this is now the documented public contract.
    pressing: (k) => { const v = KEYS_[_key(k)] || 0; return v === -3 || v > 0; },
    presses: (k) => { const v = KEYS_[_key(k)] || 0; return v === 1 || v === -3; },
    holds: (k) => (KEYS_[_key(k)] || 0) === kb.holdThreshold,
    holding: (k) => { const v = KEYS_[_key(k)] || 0; return v >= kb.holdThreshold ? v : 0; },
    held: (k) => (KEYS_[_key(k)] || 0) === -2,
    released: (k) => (KEYS_[_key(k)] || 0) <= -1,
    // The reference API's kb.pressed() is (confusingly, but verified against
    // the reference implementation) an ALIAS of released() — it fires the
    // frame the key comes back UP, not the frame it goes down. Matched here
    // exactly even though several reading lessons (6.5.11 etc.) read like
    // they expect a down-edge trigger — see build report for the disagreement.
    // Kept (saved programs depend on it), but the first call each run says
    // so in the console, because `if (kb.pressed('space'))` nearly always
    // means presses().
    pressed: (k) => {
      _warnOnce('kb.pressed', 'kb.pressed() is true when the key comes back UP. ' +
        'To act the moment it goes down, use kb.presses().');
      return kb.released(k);
    },
    // The reference API's releases() is a literal alias of released() (verified
    // against the reference implementation: `releases(inp) { return
    // this.released(inp); }`) — both are already true for exactly one frame
    // under this file's counter/decay scheme (the sweep in loop() zeroes any
    // negative value the frame after it's set), so no new state is needed.
    releases: (k) => kb.released(k),
  };
  const mouse = {
    holdThreshold: 12,
    // False until the browser reports the cursor's position at least once.
    // Before that mouse.x/y are both 0, which is a real coordinate on the
    // canvas and therefore indistinguishable from the corner.
    get isActive() { return MOUSE._seen; },
    get x() { return MOUSE.x; },
    get y() { return MOUSE.y; },
    get pos() { return { x: MOUSE.x, y: MOUSE.y }; },
    get position() { return mouse.pos; },
    // mouse.x/y are WORLD coordinates — they include the camera offset, so
    // they line up with sprite.x/y in a scrolling game. canvasPos is the
    // same cursor in SCREEN pixels, which is what a fixed HUD needs: without
    // it, a HUD button hit-tested against mouse.x starts answering wrong the
    // moment the camera moves, and nothing errors.
    get canvasPos() { return { x: MOUSE.canvasX, y: MOUSE.canvasY }; },
    // Boolean, matching mouse.pressing() as taught in 6.7.3/6.7.8 (used as
    // `if (!mouse.pressing())` in the drag-and-drop lesson).
    //
    // Every verb takes an optional button, 'left' | 'center' | 'right' (the
    // same words mouse.left/.center/.right and mouse.drag use); with none it
    // answers for ANY button, which is what every existing lesson expects.
    // `mouse.presses('right')` is the right-click's first frame.
    pressing: (b) => { const v = MOUSE[_btnSlot(b)]; return v === -3 || v > 0; },
    presses: (b) => { const v = MOUSE[_btnSlot(b)]; return v === 1 || v === -3; },
    holds: (b) => MOUSE[_btnSlot(b)] === mouse.holdThreshold,
    holding: (b) => { const v = MOUSE[_btnSlot(b)]; return v >= mouse.holdThreshold ? v : 0; },
    held: (b) => MOUSE[_btnSlot(b)] === -2,
    released: (b) => MOUSE[_btnSlot(b)] <= -1,
    // The same up-edge alias as kb.pressed() above, with the same one-time note.
    pressed: (b) => {
      _warnOnce('mouse.pressed', 'mouse.pressed() is true when the button comes back UP. ' +
        'To act the moment it goes down, use mouse.presses().');
      return mouse.released(b);
    },
    // Same alias relationship as kb.releases() above (the reference implementation).
    releases: (b) => mouse.released(b),
    get isOnCanvas() { return MOUSE._onCanvas; },
    // CSS cursor on the canvas element itself — the reference API's mouse.cursor
    // (the reference implementation) reads/writes $.canvas.style.cursor directly.
    // Set before new Canvas() it is kept and applied when the canvas is made.
    get cursor() { return CANVAS_ ? CANVAS_.style.cursor : (MOUSE._cursor ?? 'default'); },
    set cursor(v) { MOUSE._cursor = v; if (CANVAS_) CANVAS_.style.cursor = v; },
    // mouse.visible = false hides the pointer over the canvas (cursor 'none');
    // true brings back the cursor it had before (shCode #125).
    get visible() { return mouse.cursor !== 'none'; },
    set visible(v) {
      if (v) { if (mouse.cursor === 'none') mouse.cursor = MOUSE._cursorBefore || ''; }
      else if (mouse.cursor !== 'none') { MOUSE._cursorBefore = mouse.cursor === 'default' ? '' : mouse.cursor; mouse.cursor = 'none'; }
    },
    // Wheel delta accumulated since the last frame, zeroed in the per-frame
    // sweep (matches the reference API's postDraw: `m.scrollDelta.x = 0` etc,
    // the reference implementation) — read it once per draw() call, not per event.
    get scrollDelta() { return MOUSE.scrollDelta; },
    // drag/dragging/drags/dragged: the reference API's separate per-button counter for
    // "moved while this button was held", NOT the same counter as
    // pressing/presses/released above. Ported from the reference implementation +
    // the onpointermove/onpointerup/postDraw wiring at ~6997-7020/8097-8107:
    // `drag` is the raw {left,center,right} frame-count object itself (goes
    // negative for one frame on release, like every other counter here);
    // dragging()/drags()/dragged() are the level/edge/release readers on it.
    //
    // mouse.drag is callable -- `mouse.drag()` / `mouse.drag('right')` is the
    // raw counter for one button, as the docs always said -- AND still has
    // .left/.center/.right, the reference API's object form. It used to be
    // only the object, so the documented call threw "not a function".
    drag: _dragFn,
    dragging: (inp) => { const v = MOUSE[_dragSlot(inp)]; return v > 0 ? v : 0; },
    drags: (inp) => MOUSE[_dragSlot(inp)] === 1,
    dragged: (inp) => MOUSE[_dragSlot(inp)] <= -1,
  };
  function _dragFn(inp) { return MOUSE[_dragSlot(inp)]; }
  Object.defineProperties(_dragFn, {
    left: { enumerable: true, get: () => MOUSE._dl },
    center: { enumerable: true, get: () => MOUSE._dc },
    right: { enumerable: true, get: () => MOUSE._dr },
  });
  // A button name -> its press counter: nothing (or 'any') is '_c', the
  // any-button counter. An unknown name throws rather than quietly reading
  // the wrong button.
  function _btnSlot(b) {
    if (b === undefined || b === null) return '_c';
    const k = String(b).toLowerCase();
    if (k === 'left') return '_bl';
    if (k === 'right') return '_br';
    if (k === 'center' || k === 'middle') return '_bc';
    if (k === 'any') return '_c';
    throw new TypeError(`mouse button must be 'left', 'center' or 'right' (or nothing, for any button), not ${JSON.stringify(b)}`);
  }
  // left/center/right (default 'left', matching the reference API's Mouse._default,
  // the reference implementation) -> the MOUSE.* drag-counter slot each name backs.
  function _dragSlot(inp) {
    const k = (inp || 'left').toString().toLowerCase();
    return k === 'right' ? '_dr' : (k === 'center' || k === 'middle') ? '_dc' : '_dl';
  }
  // Per-button counters. `mouse.pressing()` stays "any button" so existing
  // lessons are untouched; left/center/right answer for one button each.
  const MOUSE_BTN_ = { 0: '_bl', 1: '_bc', 2: '_br' };
  for (const [prop, slot] of Object.entries({ left: '_bl', center: '_bc', right: '_br' })) {
    Object.defineProperty(mouse, prop, {
      enumerable: true,
      get() { const v = MOUSE[slot]; return v === -3 ? 1 : v > 0 ? v : 0; },
    });
  }

  // Named-key properties, so `kb.space` and `kb.arrowUp` work alongside
  // `kb.pressing('space')`.
  //
  // The reference API exposes these as the RAW signed counter, which is truthy on the
  // release frames (-1/-2) — `if (kb.space) jump()` there fires a second time
  // when the key comes back up. Ours returns what kb.pressing() returns: a
  // plain boolean, true only while actually held. A deliberate divergence.
  for (const [prop, key] of Object.entries({
    space: ' ', enter: 'enter', escape: 'escape', tab: 'tab', backspace: 'backspace',
    shift: 'shift', control: 'control', ctrl: 'control', alt: 'alt', capsLock: 'capslock',
    arrowUp: 'arrowup', arrowDown: 'arrowdown', arrowLeft: 'arrowleft', arrowRight: 'arrowright',
    // meta/cmd/command/win/windows all name the same OS key; opt/option
    // name Alt on a Mac keyboard. KEY_ALIASES_ already folds every one of
    // these spellings down to 'meta'/'alt' for kb.pressing('cmd') etc — this
    // just exposes the same normalized key as a named property, like kb.space.
    meta: 'meta', cmd: 'meta', command: 'meta', win: 'meta', windows: 'meta',
    opt: 'alt', option: 'alt',
  })) {
    Object.defineProperty(kb, prop, { enumerable: true, get: () => kb.pressing(key) });
  }

  // world.gravity — raw Box2D m/s², exactly like the reference API's world.gravity.
  // `world.gravity.y = 10` is ~1g; `= 0` is zero-G. In 'math' mode (y up) the
  // same raw number points the other way on screen: a falling world there is
  // `world.gravity.y = -10`, exactly as a physics class writes it. The world STARTS at 0, as
  // the reference API's does: a plain `new Sprite()` stays where it was put
  // until a sketch turns gravity on (see _world()). The px/frame² facade
  // unit was 60x too strong (10 px/frame² = 1200 m/s² = 122g), which crushed
  // wheel-joint suspensions and sent pong balls flying. Live proxy vector so
  // `world.gravity.y = 0` sticks (a plain getter returning a fresh object
  // made gravity writes silent no-ops).
  const world = {};

  // ---- coordinate mode: world.origin = 'screen' | 'math' ------------------
  //
  // 'screen' (the default, and what every existing sketch runs on): (0, 0) is
  // the canvas's top-left corner, x grows right, y grows DOWN, and a positive
  // rotation turns clockwise -- the browser canvas's own convention, p5play's
  // too. 'math' is the opt-in mode for a module that wants the grid students
  // know from math class: (0, 0) is the CENTRE of the canvas, y grows UP, and
  // a positive rotation turns counter-clockwise from the +x axis.
  //
  // How it works, and why this way: the physics world is left entirely alone.
  // Box2D's own frame IS the math one (y up, angles counter-clockwise), and in
  // 'screen' mode this engine has always drawn that frame onto a y-down canvas
  // without ever flipping anything, which is why `vel.y = 5` moves a sprite
  // down the screen and gravity is `+10`. So 'math' mode changes ONE thing:
  // the canvas transform every draw goes through (`_applyFrame()`) becomes
  // "centre the origin, flip y", and text and pictures are flipped back so
  // they read upright. Every number a sketch reads or writes -- sprite.x/y,
  // vel, rotation, direction, gravity, forces, joint anchors, ray casts,
  // the mouse -- is then a Box2D number shown the Box2D way round. Nothing is
  // converted at the API boundary, so there is no sign to get wrong twice.
  // The places that DO have an opinion about which way is up are each
  // branched on `ORIGIN_` and listed here so the audit is one grep:
  //   _applyFrame (the transform), background, text, Sprite._draw (pictures,
  //   emoji, patterns and labels flipped back), _cullView, _frameOrigin
  //   (canvasPos / screen-space hit-tests), _pointerTo (the mouse), Canvas
  //   and the origin setter (camera start), Tiles (row direction),
  //   Walls, Group.cull (which edge is "top"), _drawGrid / _drawMouse.
  //
  // The rule for when it may be set: at the top of setup(), before any sprite
  // exists, before gravity is set and before the first frame. Nothing already
  // in the world is converted (a sprite made at y = 50 in screen mode would
  // jump to a different place on the canvas), so the setter refuses with a
  // plain message rather than move things. It also parks the camera on the
  // mode's own origin, the same place `new Canvas()` would have put it.
  let ORIGIN_ = 'screen';
  const ORIGIN_CHOICES_ = "'screen' (top-left corner, y grows down -- the default) or 'math' (canvas centre, y grows up)";
  Object.defineProperty(world, 'origin', {
    enumerable: true,
    get() { return ORIGIN_; },
    set(v) {
      if (v !== 'screen' && v !== 'math') {
        throw new TypeError(`world.origin must be ${ORIGIN_CHOICES_}, not ${JSON.stringify(v)}`);
      }
      if (v === ORIGIN_) return;
      if (ALL_.length || FRAME_ > 0) {
        throw new Error(`world.origin = '${v}' must come before any sprite is made and before the first frame -- put it at the top of setup()`);
      }
      if (WORLD_) {
        const g = WORLD_.getGravity();
        if (g.x !== 0 || g.y !== 0) {
          throw new Error(`world.origin = '${v}' must come before world.gravity is set -- in 'math' mode a falling world is world.gravity.y = -10`);
        }
      }
      ORIGIN_ = v;
      if (CANVAS_) _parkCamera();
    },
  });

  // A live vector like sprite.vel: world.gravity.y = 10 writes through, and a
  // non-number is refused in words (it used to turn every falling sprite NaN).
  let GRAVITY_VEC_ = null;
  Object.defineProperty(world, 'gravity', {
    get() {
      if (!GRAVITY_VEC_) {
        GRAVITY_VEC_ = liveVec(
          () => { const g = _world().getGravity(); return { x: g.x, y: g.y }; },
          (x, y) => _world().setGravity(pl.Vec2(x, y)),
          'world.gravity',
        );
      }
      return GRAVITY_VEC_;
    },
    set(v) { const [x, y] = _vecParts(v, 'world.gravity'); _world().setGravity(pl.Vec2(x, y)); },
  });

  // camera.off() / camera.on() switch drawing between world space and screen
  // space, the reference API's idiom for HUDs (the reference implementation turns it off before the
  // post-draw pass). While off, drawing primitives ignore the camera, so a
  // score or a button stays put while the level scrolls underneath it.
  const camera = {
    // camera.x/y is the world point the viewport is CENTRED ON, which is
    // what the reference API means by it and what every 6.4 lesson says it means.
    // It is not a top-left translation offset: new Canvas() sets these to
    // the canvas centre, so an untouched camera shows the world exactly as
    // authored, and `camera.x = player.x` puts the player dead-centre.
    // Measured 2026-08-25: as an offset it pinned the player to the left
    // edge, half off-canvas, in the course's own 6.4.16 example.
    x: 0,
    y: 0,
    _active: true,
    get isActive() { return camera._active; },
    off() { camera._active = false; },
    on() { camera._active = true; },
  };

  // Every camera transform in the file goes through here. Eight call sites
  // used to repeat the translate inline; one of them missing the isActive
  // check would put a single primitive in the wrong space, which is the kind
  // of bug you chase for an hour.
  // The world coordinate at the viewport's top-left corner. Every conversion
  // between world and screen space goes through these two, so the centre-vs-
  // corner question is answered in exactly one spot.
  function _camLeft() { return camera.x - (W_ || 0) / 2; }
  function _camTop() { return camera.y - (H_ || 0) / 2; }

  // The transform for one drawing pass. `withCamera` false is the fixed frame
  // a HUD draws in (drawTop(), camera.off(), screenSpace sprites). In 'screen'
  // mode that frame is the raw canvas, so nothing happens; in 'math' mode it
  // is still centred and y-up -- "the camera is off" means "the camera is
  // back at (0, 0)", not "fall back to top-left pixels".
  function _applyFrame(withCamera) {
    if (ORIGIN_ === 'math') {
      CTX_.translate(W_ / 2, H_ / 2);
      CTX_.scale(1, -1);
      if (withCamera) CTX_.translate(-camera.x, -camera.y);
      return;
    }
    if (withCamera) CTX_.translate(-_camLeft(), -_camTop());
  }
  function _applyCamera() { _applyFrame(camera._active); }

  // The world point that sits at the fixed frame's origin: subtracting it
  // from a world coordinate gives canvasPos. 'screen': the viewport's top-left
  // corner; 'math': the point the camera is centred on.
  function _frameOrigin() {
    if (ORIGIN_ === 'math') return { x: camera.x, y: camera.y };
    return { x: _camLeft(), y: _camTop() };
  }

  // World -> canvas pixel (top-left origin, y down), camera included. Used by
  // the overlays that paint in pixel space so their text stays upright.
  function _toPixel(wx, wy) {
    if (ORIGIN_ === 'math') return { x: wx - camera.x + W_ / 2, y: H_ / 2 - (wy - camera.y) };
    return { x: wx - _camLeft(), y: wy - _camTop() };
  }

  // Where an untouched camera rests: the canvas centre, in the mode's own
  // numbers. 'screen' calls the centre (w/2, h/2); 'math' calls it (0, 0).
  function _parkCamera() {
    if (ORIGIN_ === 'math') { camera.x = 0; camera.y = 0; return; }
    camera.x = W_ / 2;
    camera.y = H_ / 2;
  }

  // Named collider-type constants, matching the reference API's globals. Their VALUES
  // are exactly the strings .body/.collider/.physicsType already accept
  // (see Sprite._buildFixture -> this._body.setType(this._bodyType)), so
  // `sprite.body = STATIC` and `sprite.body = 'static'` are identical.
  const DYNAMIC = 'dynamic', STATIC = 'static', KINEMATIC = 'kinematic';
  const DYN = DYNAMIC, STA = STATIC, KIN = KINEMATIC;

  // ---- canvas -----------------------------------------------------------

  class Canvas {
    constructor(w, h) {
      W_ = w; H_ = h;
      CANVAS_ = document.createElement('canvas');
      CANVAS_.width = w; CANVAS_.height = h;
      CTX_ = CANVAS_.getContext('2d');
      if (MOUSE._cursor != null) CANVAS_.style.cursor = MOUSE._cursor; // mouse.cursor/visible set before the canvas
      // An untouched camera must be a no-op, so it starts centred on the
      // canvas rather than at the world origin (in 'math' mode the centre IS
      // the origin, so it starts at (0, 0) -- see _parkCamera).
      _parkCamera();
      document.body.appendChild(CANVAS_);
    }
  }

  // fill(), stroke() and background() read a colour the way p5 does: a CSS
  // string ('red', '#ff79c6'), one number for grey (0-255), grey and alpha,
  // r, g, b, or r, g, b, alpha (alpha 0-255). fill(80, 250, 123) used to read
  // only the 80 and paint grey, and background(220) handed the canvas a bare
  // number, which it ignores, so the screen stayed black.
  function _colorFrom(args) {
    const a = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
    if (a.length === 0 || a[0] === undefined || a[0] === null) return null;
    if (typeof a[0] !== 'number') return a[0];
    const n = (v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0)));
    const al = (v) => Math.max(0, Math.min(1, (Number(v) || 0) / 255));
    if (a.length === 1) return `rgb(${n(a[0])},${n(a[0])},${n(a[0])})`;
    if (a.length === 2) return `rgba(${n(a[0])},${n(a[0])},${n(a[0])},${al(a[1])})`;
    if (a.length === 3) return `rgb(${n(a[0])},${n(a[1])},${n(a[2])})`;
    return `rgba(${n(a[0])},${n(a[1])},${n(a[2])},${al(a[3])})`;
  }

  // rgba() and randomColor(): colours as one CSS string, which is what
  // fill(), stroke(), background() and .color already take. Building an rgba
  // string by hand is a lot of concatenation for a beginner:
  //   sprite.color = 'rgba(' + r + ', ' + g + ', ' + b + ', ' + a + ')';
  // Moved here from shCode's own extras file (2026-11-20), same behaviour.
  function _rgbaChannel(n) {
    const v = Math.round(Number(n));
    if (!isFinite(v)) return 0;
    return Math.max(0, Math.min(255, v));
  }
  function _rgbaAlpha(n) {
    const v = Number(n);
    if (!isFinite(v)) return 1;
    return Math.max(0, Math.min(1, v));
  }

  // rgba(r, g, b, a) -> 'rgba(r, g, b, a)'
  // rgba([r, g, b], a) also works. Channels are rounded and clamped to 0-255;
  // alpha is clamped to 0-1 and defaults to 1. Accepts expressions, so
  // rgba(255, 99, 71, random(0.2, 0.8)) is one call.
  function rgba(r, g, b, a) {
    if (Array.isArray(r)) {
      const triple = r;
      // rgba([r, g, b], a): the alpha arrives in the second parameter, which is
      // about to be overwritten by the green channel, so take it first.
      const alphaArg = a !== undefined ? a : (typeof g === 'number' ? g : triple[3]);
      r = triple[0];
      g = triple[1];
      b = triple[2];
      a = alphaArg;
    }
    if (a === undefined) a = 1;
    return 'rgba(' + _rgbaChannel(r) + ', ' + _rgbaChannel(g) + ', ' + _rgbaChannel(b) + ', ' + _rgbaAlpha(a) + ')';
  }

  // randomColor()            -> random rgb, fully opaque
  // randomColor(a)           -> random rgb at alpha a
  // randomColor(minA, maxA)  -> random rgb, random alpha in the range
  // Rolls the engine's own seeded random(), so randomSeed() repeats it.
  function randomColor(minA, maxA) {
    if (minA === undefined) minA = 1;
    if (maxA === undefined) maxA = minA;
    let lo = _rgbaAlpha(minA);
    let hi = _rgbaAlpha(maxA);
    if (hi < lo) { const t = lo; lo = hi; hi = t; }
    const a = lo === hi ? lo : lo + random() * (hi - lo);
    return rgba(
      Math.floor(random() * 256),
      Math.floor(random() * 256),
      Math.floor(random() * 256),
      a,
    );
  }

  function background(...args) {
    const color = _colorFrom(args);
    if (color === null) return;
    if (args.length === 1 && typeof args[0] === 'string' && /^[A-Za-z][A-Za-z0-9_]*$/.test(color) &&
        !global.CSS?.supports('color', color) && _drawTextureBackground(color)) return;
    CTX_.save();
    if (ORIGIN_ === 'math') {
      // The whole canvas, whatever the camera is doing: the same answer the
      // branch below gives, without a flipped rect to reason about.
      CTX_.resetTransform();
      CTX_.fillStyle = color;
      CTX_.fillRect(0, 0, W_, H_);
      CTX_.restore();
      return;
    }
    _applyCamera();
    CTX_.fillStyle = color;
    CTX_.fillRect(_camLeft(), _camTop(), W_, H_);
    CTX_.restore();
  }

  // Default gravity is 0, matching p5play: a sketch that never mentions
  // world.gravity gets sprites that stay put. It was 9.8 until 2026-11-01,
  // which made a plain `new Sprite()` fall off the canvas in sketches that
  // never asked for gravity. Turn it on with `world.gravity.y = 10`.
  function _world() {
    if (!WORLD_) WORLD_ = pl.World({ gravity: pl.Vec2(0, 0) });
    return WORLD_;
  }

  // ---- art loading --------------------------------------------------------
  // One <img> per URL, shared by every sprite that asks for it: a bullet group
  // spawning 200 sprites with the same picture decodes it once, not 200 times.
  const ART_CACHE_ = new Map();
  function isUrl_(s) { return /[./]/.test(s) || /^(data|blob):/.test(s); }
  function loadArt_(art) {
    if (typeof art !== 'string') return art; // <img>, <canvas>, ImageBitmap: use as given
    let img = ART_CACHE_.get(art);
    if (!img) {
      img = new Image();
      // Asked in CORS mode first. The sketch runs in a sandboxed frame, so every picture loaded by URL is
      // cross-origin to it, and a picture fetched the plain way TAINTS the canvas: it still draws, but nothing
      // can read the canvas's pixels back (filter() needs to). Fetched in CORS mode from a site that allows it
      // (the built-in textures and assets do) it stays readable. A site that does not allow it fails that first
      // request, so it is asked again the plain way: the picture still draws, as it always did.
      const retryPlain = !/^(data|blob):/i.test(art);
      if (retryPlain) img.crossOrigin = 'anonymous';
      img.addEventListener('error', () => {
        if (retryPlain && !img._plain) {
          img._plain = true;
          img.removeAttribute('crossorigin');
          img.src = art;
          return;
        }
        img._failed = true;
      });
      img.src = art;
      ART_CACHE_.set(art, img);
    }
    return img;
  }
  // loadImage(url): the same shared <img> that `sprite.image = url` uses, so
  // the two never decode a picture twice. Called in preload(), the game waits
  // for it and img.width / img.height are real in setup(). Anywhere else it
  // loads in the background, like a sprite's image always has.
  const IMG_WARNED_ = new Set();
  function _imageLoadWarn(url) {
    if (IMG_WARNED_.has(url)) return;
    IMG_WARNED_.add(url);
    console.warn("loadImage('" + url + "') could not load that picture. Check the name and the path " +
      "(capitals count), and that the file is a PNG, JPEG, GIF or WebP.");
  }
  function loadImage(url) {
    const img = loadArt_(url);
    if (typeof url !== 'string') return img;
    const settled = new Promise((resolve) => {
      if (img.complete && img.naturalWidth > 0) return resolve(img);
      if (img._failed || (img.complete && img.naturalWidth === 0)) {
        _imageLoadWarn(url);
        return resolve(img);
      }
      img.addEventListener('load', () => resolve(img), { once: true });
      // loadArt_'s own handler (added first, so it runs first) has either started the plain retry (not failed yet:
      // its load or its error comes next) or marked the picture failed for good.
      const onError = () => {
        if (!img._failed) return;
        _imageLoadWarn(url);
        resolve(img);
      };
      img.addEventListener('error', onError);
    });
    _joinPreload_(url, settled);
    return img;
  }
  // canvas / ImageBitmap have no `complete`; they are ready the moment they exist.
  function artReady_(a) { return !a._failed && (a.complete === undefined || (a.complete && a.naturalWidth > 0)); }
  function artFailed_(a) { return !!a._failed || (a.complete === true && a.naturalWidth === 0); }

  // ---- textures ---------------------------------------------------------

  // `sprite.texture = 'crate'` names a picture instead of pointing at one.
  //
  // Two catalogs, checked in this order:
  //
  //   saved     art the student made, kept in the moSHion store under
  //             'texture:<name>' as a data: URL
  //   built-in  window.MOSHION_TEXTURES -- generated by
  //             scripts/make-textures.py, loaded by runner.html as a
  //             <script> BEFORE this file
  //
  // Saved wins, so a student who draws their own `coin` gets theirs and not
  // Kenney's. Both lookups are synchronous on purpose: `.texture` is a plain
  // property setter, and a fetch() would resolve after the first draw had
  // already missed.
  const TEX_PREFIX_ = 'texture:';
  // A saved ANIMATION is one wide strip under 'texture:<name>' plus its frame
  // count under 'texmeta:<name>'. Two keys rather than one JSON blob because
  // the image half then stays byte-identical to a still texture -- a still and
  // an animation load through exactly the same path, and dropping the meta
  // turns an animation back into a (first-frame-wide) still rather than
  // breaking it. Note 'texmeta:' does not start with 'texture:', so meta keys
  // never show up in textureNames().
  const TEXMETA_PREFIX_ = 'texmeta:';

  function _textureCatalog() {
    const cat = global.MOSHION_TEXTURES;
    if (cat && cat.textures) return cat;
    // No catalog script: saved textures still work, built-ins just aren't
    // there. Better than throwing -- a sketch using only saved art is fine.
    return { base: 'textures/', textures: {} };
  }

  function _savedTextureSrc(name) {
    // Through getItem(), not the raw store: storeItem() JSON-stringifies, and
    // depending on the host this lives in real localStorage or the bridge.
    const raw = getItem(TEX_PREFIX_ + name);
    return (typeof raw === 'string' && raw.slice(0, 5) === 'data:') ? raw : null;
  }

  // `loadSound('myZap')` resolves a sound saved under `sound:<name>`, the same
  // way a saved texture resolves. Only a code-safe NAME is looked up: a path or
  // a data: URI is left alone, so `/assets/coin.wav` and a pasted data URI
  // behave exactly as before. A host page saves the data: URI through the same
  // store (storeItem / the preview bridge); no upload or API is involved.
  const SOUND_PREFIX_ = 'sound:';
  function _savedSoundSrc(name) {
    if (typeof name !== 'string') return null;
    const explicit = name.slice(0, SOUND_PREFIX_.length) === SOUND_PREFIX_;
    if (!explicit && !/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) return null;
    const raw = getItem(explicit ? name : SOUND_PREFIX_ + name);
    return (typeof raw === 'string' && raw.slice(0, 11) === 'data:audio/') ? raw : null;
  }

  // A bare name with nothing saved under it is the engine's own sound of that
  // name, the file beside moshion.js in assets/: `loadSound('coin')` plays
  // assets/coin.wav. Saved still wins, so a student's own `coin` replaces the
  // built-in one, like a texture. The list is the .wav files in assets/
  // (tests/builtin-sounds.spec.mjs keeps the two in step); a name not on it
  // is never fetched, so a typo gets the plain warning and no 404.
  const BUILTIN_SOUNDS_ = ['blip', 'clang', 'coin', 'crown', 'dice', 'door', 'explode', 'hit', 'jump',
    'laser', 'levelup', 'lose', 'music', 'pop', 'potion', 'powerup', 'select', 'step', 'sword', 'title',
    'tone', 'whoosh', 'win'];
  // Resolved against moshion.js's own address, not the page's, so a page in
  // another folder still finds the files. With no <script src> (a harness
  // that evaluates the file) it is relative to the page.
  const SOUND_ASSETS_ = (function () {
    try {
      const s = global.document && global.document.currentScript;
      if (s && s.src) return new URL('assets/', s.src).href;
    } catch (e) { /* no usable script address */ }
    return 'assets/';
  })();
  function _builtInSoundSrc(name) {
    return (typeof name === 'string' && BUILTIN_SOUNDS_.indexOf(name) !== -1) ? SOUND_ASSETS_ + name + '.wav' : null;
  }

  function _textureSrc(name) {
    const saved = _savedTextureSrc(name);
    if (saved) return saved;
    const cat = _textureCatalog();
    const entry = cat.textures[name];
    return entry ? cat.base + entry.file : null;
  }

  // { frames, frameDelay, delays } for a saved animation, or null for a still.
  function _textureMeta(name) {
    // A built-in animation is a catalog entry with `frames`. Art the student
    // saved under the same name replaces it, still or not, so only fall to the
    // catalog when nothing is saved.
    if (!_savedTextureSrc(name)) {
      const e = _textureCatalog().textures[name];
      if (e && e.frames > 1) return { frames: e.frames, frameDelay: Math.max(1, e.frameDelay | 0 || 4), delays: null };
      return null;
    }
    const m = getItem(TEXMETA_PREFIX_ + name);
    if (!m || typeof m !== 'object') return null;
    const frames = Math.floor(m.frames);
    if (!(frames > 1)) return null;
    // A delays array is only honoured when it matches the frame count. A
    // mismatched one is a half-written save, and silently using it would hold
    // the wrong frames -- fall back to the uniform delay instead.
    const delays = Array.isArray(m.delays) && m.delays.length === frames ? m.delays : null;
    return {
      frames: frames,
      frameDelay: Math.max(1, Math.floor(m.frameDelay) || 4),
      delays: delays,
    };
  }

  // True for art the student DREW as vectors (shCode's Vector texture maker): its
  // meta says `smooth: true`, so a sprite draws it with image smoothing on
  // instead of the hard-edged nearest-neighbour scaling pixel art wants.
  function _textureSmooth(name) {
    if (!_savedTextureSrc(name)) return false;
    let m = getItem(TEXMETA_PREFIX_ + name);
    if (typeof m === 'string') {
      try { m = JSON.parse(m); } catch (e) { return false; }
    }
    return !!(m && typeof m === 'object' && m.smooth === true);
  }

  function _storeKeys() {
    const ls = _ls();
    // A real localStorage enumerates through .length/.key(i); the sandboxed
    // iframe has no localStorage at all and uses the host bridge instead.
    // An implementation with neither would make every saved texture vanish
    // from textureNames() while getItem() still found it by name -- so fall
    // through to the bridge rather than returning an empty list.
    if (ls && typeof ls.length === 'number' && typeof ls.key === 'function') {
      const out = [];
      for (let i = 0; i < ls.length; i++) out.push(ls.key(i));
      return out;
    }
    return Object.keys(_bridge());
  }

  /** Every texture name a sketch can use right now, saved ones included. */
  function textureNames() {
    const names = Object.keys(_textureCatalog().textures);
    const keys = _storeKeys();
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].slice(0, TEX_PREFIX_.length) === TEX_PREFIX_) {
        const n = keys[i].slice(TEX_PREFIX_.length);
        if (names.indexOf(n) === -1) names.push(n);
      }
    }
    return names.sort();
  }

  function hasTexture(name) { return _textureSrc(name) !== null; }

  const BACKGROUND_ART_ = new Map();
  function _drawTextureBackground(name) {
    const saved = _storedItem(TEX_PREFIX_ + name);
    const savedMeta = _storedItem(TEXMETA_PREFIX_ + name);
    let art = BACKGROUND_ART_.get(name);
    if (!art || art.saved !== saved || art.savedMeta !== savedMeta) {
      if (saved == null && !Object.prototype.hasOwnProperty.call(_textureCatalog().textures, name)) return false;
      const src = _textureSrc(name);
      if (!src) return false;
      const meta = _textureMeta(name);
      const ani = meta ? new Ani(name, src, meta.frames, meta.delays) : null;
      if (ani) ani.frameDelay = meta.frameDelay;
      art = { saved, savedMeta, ani, img: loadArt_(src), smooth: getItem(TEXMETA_PREFIX_ + name)?.smooth === true, drawnAt: -1 };
      BACKGROUND_ART_.set(name, art);
    }

    CTX_.save();
    CTX_.resetTransform();
    CTX_.clearRect(0, 0, W_, H_);
    if (artReady_(art.img) && W_ > 0 && H_ > 0) {
      const { img, ani } = art;
      if (ani && art.drawnAt !== FRAME_) {
        if (art.drawnAt !== -1) ani._advance();
        art.drawnAt = FRAME_;
      }
      const frameWidth = img.naturalWidth / (ani?.frameCount ?? 1);
      const scale = Math.max(W_ / frameWidth, H_ / img.naturalHeight);
      const cropWidth = W_ / scale, cropHeight = H_ / scale;
      const sx = (ani?.frame ?? 0) * frameWidth + (frameWidth - cropWidth) / 2;
      const sy = (img.naturalHeight - cropHeight) / 2;
      CTX_.imageSmoothingEnabled = art.smooth;
      CTX_.drawImage(img, sx, sy, cropWidth, cropHeight, 0, 0, W_, H_);
    }
    CTX_.restore();
    return true;
  }

  /**
   * Save art under a name, so `sprite.texture = name` finds it next run.
   *
   * The host bridge caps a value at 64 KB (the host sets the total), which
   * is why this is for small pixel art rather than photographs. A 32x32 PNG
   * data URL is about 1-2 KB.
   */
  function saveTexture(name, dataUrl, opts) {
    if (typeof name !== 'string' || !name) {
      throw new Error('saveTexture(name, dataUrl): name must be a non-empty string');
    }
    if (typeof dataUrl !== 'string' || dataUrl.slice(0, 5) !== 'data:') {
      throw new Error("saveTexture(name, dataUrl): dataUrl must be a 'data:' URL");
    }
    storeItem(TEX_PREFIX_ + name, dataUrl);

    // The meta record: frames (a strip), hitbox (Sprite._syncHitbox) and smooth
    // (image smoothing stays on). A still with none of them has no record, and
    // saving one OVER an animation must drop the old frame count, or the still
    // gets sliced into N pieces and only a sliver ever draws.
    const meta = {};
    // frames > 1 means dataUrl is a horizontal strip of that many frames.
    const frames = opts ? Math.floor(opts.frames) : 1;
    if (frames > 1) {
      meta.frames = frames;
      meta.frameDelay = Math.max(1, Math.floor(opts.frameDelay) || 4);
      meta.delays = Array.isArray(opts.delays) && opts.delays.length === frames
        ? opts.delays.map(function (d) { return Math.max(1, Math.floor(d) || 1); })
        : null;
    }
    // hitbox: { w, h, mask }, a w x h grid of '1' (solid) and '0' (empty),
    // row by row. Checked when a sprite uses it, so a bad one is just ignored.
    if (opts && opts.hitbox && typeof opts.hitbox === 'object') {
      meta.hitbox = { w: opts.hitbox.w, h: opts.hitbox.h, mask: opts.hitbox.mask };
    }
    if (opts && opts.smooth === true) meta.smooth = true;
    if (Object.keys(meta).length) storeItem(TEXMETA_PREFIX_ + name, meta);
    else removeItem(TEXMETA_PREFIX_ + name);
    ART_CACHE_.delete(dataUrl);   // redrawn under the same name: decode again
  }

  function deleteTexture(name) {
    removeItem(TEX_PREFIX_ + name);
    removeItem(TEXMETA_PREFIX_ + name);
  }

  // ---- sprite -----------------------------------------------------------

  // A live vector: reads/writes the underlying Box2D body on every axis access,
  // so `player.vel.x = 3` and `player.pos.y += 5` work exactly like the reference API.
  // The four collider types, by every spelling a sketch might use: the full
  // word in any case ('Static'), p5play's one-letter form ('s'), and the
  // STA/DYN/KIN constants (which are already the full words). Anything else
  // throws, naming the four -- a typo like 'statik' used to be stored as-is
  // and handed to planck, which treated it as a dynamic body, silently.
  const COLLIDERS_ = { dynamic: 'dynamic', static: 'static', kinematic: 'kinematic', none: 'none',
    d: 'dynamic', s: 'static', k: 'kinematic', n: 'none' };
  function _colliderName(v, where) {
    const k = typeof v === 'string' ? v.toLowerCase() : null;
    if (k !== null && Object.prototype.hasOwnProperty.call(COLLIDERS_, k)) return COLLIDERS_[k];
    throw new TypeError(`${where}: the collider must be 'dynamic', 'static', 'kinematic' or 'none', not ${JSON.stringify(v)}`);
  }
  // 'box' is p5play's name for a rectangle.
  function _shapeName(v) {
    const k = typeof v === 'string' ? v.toLowerCase() : null;
    if (k === 'circle') return 'circle';
    if (k === 'rect' || k === 'box') return 'rect';
    throw new TypeError(`sprite.shape must be 'circle' or 'rect', not ${JSON.stringify(v)}`);
  }

  // sprite.origin (#163): which point of the sprite its x and y mean. Every
  // name in a sketch is lower-cased and stripped of spaces, - and _ first
  // ('top-left' and 'topLeft' are one name). The pair is the point's place in
  // the sprite's box: -1 left/top, 0 middle, 1 right/bottom.
  const ORIGIN_NAMES_ = {
    center: 'center', centre: 'center', corner: 'corner', topleft: 'corner', top: 'top', topright: 'topRight',
    left: 'left', right: 'right', bottomleft: 'bottomLeft', bottom: 'bottom', bottomright: 'bottomRight',
  };
  const ORIGIN_VEC_ = {
    center: [0, 0], corner: [-1, -1], top: [0, -1], topRight: [1, -1], left: [-1, 0],
    right: [1, 0], bottomLeft: [-1, 1], bottom: [0, 1], bottomRight: [1, 1],
  };
  function _originName(v, where) {
    const k = typeof v === 'string' ? v.toLowerCase().replace(/[\s_-]/g, '') : null;
    if (k !== null && Object.prototype.hasOwnProperty.call(ORIGIN_NAMES_, k)) return ORIGIN_NAMES_[k];
    throw new TypeError(`${where} must be 'center', 'corner' (or 'topLeft'), 'top', 'topRight', 'left', 'right', 'bottomLeft', 'bottom' or 'bottomRight', like sprite.origin = 'corner', not ${_show(v)}`);
  }

  // sprite.textureFit (#164): how a picture fills its sprite.
  function _fitName(v, where) {
    const k = typeof v === 'string' ? v.trim().toLowerCase() : null;
    if (k === 'stretch' || k === 'cover' || k === 'contain') return k;
    throw new TypeError(`${where} must be 'stretch', 'cover' or 'contain', like sprite.textureFit = 'cover', not ${_show(v)}`);
  }

  // sprite.tint (#165): a CSS colour string, or null for none.
  function _tintName(v, where) {
    if (v === null || v === undefined) return null;
    const ok = typeof v === 'string' && v.trim() !== '' &&
      !(global.CSS && global.CSS.supports && !global.CSS.supports('color', v.trim()));
    if (!ok) throw new TypeError(`${where} must be a colour in quotes, like sprite.tint = 'lightblue' or 'rgba(0, 0, 255, 0.4)', or null for none, not ${_show(v)}`);
    return v.trim();
  }
  // Separate scratch pairs for tint-only drawing and filtering. A tint can draw
  // a picture whose pixels the browser won't let a filter read.
  const ART_SCRATCH_MAX_ = 2048;
  const TINT_SCRATCH_ = [null, null];
  const FILTER_SCRATCH_ = [null, null];
  function _artScratch(pool, i, w, h) {
    let t = pool[i];
    if (!t) {
      const canvas = document.createElement('canvas');
      const readPixels = pool === FILTER_SCRATCH_ && i === 0;
      t = pool[i] = { canvas, ctx: canvas.getContext('2d', readPixels ? { willReadFrequently: true } : undefined) };
    }
    if (t.canvas.width < w) t.canvas.width = w;
    if (t.canvas.height < h) t.canvas.height = h;
    t.ctx.setTransform(1, 0, 0, 1, 0, 0);
    t.ctx.globalAlpha = 1;
    t.ctx.globalCompositeOperation = 'source-over';
    t.ctx.imageSmoothingEnabled = true;
    t.ctx.clearRect(0, 0, w, h);
    return t;
  }

  // `sprite.vel = createVector(3, 0)`, `sprite.pos = {x, y}`, `[x, y]`: the
  // numbers to copy INTO a live vector. Assigning used to swap the live proxy
  // for the plain object, so the sprite stopped answering to physics with no
  // error. Anything without two numbers is refused in plain words.
  function _vecParts(v, where) {
    // Number.isFinite, not typeof: a NaN or Infinity copied into the physics
    // body would make the sprite vanish with no error.
    if (Array.isArray(v) && v.length >= 2 && Number.isFinite(v[0]) && Number.isFinite(v[1])) return [v[0], v[1]];
    if (v && typeof v === 'object' && Number.isFinite(v.x) && Number.isFinite(v.y)) return [v.x, v.y];
    throw new TypeError(`${where} must be a point with x and y, like createVector(3, 0), {x: 3, y: 0} or [3, 0], not ` +
      (Array.isArray(v) ? `[${v.map(_show).join(', ')}]`
        : v && typeof v === 'object' ? `{x: ${_show(v.x)}, y: ${_show(v.y)}}` : _show(v)));
  }

  // ---- numbers and points, checked in one place ----------------------------
  // Every number a sketch writes into the engine (a position, a speed, a
  // rotation, a size, gravity) goes through _num, so a typo such as
  // `player.vel.x = speed` with speed never set is refused in plain words
  // naming what was written, instead of putting NaN into the physics and
  // making the sprite vanish with no error.
  const _show = (v) => (typeof v === 'string' ? JSON.stringify(v) : String(v));
  // `example` is a line the student could copy; it defaults to `where = 3`.
  function _num(v, where, example = `${where} = 3`) {
    if (!Number.isFinite(v)) throw new TypeError(`${where} must be a number, like ${example}, not ${_show(v)}`);
    return v;
  }
  // A size may be Infinity (a floor that never ends; the collider keeps its
  // last good size, see _buildFixture), but never NaN or a word.
  function _size(v, where, example = `${where} = 40`) {
    if (typeof v !== 'number' || Number.isNaN(v)) throw new TypeError(`${where} must be a number, like ${example}, not ${_show(v)}`);
    return v;
  }
  // Vector maths, shared by createVector()'s vectors and a sprite's live
  // pos/vel (and world.gravity), so the two cannot behave differently. `what`
  // is the call as the sketch wrote it ('v.add()', 'sprite.vel.add()').
  // A point is x, y or {x, y} or [x, y]; a missing number is 0, as in p5.
  function _vNum(n, what, example) {
    if (n === undefined || n === null) return 0;
    if (!Number.isFinite(n)) throw new TypeError(`${what} needs numbers, like ${example}, not ${_show(n)}`);
    return n;
  }
  function _vPoint(x, y, what) {
    const ex = what.replace('()', '(3, 0)');
    if (Array.isArray(x)) return [_vNum(x[0], what, ex), _vNum(x[1], what, ex)];
    if (x && typeof x === 'object') return [_vNum(x.x, what, ex), _vNum(x.y, what, ex)];
    return [_vNum(x, what, ex), _vNum(y, what, ex)];
  }
  function _vFactor(n, what) {
    if (!Number.isFinite(n)) throw new TypeError(`${what} needs one number, like ${what.replace('()', '(2)')}, not ${_show(n)}`);
    return n;
  }
  // Each returns the new [x, y] from the current point c.
  const VEC_MATH_ = {
    set: (c, x, y, w) => _vPoint(x, y, w),
    add: (c, x, y, w) => { const [a, b] = _vPoint(x, y, w); return [c.x + a, c.y + b]; },
    sub: (c, x, y, w) => { const [a, b] = _vPoint(x, y, w); return [c.x - a, c.y - b]; },
    mult: (c, n, _, w) => { n = _vFactor(n, w); return [c.x * n, c.y * n]; },
    div: (c, n, _, w) => {
      n = _vFactor(n, w);
      if (n === 0) throw new TypeError(`${w}: a vector cannot be divided by 0`);
      return [c.x / n, c.y / n];
    },
    normalize: (c) => { const m = Math.hypot(c.x, c.y); return m ? [c.x / m, c.y / m] : [c.x, c.y]; },
  };
  function _vDist(c, o, what) {
    const [ox, oy] = o && typeof o === 'object' ? (Array.isArray(o) ? o : [o.x, o.y]) : [];
    if (!Number.isFinite(ox) || !Number.isFinite(oy)) {
      throw new TypeError(`${what} needs another point with an x and a y, like ${what.replace('()', '(enemy.pos)')}`);
    }
    return Math.hypot(c.x - ox, c.y - oy);
  }

  // `name` is how a sketch writes it ('sprite.vel', 'world.gravity'), for the error message.
  function liveVec(read, write, name) {
    // One axis at a time too: player.vel.x = speed with speed never set
    // would put NaN into the physics body and the sprite would vanish.
    const v = {
      get x() { return read().x; },
      get y() { return read().y; },
      set x(n) { const c = read(); write(_num(n, `${name}.x`), c.y); },
      set y(n) { const c = read(); write(c.x, _num(n, `${name}.y`)); },
    };
    // Both axes in one write, for whole-vector assignment (so a velocity is
    // never judged half old, half new by the speed-cap note).
    Object.defineProperty(v, '_write', { value: write, enumerable: false });
    // The Vector methods (the same VEC_MATH_ as createVector()'s), so
    // sprite.vel.set(0, 0), pos.add(...) and friends work on the live vector.
    // Each change is one write; each returns the live vector.
    const methods = {
      copy() { const c = read(); return new Vector(c.x, c.y); },
      mag() { const c = read(); return Math.hypot(c.x, c.y); },
      dist(o) { return _vDist(read(), o, `${name}.dist()`); },
    };
    for (const k of Object.keys(VEC_MATH_)) {
      methods[k] = function (a, b) { const [x, y] = VEC_MATH_[k](read(), a, b, `${name}.${k}()`); write(x, y); return v; };
    }
    for (const [k, fn] of Object.entries(methods)) Object.defineProperty(v, k, { value: fn, enumerable: false });
    return v;
  }

  // Merge equal horizontal spans across rows. The resulting boxes are disjoint
  // and preserve concave edges, gaps and disconnected parts of the pixel mask.
  //
  // The boxes for a saved texture's hitbox, or null when it has none (a
  // built-in texture, a plain saved one, or a broken mask). Only a texture the
  // student SAVED counts, like _textureMeta and _textureSmooth: a meta record
  // left behind without its picture is not a hitbox.
  //
  // Cached by the stored meta text, so a sketch that switches textures every
  // frame (walk / fire / walk) reads the store but never re-parses a mask, and
  // the same meta always hands back the SAME array, which is how
  // Sprite._syncHitbox() knows nothing changed and leaves the collider alone.
  // A re-save with a new mask is new text, so it is parsed afresh. The boxes
  // are shared between sprites and never changed after they are made.
  const HITBOX_CACHE_ = new Map();
  function _textureHitbox(name) {
    if (typeof name !== 'string') return null;
    // The small meta record first: most textures (every built-in) have none,
    // and then the picture itself is never read.
    const raw = _storedItem(TEXMETA_PREFIX_ + name);
    if (raw === null || raw === undefined || !_savedTextureSrc(name)) return null;
    if (HITBOX_CACHE_.has(raw)) return HITBOX_CACHE_.get(raw);
    const boxes = _parseHitbox(raw, (n, most) => _warnOnce('hitbox:' + name,
      `The hitbox of the texture '${name}' is made of ${n} rectangles and a sprite uses at most ${most}, so it is a plain box instead. ` +
      `Paint bigger solid areas (the texture editor's Simplify does that) and save it again.`));
    if (HITBOX_CACHE_.size >= 256) HITBOX_CACHE_.clear();
    HITBOX_CACHE_.set(raw, boxes);
    return boxes;
  }
  function _parseHitbox(raw, tooMany) {
    let meta;
    try { meta = JSON.parse(raw); } catch { return null; }
    if (typeof meta === 'string') {
      try { meta = JSON.parse(meta); } catch { return null; }
    }
    const hitbox = meta?.hitbox;
    if (!hitbox) return null;
    const { w, h, mask } = hitbox;
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > 128 || h > 128 ||
        typeof mask !== 'string' || mask.length !== w * h || /[^01]/.test(mask)) return null;
    const boxes = [];
    let previous = new Map();
    for (let y = 0; y < h; y++) {
      const row = new Map();
      for (let x = 0; x < w;) {
        if (mask[y * w + x] === '0') { x++; continue; }
        const left = x;
        while (x < w && mask[y * w + x] === '1') x++;
        const span = left * (w + 1) + x;
        let box = previous.get(span);
        if (box) box.bottom = (y + 1) / h - 0.5;
        else {
          box = { left: left / w - 0.5, right: x / w - 0.5, top: y / h - 0.5, bottom: (y + 1) / h - 0.5 };
          boxes.push(box);
        }
        row.set(span, box);
      }
      previous = row;
    }
    if (!boxes.length) return null;
    // A hitbox is one physics shape per rectangle, and a 64 x 64 mask can never make more than 2048 of them (a checkerboard),
    // so that is as many as were ever possible. A 128 x 128 mask could make 8192, so past 2048 it is refused rather than
    // letting a picture shared in a class slow every game that uses it (shCode #191).
    const MOST = 2048;
    if (boxes.length > MOST) { if (tooMany) tooMany(boxes.length, MOST); return null; }
    for (const box of boxes) Object.freeze(box);
    return Object.freeze(boxes);
  }

  const WARNED_ANIS_ = new Set();
  // Do any of the shapes in `a` touch any in `b`? `exact(af, bf)` is the real test. It costs far more than comparing
  // two boxes, and a sprite with a texture hitbox has hundreds of shapes, so (a) the shapes' own boxes (planck keeps
  // them, `getAABB`) are compared first, (b) the shapes that are not even inside the OTHER sprite's overall box are never
  // looked at again, and (c) only the shapes left are tested against each other. The answer is the same as testing every
  // pair: a shape cannot touch another whose box it does not touch. Every pair of sprites whose boxes overlap is tested
  // once a frame (_updateOverlaps), and a hitbox map's box covers the whole world, so before this a six-wall scene with
  // 230 shapes each ran at 2 fps with nothing moving.
  function _shapesOverlap(a, b, exact) {
    const box = (f) => (f.m_proxyCount > 0 ? f.m_proxies[0].aabb : null);
    const ab = a.map(box), bb = b.map(box);
    if (ab.includes(null) || bb.includes(null)) {
      return a.some((af) => b.some((bf) => exact(af, bf))); // a shape with no box (its body is switched off): test it the long way
    }
    const union = (boxes) => {
      let l = Infinity, t = Infinity, r = -Infinity, u = -Infinity;
      for (const { lowerBound: lo, upperBound: hi } of boxes) {
        if (lo.x < l) l = lo.x; if (lo.y < t) t = lo.y; if (hi.x > r) r = hi.x; if (hi.y > u) u = hi.y;
      }
      return { l, t, r, u };
    };
    const ua = union(ab), ub = union(bb);
    if (ua.r < ub.l || ub.r < ua.l || ua.u < ub.t || ub.u < ua.t) return false;
    const inside = (bx, u) => bx.upperBound.x >= u.l && bx.lowerBound.x <= u.r && bx.upperBound.y >= u.t && bx.lowerBound.y <= u.u;
    const ai = [], bi = [];
    for (let i = 0; i < ab.length; i++) if (inside(ab[i], ub)) ai.push(i);
    for (let j = 0; j < bb.length; j++) if (inside(bb[j], ua)) bi.push(j);
    for (const i of ai) {
      const A = ab[i];
      for (const j of bi) {
        const B = bb[j];
        if (A.upperBound.x < B.lowerBound.x || B.upperBound.x < A.lowerBound.x || A.upperBound.y < B.lowerBound.y || B.upperBound.y < A.lowerBound.y) continue;
        if (exact(a[i], b[j])) return true;
      }
    }
    return false;
  }

  class Sprite {
    constructor(x, y, w, h, bodyType) {
      // The reference API constructor-argument dispatch, matched to actual lesson
      // call shapes (audited across all 86 real script.js/solution.js):
      //   new Sprite(x, y)             -> 50x50 square (group-factory shorthand)
      //   new Sprite(x, y, d)          -> circle, diameter d (2.2.6 lab)
      //   new Sprite(x, y, w, h)       -> rect
      //   new Sprite(x, y, w, h, type) -> rect + bodyType ('static'|'kinematic'|'dynamic')
      //   new Sprite(x, y, d, type)    -> circle + bodyType (a string where h
      //                                   would be can only be a type)
      //   new Sprite()                 -> 50x50 square where the camera is looking
      if (typeof h === 'string' && bodyType === undefined) { bodyType = h; h = undefined; }
      if (x === undefined && y === undefined) { x = camera.x; y = camera.y; }
      const sig = 'new Sprite(x, y, w, h, collider)';
      // x and y are both needed (new Sprite() with neither puts it where the
      // camera looks); w and h may be left out (a 50x50 box, or a circle when
      // only w is given) but never NaN or a word. Checked before the physics
      // body exists, so new Sprite(x, 100) with x never set says so instead
      // of making a sprite that is nowhere.
      const ex = 'new Sprite(200, 150, 40, 40)';
      if (typeof w === 'string' && /^(static|dynamic|kinematic|none)$/i.test(w)) {
        throw new TypeError(`${sig}: w must be a number. A collider name like ${_show(w)} goes after the size: ` +
          `new Sprite(200, 150, 40, 40, ${_show(w)})`);
      }
      _num(x, `${sig}: x`, ex);
      _num(y, `${sig}: y`, ex);
      if (w !== undefined) _size(w, `${sig}: w`, ex);
      if (h !== undefined) _size(h, `${sig}: h`, ex);
      let isCircle = false;
      if (w !== undefined && h === undefined) { isCircle = true; h = w; }
      else if (w === undefined) { w = 50; h = 50; }
      if (bodyType !== undefined) bodyType = _colliderName(bodyType, sig);
      const wantsNone = bodyType === 'none'; // applied after the fixture exists, below
      if (wantsNone) bodyType = undefined;

      this._body = _world().createBody({ type: 'dynamic', position: pl.Vec2(x / PXM, y / PXM) });
      this._body.setUserData(this);

      // Plain storage; the public w/h setters rebuild the collider, which
      // cannot happen yet (there is no fixture to rebuild).
      this._w = w;
      this._h = h;
      this.color = 'deeppink';
      this.layer = 0;
      this.visible = true;
      // .scale.x / .scale.y write through to the collider (shCode #189), so the
      // `s.scale.x = -1` form and the `s.scale = 2` form both reach it.
      this._sx = 1; this._sy = 1;
      this._scale = Object.defineProperties({}, {
        x: { enumerable: true, get: () => this._sx, set: (v) => { this._sx = v; this._scaleCollider(); } },
        y: { enumerable: true, get: () => this._sy, set: (v) => { this._sy = v; this._scaleCollider(); } },
      });
      // true pins this sprite to the screen instead of the world — it ignores
      // the camera and draws after everything else. For HUDs. See render().
      this.screenSpace = false;
      this.stroke = null;
      this.strokeWeight = 1;
      this.ani = null;
      this._anis = null;
      this._img = null;
      this._emoji = null;
      this._texture = null;  // the NAME, when the art came from `.texture`
      this._hitbox = null;   // the texture's hitbox boxes in use, see _syncHitbox()
      this._hitboxOff = false; // useTextureHitbox(false) was called
      this._groups = []; // every Group this sprite currently belongs to (incl. allSprites)
      this._origin = 'center'; // which point x and y mean, see `origin`
      this._textureFit = 'stretch'; // how a picture fills the sprite, see `textureFit`
      this._tint = null; // a colour multiplied over the picture, see `tint`
      this._artFilter = null;

      // real p5play Sprite surface (D2: add the knob, keep moSHion's current
      // effective default so no existing sketch changes behavior).
      this.text = null;
      this.textColor = 'white';
      this.textSize = 16;
      this._textStroke = null;
      this._textStrokeWeight = null;
      this.opacity = 1;
      this.debug = false;
      this._direction = 0; // cached heading (deg) so it survives a zero-speed moment
      this._surfaceSpeed = 0; // px/frame, re-applied to every active contact each frame — see surfaceSpeed
      this._joints = []; // every Joint currently attached to this sprite — see `joints`
      this.autoDraw = true;
      this.autoUpdate = true;
      this._prevPos = null; // snapshotted once per frame in loop() — see prevPos
      this._prevRotation = null;

      // raw physics knobs — getters/setters below rebuild the fixture on change
      this._shape = isCircle ? 'circle' : 'rect';
      this._bodyType = bodyType || 'dynamic';
      this._sensor = false; // true when collider = 'none' (sensor, no collision response)
      this._bounciness = 0;
      this._friction = 0;
      // D2/D1: expose density, defaulted to moSHion's current hardcoded 1 —
      // NOT p5play's 5 (that default is a deliberate curriculum choice, see
      // DECISIONS.md D1; only the capability is new, not the default).
      this._density = 1;
      this._buildFixture();
      if (wantsNone) this.collider = 'none';

      // x and y are where the sprite's ORIGIN is (`origin`, the middle unless
      // the sketch says otherwise), so this read and write is the only place
      // that knows about it. Everything inside the engine that means "where
      // the body is" (hit tests, drawing, joints, culling) asks _centre().
      this._pos = liveVec(
        () => {
          const p = this._body.getPosition();
          if (this._origin === 'center') return { x: p.x * PXM, y: p.y * PXM };
          const o = this._originOffset();
          return { x: p.x * PXM + o[0], y: p.y * PXM + o[1] };
        },
        (x, y) => {
          if (this._origin === 'center') { this._body.setPosition(pl.Vec2(x / PXM, y / PXM)); return; }
          const o = this._originOffset();
          this._body.setPosition(pl.Vec2((x - o[0]) / PXM, (y - o[1]) / PXM));
        },
        'sprite.pos',
      );
      // planck (Box2D) clamps a body's per-step translation to 2 metres —
      // its anti-tunnelling safety, so a fast body can't skip through a
      // thin wall between physics steps. At PXM=30 that's a ceiling of
      // 60 px/frame: setting vel.x = 900 settles to 60 by the next step.
      // The ceiling is `world.maxSpeed` (one global, default 60, opt-in to
      // raise -- see its definition for the cost); setting a speed past it
      // warns once per run, naming that knob, instead of failing silently.
      this._vel = liveVec(
        () => { const v = this._body.getLinearVelocity(); return { x: v.x * PXM / FPS, y: v.y * PXM / FPS }; },
        (x, y) => { noteSpeed_(x, y); this._body.setLinearVelocity(pl.Vec2(x * FPS / PXM, y * FPS / PXM)); },
        'sprite.vel',
      );

      ALL_.push(this);
      allSprites.push(this);
    }

    _buildFixture() {
      if (this._hitboxFixtures) {
        // planck also works the mass out again after EVERY shape removed. The mass is worked out once, when the new shapes are
        // in (below), so those repeats are switched off for this body while its old shapes go.
        const body = this._body;
        body.resetMassData = () => {};
        try { for (const fixture of this._hitboxFixtures) body.destroyFixture(fixture); } finally { delete body.resetMassData; }
        this._hitboxFixtures = null;
      } else if (this._fixture) { this._body.destroyFixture(this._fixture); }
      // The collider's size follows w/h, but only through sizes a collider
      // can have: a size of 0, NaN or Infinity changes the drawing and leaves
      // the collider at its last good size (planck has no infinite or empty
      // box). A negative size is drawn mirrored; the collider uses its size.
      const okSize = (v) => typeof v === 'number' && Number.isFinite(v) && v !== 0;
      if (okSize(this._w)) this._physW = Math.abs(this._w);
      if (okSize(this._h)) this._physH = Math.abs(this._h);
      // The collider follows .scale (shCode #189): a sprite drawn 3 times bigger
      // is hit 3 times bigger. A negative scale only mirrors the art, so the
      // collider uses its size. A circle has one radius, so it takes the larger
      // axis; a box takes each axis for itself.
      const [kx, ky] = this._colK();
      this._colScale = kx + ',' + ky;
      const pw = (this._physW || 1) * kx, ph = (this._physH || 1) * ky;
      const r = (this._physW || 1) * Math.max(kx, ky) / 2 / PXM;
      const hw = pw / 2 / PXM;
      const hh = ph / 2 / PXM;
      const shape = this._shape === 'circle' ? pl.Circle(r) : pl.Box(hw, hh);
      const fd = {
        shape,
        density: this._bodyType === 'dynamic' ? this._density : 0,
        friction: this._friction,
        restitution: this._bounciness,
        isSensor: !!this._sensor,
      };
      if (this._hitbox) {
        const ySign = ORIGIN_ === 'math' ? -1 : 1;
        // planck works the body's mass out again after EVERY shape it is given, so a few hundred shapes cost the square of
        // that. They are made with no density and given theirs afterwards, then the mass is worked out once.
        this._hitboxFixtures = this._hitbox.map(({ left, right, top, bottom }) => {
          const center = pl.Vec2((left + right) * hw, (top + bottom) * hh * ySign);
          return this._body.createFixture({ ...fd, density: 0, shape: pl.Box((right - left) * hw, (bottom - top) * hh, center) });
        });
        if (fd.density > 0) {
          for (const fixture of this._hitboxFixtures) fixture.setDensity(fd.density);
          this._body.resetMassData();
        }
        this._fixture = this._hitboxFixtures[0];
      } else {
        this._fixture = this._body.createFixture(fd);
      }
      this._body.setType(this._bodyType);
    }

    // A texture's painted hitbox is the sprite's collider AUTOMATICALLY
    // (2026-12-02): whenever the texture showing changes, this puts the new
    // texture's hitbox in, or the ordinary box / circle back when the new
    // texture has none (or the sprite has no texture any more). Called by every
    // place that changes _texture. It rebuilds the collider only when the boxes
    // really change: the cache hands back the same array for the same meta, so
    // setting the same texture again, or a texture with no hitbox on a sprite
    // that had none, never touches the physics. That is what keeps a sprite
    // with no hitbox texture exactly as it was before this existed.
    //
    // A rebuild keeps everything _buildFixture() always kept (collider type,
    // 'none' as a sensor, bounciness, friction, density, size, velocity,
    // rotation lock). planck finds the new fixture's contacts at the start of
    // the next step, so colliding() counts carry on rather than restarting.
    // A dynamic sprite's mass follows the hitbox's area (density x area), as
    // it did with useTextureHitbox().
    _syncHitbox() {
      const boxes = this._hitboxOff || !this._texture ? null : _textureHitbox(this._texture);
      if (boxes === (this._hitbox || null)) return;
      this._hitbox = boxes;
      if (!this._dead) this._buildFixture();
    }

    // useTextureHitbox(false): this sprite ignores texture hitboxes from now
    // on, whatever texture it gets later, and goes back to its ordinary
    // collider. Returns true.
    // useTextureHitbox() / (true): texture hitboxes count again, and the
    // current texture's is put in at once. Returns true when the sprite now
    // collides with a texture hitbox, false when its texture has none (or it
    // has no texture); it still switches back on, so a later texture with a
    // hitbox is used. Calling it on a sprite whose hitbox is already in use
    // changes nothing (it was the only way to get one before 2026-12-02, so
    // older sketches still call it).
    useTextureHitbox(enabled = true) {
      this._hitboxOff = !enabled;
      this._syncHitbox();
      return enabled ? !!this._hitbox : true;
    }

    // w/h: the size, and the collider's size. They were plain fields, so
    // `ball.w = 200` drew a 200px sprite around a 20px collider -- and a group
    // default (`walls.w = 80`) did the same to every member. Setting either
    // now rebuilds the collider, as `diameter` always did. A circle has one
    // size, so on a circle setting either one sets both.
    get w() { return this._w; }
    set w(v) {
      const keep = this._originKeep();
      this._w = _size(v, 'sprite.w');
      if (this._shape === 'circle') this._h = v;
      this._buildFixture();
      this._originRestore(keep);
    }
    get h() { return this._h; }
    set h(v) {
      const keep = this._originKeep();
      this._h = _size(v, 'sprite.h');
      if (this._shape === 'circle') this._w = v;
      this._buildFixture();
      this._originRestore(keep);
    }

    // origin (#163): which point of the sprite its x and y mean. 'center' (the
    // default), 'corner' (also 'topLeft'), 'top', 'topRight', 'left', 'right',
    // 'bottomLeft', 'bottom' or 'bottomRight': a point on the sprite's box (a
    // circle's box is its diameter square). The physics body, the collider,
    // drawing, overlaps and joints all stay on the whole sprite; only the
    // numbers x, y, pos (and what moves by them: moveTowards, distanceTo...)
    // are the origin point's.
    //   * Setting it on a sprite that exists changes nothing on screen: x and y
    //     now read as the new point, and writing them moves the sprite by it.
    //   * As a group default, new group.Sprite(x, y, w, h) puts the ORIGIN
    //     point at x, y (so a 'corner' group is made from the top-left).
    //   * Rotation turns the sprite about its middle and the origin point goes
    //     round with it (x and y change as it turns).
    //   * Changing w or h keeps the origin point still and moves the middle,
    //     so a bar with origin 'left' grows to the right.
    // In 'math' mode (y up) 'top' is the larger y. A value that is not a string
    // is kept as a plain field, as `mouse` is, so a sketch's own `origin` field
    // still works; a string that is not an origin name throws.
    get origin() { return this._origin; }
    set origin(v) {
      if (typeof v !== 'string') {
        Object.defineProperty(this, 'origin', { value: v, writable: true, configurable: true, enumerable: true });
        return;
      }
      this._origin = _originName(v, 'sprite.origin');
      this._prevPos = null; // the point moved, not the sprite: no phantom jump in prevPos
    }
    // The body's own centre, in pixels: what the engine means by "where the sprite is".
    _centre() { const p = this._body.getPosition(); return { x: p.x * PXM, y: p.y * PXM }; }
    // From the centre to the origin point, in pixels, turned with the sprite.
    // `k` is the scale the offset is for; only a scale change in progress passes it.
    _originOffset(k) {
      const f = ORIGIN_VEC_[this._origin];
      const [kx, ky] = k || this._colK();
      const lx = f[0] * (this._physW || 0) * kx / 2;
      const ly = f[1] * (this._physH || 0) * ky / 2 * (ORIGIN_ === 'math' ? -1 : 1);
      const a = this._body.getAngle();
      if (a === 0) return [lx, ly];
      const c = Math.cos(a), s = Math.sin(a);
      return [lx * c - ly * s, lx * s + ly * c];
    }
    // A size change keeps the origin point where it is (null: nothing to keep).
    _originKeep() { return this._origin === 'center' ? null : { x: this.x, y: this.y }; }
    _originRestore(p) { if (p) this._pos._write(p.x, p.y); }

    get shape() { return this._shape; }
    set shape(s) { this._shape = _shapeName(s); this._buildFixture(); }
    // .body and .physicsType are other names for .collider -- one setting,
    // read and written the same way under all three names. (`body` used to
    // write the body type without clearing 'none', so `s.collider = 'none';
    // s.body = 'static'` still read back 'none'.)
    get body() { return this.collider; }
    set body(t) { this.collider = t; }
    get bounciness() { return this._bounciness; }
    set bounciness(v) { this._bounciness = _num(v, 'sprite.bounciness'); this._buildFixture(); }
    get friction() { return this._friction; }
    set friction(v) { this._friction = _num(v, 'sprite.friction'); this._buildFixture(); }
    // density (D2): fixture density in Box2D units — rebuilds the fixture,
    // same convention as bounciness/friction above.
    get density() { return this._density; }
    set density(v) { this._density = _num(v, 'sprite.density'); this._buildFixture(); }

    // real p5play Sprite surface: mass reads straight off the planck body;
    // setting it scales density so the resulting fixture mass matches
    // (planck has no direct "set mass" — mass is a function of density and
    // shape area). A static/kinematic sprite has 0 mass (0 density) and a
    // mass assignment on one is a no-op, matching real physics.
    get mass() { return this._body.getMass(); }
    set mass(m) {
      _num(m, 'sprite.mass');
      const current = this._body.getMass();
      if (current > 0) this.density = this._density * (m / current);
    }

    // ---- physics knobs (SPEC-surface #1) — thin get/set facades over the
    // planck Body/Fixture calls named in each comment. Ported 1:1 from
    // the reference implementation's own get/set pairs (drag ~1835, rotationDrag ~1988,
    // rotationLock ~1996, gravityScale ~2371, isSuperFast ~1873,
    // allowSleeping ~1603, physicsEnabled ~1622, physicsType ~1632); none of
    // these change any EXISTING getter, so no prior sketch is affected.
    get drag() { return this._body.getLinearDamping(); }
    set drag(v) { this._body.setLinearDamping(_num(v, 'sprite.drag')); }
    get rotationDrag() { return this._body.getAngularDamping(); }
    set rotationDrag(v) { this._body.setAngularDamping(_num(v, 'sprite.rotationDrag')); }
    get rotationLock() { return this._body.isFixedRotation(); }
    set rotationLock(v) {
      this._body.setFixedRotation(v);
      if (v) this._body.setAngularVelocity(0);
    }
    // rotationSpeed is the reference API's OWN name for this file's angularVelocity
    // (deg/frame) — a literal alias, both stay live (the reference implementation).
    get rotationSpeed() { return this.angularVelocity; }
    set rotationSpeed(v) { this.angularVelocity = _num(v, 'sprite.rotationSpeed'); }
    get gravityScale() { return this._body.getGravityScale(); }
    set gravityScale(v) { this._body.setGravityScale(_num(v, 'sprite.gravityScale')); }
    applyTorque(t) { this._body.applyTorque(_num(t, 'sprite.applyTorque(t): t', 'sprite.applyTorque(5)'), true); }
    // Force scaled by this sprite's own mass, so the same fx/fy accelerates
    // every sprite equally regardless of size (the reference implementation).
    applyForceScaled(fx, fy) {
      _num(fx, 'sprite.applyForceScaled(fx, fy): fx', 'sprite.applyForceScaled(5, 0)'); _num(fy, 'sprite.applyForceScaled(fx, fy): fy', 'sprite.applyForceScaled(5, 0)');
      const m = this.mass;
      this._body.applyForceToCenter(pl.Vec2(fx * m, fy * m), true);
    }
    get sleeping() { return !this._body.isAwake(); }
    set sleeping(v) { this._body.setAwake(!v); }
    get allowSleeping() { return this._body.isSleepingAllowed(); }
    set allowSleeping(v) { this._body.setSleepingAllowed(v); }
    // Continuous collision detection — for a body moving fast enough to
    // tunnel through a thin wall between physics steps (the reference implementation).
    get isSuperFast() { return this._body.isBullet(); }
    set isSuperFast(v) { this._body.setBullet(v); }
    // Recompute mass/inertia from the current fixture's density and shape —
    // needed after directly poking density/shape in a way that should
    // re-derive mass rather than preserve it (the reference implementation simplified;
    // planck's resetMassData() already recenters on the fixture's centroid).
    resetMass() { this._body.resetMassData(); }
    // Read-only, in pixels — the fixture's centroid, which is the origin
    // physics forces/torques actually act around (may differ from .pos for
    // an off-center shape, though every shape here is centered today).
    get centerOfMass() {
      const c = this._body.getWorldCenter();
      return { x: c.x * PXM, y: c.y * PXM };
    }
    // 'dynamic' | 'static' | 'kinematic' | 'none' — the taught name for
    // .collider (2.3.x); same underlying bodyType, just the reference API's spelling.
    get physicsType() { return this.collider; }
    set physicsType(v) { this.collider = v; }
    // false = body stops participating in physics (no forces, no contacts)
    // but keeps drawing — planck's setActive (the reference implementation).
    get physicsEnabled() { return this._body.isActive(); }
    set physicsEnabled(v) { this._body.setActive(v); }
    // Conveyor-belt tangent speed, px/frame — same unit convention as vel
    // (see units table, top of file). Box2D/planck's tangentSpeed does NOT
    // live on the Fixture the spec's table suggested — grepping
    // planck.min.js turns up exactly one setTangentSpeed/getTangentSpeed
    // pair, both on Contact2.prototype (the live touching-pair object), not
    // on Fixture. There is no persistent per-fixture slot to write once at
    // creation; it has to be re-applied to every ACTIVE contact this sprite
    // is part of, every frame. Stored here and applied in _updateContacts()
    // below, which already walks the live contact list once per frame for
    // colliding()/collides()/collided() — see the comment there.
    get surfaceSpeed() { return this._surfaceSpeed; }
    set surfaceSpeed(v) { this._surfaceSpeed = v; }
    // planck has no rolling-resistance concept (it's an arcade-physics idea,
    // not a Box2D one) — implemented as a plain alias of `drag` (overall
    // linear damping) rather than skipped, so `sprite.rollingResistance = x`
    // does SOMETHING sensible instead of silently no-oping. Argued in the
    // build report per the spec's invitation to make this call either way.
    get rollingResistance() { return this.drag; }
    set rollingResistance(v) { this.drag = _num(v, 'sprite.rollingResistance'); }

    // speed/direction: a polar view onto .vel (magnitude px/frame, heading
    // degrees — 0 = right, matching .rotation's convention). Setting one
    // preserves the other. direction is cached in _direction so it survives
    // a momentary zero-speed frame (atan2(0,0) would otherwise reset it).
    get speed() { return Math.hypot(this.vel.x, this.vel.y); }
    set speed(s) {
      _num(s, 'sprite.speed');
      const rad = (this.direction * Math.PI) / 180;
      this.vel.x = Math.cos(rad) * s;
      this.vel.y = Math.sin(rad) * s;
    }
    get direction() {
      if (Math.hypot(this.vel.x, this.vel.y) > 1e-6) {
        this._direction = (Math.atan2(this.vel.y, this.vel.x) * 180) / Math.PI;
      }
      return this._direction;
    }
    set direction(deg) {
      _num(deg, 'sprite.direction');
      const speed = this.speed;
      this._direction = deg;
      const rad = (deg * Math.PI) / 180;
      this.vel.x = Math.cos(rad) * speed;
      this.vel.y = Math.sin(rad) * speed;
    }

    // setSpeedAndDirection: set both polar components in one call instead of
    // two assignments that would otherwise each read the OTHER's stale value
    // mid-update (`s.speed = 4; s.direction = 90;` — the speed write already
    // recomputed vel from the OLD direction, so the direction write's own
    // "preserve current speed" then reads a moving target). Not itself a
    // The reference API member; direction is degrees, same convention as .direction.
    setSpeedAndDirection(speed, dir) {
      this._direction = dir;
      const rad = (dir * Math.PI) / 180;
      this.vel.x = Math.cos(rad) * speed;
      this.vel.y = Math.sin(rad) * speed;
    }

    // isMoving: the reference API's own definition, exactly (the reference implementation) —
    // `vel.x != 0 || vel.y != 0`. Not a magnitude/epsilon check on purpose:
    // matching the source literally, including its willingness to read true
    // on a physics-noise-sized velocity that hasn't fully settled to zero.
    get isMoving() {
      return this.vel.x != 0 || this.vel.y != 0;
    }

    // heading and bearing (SPEC-surface #2) are deliberately NOT built.
    // Read against the source per lead's request: `heading`'s own
    // getter/setter are asymmetric in the reference API (the reference implementation) — the
    // getter returns a compass STRING (default 'right', the reference implementation) while
    // the setter just forwards to `.direction` (the reference implementation), which
    // only updates that string when it's GIVEN a string, so a later numeric
    // direction write leaves the string stale. `bearing` (the reference implementation) is
    // a plain stored field with no computed behavior at all — a user slot,
    // not a real feature. Lead judged the asymmetry not worth copying
    // blindly; skipped rather than guessed at a "fixed" version.

    // rotationToFace/angleToFace: port of the reference implementation. rotationToFace
    // is the ABSOLUTE angle that would point at (x,y); angleToFace is the
    // SHORTEST SIGNED turn from the current rotation to get there (what you
    // actually add to .rotation, or feed to rotateTo's `speed` step).
    rotationToFace(x, y, facing) {
      const t = this._target(x, y, facing);
      if (t.x === undefined) return 0;
      // The reference API's own "too close to rotate toward" guard (the reference implementation).
      if (Math.abs(t.x - this.x) < 0.01 && Math.abs(t.y - this.y) < 0.01) return 0;
      return this.angleTo(t.x, t.y) + (t.opt || 0);
    }
    angleToFace(x, y, facing) {
      const ang = this.rotationToFace(x, y, facing);
      return (((ang - this.rotation + 540) % 360) - 180);
    }

    // canvasPos: this sprite's position in SCREEN pixels (camera-relative),
    // mirroring mouse.canvasPos above — a HUD element parented to a sprite
    // needs this the same way a HUD hit-test against the cursor does.
    // A screenSpace sprite is drawn WITHOUT the camera transform, so the
    // pixel it appears at is its own x/y. Subtracting the camera from it
    // reported a HUD button at x=-440 while it was plainly visible at x=60.
    // canvasPos means "where is this on screen"; for these it is identity.
    // "On screen" is the fixed frame drawTop() draws in: raw pixels in
    // 'screen' mode, the centred y-up frame with the camera removed in 'math'.
    // sprite.mouse: the mouse as this sprite sees it (shCode #125), the
    // reference API's names. hovering() is true while the pointer is over the
    // sprite, hovers() on the first frame it is, hovered() on the first frame
    // after it left. presses(), pressing() and released() are mouse.presses()
    // and friends for a press that STARTED on this sprite: pressing() stays
    // true while the button is held, even if the pointer slides off, which is
    // what dragging wants; dragging() counts frames like mouse.dragging().
    // Each takes 'left' | 'center' | 'right' or nothing (any button), like
    // mouse. The point test is world.getSpriteAt()'s, so a sprite under
    // another one still counts as hovered; nothing is tracked for a sprite
    // until a sketch first reads its .mouse.
    get mouse() {
      if (!this._mouseApi) {
        const s = this;
        Object.defineProperty(this, '_mouseApi', { configurable: true, enumerable: false, writable: true, value: {
          hovering: () => _mouseOver(s),
          hovers: () => _mouseOver(s) && !s._mHoverPrev,
          hovered: () => !!s._mHoverPrev && !_mouseOver(s),
          presses: (b) => mouse.presses(b) && _mouseOwns(s, _btnSlot(b)),
          pressing: (b) => mouse.pressing(b) && _mouseOwns(s, _btnSlot(b)),
          released: (b) => mouse.released(b) && _mouseOwns(s, _btnSlot(b)),
          dragging: (b) => (_mouseOwns(s, _btnSlot(b || 'left')) ? mouse.dragging(b) : 0),
        } });
        _mouseWatch(s);
      }
      return this._mouseApi;
    }
    // A sketch that already used .mouse as its own field keeps it.
    set mouse(v) { Object.defineProperty(this, 'mouse', { value: v, writable: true, configurable: true, enumerable: true }); }

    get canvasPos() {
      if (this.screenSpace) return { x: this.x, y: this.y };
      const o = _frameOrigin();
      return { x: this.x - o.x, y: this.y - o.y };
    }

    // prevPos/previousPosition, prevRotation/previousRotation: the position
    // and rotation as of the END of the PREVIOUS frame. Snapshotted once per
    // frame in loop()'s post-draw sweep (see the comment there for why it
    // has to happen after this frame's physics/draw, not before) — reading
    // these mid-frame always answers "as of last frame", the same guarantee
    // The reference API gives (the reference implementation, itself just get/set aliases over
    // prevPos/prevRotation — same relationship kept here).
    get prevPos() { return this._prevPos || { x: this.x, y: this.y }; }
    get previousPosition() { return this.prevPos; }
    get prevRotation() { return this._prevRotation ?? this.rotation; }
    get previousRotation() { return this.prevRotation; }

    // Every "move/point at a thing" method below accepts either a pair of
    // numbers or anything with .x/.y (a sprite, mouse, {x,y}) — the reference API does,
    // and `enemy.moveTowards(player)` is the first thing a student writes.
    // Returns null when the target is unusable, so callers can bail.
    _target(x, y, third) {
      if (x !== null && typeof x === 'object') {
        // The cursor sits at (0,0) until the browser reports a position, so
        // `sprite.attractTo(mouse)` on a sketch nobody has touched yet hauls
        // the sprite into the top-left corner. The reference API guards this with
        // mouse.isActive (the reference implementation); no target is better than a wrong one.
        if (x === mouse && !mouse.isActive) return { x: undefined };
        return { x: x.x, y: x.y, opt: y };
      }
      return { x, y, opt: third };
    }

    // moveTowards(x, y, tracking = 0.1): step this fraction of the remaining
    // distance to (x, y) every time it's called (real lesson usage calls it
    // once per update() frame — not a self-driving animation).
    moveTowards(x, y, tracking) {
      const t = this._target(x, y, tracking);
      if (t.x === undefined) return;
      const k = t.opt === undefined ? 0.1 : t.opt;
      this.x += (t.x - this.x) * k;
      this.y += (t.y - this.y) * k;
    }

    // distanceTo / angleTo: the two questions you ask about another sprite
    // before you do anything to it. Both take a pair of numbers or anything
    // with .x/.y.
    //
    // distanceTo is the name 5-3-16-reading-methods-intro uses to TEACH what
    // a method is — with a hand-rolled `class Point { distanceTo(other) }`.
    // A student who learned the word there will type it on a real sprite.
    distanceTo(x, y) {
      const t = this._target(x, y);
      if (t.x === undefined) return NaN;
      return Math.hypot(t.x - this.x, t.y - this.y);
    }
    // Degrees, measured the same way as sprite.rotation and sprite.direction.
    angleTo(x, y) {
      const t = this._target(x, y);
      if (t.x === undefined) return NaN;
      return (Math.atan2(t.y - this.y, t.x - this.x) * 180) / Math.PI;
    }

    // .scale takes either form: `s.scale = 2` for both axes, or
    // `s.scale.x = -1` to mirror one. Both are in use — 6-4-5 and 6-4-19
    // teach the .x form for flipping a sprite to face left, while the docs
    // describe the uniform form.
    //
    // It used to be a plain `{x, y}` object, so `s.scale = 2` replaced it
    // with a number and rendering then called ctx.scale(undefined, undefined).
    // That sets a NaN transform in a real browser and the sprite VANISHES —
    // silently, with nothing thrown. The headless ctx stub accepts the call,
    // which is exactly why no test caught it. Matches the reference API's setter
    // (the reference implementation), which takes a number or an {x,y}.
    // A scale of exactly 0 is the same trap wearing a different hat: 0 is a
    // finite number, so it sails past the harness's NaN guard, but
    // ctx.scale(0, 0) is a degenerate (non-invertible) matrix and a real
    // browser draws nothing after it — the sprite vanishes with no error.
    // The reference API clamps to 0.01 for this reason (the reference implementation). At 0.01 a 40px
    // sprite is 0.4px, visually the same "gone" the student asked for, but
    // the transform stays valid and the next sprite still draws.
    get scale() { return this._scale; }
    set scale(v) {
      const nz = (n, fallback) => (typeof n === 'number' ? (n || 0.01) : fallback);
      if (typeof v === 'number') { this._sx = this._sy = v || 0.01; }
      else if (v) {
        // `[2, 3]` as well as `{x: 2, y: 3}` — the reference API's typings advertise the
        // array form (the reference typings, `set scale(val: number | [] | {x,y})`) and
        // its setter reads val[0]/val[1]. Without this branch the assignment
        // is a silent no-op: no error, no change, nothing to debug.
        this._sx = nz(v.x ?? v[0], this._sx);
        this._sy = nz(v.y ?? v[1], this._sy);
      }
      this._scaleCollider();
    }

    // The collider is as big as the art is drawn (.scale), so a new scale
    // rebuilds it, keeping the origin point still as a w/h change does. Nothing
    // is rebuilt when the sizes did not change (a mirror, or the same scale
    // again), and a tween only rebuilds as the scale really moves.
    _scaleCollider() {
      if (!this._fixture || this._dead) return;
      if (this._colScale === this._colK().join(',')) return;
      // The origin point is read with the scale the collider HAD, then put back
      // after the rebuild, so it does not move when the size changes.
      let keep = null;
      if (this._origin !== 'center') {
        const p = this._body.getPosition(), o = this._originOffset(this._colScale.split(',').map(Number));
        keep = { x: p.x * PXM + o[0], y: p.y * PXM + o[1] };
      }
      this._buildFixture();
      this._originRestore(keep);
      // The foot sensor (jump() / onGround) is placed from the collider's size, so it moves with it. The new sensor has
      // no contacts until the next physics step: `born` makes _standing() ask the sprite's own contacts that frame, so a
      // sprite that pulses its scale never loses a jump to the swap.
      const st = this._jumping;
      if (st && st.feet) { st.feet.remove(); this._makeFeet(st); st.born = FRAME_; }
    }

    // scaleBy multiplies the current scale instead of replacing it, so
    // `s.scaleBy(2)` doubles whatever the sprite is already at. One argument
    // scales both axes. The collider grows with it, as .scale does.
    scaleBy(x, y) {
      if (y === undefined) y = x;
      // Routed through the setter so scaleBy(0) gets the same zero-clamp as
      // `scale = 0`; writing _scale directly would slip past it.
      this.scale = { x: this._scale.x * x, y: this._scale.y * y };
    }

    // The opposite of moveTowards. The reference API DECLARES this (the reference typings (line 910))
    // but ships no implementation for it — verified by grepping the reference implementation,
    // which has attractTo/repelFrom/moveTowards and no moveAway at all. So
    // this is written to the documented meaning rather than ported.
    moveAway(x, y, repel) {
      const t = this._target(x, y, repel);
      if (t.x === undefined) return;
      const k = t.opt === undefined ? 0.1 : t.opt;
      this.x -= (t.x - this.x) * k;
      this.y -= (t.y - this.y) * k;
    }

    // attractTo/repelFrom apply a real force (newtons, like applyForce) toward
    // or away from a point, scaled so the pull is the same strength whatever
    // the distance. Direct port of the reference implementation.
    attractTo(x, y, force) {
      const t = this._target(x, y, force);
      if (t.x === undefined) return;
      const f = t.opt === undefined ? 1 : t.opt;
      const dx = t.x - this.x, dy = t.y - this.y;
      const c = Math.hypot(dx, dy);
      if (c === 0) return; // same point: no direction to pull in
      this.applyForce((dx / c) * f, (dy / c) * f);
    }
    repelFrom(x, y, force) {
      const t = this._target(x, y, force);
      if (t.x === undefined) return;
      this.attractTo(t.x, t.y, -(t.opt === undefined ? 1 : t.opt));
    }

    // rotateTo(angle, speed): step .rotation toward `angle` by at most
    // `speed` degrees (shortest signed direction); with no speed, snap
    // immediately. Real p5play returns a Promise — matched for API parity
    // (`await sprite.rotateTo(...)` doesn't throw) even though the rotation
    // itself already happened synchronously by the time it resolves.
    rotateTo(angle, speed) {
      if (speed === undefined) {
        this.rotation = angle;
      } else {
        const diff = (((angle - this.rotation + 540) % 360) - 180);
        const step = Math.sign(diff) * Math.min(Math.abs(diff), speed);
        this.rotation += step;
      }
      return Promise.resolve(this);
    }

    // tween(property, seconds, target, type, loops): glide one property to a
    // new value over some seconds. See the TWEEN section below for the rules.
    // Returns a promise that resolves true when it reaches the end, false when
    // it was stopped, replaced or the sprite was removed.
    tween(property, seconds, target, type, loops) { return _tweenStart(this, property, seconds, target, type, loops); }
    // true while a tween is running: of that property, or (no argument) of any.
    tweening(property) { return _tweenActive(this, property); }
    // Stops the tween of that property (or every tween) where it is.
    stopTween(property) { _tweenStop(this, property); }

    // rotateTowards(angle | target, tracking = 0.1): unlike rotateTo, this
    // does NOT snap or step the rotation directly — it sets a spin speed
    // proportional to how far there is left to turn, so the sprite eases
    // round over several frames. The reference API sets .rotationSpeed (the reference implementation);
    // moSHion's equivalent unit is angularVelocity, also degrees per frame.
    rotateTowards(angle, tracking) {
      let target = angle, k = tracking;
      if (angle !== null && typeof angle === 'object') {
        target = (Math.atan2(angle.y - this.y, angle.x - this.x) * 180) / Math.PI;
        k = tracking;
      }
      if (target === undefined) return;
      if (k === undefined) k = 0.1;
      // Shortest signed way round, ALWAYS — including the plain-number form.
      //
      // The reference API normalises only its object/coordinate form (via angleToFace +
      // minAngleDist); the plain-number form takes the delta raw
      // (the reference implementation, `angle -= this.rotation`), so rotateTowards(350) from
      // rotation 0 spins 350 degrees the long way round instead of 10 the
      // short way. We diverge deliberately — see DECISIONS.md D17. moSHion's
      // own rotateTo() already takes "the shorter signed direction" and says
      // so in its docs; two rotation methods disagreeing on which way round
      // they turn is a worse trap than disagreeing with the reference API.
      const diff = (((target - this.rotation + 540) % 360) - 180);
      this.angularVelocity = diff * k;
    }

    // sensor/collider concept (2.3.x): 'none' = passes through everything,
    // detectable only via overlaps() (bounding box); 'static'/'kinematic'/
    // 'dynamic' behave exactly like the .body property (they're the same
    // underlying bodyType — collider is just the taught name for it).
    get collider() { return this._sensor ? 'none' : this._bodyType; }
    set collider(v) {
      v = _colliderName(v, 'sprite.collider');
      if (v === 'none') {
        this._sensor = true;
        // A 'none' sprite is a trigger zone, a pickup, a decoration — the
        // curriculum's own words are "sensor-style" and "did I enter this
        // trigger zone?". It kept a DYNAMIC body, so in any world with
        // gravity it quietly fell out of the level.
        //
        // Measured in lessons/6-4-18-a15-1-platformer: the goal sprite the
        // student has to reach starts at y=230 and is at y=1588 by frame 180,
        // 1188px below a 400px canvas. Nothing threw, so all 271 corpus
        // sketches passed over it.
        //
        // The body stays dynamic so `vel` still drives 'none' sprites (bullets
        // and moving pickups rely on that) — only gravity is switched off.
        if (this._body.getGravityScale() !== 0) {
          this._gravityBeforeNone = this._body.getGravityScale();
          this._body.setGravityScale(0);
        }
      } else {
        this._sensor = false;
        this._bodyType = v;
        if (this._gravityBeforeNone !== undefined) {
          this._body.setGravityScale(this._gravityBeforeNone);
          this._gravityBeforeNone = undefined;
        }
      }
      this._buildFixture();
    }

    // shorthand size setter for circular sprites (group default + per-sprite,
    // e.g. `apples.diameter = 20`, `leftWheel.diameter = 20`).
    get diameter() { return this.w; }
    set diameter(v) {
      _size(v, 'sprite.diameter');
      const keep = this._originKeep();
      this._w = v; this._h = v; this._shape = 'circle'; this._buildFixture();
      this._originRestore(keep);
    }

    // Aliases for numbers the sprite already has. None of these is a new
    // capability — they exist because a student arriving from p5/the reference API
    // material types `.width` or `.velocity` before they type `.w` or `.vel`,
    // and an unknown property is a silent undefined, not an error.
    get width() { return this.w; }
    set width(v) { this.w = _size(v, 'sprite.width'); }
    get height() { return this.h; }
    set height(v) { this.h = _size(v, 'sprite.height'); }
    get hw() { return this.w / 2; }
    set hw(v) { this.w = v * 2; }
    get hh() { return this.h / 2; }
    set hh(v) { this.h = v * 2; }
    get halfWidth() { return this.hw; }
    set halfWidth(v) { this.hw = v; }
    get halfHeight() { return this.hh; }
    set halfHeight(v) { this.hh = v; }
    get d() { return this.diameter; }
    set d(v) { this.diameter = _size(v, 'sprite.d'); }
    get r() { return this.diameter / 2; }
    set r(v) { this.diameter = _size(v, 'sprite.r') * 2; }
    get radius() { return this.r; }
    set radius(v) { this.r = _size(v, 'sprite.radius'); }
    // Assigning .velocity copies into the existing vector rather than
    // replacing it — sprite.vel is a live proxy onto the physics body, so
    // swapping the object out would disconnect it.
    get velocity() { return this.vel; }
    set velocity(v) { this.vel = v; }

    // still art — mutually exclusive with an active `ani` (2.4.3d).
    // Accepts: an emoji / short text (a string that is not a URL), an image URL,
    // a data:/blob: URL, or a ready-made <img> / <canvas> / ImageBitmap (e.g.
    // from createImg or a canvas you drew on). null or '' goes back to the
    // plain colored shape. A string with no '.', no '/' and no data:/blob:
    // prefix is an emoji/text placeholder, matching the reference API's `img`
    // setter heuristic (exercised by lesson code, e.g. `player.image = '🧍'`).
    get image() { return this._img || this._emoji; }
    set image(art) {
      this.ani = null;
      this._img = null;
      this._emoji = null;
      this._texture = null;   // a raw URL is not a named texture any more
      this._syncHitbox();     // ...so its hitbox goes too
      if (art == null || art === '') return;
      if (typeof art === 'string' && !isUrl_(art)) this._emoji = art;
      else this._img = loadArt_(art);
    }

    // Named art, resolved through the texture catalog above. Mutually
    // exclusive with `.image` and an active `.ani`, the same way those two
    // already exclude each other.
    //
    // The getter hands back the texture ITSELF, so one name covers picking the
    // art and controlling it (shCode, 2026-11-13, "one name: .texture"):
    //   sprite.texture.name         'coin'   (if (s.texture.name === 'coin'))
    //   sprite.texture.frameDelay   speed, .frame, .loop, .frameCount
    //   sprite.texture.play(1)      play it once from the start; .finished when it ends
    // An animated texture's object IS sprite.ani (the same Ani); a still
    // one is a StillTexture with the same fields (frameCount 1). Both print as
    // their name, so text('using ' + s.texture) still reads 'using coin'.
    // null when the sprite has no texture. It used to return the name string.
    //
    // An animation made with addAni() counts too: sprite.texture is the one
    // showing (the same object as sprite.ani), and `sprite.texture = 'run'`
    // switches to the sprite's own animation called 'run' the way
    // changeAni('run') does. The sprite's own animation names come first,
    // then the texture catalog. So .texture is the one name for the art a
    // sprite shows, whichever way it was added.
    get texture() {
      if (this._texture) return this._textureObj || null;
      return this.ani || null;
    }
    set texture(name) {
      // `a.texture = b.texture` copies by name.
      if (name && typeof name === 'object' && typeof name.name === 'string') name = name.name;
      // One of this sprite's own addAni() animations (not one a texture made):
      // switch to it, exactly as changeAni(name) does. An Ani this setter built
      // is tagged `_fromTexture` and is NOT one of these: it is kept in `_anis`
      // only so changeAni(name) can find it. Taking it for an addAni() one made
      // the second `texture = 'death'` resume the old Ani part-way through its
      // loop and clear `_texture`, which turns pixel-art smoothing back on
      // (report 118: clean the first time, fuzzy the second).
      if (typeof name === 'string' && this._anis && Object.prototype.hasOwnProperty.call(this._anis, name)) {
        const own = this._anis[name];
        if (own && !own._fromTexture && own !== this._textureArt) {
          this.ani = own;
          this._img = null;
          this._emoji = null;
          this._texture = null;
          this._syncHitbox();   // an addAni() animation has no hitbox of its own
          return;
        }
      }
      if (name === null || name === undefined || name === '') {
        // Undo the art .texture reads back: a texture, or the animation
        // showing (an addAni() one stays registered, so changeAni() or
        // .texture = its name brings it back). An .image the sketch set
        // itself is not ours to clear.
        if (this._texture) this._img = null;
        this.ani = null;
        this._texture = null;
        this._textureArt = null;
        this._textureObj = null;
        this._syncHitbox();   // back to the ordinary box or circle
        return;
      }
      const src = _textureSrc(name);
      if (!src) {
        // Loudly. A silent miss here looks exactly like a sprite drawn at the
        // wrong size or behind something, and costs an afternoon to find.
        const all = textureNames();
        const near = all.filter(function (n) {
          return n.toLowerCase().indexOf(String(name).toLowerCase()) !== -1;
        }).slice(0, 5);
        console.warn(
          'No texture named "' + name + '". ' +
          (near.length ? 'Did you mean: ' + near.join(', ') + '?'
                       : 'There are ' + all.length + ' textures -- call textureNames() to list them.')
        );
        return;
      }
      const meta = _textureMeta(name);

      // Setting the texture the sprite is ALREADY showing changes nothing, so
      // `door.texture = 'openDoor'` inside update() keeps animating instead of
      // restarting at frame 0 every frame (it used to freeze on frame 0; seen
      // in student code 2026-11-13). Replay with `sprite.texture.frame = 0`. Only
      // when that art is still the one on screen (an image, addAni() or
      // changeAni() since then means it is not) and the saved art has not been
      // redrawn under the same name.
      const key = src + '|' + (meta ? meta.frames + '/' + meta.frameDelay + '/' + meta.delays : '');
      const showing = this._textureArt && (this.ani ? this.ani === this._textureArt : this._img === this._textureArt);
      // (The hitbox is still checked: the same picture saved again with a new
      // hitbox is the same key. Same meta = same cached boxes = no rebuild.)
      if (String(name) === this._texture && key === this._textureKey && showing) { this._syncHitbox(); return; }

      this._texture = String(name);
      this._textureKey = key;
      this._syncHitbox();   // this texture's hitbox, or the ordinary collider
      this._textureSmooth = _textureSmooth(name);
      this._emoji = null;

      if (meta) {
        // The strip is exactly what Ani already slices -- width / frameCount
        // per frame, one row. So an animated texture needs no new draw path:
        // it IS an animation, reached by the friendlier name.
        const ani = new Ani(name, src, meta.frames, meta.delays);
        ani.frameDelay = meta.frameDelay;
        ani._fromTexture = true;
        if (!this._anis) this._anis = new Anis();
        this._anis[name] = ani;
        this.ani = ani;
        this._img = null;
        this._textureArt = ani;
        this._textureObj = ani;
      } else {
        this._img = loadArt_(src);
        this.ani = null;
        this._textureArt = this._img;
        this._textureObj = new StillTexture(this._texture);
      }
    }

    // textureFit (#164): how the sprite's picture (a texture, an image or an
    // animation) fills the sprite.
    //   'stretch' (the default, as it always was): squeezed to the sprite's w x h.
    //   'cover':   keeps its shape, fills the sprite, centred, the overflow cropped.
    //   'contain': keeps its shape, all of it shows, centred, gaps where the shapes differ.
    // Only the drawing changes: the hitbox, w, h and smoothing are untouched.
    get textureFit() { return this._textureFit; }
    set textureFit(v) { this._textureFit = _fitName(v, 'sprite.textureFit'); }

    // tint (#165): a colour MULTIPLIED over the sprite's picture (or its plain colour),
    // like p5's tint(). Only the sprite's own pixels change: see-through parts stay
    // see-through. A pale colour keeps the detail ('lightblue'); a strong one darkens
    // ('blue' keeps only the blue in the picture). A see-through colour is a weaker
    // tint: 'rgba(0, 0, 255, 0.4)'. null (the default) draws the picture as it is.
    get tint() { return this._tint; }
    set tint(v) { this._tint = _tintName(v, 'sprite.tint'); }

    // Set one filter for the sprite's art. It lasts until replaced or cleared.
    filter(mode, amount) {
      if (mode === null) { this._artFilter = null; return; }
      const where = 'sprite.filter';
      const m = _filterMode(mode, where);
      const level = _filterLevel(m, amount, where);
      this._artFilter = m === BLUR && level < 0.5 ? null : { mode: m, level };
    }

    // pattern: a picture that REPEATS inside the sprite's shape at its natural
    // size, anchored to the sprite's top-left, instead of stretching like
    // `image` does. For big surfaces (ground, walls, platforms) where a stretched
    // picture would smear. Takes a URL, data:/blob: URL, <img> or <canvas>;
    // null clears it. Any `image` / `texture` / `ani` draws instead of the tile.
    get pattern() { return this._pattern || null; }
    set pattern(art) {
      this._patternPat = null;
      this._pattern = art == null || art === '' ? null : loadArt_(art);
    }

    // minimal sprite-sheet animation (2.4.3a–2.4.3c): a named animation is a
    // horizontal frame-strip; only one is "active" (this.ani) at a time.
    addAni(name, sheetUrl, frameCount) {
      // shCode #111: a texture drawn in the Texture editor has no URL to give
      // here -- it lives in the store as 'texture:<name>' -- so the sheet can
      // be a texture NAME too, built-in or saved, and an animated one brings
      // its own frame count and durations unless the call gives a count. A
      // name used to become img.src = 'myWalk', which failed with no message.
      let src = sheetUrl, delays = null, delay = 0;
      if (typeof sheetUrl === 'string' && /^[A-Za-z][A-Za-z0-9_]*$/.test(sheetUrl)) {
        const named = _textureSrc(sheetUrl);
        if (named) {
          src = named;
          const meta = _textureMeta(sheetUrl);
          if (meta && frameCount === undefined) { frameCount = meta.frames; delays = meta.delays; delay = meta.frameDelay; }
        } else if (!WARNED_ANIS_.has('sheet:' + sheetUrl)) {
          WARNED_ANIS_.add('sheet:' + sheetUrl);
          console.warn(`addAni('${name}', '${sheetUrl}'): there is no texture called '${sheetUrl}'. ` +
            'Draw and save it in the Textures tab (more than one frame makes it animate), or give the path of a picture.');
        }
      }
      const ani = new Ani(name, src, frameCount, delays);
      if (delay) ani.frameDelay = delay;
      if (!this._anis) this._anis = new Anis();
      this._anis[name] = ani;
      if (!this.ani) this.ani = ani; // first addAni auto-activates
      this._img = null; // mutually exclusive with a still `.image` (2.4.3d)
      this._emoji = null;
      this._texture = null;
      this._syncHitbox();
      return ani;
    }

    changeAni(name) {
      const ani = this._anis && this._anis[name];
      if (!ani) {
        // Still a no-op, as in the reference API, but no longer a silent one:
        // a misspelt animation name looks exactly like a frozen sprite. Once
        // per name, since this is usually called every frame.
        if (!WARNED_ANIS_.has(name)) {
          WARNED_ANIS_.add(name);
          const have = this._anis ? Object.keys(this._anis) : [];
          console.warn(`changeAni('${name}'): this sprite has no animation called '${name}'. ` +
            (have.length ? `It has: ${have.join(', ')}.` : 'Add one first with sprite.addAni(name, sheet, frames).'));
        }
        return;
      }
      this.ani = ani;
    }

    // clone(): a new sprite that looks and behaves like this one, in the same
    // spot, in the same groups (shCode issue #87). It copies the size, shape,
    // rotation, colour and outline, text, art (image, texture, pattern and
    // every addAni animation, each with its own frame counter), layer and
    // visibility, and the physics knobs: collider, bounciness, friction,
    // density, drag, rotation drag and lock, gravity scale. It does NOT copy
    // motion (it starts still), life, joints, or properties the sketch made
    // up itself (hp, points): set those on the copy. Joining the same groups
    // is what lets `player.colliding(pipes)` see the copy too.
    clone() {
      const m = this._centre(); // made at the middle, then given the same origin: same place on screen
      const c = new Sprite(m.x, m.y, this.w, this.h);
      c._origin = this._origin;
      c._textureFit = this._textureFit;
      c._tint = this._tint;
      c._artFilter = this._artFilter;
      // physics: the raw knobs, then one fixture rebuild with all of them
      c._shape = this._shape;
      c._bodyType = this._bodyType;
      c._sensor = this._sensor;
      c._bounciness = this._bounciness;
      c._friction = this._friction;
      c._density = this._density;
      c._hitbox = this._hitbox;
      c._hitboxOff = this._hitboxOff;
      c._buildFixture();
      c._body.setGravityScale(this._body.getGravityScale());
      c._gravityBeforeNone = this._gravityBeforeNone;
      c.drag = this.drag;
      c.rotationDrag = this.rotationDrag;
      c.rotationLock = this.rotationLock;
      c.rotation = this.rotation;
      // looks
      for (const k of ['color', 'layer', 'visible', 'stroke', 'strokeWeight', 'opacity', 'text', 'textColor',
        'textSize', 'textFont', '_textStroke', '_textStrokeWeight', 'screenSpace', 'debug', 'autoDraw', 'autoUpdate']) {
        c[k] = this[k];
      }
      c.scale = { x: this._scale.x, y: this._scale.y };
      if (!this._body.isActive()) c.physicsEnabled = false;
      // art: pictures are shared (they never change); animations are copied
      // so the clone keeps its own frame instead of flipping in step
      c._img = this._img;
      c._emoji = this._emoji;
      c._texture = this._texture;
      c._textureSmooth = this._textureSmooth;
      c._pattern = this._pattern || null;
      if (this._anis) {
        c._anis = new Anis();
        for (const name of Object.keys(this._anis)) {
          const a = this._anis[name];
          // frame goes through its setter (which starts the frame and the count
          // over), so the tick, the passes played and `finished` are put back after it.
          c._anis[name] = Object.assign(Object.create(Ani.prototype), a, { frame: a.frame, _tick: a._tick, _played: a._played, _done: a._done });
        }
      }
      if (this.ani) {
        const own = this._anis && Object.keys(this._anis).find((n) => this._anis[n] === this.ani);
        c.ani = own ? c._anis[own] : Object.assign(Object.create(Ani.prototype), this.ani);
      }
      // so re-setting the same texture on the copy is a no-op too
      if (this._texture && this._textureArt) {
        c._textureKey = this._textureKey;
        c._textureArt = this._textureArt === this.ani ? c.ani : c._img;
      }
      if (this._texture && this._textureObj) {
        c._textureObj = this._textureObj instanceof Ani
          ? ((c._anis && c._anis[this._texture]) || c.ani)
          : new StillTexture(this._texture);
      }
      // jumping: the settings travel, the count starts fresh (and its own sensor)
      if (this._jumping) { c.maxJumps = this._jumping.max; c.jumpPower = this._jumping.power; if (this._jumping.ground) c._jumping.ground = this._jumping.ground; }
      // groups (the constructor already put it in allSprites)
      for (const g of this._groups) if (g !== allSprites) g.push(c);
      return c;
    }

    // pos and vel are live vectors onto the physics body (see liveVec).
    // Assigning a whole vector copies its x and y in, so
    // `player.vel = createVector(3, 0)` moves the sprite; it used to replace
    // the live vector with the plain object and disconnect it from physics.
    get pos() { return this._pos; }
    set pos(v) { const [x, y] = _vecParts(v, 'sprite.pos'); this._pos._write(x, y); }
    get vel() { return this._vel; }
    set vel(v) { const [x, y] = _vecParts(v, 'sprite.vel'); this._vel._write(x, y); }

    get x() { return this.pos.x; }
    set x(v) { this.pos.x = _num(v, 'sprite.x'); }
    get y() { return this.pos.y; }
    set y(v) { this.pos.y = _num(v, 'sprite.y'); }

    // `sprite.position` is the reference API's own name for `sprite.pos` (verified
    // against the reference implementation) — plain alias, same live vector.
    get position() { return this.pos; }
    set position(v) { this.pos = v; }

    get rotation() { return (this._body.getAngle() * 180) / Math.PI; }
    set rotation(deg) { this._body.setAngle((_num(deg, 'sprite.rotation') * Math.PI) / 180); }

    // angularVelocity — degrees per frame, matching the facade's px/frame unit
    // convention (2.3.19 pendulum kick, 2.3.21 car-ramp wheel drive).
    get angularVelocity() { return ((this._body.getAngularVelocity() * 180) / Math.PI) / FPS; }
    set angularVelocity(degPerFrame) {
      _num(degPerFrame, 'sprite.angularVelocity');
      // rotationLock means "this sprite does not turn". Box2D's fixed-rotation
      // flag only stops TORQUE from spinning a body — an explicit angular
      // velocity write still turns it, so a locked sprite handed a spin would
      // rotate anyway with nothing to explain why. The reference API has that hole too;
      // honouring the lock here is a deliberate divergence (D21).
      if (this._body.isFixedRotation()) return;
      this._body.setAngularVelocity((degPerFrame * Math.PI / 180) * FPS);
    }

    applyForce(fx, fy) {
      // raw Box2D Newtons, like the reference API's applyForce — the old px/frame²
      // conversion (x120) made forces 120x too strong.
      this._body.applyForceToCenter(pl.Vec2(_num(fx, 'sprite.applyForce(fx, fy): fx', 'sprite.applyForce(5, 0)'), _num(fy, 'sprite.applyForce(fx, fy): fy', 'sprite.applyForce(5, 0)')), true);
    }

    // The size the collider really has: w and h times the scale (shCode #189).
    // A circle is as wide as its larger axis.
    // A zero scale reads as the same 0.01 the setter turns it into (the sprite
    // is "gone", and so is what it can hit), whether it was set as `scale = 0` or
    // written straight onto an axis. NaN or a non-number leaves the collider as it was.
    _colK() {
      const k = (n) => (typeof n !== 'number' || !Number.isFinite(n) ? 1 : n === 0 ? 0.01 : Math.abs(n));
      return [k(this._sx), k(this._sy)];
    }
    _colSize() {
      const [kx, ky] = this._colK();
      if (this._shape === 'circle') { const d = this.w * Math.max(kx, ky); return { w: d, h: d }; }
      return { w: this.w * kx, h: this.h * ky };
    }

    _bounds() {
      const { w, h } = this._colSize();
      const c = this._centre();
      return { l: c.x - w / 2, r: c.x + w / 2, t: c.y - h / 2, b: c.y + h / 2 };
    }

    // The touch verbs, one table for all six (and the same words on Group,
    // Sensor, kb and mouse):
    //
    //               first frame   every frame (count)   last frame
    //   physics     collides      colliding             collided
    //   overlap     overlaps*     overlapping           overlapped
    //
    // * overlaps() is the exception: a LIVE geometry query, true on every
    //   frame the two touch, not only the first. That is what the curriculum
    //   teaches, and it is the only verb that answers from setup() before a
    //   frame has run. `overlapping(x) === 1` is the first-frame form.
    //
    // A Group target answers for its members: the longest count for the -ing
    // verbs, "any of them" for the rest. With a callback, cb(this, other)
    // fires once per member that answered. Every member is visited (never
    // short-circuited -- .some() used to skip later callbacks) over a
    // snapshot, so the callback may delete() sprites.
    _verb(other, cb, one, count) {
      let best = 0;
      if (other instanceof Group) {
        for (const s of [...other]) {
          if (s === this) continue;
          const v = one.call(this, s);
          if (v) {
            if (v > best) best = v;
            if (cb) cb(this, s);
          }
        }
      } else {
        best = one.call(this, other);
        if (best && cb) cb(this, other);
      }
      return count ? +best || 0 : !!best;
    }
    overlaps(other, cb) { return this._verb(other, cb, this._overlapsOne, false); }
    overlapping(other, cb) { return this._verb(other, cb, this._overlappingOne, true); }
    overlapped(other, cb) { return this._verb(other, cb, this._overlappedOne, false); }
    // colliding/collides/collided are backed by planck's real contact list,
    // not the manual box math overlaps() uses -- see _updateContacts().
    colliding(other, cb) { return this._verb(other, cb, this._collidingOne, true); }
    collides(other, cb) { return this._verb(other, cb, this._collidesOne, false); }
    collided(other, cb) { return this._verb(other, cb, this._collidedOne, false); }

    // Rect-vs-rect (and rect-vs-circle) stays AABB — rotation-awareness is
    // explicitly out of scope. Circle-vs-circle uses true circle-distance
    // math so this agrees with world.getSpriteAt()'s real circle test;
    // AABB corners can overlap for two circles whose radii don't.
    _overlapsOne(other) {
      if (this._hitboxFixtures || other._hitboxFixtures) {
        const aTransform = this._body.getTransform(), bTransform = other._body.getTransform();
        const a = this._hitboxFixtures || [this._fixture], b = other._hitboxFixtures || [other._fixture];
        return _shapesOverlap(a, b, (af, bf) => pl.testOverlap(af.getShape(), 0, bf.getShape(), 0, aTransform, bTransform));
      }
      if (this._shape === 'circle' && other._shape === 'circle') {
        const a = this._centre(), b = other._centre();
        const dx = a.x - b.x, dy = a.y - b.y;
        const rr = this._colSize().w / 2 + other._colSize().w / 2;
        return dx * dx + dy * dy <= rr * rr;
      }
      const a = this._bounds(), b = other._bounds();
      return a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    }

    // One sprite's answer for each verb, read off the signed per-pair
    // counters _updateContacts()/_updateOverlaps() keep (see _advanceContact).
    _collidingOne(other) {
      const v = (this._touch && this._touch.get(other)) || 0;
      return v <= -3 ? 1 : v > 0 ? v : 0;
    }
    _collidesOne(other) {
      const v = (this._touch && this._touch.get(other)) || 0;
      return v === 1 || v <= -3;
    }
    _collidedOne(other) {
      const v = (this._touch && this._touch.get(other)) || 0;
      return v <= -1;
    }
    _overlappingOne(other) {
      const v = (this._overlap && this._overlap.get(other)) || 0;
      return v <= -3 ? 1 : v > 0 ? v : 0;
    }
    _overlappedOne(other) {
      const v = (this._overlap && this._overlap.get(other)) || 0;
      return v <= -1;
    }

    // ---- presentation & lifecycle (SPEC-surface #3) ------------------------

    // life: frames remaining. Counts down once per frame in loop()'s sweep
    // (after this frame's update/draw, same spot prevPos snapshots) and
    // calls delete() at 0. Only stored, never initialized — matching
    // The reference API's own Sprite (no default assignment anywhere in its
    // constructor; only its Group.Visuals subclass defaults to Infinity,
    // the reference implementation) — so `undefined - 1` is NaN, never <= 0, and an
    // untouched sprite is immortal for free. -1 is this file's own explicit
    // "immortal" sentinel for a sketch that wants to say so out loud.
    get life() { return this._life; }
    set life(v) { this._life = v; }
    // True once delete() has run — the public read-only view of the
    // internal `_dead` flag every other method already checks.
    get removed() { return !!this._dead; }
    // colour/fill: both directions, plain aliases of .color — the reference API calls
    // it colour in its own props list (the reference implementation) and fill is the
    // q5.js-global name (this file's own `fill(c)` sets DEFAULT text/shape
    // color; sprite.fill is unrelated to it, matching the reference API's per-sprite
    // `fill` alias, not the global function).
    get colour() { return this.color; }
    set colour(v) { this.color = v; }
    get fill() { return this.color; }
    set fill(v) { this.color = v; }
    // textFill is the reference API's actual name for what this file calls
    // textColor (the reference implementation) — aliased both directions onto the
    // SAME storage, so old code using textColor and new code using textFill
    // agree. Default stays moSHion's 'white', not the reference API's black (D1: keep
    // moSHion's effective defaults, adopt the surface).
    get textFill() { return this.textColor; }
    set textFill(v) { this.textColor = v; }
    get textFont() { return this._textFont ?? DEFAULT_FONT_; }
    set textFont(name) {
      const family = _resolveTextFont(name, 'sprite.textFont');
      if (!family) return;
      this._textFont = name;
      this._textFamily = family;
    }
    // textStroke/textStrokeWeight: outline for sprite.text, drawn in _draw()
    // below only when a stroke color is set (the reference implementation).
    get textStroke() { return this._textStroke; }
    set textStroke(v) { this._textStroke = v; }
    get textStrokeWeight() { return this._textStrokeWeight; }
    set textStrokeWeight(v) { this._textStrokeWeight = v; }
    // Read-only views onto bookkeeping this file already maintains — copies,
    // so mutating the returned array can't corrupt the real membership list.
    get groups() { return [...this._groups]; }
    get joints() { return [...this._joints]; }
    // visualOnly: skip physics entirely (no forces, no contacts, no
    // collision response) while still drawing every frame. Implemented as
    // the same setActive(false) physicsEnabled already uses — planck still
    // lets a manually-positioned inactive body report its transform, which
    // is exactly "draw only".
    // The same flag as physicsEnabled, read the other way round, so the two
    // can never disagree (each used to keep its own copy).
    get visualOnly() { return !this._body.isActive(); }
    set visualOnly(v) { this._body.setActive(!v); }

    // Full destruction: tears down the physics body and removes this sprite
    // from every group it belongs to (including the implicit allSprites) —
    // matches the real `sprite.delete()` contract (2.3.3/2.3.7/2.3.8).
    delete() {
      this._dead = true;
      _passForget(this);
      _tweenForget(this);
      // Every joint attached to this sprite dies with it — destroyed BEFORE
      // the body below, not after: Box2D/planck auto-drops a body's joints
      // the instant the body itself is destroyed, so destroyJoint() on one
      // of them afterward would be operating on an already-gone reference.
      // This way each Joint.delete() runs against a still-live world.
      for (const j of this._joints.slice()) j.delete();
      this._joints.length = 0;
      _world().destroyBody(this._body);
      for (const g of this._groups.slice()) {
        const i = g.indexOf(this);
        if (i >= 0) g.splice(i, 1);
      }
      this._groups.length = 0;
    }

    // `sprite.remove()` is used interchangeably with `delete()` in real
    // lesson code (e.g. 2.6.11, 2.6.13) — same full-destroy behavior.
    remove() { this.delete(); }

    // passThru(other, on = true): this sprite and `other` (a sprite or a group)
    // do not push each other, but each still collides with everything else.
    // See _passRule() below for how it is done. Returns this sprite.
    passThru(other, on) { _passThru(this, other, on, 'sprite.passThru(other)'); return this; }

    // ---- jumping: jump(ground), maxJumps, jumpPower, jumpsLeft, onGround ----
    //
    //   player.maxJumps = 2;            // a double jump (the default is 1)
    //   if (kb.presses(' ')) {
    //     player.jump(platforms);       // jumps if one is left; true when it jumped
    //   }
    //   player.jumpsLeft                // jumps left before landing; set it to give some back
    //   player.jumpPower                // how high: 1 a normal jump (~120 px), 2 twice as high
    //   player.onGround                 // true while ground is under its feet
    //
    // "Jump only on the ground" is `kb.presses(' ') && player.colliding(ground)`,
    // but a double jump needs a counter, a reset on landing, and a ground check a
    // wall cannot fool (colliding() is true against a wall's side too).
    //
    // jump(ground) names what the sprite jumps off, the way colliding(ground)
    // does: a sprite or a Group. Only landing on it gives the jumps back, so a
    // crate or an enemy's head does not. The sprite remembers it, so landings
    // between key presses are judged the same way. jump() with nothing counts
    // anything solid. It need not be touching ground to jump: with maxJumps 2
    // the second jump is in mid-air.
    //
    // A sprite gets nothing until one of these is first used. Then it gets a
    // thin sensor (addSensor) just under its feet, a little narrower than the
    // sprite so a wall beside it does not count, on the side gravity pulls
    // toward ('math' mode and upside-down gravity work). Collider 'none'
    // sprites are never ground. Moving upward is never standing, so the frame
    // after a jump cannot hand the jump straight back. Walking off a ledge uses
    // up the first jump. _settleJumps() re-counts every jumping sprite once a
    // frame (after update(), before physics), so a landing is noticed even on
    // frames where the sketch never asks. The sensor is sized when it is made,
    // so set these after the sprite's size.
    //
    // jumpPower is a HEIGHT multiplier, not a speed: 1 rises about JUMP_HEIGHT_
    // (120 px), 2 twice that, 0.5 half, whatever world.gravity.y is. The launch
    // speed is worked out from the gravity this sprite feels (world gravity x
    // gravityScale) so the height comes out right (see jump()).
    // With no gravity at all a jump starts as fast as it would at gravity 10.
    //
    // A sketch's own `class Hero extends Sprite { jump() {} }` wins, and a sketch
    // that stores its own `sprite.onGround = true` gets a plain field.
    _jumpState() {
      if (this._jumping) return this._jumping;
      const gy = world.gravity.y;
      const down = gy > 0 ? 1 : gy < 0 ? -1 : (ORIGIN_ === 'math' ? -1 : 1);
      const st = { max: 1, power: 1, used: 0, fresh: false, down, feet: null, ground: null, born: FRAME_ };
      this._jumping = st;
      if (this._dead) return st;
      this._makeFeet(st);
      JUMPERS_.push(this);
      return st;
    }
    // The thin foot sensor just under the collider. It is made from the collider's size, which follows .scale (shCode
    // #189): a scale-3 player is 120 px tall, so a sensor at 22 px below its middle would sit inside its own body and
    // onGround would never be true.
    _makeFeet(st) {
      const size = this._colSize();
      const w = Math.abs(size.w) || 1;
      const h = Math.abs(size.h) || 1;
      st.feet = this.addSensor(0, st.down * (h / 2 + 2), Math.max(2, w - Math.max(4, w * 0.2)), 4);
    }
    _standing(st) {
      if (this._dead || !st.feet) return false;
      if (st.down * this.vel.y < -0.5) return false; // moving away from the ground
      const under = st.ground || allSprites;
      let found = false;
      const solid = (other) => other && other.collider !== 'none' && !other._dead;
      // A sensor made this frame has no contacts until the next physics step,
      // so on that one frame ask the sprite's own contacts for something solid
      // below its middle (else a sprite whose first use is jump() would refuse
      // its first jump off the floor).
      if (st.born === FRAME_) {
        this.colliding(under, (_s, o) => { if (solid(o) && st.down * (o._centre().y - this._centre().y) > 0) found = true; });
      } else {
        st.feet.overlaps(under, (_f, o) => { if (solid(o)) found = true; });
      }
      return found;
    }
    _settleJump(st) {
      if (this._standing(st)) { st.used = 0; st.fresh = false; }
      else if (st.used === 0 && !st.fresh) st.used = 1; // walked off a ledge: the ground jump is gone
    }
    jump(ground) {
      if (this._dead) return false;
      const st = this._jumpState();
      if (ground !== undefined && ground !== null) {
        if (!(ground instanceof Sprite) && !(ground instanceof Group)) {
          throw new TypeError('sprite.jump(ground): ground is the sprite or group it jumps off, like player.jump(ground), not '
            + (typeof ground === 'string' ? JSON.stringify(ground) : typeof ground));
        }
        st.ground = ground;
      }
      this._settleJump(st);
      if (st.used >= st.max) return false;
      st.used++;
      // px/frame^2 this sprite falls by; 10 when nothing pulls it (top-down)
      const pull = Math.abs(world.gravity.y * this._body.getGravityScale()) || 10;
      const accel = pull * PXM / (FPS * FPS);
      // The step-by-step physics rises v^2/2a - v/2, so solve that for the
      // height (not v^2/2a, which falls ~2% short): 1 rises 120, 2 rises 240.
      const h = JUMP_HEIGHT_ * st.power;
      this.vel.y = -st.down * (accel + Math.sqrt(accel * accel + 8 * accel * h)) / 2;
      return true;
    }
    get maxJumps() { return this._jumpState().max; }
    set maxJumps(v) { this._jumpState().max = Math.floor(_jumpNumber(v, 'maxJumps')); }
    get jumpPower() { return this._jumpState().power; }
    set jumpPower(v) { this._jumpState().power = _jumpNumber(v, 'jumpPower'); }
    get jumpsLeft() {
      const st = this._jumpState();
      this._settleJump(st);
      return Math.max(0, st.max - st.used);
    }
    set jumpsLeft(v) {
      const st = this._jumpState();
      st.used = Math.max(0, st.max - Math.floor(_jumpNumber(v, 'jumpsLeft')));
      st.fresh = true; // given back in mid-air: the ledge rule must not take one away again
    }
    get onGround() { return this._standing(this._jumpState()); }
    set onGround(v) { Object.defineProperty(this, 'onGround', { value: v, writable: true, configurable: true, enumerable: true }); }

    // addSensor(offsetX, offsetY, w, h): a box riding on this sprite that
    // only DETECTS. It is an extra planck fixture marked as a sensor with no
    // density, so it pushes nothing, weighs nothing and does not change how
    // the sprite moves; `colliding()` never counts it. Ask it directly:
    //
    //   feet = player.addSensor(0, 21, 26, 4); // a strip under a 30x40 player
    //   if (kb.presses('space') && feet.overlaps(ground)) player.vel.y = -9;
    //
    // which is true on the floor and false against a wall or a ceiling, where
    // `player.colliding(ground)` is true in all three. Offsets are from the
    // sprite's centre and turn with it, in the active coordinates: +offsetY is
    // below the sprite in 'screen' mode and ABOVE it in 'math' mode, where the
    // same foot sensor is addSensor(0, -21, 26, 4). Defaults: no offset, the
    // sprite's size.
    // Box2D only reports contacts that involve a moving (dynamic) body, so a
    // sensor on a static or kinematic sprite sees only dynamic ones. Like
    // colliding(), the answer is from this frame's physics step. world.rayCast
    // reports a sensor's box as part of its sprite.
    addSensor(offsetX = 0, offsetY = 0, w = this._colSize().w, h = this._colSize().h) {
      for (const [k, v] of [['offsetX', offsetX], ['offsetY', offsetY], ['w', w], ['h', h]]) {
        if (typeof v !== 'number' || !Number.isFinite(v)) {
          throw new TypeError(`sprite.addSensor(offsetX, offsetY, w, h): ${k} must be a number`);
        }
      }
      const fixture = this._body.createFixture({
        shape: pl.Box(Math.abs(w) / 2 / PXM, Math.abs(h) / 2 / PXM, pl.Vec2(offsetX / PXM, offsetY / PXM), 0),
        density: 0,
        isSensor: true,
      });
      const sensor = new Sensor(this, fixture);
      fixture.setUserData(sensor);
      SENSORS_.push(sensor);
      return sensor;
    }

    // Paint the sprite into a scratch canvas, apply tint and then the filter,
    // and draw the result through the sprite's transform.
    // The scratch is drawn at the sprite's scale so a scaled-up picture stays sharp.
    _paintEffects() {
      let effect = this._artFilter;
      const k = Math.min(4, Math.max(1, Math.abs(this.scale.x), Math.abs(this.scale.y)));
      let blur = effect?.mode === BLUR ? Math.round(effect.level * k) : 0;
      const pad = Math.ceil((this.strokeWeight || 0) * k) + 2;
      const w = Math.ceil(Math.abs(this.w) * k) + pad * 2;
      const h = Math.ceil(Math.abs(this.h) * k) + pad * 2;
      // Keep the cost bounded for large surfaces such as a world-wide floor.
      if (Math.max(w, h) + blur * 2 > ART_SCRATCH_MAX_) { effect = null; blur = 0; }
      if (!(w > 0 && h > 0) || Math.max(w, h) > ART_SCRATCH_MAX_ || (!this._tint && !effect)) {
        this._paintArt();
        return;
      }
      const sw = w + blur * 2, sh = h + blur * 2;
      const pool = effect ? FILTER_SCRATCH_ : TINT_SCRATCH_;
      const art = _artScratch(pool, 0, sw, sh);
      const main = CTX_;
      CTX_ = art.ctx;
      CTX_.save();
      try {
        CTX_.translate(sw / 2, sh / 2);
        CTX_.scale(k, k);
        this._paintArt();
      } finally { CTX_.restore(); CTX_ = main; }
      const tint = this._tint ? _artScratch(pool, 1, sw, sh) : null;
      if (tint) {
        // Clip the tint to the picture, then multiply it onto the art.
        tint.ctx.fillStyle = this._tint;
        tint.ctx.fillRect(0, 0, sw, sh);
        tint.ctx.globalCompositeOperation = 'destination-in';
        tint.ctx.drawImage(art.canvas, 0, 0, sw, sh, 0, 0, sw, sh);
        tint.ctx.globalCompositeOperation = 'source-over';
        art.ctx.globalCompositeOperation = 'multiply';
        art.ctx.drawImage(tint.canvas, 0, 0, sw, sh, 0, 0, sw, sh);
        art.ctx.globalCompositeOperation = 'source-over';
      }
      const blocked = effect && !_filterPixels(art.ctx, sw, sh, effect.mode, blur || effect.level);
      const smooth = main.imageSmoothingEnabled;
      if (this._texture && !this._textureSmooth) main.imageSmoothingEnabled = false;
      main.drawImage(art.canvas, 0, 0, sw, sh, -sw / (2 * k), -sh / (2 * k), sw / k, sh / k);
      main.imageSmoothingEnabled = smooth;
      if (blocked) {
        if (!this._filterReadWarned) {
          this._filterReadWarned = true;
          console.warn("sprite.filter() could not read this sprite's picture because its website does not allow it. The sprite was drawn without the filter.");
        }
        // Resizing resets the browser's origin-clean flag; clearRect does not.
        art.canvas.width = art.canvas.width;
        if (tint) tint.canvas.width = tint.canvas.width;
      }
    }

    // The picture (or plain shape) in the sprite's own frame: the origin is its middle and the
    // caller has already applied position, rotation and scale. Effects render
    // the same art to a scratch canvas first.
    _paintArt() {
      // Art that is still loading draws nothing (no flash of the colored block
      // before the picture pops in); art that FAILED to load falls back to the
      // colored shape, so a typo in a URL shows a block, not an invisible sprite.
      const sheet = this.ani && this.ani.spriteSheet;
      if (sheet && artReady_(sheet)) {
        const fw = sheet.naturalWidth / this.ani.frameCount;
        // Named textures are pixel art: smoothing off, so a 21x21 tile stretched
        // across a 50x50 sprite stays blocky instead of blurring. A plain
        // .image / addAni still smooths.
        const smoothA = CTX_.imageSmoothingEnabled;
        if (this._texture && !this._textureSmooth) CTX_.imageSmoothingEnabled = false;
        _drawFitted(sheet, this.ani.frame * fw, 0, fw, sheet.naturalHeight, this.w, this.h, this._textureFit);
        CTX_.imageSmoothingEnabled = smoothA;
      } else if (this._img && artReady_(this._img)) {
        const smooth = CTX_.imageSmoothingEnabled;
        if (this._texture && !this._textureSmooth) CTX_.imageSmoothingEnabled = false;
        if (this._textureFit === 'stretch') CTX_.drawImage(this._img, -this.w / 2, -this.h / 2, this.w, this.h);
        else _drawFitted(this._img, 0, 0, this._img.naturalWidth || this._img.width, this._img.naturalHeight || this._img.height, this.w, this.h, this._textureFit);
        CTX_.imageSmoothingEnabled = smooth;
      } else if (this._emoji) {
        // Sized to the smaller side so a tall, thin sprite's emoji stays inside
        // its collider instead of overflowing it.
        CTX_.font = `${Math.min(this.w, this.h)}px sans-serif`;
        CTX_.fillStyle = this.color;
        CTX_.textAlign = 'center';
        CTX_.textBaseline = 'middle';
        CTX_.fillText(this._emoji, 0, 0);
      } else if (!(sheet && !artFailed_(sheet)) && !(this._img && !artFailed_(this._img))
                 && !(this._pattern && !artReady_(this._pattern) && !artFailed_(this._pattern))) {
        // A texture that is ready fills the shape with its tiling pattern; one
        // still loading skips the frame, one that failed uses the plain color.
        if (this._pattern && artReady_(this._pattern)) {
          if (!this._patternPat) this._patternPat = CTX_.createPattern(this._pattern, 'repeat');
          // A pattern is anchored where the canvas origin is at FILL time, so shift
          // it to the sprite's top-left (re-set each frame: w/h can change).
          this._patternPat.setTransform(new DOMMatrix().translate(-this.w / 2, -this.h / 2));
          CTX_.fillStyle = this._patternPat;
        } else {
          CTX_.fillStyle = this.color;
        }
        if (this.shape === 'circle') {
          CTX_.beginPath();
          CTX_.arc(0, 0, this.w / 2, 0, Math.PI * 2);
          CTX_.fill();
          if (this.stroke) { CTX_.strokeStyle = this.stroke; CTX_.lineWidth = this.strokeWeight; CTX_.stroke(); }
        } else {
          CTX_.fillRect(-this.w / 2, -this.h / 2, this.w, this.h);
          if (this.stroke) { CTX_.strokeStyle = this.stroke; CTX_.lineWidth = this.strokeWeight; CTX_.strokeRect(-this.w / 2, -this.h / 2, this.w, this.h); }
        }
      }
    }

    _draw() {
      if (!this.visible) return;
      const mid = this._centre(); // drawn about the body's middle, whatever `origin` says
      CTX_.save();
      CTX_.globalAlpha = this.opacity;
      CTX_.translate(mid.x, mid.y);
      CTX_.rotate((this.rotation * Math.PI) / 180);
      CTX_.scale(this.scale.x, this.scale.y);
      // 'math' mode draws through a y-flipped canvas (see _applyFrame). The
      // coloured rect and circle are symmetric about the centre, so flipping
      // back here changes nothing for them, and it is what turns a picture, an
      // emoji or a tiling pattern the right way up again.
      if (ORIGIN_ === 'math') CTX_.scale(1, -1);
      if (this._tint || this._artFilter) this._paintEffects(); else this._paintArt();
      CTX_.restore();

      // debug: collider outline, drawn rotated. It is not drawn through the art's
      // scale: the collider is already that size (see _buildFixture), and a
      // mirror must not flip it.
      if (this.debug) {
        const [kx, ky] = this._colK();
        CTX_.save();
        CTX_.globalAlpha = this.opacity;
        CTX_.translate(mid.x, mid.y);
        CTX_.rotate((this.rotation * Math.PI) / 180);
        CTX_.strokeStyle = 'lime';
        CTX_.lineWidth = 1;
        CTX_.beginPath();
        if (this._hitbox) {
          const ySign = ORIGIN_ === 'math' ? -1 : 1;
          for (const { left, right, top, bottom } of this._hitbox) {
            CTX_.rect(left * this._physW * kx, top * this._physH * ky * ySign,
              (right - left) * this._physW * kx, (bottom - top) * this._physH * ky * ySign);
          }
        } else if (this.shape === 'circle') {
          CTX_.arc(0, 0, this.w * Math.max(kx, ky) / 2, 0, Math.PI * 2);
        } else {
          CTX_.rect(-this.w * kx / 2, -this.h * ky / 2, this.w * kx, this.h * ky);
        }
        CTX_.stroke();
        CTX_.restore();
      }

      // text: a HUD-style label centered over the sprite — NOT rotated or
      // scaled with the sprite's art (real p5play draws sprite text
      // axis-aligned; six lessons use this for HP/score labels that
      // shouldn't spin with the sprite).
      // The number 0 is a label too (a score, a countdown); null, undefined
      // and '' draw nothing.
      if (this.text || this.text === 0) {
        CTX_.save();
        CTX_.globalAlpha = this.opacity;
        CTX_.translate(mid.x, mid.y);
        if (ORIGIN_ === 'math') CTX_.scale(1, -1); // read upright through the flipped frame
        CTX_.font = `${this.textSize}px ${this._textFamily ?? DEFAULT_FONT_}`;
        CTX_.textAlign = 'center';
        CTX_.textBaseline = 'middle';
        // A '\n' in a label starts a new line, like text() (#186). The block is centred
        // on the sprite, so one line sits where it always did and two lines straddle the middle.
        // A label with no '\n' takes exactly the one-line path it always had.
        const label = String(this.text);
        const rows = label.indexOf('\n') === -1 ? null : label.split('\n');
        const lead = this.textSize * 1.25;
        const firstY = rows ? -(rows.length - 1) * lead / 2 : 0;
        // Stroke BEFORE fill (canvas convention for outlined text — a fill
        // laid down first would be covered by a wide stroke).
        if (this._textStroke) {
          CTX_.strokeStyle = this._textStroke;
          CTX_.lineWidth = this._textStrokeWeight || 1;
          if (rows) rows.forEach((r, i) => CTX_.strokeText(r, 0, firstY + i * lead));
          else CTX_.strokeText(label, 0, 0);
        }
        CTX_.fillStyle = this.textColor?.[TEXT_GRADIENT_]
          ? _textGradientFill(this.textColor, rows ?? [label], 0, firstY, this.textSize, lead, 'center', 0)
          : this.textColor;
        if (rows) rows.forEach((r, i) => CTX_.fillText(r, 0, firstY + i * lead));
        else CTX_.fillText(label, 0, 0);
        CTX_.restore();
      }
    }
  }

  // Draws a picture (or the frame of a sheet: the source rectangle sx, sy, sw, sh)
  // into the sprite's w x h box, centred on the origin the caller has already
  // moved to. 'stretch' is the one call it always was. 'cover' crops the
  // source to the box's shape, so the picture keeps its own; 'contain' draws all
  // of it as large as fits. A negative w or h (a mirrored sprite) mirrors the
  // result the same way, and a size of 0 or a picture of no size is drawn as stretch
  // so nothing divides by zero.
  function _drawFitted(img, sx, sy, sw, sh, w, h, fit) {
    if (fit === 'stretch' || !(sw > 0) || !(sh > 0) || !w || !h || !Number.isFinite(w) || !Number.isFinite(h)) {
      CTX_.drawImage(img, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
      return;
    }
    const aw = Math.abs(w), ah = Math.abs(h);
    if (fit === 'cover') {
      const k = Math.max(aw / sw, ah / sh);
      const vw = aw / k, vh = ah / k; // the part of the picture that fits the box
      CTX_.drawImage(img, sx + (sw - vw) / 2, sy + (sh - vh) / 2, vw, vh, -w / 2, -h / 2, w, h);
      return;
    }
    const k = Math.min(aw / sw, ah / sh);
    const dw = sw * k * Math.sign(w), dh = sh * k * Math.sign(h);
    CTX_.drawImage(img, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
  }

  // What sprite.addSensor() returns. Its overlap ledger is its own (keyed by
  // the other sprite), filled once per frame by _updateContacts() from
  // planck's contact list, using the same signed counter as colliding().
  const SENSORS_ = [];
  // Every sprite that has used jump() / maxJumps / ...: _settleJumps() re-counts
  // their jumps once a frame (see the jumping section on Sprite).
  let JUMPERS_ = [];
  const JUMP_HEIGHT_ = 120; // px a jump with jumpPower 1 rises, at any gravity
  function _jumpNumber(v, what) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
      throw new TypeError(`sprite.${what} must be a number, 0 or more, like sprite.${what} = 2, not ${_show(v)}`);
    }
    return v;
  }
  function _settleJumps() {
    if (!JUMPERS_.length) return;
    JUMPERS_ = JUMPERS_.filter((s) => !s._dead);
    for (const s of JUMPERS_) s._settleJump(s._jumping);
  }
  class Sensor {
    constructor(sprite, fixture) {
      this.sprite = sprite;
      this._fixture = fixture;
      this._hits = new Map();
      this._removed = false;
    }
    // The overlap verbs, as on a sprite (a Group answers for any member;
    // cb(sensor, other) fires once per member that answered):
    //   overlaps     true while touching `other`
    //   overlapping  frames it has been touching (the longest member); 0 when not
    //   overlapped   true on the frame contact ends
    overlaps(other, cb) { return this._verb(other, cb, this._overlappingOne, false); }
    overlapping(other, cb) { return this._verb(other, cb, this._overlappingOne, true); }
    overlapped(other, cb) { return this._verb(other, cb, this._overlappedOne, false); }
    _overlappingOne(other) {
      const v = this._hits.get(other) || 0;
      return v > 0 ? v : 0;
    }
    _overlappedOne(other) { return (this._hits.get(other) || 0) <= -1; }
    // Takes the sensor off its sprite. Deleting the sprite does this too.
    remove() {
      if (this._removed) return;
      this._removed = true;
      if (!this.sprite._dead) this.sprite._body.destroyFixture(this._fixture);
      this._hits.clear();
      const i = SENSORS_.indexOf(this);
      if (i >= 0) SENSORS_.splice(i, 1);
    }
  }

  Sensor.prototype._verb = Sprite.prototype._verb; // one walk for every touch verb

  // ---- passThru (#161) ----------------------------------------------------
  //
  // `a.passThru(b)`: a and b (each a Sprite or a Group) do not collide with
  // each other, but both collide with everything else as usual. The point is
  // two kinds of projectile that fly through one another yet still hit walls
  // and the player, which `collider = 'none'` cannot do (it ignores the walls
  // too).
  //
  // How: planck asks Fixture.shouldCollide(other) before it makes a contact
  // (and again, for a contact that already exists, once the fixture is
  // flagged by refilter()). The first passThru() call wraps that one method.
  // A pair with no contact is a pair that never touches, so colliding(),
  // collides() and collided() are simply 0/false for it, while overlaps() is
  // the live geometry query it always was and still reports the crossing.
  // Rules hold the Sprite or Group itself, and a Group's membership is read at
  // the moment of the question, so a sprite that joins a group later is
  // covered at once (Group.push/remove refilter the member that moved).
  // Sensors (addSensor() boxes, collider = 'none') are never filtered: they
  // make no push, and a feet sensor must keep seeing what passes by.
  const PASS_RULES_ = []; // { a, b }: each a Sprite or a Group
  let PASS_HOOKED_ = false;
  function _passSide(side, s) { return side instanceof Group ? side.includes(s) : side === s; }
  function _passes(sa, sb) {
    for (const r of PASS_RULES_) {
      if ((_passSide(r.a, sa) && _passSide(r.b, sb)) || (_passSide(r.a, sb) && _passSide(r.b, sa))) return true;
    }
    return false;
  }
  function _hookPassFilter() {
    if (PASS_HOOKED_) return;
    PASS_HOOKED_ = true;
    const proto = pl.Fixture.prototype;
    const original = proto.shouldCollide;
    proto.shouldCollide = function (that) {
      if (PASS_RULES_.length && !this.isSensor() && !that.isSensor()) {
        const a = this.getBody().getUserData(), b = that.getBody().getUserData();
        if (a instanceof Sprite && b instanceof Sprite && _passes(a, b)) return false;
      }
      return original.call(this, that);
    };
  }
  // Tell planck to ask again about every contact this sprite has, and wake it
  // so a resting sprite notices (a rule added or removed changes who it touches).
  function _refilterSprite(s) {
    if (!s || s._dead || !s._body) return;
    for (let f = s._body.getFixtureList(); f; f = f.getNext()) f.refilter();
    s._body.setAwake(true);
  }
  function _passThru(self, other, on, call) {
    if (!(other instanceof Sprite) && !(other instanceof Group)) {
      throw new TypeError(`${call}: other must be a sprite or a group, like bullets.passThru(enemyBullets), not ${other === null ? 'null' : typeof other === 'string' ? JSON.stringify(other) : typeof other}`);
    }
    if (on !== undefined && typeof on !== 'boolean') {
      throw new TypeError(`${call}: the second argument must be true or false, like bullets.passThru(enemyBullets, false) to go back to colliding, not ${_show(on)}`);
    }
    if (self === other && self instanceof Sprite) {
      throw new TypeError(`${call}: a sprite cannot pass through itself. Pass a different sprite or a group.`);
    }
    const same = (r) => (r.a === self && r.b === other) || (r.a === other && r.b === self);
    if (on === false) {
      for (let i = PASS_RULES_.length - 1; i >= 0; i--) if (same(PASS_RULES_[i])) PASS_RULES_.splice(i, 1);
    } else {
      _hookPassFilter();
      if (!PASS_RULES_.some(same)) PASS_RULES_.push({ a: self, b: other });
    }
    for (const side of [self, other]) {
      if (side instanceof Group) for (const s of [...side]) _refilterSprite(s);
      else _refilterSprite(side);
    }
  }
  // ---- tween (#162) ---------------------------------------------------------
  //
  //   player.tween('x', 1.5, 400, 'easeInOut', 3)
  //   property in quotes, seconds, the new value, the easing, how many trips.
  //
  // properties: x, y, rotation, scale (both axes), opacity, w, h (width and
  //   height are accepted too). A tween starts from the value the property has
  //   when tween() is called.
  // easing: 'linear' (the default), 'easeIn', 'easeOut', 'easeInOut', 'bounce'.
  //   None overshoots, so a w or h tween never goes the wrong side of its ends.
  // loops counts TRIPS, each one taking `seconds`: 1 (the default) goes there
  //   and stays; 2 goes there and back; 3 there, back and there again; and so
  //   on, turning round each time (a yoyo). 0 or Infinity never stops. An odd
  //   number ends at the target, an even number back at the start.
  // time is frames, 60 a second, counted by the engine's own loop: a tween
  //   pauses with noLoop() and is dropped when its sprite is removed.
  // one tween per property: tween() on a property that is already moving
  //   replaces the old one (which ends false) -- unless it is the very same
  //   call, which does nothing, so a tween written in update() does not
  //   restart every frame (like setting the same texture).
  // physics: x, y and rotation are PLACED each frame, not pushed. The tweened
  //   axis' speed is set to 0 every frame, so gravity cannot build up a speed
  //   that fights the tween and the sprite just falls normally once it ends.
  //   A static or kinematic sprite is moved the same way, and whatever rests
  //   on it is woken so it does not hang in the air. A dynamic sprite that is
  //   placed inside a wall is pushed out by the solver, not stopped by it.
  const TWEEN_PROPS_ = { x: 'x', y: 'y', rotation: 'rotation', scale: 'scale', opacity: 'opacity', w: 'w', h: 'h', width: 'w', height: 'h' };
  const TWEEN_EASINGS_ = {
    linear: (u) => u,
    easein: (u) => u * u,
    easeout: (u) => 1 - (1 - u) * (1 - u),
    easeinout: (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2),
    bounce: (u) => {
      const n = 7.5625, d = 2.75;
      if (u < 1 / d) return n * u * u;
      if (u < 2 / d) { u -= 1.5 / d; return n * u * u + 0.75; }
      if (u < 2.5 / d) { u -= 2.25 / d; return n * u * u + 0.9375; }
      u -= 2.625 / d;
      return n * u * u + 0.984375;
    },
  };
  const TWEENING_ = new Set(); // sprites with a tween running
  function _tweenProp(v, call, ex) {
    const k = typeof v === 'string' ? v.toLowerCase() : null;
    if (k !== null && Object.prototype.hasOwnProperty.call(TWEEN_PROPS_, k)) return TWEEN_PROPS_[k];
    throw new TypeError(`${call}: property must be one of 'x', 'y', 'rotation', 'scale', 'opacity', 'w' or 'h', in quotes, like ${ex}, not ${_show(v)}`);
  }
  function _tweenStart(s, property, seconds, target, type, loops) {
    const call = 'sprite.tween(property, seconds, target, type, loops)';
    const ex = "player.tween('x', 1.5, 400, 'easeInOut', 3)";
    const prop = _tweenProp(property, call, ex);
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
      throw new TypeError(`${call}: seconds must be a number of seconds, 0 or more, like ${ex}, not ${_show(seconds)}`);
    }
    if (typeof target !== 'number' || !Number.isFinite(target)) {
      throw new TypeError(`${call}: target must be the number to end on, like ${ex}, not ${_show(target)}`);
    }
    const easeName = type === undefined ? 'linear' : typeof type === 'string' ? type.toLowerCase() : null;
    if (easeName === null || !Object.prototype.hasOwnProperty.call(TWEEN_EASINGS_, easeName)) {
      throw new TypeError(`${call}: type must be 'linear', 'easeIn', 'easeOut', 'easeInOut' or 'bounce', like ${ex}, not ${_show(type)}`);
    }
    let legs = 1;
    if (loops !== undefined) {
      if (typeof loops !== 'number' || Number.isNaN(loops) || loops < 0) {
        throw new TypeError(`${call}: loops must be a number of trips, 1 or more (0 or Infinity for ever), like ${ex}, not ${_show(loops)}`);
      }
      legs = loops === 0 || loops === Infinity ? Infinity : Math.max(1, Math.floor(loops));
    }
    if (s._dead) return Promise.resolve(false);
    const old = s._tweens && s._tweens.get(prop);
    if (old && old.seconds === seconds && old.target === target && old.easeName === easeName && old.legs === legs) return old.promise;
    if (old) _tweenEnd(s, old, false);
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    const tw = {
      prop, seconds, target, easeName, legs, ease: TWEEN_EASINGS_[easeName], resolve, promise,
      total: seconds * FPS, t: 0, leg: 0,
      from: prop === 'scale' ? { x: s.scale.x, y: s.scale.y } : s[prop],
    };
    if (!s._tweens) s._tweens = new Map();
    s._tweens.set(prop, tw);
    TWEENING_.add(s);
    return promise;
  }
  function _tweenEnd(s, tw, finished) {
    if (s._tweens && s._tweens.get(tw.prop) === tw) s._tweens.delete(tw.prop);
    if (s._tweens && s._tweens.size === 0) TWEENING_.delete(s);
    tw.resolve(finished);
  }
  function _tweenActive(s, property) {
    const prop = property === undefined ? null : _tweenProp(property, 'sprite.tweening(property)', "player.tweening('x')");
    if (!s._tweens) return false;
    return prop === null ? s._tweens.size > 0 : s._tweens.has(prop);
  }
  function _tweenStop(s, property) {
    const prop = property === undefined ? null : _tweenProp(property, 'sprite.stopTween(property)', "player.stopTween('x')");
    if (!s._tweens) return;
    if (prop === null) { for (const tw of [...s._tweens.values()]) _tweenEnd(s, tw, false); return; }
    const tw = s._tweens.get(prop);
    if (tw) _tweenEnd(s, tw, false);
  }
  function _tweenApply(s, tw, v) {
    const body = s._body;
    switch (tw.prop) {
      case 'x': s.x = v; body.setLinearVelocity(pl.Vec2(0, body.getLinearVelocity().y)); break;
      case 'y': s.y = v; body.setLinearVelocity(pl.Vec2(body.getLinearVelocity().x, 0)); break;
      case 'rotation': s.rotation = v; body.setAngularVelocity(0); break;
      case 'scale': s.scale = { x: tw.from.x + (tw.target - tw.from.x) * v, y: tw.from.y + (tw.target - tw.from.y) * v }; break;
      case 'opacity': s.opacity = v; break;
      case 'w': s.w = v; break;
      case 'h': s.h = v; break;
    }
    if (tw.prop === 'x' || tw.prop === 'y' || tw.prop === 'rotation') {
      // A sleeping body would stay asleep in the air, and so would whatever rests on it.
      body.setAwake(true);
      for (let e = body.getContactList(); e; e = e.next) e.other.setAwake(true);
    }
  }
  // Once a frame, after every update() and before physics.
  function _stepTweens() {
    for (const s of [...TWEENING_]) {
      if (s._dead || !s._tweens) { TWEENING_.delete(s); continue; }
      for (const tw of [...s._tweens.values()]) {
        if (s._tweens.get(tw.prop) !== tw) continue; // replaced by an earlier tween's callback
        tw.t += 1;
        let done = false;
        // A scale tween runs 0..1 along the way and is turned into sizes in _tweenApply.
        const a = tw.prop === 'scale' ? 0 : tw.from, b = tw.prop === 'scale' ? 1 : tw.target;
        let u = tw.total > 0 ? tw.t / tw.total : 1;
        while (u >= 1) {
          tw.leg++;
          if (tw.leg >= tw.legs || tw.total <= 0) { u = 1; done = true; break; } // 0 seconds is a jump, never a loop
          tw.t -= tw.total; // carry the spare time into the next trip
          u = tw.total > 0 ? tw.t / tw.total : 1;
        }
        const forward = done ? (tw.leg - 1) % 2 === 0 : tw.leg % 2 === 0;
        const e = tw.ease(Math.min(1, Math.max(0, u)));
        _tweenApply(s, tw, forward ? a + (b - a) * e : b + (a - b) * e);
        if (done) _tweenEnd(s, tw, true);
      }
    }
  }
  // A deleted sprite's tweens end (false) with it.
  function _tweenForget(s) {
    if (!s._tweens) return;
    for (const tw of [...s._tweens.values()]) _tweenEnd(s, tw, false);
  }

  // A deleted sprite's rules go with it (a Group's rule stays: the group lives on).
  function _passForget(s) {
    for (let i = PASS_RULES_.length - 1; i >= 0; i--) {
      if (PASS_RULES_[i].a === s || PASS_RULES_[i].b === s) PASS_RULES_.splice(i, 1);
    }
  }

  // ---- animation (2.4.x) --------------------------------------------------
  // Minimal sprite-sheet animation: a named horizontal frame-strip, advanced
  // on a fixed delay. Not the reference API's full texture-atlas system (no multi-row
  // atlases, no addAnis) — real lesson code only ever calls addAni/changeAni.

  class Ani {
    constructor(name, sheetUrl, frameCount, frameDelays) {
      this.name = name;
      this.frameCount = frameCount || 1;
      this.frameDelay = 4; // game frames per animation frame (the reference API default)
      // OPTIONAL per-frame holds, one entry per frame. Null for everything
      // addAni() builds, so the uniform-delay path below is what it has always
      // been -- this exists for textures drawn in an editor, where a pose can
      // be held longer than the frames around it.
      this.frameDelays = Array.isArray(frameDelays) && frameDelays.length === this.frameCount
        ? frameDelays.map(function (d) { return Math.max(1, Math.floor(d) || 1); })
        : null;
      this._frame = 0;
      this._tick = 0;
      // How many times it plays: true (the default) forever, false once, a
      // number n plays it n times. A finished animation stays on its last
      // frame (a door that opens and stays open). Setting `frame = 0` plays it
      // again from the start, with the count starting over; setting `loop` to
      // a different value starts the count over from wherever it is.
      this._loop = true;
      this._played = 0;   // complete passes so far (last frame back to the first)
      // The last pass has ended: its last frame has shown for its whole hold.
      // `finished` reads it. Until 2026-12-01 a finished animation simply stopped
      // counting on its last frame, so nothing could tell the sketch it was over,
      // and a "go back to idle when it ends" check would have cut that frame short.
      this._done = false;
      this.spriteSheet = loadArt_(sheetUrl);
    }
    // Which frame is showing, 0 first. Setting it jumps there (shCode #110):
    // `sprite.ani.frame = 2` shows the third frame from the start of its
    // duration. It used to be a plain field, so a jump kept the old frame's
    // count (the new frame could last one game frame or a whole hold), a
    // frame past the end drew a blank slice of the sheet, and 1.5 drew half
    // of two frames. Now a whole number is required and it wraps, so -1 is
    // the last frame and frameCount is the first again.
    get frame() { return this._frame; }
    set frame(n) {
      if (typeof n !== 'number' || !Number.isFinite(n)) return;
      const c = this.frameCount;
      this._frame = ((Math.trunc(n) % c) + c) % c;
      this._tick = 0;
      this._done = false;                        // a jump means it is playing again
      if (this._frame === 0) this._played = 0;   // `frame = 0` replays it, count and all
    }
    // true (forever), false (once), or how many times to play: `loop = 3`.
    // 0, negatives and fractions below 1 count as once; Infinity is forever.
    // Setting the value it already has does nothing, so `loop = 3` inside
    // update() still stops after three (like setting the same texture); a new
    // value starts the count over.
    get loop() { return this._loop; }
    set loop(v) {
      const next = _loopValue(v);
      if (next === this._loop) return;
      this._loop = next;
      this._played = 0;
      this._done = false;   // a new count carries on from the frame showing
    }
    // true once the animation has played all the times it was told to and its
    // last frame has shown for its whole hold: `if (s.texture.finished) ...`.
    // Never true for one that loops forever. A one-picture animation has
    // nothing left to play, so it reads true (as a still texture does), and a
    // "go back to idle when it ends" check moves on instead of waiting for ever.
    get finished() { return this.frameCount <= 1 || this._done; }
    // On the last frame: is this the end of the last pass?
    _finished() {
      const l = this._loop;
      if (l === true) return false;
      if (l === false) return true;
      return this._played + 1 >= l;
    }
    // How many game frames the frame showing now has been on screen, 0 when
    // it has just started. A frame with a duration of 3 shows for ticks 0, 1
    // and 2. Set it after .frame to start part-way through a frame: `ani.frame
    // = 1; ani.tick = 1;` is the second game frame of frame 1 (#110). It is
    // kept below that frame's duration.
    get tick() { return this._tick; }
    set tick(n) {
      if (typeof n !== 'number' || !Number.isFinite(n)) return;
      this._tick = Math.max(0, Math.min(this.holdOf(this._frame) - 1, Math.trunc(n)));
    }
    /** How long the frame showing right now is held, in game frames. */
    holdOf(frame) {
      if (this.frameDelays) return this.frameDelays[frame];
      return this.frameDelay;
    }
    // pause() freezes the animation on the frame showing (shCode #117). A paused
    // animation keeps its frame, its tick and its loop count; `paused` reads
    // which it is.
    pause() { this._paused = true; }
    // play(n): play it n times from the first frame (play(1) once, play(3) three
    // times, play(Infinity) for ever), the count and the restart in one step, so
    // there is no `loop` to remember to set after choosing the texture and no
    // `frame = 0` to replay it (2026-12-01). Asking for what is already
    // happening does nothing, as setting the same texture does: play(1) written
    // every frame while a key is held does not freeze on the first frame. It
    // starts over only when the count is different, or the animation has
    // finished or is paused.
    // play() with no number carries on after pause() and replays a finished one.
    play(times) {
      if (times === undefined) {
        if (this._done) this.frame = 0;
        this._paused = false;
        return;
      }
      if (typeof times === 'string') {
        _warnOnce('ani.play:string', 'play() takes how many times to play, not a name: sprite.texture.play(' + JSON.stringify(times).replace(/"/g, "'") + ') did nothing. ' +
          "Choose the texture first, then play it: sprite.texture = 'swing'; sprite.texture.play(1);");
        return;
      }
      if (typeof times !== 'number' && typeof times !== 'boolean') return;
      if (typeof times === 'number' && Number.isNaN(times)) return;
      const next = _loopValue(times);
      if (next === this._loop && !this._done && !this._paused) return;
      this._loop = next;
      this._paused = false;
      this.frame = 0;   // also starts the count over and clears `finished`
    }
    get paused() { return !!this._paused; }
    _advance() {
      if (this._paused || this._done || this.frameCount <= 1) return;
      const last = this.frameCount - 1;
      if (++this._tick < this.holdOf(this._frame)) return;
      if (this._frame >= last) {
        // The last frame has had its whole hold. The end of the last pass stays
        // on it (a door that opens and stays open) and reads `finished`.
        if (this._finished()) { this._done = true; this._tick = this.holdOf(this._frame) - 1; return; }
        this._played++;
      }
      this._tick = 0;
      this._frame = (this._frame + 1) % this.frameCount;
    }
    /** Prints as its name: text('using ' + s.texture) reads 'using coin'. */
    toString() { return String(this.name); }
  }

  // What `sprite.texture` reads back for a STILL texture: the same fields an
  // animated one (an Ani) has, so a sketch can read .name / .frameCount the
  // same way for both. One picture, so frame stays 0 and the timing fields do
  // nothing.
  class StillTexture {
    constructor(name) {
      this.name = name;
      this.frame = 0;
      this.frameCount = 1;
      this.frameDelay = 4;
      this.frameDelays = null;
      this.loop = true;
    }
    // One picture: nothing to pause, so these do nothing rather than throw.
    pause() {}
    play() {}
    get paused() { return false; }
    // Nothing to play, so it is already over: a "go back to idle when it ends"
    // check moves on instead of waiting for ever.
    get finished() { return true; }
    toString() { return String(this.name); }
  }

  // What `loop = v` and `play(v)` mean: true (forever), false (once), or how
  // many times. 0, negatives and fractions below 1 count as once; Infinity is
  // forever; other numbers are floored.
  function _loopValue(v) {
    if (typeof v === 'number') return v >= 1 ? (Number.isFinite(v) ? Math.floor(v) : true) : false;
    return v !== false;
  }

  // Per-sprite named-animation registry (`sprite.addAni` fills it in).
  class Anis {}

  // ---- group ------------------------------------------------------------

  class Group extends Array {
    constructor(props) {
      super();
      if (props) Object.assign(this, props);

      // `new groupName.Sprite(...)` factory (2.3.3): a sprite subclass bound to
      // this group instance that copies the group's current own properties on
      // as defaults, then joins the group. Defined non-enumerable so it never
      // shows up in the default-property copy loop below (or in `Object.keys`
      // on the group, which would otherwise see it as a spurious "default").
      const group = this;
      class GroupSprite extends Sprite {
        constructor(...args) {
          super(...args);
          const madeAt = this._centre(); // where new group.Sprite(x, y) was asked to put it
          // The group's settings first (in the order they were last
          // written), then any field the sketch made up itself (hp, points).
          if (group._defaults) for (const [key, v] of group._defaults) this[key] = v;
          for (const key of Object.keys(group)) {
            if (/^\d+$/.test(key)) continue; // array indices = existing members, not defaults
            this[key] = group[key];
          }
          if (group._groupImage != null) this.image = group._groupImage;
          if (group._groupTexture != null) this.texture = group._groupTexture;
          if (group._groupPattern != null) this.pattern = group._groupPattern;
          // A group whose origin is not the middle: x and y of the constructor
          // are THAT point, so it is placed now that every size is known.
          if (this._origin !== 'center') this._pos._write(madeAt.x, madeAt.y);
          group.push(this);
        }
      }
      Object.defineProperty(this, 'Sprite', { value: GroupSprite, enumerable: false });
    }
    // group.newSprite(...) is `new group.Sprite(...)` under another name: the
    // same factory, so it gets every group default (colour, collider, size,
    // made-up fields). It used to build a plain Sprite and only push it.
    newSprite(...args) { return new this.Sprite(...args); }

    // texture: same cascade-and-remember behaviour as `image`, by catalog name.
    get texture() { return this._groupTexture == null ? null : this._groupTexture; }
    set texture(name) {
      Object.defineProperty(this, '_groupTexture', { value: name, writable: true, configurable: true, enumerable: false });
      for (const s of this) s.texture = name;
    }

    // pattern: same cascade-and-remember behaviour as `image` above, for repeating fills.
    get pattern() { return this._groupPattern == null ? null : this._groupPattern; }
    set pattern(art) {
      Object.defineProperty(this, '_groupPattern', { value: art, writable: true, configurable: true, enumerable: false });
      for (const s of this) s.pattern = art;
    }

    // image: art for every member, current and future — `coins.image = '🪙'`.
    // Cascades like autoDraw below AND is remembered as the default for the
    // `new coins.Sprite()` factory (which copies enumerable props, so this
    // accessor on the prototype is applied separately in GroupSprite).
    get image() { return this._groupImage == null ? null : this._groupImage; }
    set image(art) {
      Object.defineProperty(this, '_groupImage', { value: art, writable: true, configurable: true, enumerable: false });
      for (const s of this) s.image = art;
    }

    // Track membership on every sprite pushed in, however it gets here
    // (direct `.push()`, `.newSprite()`, or the `.Sprite` factory above) —
    // `sprite.delete()` needs to know every group to unparent itself from.
    //
    // Dedupes against the ARRAY itself (`this.includes(s)`), not just the
    // sprite's own `_groups` bookkeeping: a sprite popped out via
    // `coins.pop()` bypasses `remove()`, so it keeps a stale `_groups` entry
    // even though it's no longer in the array. Without this check, pushing
    // it back a second time skipped `_groups` (already listed there) but
    // still called `super.push()`, adding a second array slot — and
    // `delete()`'s `indexOf`/`splice` only ever removes ONE of them,
    // leaving a dead ghost entry that inflates `group.length` forever.
    push(...sprites) {
      for (const s of sprites) {
        if (this.includes(s)) continue; // already a member — a no-op, like the reference API
        if (s && s._groups && !s._groups.includes(this)) s._groups.push(this);
        super.push(s);
        if (PASS_RULES_.length) _refilterSprite(s); // a passThru() rule may now cover it
        // A group's autoDraw/autoUpdate, once set, reach members that join
        // later too (shCode #124).
        if (s && this._autoDraw !== undefined) s.autoDraw = this._autoDraw;
        if (s && this._autoUpdate !== undefined) s.autoUpdate = this._autoUpdate;
      }
      return this.length;
    }

    // `group.remove(sprite)` only unparents — the sprite keeps existing,
    // drawing, and running physics. Use `sprite.delete()` to destroy it
    // (2.3.3/2.3.7: "group.remove(sprite) only unparents; there is no
    // sprite.remove() on Group" — a real, documented distinction this
    // engine previously got wrong by destroying on group.remove()).
    // Because `coins.remove(c)` reads like "get rid of c", the first such
    // call each run that leaves a live sprite behind says so in the console.
    remove(s) {
      const i = this.indexOf(s);
      if (i >= 0) this.splice(i, 1);
      if (s && s._groups) {
        const gi = s._groups.indexOf(this);
        if (gi >= 0) s._groups.splice(gi, 1);
      }
      if (i >= 0 && PASS_RULES_.length) _refilterSprite(s); // it left a group a passThru() rule names
      // Said at the END of the frame, and only if the sprite is still alive
      // then: coins.remove(c); c.remove(); is fine and says nothing.
      if (s instanceof Sprite && !s._dead) REMOVED_FROM_GROUP_.push([s, this, [...(s._groups || [])]]);
    }
    // add(sprite) is push(sprite) under a different name — same membership
    // bookkeeping, same dedupe-against-the-array behavior.
    add(...sprites) { return this.push(...sprites); }
    contains(s) { return this.includes(s); }
    // delete()/deleteAll(): destroy every CURRENT member. Both do the exact
    // same thing under two names (the reference API documents both spellings) —
    // deleting each sprite already empties this group as a side effect
    // (Sprite.delete() unparents from every group it's in, above), so there
    // is nothing left to separately "clear".
    delete() { for (const s of [...this]) s.delete(); }
    deleteAll() { this.delete(); }
    // amount: the reference API's target-count property (the reference implementation) — get
    // reads member count; SET adds or removes members to reach the target,
    // using this group's own `.Sprite` factory for a real add (so new
    // members inherit the group's defaults exactly like `new coins.Sprite()`
    // would) and deleting from the front to shrink. A genuine spawner, not
    // skipped — this file already has the factory the reference API's version
    // leans on, so building it is a straight port rather than a guess.
    get amount() { return this.length; }
    set amount(target) {
      const diff = target - this.length;
      if (diff > 0) { for (let i = 0; i < diff; i++) new this.Sprite(0, 0); }
      else { for (let i = 0; i < -diff; i++) this[0]?.delete(); }
    }
    // passThru(other, on = true): every member passes through `other` (a sprite or
    // a group), and so do members that join later. Returns the group.
    passThru(other, on) { _passThru(this, other, on, 'group.passThru(other)'); return this; }

    // The touch verbs, asked of every member (see the table on Sprite):
    // a count verb answers with the longest count, the rest with "any".
    // Every member is visited, so each one's callbacks fire.
    _verb(name, other, cb, count) {
      let best = 0;
      for (const s of [...this]) {
        const v = s[name](other, cb);
        if (v > best) best = v;
      }
      return count ? +best : !!best;
    }
    overlaps(other, cb) { return this._verb('overlaps', other, cb, false); }
    overlapping(other, cb) { return this._verb('overlapping', other, cb, true); }
    overlapped(other, cb) { return this._verb('overlapped', other, cb, false); }
    colliding(other, cb) { return this._verb('colliding', other, cb, true); }
    collides(other, cb) { return this._verb('collides', other, cb, false); }
    collided(other, cb) { return this._verb('collided', other, cb, false); }

    // Cascading versions of the Sprite methods of the same name. A group
    // already cascades PROPERTIES (`coins.color = 'gold'`), so a student
    // reasonably expects `enemies.moveTowards(player)` to work too — and on
    // The reference API (the reference implementation) it does.
    applyForce(fx, fy) { for (const s of [...this]) s.applyForce(fx, fy); }
    applyTorque(t) { for (const s of [...this]) s.applyTorque(t); }
    applyForceScaled(fx, fy) { for (const s of [...this]) s.applyForceScaled(fx, fy); }
    moveTowards(x, y, tracking) { for (const s of [...this]) s.moveTowards(x, y, tracking); }
    moveAway(x, y, repel) { for (const s of [...this]) s.moveAway(x, y, repel); }
    attractTo(x, y, force) { for (const s of [...this]) s.attractTo(x, y, force); }
    repelFrom(x, y, force) { for (const s of [...this]) s.repelFrom(x, y, force); }

    // autoDraw/autoUpdate: set on every CURRENT member, and remembered for
    // every sprite that joins the group later (push() applies it), so
    // `allSprites.autoDraw = false` once in setup() also covers the bullets
    // made a minute later. It used to reach only the members already there, so
    // a sketch had to set it again every frame (shCode #124). The getter
    // reports true only if every member agrees, so a partially-toggled group
    // reads as false rather than silently picking one member's answer; an
    // empty group reports what it was last told (true if never).
    get autoDraw() { return this.length ? this.every((s) => s.autoDraw) : this._autoDraw !== false; }
    set autoDraw(v) {
      Object.defineProperty(this, '_autoDraw', { value: !!v, writable: true, configurable: true, enumerable: false });
      for (const s of this) s.autoDraw = !!v;
    }
    get autoUpdate() { return this.length ? this.every((s) => s.autoUpdate) : this._autoUpdate !== false; }
    set autoUpdate(v) {
      Object.defineProperty(this, '_autoUpdate', { value: !!v, writable: true, configurable: true, enumerable: false });
      for (const s of this) s.autoUpdate = !!v;
    }

    // group.draw(): paint this group's sprites NOW, lowest layer first, the
    // way the engine paints them after draw() (camera, culling, a sprite's own
    // .draw, its animation). It draws them whatever autoDraw says, so with
    // `allSprites.autoDraw = false` a sketch decides when the world is drawn:
    // `background(...)`, then `allSprites.draw()`, then text on top
    // (shCode #124). screenSpace members are drawn after the rest, without the
    // camera, as the engine does. Call it in update() or draw(); in drawTop()
    // the camera is off, so world sprites would be drawn without it.
    draw() {
      if (!CTX_) return;
      const list = this.filter((s) => s && !s._dead).sort((a, b) => a.layer - b.layer);
      _drawSprites(list.filter((s) => !s.screenSpace), true, true);
      _drawSprites(list.filter((s) => s.screenSpace), false, true);
    }

    // group.update(): run each member's own update() function once now, in
    // member order, skipping deleted sprites. Like draw() ignoring autoDraw,
    // this ignores autoUpdate: `allSprites.autoUpdate = false` stops the
    // engine's automatic pass, and calling allSprites.update() yourself
    // decides when member updates run (shCode #205). Snapshot the members so
    // an update that deletes or adds sprites cannot disturb the loop.
    update() {
      for (const s of [...this]) {
        if (s && !s._dead && typeof s.update === 'function') s.update();
      }
    }

    // cull(margin) or cull(top, bottom, left, right): delete members that have
    // drifted this far outside the canvas, returning how many went. With a
    // callback, it runs that instead of deleting — the escape hatch for
    // "wrap around" and "respawn at the top" instead of "destroy".
    //
    // Every spawner lesson currently hand-rolls this as a backwards for-loop,
    // and 6-1-12-challenges already sends students to read the docs for it.
    cull(top = 0, bottom, left, right, cb) {
      if (typeof bottom === 'function') { cb = bottom; bottom = undefined; }
      if (bottom === undefined) bottom = top;
      if (left === undefined) left = top;
      if (right === undefined) right = left;
      if ([top, bottom, left, right].some((n) => typeof n !== 'number' || isNaN(n))) {
        throw new TypeError('group.cull() boundaries must be numbers');
      }
      if (cb !== undefined && typeof cb !== 'function') {
        throw new TypeError('the callback to group.cull() must be a function');
      }
      // Bounds are in world space, so a scrolled camera culls against what is
      // actually on screen rather than against the origin. `top` is always the
      // margin past the top EDGE of the screen: the larger y in 'math' mode.
      let minX, minY, maxX, maxY;
      if (ORIGIN_ === 'math') {
        minX = camera.x - W_ / 2 - left; maxX = camera.x + W_ / 2 + right;
        minY = camera.y - H_ / 2 - bottom; maxY = camera.y + H_ / 2 + top;
      } else {
        minX = _camLeft() - left; minY = _camTop() - top;
        maxX = _camLeft() + W_ + right; maxY = _camTop() + H_ + bottom;
      }
      let culled = 0;
      // Snapshot first: deleting a member mutates the array underneath us.
      for (const s of [...this]) {
        const m = s._centre(); // where the body is, whatever the sprite's origin says
        if (m.x < minX || m.y < minY || m.x > maxX || m.y > maxY) {
          culled++;
          if (cb) cb(s, culled);
          else s.delete();
        }
      }
      return culled;
    }
  }

  // What a group passes on to its members. Writing one of these on a group
  // sets it on every CURRENT member and remembers it for every future one
  // (`new group.Sprite()`, Tiles, group.amount) -- the way group.image always
  // worked. They used to be stored only as defaults for future members, so
  // `enemies.color = 'red'` after the enemies existed changed nothing on
  // screen. The list is how a sprite looks and what it is made of; where it
  // is and how it moves (x, vel, life, rotation) stay per sprite, and a field
  // the sketch invents (hp) is still a default for new members only.
  const GROUP_CASCADE_ = [
    'color', 'colour', 'stroke', 'strokeWeight', 'layer', 'visible', 'opacity', 'debug',
    'text', 'textColor', 'textFill', 'textSize', 'textFont', 'textStroke', 'textStrokeWeight',
    'w', 'h', 'width', 'height', 'diameter', 'd', 'r', 'radius', 'shape',
    'collider', 'body', 'physicsType', 'bounciness', 'friction', 'density',
    'drag', 'rotationDrag', 'rotationLock', 'gravityScale', 'origin', 'textureFit', 'tint',
  ];
  const GROUP_CHECK_ = {};
  for (const k of ['w', 'h', 'width', 'height', 'diameter', 'd', 'r', 'radius']) GROUP_CHECK_[k] = _size;
  for (const k of ['bounciness', 'friction', 'density', 'drag', 'rotationDrag', 'gravityScale']) GROUP_CHECK_[k] = _num;
  GROUP_CHECK_.origin = _originName;
  GROUP_CHECK_.textureFit = _fitName;
  GROUP_CHECK_.tint = _tintName;
  for (const prop of GROUP_CASCADE_) {
    Object.defineProperty(Group.prototype, prop, {
      configurable: true,
      get() { return this._defaults && this._defaults.has(prop) ? this._defaults.get(prop) : undefined; },
      set(v) {
        // Checked here, when the group is told, not when a member is made later.
        if (GROUP_CHECK_[prop]) GROUP_CHECK_[prop](v, `group.${prop}`);
        if (!this._defaults) Object.defineProperty(this, '_defaults', { value: new Map() });
        this._defaults.delete(prop); // re-insert, so members replay writes in the order they were made
        this._defaults.set(prop, v);
        // Skip members already there: some of these rebuild the collider.
        for (const s of [...this]) if (s[prop] !== v) s[prop] = v;
      },
    });
  }

  // A group's scale (shCode #108) cascades like the settings above, and one
  // axis can be set on its own: `walls.scale.y = 3` stretches every wall up and
  // down and leaves their widths alone. `group.scale = 2` (both axes),
  // `{ x: 2 }` or `{ x: 2, y: 1 }` and `[2, 1]` work too. An axis the write does
  // not name keeps each member's own value. Before this a group's scale was a
  // plain field: it reached only sprites made afterwards, and `.x` on the
  // number 2 changed nothing at all. The default kept for new members is the
  // whole {x, y}, so they match what the group was last told.
  Object.defineProperty(Group.prototype, 'scale', {
    configurable: true,
    get() {
      const group = this;
      const cur = () => (this._defaults && this._defaults.get('scale')) || { x: 1, y: 1 };
      return {
        get x() { return cur().x; },
        set x(n) { group.scale = { x: n }; },
        get y() { return cur().y; },
        set y(n) { group.scale = { y: n }; },
      };
    },
    set(v) {
      const pick = (n) => (typeof n === 'number' && Number.isFinite(n) ? (n || 0.01) : undefined);
      let x, y;
      if (typeof v === 'number') x = y = pick(v);
      else if (v && typeof v === 'object') { x = pick(v.x ?? v[0]); y = pick(v.y ?? v[1]); }
      if (x === undefined && y === undefined) return;
      if (!this._defaults) Object.defineProperty(this, '_defaults', { value: new Map() });
      const prev = this._defaults.get('scale') || { x: 1, y: 1 };
      this._defaults.delete('scale');
      this._defaults.set('scale', { x: x ?? prev.x, y: y ?? prev.y });
      const write = {};
      if (x !== undefined) write.x = x;
      if (y !== undefined) write.y = y;
      for (const s of [...this]) s.scale = write;
    },
  });

  // Implicit group every sprite auto-joins on creation (2.3.7: "removes it
  // from every group it belongs to, including the implicit allSprites").
  // Real usage: `player.colliding(allSprites)` (2.4.10 platformer) to test
  // against "anything", not one specific ground sprite/group.
  const allSprites = new Group();

  // ---- tile maps and walls ------------------------------------------------

  // new Tiles(map, x, y, w, h, legend): builds a level out of rows of text.
  //
  //   walls = new Group(); walls.collider = 'static'; walls.color = 'gray';
  //   coins = new Group(); coins.collider = 'none';  coins.diameter = 14;
  //   level = new Tiles([
  //     '##########',
  //     '#  c   c #',
  //     '##########',
  //   ], 20, 20, 40, 40, { '#': walls, 'c': coins });
  //
  // Each character that the legend names becomes one `new group.Sprite()`
  // from that group, so the group's defaults (collider, color, diameter,
  // texture, custom fields) apply exactly as they would by hand. Any other
  // character (a space, '.') is an empty cell. Column c of row r is centred
  // at (x + c * w, y + r * h), so x, y is the CENTRE of the top-left tile,
  // the same way a sprite's x, y is its centre; a group default size (e.g.
  // coins.diameter) wins over the tile size. `h` defaults to `w`. Rows go
  // DOWN the screen in both coordinate modes -- the first string is the top
  // row -- so in 'math' mode (y up) row r is centred at y - r * h.
  //
  // The Tiles object is itself a Group holding every sprite it made, in
  // reading order, so `level.delete()` clears the level. Legend keys may be
  // any single character, emoji included.
  //
  // p5play builds tiles from groups that carry a `.tile` letter instead of
  // a legend; this takes the legend, so the map and what it means sit side
  // by side in the sketch. (p5play's form is recalled, not verified.)
  class Tiles extends Group {
    // tiles.filter(...) and friends hand back a plain Group, not a new map.
    static get [Symbol.species]() { return Group; }
    constructor(map, x, y, w, h, legend) {
      super();
      const sig = 'new Tiles(map, x, y, w, h, legend)';
      if (!Array.isArray(map) || map.some((row) => typeof row !== 'string')) {
        throw new TypeError(`${sig}: map must be an array of strings, one string per row`);
      }
      if (typeof x !== 'number' || typeof y !== 'number') {
        throw new TypeError(`${sig}: x and y must be numbers (the centre of the top-left tile)`);
      }
      if (typeof w !== 'number' || !(w > 0)) {
        throw new TypeError(`${sig}: w must be a number above 0 (the width of one tile)`);
      }
      if (h === undefined || h === null) h = w;
      if (typeof h !== 'number' || !(h > 0)) {
        throw new TypeError(`${sig}: h must be a number above 0 (the height of one tile)`);
      }
      if (!legend || typeof legend !== 'object') {
        throw new TypeError(`${sig}: legend must be an object naming the Group each character builds, like { '#': walls }`);
      }
      for (const key of Object.keys(legend)) {
        if (!(legend[key] instanceof Group)) {
          throw new TypeError(`${sig}: legend['${key}'] must be a Group (made with new Group())`);
        }
      }
      const rowStep = ORIGIN_ === 'math' ? -h : h; // the next row is further down the screen
      for (let r = 0; r < map.length; r++) {
        const cells = Array.from(map[r]); // by character, so an emoji is one cell
        for (let c = 0; c < cells.length; c++) {
          const ch = cells[c];
          if (!Object.prototype.hasOwnProperty.call(legend, ch)) continue;
          this.push(new legend[ch].Sprite(x + c * w, y + r * rowStep, w, h));
        }
      }
    }
  }

  // new Walls(thickness = 50): four static walls just OUTSIDE the edges of
  // what the canvas shows, so sprites bounce off the edges of the screen
  // and the whole canvas stays playable. Off screen, so not seen. Call it
  // after new Canvas(). It is a Group of the four walls, which are also
  // walls.top / .bottom / .left / .right, so `player.colliding(walls)` asks
  // "touching any edge" and `player.colliding(walls.bottom)` asks "on the floor".
  // The walls are placed where the camera is looking when it is called and
  // stay there; they do not follow the camera.
  class Walls extends Group {
    static get [Symbol.species]() { return Group; }
    constructor(thickness = 50) {
      super();
      if (!CANVAS_) throw new Error('new Walls() must come after new Canvas(w, h)');
      if (typeof thickness !== 'number' || !(thickness > 0)) {
        throw new TypeError('new Walls(thickness): thickness must be a number above 0');
      }
      const t = thickness, w = W_, h = H_;
      const make = (name, cx, cy, ww, hh) => {
        const s = new Sprite(cx, cy, ww, hh, 'static');
        s.color = 'gray';
        this.push(s);
        Object.defineProperty(this, name, { value: s, enumerable: false });
      };
      if (ORIGIN_ === 'math') {
        // Same four walls, with "top" the larger y. walls.top is still the
        // one above the screen and walls.bottom the floor.
        const cx = camera.x, cy = camera.y;
        make('top', cx, cy + h / 2 + t / 2, w + 2 * t, t);
        make('bottom', cx, cy - h / 2 - t / 2, w + 2 * t, t);
        make('left', cx - w / 2 - t / 2, cy, t, h);
        make('right', cx + w / 2 + t / 2, cy, t, h);
        return;
      }
      const l = _camLeft(), top = _camTop();
      make('top', l + w / 2, top - t / 2, w + 2 * t, t);
      make('bottom', l + w / 2, top + h + t / 2, w + 2 * t, t);
      make('left', l - t / 2, top + h / 2, t, h);
      make('right', l + w + t / 2, top + h / 2, t, h);
    }
  }

  // Is the point (x, y) on sprite s, or within `radius` of it? The radius is
  // measured to the sprite's NEAREST edge, not its centre, so a big sprite
  // whose edge only grazes the circle still counts. Same box/circle shapes
  // overlaps() uses. A screenSpace sprite lives in screen pixels, so the world
  // point is converted first -- otherwise the natural call,
  // getSpriteAt(mouse.x, mouse.y), could never hit a HUD button once the
  // camera moved. The one point test both hit-test queries below share (it
  // was written out three times, and getSpriteAt's copy lacked the HUD case).
  function _spriteNear(s, x, y, radius, origin) {
    if (s.screenSpace) { const o = origin || _frameOrigin(); x -= o.x; y -= o.y; }
    if (s.shape === 'circle') { const m = s._centre(); return Math.hypot(x - m.x, y - m.y) <= s._colSize().w / 2 + radius; }
    const b = s._bounds();
    const nx = Math.max(b.l, Math.min(x, b.r));
    const ny = Math.max(b.t, Math.min(y, b.b));
    return Math.hypot(x - nx, y - ny) <= radius;
  }

  // sprite.mouse bookkeeping (shCode #125). Only sprites whose .mouse has
  // been read are watched. At the start of each frame a press that has just
  // begun is given to every watched sprite under the pointer (_mOwn, per
  // button slot); at the end, each remembers whether it was hovered, which is
  // what hovers()/hovered() compare against.
  const MOUSE_SPRITES_ = new Set();
  const MOUSE_SLOTS_ = ['_c', '_bl', '_bc', '_br'];
  // A move, a camera change or another button can arrive before the next
  // frame. Claim presses at their down points, keeping hover and drag live.
  const MOUSE_DOWN_ = {};
  function _pressButton(slot) {
    if (MOUSE[slot] > 0) return;
    MOUSE_DOWN_[slot] = { x: MOUSE.x, y: MOUSE.y, on: MOUSE._onCanvas, origin: _frameOrigin() };
    MOUSE[slot] = 1;
  }
  function _mouseOver(s) {
    return MOUSE._seen && MOUSE._onCanvas && !s._dead && _spriteNear(s, MOUSE.x, MOUSE.y, 0);
  }
  function _mouseOwns(s, slot) { return !!(s._mOwn && s._mOwn[slot]); }
  function _mouseClaim(s) {
    for (const slot of MOUSE_SLOTS_) {
      const v = MOUSE[slot];
      if (v === 1 || v === -3) { // this button's press began since the last frame
        if (!s._mOwn) Object.defineProperty(s, '_mOwn', { value: {}, enumerable: false });
        const down = MOUSE_DOWN_[slot];
        s._mOwn[slot] = down.on && !s._dead && _spriteNear(s, down.x, down.y, 0, down.origin);
      }
    }
  }
  function _mouseWatch(s) {
    MOUSE_SPRITES_.add(s);
    _mouseClaim(s); // read for the first time on the very frame of a press
  }
  function _spriteMouseFrameStart() {
    for (const s of MOUSE_SPRITES_) {
      if (s._dead) { MOUSE_SPRITES_.delete(s); continue; }
      _mouseClaim(s);
    }
  }
  function _spriteMouseFrameEnd() {
    for (const s of MOUSE_SPRITES_) s._mHoverPrev = _mouseOver(s);
  }

  // getSpritesAt(x, y, radius, group): every live sprite at a point, topmost
  // first -- an explosion/AOE query wants the whole stack. Takes a point as
  // two numbers or anything with .x/.y (`world.getSpritesAt(mouse)`), with the
  // same mouse.isActive guard Sprite._target() uses (an untouched mouse sits
  // at (0,0) and would otherwise "hit" whatever is there). "Topmost" is the
  // order render() paints in: the higher layer, and on a tie the sprite made
  // later. The reference API's fifth argument, cameraActiveWhenDrawn, is
  // accepted for signature parity and ignored.
  world.getSpritesAt = function (x, y, radius, group /*, cameraActiveWhenDrawn */) {
    if (x === mouse && !mouse.isActive) return [];
    if (x !== null && typeof x === 'object') {
      [x, y, radius, group] = [x.x, x.y, y, radius];
    }
    radius = radius || 0;
    // A plain-array copy, never the live Group: Array.prototype.filter on a
    // Group would run results back through Group.push() (membership
    // bookkeeping), which a read-only query must never trigger.
    const pool = group instanceof Group ? [...group] : ALL_.slice();
    const hits = pool.reverse().filter((s) => !s._dead && _spriteNear(s, x, y, radius));
    hits.sort((a, b) => b.layer - a.layer); // stable, so a tie keeps "made later" first
    return hits;
  };

  // getSpriteAt(x, y): the topmost of those, or undefined (2.7.6).
  world.getSpriteAt = function (x, y) {
    return world.getSpritesAt(x, y)[0];
  };

  Object.defineProperty(world, 'allowSleeping', {
    get() { return _world().getAllowSleeping(); },
    set(v) { _world().setAllowSleeping(v); },
  });

  // autoStep: false means the sketch drives physics itself via
  // world.physicsUpdate() instead of the automatic call in loop() below.
  let AUTO_STEP_ = true;
  Object.defineProperty(world, 'autoStep', {
    get() { return AUTO_STEP_; },
    set(v) { AUTO_STEP_ = v; },
  });
  // Advance physics one step — `step` in seconds, defaulting to the fixed
  // 1/FPS cadence stepPhysics() below already uses. Also runs the same
  // contact/overlap bookkeeping the automatic path does, so
  // colliding()/overlapping() stay correct when a sketch is driving physics
  // by hand (autoStep = false) rather than skip half the automatic pipeline.
  world.physicsUpdate = function (step) {
    if (step !== undefined) { _driveHinges(); _world().step(step, 8, 3); }
    else stepPhysics();
    _updateContacts();
    _updateOverlaps();
  };

  // Restitution velocity threshold: two bodies colliding SLOWER than this
  // (px/frame) don't bounce at all, even with bounciness > 0 — Box2D's own
  // guard against a resting stack jittering forever off its own restitution.
  // planck exposes this as a single global (pl.Settings.velocityThreshold,
  // m/s), not a per-World setting — verified by grepping planck.min.js,
  // which only defines it once on Settings, never on the World prototype.
  Object.defineProperty(world, 'bounceThreshold', {
    get() { return pl.Settings.velocityThreshold * PXM / FPS; },
    set(v) { pl.Settings.velocityThreshold = v * FPS / PXM; },
  });

  // world.maxSpeed (px/frame): the fastest any body may move in one step.
  // planck clamps every body's per-step translation to Settings.maxTranslation
  // (2 m), which at PXM=30 is 60 px/frame -- its anti-tunnelling guard. Like
  // velocityThreshold above it is one global, not per-World or per-body.
  // The default stays 60 so no sketch changes; a sketch that needs more opts
  // in with `world.maxSpeed = 200`. The cost, said in the docs: between two
  // frames a body that fast can skip clean past a thin sprite (a bullet past
  // an enemy) without the two ever touching. A dynamic body still meets a
  // static wall (planck's time-of-impact pass); a kinematic or 'none' one
  // does not. (shCode issue #84.)
  const DEFAULT_MAX_SPEED_ = 2 * PXM;
  pl.Settings.maxTranslation = DEFAULT_MAX_SPEED_ / PXM;
  Object.defineProperty(world, 'maxSpeed', {
    get() { return pl.Settings.maxTranslation * PXM; },
    set(v) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) {
        throw new TypeError(`world.maxSpeed must be a number above 0 (pixels per frame; the default is ${DEFAULT_MAX_SPEED_}), not ${JSON.stringify(v)}`);
      }
      pl.Settings.maxTranslation = v / PXM;
    },
  });
  // A speed set past the cap silently settles to it by the next step, which
  // reads as "my number is ignored". Say so once per run, naming the knob.
  let speedCapWarned_ = false;
  function noteSpeed_(vx, vy) {
    if (speedCapWarned_) return;
    const cap = world.maxSpeed;
    const sp = Math.hypot(vx, vy);
    if (!(sp > cap + 1e-9)) return;
    speedCapWarned_ = true;
    console.warn(
      `A speed of ${Math.round(sp)} pixels per frame is over the speed cap of ${Math.round(cap)}, ` +
      `so the sprite moves at ${Math.round(cap)}. To go faster, raise the cap first: ` +
      `world.maxSpeed = ${Math.ceil(sp)}; (very fast sprites can skip past thin ones between frames).`
    );
  }

  // explodeAt: radial impulse to every sprite within radius (default: no
  // limit — the whole world feels it, falling off to 0 at the edge only
  // matters when a radius is given). Not a the reference API member — this file's own
  // addition, the "fun one" the spec asked for. Force falls off linearly
  // with distance so the epicenter gets the full `force` and the edge of
  // `radius` gets none; a sprite exactly AT the epicenter is skipped (no
  // direction to push it in, same "same point" guard attractTo/repelFrom use).
  // explodeAt(x, y, radius, magnitude, falloff) — the reference API's argument order
  // (the reference implementation), including its leading-object form so
  // `world.explodeAt(sprite, 120, 40)` works.
  //
  // The reference API delegates to Box2D v3's b2World_Explode. planck is a Box2D 2.x
  // port and has no such call, so the blast is hand-rolled: an impulse away
  // from the centre, attenuated toward the rim. The curve is OURS — a linear
  // ramp from full strength at the centre to `falloff` of it at the radius —
  // not a match for Box2D's internal one. Treat the shape of the falloff as
  // approximate; only the direction and the radius cutoff are faithful.
  world.explodeAt = function (x, y, radius, magnitude, falloff) {
    if (x !== null && typeof x === 'object') {
      [x, y, radius, magnitude, falloff] = [x.x, x.y, y, radius, magnitude];
    }
    if (radius === undefined) radius = Infinity;
    magnitude = magnitude === undefined ? 1 : magnitude;
    falloff = falloff === undefined ? 0.1 : falloff;
    for (const s of ALL_) {
      if (s._dead || s._sensor) continue;
      const m = s._centre();
      const dx = m.x - x, dy = m.y - y;
      const d = Math.hypot(dx, dy);
      if (d === 0 || d > radius) continue;
      // 1 at the centre, `falloff` at the rim
      const k = Number.isFinite(radius) ? 1 - (1 - falloff) * (d / radius) : 1;
      const mag = magnitude * k;
      // An IMPULSE (instant velocity change), not a force — applyLinearImpulse
      // at the body's own center, so an off-axis hit still can't add spin
      // (impulse-through-center-of-mass carries zero net torque by
      // definition). This is the one instruction the lead was explicit
      // about, since the two calls read as interchangeable but aren't:
      // applyForce needs sustained ticks to add up to anything, an
      // explosion is a single instant.
      s._body.applyLinearImpulse(pl.Vec2((dx / d) * mag, (dy / d) * mag), s._body.getWorldCenter(), true);
    }
  };

  // rayCast: cast a ray through the physics world and call callback for each
  // fixture hit. Matches planck.js/Box2D signature:
  //   world.rayCast(x1, y1, x2, y2, callback)
  //   world.rayCast({x, y}, {x, y}, callback)
  // callback(fixture, point, normal, fraction) → return:
  //   fraction (0..1): clip ray at hit, continue → finds CLOSEST
  //   0: stop at first hit → finds ANY
  //   1: continue without clipping → finds ALL
  //  -1: ignore this fixture, continue
  // point/normal are in PIXELS (world coords), fraction is 0..1
  world.rayCast = function (x1, y1, x2, y2, callback, _solidOnly) {
    // Support object form: world.rayCast({x, y}, {x, y}, callback)
    if (x1 !== null && typeof x1 === 'object') {
      [x1, y1, x2, y2, callback, _solidOnly] = [x1.x, x1.y, y1.x, y1.y, x2, y2];
    }
    // No callback: the simple question, "what is the first SOLID thing on
    // this line?" Returns { sprite, point, normal, fraction } for the closest
    // hit, or null. Sensors are looked through -- a collider = 'none' pickup
    // and an addSensor() box are not in the way of anything -- which is the
    // filter every demo's hand-written ground check was writing for itself.
    if (callback === undefined) {
      let best = null;
      world.rayCast(x1, y1, x2, y2, function (sprite, point, normal, fraction) {
        best = { sprite, point, normal, fraction };
        return fraction;
      }, true);
      return best;
    }
    if (typeof callback !== 'function') {
      throw new TypeError('world.rayCast(x1, y1, x2, y2, callback): the callback must be a function (or leave it out to get the closest hit back)');
    }
    const p1 = pl.Vec2(x1 / PXM, y1 / PXM);
    const p2 = pl.Vec2(x2 / PXM, y2 / PXM);
    _world().rayCast(p1, p2, function (fixture, point, normal, fraction) {
      if (_solidOnly && fixture.isSensor()) return -1;
      // Convert hit point and normal back to pixels
      const hitPoint = { x: point.x * PXM, y: point.y * PXM };
      const hitNormal = { x: normal.x, y: normal.y }; // already unit vector
      // Find the sprite owning this fixture
      const body = fixture.getBody();
      const sprite = body.getUserData();
      // Call user callback with sprite (or null), point, normal, fraction
      const result = callback(sprite instanceof Sprite ? sprite : null, hitPoint, hitNormal, fraction);
      // Return value controls raycast continuation (Box2D convention)
      if (result === 0) return 0;       // stop
      if (result === 1) return 1;       // continue, don't clip
      if (result === -1) return -1;     // filter fixture
      if (typeof result === 'number' && result >= 0 && result <= 1) return result; // clip at fraction
      return fraction; // default: clip at hit, continue (closest)
    });
  };

  // ---- joints (W17) — thin facades over planck joints ---------------------

  function _anchor(a, b, opt) {
    // opt.anchor is in facade pixels (world coords); planck wants local anchors.
    // `!== undefined` (not `||`/ternary-on-truthy) — an explicit anchor of 0
    // is a legitimate coordinate, not "absent". `||` silently discarded it.
    const ac = a._centre(); // the default anchor is the body's middle, not its origin point
    const ax = (opt && opt.anchor && opt.anchor.x !== undefined) ? opt.anchor.x : ac.x;
    const ay = (opt && opt.anchor && opt.anchor.y !== undefined) ? opt.anchor.y : ac.y;
    const localA = a._body.getLocalPoint(pl.Vec2(ax / PXM, ay / PXM));
    const localB = b._body.getLocalPoint(pl.Vec2(ax / PXM, ay / PXM));
    return { localA, localB };
  }

  // Shared by every joint facade: `joint.delete()` releases the constraint
  // at runtime (2.7.16/2.7.21/2.7.26 — "there is no joint.remove()", only
  // delete()). Each subclass constructor sets `this._joint` before use.
  class Joint {
    // Tracks which two sprites this joint spans, so sprite.joints (Sprite,
    // SPEC-surface #3) can list it and delete() below can detach it from
    // both ends. Every subclass constructor calls this right after super().
    _attach(a, b) {
      // Checked here, before any constructor touches a or b: a missing sprite
      // used to surface as "Cannot read properties of null (reading '_joints')".
      const name = this.constructor.name;
      for (const [k, v] of [['first', a], ['second', b]]) {
        if (!(v instanceof Sprite)) throw new TypeError(`new ${name}(a, b): the ${k} argument must be a Sprite, not ${v === null ? 'null' : typeof v}`);
        if (v._dead) throw new Error(`new ${name}(a, b): the ${k} sprite has been deleted`);
      }
      if (a === b) throw new Error(`new ${name}(a, b): a joint needs two different sprites`);
      this._a = a;
      this._b = b;
      a._joints.push(this);
      b._joints.push(this);
    }
    delete() {
      if (this._deleted) return; // twice (or after its sprite went) is a no-op
      this._deleted = true;
      _world().destroyJoint(this._joint);
      const i = JOINTS_.indexOf(this._joint);
      if (i >= 0) JOINTS_.splice(i, 1);
      if (this._a) { const ai = this._a._joints.indexOf(this); if (ai >= 0) this._a._joints.splice(ai, 1); }
      if (this._b) { const bi = this._b._joints.indexOf(this); if (bi >= 0) this._b._joints.splice(bi, 1); }
    }
    // remove() is delete(), as on a sprite: the word students reach for.
    remove() { this.delete(); }
  }

  // Hinges with a stiffness, driven before every physics step (_driveHinges).
  const HINGES_ = [];
  // An unset side of a hinge limit: far enough that it never stops anything.
  const NO_LIMIT_ = 1e6;

  function _hingeDegrees(v, name) {
    if (v === null || v === undefined) return null;
    if (typeof v !== 'number' || !isFinite(v)) {
      throw new TypeError(`hinge.${name} must be a number of degrees, like ${name === 'lowerLimit' ? -45 : 90}, or null for no limit, not ${_show(v)}`);
    }
    return v;
  }

  // shCode #116: a hinge can stop at an angle (lowerLimit/upperLimit, an elbow
  // that bends one way) and hold its shape (stiffness, the "tension" that keeps
  // a ragdoll's limbs from going floppy). Every angle is in degrees, measured
  // from the pose the two sprites were in when the hinge was made, in the same
  // direction as sprite.rotation: 0 is the starting pose.
  class HingeJoint extends Joint {
    constructor(a, b, opt) {
      super();
      this._attach(a, b);
      const { localA, localB } = _anchor(a, b, opt);
      this._joint = _world().createJoint(new pl.RevoluteJoint({ localAnchorA: localA, localAnchorB: localB }, a._body, b._body));
      JOINTS_.push(this._joint);
      this._lower = null;
      this._upper = null;
      this._stiffness = 0;
      if (opt) {
        if (opt.lowerLimit !== undefined) this.lowerLimit = opt.lowerLimit;
        if (opt.upperLimit !== undefined) this.upperLimit = opt.upperLimit;
        if (opt.stiffness !== undefined) this.stiffness = opt.stiffness;
      }
    }
    /** How far sprite b has turned from the starting pose, in degrees. */
    get angle() { return (this._joint.getJointAngle() * 180) / Math.PI; }
    get lowerLimit() { return this._lower; }
    set lowerLimit(v) { this._lower = _hingeDegrees(v, 'lowerLimit'); this._applyLimits(); }
    get upperLimit() { return this._upper; }
    set upperLimit(v) { this._upper = _hingeDegrees(v, 'upperLimit'); this._applyLimits(); }
    _applyLimits() {
      const lo = this._lower, hi = this._upper;
      if (lo === null && hi === null) {
        this._joint.enableLimit(false);
      } else {
        const l = lo === null ? -NO_LIMIT_ : (lo * Math.PI) / 180;
        const h = hi === null ? NO_LIMIT_ : (hi * Math.PI) / 180;
        // Set one at a time, the two can cross for a moment: use them in order.
        this._joint.setLimits(Math.min(l, h), Math.max(l, h));
        this._joint.enableLimit(true);
      }
      this._wake();
    }
    // 0 (the default) swings freely; 1 snaps straight back to the starting
    // pose and holds it against gravity. In between, it sags a little and
    // springs back when hit.
    get stiffness() { return this._stiffness; }
    set stiffness(v) {
      if (typeof v !== 'number' || !isFinite(v)) {
        throw new TypeError(`hinge.stiffness must be a number from 0 (floppy) to 1 (stiff), not ${JSON.stringify(v)}`);
      }
      this._stiffness = Math.max(0, Math.min(1, v));
      const on = this._stiffness > 0 && !this._deleted;
      this._joint.enableMotor(on);
      if (!on) this._joint.setMaxMotorTorque(0);
      const i = HINGES_.indexOf(this);
      if (on && i < 0) HINGES_.push(this);
      else if (!on && i >= 0) HINGES_.splice(i, 1);
      this._wake();
    }
    // The stiffness is a motor aimed back at the starting pose: the further
    // the hinge has turned, the faster it is asked to turn back, with only so
    // much strength. The strength is worked out from what hangs off sprite b
    // (b, and everything joined on past it), so 1 holds a whole arm up
    // whatever its size, and smaller numbers let it sag.
    _drive() {
      const s = this._stiffness;
      // Faster than this and the hinges shake against the floor (measured on
      // ragdolls of several sizes: 2 + 3s settles, 4 + 16s never stops).
      this._joint.setMotorSpeed(-this._joint.getJointAngle() * (2 + 3 * s));
      this._joint.setMaxMotorTorque(s * 3 * this._holdTorque());
    }
    _holdTorque() {
      const g = _world().getGravity();
      const gm = Math.sqrt(g.x * g.x + g.y * g.y);
      const at = this._joint.getAnchorB();
      let torque = 0, inertia = 0;
      const seen = new Set([this._a, this._b]);
      const stack = [this._b];
      for (let n = 0; stack.length && n < 64; n++) {
        const s = stack.pop();
        const body = s._body;
        if (!body || !body.isDynamic()) continue; // a wall holds itself up
        const m = body.getMass();
        const c = body.getWorldCenter();
        const dx = c.x - at.x, dy = c.y - at.y;
        torque += m * gm * Math.sqrt(dx * dx + dy * dy);
        inertia += body.getInertia() + m * (dx * dx + dy * dy);
        for (const j of s._joints) {
          const o = j._a === s ? j._b : j._a;
          if (o && !seen.has(o)) { seen.add(o); stack.push(o); }
        }
      }
      // The inertia term lets it swing back with no gravity at all.
      return torque + inertia * 30;
    }
    _wake() {
      if (this._a && this._a._body) this._a._body.setAwake(true);
      if (this._b && this._b._body) this._b._body.setAwake(true);
    }
    delete() {
      const i = HINGES_.indexOf(this);
      if (i >= 0) HINGES_.splice(i, 1);
      super.delete();
    }
  }
  function _driveHinges() {
    for (const h of HINGES_) if (!h._deleted) h._drive();
  }
  class DistanceJoint extends Joint {
    constructor(a, b, opt) {
      super();
      this._attach(a, b);
      this._bodyA = a._body;
      this._bodyB = b._body;
      // Anchor each body at ITS OWN center. Anchoring both at body A's
      // center (the shared _anchor helper) makes planck's distance
      // constraint dead — the joint never pulls the bodies together.
      const localA = pl.Vec2(0, 0);
      const localB = pl.Vec2(0, 0);
      const ca = a._centre(), cb = b._centre(); // the joint joins the bodies' middles
      const dx = cb.x - ca.x, dy = cb.y - ca.y;
      const sep = Math.sqrt(dx * dx + dy * dy) / PXM;
      // `!== undefined`, not a truthy ternary — length: 0 is a legitimate
      // (touching) joint length, not "unspecified".
      const len = (opt && opt.length !== undefined) ? opt.length / PXM : sep;
      this._joint = _world().createJoint(new pl.DistanceJoint({ length: len, localAnchorA: localA, localAnchorB: localB }, a._body, b._body));
      JOINTS_.push(this._joint);
    }
    // settable after construction (2.7.12/2.7.26: "set joint length after
    // construction" — `new DistanceJoint(a, b)` then `joint.length = 100`).
    get length() { return this._joint.getLength() * PXM; }
    set length(v) {
      this._joint.setLength(v / PXM);
      // planck doesn't wake bodies when a joint property changes — a settled
      // (asleep) body would keep its old separation forever. Wake both ends.
      if (this._bodyA && typeof this._bodyA.setAwake === 'function') this._bodyA.setAwake(true);
      if (this._bodyB && typeof this._bodyB.setAwake === 'function') this._bodyB.setAwake(true);
    }
  }
  class SliderJoint extends Joint {
    constructor(a, b, opt) {
      super();
      this._attach(a, b);
      const { localA, localB } = _anchor(a, b, opt);
      const axis = (opt && opt.axis) ? pl.Vec2(opt.axis.x, opt.axis.y) : pl.Vec2(1, 0);
      this._joint = _world().createJoint(new pl.PrismaticJoint({ localAnchorA: localA, localAnchorB: localB, localAxisA: axis }, a._body, b._body));
      JOINTS_.push(this._joint);
    }
  }
  class WheelJoint extends Joint {
    constructor(a, b, opt) {
      super();
      this._attach(a, b);
      // Anchor at the WHEEL's position (body B), not the chassis center:
      // the axle lives at the wheel, and a zero-length spring (both anchors
      // at the chassis center) collapses the suspension on ground contact.
      const bc = b._centre();
      const ax = (opt && opt.anchor && opt.anchor.x !== undefined) ? opt.anchor.x : bc.x;
      const ay = (opt && opt.anchor && opt.anchor.y !== undefined) ? opt.anchor.y : bc.y;
      const localA = a._body.getLocalPoint(pl.Vec2(ax / PXM, ay / PXM));
      const localB = b._body.getLocalPoint(pl.Vec2(ax / PXM, ay / PXM));
      const axis = (opt && opt.axis) ? pl.Vec2(opt.axis.x, opt.axis.y) : pl.Vec2(0, 1);
      this._joint = _world().createJoint(new pl.WheelJoint({ localAnchorA: localA, localAnchorB: localB, localAxisA: axis, frequencyHz: 4, dampingRatio: 0.7 }, a._body, b._body));
      JOINTS_.push(this._joint);
    }
  }
  class GrabberJoint extends Joint {
    constructor(a, b, opt) {
      super();
      this._attach(a, b);
      // a = anchor body (usually static), b = dragged sprite
      const bc = b._centre();
      const ax = (opt && opt.anchor && opt.anchor.x !== undefined) ? opt.anchor.x : bc.x;
      const ay = (opt && opt.anchor && opt.anchor.y !== undefined) ? opt.anchor.y : bc.y;
      const localA = a._body.getLocalPoint(pl.Vec2(ax / PXM, ay / PXM));
      const localB = b._body.getLocalPoint(pl.Vec2(ax / PXM, ay / PXM));
      // maxForce: 0 is a legitimate (inert) grabber, not "unspecified".
      const maxF = (opt && opt.maxForce !== undefined) ? opt.maxForce : 100;
      this._joint = _world().createJoint(new pl.MouseJoint({ maxForce: maxF, target: pl.Vec2(ax / PXM, ay / PXM), localAnchorA: localA, localAnchorB: localB }, a._body, b._body));
      JOINTS_.push(this._joint);
    }
    // Where the grabbed sprite is pulled to, in world coordinates. Settable,
    // which is the whole point of a grabber: `grab.target = mouse` each frame
    // drags the sprite after the cursor. (It used to be fixed at creation.)
    get target() { const t = this._joint.getTarget(); return { x: t.x * PXM, y: t.y * PXM }; }
    set target(p) {
      if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') {
        throw new TypeError('grabberJoint.target must be a point with x and y, like mouse or {x: 100, y: 50}');
      }
      if (p === mouse && !mouse.isActive) return; // an untouched mouse sits at (0,0)
      this._joint.setTarget(pl.Vec2(p.x / PXM, p.y / PXM));
      this._b._body.setAwake(true);
    }
  }
  class GlueJoint extends Joint {
    // Ported from the reference API GlueJoint (the reference implementation):
    // a WeldJoint rigidly fusing a and b at their CURRENT relative pose,
    // anchored at spriteA's position. No `opt` — the reference API's GlueJoint takes
    // only (spriteA, spriteB), unlike this file's other joints.
    constructor(a, b) {
      super();
      this._attach(a, b);
      const ac = a._centre();
      const worldAnchor = pl.Vec2(ac.x / PXM, ac.y / PXM);
      const localA = a._body.getLocalPoint(worldAnchor);
      const localB = b._body.getLocalPoint(worldAnchor);
      const referenceAngle = b._body.getAngle() - a._body.getAngle();
      this._joint = _world().createJoint(new pl.WeldJoint({ localAnchorA: localA, localAnchorB: localB, referenceAngle }, a._body, b._body));
      JOINTS_.push(this._joint);
    }
  }

  // ---- physics step -----------------------------------------------------

  function stepPhysics() {
    _driveHinges();
    _world().step(1 / FPS, 8, 3);
  }

  // Advances one signed per-pair contact/overlap counter for one frame's
  // observation — the same collision/input state machine documented at the
  // `kb`/`KEYS_` declaration above: 0 idle, 1..N frame count while touching,
  // -2 the one frame right after a real (>0-frame) contact ends. Both
  // _updateContacts() and _updateOverlaps() below poll geometry/physics
  // exactly once per frame (moSHion has no begin-contact/end-contact
  // listeners wired to planck), so unlike keyboard input — which gets a
  // same-frame -3 flicker from real async DOM events — a collision/overlap
  // pair that begins and ends between two polls is simply never observed;
  // -1/-3/-4 never arise here, only -2. See build report.
  function _advanceContact(prev, touchingNow) {
    if (touchingNow) return prev > 0 ? prev + 1 : 1;
    return prev > 0 ? -2 : 0;
  }

  // sprite.colliding()/collides()/collided() (2.3.17) need real physics
  // contacts, not bounding boxes — walk planck's live contact list every
  // frame and keep a running signed frame count on each sprite.
  function _updateContacts() {
    const now = new Map(); // sprite -> Set(other sprites touching this frame)
    const sensed = SENSORS_.length ? new Map() : null; // Sensor -> Set(sprites), addSensor() only
    for (let c = _world().getContactList(); c; c = c.getNext()) {
      if (!c.isTouching()) continue;
      // Sensor fixtures (collider = 'none') still show up as "touching" in
      // planck's contact list (only the solver skips their impulse) — but
      // colliding() is documented as solid-body contact only (2.3.17), so
      // a sensor pair must never count here even though overlaps() sees it.
      if (c.getFixtureA().isSensor() || c.getFixtureB().isSensor()) {
        // ...but a sensor made by addSensor() is listening for exactly this.
        if (sensed) _noteSensed(sensed, c.getFixtureA(), c.getFixtureB());
        continue;
      }
      const a = c.getFixtureA().getBody().getUserData();
      const b = c.getFixtureB().getBody().getUserData();
      if (!(a instanceof Sprite) || !(b instanceof Sprite)) continue;
      // surfaceSpeed (Sprite, SPEC-surface #1): re-applied to every ACTIVE
      // contact this frame, not stored on the fixture — see the getter
      // comment on surfaceSpeed for why.
      // What it means: the sprite's surface runs round it CLOCKWISE ON THE
      // SCREEN at that speed, like a belt loop, so a thing on top of a
      // positive belt goes right and a thing under it goes left, whichever
      // sprite was made first and in either world.origin.
      // planck's tangent speed is the target for dot(vB - vA, t), with
      // t = cross(n, 1) and n pointing from A to B. A surface spinning
      // clockwise in a y-down frame moves at -s*t on A's side of the contact
      // and +s*t on B's, so the bodies' relative speed that friction aims
      // for is -(sA + sB). In 'math' mode the world is y-up, where clockwise
      // on the screen is the other way round, so the sign flips. (This was
      // sA - sB until 2026-11-21: the direction then depended on which
      // sprite planck had as A, i.e. on creation order.)
      const beltSum = (a._surfaceSpeed || 0) + (b._surfaceSpeed || 0);
      if (beltSum) c.setTangentSpeed((ORIGIN_ === 'math' ? beltSum : -beltSum) * FPS / PXM);
      if (!now.has(a)) now.set(a, new Set());
      if (!now.has(b)) now.set(b, new Set());
      now.get(a).add(b);
      now.get(b).add(a);
    }
    for (const s of ALL_) {
      const cur = now.get(s);
      s._touch ??= new Map();
      // Same short cut as in _updateOverlaps(): no keys to visit at all.
      if (!cur && s._touch.size === 0) continue;
      const keys = new Set(s._touch.keys());
      if (cur) for (const o of cur) keys.add(o);
      for (const other of keys) {
        const next = _advanceContact(s._touch.get(other) || 0, !!(cur && cur.has(other)));
        if (next === 0) s._touch.delete(other); else s._touch.set(other, next);
      }
    }
    if (sensed) _advanceSensors(sensed);
  }

  // addSensor() bookkeeping for _updateContacts(). A fixture whose user data
  // is a Sensor belongs to addSensor(); every other fixture (the sprite's own,
  // including a collider = 'none' one) has none, so nothing here touches a
  // sketch that never called addSensor().
  function _noteSensed(sensed, fa, fb) {
    for (const [mine, theirs] of [[fa, fb], [fb, fa]]) {
      const sensor = mine.getUserData();
      if (!(sensor instanceof Sensor)) continue;
      const other = theirs.getBody().getUserData();
      if (!(other instanceof Sprite) || other === sensor.sprite) continue;
      if (!sensed.has(sensor)) sensed.set(sensor, new Set());
      sensed.get(sensor).add(other);
    }
  }
  function _advanceSensors(sensed) {
    for (const sensor of SENSORS_.slice()) {
      if (sensor.sprite._dead) { sensor.remove(); continue; }
      const cur = sensed.get(sensor);
      if (!cur && sensor._hits.size === 0) continue;
      const keys = new Set(sensor._hits.keys());
      if (cur) for (const o of cur) keys.add(o);
      for (const other of keys) {
        const next = _advanceContact(sensor._hits.get(other) || 0, !!(cur && cur.has(other)));
        if (next === 0) sensor._hits.delete(other); else sensor._hits.set(other, next);
      }
    }
  }

  // sprite.overlapping()/overlapped() need a persistent per-pair counter too
  // (overlaps() itself stays a live geometry query — see the comment on
  // Sprite.overlaps()). Unlike _updateContacts() this isn't backed by
  // planck at all — it's the same manual bounding-box/circle test
  // _overlapsOne() uses, just run for every live pair once per frame so a
  // signed counter can be kept.
  //
  // Every pair used to be tested every frame: 600 sprites is ~180,000
  // _overlapsOne() calls, each reading both positions back out of planck, and
  // a 40x30 tile map (1,200 sprites) ran at about 6 fps. _overlapCandidates()
  // below is a sort-and-sweep broadphase that only hands on pairs whose boxes
  // could touch. It is EXACT, not an approximation: the same _overlapsOne()
  // still decides every pair it hands on, the pairs it drops are ones that
  // test could never pass, and they are visited in the same (i, j) order the
  // old double loop used. No sketch can tell the difference except by speed.
  function _updateOverlaps() {
    const alive = ALL_.filter((s) => !s._dead);
    const now = new Map();
    const mark = (a, b) => {
      if (!now.has(a)) now.set(a, new Set());
      if (!now.has(b)) now.set(b, new Set());
      now.get(a).add(b);
      now.get(b).add(a);
    };
    const n = alive.length;
    const pairs = _overlapCandidates(alive);
    if (pairs === null) {
      for (let i = 0; i < n; i++) {
        const a = alive[i];
        for (let j = i + 1; j < n; j++) {
          const b = alive[j];
          if (a._overlapsOne(b)) mark(a, b);
        }
      }
    } else {
      for (let k = 0; k < pairs.length; k++) {
        const i = Math.floor(pairs[k] / n), j = pairs[k] - i * n;
        if (alive[i]._overlapsOne(alive[j])) mark(alive[i], alive[j]);
      }
    }
    for (const s of alive) {
      s._overlap ??= new Map();
      const cur = now.get(s);
      // Nothing touching now and nothing remembered: the loop below would
      // visit no keys at all, so skip building an empty Set per sprite.
      if (!cur && s._overlap.size === 0) continue;
      const keys = new Set(s._overlap.keys());
      if (cur) for (const o of cur) keys.add(o);
      for (const other of keys) {
        const next = _advanceContact(s._overlap.get(other) || 0, !!(cur && cur.has(other)));
        if (next === 0) s._overlap.delete(other); else s._overlap.set(other, next);
      }
    }
  }

  // Broadphase for _updateOverlaps(). Returns the pairs that COULD overlap as
  // sorted numbers i * n + j (i < j, indices into `list`), or null to mean
  // "test every pair the old way". It answers null whenever it cannot be sure
  // of being exact:
  //   - a small world, where the double loop is already cheap;
  //   - a sprite whose _overlapsOne/_bounds is not the stock one (a subclass
  //     or an instance overriding it could define overlap however it likes);
  //   - a NaN or infinite edge anywhere (it cannot be sorted safely);
  //   - so many candidates that the sweep saves nothing.
  // A box here is _bounds() made inclusive and padded a hair, so it is a
  // superset of both narrow tests: the strict rect test (a.l < b.r) and the
  // circle test, which counts exactly-touching circles (<=). A circle's
  // _bounds() is x/y +- w/2 on both axes, the same radius its test uses, and
  // min/max straightens out a negative width.
  const OVERLAP_SWEEP_MIN_ = 32;
  function _overlapCandidates(list) {
    const n = list.length;
    if (n < OVERLAP_SWEEP_MIN_) return null;
    const hasTextureHitbox = list.some((s) => s._hitboxFixtures);
    const x0 = new Float64Array(n), x1 = new Float64Array(n);
    const y0 = new Float64Array(n), y1 = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const s = list[i];
      if (s._overlapsOne !== Sprite.prototype._overlapsOne || s._bounds !== Sprite.prototype._bounds) return null;
      const b = s._bounds();
      if (hasTextureHitbox) {
        // The shape query for a texture hitbox uses rotated physics shapes.
        // Enclose the full rotated frame, including Planck's polygon skin.
        const [kx, ky] = s._colK();
        const w = (s._physW || 1) * kx, h = (s._physH || 1) * ky;
        const angle = s._body.getAngle();
        const sin = Math.abs(Math.sin(angle)), cos = Math.abs(Math.cos(angle));
        const hw = Math.max(w, w * cos + h * sin) / 2 + 1;
        const hh = Math.max(h, h * cos + w * sin) / 2 + 1;
        const m = s._centre();
        b.l = Math.min(b.l, m.x - hw); b.r = Math.max(b.r, m.x + hw);
        b.t = Math.min(b.t, m.y - hh); b.b = Math.max(b.b, m.y + hh);
      }
      const l = Math.min(b.l, b.r), r = Math.max(b.l, b.r);
      const t = Math.min(b.t, b.b), bt = Math.max(b.t, b.b);
      // NaN never sorts; an infinite edge makes the sort's subtraction NaN.
      if (!Number.isFinite(l) || !Number.isFinite(r) || !Number.isFinite(t) || !Number.isFinite(bt)) return null;
      const px = 1e-6 + 1e-9 * (Math.abs(l) + Math.abs(r));
      const py = 1e-6 + 1e-9 * (Math.abs(t) + Math.abs(bt));
      x0[i] = l - px; x1[i] = r + px; y0[i] = t - py; y1[i] = bt + py;
    }
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => x0[a] - x0[b]);
    const cap = (n * (n - 1)) / 4; // past half of all pairs, just test them all
    const out = [];
    for (let k = 0; k < n; k++) {
      const i = order[k];
      for (let m = k + 1; m < n; m++) {
        const j = order[m];
        if (x0[j] > x1[i]) break; // sorted by left edge: nothing further reaches i
        if (y0[j] > y1[i] || y0[i] > y1[j]) continue;
        out.push(i < j ? i * n + j : j * n + i);
      }
      if (out.length > cap) return null;
    }
    return Float64Array.from(out).sort();
  }

  // ---- render -----------------------------------------------------------

  // `texts` is what text() queued during draw() under textLayer(n) (see
  // textLayer). Each one is slotted into the world pass after every sprite
  // whose layer is its layer or lower, so ties go to the text.
  function _withTexts(sprites, texts) {
    const ts = texts.slice().sort((a, b) => a.layer - b.layer); // stable: written order on a tie
    const out = [];
    let j = 0;
    for (const s of sprites) {
      while (j < ts.length && ts[j].layer < s.layer) out.push(ts[j++]);
      out.push(s);
    }
    while (j < ts.length) out.push(ts[j++]);
    return out;
  }

  function render(texts) {
    const ordered = ALL_.filter((s) => !s._dead).sort((a, b) => a.layer - b.layer);

    // Two passes: the world, then anything pinned to the screen.
    //
    // The reference API's answer to a HUD is camera.off() around drawing PRIMITIVES,
    // which works here too — but moSHion renders sprites for you, so a HUD
    // built out of sprites had no way to stay put and scrolled off with the
    // level. `sprite.screenSpace = true` is ours, not the reference API's. Screen-space
    // sprites draw last so a HUD is never buried under the world, and their
    // .layer still orders them among themselves.
    const world = ordered.filter((s) => !s.screenSpace);
    _drawSprites(texts && texts.length ? _withTexts(world, texts) : world, true, false);
    _drawSprites(ordered.filter((s) => s.screenSpace), false, false);
  }

  // One pass of render(), and group.draw()'s painter. `force` draws a sprite
  // whose autoDraw is false (group.draw() is the sketch asking for it).
  function _drawSprites(list, useCamera, force) {
    if (!list.length) return;
    const view = _cullView(useCamera);
    CTX_.save();
    _applyFrame(useCamera && camera._active);
    for (const s of list) {
      if (s._queuedText) {
        // _paintText applies its own frame from an untransformed context,
        // with the camera as it was when text() was called.
        CTX_.restore();
        _paintText(s.str, s.x, s.y, s.size, s.color, s.align, s.cam, s.st);
        CTX_.save();
        _applyFrame(useCamera && camera._active);
        continue;
      }
      if (!s.autoDraw && !force) continue; // Sprite, SPEC-surface #3: false skips this sprite entirely
      // Advances on or off screen, so culling never freezes it; once a frame,
      // so a sprite drawn by group.draw() and by the engine does not run at
      // double speed.
      if (s.ani && s._aniFrame !== FRAME_) { s._aniFrame = FRAME_; s.ani._advance(); }
      // A sketch-assigned sprite.draw REPLACES the default rendering for
      // that sprite (Sprite, SPEC-surface #3) — everything else (layer
      // order, ani advance, autoDraw gating above) still applies around it.
      // It is never culled: it may do more than draw.
      if (typeof s.draw === 'function') s.draw();
      else if (!view || !_offView(s, view)) s._draw();
    }
    CTX_.restore();
  }

  // Off-screen culling for render(). A sprite whose whole picture lies outside
  // the visible canvas skips its default _draw(), which is pure painting: no
  // state changes, so skipping an invisible one changes nothing on screen.
  // Measured 2026-10-31, headless Chromium: drawing 1,200 tile sprites costs
  // about 1.7 ms a frame, so a long scrolling level pays for every tile it
  // is not showing. The guards are what keep this safe:
  //   - only the stock _draw() is ever skipped; a sketch's own sprite.draw
  //     (which may count, move or spawn) always runs, and ani still advances;
  //   - the context must be untransformed when render() starts (a sketch
  //     that grabbed the canvas and transformed it itself is never culled),
  //     and a context with no getTransform() is never culled at all;
  //   - the reach is generous: the larger of w/h times the larger scale
  //     (at least 1), which covers the art rotated any way, plus the stroke,
  //     and for a text label (drawn unscaled) its character count + 2 times
  //     textSize. A NaN anywhere compares false and the sprite draws.
  // Returns {l, t, r, b} in the space the pass draws in, or null for "draw all".
  function _cullView(useCamera) {
    if (!CTX_ || typeof CTX_.getTransform !== 'function') return null;
    const m = CTX_.getTransform();
    if (!m || m.a !== 1 || m.b !== 0 || m.c !== 0 || m.d !== 1 || m.e !== 0 || m.f !== 0) return null;
    const w = CANVAS_ ? CANVAS_.width : W_, h = CANVAS_ ? CANVAS_.height : H_;
    const cam = useCamera && camera._active;
    if (ORIGIN_ === 'math') {
      // Centred frame: t/b are just the smaller and larger y, which is all
      // _offView() needs.
      const cx = cam ? camera.x : 0, cy = cam ? camera.y : 0;
      return { l: cx - w / 2, t: cy - h / 2, r: cx + w / 2, b: cy + h / 2 };
    }
    const l = cam ? _camLeft() : 0, t = cam ? _camTop() : 0;
    return { l, t, r: l + w, b: t + h };
  }
  function _offView(s, v) {
    if (s._draw !== Sprite.prototype._draw) return false;
    const k = Math.max(Math.abs(s._scale.x), Math.abs(s._scale.y), 1);
    let reach = Math.max(Math.abs(s.w), Math.abs(s.h)) * k + 2;
    if (s.stroke) reach += Math.abs(s.strokeWeight) || 0;
    if (s._artFilter?.mode === BLUR) reach += (s._artFilter.level + 1) * k;
    if (s.text) {
      const tw = (String(s.text).length + 2) * (Math.abs(s.textSize) || 16) + (Math.abs(s._textStrokeWeight) || 0);
      if (tw > reach) reach = tw;
    }
    const m = s._centre(), x = m.x, y = m.y; // it is drawn about the body's middle
    return x + reach < v.l || x - reach > v.r || y + reach < v.t || y - reach > v.b;
  }

  // text styling state (fill/textSize/textAlign) — q5.js-style globals that
  // real lesson code sets before every text() call (HUD scores, title
  // screens, game-over messages — 27 real script.js/solution.js files).
  let TEXT_COLOR = 'white', TEXT_SIZE = 14, TEXT_ALIGN = 'left';
  const CENTER = 'center', LEFT = 'left', RIGHT = 'right';
  function fill(...args) { const c = _colorFrom(args); if (c === null) return; TEXT_COLOR = c; HAS_FILL = true; }
  function textSize(px) { TEXT_SIZE = px; }
  function textAlign(mode) { TEXT_ALIGN = mode; }

  // ---- typeface, weight, style, decoration, outline, spacing, lines --------
  //
  // shCode #103 (textStyle) and the fonts work, 2026-11-12. Every setting
  // lasts until it is changed, like textSize(), and text() takes a snapshot
  // of all of them, so a text queued by textLayer() paints with the settings
  // it was written with.
  //
  // A sketch that touches none of these draws exactly what it drew before:
  // the same font string ('14px monospace'), the same canvas calls in the same
  // order. Only multi-line text, decoration, an outline, letter spacing or
  // wrapping take the line-by-line path in _paintLines().
  const NORMAL = 'normal', BOLD = 'bold', ITALIC = 'italic', BOLDITALIC = 'bold italic';
  const TEXT_STYLES_ = [NORMAL, BOLD, ITALIC, BOLDITALIC];
  const UNDERLINE = 'underline', STRIKETHROUGH = 'line-through', NONE = 'none';
  const WORD = 'word', CHAR = 'char';
  const DEFAULT_FONT_ = 'monospace';
  const FONT_PREFIX_ = 'font:';
  let TEXT_FONT_ = DEFAULT_FONT_;   // the name the sketch used
  let TEXT_FAMILY_ = 'monospace';   // the CSS family list that name resolves to
  let TEXT_WEIGHT_ = 400;
  let TEXT_ITALIC_ = false;
  let TEXT_DECO_ = NONE;            // 'none' | 'underline' | 'line-through' | 'underline line-through'
  let TEXT_OUTLINE_ = null;         // { color, weight } or null
  let TEXT_SPACING_ = 0;            // extra pixels between letters
  let TEXT_LEADING_ = null;         // pixels between lines; null = 1.25 x the size
  let TEXT_WRAP_ = null;            // { width, mode } or null

  // textStyle(NORMAL | BOLD | ITALIC | BOLDITALIC), as in p5. Each call
  // replaces the last one: BOLD is weight 700, NORMAL is 400 and upright, so
  // bold and italic together is BOLDITALIC. textWeight() afterwards changes
  // only the weight. With nothing, it says which style is in force.
  function textStyle(style) {
    if (style === undefined) {
      const bold = TEXT_WEIGHT_ >= 600;
      return TEXT_ITALIC_ ? (bold ? BOLDITALIC : ITALIC) : (bold ? BOLD : NORMAL);
    }
    if (!TEXT_STYLES_.includes(style)) {
      throw new TypeError(`textStyle(style): style must be NORMAL, BOLD, ITALIC or BOLDITALIC -- got ${String(style)}`);
    }
    TEXT_WEIGHT_ = style === BOLD || style === BOLDITALIC ? 700 : 400;
    TEXT_ITALIC_ = style === ITALIC || style === BOLDITALIC;
  }

  // textWeight(100..900): how thick the letters are. 400 is normal, 700 bold.
  // A font without that weight uses its nearest one (the browser's rule).
  function textWeight(weight) {
    if (weight === undefined) return TEXT_WEIGHT_;
    if (typeof weight !== 'number' || !Number.isInteger(weight) || weight < 1 || weight > 1000) {
      throw new TypeError(`textWeight(weight): weight must be a whole number from 100 (thin) to 900 (heavy); 400 is normal and 700 is bold -- got ${String(weight)}`);
    }
    TEXT_WEIGHT_ = weight;
  }

  // textFont('name'): a built-in font (fonts/fonts.js, loaded by runner.html
  // before this file) or one the student saved under 'font:<name>' (a data:
  // URI in the store, like a saved texture). A saved font beats a built-in
  // one of the same name, as saved art does. textFont('monospace') goes back
  // to the default. An unknown name warns once and leaves the font as it was.
  // Fonts load in the background; until one has, the text falls back to
  // monospace, and runner.html waits (up to 2 s) for the fonts a sketch names
  // in textFont('...') before it starts, so the first frame is right.
  function _fontCatalog() {
    const cat = global.MOSHION_FONTS;
    if (cat && cat.fonts) return cat;
    return { base: '/moshion/fonts/', fonts: {} };
  }
  function _savedFontSrc(name) {
    const raw = getItem(FONT_PREFIX_ + name);
    return (typeof raw === 'string' && raw.slice(0, 5) === 'data:') ? raw : null;
  }
  function fontNames() {
    const names = [DEFAULT_FONT_].concat(Object.keys(_fontCatalog().fonts));
    const keys = _storeKeys();
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].slice(0, FONT_PREFIX_.length) === FONT_PREFIX_) {
        const n = keys[i].slice(FONT_PREFIX_.length);
        if (names.indexOf(n) === -1) names.push(n);
      }
    }
    return names.sort();
  }
  function _dataUriBytes(uri) {
    const comma = uri.indexOf(',');
    const bin = atob(uri.slice(comma + 1));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  const FONT_LOADS_ = Object.create(null); // name -> { family, promise }
  const FONT_WARNED_ = Object.create(null);
  function _loadFont(name) {
    if (FONT_LOADS_[name]) return FONT_LOADS_[name].family;
    const saved = _savedFontSrc(name);
    const cat = _fontCatalog();
    const entry = !saved && Object.hasOwn(cat.fonts, name) ? cat.fonts[name] : null;
    if (!saved && !entry) return null;
    const css = 'moshion-' + (saved ? 'saved-' : '') + name;
    let promise = Promise.resolve(true);
    if (typeof FontFace === 'function' && typeof document !== 'undefined' && document.fonts) {
      let faces;
      try {
        faces = saved
          ? [new FontFace(css, _dataUriBytes(saved))]
          : entry.faces.map(function (f) { return new FontFace(css, 'url(' + cat.base + f.file + ')', { weight: f.weight, style: f.style }); });
      } catch (e) {
        faces = [];
      }
      promise = Promise.all(faces.map(function (face) {
        return face.load().then(function (f) { document.fonts.add(f); return true; });
      })).then(function () { return true; }, function () {
        console.warn('The font "' + name + '" could not be loaded, so text uses monospace instead.' +
          (saved ? ' The saved file may not be a working font.' : ''));
        return false;
      });
    }
    FONT_LOADS_[name] = { family: '"' + css + '", monospace', promise: promise };
    return FONT_LOADS_[name].family;
  }
  function _resolveTextFont(name, target) {
    if (typeof name !== 'string' || !name) {
      throw new TypeError(`${target}: name must be a font's name in quotes, like 'rounded' -- got ${String(name)}`);
    }
    if (name === DEFAULT_FONT_) return DEFAULT_FONT_;
    const family = _loadFont(name);
    if (!family && !FONT_WARNED_[name]) {
      FONT_WARNED_[name] = true;
      const all = fontNames();
      const near = all.filter(function (n) { return n.toLowerCase().indexOf(name.toLowerCase()) !== -1; }).slice(0, 5);
      console.warn('No font named "' + name + '". ' +
        (near.length ? 'Did you mean: ' + near.join(', ') + '?'
                     : 'There are ' + all.length + ' fonts -- call fontNames() to list them.'));
    }
    return family;
  }
  function textFont(name) {
    if (name === undefined) return TEXT_FONT_;
    const family = _resolveTextFont(name, 'textFont(name)');
    if (!family) return;
    TEXT_FONT_ = name;
    TEXT_FAMILY_ = family;
  }
  // runner.html: load these fonts (the names a sketch puts in textFont('...'))
  // before the sketch starts. Resolves when they have loaded or after `ms`.
  function _preloadFonts(names, ms) {
    const waits = [];
    for (let i = 0; i < names.length; i++) {
      if (names[i] === DEFAULT_FONT_ || !_loadFont(names[i])) continue;
      waits.push(FONT_LOADS_[names[i]].promise);
    }
    if (!waits.length) return Promise.resolve();
    return Promise.race([Promise.all(waits), new Promise(function (r) { setTimeout(r, ms || 2000); })]);
  }

  // textDecoration(UNDERLINE), (STRIKETHROUGH), both, or (NONE). The line is
  // the text's colour and grows with its size. With nothing, says which.
  function textDecoration() {
    if (arguments.length === 0) return TEXT_DECO_;
    let under = false, strike = false;
    for (let i = 0; i < arguments.length; i++) {
      const l = arguments[i];
      if (l === UNDERLINE) under = true;
      else if (l === STRIKETHROUGH) strike = true;
      else if (l !== NONE && l !== null) {
        throw new TypeError(`textDecoration(line): line must be UNDERLINE, STRIKETHROUGH or NONE -- got ${String(l)}`);
      }
    }
    TEXT_DECO_ = under && strike ? UNDERLINE + ' ' + STRIKETHROUGH : under ? UNDERLINE : strike ? STRIKETHROUGH : NONE;
  }

  // textOutline(color, thickness = 2): an outline around every letter, drawn
  // behind it so the letter keeps its shape. textOutline() turns it off.
  function textOutline(color, thickness) {
    if (color === undefined || color === null || color === NONE) { TEXT_OUTLINE_ = null; return; }
    if (typeof color === 'number') color = `rgb(${color},${color},${color})`;
    if (typeof color !== 'string') {
      throw new TypeError(`textOutline(color, thickness): color must be a colour like 'black' -- got ${String(color)}`);
    }
    if (thickness === undefined) thickness = 2;
    if (typeof thickness !== 'number' || !Number.isFinite(thickness) || !(thickness > 0)) {
      throw new TypeError(`textOutline(color, thickness): thickness must be a number above 0, in pixels -- got ${String(thickness)}`);
    }
    TEXT_OUTLINE_ = { color: color, weight: thickness };
  }

  // textSpacing(px): extra pixels between letters (negative squeezes them).
  function textSpacing(px) {
    if (px === undefined) return TEXT_SPACING_;
    if (typeof px !== 'number' || !Number.isFinite(px)) {
      throw new TypeError(`textSpacing(px): px must be a number of pixels between letters, 0 for none -- got ${String(px)}`);
    }
    TEXT_SPACING_ = px;
  }

  // textLeading(px): the distance from one line's baseline to the next.
  // textLeading(null) goes back to 1.25 x the text size.
  function textLeading(px) {
    if (px === undefined) return TEXT_LEADING_;
    if (px === null) { TEXT_LEADING_ = null; return; }
    if (typeof px !== 'number' || !Number.isFinite(px) || !(px > 0)) {
      throw new TypeError(`textLeading(px): px must be a number above 0, the pixels from one line to the next -- got ${String(px)}`);
    }
    TEXT_LEADING_ = px;
  }

  // textWrap(width, mode = WORD): text() breaks onto new lines to stay inside
  // `width` pixels, between words (WORD) or anywhere (CHAR). A word longer
  // than the width runs past it in WORD mode. textWrap() turns it off.
  function textWrap(width, mode) {
    if (width === undefined || width === null) { TEXT_WRAP_ = null; return; }
    if (typeof width !== 'number' || !Number.isFinite(width) || !(width > 0)) {
      throw new TypeError(`textWrap(width): width must be a number above 0, the pixels a line may be -- got ${String(width)}`);
    }
    if (mode === undefined) mode = WORD;
    if (mode !== WORD && mode !== CHAR) {
      throw new TypeError(`textWrap(width, mode): mode must be WORD or CHAR -- got ${String(mode)}`);
    }
    TEXT_WRAP_ = { width: width, mode: mode };
  }

  function _textState() {
    return {
      family: TEXT_FAMILY_, weight: TEXT_WEIGHT_, italic: TEXT_ITALIC_, deco: TEXT_DECO_,
      outline: TEXT_OUTLINE_, spacing: TEXT_SPACING_, leading: TEXT_LEADING_, wrap: TEXT_WRAP_,
    };
  }
  function _fontString(st, size) {
    return (st.italic ? 'italic ' : '') + (st.weight !== 400 ? st.weight + ' ' : '') + size + 'px ' + st.family;
  }

  const TEXT_GRADIENT_ = Symbol('textGradient');
  function textGradient(from, to, direction = 'horizontal') {
    let colors = [from, to];
    let seconds;
    if (Array.isArray(from)) {
      colors = [...from];
      direction = to?.direction ?? 'horizontal';
      seconds = to?.seconds;
    }
    if (colors.length < 2) throw new TypeError('textGradient() needs at least two colours');
    for (const color of colors) {
      if (typeof color !== 'string' || !color.trim() || global.CSS?.supports('color', color) === false) {
        throw new TypeError(`textGradient(): expected a CSS colour, got ${String(color)}`);
      }
    }
    if (direction !== 'horizontal' && direction !== 'vertical') {
      throw new TypeError("textGradient(): direction must be 'horizontal' or 'vertical'");
    }
    if (seconds !== undefined && (!Number.isFinite(seconds) || seconds <= 0)) {
      throw new TypeError('textGradient(): seconds must be a finite number above 0');
    }
    return Object.freeze({ [TEXT_GRADIENT_]: true, colors: Object.freeze(colors), direction, seconds });
  }

  // Make the gradient in the same local coordinates as the letters, after
  // the camera transform and any math-mode flip.
  function _textGradientFill(paint, lines, x, y, size, lead, align, spacing) {
    let x1 = x, y1 = y, x2 = x, y2 = y;
    if (paint.direction === 'horizontal') {
      let width = 1;
      for (const line of lines) width = Math.max(width, _lineWidth(line, spacing));
      x1 = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
      x2 = x1 + width;
    } else {
      let top = Infinity, bottom = -Infinity;
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i].trim()) continue;
        const metrics = CTX_.measureText(lines[i]);
        const baseline = y + i * lead;
        top = Math.min(top, baseline - (metrics.actualBoundingBoxAscent ?? size));
        bottom = Math.max(bottom, baseline + (metrics.actualBoundingBoxDescent ?? 0));
      }
      if (top === Infinity) { top = y - size; bottom = y; }
      y1 = top;
      y2 = Math.max(top + 1, bottom);
    }
    const { colors, seconds } = paint;
    if (seconds === undefined) {
      const gradient = CTX_.createLinearGradient(x1, y1, x2, y2);
      colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color));
      return gradient;
    }

    // Slide two copies of the palette across the block. Closing each copy
    // with the first colour keeps the wave continuous at the loop point.
    const phase = (FRAME_ / FPS % seconds) / seconds;
    const dx = x2 - x1, dy = y2 - y1;
    const gradient = CTX_.createLinearGradient(x1 - dx * phase, y1 - dy * phase, x2 + dx * (1 - phase), y2 + dy * (1 - phase));
    const segments = colors.length * 2;
    for (let i = 0; i <= segments; i++) gradient.addColorStop(i / segments, colors[i % colors.length]);
    return gradient;
  }

  // textLayer(n): put text() among the sprites (shCode #101, 2026-11-11).
  // Text drawn in draw() is painted BEFORE render(), so it sits under every
  // sprite, and drawTop() puts it over all of them; nothing went in between.
  // After textLayer(n), each text() called from update() or draw() is remembered with
  // everything it needs (words, place, size, colour, alignment, camera on or
  // off) and painted by render() among the world's sprites: over every sprite
  // whose .layer is n or lower, under every sprite whose .layer is higher.
  // Texts on the same layer keep the order they were written in.
  // screenSpace sprites and drawTop() still go over it. textLayer() with
  // nothing (or null) goes back to the old way, painted at once. Like
  // textSize(), the setting lasts until it is changed.
  //
  // It queues while update() and draw() run (update() too since shCode
  // #123/#126). Called from drawTop(), a sprite's own .draw or setup(), text()
  // still paints at once (render() is not coming, or is running now). A sketch that never calls textLayer() draws exactly what
  // it drew before: same canvas calls, same order.
  let TEXT_LAYER_ = null;
  let TEXT_QUEUE_ = null; // an array only while update() and draw() run
  function textLayer(n) {
    if (n === undefined || n === null) { TEXT_LAYER_ = null; return; }
    if (typeof n !== 'number' || !Number.isFinite(n)) {
      throw new TypeError(`textLayer(n): n must be a number, the layer the text goes on (like sprite.layer), or nothing to put text back under every sprite -- got ${String(n)}`);
    }
    TEXT_LAYER_ = n;
  }

  function text(str, x, y, size, color) {
    const st = _textState();
    if (TEXT_LAYER_ !== null && TEXT_QUEUE_) {
      TEXT_QUEUE_.push({
        _queuedText: true, layer: TEXT_LAYER_, str, x, y,
        size: size || TEXT_SIZE, color: color || TEXT_COLOR, align: TEXT_ALIGN, cam: camera._active, st: st,
      });
      return;
    }
    _paintText(str, x, y, size || TEXT_SIZE, color || TEXT_COLOR, TEXT_ALIGN, camera._active, st);
  }

  // Assumes an untransformed context, like text() always has.
  function _paintText(str, x, y, size, color, align, withCamera, st) {
    CTX_.save();
    _applyFrame(withCamera);
    const gradient = color?.[TEXT_GRADIENT_];
    if (!gradient) CTX_.fillStyle = color;
    CTX_.font = _fontString(st, size);
    CTX_.textAlign = align;
    const lines = typeof str === 'string' && str.indexOf('\n') !== -1;
    const plain = !lines && st.deco === NONE && !st.outline && st.spacing === 0 && !st.wrap;
    let ox = x, oy = y;
    if (ORIGIN_ === 'math') {
      // Flip back at the anchor so the text reads upright. The baseline still
      // sits on y; the letters rise above it, which in this mode is +y. In the
      // flipped frame +y is down the screen, so later lines still go down.
      CTX_.translate(x, y);
      CTX_.scale(1, -1);
      ox = 0; oy = 0;
    }
    if (plain) {
      if (gradient) CTX_.fillStyle = _textGradientFill(color, [String(str)], ox, oy, size, 0, align, 0);
      CTX_.fillText(str, ox, oy);
    }
    else _paintLines(String(str), ox, oy, size, color, align, st);
    CTX_.restore();
  }

  // Width of one line as _paintLines draws it (letter by letter when spaced).
  function _lineWidth(line, spacing) {
    if (spacing === 0) return CTX_.measureText(line).width;
    let w = 0, n = 0;
    for (const ch of line) { w += CTX_.measureText(ch).width; n++; }
    return n > 1 ? w + spacing * (n - 1) : w;
  }

  // The lines a text becomes: split at '\n', then wrapped to st.wrap.width.
  function _layoutLines(str, st) {
    const paras = str.split('\n');
    if (!st.wrap) return paras;
    const max = st.wrap.width;
    const out = [];
    for (let p = 0; p < paras.length; p++) {
      const para = paras[p];
      if (st.wrap.mode === CHAR) {
        let cur = '';
        for (const ch of para) {
          if (cur && _lineWidth(cur + ch, st.spacing) > max) { out.push(cur); cur = ch; } else cur += ch;
        }
        out.push(cur);
        continue;
      }
      const words = para.split(' ');
      let cur = null;
      for (let i = 0; i < words.length; i++) {
        const next = cur === null ? words[i] : cur + ' ' + words[i];
        if (cur === null || _lineWidth(next, st.spacing) <= max) cur = next;
        else { out.push(cur); cur = words[i]; }
      }
      out.push(cur === null ? '' : cur);
    }
    return out;
  }

  // Multi-line, decorated, outlined, spaced or wrapped text, one line at a
  // time from its own left edge (so the alignment and the decoration agree).
  function _paintLines(str, x, y, size, color, align, st) {
    const lines = _layoutLines(str, st);
    const lead = st.leading !== null ? st.leading : size * 1.25;
    const thick = Math.max(1, size / 14);
    CTX_.textAlign = 'left';
    if (color?.[TEXT_GRADIENT_]) CTX_.fillStyle = _textGradientFill(color, lines, x, y, size, lead, align, st.spacing);
    if (st.outline) {
      CTX_.strokeStyle = st.outline.color;
      CTX_.lineWidth = st.outline.weight * 2; // half of it is under the letter
      CTX_.lineJoin = 'round';
    }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const ly = y + i * lead;
      const w = _lineWidth(line, st.spacing);
      const left = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
      if (st.outline) _drawLine(line, left, ly, st.spacing, true);
      _drawLine(line, left, ly, st.spacing, false);
      if (st.deco !== NONE) {
        if (st.deco.indexOf(UNDERLINE) !== -1) CTX_.fillRect(left, ly + size * 0.12, w, thick);
        if (st.deco.indexOf(STRIKETHROUGH) !== -1) CTX_.fillRect(left, ly - size * 0.3, w, thick);
      }
    }
  }
  function _drawLine(line, left, y, spacing, stroke) {
    if (spacing === 0) {
      if (stroke) CTX_.strokeText(line, left, y); else CTX_.fillText(line, left, y);
      return;
    }
    let cx = left;
    for (const ch of line) {
      if (stroke) CTX_.strokeText(ch, cx, y); else CTX_.fillText(ch, cx, y);
      cx += CTX_.measureText(ch).width + spacing;
    }
  }

  // ---- coordinate overlays: showGrid(step), showMouse() --------------------
  //
  // Both are called from draw() and remembered for the frame; loop() paints
  // them right after the sprites and before drawTop(), so they sit over the
  // world and under a HUD. They paint in canvas pixels (text stays upright in
  // either mode) and touch nothing but the canvas: no sprite, no physics.
  let GRID_STEP_ = null, SHOW_MOUSE_ = false;

  // A light grid every `step` world units with the axes drawn heavier and
  // labelled in the ACTIVE coordinates: 'math' puts the origin at the centre
  // with y labels growing upward; 'screen' puts 0,0 at the top-left with y
  // labels growing downward. The grid is in world space, so it scrolls with
  // the camera and its labels keep telling the truth about sprite.x/y.
  function showGrid(step) {
    if (step === undefined) step = 50;
    if (typeof step !== 'number' || !(step > 0)) {
      throw new TypeError(`showGrid(step): step must be a number above 0 -- the distance between grid lines (default 50), got ${String(step)}`);
    }
    GRID_STEP_ = step;
  }
  function showMouse() { SHOW_MOUSE_ = true; }

  function _drawOverlays() {
    if (GRID_STEP_ !== null) { _drawGrid(GRID_STEP_); GRID_STEP_ = null; }
    if (SHOW_MOUSE_) { _drawMouse(); SHOW_MOUSE_ = false; }
  }

  function _drawGrid(step) {
    // World coordinates of the visible edges, as the smaller/larger value on
    // each axis so the loops below do not care which way is up.
    const math = ORIGIN_ === 'math';
    const l = math ? camera.x - W_ / 2 : _camLeft();
    const yLo = math ? camera.y - H_ / 2 : _camTop();
    const r = l + W_, yHi = yLo + H_;
    // Many hundreds of lines a frame would stall the sketch; coarsen quietly.
    while (Math.max(W_, H_) / step > 200) step *= 2;
    CTX_.save();
    CTX_.resetTransform();
    CTX_.lineWidth = 1;
    CTX_.font = '11px monospace';
    CTX_.textAlign = 'left';
    CTX_.textBaseline = 'alphabetic';
    const axis = _toPixel(0, 0);
    // Labels hug the axes while they are on screen and the nearest edge once
    // they have scrolled off, so a label is always readable.
    const ax = Math.min(Math.max(axis.x, 0), W_ - 36);
    const ay = Math.min(Math.max(axis.y, 14), H_ - 4);
    const line = (x1, y1, x2, y2) => { CTX_.beginPath(); CTX_.moveTo(x1, y1); CTX_.lineTo(x2, y2); CTX_.stroke(); };
    const px = (v) => Math.round(v) + 0.5;
    CTX_.strokeStyle = 'rgba(136, 136, 136, 0.4)';
    for (let x = Math.ceil(l / step) * step; x <= r; x += step) {
      if (x !== 0) line(px(_toPixel(x, 0).x), 0, px(_toPixel(x, 0).x), H_);
    }
    for (let y = Math.ceil(yLo / step) * step; y <= yHi; y += step) {
      if (y !== 0) line(0, px(_toPixel(0, y).y), W_, px(_toPixel(0, y).y));
    }
    CTX_.strokeStyle = 'rgba(136, 136, 136, 0.95)';
    CTX_.lineWidth = 1.5;
    if (axis.x >= 0 && axis.x <= W_) line(px(axis.x), 0, px(axis.x), H_);
    if (axis.y >= 0 && axis.y <= H_) line(0, px(axis.y), W_, px(axis.y));
    CTX_.fillStyle = '#9aa0ad';
    for (let x = Math.ceil(l / step) * step; x <= r; x += step) {
      if (x !== 0) CTX_.fillText(String(x), _toPixel(x, 0).x + 3, ay);
    }
    for (let y = Math.ceil(yLo / step) * step; y <= yHi; y += step) {
      if (y !== 0) CTX_.fillText(String(y), ax + 4, _toPixel(0, y).y - 3);
    }
    if (axis.x >= 0 && axis.x <= W_ && axis.y >= 0 && axis.y <= H_) CTX_.fillText('0', axis.x + 4, axis.y + 12);
    CTX_.restore();
  }

  // The pointer's position in the active coordinates, printed beside it.
  function _drawMouse() {
    if (!MOUSE._seen) return;
    const p = _toPixel(MOUSE.x, MOUSE.y);
    const label = `(${Math.round(MOUSE.x)}, ${Math.round(MOUSE.y)})`;
    CTX_.save();
    CTX_.resetTransform();
    CTX_.font = '12px monospace';
    CTX_.textAlign = 'left';
    CTX_.textBaseline = 'alphabetic';
    CTX_.lineWidth = 3;
    CTX_.strokeStyle = 'rgba(0, 0, 0, 0.8)';
    CTX_.strokeText(label, p.x + 12, p.y - 8);
    CTX_.fillStyle = 'white';
    CTX_.fillText(label, p.x + 12, p.y - 8);
    CTX_.restore();
  }

  // ---- q5.js drawing primitives (used by real lesson code) ---------------

  // square(x, y, s) is rect(x, y, s, s), as in p5: it uses fill(), stroke(),
  // noFill() and noStroke() like every other shape. It used to call fillRect
  // without ever setting a colour, so every square came out black whatever
  // fill() said -- shCode's labs 5.6.9-5.6.11 promise "a blue square" and drew
  // a black one.
  // `function` declarations hoist, so rect() below is in scope here.
  function square(x, y, s, r) {
    rect(x, y, s, s, r);
  }

  // stroke() / noStroke() / strokeWeight() / noFill() — general draw state,
  // same convention as fill()/TEXT_COLOR above: shapes drawn below read it
  // at call time, matching p5's real defaults (fill white, stroke black).
  let STROKE_COLOR = 'black', STROKE_WEIGHT = 1, HAS_STROKE = true, HAS_FILL = true;
  function stroke(...args) { const c = _colorFrom(args); if (c === null) return; HAS_STROKE = true; STROKE_COLOR = c; }
  function noStroke() { HAS_STROKE = false; }
  function strokeWeight(n) { STROKE_WEIGHT = n; }
  function noFill() { HAS_FILL = false; }

  // Real q5 tolerates a negative diameter/width/height (Math.abs the radius)
  // — verified against q5-c2d-shapes.js.
  function circle(x, y, d) {
    CTX_.save();
    _applyCamera();
    CTX_.beginPath();
    CTX_.arc(x, y, Math.abs(d / 2), 0, Math.PI * 2);
    if (HAS_FILL) { CTX_.fillStyle = TEXT_COLOR; CTX_.fill(); }
    if (HAS_STROKE) { CTX_.strokeStyle = STROKE_COLOR; CTX_.lineWidth = STROKE_WEIGHT; CTX_.stroke(); }
    CTX_.restore();
  }

  function ellipse(x, y, w, h) {
    h ??= w;
    CTX_.save();
    _applyCamera();
    CTX_.beginPath();
    CTX_.ellipse(x, y, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
    if (HAS_FILL) { CTX_.fillStyle = TEXT_COLOR; CTX_.fill(); }
    if (HAS_STROKE) { CTX_.strokeStyle = STROKE_COLOR; CTX_.lineWidth = STROKE_WEIGHT; CTX_.stroke(); }
    CTX_.restore();
  }

  // Hand-rolled via arcTo (not ctx.roundRect — not universally available and
  // not one of the primitives the test harness's recording context stubs).
  function _roundRectPath(x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    CTX_.moveTo(x + r, y);
    CTX_.lineTo(x + w - r, y);
    CTX_.arcTo(x + w, y, x + w, y + r, r);
    CTX_.lineTo(x + w, y + h - r);
    CTX_.arcTo(x + w, y + h, x + w - r, y + h, r);
    CTX_.lineTo(x + r, y + h);
    CTX_.arcTo(x, y + h, x, y + h - r, r);
    CTX_.lineTo(x, y + r);
    CTX_.arcTo(x, y, x + r, y, r);
    CTX_.closePath();
  }

  // Optional 5th arg `r` is a uniform corner radius (real q5's rect() takes
  // four independent corner radii; real lesson code only ever passes one
  // shared value, so a single `r` is the surface actually exercised —
  // verified against 6.5.21's `rect(75, 110, 250, 80, 8)`).
  function rect(x, y, w, h, r) {
    CTX_.save();
    _applyCamera();
    if (r) {
      CTX_.beginPath();
      _roundRectPath(x, y, w, h, r);
      if (HAS_FILL) { CTX_.fillStyle = TEXT_COLOR; CTX_.fill(); }
      if (HAS_STROKE) { CTX_.strokeStyle = STROKE_COLOR; CTX_.lineWidth = STROKE_WEIGHT; CTX_.stroke(); }
    } else {
      if (HAS_FILL) { CTX_.fillStyle = TEXT_COLOR; CTX_.fillRect(x, y, w, h); }
      if (HAS_STROKE) { CTX_.strokeStyle = STROKE_COLOR; CTX_.lineWidth = STROKE_WEIGHT; CTX_.strokeRect(x, y, w, h); }
    }
    CTX_.restore();
  }

  // A line has no fill in p5 — noStroke() means no line at all, not a
  // fill-colored line.
  function line(x1, y1, x2, y2) {
    if (!HAS_STROKE) return;
    CTX_.save();
    _applyCamera();
    CTX_.strokeStyle = STROKE_COLOR;
    CTX_.lineWidth = STROKE_WEIGHT;
    CTX_.beginPath();
    CTX_.moveTo(x1, y1);
    CTX_.lineTo(x2, y2);
    CTX_.stroke();
    CTX_.restore();
  }

  // Resets the transform FIRST (verified against real q5's $.clear) so it
  // wipes the whole physical canvas regardless of camera translation — a
  // camera-relative clearRect would miss whatever the camera has panned past.
  function clear() {
    CTX_.save();
    CTX_.resetTransform();
    CTX_.clearRect(0, 0, W_, H_);
    CTX_.restore();
  }

  // ---- filter() (#165) ------------------------------------------------------
  // filter(GRAY | INVERT | THRESHOLD | POSTERIZE | BLUR, amount?): changes the pixels already on the
  // canvas, like p5. Sprites are painted AFTER draw(), so call it in drawTop() to filter the whole
  // picture (the sprites and everything drawn before it), or at the end of draw() for the shapes
  // drawn so far. It works on the real pixels whatever the camera is doing. Nothing sticks: call it
  // every frame. THRESHOLD takes 0 to 1 (default 0.5), POSTERIZE 2 to 255 levels (default 4), BLUR a
  // radius in pixels (default 3). A pixel filter reads the whole canvas, so use it on purpose.
  const GRAY = 'gray', INVERT = 'invert', THRESHOLD = 'threshold', POSTERIZE = 'posterize', BLUR = 'blur';
  function _filterMode(mode, where) {
    const m = typeof mode === 'string' ? mode.trim().toLowerCase() : null;
    if (m !== GRAY && m !== INVERT && m !== THRESHOLD && m !== POSTERIZE && m !== BLUR) {
      throw new TypeError(`${where}(mode, amount): mode must be GRAY, INVERT, THRESHOLD, POSTERIZE or BLUR, like ${where}(GRAY), not ${_show(mode)}`);
    }
    return m;
  }
  function _filterLevel(m, amount, where) {
    const num = (name, lo, hi, dflt) => {
      if (amount === undefined) return dflt;
      if (typeof amount !== 'number' || !isFinite(amount) || amount < lo || amount > hi) {
        const mode = name.toUpperCase();
        throw new TypeError(`${where}(${mode}, amount): amount must be a number from ${lo} to ${hi}, like ${where}(${mode}, ${dflt}), not ${_show(amount)}`);
      }
      return amount;
    };
    return m === THRESHOLD ? num(m, 0, 1, 0.5) : m === POSTERIZE ? num(m, 2, 255, 4) : m === BLUR ? num(m, 0, 100, 3) : 0;
  }
  function filter(mode, amount) {
    const m = _filterMode(mode, 'filter');
    if (!CTX_) throw new Error('filter() must come after new Canvas(w, h)');
    const level = _filterLevel(m, amount, 'filter');
    if (m === BLUR && level < 0.5) return;
    if (!_filterPixels(CTX_, CANVAS_.width, CANVAS_.height, m, level)) {
      throw new Error("filter() cannot read this canvas because a picture from another website is on it, and that website " +
        "does not allow it. The built-in textures, the ones you save in the texture editor and pictures from sites that allow it " +
        "can be filtered; take that picture out, or use sprite.tint instead.");
    }
  }
  // The canvas's own pixels, independent of the camera and any transform.
  function _filterPixels(ctx, w, h, m, level) {
    let img;
    try {
      img = ctx.getImageData(0, 0, w, h);
    } catch (e) {
      if (e.name === 'SecurityError') return false;
      throw e;
    }
    const d = img.data;
    if (m === GRAY) {
      for (let i = 0; i < d.length; i += 4) {
        const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
        d[i] = d[i + 1] = d[i + 2] = g;
      }
    } else if (m === INVERT) {
      for (let i = 0; i < d.length; i += 4) { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; }
    } else if (m === THRESHOLD) {
      const cut = level * 255;
      for (let i = 0; i < d.length; i += 4) {
        const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] >= cut ? 255 : 0;
        d[i] = d[i + 1] = d[i + 2] = v;
      }
    } else if (m === POSTERIZE) {
      const n = Math.round(level);
      const step = (c) => Math.round((Math.floor((c * n) / 256) * 255) / (n - 1));
      const table = new Uint8Array(256);
      for (let c = 0; c < 256; c++) table[c] = step(c);
      for (let i = 0; i < d.length; i += 4) { d[i] = table[d[i]]; d[i + 1] = table[d[i + 1]]; d[i + 2] = table[d[i + 2]]; }
    } else {
      _boxBlur(d, w, h, Math.round(level));
    }
    ctx.putImageData(img, 0, 0);
    return true;
  }
  // One box blur (a sliding window, so the cost does not grow with the radius) along the rows and then
  // down the columns, on premultiplied colour so a see-through edge does not darken, edges repeated.
  function _boxBlur(d, w, h, r) {
    const win = 2 * r + 1, rowSize = w * 4;
    // Only the horizontal result needs a full image. Reuse one row for the
    // premultiplied input and, later, the vertically blurred output.
    const row = new Float32Array(rowSize);
    const horizontal = new Float32Array(h * rowSize);
    for (let y = 0; y < h; y++) {
      const base = y * rowSize;
      for (let i = 0; i < rowSize; i += 4) {
        const o = base + i, opacity = d[o + 3] / 255;
        row[i] = d[o] * opacity;
        row[i + 1] = d[o + 1] * opacity;
        row[i + 2] = d[o + 2] * opacity;
        row[i + 3] = d[o + 3];
      }
      // All four channels share the same two window edges.
      let red = 0, green = 0, blue = 0, alpha = 0;
      for (let x = -r; x <= r; x++) {
        const i = Math.min(w - 1, Math.max(0, x)) * 4;
        red += row[i];
        green += row[i + 1];
        blue += row[i + 2];
        alpha += row[i + 3];
      }
      for (let x = 0; x < w; x++) {
        const o = base + x * 4;
        horizontal[o] = red / win;
        horizontal[o + 1] = green / win;
        horizontal[o + 2] = blue / win;
        horizontal[o + 3] = alpha / win;
        const enter = Math.min(w - 1, x + r + 1) * 4;
        const leave = Math.max(0, x - r) * 4;
        red += row[enter] - row[leave];
        green += row[enter + 1] - row[leave + 1];
        blue += row[enter + 2] - row[leave + 2];
        alpha += row[enter + 3] - row[leave + 3];
      }
    }
    // Read contiguous rows and retain the precision of the original JS sums.
    const sums = new Float64Array(rowSize);
    for (let y = -r; y <= r; y++) {
      const base = Math.min(h - 1, Math.max(0, y)) * rowSize;
      for (let i = 0; i < rowSize; i++) sums[i] += horizontal[base + i];
    }
    for (let y = 0; y < h; y++) {
      const base = y * rowSize;
      const enter = Math.min(h - 1, y + r + 1) * rowSize;
      const leave = Math.max(0, y - r) * rowSize;
      for (let i = 0; i < rowSize; i++) {
        row[i] = sums[i] / win;
        sums[i] += horizontal[enter + i] - horizontal[leave + i];
      }
      for (let i = 0; i < rowSize; i += 4) {
        const o = base + i, alpha = row[i + 3] / 255;
        d[o + 3] = Math.round(row[i + 3]);
        if (alpha > 0) {
          d[o] = Math.round(row[i] / alpha);
          d[o + 1] = Math.round(row[i + 1] / alpha);
          d[o + 2] = Math.round(row[i + 2] / alpha);
        } else {
          d[o] = d[o + 1] = d[o + 2] = 0;
        }
      }
    }
  }

  // ---- math & random (2.x, 6.x) ------------------------------------------

  // Seedable xorshift32 — NOT a Math.random() wrapper, so randomSeed()
  // genuinely reproduces a sequence. Fixed default seed (not Date.now())
  // keeps the corpus-test harness deterministic: "every run of the same
  // sketch produces byte-identical draw ops" (moshion-harness.mjs header).
  let RNG_STATE = 0x2f6e2b1;
  function _nextRandom() {
    let x = RNG_STATE;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    RNG_STATE = x;
    return (x >>> 0) / 4294967296;
  }
  function randomSeed(seed) { RNG_STATE = (seed | 0) || 1; } // xorshift breaks on a zero state
  // Array form truncates, not rounds — verified against q5-math.js
  // (`a[Math.trunc(a.length * rand())]`) — so it can never index one past
  // the end even though _nextRandom() is always non-negative here anyway.
  function random(a, b) {
    if (Array.isArray(a)) return a[Math.trunc(a.length * _nextRandom())];
    if (a === undefined) return _nextRandom();
    if (b === undefined) return _nextRandom() * a;
    return a + _nextRandom() * (b - a);
  }

  function lerp(a, b, t) { return a + (b - a) * t; }
  function constrain(v, lo, hi) { return Math.min(Math.max(v, lo), hi); }
  // Ported verbatim from q5-math.js: `clamp` is opt-in, and clamping swaps
  // its bounds when ostart > ostop (a descending output range).
  function map(value, istart, istop, ostart, ostop, clamp) {
    const val = ostart + (ostop - ostart) * ((value - istart) / (istop - istart));
    if (!clamp) return val;
    return ostart < ostop ? Math.min(Math.max(val, ostart), ostop) : Math.min(Math.max(val, ostop), ostart);
  }
  // Arity-dispatched like real q5's $.dist — not a fixed 4-arg signature:
  //   2 args: two {x,y} objects   4 args: x1,y1,x2,y2   else: 3D x1,y1,z1,x2,y2,z2
  function dist(...a) {
    if (a.length === 2) return Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
    if (a.length === 4) return Math.hypot(a[0] - a[2], a[1] - a[3]);
    return Math.hypot(a[0] - a[3], a[1] - a[4], a[2] - a[5]);
  }
  // Ported verbatim from q5-math.js.
  function round(x, d = 0) {
    const p = 10 ** d;
    return Math.round(x * p) / p;
  }
  function ceil(n) { return Math.ceil(n); }
  function floor(n) { return Math.floor(n); }
  const int = floor; // real q5: `$.floor = $.int = Math.floor` — a literal alias, not Math.trunc
  function abs(n) { return Math.abs(n); }
  // p5's min/max accept either a spread of numbers or a single array.
  function min(...args) { return Math.min(...(Array.isArray(args[0]) ? args[0] : args)); }
  function max(...args) { return Math.max(...(Array.isArray(args[0]) ? args[0] : args)); }
  function sqrt(n) { return Math.sqrt(n); }
  function pow(b, e) { return Math.pow(b, e); }
  // angleMode(DEGREES): every sprite angle (rotation, direction, angleTo) is
  // in degrees, but cos/sin/atan2 took radians, so `cos(90)` was -0.45 and
  // every sketch converted by hand. angleMode(DEGREES) makes the trig
  // functions speak degrees too; the default stays RADIANS (p5's default,
  // and what every existing sketch was written against).
  const DEGREES = 'degrees', RADIANS = 'radians';
  let ANGLE_MODE_ = RADIANS;
  function angleMode(mode) {
    if (mode === undefined) return ANGLE_MODE_;
    if (mode !== DEGREES && mode !== RADIANS) {
      throw new TypeError(`angleMode(mode): mode must be DEGREES or RADIANS, not ${JSON.stringify(mode)}`);
    }
    ANGLE_MODE_ = mode;
    return mode;
  }
  const _in = (a) => (ANGLE_MODE_ === DEGREES ? (a * Math.PI) / 180 : a);
  const _out = (a) => (ANGLE_MODE_ === DEGREES ? (a * 180) / Math.PI : a);
  function cos(a) { return Math.cos(_in(a)); }
  function sin(a) { return Math.sin(_in(a)); }
  function tan(a) { return Math.tan(_in(a)); }
  function atan(v) { return _out(Math.atan(v)); }
  function atan2(y, x) { return _out(Math.atan2(y, x)); }
  function radians(deg) { return (deg * Math.PI) / 180; }
  function degrees(rad) { return (rad * 180) / Math.PI; }
  const PI = Math.PI, TWO_PI = Math.PI * 2, HALF_PI = Math.PI / 2;

  function millis() { return performance.now() - START_TIME_; }

  // Real q5's frameRate(hz) also RETARGETS the loop's cadence when `hz` is
  // given — moshion's loop is a fixed rAF cadence with no retargeting
  // mechanism, and building one is a main-loop change out of this task's
  // scope (flagged to team-lead, not built). The read path real lesson code
  // actually uses — "frameRate() returns the actual fps" (5.1.23) — is real.
  function frameRate() { return FPS_; }

  // ---- frame timers -------------------------------------------------------
  // every(frames, fn) calls fn every `frames` frames; after(frames, fn) calls
  // it once, `frames` frames from now. Both count FRAMES, not seconds, so they
  // pause with noLoop() and stay in step with frameCount: every(60, fn) made
  // in setup() fires on the same frames as `if (frameCount % 60 === 0)`.
  // They run each frame after update() and before the physics step, so a
  // sprite a timer spawns is in that frame's physics. Each returns a handle
  // whose stop() cancels it. A timer never fires in the frame that made it.
  let TIMERS_ = [];
  function _timer(name, frames, fn, repeat) {
    if (typeof frames !== 'number' || !(frames >= 1)) {
      throw new TypeError(`${name}(frames, fn): frames must be a number, 1 or more (got ${String(frames)})`);
    }
    if (typeof fn !== 'function') throw new TypeError(`${name}(frames, fn): fn must be a function`);
    const n = Math.floor(frames);
    const t = {
      _due: FRAME_ + n, _every: repeat ? n : 0, _fn: fn, _on: true,
      get active() { return t._on; },
      stop() { t._on = false; },
    };
    TIMERS_.push(t);
    return t;
  }
  function every(frames, fn) { return _timer('every', frames, fn, true); }
  function after(frames, fn) { return _timer('after', frames, fn, false); }
  function _runTimers() {
    if (!TIMERS_.length) return;
    for (const t of TIMERS_.slice()) { // a timer may start another
      if (!t._on || FRAME_ < t._due) continue;
      if (t._every) t._due += t._every; else t._on = false;
      t._fn();
    }
    TIMERS_ = TIMERS_.filter((t) => t._on);
  }

  // ---- millisecond timers -------------------------------------------------
  // syncTimer(fn, ms, repeat?) and asyncTimer(fn, ms, repeat?) call fn every
  // `ms` milliseconds (repeat defaults to true, as a timer is for something that
  // keeps happening; repeat = false calls it once) and return the same handle
  // as every()/after(): { active, stop() }.
  //   syncTimer  runs inside the game loop, at the same spot as every()/after()
  //              (after update(), before physics), on a GAME clock: it only
  //              moves while frames run, so it pauses with noLoop() and a
  //              hidden tab, and a slow frame counts for at most 50 ms (the
  //              physics step's own cap). It fires at most once per frame, so
  //              it cannot be finer than a frame (~16 ms), and never in the
  //              frame that made it.
  //   asyncTimer is the browser's setTimeout/setInterval on the REAL clock:
  //              it fires between frames, keeps going through noLoop(), and a
  //              hidden tab slows it. A function that throws reports the
  //              student's own line, as any callback does.
  let GAME_MS_ = 0;      // advanced in loop() by the capped step, so it follows the frames
  let MS_TIMERS_ = [];
  function _msArgs(name, fn, ms, repeat) {
    if (typeof fn === 'number' && typeof ms === 'function') {
      throw new TypeError(`${name}(fn, ms): the function comes first, then the milliseconds`);
    }
    if (typeof fn !== 'function') throw new TypeError(`${name}(fn, ms): fn must be a function`);
    if (typeof ms !== 'number' || !(ms >= 0)) {
      throw new TypeError(`${name}(fn, ms): ms must be a number, 0 or more (got ${String(ms)})`);
    }
    if (repeat !== undefined && typeof repeat !== 'boolean') {
      throw new TypeError(`${name}(fn, ms, repeat): repeat must be true or false (got ${String(repeat)})`);
    }
  }
  function syncTimer(fn, ms, repeat = true) {
    _msArgs('syncTimer', fn, ms, repeat);
    const t = {
      _due: GAME_MS_ + ms, _every: ms, _repeat: repeat, _fn: fn, _on: true, _born: FRAME_,
      get active() { return t._on; },
      stop() { t._on = false; },
    };
    MS_TIMERS_.push(t);
    return t;
  }
  function _runMsTimers() {
    if (!MS_TIMERS_.length) return;
    for (const t of MS_TIMERS_.slice()) { // a timer may start another
      if (!t._on || t._born === FRAME_ || GAME_MS_ < t._due) continue;
      if (t._repeat) {
        t._due += t._every;
        if (t._due <= GAME_MS_) t._due = GAME_MS_ + t._every; // far behind: skip, do not burst
      } else t._on = false;
      t._fn();
    }
    MS_TIMERS_ = MS_TIMERS_.filter((t) => t._on);
  }
  function asyncTimer(fn, ms, repeat = true) {
    _msArgs('asyncTimer', fn, ms, repeat);
    let id = null;
    const t = {
      _on: true,
      get active() { return t._on; },
      stop() {
        if (!t._on) return;
        t._on = false;
        if (repeat) clearInterval(id); else clearTimeout(id);
      },
    };
    const run = () => {
      if (!t._on) return;
      if (!repeat) t._on = false;
      fn();
    };
    id = repeat ? setInterval(run, ms) : setTimeout(run, ms);
    return t;
  }

  // p5's nf(num, left, right) — zero-pad the integer part to `left` digits,
  // fix the decimal part to `right` digits. Not in the brief's table; found
  // missing only once random/etc. unblocked 6.6.20's later `js live` blocks.
  function nf(num, left, right) {
    const neg = num < 0;
    const abs = Math.abs(num);
    const str = right !== undefined ? abs.toFixed(right) : String(abs);
    let [intPart, decPart] = str.split('.');
    if (left !== undefined) { while (intPart.length < left) intPart = '0' + intPart; }
    const out = decPart !== undefined ? intPart + '.' + decPart : intPart;
    return (neg ? '-' : '') + out;
  }

  // ---- vector (6.5.x) -----------------------------------------------------

  // p5.Vector-shaped: methods mutate in place and return `this` for chaining,
  // matching real p5.js semantics. createVector() is a fresh instance, not
  // tied to a sprite: assigning it to sprite.vel/pos COPIES its x and y into
  // the live, physics-backed vector (see _vecParts and liveVec), which carries
  // these same methods.
  // createVector()'s vectors: the same maths (VEC_MATH_) and the same checks
  // as a sprite's live pos/vel, on a plain {x, y} that belongs to nobody.
  class Vector {
    constructor(x, y) { this.x = _vNum(x, 'createVector()', 'createVector(3, 4)'); this.y = _vNum(y, 'createVector()', 'createVector(3, 4)'); }
    copy() { return new Vector(this.x, this.y); }
    mag() { return Math.hypot(this.x, this.y); }
    dist(o) { return _vDist(this, o, 'v.dist()'); }
  }
  for (const k of Object.keys(VEC_MATH_)) {
    Object.defineProperty(Vector.prototype, k, {
      value: function (a, b) { [this.x, this.y] = VEC_MATH_[k](this, a, b, `v.${k}()`); return this; },
      writable: true, configurable: true,
    });
  }
  function createVector(x, y) { return new Vector(x, y); }

  // ---- async loading (6.5.x) -----------------------------------------------

  // Real q5 returns a plain object SYNCHRONOUSLY (empty at return time), then
  // Object.assign's the fetched JSON's top-level keys onto that same object
  // when the promise resolves — and the object is thenable, so `await
  // loadJSON(url)` also works. 6.5.14 (the only lesson that touches this
  // global) teaches the callback form only — "you cannot write `let data =
  // loadJSON(...)` and use the return value" — never q5's preload/`_loaders`
  // pattern (loadJSON called in setup(), used unconditionally in draw()
  // because the framework awaited it first). moSHion's version of that gate
  // is preload() (see start()): called there, the game waits for the file and
  // the object is filled in by setup(). Anywhere else, the callback form.
  function loadJSON(path, callback) {
    const result = {};
    const req = typeof fetch === 'function' ? fetch(path).then((r) => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }) : Promise.resolve({});
    let fileOk = false;
    let parsed = {};
    // The promise settles with the parsed JSON, NOT with `result`: `result`
    // is thenable (its then is this promise's), and a promise settled with a
    // thenable adopts it, so returning `result` here made the promise wait on
    // itself for ever. `await loadJSON(url)` never finished until 2026-11-17,
    // and preload() waits on this same promise.
    const promise = req
      .then((data) => {
        fileOk = true;
        parsed = data;
        Object.assign(result, data);
        if (typeof callback === 'function') callback(result);
        return parsed;
      })
      .catch((e) => {
        // A wrong name used to give an empty object and nothing on screen.
        // (An error thrown by the sketch's own callback stays silent here, as
        // it always has: it is not the file's fault.)
        if (!fileOk) {
          console.warn("loadJSON('" + path + "') could not load: " + (e && e.message ? e.message : String(e)) +
            '. Check the name and the path, and that the file is JSON.');
        }
        return parsed;
      });
    _joinPreload_(path, promise);
    result.then = promise.then.bind(promise);
    result.catch = promise.catch.bind(promise);
    return result;
  }

  // ---- sound --------------------------------------------------------------
  //
  // moSHion's own design: the reference API ships no sound surface at all, so there is
  // nothing to port and nothing to be faithful to.
  //
  // Built on the Web Audio API. The first version used HTMLAudioElement,
  // which is simpler and got play/loop/volume right, but three things it
  // cannot do are exactly the things a game wants: position a sound in the
  // stereo field, fade one in or out, and hold many short clips in one file.
  //
  // Three facts about Web Audio that shape everything below:
  //
  // 1. The context starts SUSPENDED. Browsers will not make noise until the
  //    user has interacted with the page, so the context has to be resumed
  //    from inside a real input event. We hook that once, globally, on the
  //    first key or click — a sketch never has to think about it.
  // 2. Sound has to be fetched and DECODED before it can play. That is async
  //    and takes a moment. A play() before the buffer is ready is a silent
  //    no-op, not an error and not a queued sound: a sound effect arriving
  //    300ms late is worse than one that never arrives.
  // 3. A BufferSource is single-use. Every play() builds a new one. That is
  //    the intended design, not waste — it is also what makes overlapping
  //    shots free, where the old element-based version had to clone a DOM
  //    node per voice.

  let AUDIO_CTX_ = null;
  let MASTER_GAIN_ = null;
  let MASTER_VOLUME_ = 1;
  const SOUNDS_ = [];

  function _audioCtx() {
    if (AUDIO_CTX_) return AUDIO_CTX_;
    const Ctor = typeof AudioContext !== 'undefined'
      ? AudioContext
      : (typeof webkitAudioContext !== 'undefined' ? webkitAudioContext : null);
    if (!Ctor) return null; // no Web Audio at all: every sound becomes a no-op
    AUDIO_CTX_ = new Ctor();
    MASTER_GAIN_ = AUDIO_CTX_.createGain();
    MASTER_GAIN_.gain.value = MASTER_VOLUME_;
    MASTER_GAIN_.connect(AUDIO_CTX_.destination);
    return AUDIO_CTX_;
  }

  // Browsers only honour resume() from inside a user-gesture handler, so this
  // is wired to the same keydown/mousedown the input system already listens
  // for (see _unlockAudio() calls in start()). Cheap and idempotent.
  function _unlockAudio() {
    const ctx = AUDIO_CTX_;
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }
  // True from the player's first key, click or tap. Until then the browser
  // keeps sound off, and play() skips (see play()).
  let GESTURE_SEEN_ = false;
  function _gestureUnlock() {
    GESTURE_SEEN_ = true;
    _unlockAudio();
  }

  class Sound {
    constructor(url, opts) {
      this.url = url;
      this._volume = 1;
      this._rate = 1;
      this._pan = 0;
      this._buffer = null;
      this._voices = [];      // live BufferSources
      this._loopVoice = null; // the single looping one, if any
      this.blocked = false;
      this.error = null;

      // Audio sprites: one file, many clips, each [startSeconds, endSeconds].
      // Downloading one 40KB file beats twelve 4KB ones, and the clips stay
      // sample-accurate because they are offsets into a decoded buffer.
      this.clips = (opts && opts.clips) || null;

      SOUNDS_.push(this);
      this.ready = this._load();
    }

    async _load() {
      const ctx = _audioCtx();
      if (!ctx || typeof fetch !== 'function') return null;
      try {
        // A saved sound is a data: URI under `sound:<name>`; with none, a
        // built-in name is its file in assets/; a path or a pasted data: URI
        // passes through untouched.
        const res = await fetch(_savedSoundSrc(this.url) || _builtInSoundSrc(this.url) || this.url);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const bytes = await res.arrayBuffer();
        this._buffer = await ctx.decodeAudioData(bytes);
        return this._buffer;
      } catch (e) {
        // A missing or unplayable file must not take the sketch down; the
        // sound just never makes noise. `error` is there for a sketch that
        // wants to say so -- and the console says why, once per file: a wrong
        // name, a saved name typed with `.mp3`, or a file on another website
        // used to fail with nothing on screen at all.
        this.error = e && e.message ? e.message : String(e);
        _warnSoundOnce('load:' + this.url, _soundLoadAdvice(this.url, this.error));
        return null;
      }
    }

    get loaded() { return this._buffer !== null; }
    get duration() { return this._buffer ? this._buffer.duration : 0; }

    // Builds source -> panner -> gain -> master for one voice. Each voice has
    // its own gain and panner so a fade or a pan on one shot cannot disturb
    // another that is already sounding.
    _voice() {
      const ctx = _audioCtx();
      if (!ctx || !this._buffer) return null;
      const src = ctx.createBufferSource();
      src.buffer = this._buffer;
      src.playbackRate.value = this._rate;

      const gain = ctx.createGain();
      gain.gain.value = this._volume;

      let head = src;
      // createStereoPanner is missing on older Safari. Panning is a nicety;
      // losing it must not cost the sound itself.
      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.value = this._pan;
        head.connect(panner);
        head = panner;
        src.__panner = panner;
      }
      head.connect(gain);
      gain.connect(MASTER_GAIN_);
      src.__gain = gain;
      return src;
    }

    // Returns a {offset, duration} for a named clip, or the string 'unknown'
    // when this sound HAS clips but not that one. Callers treat 'unknown' as
    // "play nothing": falling through to the whole file would blast the
    // entire sprite sheet — every sound at once — because a name was
    // mistyped. Silence is the debuggable failure.
    _clip(name) {
      if (!name) return null;
      const c = this.clips && this.clips[name];
      if (!c) return this.clips ? 'unknown' : null;
      const start = Number(c[0]) || 0;
      const end = Number(c[1]);
      return { offset: start, duration: Number.isFinite(end) ? Math.max(0, end - start) : undefined };
    }

    /**
     * play() or play('clipName'). A fresh voice every time, so rapid repeats
     * overlap. Returns the voice, or null if the sound is not loaded yet.
     */
    play(clipName) {
      // Loaded, but the browser still has sound off because the player has
      // not clicked or pressed a key yet. Started now, the voice would sit in
      // the suspended context and sound at the first click, late: a jump
      // chime from setup() going off when the player first presses a key.
      // Skipped instead, and said once (owner's decision 2026-11-17). Only
      // before the FIRST gesture: after it, resume() is on its way and a
      // play() in that instant sounds a few ms late, which is fine.
      // After pausing a clip, play() with no name carries on with that clip.
      if (clipName === undefined && this._pausedAt) clipName = this._pausedAt.clip;
      if (this._buffer && AUDIO_CTX_ && AUDIO_CTX_.state === 'suspended' && !GESTURE_SEEN_) {
        _warnSoundOnce('locked:' + this.url, `${_soundLabel(this.url)}.play() did nothing: sound turns on after the first click or key press. ` +
          'Play it on an event (a key press, a hit) instead of in setup(), or use .loop() for music, which starts at the first click.');
        return null;
      }
      const src = this._voice();
      if (!src) {
        // Still a no-op (a chime arriving late is worse than none), but said
        // once: play() in setup() is the usual way a sound "never works".
        // A sound that failed to load has already said why.
        if (this._buffer === null && this.error === null && _audioCtx()) {
          _warnSoundOnce('early:' + this.url, `${_soundLabel(this.url)}.play() did nothing: the sound has not finished loading yet. ` +
            'Play it on an event (a key press, a hit) instead of in setup(), or use .loop() for music, which starts once it has loaded.');
        }
        return null;
      }
      _unlockAudio();
      const clip = this._clip(clipName);
      if (clip === 'unknown') return null;
      src.loop = false;
      // After pause(), play() carries on from where it stopped (to the end
      // of the sound or clip, once). A different clip name starts afresh.
      const from = this._resumeFrom(clipName, clip);
      const start = from !== null ? from : clip ? clip.offset : 0;
      const end = clip && clip.duration !== undefined ? clip.offset + clip.duration : this._buffer.duration;
      try {
        if (clip || from !== null) src.start(0, start, Math.max(0, end - start));
        else src.start(0);
      } catch {
        this.blocked = true;
        return null;
      }
      this._anchor(src, start, clip ? clip.offset : 0, end, false, clipName);
      this._voices.push(src);
      src.onended = () => {
        const i = this._voices.indexOf(src);
        if (i >= 0) this._voices.splice(i, 1);
      };
      return src;
    }

    /**
     * One looping voice, not a new one per call — a sketch calling loop()
     * from draw() calls it 60 times a second and must not stack 60 copies.
     */
    loop(clipName) {
      if (this._loopVoice) return this._loopVoice;
      if (clipName === undefined && this._pausedAt) clipName = this._pausedAt.clip;
      const src = this._voice();
      if (!src) {
        // The overwhelmingly common line is `music.loop()` in setup(), which
        // ALWAYS runs before the fetch+decode has finished — so the naive
        // version left the music silent for the entire session and gave the
        // author nothing to look at. Remember the intent and start it when
        // the buffer lands.
        //
        // play() deliberately does NOT do this. A looping track starting a
        // beat late is correct; a coin chime arriving 300ms after the coin
        // is worse than no chime, so one-shots stay no-ops.
        // loop() again after a pause() that came before the file landed:
        // the student wants the music after all.
        if (this._buffer === null && !this._pausedAt) this._paused = false;
        if (!this._pendingLoop && this._buffer === null) {
          this._pendingLoop = true;
          this.ready.then(() => {
            this._pendingLoop = false;
            if (this._buffer && !this._loopVoice && !this._paused) this.loop(clipName);
          });
        }
        return null;
      }
      _unlockAudio();
      const clip = this._clip(clipName);
      if (clip === 'unknown') return null;
      src.loop = true;
      if (clip) {
        src.loopStart = clip.offset;
        src.loopEnd = clip.offset + (clip.duration || 0);
      }
      // After pause(), loop() carries on from where it stopped.
      const from = this._resumeFrom(clipName, clip);
      const start = from !== null ? from : clip ? clip.offset : 0;
      try {
        if (clip || from !== null) src.start(0, start, undefined);
        else src.start(0);
      } catch {
        this.blocked = true;
        return null;
      }
      const loopEnd = clip && clip.duration !== undefined ? clip.offset + clip.duration : this._buffer.duration;
      this._anchor(src, start, clip ? clip.offset : 0, loopEnd, true, clipName);
      this._loopVoice = src;
      src.onended = () => { if (this._loopVoice === src) this._loopVoice = null; };
      return src;
    }

    // Web Audio cannot pause a BufferSource: a stopped one cannot be
    // restarted. So pause() remembers WHERE the sound was and stops it, and
    // the next play() or loop() starts a new source at that point.
    // The position is worked out from the audio clock, never counted in
    // frames: every voice keeps an anchor (where in the file it was, and the
    // audio time then), and changing `rate` moves the anchor to "now", so a
    // speed change mid-play cannot make the resume point drift.
    // The voice remembered is the loop if there is one, else the newest
    // one-shot still sounding (music started with play()); every other voice
    // just stops, since a short effect has nothing worth carrying on.
    // Pausing twice keeps the first position; stop() forgets it.
    pause() {
      const ctx = _audioCtx();
      const live = this._loopVoice || this._voices[this._voices.length - 1] || null;
      if (live && ctx && live.__anchor) {
        const pos = this._position(live, ctx.currentTime);
        if (pos !== null) this._pausedAt = { pos, clip: live.__anchor.clip };
      }
      if (this._pausedAt || this._pendingLoop) this._paused = true;
      this._stopVoices();
    }

    get paused() { return !!this._paused; }

    stop() {
      this._paused = false;
      this._pausedAt = null;
      this._stopVoices();
    }

    _stopVoices() {
      for (const v of this._voices.slice()) { try { v.stop(); } catch { /* already ended */ } }
      this._voices = [];
      if (this._loopVoice) { try { this._loopVoice.stop(); } catch { /* already ended */ } }
      this._loopVoice = null;
    }

    // Where a paused sound picks up, or null to start from the beginning.
    // Used once: the pause is over either way. A different clip than the
    // one paused starts afresh.
    _resumeFrom(clipName, clip) {
      const at = this._pausedAt;
      this._paused = false;
      this._pausedAt = null;
      if (!at) return null;
      if (clipName !== at.clip) return null;
      const lo = clip ? clip.offset : 0;
      const hi = clip && clip.duration !== undefined ? clip.offset + clip.duration : this._buffer.duration;
      return at.pos >= lo && at.pos < hi ? at.pos : null;
    }

    _anchor(src, from, lo, hi, looping, clip) {
      const ctx = _audioCtx();
      src.__anchor = { from, at: ctx ? ctx.currentTime : 0, lo, hi, looping, clip };
    }

    // Seconds into the file this voice is playing now, or null once a
    // one-shot has finished.
    _position(src, now) {
      const a = src.__anchor;
      let pos = a.from + Math.max(0, now - a.at) * this._rate;
      if (a.looping) {
        const len = a.hi - a.lo;
        if (len > 0 && pos >= a.hi) pos = a.lo + ((pos - a.lo) % len);
      } else if (pos >= a.hi) {
        return null;
      }
      return pos;
    }

    get playing() { return this._voices.length > 0 || this._loopVoice !== null; }

    get volume() { return this._volume; }
    set volume(v) {
      this._volume = Math.max(0, Math.min(1, Number(v) || 0));
      for (const s of this._allVoices()) if (s.__gain) s.__gain.gain.value = this._volume;
    }

    /** -1 hard left, 0 centre, 1 hard right. */
    get pan() { return this._pan; }
    set pan(v) {
      this._pan = Math.max(-1, Math.min(1, Number(v) || 0));
      for (const s of this._allVoices()) if (s.__panner) s.__panner.pan.value = this._pan;
    }

    /** Playback speed. Also shifts pitch — cheap variety from one effect. */
    get rate() { return this._rate; }
    set rate(v) {
      // Re-anchor first, at the old speed, so pause() still knows the place.
      const ctx = _audioCtx();
      if (ctx) {
        for (const s of this._allVoices()) {
          if (!s.__anchor) continue;
          const pos = this._position(s, ctx.currentTime);
          if (pos !== null) { s.__anchor.from = pos; s.__anchor.at = ctx.currentTime; }
        }
      }
      this._rate = Number(v) || 1;
      for (const s of this._allVoices()) s.playbackRate.value = this._rate;
    }

    /**
     * Ramp to a target volume over `seconds`. Fading to 0 stops the voices
     * when it lands, otherwise a silent source keeps running forever.
     *
     * cancelScheduledValues + setValueAtTime(current) first: without that,
     * a second fade starting mid-ramp jumps to wherever the first one was
     * scheduled instead of continuing from what you can actually hear.
     */
    fade(to, seconds) {
      const ctx = _audioCtx();
      const target = Math.max(0, Math.min(1, Number(to) || 0));
      const secs = Math.max(0, Number(seconds) === 0 ? 0 : Number(seconds) || 0.5);
      if (!ctx) { this.volume = target; return this; }
      const now = ctx.currentTime;
      for (const s of this._allVoices()) {
        if (!s.__gain) continue;
        const g = s.__gain.gain;
        g.cancelScheduledValues(now);
        g.setValueAtTime(g.value, now);
        g.linearRampToValueAtTime(target, now + secs);
      }
      this._volume = target;
      if (target === 0) {
        const stopAt = secs * 1000;
        setTimeout(() => { if (this._volume === 0) this.stop(); }, stopAt);
      }
      return this;
    }

    _allVoices() {
      return this._loopVoice ? this._voices.concat([this._loopVoice]) : this._voices;
    }
  }

  function loadSound(url, opts) {
    const s = new Sound(url, opts);
    _joinPreload_(url, s.ready);
    return s;
  }

  // What a failed loadSound() says in the console, in plain words. Once per
  // file (and once per too-early play), since the calls are often in draw().
  const WARNED_SOUNDS_ = new Set();
  function _warnSoundOnce(key, msg) {
    if (WARNED_SOUNDS_.has(key)) return;
    WARNED_SOUNDS_.add(key);
    console.warn(msg);
  }
  function _soundLabel(url) { return "loadSound('" + String(url) + "')"; }
  function _savedSoundNames() {
    const out = [];
    const keys = _storeKeys();
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (typeof k === 'string' && k.slice(0, SOUND_PREFIX_.length) === SOUND_PREFIX_) out.push(k.slice(SOUND_PREFIX_.length));
    }
    return out.sort();
  }
  function _soundLoadAdvice(url, err) {
    const u = String(url);
    const names = _savedSoundNames();
    const fileName = /^([A-Za-z][A-Za-z0-9_]*)\.(mp3|wav|ogg)$/i.exec(u);
    if (fileName && names.indexOf(fileName[1]) !== -1) {
      return _soundLabel(u) + ": a saved sound is loaded by its name, without the ." + fileName[2] +
        ". Write loadSound('" + fileName[1] + "').";
    }
    // A built-in name typed with its .wav: say the name alone works.
    if (fileName && fileName[2].toLowerCase() === 'wav' && BUILTIN_SOUNDS_.indexOf(fileName[1]) !== -1) {
      return _soundLabel(u) + ": a built-in sound is loaded by its name, without the ." + fileName[2] +
        ". Write loadSound('" + fileName[1] + "').";
    }
    if (/^[A-Za-z][A-Za-z0-9_]*$/.test(u) && BUILTIN_SOUNDS_.indexOf(u) === -1) {
      const low = u.toLowerCase();
      const close = function (n) {
        const l = n.toLowerCase();
        return l === low || l.indexOf(low) !== -1 || low.indexOf(l) !== -1;
      };
      const near = names.filter(close).concat(BUILTIN_SOUNDS_.filter(function (n) {
        return close(n) && names.indexOf(n) === -1;
      }));
      return _soundLabel(u) + ": there is no saved or built-in sound called '" + u + "'. " +
        (near.length ? 'Did you mean ' + near.map(function (n) { return "'" + n + "'"; }).join(' or ') + '? The name must match exactly, capitals too.'
          : (names.length ? 'Your saved sounds are: ' + names.join(', ') + '. ' : '') +
            'The built-in sounds are: ' + BUILTIN_SOUNDS_.join(', ') + '. To use your own, make or import one in the Sounds tab and load it by the name you saved it under.');
    }
    let other = false;
    try { other = /^https?:/i.test(u) && new URL(u).host !== location.host; } catch (e) { /* not a URL */ }
    if (other) {
      return _soundLabel(u) + ': sounds from other websites are blocked here. Download the file, import it in the ' +
        "Sounds tab, and load it by its name: loadSound('name').";
    }
    return _soundLabel(u) + ' could not load that file (' + err + '). Check the path, or import the file in the Sounds tab and load it by its name.';
  }

  // Scales every sound at once without disturbing their individual volumes —
  // a mute button, or ducking under a cutscene. One gain node at the end of
  // the graph, so it costs nothing per voice.
  function masterVolume(v) {
    if (v === undefined) return MASTER_VOLUME_;
    MASTER_VOLUME_ = Math.max(0, Math.min(1, Number(v) || 0));
    if (MASTER_GAIN_) MASTER_GAIN_.gain.value = MASTER_VOLUME_;
    return MASTER_VOLUME_;
  }

  // ---- persistence ------------------------------------------------------

  // The preview iframe is sandboxed WITHOUT allow-same-origin so student code
  // cannot reach /api/* with the viewer's session cookie. That gives it an
  // opaque origin, where even READING window.localStorage throws SecurityError
  // -- which killed the sketch outright at the first storeItem(). Measured
  // 2026-08-25: black canvas and 'Error: Script error.' for every one of the
  // 42 lesson files that save anything, i.e. the whole of unit 6.5.
  //
  // So: real localStorage when it is genuinely reachable, and otherwise the map
  // the host page hydrated into window.__moshionStorage before this script ran,
  // with each change posted up for the host to persist on its own origin. See
  // lib/moshion-storage.ts and the boot block in runner.html.
  let LS_CACHE_;
  function _ls() {
    if (LS_CACHE_ === undefined) {
      // Probe by USE. Chrome throws on the property access itself, so a
      // truthiness check on window.localStorage is not a test of anything.
      try { window.localStorage.getItem('__moshion_probe'); LS_CACHE_ = window.localStorage; }
      catch (e) { LS_CACHE_ = null; }
    }
    return LS_CACHE_;
  }
  function _bridge() {
    if (!window.__moshionStorage) window.__moshionStorage = {};
    return window.__moshionStorage;
  }
  function _postStore(msg) {
    msg.source = 'preview-storage';
    try { window.parent.postMessage(msg, '*'); } catch (e) { /* no host */ }
  }

  function storeItem(name, val) {
    const raw = JSON.stringify(val);
    const ls = _ls();
    if (ls) { ls.setItem(name, raw); return; }
    _bridge()[name] = raw;
    _postStore({ op: 'set', key: String(name), value: raw });
  }
  function _storedItem(name) {
    const ls = _ls();
    const store = ls ? null : _bridge();
    return ls ? ls.getItem(name)
      : (Object.prototype.hasOwnProperty.call(store, name) ? store[name] : null);
  }
  function getItem(name) {
    const raw = _storedItem(name);
    if (raw === null || raw === undefined) return null;
    try { return JSON.parse(raw); } catch (e) { return raw; }
  }
  function removeItem(name) {
    const ls = _ls();
    if (ls) { ls.removeItem(name); return; }
    delete _bridge()[name];
    _postStore({ op: 'remove', key: String(name) });
  }
  // clearStorage() erases what sketches saved with storeItem, and only that:
  // saved pictures, sounds and fonts (and their editor data) are the
  // student's art, kept under these prefixes, and a Reset button in one game
  // must never wipe them. The host's own store is told the same ('clear'
  // keeps these prefixes there too).
  const LIBRARY_PREFIXES_ = ['texture:', 'texmeta:', 'sound:', 'sndmeta:', 'font:', 'fontmeta:'];
  const _isLibraryKey = (k) => LIBRARY_PREFIXES_.some((p) => k.startsWith(p));
  function clearStorage() {
    const ls = _ls();
    if (ls) {
      const keys = [];
      for (let i = 0; i < ls.length; i++) keys.push(ls.key(i));
      for (const k of keys) if (!_isLibraryKey(k)) ls.removeItem(k);
      return;
    }
    const store = _bridge();
    for (const k of Object.keys(store)) if (!_isLibraryKey(k)) delete store[k];
    _postStore({ op: 'clear', keep: LIBRARY_PREFIXES_ });
  }

  // ---- main loop --------------------------------------------------------

  let _loopRunning = true;

  function noLoop() { _loopRunning = false; }

  // ---- preload() ------------------------------------------------------
  //
  // An optional fifth hook, run once BEFORE setup(). The loaders it calls
  // (loadSound, loadJSON, loadImage) hand their object back at once, as
  // always, and the game waits until every one has settled: loaded or failed.
  // Owner's decisions, 2026-11-17 (docs/LOAD-SPEC.md):
  //   - no time limit: setup() runs the moment the last file settles, a tenth
  //     of a second or a minute on a slow line;
  //   - a failed file never stops the game (its loader says why, once);
  //   - progress, not a clock: if NO file settles for 10 s, the note names the
  //     file it is waiting for and offers Start anyway. Waiting stays the
  //     default; the file keeps loading after the button;
  //   - a fixed note, "Loading... 2 of 3 files", shown only past 300 ms.
  // A sketch without preload() never reaches any of this: start() calls
  // _beginGame() on the same tick, exactly as before.
  const PRELOAD_NOTE_MS_ = 300;
  const PRELOAD_STALL_MS_ = 10000;

  function _preloadNote() {
    const el = document.createElement('div');
    el.setAttribute('role', 'status');
    el.setAttribute('data-moshion-preload', '');
    el.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:90;' +
      'padding:10px 16px;border-radius:8px;border:1px solid rgba(255,255,255,0.18);background:rgba(20,20,28,0.9);color:#f0f0f0;' +
      'font:14px/1.4 system-ui,sans-serif;text-align:center;max-width:80vw;';
    const msg = document.createElement('div');
    el.appendChild(msg);
    return { el: el, msg: msg };
  }

  function _waitForPreload(pending) {
    return new Promise((resolve) => {
      const total = pending.length;
      const done = new Array(total).fill(false);
      let count = 0;
      let finished = false;
      let note = null;
      let stallTimer = null;
      let button = null;

      const firstWaiting = () => { for (let i = 0; i < total; i++) if (!done[i]) return pending[i].label; return ''; };
      const render = () => {
        if (!note) return;
        note.msg.textContent = 'Loading... ' + count + ' of ' + total + (total === 1 ? ' file' : ' files');
        if (button) {
          note.msg.textContent = 'Still waiting for ' + firstWaiting();
          if (!button.parentNode) note.el.appendChild(button);
        }
      };
      const showNote = () => {
        if (finished || note || !document.body) return;
        note = _preloadNote();
        render();
        document.body.appendChild(note.el);
      };
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(noteTimer);
        clearTimeout(stallTimer);
        if (note && note.el.parentNode) note.el.parentNode.removeChild(note.el);
        resolve();
      };
      const onStall = () => {
        if (finished) return;
        const name = firstWaiting();
        console.warn(name + ' has not finished after 10 seconds. If the name is right, the file may be very large. ' +
          'The game is still waiting for it; press Start anyway to play without it.');
        button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'Start anyway';
        button.style.cssText = 'display:block;margin:8px auto 0;padding:6px 14px;border:0;border-radius:6px;' +
          'background:#f0f0f0;color:#14141c;font:inherit;cursor:pointer;';
        button.addEventListener('click', finish);
        showNote();
        render();
      };
      // Restarted every time ANY file settles: a big file on a slow line is
      // not a stall while the files around it keep finishing.
      const armStall = () => { clearTimeout(stallTimer); stallTimer = setTimeout(onStall, PRELOAD_STALL_MS_); };
      const noteTimer = setTimeout(showNote, PRELOAD_NOTE_MS_);

      if (total === 0) { finish(); return; }
      armStall();
      pending.forEach((p, i) => {
        Promise.resolve(p.promise).catch(() => {}).then(() => {
          if (done[i]) return;
          done[i] = true;
          count++;
          if (count === total) { finish(); return; }
          if (!button) armStall();
          render();
        });
      });
    });
  }

  function start() {
    const preloadFn = typeof window.preload === 'function' ? window.preload : null;
    if (!preloadFn) { _beginGame(); return; }
    LOAD_PENDING_ = [];
    let pending;
    try {
      // An error in here (a typo, a missing variable) is thrown from start()
      // the same way one in setup() is, and the game does not start.
      preloadFn.call(global);
    } finally {
      pending = LOAD_PENDING_;
      LOAD_PENDING_ = null;
    }
    // An error in setup() here becomes this promise's rejection, which the
    // runner reports with its stack (its 'unhandledrejection' handler), so it
    // names the student's line. Rethrowing it from a setTimeout instead was
    // tried: thrown from the engine's own script in the sandboxed (opaque
    // origin) frame, the browser hides it as "Script error.".
    _waitForPreload(pending).then(() => { _beginGame(); });
  }

  function _beginGame() {
    const setupFn = window.setup || (() => {});
    const updateFn = window.update || (() => {});
    const drawFn = window.draw || (() => {});
    // Optional fourth lifecycle hook — see the call site in loop() for why a
    // HUD needs one. Resolved here with the other three so the same rule
    // applies: the sketch defines it before start() runs.
    const drawTopFn = window.drawTop || (() => {});

    // Anchored immediately before setup() runs, matching real q5's own
    // `millisStart = performance.now()` placement right before `await
    // $.setup()` (q5-core.js) — not at engine load, not at start()'s top.
    START_TIME_ = performance.now();
    setupFn.call(global);
    if (!CANVAS_) throw new Error('new Canvas(w, h) must be called in setup()');

    // Rising edge: idle (0) or a still-visible negative edge state both
    // become 1 — a fresh keydown always starts a fresh count. Repeated
    // keydown events from OS key-repeat are no-ops (counter already > 0).
    const _pressKey = (n) => { if (!KEYS_[n] || KEYS_[n] < 0) KEYS_[n] = 1; };
    const _releaseKey = (n) => {
      const v = KEYS_[n] || 0;
      KEYS_[n] = _releasedState(v, kb.holdThreshold);
    };
    window.addEventListener('keydown', (e) => {
      // Browsers only honour AudioContext.resume() from inside a real user
      // gesture. Hooking it here means a sketch never has to think about it:
      // the first key or click the player presses unlocks sound for good.
      _gestureUnlock();
      const k = _key(e.key);
      _pressKey(k);
      // ...and the direction name it doubles as, so 'right' and 'd' both answer.
      if (KEY_DIRS_[k]) _pressKey(KEY_DIRS_[k]);
      if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(k)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      const k = _key(e.key);
      _releaseKey(k);
      const dir = KEY_DIRS_[k];
      if (!dir) return;
      // Two keys feed each direction (ArrowRight and 'd' both mean 'right'),
      // so releasing one must NOT release the shared alias while the other is
      // still down. The reference API releases it unconditionally (the reference implementation): hold
      // both, let go of one, and the player stops moving with a key still
      // held. Deliberate divergence — see DECISIONS.md D16.
      const stillHeld = Object.keys(KEY_DIRS_).some(
        (other) => other !== k && KEY_DIRS_[other] === dir && (KEYS_[other] || 0) > 0
      );
      if (!stillHeld) _releaseKey(dir);
    });
    // Canvas-relative pointer position, in sketch pixels. A host is free to
    // display the canvas at a size other than its backing store — runner.html
    // scales it to fit a narrow frame rather than cropping it. Divide the
    // offset by the displayed scale so mouse.x/y stay in sketch pixels; at 1:1
    // (r.width === CANVAS_.width) this is a no-op. Shared by the mouse and
    // touch handlers below so the two can never drift apart.
    let pointerX = null, pointerY, touchId = null;
    const _pointerTo = (clientX, clientY) => {
      pointerX = clientX;
      pointerY = clientY;
      const r = CANVAS_.getBoundingClientRect();
      const dx = clientX - r.left, dy = clientY - r.top;
      MOUSE._onCanvas = dx >= 0 && dx < r.width && dy >= 0 && dy < r.height;
      const x = dx * (r.width ? CANVAS_.width / r.width : 1);
      const y = dy * (r.height ? CANVAS_.height / r.height : 1);
      MOUSE.canvasX = ORIGIN_ === 'math' ? x - W_ / 2 : x;
      MOUSE.canvasY = ORIGIN_ === 'math' ? H_ / 2 - y : y;
      MOUSE._seen = true;
    };
    const _leaveCanvas = () => {
      pointerX = null;
      MOUSE._onCanvas = false;
    };
    // On hybrid devices the first input to press owns the pointer until
    // release. In particular, a window mouseup cannot lift a held finger.
    CANVAS_.addEventListener('mousemove', (e) => {
      if (touchId !== null) return;
      _pointerTo(e.clientX, e.clientY);
      // drag tracking (mouse.drag/dragging/drags/dragged): mark "moved while
      // held" this frame for whichever buttons are currently down —
      // The reference API's onpointermove (the reference implementation). Consumed and cleared
      // once per frame in loop()'s sweep below.
      if (MOUSE._bl > 0) MOUSE._mvl = true;
      if (MOUSE._bc > 0) MOUSE._mvc = true;
      if (MOUSE._br > 0) MOUSE._mvr = true;
    });
    CANVAS_.addEventListener('mouseenter', (e) => {
      if (touchId === null) _pointerTo(e.clientX, e.clientY);
    });
    CANVAS_.addEventListener('mouseleave', () => {
      if (touchId === null) _leaveCanvas();
    });
    // scrollDelta: accumulate; zeroed once per frame in loop()'s sweep,
    // matching the reference API's postDraw reset (the reference implementation).
    CANVAS_.addEventListener('wheel', (e) => {
      MOUSE.scrollDelta.x += e.deltaX;
      MOUSE.scrollDelta.y += e.deltaY;
    });
    CANVAS_.addEventListener('mousedown', (e) => {
      if (touchId !== null) return;
      _gestureUnlock(); // same reason as keydown above
      _pointerTo(e.clientX, e.clientY); // a press need not follow a move
      _pressButton('_c');
      const b = MOUSE_BTN_[(e && e.button) || 0];
      if (b) _pressButton(b);
    });
    // A right-click on the canvas is a game's button, not the browser's.
    // Without this the browser's own menu opened over the sketch on every
    // right-click, so mouse.presses('right') was there but unusable in a
    // game (shCode #127). Only the canvas: the rest of the page keeps its menu.
    CANVAS_.addEventListener('contextmenu', (e) => { if (e && e.preventDefault) e.preventDefault(); });
    const dragSlots = { _bl: ['_dl', '_mvl'], _bc: ['_dc', '_mvc'], _br: ['_dr', '_mvr'] };
    const _releaseButton = (slot) => {
      // A window event can belong to a press outside the canvas. Releasing
      // an idle counter would manufacture a press and release in one frame.
      if (MOUSE[slot] > 0) MOUSE[slot] = _releasedState(MOUSE[slot], mouse.holdThreshold);
      if (!dragSlots[slot]) return; // the any-button counter has no drag
      const [drag, moved] = dragSlots[slot];
      if (MOUSE[drag] > 0) MOUSE[drag] = -1; // drags have no hold threshold
      // A move and release can arrive between frames. Don't start a drag
      // after release or carry that move into another press.
      MOUSE[moved] = false;
    };
    window.addEventListener('mouseup', (e) => {
      if (touchId !== null) return;
      _releaseButton('_c');
      const b = MOUSE_BTN_[(e && e.button) || 0];
      if (b) _releaseButton(b);
    });
    const _clearTouch = (canceled) => {
      touchId = null;
      pointerX = null;
      // A quick tap gets a frame to hit a sprite. A cancellation before
      // that frame, including blur before touchcancel, must not fire a tap.
      if (canceled && MOUSE._bl === 1) MOUSE._c = MOUSE._bl = 0;
      if (MOUSE._bl !== 1) MOUSE._onCanvas = false;
    };
    // A key or button still down when the sketch loses focus (a click on the
    // editor, Alt-Tab) sends its keyup/mouseup to another window, never here,
    // so it stayed "held" for good: kb.pressing('a') true forever, the player
    // sliding, and an if/else-if chain stuck on that branch so no other key
    // seemed to work (shCode issue #78). Losing focus releases everything,
    // through the same release states a real keyup/mouseup gives.
    window.addEventListener('blur', () => {
      if (touchId !== null) _clearTouch(true);
      for (const k in KEYS_) if (KEYS_[k] > 0) _releaseKey(k);
      for (const slot of MOUSE_SLOTS_) _releaseButton(slot);
    });

    // ---- touch ----------------------------------------------------------
    //
    // The engine used to listen for mouse events only, so on a phone every
    // sketch was dead: mouse.x/y stayed at their initial (0, 0) and
    // mouse.presses() never once fired. A single touch drives the same
    // counters as the left mouse button, which is what sketches already read —
    // no new API, and `mouse` keeps its name because that is what the
    // curriculum teaches.
    //
    // Multi-touch is deliberately not mapped. A second finger has no mouse
    // button to be, and every gesture that could stand in for a right-click
    // (two-finger tap, long press) needs a timing state machine that guesses
    // wrong often enough to be worse than not offering it.
    CANVAS_.addEventListener('touchstart', (e) => {
      // Suppress scrolling and synthetic mouse replay even for a second
      // finger. Only the finger that began the press can move or end it.
      e.preventDefault();
      const t = e.changedTouches[0];
      if (!t || touchId !== null || MOUSE_SLOTS_.some(slot => MOUSE[slot] > 0)) return;
      touchId = t.identifier;
      _gestureUnlock(); // same reason as keydown/mousedown above
      // Position BEFORE the press counter, and not optional: a tap carries
      // its position and its press in the same event — there is no hover
      // first — so a sketch reading mouse.x on the frame it sees presses()
      // would otherwise get the previous touch's spot, or (0, 0) on the very
      // first tap of the session.
      _pointerTo(t.clientX, t.clientY);
      _pressButton('_c');
      _pressButton('_bl');
    }, { passive: false });

    CANVAS_.addEventListener('touchmove', (e) => {
      e.preventDefault();
      const t = Array.from(e.changedTouches).find(t => t.identifier === touchId);
      if (!t) return;
      _pointerTo(t.clientX, t.clientY);
      if (MOUSE._bl > 0) MOUSE._mvl = true; // drag tracking, as for the mouse
    }, { passive: false });

    // On window, matching mouseup: a finger that slides off the canvas before
    // it lifts still has to end the press, or the sketch is left holding it
    // forever. Cancellation also releases a press the sketch has seen.
    const _endTouch = (e) => {
      if (touchId === null || Array.from(e.touches).some(t => t.identifier === touchId)) return;
      _clearTouch(e.type === 'touchcancel');
      _releaseButton('_c');
      _releaseButton('_bl');
    };
    window.addEventListener('touchend', _endTouch);
    window.addEventListener('touchcancel', _endTouch);

    // 60 game frames a second, whatever the screen's refresh rate. Every unit
    // in this engine is per FRAME (vel in px/frame, timers, life, the hold
    // threshold, physics' fixed 1/60 s step), and the loop used to run one
    // frame per requestAnimationFrame -- so on a 120 Hz or 144 Hz screen the
    // whole game ran 2x-2.4x fast. A screen tick that comes before the next
    // game frame is due is skipped (the canvas keeps the last picture);
    // `behind` carries the remainder so 144 Hz still averages 60. A 60 Hz
    // screen runs every tick, exactly as before. A slow machine still slows
    // down rather than jumping ahead several frames at once, also as before.
    // The 1 ms of slack absorbs rAF jitter on a 60 Hz screen.
    const FRAME_MS_ = 1000 / FPS;
    let last = performance.now();
    let lastTick = last;
    let behind = FRAME_MS_; // so the very first tick always runs a frame
    // LOW POWER MODE (shCode #193). On a phone or a Chromebook on battery saver the browser throttles requestAnimationFrame to about 30 ticks a
    // second, and one frame per tick made every game run at half speed. The frames are per FRAME, not per tick: when a tick is late, the frames
    // that came due since the last one are run now (at most MAX_CATCH_UP_, so 20 Hz is still whole), and the picture is painted once, for the
    // last of them. It only does so when there is plainly time to spare, so it never makes a slow machine worse:
    //   - the tick came late by a throttle's amount (4 frames or less), not because the tab was hidden for seconds (that runs ONE frame, as before);
    //   - the extra frames fit in 60% of the time the tick gave, by what one frame has been costing (`workMs`, a running average that starts
    //     pessimistic, so the first few ticks are one frame each). A light game catches up fully, a heavier one partly, and a machine that is
    //     genuinely slow still slows down rather than jumping ahead, as it always did.
    // A 60 Hz or 144 Hz screen never has a late tick, so nothing changes for them.
    const MAX_CATCH_UP_ = 3;
    let workMs = FRAME_MS_;
    function loop(now) {
      if (!_loopRunning) return; // noLoop(): fully stop, don't idle-spin rAF
      const tickGap = now - lastTick;
      behind += tickGap;
      lastTick = now;
      if (behind < FRAME_MS_ - 1) { requestAnimationFrame(loop); return; }
      // How many frames this tick owes comes from how LATE the tick itself is, never from `behind`, which always carries one banked frame: an
      // on-time 60 Hz tick (and a 144 Hz one that runs) owes exactly one, as it always did; a tick about 1.75 frames late or more owes two or three.
      const due = Math.min(MAX_CATCH_UP_, Math.max(1, Math.floor((tickGap + FRAME_MS_ / 4) / FRAME_MS_)));
      const affordable = Math.max(1, Math.floor(tickGap * 0.6 / workMs));
      const frames = tickGap <= 4 * FRAME_MS_ ? Math.min(due, affordable) : 1;
      behind = Math.min(behind - frames * FRAME_MS_, FRAME_MS_); // never bank more than one frame
      const dt = (now - last) / 1000 / frames; // seconds per GAME frame
      DELTA_MS_ = dt * 1000;
      last = now;
      const step = Math.min(dt, 0.05);
      if (dt > 0) FPS_ = 1 / dt; // frameRate() reads this — matches real q5's 1000/deltaTime
      const t0 = performance.now();
      for (let i = 0; i < frames && (i === 0 || _loopRunning); i++) runFrame(step, i === frames - 1);
      workMs += ((performance.now() - t0) / frames - workMs) * 0.2;
      requestAnimationFrame(loop);
    }
    // One game frame: update, physics, draw, and (on the last frame of a tick) the picture.
    function runFrame(step, isLast) {
      FRAME_++;
      GAME_MS_ += step * 1000; // syncTimer's clock: moves only while frames run
      // Layout can change under a stationary pointer. Refresh before hit
      // testing, without manufacturing movement or a drag.
      if (pointerX !== null) _pointerTo(pointerX, pointerY);
      _spriteMouseFrameStart(); // sprite.mouse: who a press that just began belongs to

      // text() under textLayer(n) is queued from here until render(): in
      // update() as well as draw() (shCode #123/#126: a game written all in
      // update() set textLayer(10) and its text still sat under every sprite,
      // because only draw() queued). Timers, a sprite's own .update and
      // collision callbacks run in between, so their text() is queued too.
      TEXT_QUEUE_ = [];
      let queuedTexts;
      try {
        updateFn(step);
        // Per-sprite update override (Sprite, SPEC-surface #3): "before
        // physics", matching where the reference API's own allSprites.update() runs
        // relative to physicsUpdate (its pre-draw pass, ~8049-8057) — a sprite's
        // custom update can move it by hand before this frame's physics step
        // sees that position. autoUpdate = false skips a sprite entirely.
        for (const s of ALL_) {
          if (s._dead || !s.autoUpdate) continue;
          if (typeof s.update === 'function') s.update();
        }
        _runTimers(); // every()/after(): after update, before physics
        _runMsTimers(); // syncTimer(): the same spot, on the millisecond clock
        if (TWEENING_.size) _stepTweens(); // sprite.tween(): placed here, so physics sees where it is
        _settleJumps(); // jump counts see this frame's landings before the next jump
        // world.autoStep (World, SPEC-surface #5): false means the sketch
        // calls world.physicsUpdate() itself instead of this automatic step.
        if (AUTO_STEP_) {
          stepPhysics();
          _updateContacts();
          _updateOverlaps();
        }
        drawFn();
      } finally { queuedTexts = TEXT_QUEUE_; TEXT_QUEUE_ = null; }
      // On a catch-up frame that is not the last of its tick nothing would show the picture, so the engine's own painting (the sprites, showGrid)
      // waits for the frame that will be seen. The sketch's own draw() and drawTop() still run every game frame. noLoop() ends a tick early, so a
      // frame after which the loop stopped is always painted.
      const paint = isLast || !_loopRunning;
      if (paint) {
        render(queuedTexts);
        _drawOverlays(); // showGrid()/showMouse(): over the world, under the HUD
      }
      // drawTop(): the HUD hook. render() paints sprites AFTER the sketch's
      // draw(), so anything draw() puts on the canvas with primitives ends up
      // UNDERNEATH every sprite — a score at the top-left vanishes behind
      // whatever wall happens to be there, which is not a bug a beginner can
      // diagnose. drawTop() runs after the world is on the canvas.
      //
      // It also runs in SCREEN space: the camera is off for its duration, so
      // text('SCORE ' + score, 14, 20) means 14px from the canvas's left edge
      // no matter where the camera has scrolled to. The sketch's own camera
      // state is saved and restored around it, so a sketch that drew with the
      // camera off in draw() is not handed a surprise.
      const camWasActive = camera._active;
      camera._active = false;
      drawTopFn();
      camera._active = camWasActive;
      _noteGroupRemovals();

      // Counter sweep AFTER this frame's update/draw ran, not before —
      // keydown/mousedown fire asynchronously between rAF calls, so
      // resetting at the top of the frame wiped a press before user code
      // (kb.presses()/mouse.presses()) ever got to read it. Pre-existing bug,
      // caught while smoke-testing mouse.presses(); fix is this reorder only.
      // Matches the reference API's postDraw sweep (the reference implementation): a
      // negative (just-released) state is visible for exactly one frame
      // then decays to 0; a positive (held) state keeps counting up.
      _spriteMouseFrameEnd(); // sprite.mouse: hovered this frame? (for hovers()/hovered())
      if (pointerX === null) MOUSE._onCanvas = false; // finished a same-frame tap
      for (const k in KEYS_) {
        if (KEYS_[k] < 0) KEYS_[k] = 0;
        else if (KEYS_[k] > 0) KEYS_[k]++;
      }
      // '_c' is the any-button counter; '_bl'/'_bc'/'_br' back mouse.left /
      // .center / .right. All four decay on the same schedule as a key.
      for (const slot of ['_c', '_bl', '_bc', '_br']) {
        if (MOUSE[slot] < 0) MOUSE[slot] = 0;
        else if (MOUSE[slot] > 0) MOUSE[slot]++;
      }
      // drag counters: increment while this button was moved-while-held
      // this frame (flag set by the mousemove handler above), else decay
      // like every other counter here — the reference implementation.
      for (const [dragSlot, moveFlag] of Object.values(dragSlots)) {
        if (MOUSE[moveFlag]) { MOUSE[dragSlot]++; MOUSE[moveFlag] = false; }
        else if (MOUSE[dragSlot] < 0) MOUSE[dragSlot] = 0;
      }
      MOUSE.scrollDelta.x = 0;
      MOUSE.scrollDelta.y = 0;

      // prevPos/prevRotation + life — both Sprite, once per frame, here:
      // AFTER this frame's physics/draw (so "previous frame" means what it
      // says) and BEFORE the dead-sprite sweep right below (so a sprite
      // whose life just hit 0 is removed from ALL_ this same frame).
      for (const s of ALL_) {
        if (s._dead) continue;
        s._prevPos = { x: s.x, y: s.y };
        s._prevRotation = s.rotation;
        // Only counts down once explicitly set — undefined/-1 stay immortal
        // (see the `life` getter comment on Sprite for why).
        if (s._life !== undefined && s._life !== -1) {
          s._life--;
          if (s._life <= 0) s.delete();
        }
      }

      for (let i = ALL_.length - 1; i >= 0; i--) {
        if (ALL_[i]._dead) ALL_.splice(i, 1);
      }
    }
    requestAnimationFrame(loop);
  }

  // expose
  global.Canvas = Canvas;
  global.Sprite = Sprite;
  global.Group = Group;
  global.Tiles = Tiles;
  global.Walls = Walls;
  global.every = every;
  global.after = after;
  global.syncTimer = syncTimer;
  global.asyncTimer = asyncTimer;
  global.HingeJoint = HingeJoint;
  global.DistanceJoint = DistanceJoint;
  global.SliderJoint = SliderJoint;
  global.WheelJoint = WheelJoint;
  global.GrabberJoint = GrabberJoint;
  global.GlueJoint = GlueJoint;
  global.Ani = Ani;
  global.Anis = Anis;
  global.world = world;
  global.camera = camera;
  global.kb = kb;
  global.mouse = mouse;
  global.allSprites = allSprites;
  global.DYNAMIC = DYNAMIC;
  global.STATIC = STATIC;
  global.KINEMATIC = KINEMATIC;
  global.DYN = DYN;
  global.STA = STA;
  global.KIN = KIN;
  Object.defineProperty(global, 'frameCount', { get: () => FRAME_ });
  Object.defineProperty(global, 'deltaTime', { get: () => DELTA_MS_ });
  Object.defineProperty(global, 'width', { get: () => W_ });
  Object.defineProperty(global, 'height', { get: () => H_ });
  Object.defineProperty(global, 'mouseX', { get: () => MOUSE.x });
  Object.defineProperty(global, 'mouseY', { get: () => MOUSE.y });
  global.cos = cos;
  global.sin = sin;
  global.tan = tan;
  global.atan = atan;
  global.angleMode = angleMode;
  global.DEGREES = DEGREES;
  global.RADIANS = RADIANS;
  global.background = background;
  global.text = text;
  global.fill = fill;
  global.textSize = textSize;
  global.textAlign = textAlign;
  global.textStyle = textStyle;
  global.textWeight = textWeight;
  global.textFont = textFont;
  global.textGradient = textGradient;
  global.fontNames = fontNames;
  global._moshionPreloadFonts = _preloadFonts;
  global.textDecoration = textDecoration;
  global.textOutline = textOutline;
  global.textSpacing = textSpacing;
  global.textLeading = textLeading;
  global.textWrap = textWrap;
  global.textLayer = textLayer;
  global.square = square;
  global.CENTER = CENTER;
  global.LEFT = LEFT;
  global.RIGHT = RIGHT;
  global.NORMAL = NORMAL;
  global.BOLD = BOLD;
  global.ITALIC = ITALIC;
  global.BOLDITALIC = BOLDITALIC;
  global.UNDERLINE = UNDERLINE;
  global.STRIKETHROUGH = STRIKETHROUGH;
  global.NONE = NONE;
  global.WORD = WORD;
  global.CHAR = CHAR;
  global.storeItem = storeItem;
  global.getItem = getItem;
  global.removeItem = removeItem;
  global.textureNames = textureNames;
  global.hasTexture = hasTexture;
  global.saveTexture = saveTexture;
  global.deleteTexture = deleteTexture;
  global.clearStorage = clearStorage;
  global.noLoop = noLoop;
  global.start = start;
  global.circle = circle;
  global.ellipse = ellipse;
  global.rect = rect;
  global.line = line;
  global.clear = clear;
  global.filter = filter;
  global.GRAY = GRAY;
  global.INVERT = INVERT;
  global.THRESHOLD = THRESHOLD;
  global.POSTERIZE = POSTERIZE;
  global.BLUR = BLUR;
  global.showGrid = showGrid;
  global.showMouse = showMouse;
  global.stroke = stroke;
  global.noStroke = noStroke;
  global.strokeWeight = strokeWeight;
  global.noFill = noFill;
  global.random = random;
  global.randomSeed = randomSeed;
  global.lerp = lerp;
  global.map = map;
  global.constrain = constrain;
  global.dist = dist;
  global.round = round;
  global.ceil = ceil;
  global.floor = floor;
  global.int = int;
  global.abs = abs;
  global.min = min;
  global.max = max;
  global.sqrt = sqrt;
  global.pow = pow;
  global.atan2 = atan2;
  global.radians = radians;
  global.degrees = degrees;
  global.PI = PI;
  global.TWO_PI = TWO_PI;
  global.HALF_PI = HALF_PI;
  global.millis = millis;
  global.frameRate = frameRate;
  global.nf = nf;
  global.createVector = createVector;
  global.rgba = rgba;
  global.randomColor = randomColor;
  global.Vector = Vector;
  global.loadJSON = loadJSON;
  global.loadSound = loadSound;
  global.loadImage = loadImage;
  global.masterVolume = masterVolume;
  global.Sound = Sound;

  // Auto-boot: if the student sketch defines window.setup (the reference API
  // convention — sketches never call start() themselves), start the engine.
  // The deferred check (setTimeout 0) fires after all synchronous <script>
  // tags in the page have executed, which is when the student sketch has
  // defined window.setup. The immediate check handles the edge case where
  // the engine <script> tag appears after the student sketch.
  let PRELOAD_ONLY_WARNED_ = false;
  function _tryAutoBoot() {
    if (typeof global.setup === 'function' && !global._moshionStarted) {
      global._moshionStarted = true;
      start();
    } else if (typeof global.preload === 'function' && typeof global.setup !== 'function' &&
               !global._moshionStarted && !PRELOAD_ONLY_WARNED_) {
      PRELOAD_ONLY_WARNED_ = true;
      console.warn('preload() is there, but there is no setup() to start the game. Add function setup() { new Canvas(400, 400); }.');
    }
  }
  // Exposed because the sketch does not always arrive before these two
  // checks. runner.html now waits for the host to hand it the save store
  // before injecting, which is well past setTimeout(0) -- without a way to
  // re-check, every sketch came up as a black frame and an empty console,
  // no error anywhere. Measured 2026-08-25.
  global._moshionAutoBoot = _tryAutoBoot;
  _tryAutoBoot();
  setTimeout(_tryAutoBoot, 0);

  /* SCOPE — 2D only; 3D is out of scope by design.
   *   This engine is strictly 2D (Box2D is 2D-only; planck.js is a Box2D port).
   *   CSCI 4's Q2 game unit is a 2D course; 3D comes from JSCAD modeling (Q3–Q4),
   *   which uses its own geometry, not this engine.
   *   FUTURE EXTENSION (not today): if 3D is ever needed, build a separate
   *   sibling engine (Sprite3D, camera.eye) over a 3D physics backend rather
   *   than growing a z-axis into this 2D facade. Keep this file 2D-clean.
   */
})(window);
