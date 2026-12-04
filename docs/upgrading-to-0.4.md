# Upgrading to 0.4

0.4 makes five changes for speed. None takes a feature away. Each changes
when the engine reads something, or what it puts on the page. This page
says what to check in a game for each, and how to fix what you find.

It's written to be followed top to bottom, by a person or by a coding
agent. A game that only uses signals in its Controllers' data, as the DOM
Renderer has always needed, has nothing to change.

## In short

| | What changed | Who has to do something |
|---|---|---|
| [1](#_1-the-canvas-renderer-follows-signals) | The Canvas Renderer reads a Controller again only when a signal it read changes | A game on the Canvas Renderer whose Controllers read values that aren't signals |
| [2](#_2-the-asset-resolver-follows-signals-under-the-canvas-renderer) | The Canvas Renderer asks `resolveAsset` again only when a signal it read changes | A game whose `resolveAsset` reads values that aren't signals |
| [3](#_3-solids-are-read-once-a-tick) | Controllers are blocked by where the solids were as the Tick started | A game that moves a solid and counts on it blocking in the same Tick |
| [4](#_4-the-dom-renderer-places-sprites-with-translate) | The DOM Renderer places each Sprite with `translate`, not `top` and `left` | A game on the DOM Renderer whose CSS or tests read a Sprite's `top`, `left` or `translate` |
| [5](#_5-where-a-controller-was-created-is-only-kept-in-development) | A Canvas Issue's `createdAt` is only there in development | A game that reads `createdAt` in a production build |

## Steps

1. Update the package to `^0.4.0` and install.
2. Find which Renderer each Scene is mounted in: search for
   `CanvasRenderer` and `DomRenderer` (or the deprecated `Canvas`).
3. For each Scene in a `CanvasRenderer`, do [change 1](#_1-the-canvas-renderer-follows-signals)
   and [change 2](#_2-the-asset-resolver-follows-signals-under-the-canvas-renderer).
4. For each Scene in a `DomRenderer`, do [change 4](#_4-the-dom-renderer-places-sprites-with-translate).
5. Search for `blockedBySolid`, `blockBySolids` and
   `getSolidControllerRects`. If there are any, do [change 3](#_3-solids-are-read-once-a-tick).
6. Search for `createdAt` and `calledFrom`. If the game reads them outside
   development, do [change 5](#_5-where-a-controller-was-created-is-only-kept-in-development).
7. Run the game's own checks, and play it.

## 1. The Canvas Renderer follows signals

**Before:** every paint, the Canvas Renderer asked every Controller for its
position, size, rotation, scale and `style`, whether or not anything had
changed. A value that wasn't a signal still showed up on the next paint.

**Now:** it keeps what it worked out for each Controller, and asks again
only when a signal that went into it changes. This is how the DOM Renderer
has always worked. A value that changes without a signal is not seen.

What follows signals: `x`, `y`, `width`, `height`, `rotation`, `xScale`,
`yScale`, `origin`, `parallax`, `style` (the option's and the data's), the
draw order, and what the Controller is attached to.

What is unchanged: **Draw Hooks** run every paint, and the Canvas Renderer
still paints once for every Tick the Scene is active. A Draw Hook that
reads plain values still draws them as they are. Frames, `onEnterFrame`,
`hitTest` and the Pointer Pick are unchanged.

### Find what needs fixing

Turn on `checkSignals` while developing. Each paint, the Canvas Renderer
then also reads every Controller afresh and compares. One that has changed
without a signal is a [Canvas Issue](/renderers/canvas-issues), logged once
per Controller type:

```ts
const scene = new Scene('race', {
	// ...
	checkSignals: import.meta.env.DEV,
})
```

```text
[scoopjs:canvas] unsupported position changed without a signal on type "hazard" (id "rock-3")
  created at src/draw/scoopable.ts:60
  fix: read it from a signal, or give the Controller `volatile: true`
```

Play through everything the game does, then read `scene.canvasIssues()`.
The features to look for are:

| Feature | Meaning |
|---|---|
| `position changed without a signal` | Where the Sprite is drawn (position, size, rotation, scale, origin, parallax, a carrier's) changed, and no signal said so. |
| `style changed without a signal` | Its `style` changed, and no signal said so. |
| `scene.resolveAsset changed without a signal` | See [change 2](#_2-the-asset-resolver-follows-signals-under-the-canvas-renderer). |

`checkSignals` roughly doubles what a paint costs, so leave it off in a
production build.

A check only finds what happened while it ran. Also read the code: look at
each `createController` and `createConnectedController` for accessors and
`style` functions that read a plain variable, an object field or a class
property that changes over time.

### Fix it

Pick one, per Controller:

**Make the value a signal.** This is the fastest once it's done, since the
Controller is then only read when it changes.

```ts
// Before: a plain field, which nothing announces
init: () => ({ id, type: 'rock', x: () => state.x, /* ... */ })

// After
const [x, setX] = createSignal(state.x)
// wherever state.x was set, call setX too
init: () => ({ id, type: 'rock', x, /* ... */ })
```

**Read a signal that changes whenever the value can.** A game with a tick
counter in a signal can read it in the accessor:

```ts
x: () => {
	world.ticks() // a signal, set every Tick
	return state.x
}
```

**Give the Controller `volatile: true`.** It's then read afresh every
paint, as in 0.3, and so is everything attached to it. This costs what 0.3
cost for that Controller, and nothing more.

```ts
createController({
	volatile: true,
	init: () => ({ id, type: 'rock', x: () => state.x, /* ... */ }),
})
```

`createConnectedController` takes `volatile` too.

### Or keep 0.3's behaviour for a whole Scene

`volatile: true` on the Scene makes every Controller volatile, and the draw
order is worked out every paint. That Scene draws exactly as it did under
0.3, at 0.3's speed. It's the one-line way to upgrade first and convert
later:

```ts
const scene = new Scene('race', {
	// ...
	volatile: true,
})
```

A Controller can then opt back in to following signals with
`volatile: false`, one at a time. A Controller's own `volatile` always wins
over the Scene's.

### The draw order

The draw order is kept too, until a `z-index` changes, a Controller comes
or goes, or something is attached. Changing `scene.options.assetOrder` in
place after the Scene is made is no longer picked up, except in a volatile
Scene. The DOM Renderer never picked it up either.

### What it saves

Measured in Chrome on one laptop, 0.3.1 against 0.4.0:

| | 0.3.1 | 0.4.0 | |
|---|---|---|---|
| A real race in run-game (350 Controllers), engine and game script | 36.3 ms/s | 20.7 ms/s | −43% |
| The same race, the engine's own script | 23.1 ms/s | 11.1 ms/s | −52% |
| One paint of a 5,000-Controller level, one in ten moving, most off screen (Node) | 3.82 ms | 1.10 ms | −71% |
| One paint of 2,000 Sprites on screen, one in ten moving (Node) | 1.04 ms | 0.60 ms | −42% |
| 2,000 Sprites, every one moving every Tick | 108 ms/s | 105 ms/s | no change |

A Controller that changes every paint gains nothing from being followed,
and the engine stops following it for a while once it notices. So a Scene
where everything moves costs what it did.

## 2. The Asset Resolver follows signals under the Canvas Renderer

**Before:** the Canvas Renderer called the Scene's `resolveAsset` for every
Sprite, every paint.

**Now:** it calls it once for each image, and again when a signal the
resolver read changes. The DOM Renderer has always done this.

**Check:** read the Scene's `resolveAsset`. If its answer depends on
something that changes while the Scene runs and isn't a signal (a plain
variable, the date, a setting read from an object), it needs fixing.
`checkSignals` reports it as `scene.resolveAsset changed without a signal`.

**Fix:** keep what it depends on in a signal.

```ts
// Before
let season = 'summer'
resolveAsset: (url) => (season === 'winter' ? snowy(url) : url)

// After
const [season, setSeason] = createSignal('summer')
resolveAsset: (url) => (season() === 'winter' ? snowy(url) : url)
```

A volatile Scene's `resolveAsset` is still called every paint.

**What it saves:** one call into the game for every Sprite, every paint. A
Scene without a `resolveAsset` isn't affected.

## 3. Solids are read once a Tick

**Before:** each Controller with `blockedBySolid` read every solid's box
for itself, every Tick, as the solids were at that moment.

**Now:** the Scene reads the solids' boxes once as the Tick starts, and
every blocked Controller that Tick is checked against that one list.
`blockBySolids` and `blockBySolidsRectPlayer` use it too when called during
a Tick.

**Check:** only a game where a solid moves in its `onEnterFrame` and a
blocked Controller, later in the same Tick, has to be stopped by where the
solid has just moved to. It's now stopped by where the solid was as the
Tick started: one Tick later than before.

**Fix:** usually nothing. If it matters, check against the solids as they
are now, yourself, at the end of the blocked Controller's `onEnterFrame`:

```ts
import { isOverlapping } from 'scoopjs'

onEnterFrame: ({ $, $scene }) => {
	// ... move ...
	const now = $scene.getSolidControllerRects() // as they are now
	// ... compare with isOverlapping and put it back ...
}
```

`scene.getSolidControllerRects()` is unchanged: the solids as they are now.
`scene.solidRectsThisTick()` is new: the list the Tick is using.

**What it saves:** with 200 Controllers blocked by 300 solids, a Tick goes
from 3.34 ms to 0.81 ms (−76%).

## 4. The DOM Renderer places Sprites with `translate`

**Before:** each Sprite's `<div>` had `top` and `left` set to where it is.

**Now:** it has `top: 0px; left: 0px` and `translate: <x>px <y>px`. The
browser moves a `translate` without laying the page out again.

A `translate` in the Controller's own `style` still works: the engine adds
it to the Sprite's position and sets the sum. Lengths in `px` and
percentages of the Sprite's size are added. Where the style's `translate`
can't be added (it has a third value, or uses `calc()`, `em` and the like),
or the style sets `top` or `left` itself, that Sprite is placed with `top`
and `left` as before.

**Check,** in a game on the DOM Renderer:

- CSS or tests that read a Sprite's `style.top`, `style.left`,
  `offsetTop` or `offsetLeft`. Search for `.style.top`, `.style.left`,
  `offsetTop`, `offsetLeft`.
- CSS that sets `translate` on a Sprite from a class or a stylesheet,
  rather than from the Controller's `style`. The engine's inline
  `translate` now wins over it.
- CSS `transition` on `top` or `left` of a Sprite.

**Fix:**

- To read where a Sprite is, use the Controller's `x()` and `y()`, or
  `getBoundingClientRect()`, which is right either way.
- Move a `translate` from a class into the Controller's `style`.
- Change a `transition` on `top` or `left` to one on `translate`.

**What it saves:** with 1,000 Sprites moving, layout goes from 22 ms a
second to none, and the page's work on the main thread by about 4%.

## 5. Where a Controller was created is only kept in development

**Before:** every `createController` recorded where it was called from, for
a Canvas Issue's `createdAt` and `calledFrom`.

**Now:** it does so in development only: under Vite when the mode isn't
`production`, and in Node when `NODE_ENV` isn't `production`. In a
production build a Canvas Issue has no `createdAt` or `calledFrom`.

**Check:** only a game that reads `createdAt` or `calledFrom` from
`scene.canvasIssues()` in a production build.

**Fix:** turn it on before creating the Controllers:

```ts
import { traceCreation } from 'scoopjs'

traceCreation(true)
```

**What it saves:** creating a Controller goes from 7.7 µs to 2.8 µs in a
production build (−63%).

## Checklist

- [ ] The package is at `^0.4.0`.
- [ ] Each Canvas Renderer Scene was run with `checkSignals: true`,
      through everything the game does, and `scene.canvasIssues()` has no
      `changed without a signal` entries left.
- [ ] Each Controller that reads plain values is fixed, or has
      `volatile: true`.
- [ ] `resolveAsset` reads only signals, or the Scene is volatile.
- [ ] Nothing reads or animates a DOM Sprite's `top` or `left`.
- [ ] `checkSignals` is off in production.
