# Proposed breaking changes, for speed

What would make ScoopJS faster but can't be done without changing what a game
can rely on. None of them takes a feature away: each changes when the engine
reads something, or what it puts on the page, and says what a game would have
to change to keep working.

Written on 4 December 2026, after the pass that sped up the Canvas Renderer
without changing what it draws. That pass took what could be had for free.
These are what's left, in order of how much they're worth.

**All five were made in 0.4.0**, with what they turned out to save below.
How to upgrade a game is in `docs/upgrading-to-0.4.md`. The rest of this
page is the proposal as it was written, kept for the reasoning.

| | Change | Measured, 0.3.1 against 0.4.0 |
|---|---|---|
| 1 | The Canvas Renderer follows signals | A race in run-game: 36.3 ms/s of engine and game script down to 20.7 (−43%); the engine's own 23.1 down to 11.1 (−52%). A paint of a 5,000-Controller level, one in ten moving: 3.82 ms down to 1.10 (−71%). Every Sprite moving: no change |
| 2 | Solids are read once a Tick | 200 blocked by 300 solids: a Tick 3.34 ms down to 0.81 (−76%) |
| 3 | The DOM Renderer places Sprites with `translate` | 1,000 moving Sprites: layout 22 ms/s down to none; the main thread's work down about 4% (635 ms/s to 612). Less than estimated: script, not layout, is most of it |
| 4 | The Asset Resolver follows signals | Not measured apart from 1: one call into the game saved for every Sprite, every paint |
| 5 | Where a Controller was created is only kept in development | Creating one, in production: 7.7 µs down to 2.8 (−63%) |

What turned out differently from the proposal:

- Following is lazy. A changed signal only marks its Controller, which is
  read at the next paint. Solid's memos work their values out as signals
  change, which moved the work into the Tick instead of saving it.
- Following one read costs around ten times what reading it afresh does. So
  a Controller that changes for two paints running is read afresh for the
  next 60, then followed again, for twice as long each time it hasn't
  settled. Without that, a Scene where everything moves was slower than
  0.3.1.
- `volatile` is on the Controller and the Scene, and `checkSignals` finds
  what needs it.
- The trace switch reads Vite's `MODE`, not `DEV`: ScoopJS's own build
  settles `DEV` before a game's can.

Nothing here was decided when it was written. The figures are from one laptop, in Chrome and
Node, and are the engine's own time, not a whole frame's. A phone is several
times slower, so the milliseconds matter more there than they look here.

## Summary

| | Proposal | Who it's for | What it saves | What a game changes |
|---|---|---|---|---|
| 1 | The Canvas Renderer follows signals, as the DOM Renderer does | Every game on the Canvas Renderer, most of all one with a long course | Most of what a paint costs for Sprites that haven't changed: an estimated 8.4 ms down to under 1 ms on a 5,000-Controller course | Anything a Controller's data reads that isn't a signal has to become one |
| 2 | Solids are read once a Tick | Games with many Controllers that solids block | 3.2 ms a Tick down to 0.8 ms, with 200 of them | Nothing, unless it counts on a solid's position mid-Tick |
| 3 | The DOM Renderer places Sprites with `translate` | Games on the DOM Renderer | About a third of the page's work each frame: 3.6 ms down to 2.4 ms for 1,000 Sprites | Anything that reads or sets a Sprite's `top` and `left` |
| 4 | The Asset Resolver follows signals under the Canvas Renderer too | Games with a costly `resolveAsset` | One call into the game for every Sprite, every paint | A `resolveAsset` that reads something that isn't a signal |
| 5 | Where a Controller was created is only kept when asked for | Games that create Controllers as they run | 3.4 µs of the 7.5 µs it takes to create one | Nothing in development; in a built game, switching it on to get `createdAt` |

## 1. The Canvas Renderer follows signals, as the DOM Renderer does

### How it is

The two Renderers read a Controller differently. The DOM Renderer reads each
value once, and again only when a signal it read changes: that's how Solid
works. The Canvas Renderer reads every value of every Controller on every
paint: its `x`, `y`, size, rotation, scales, origin, parallax, `style`, Frames
and what it carries. So under the Canvas Renderer a value can come from
anything, a plain variable or an object changed in place, and it's picked up
at the next paint. Under the DOM Renderer the same Controller would never
move.

That's a difference between the Renderers that nothing documents, and it's
what a paint costs. Every paint has to ask every Controller everything, on or
off the screen, moved or not, since nothing tells it what's changed. After
this pass that's cheap for each one, but it's still every one. On a course
of 5,000 Controllers with 220 on the screen, a paint takes 8.4 ms of the
engine's time, nearly all of it spent finding out that 4,780 Controllers are
still off the screen and the rest are styled as they were.

### The change

One rule for both Renderers: **a Controller's values follow signals**. What
its data's accessors return may only change when a signal they read does.

The Canvas Renderer can then keep what it worked out for each Controller (its
transform, its box, its translated style, where it comes in the draw order)
and work it out again only for the ones whose signals changed. A paint costs
what's on the screen plus what's changed, not everything in the Scene.

### What it saves

An estimate, not a measurement, since it's a rewrite of how the painter keeps
its state. Painting a Sprite that's on the screen costs about 0.55 µs of the
engine's time now, so the 220 on that course's screen are about 0.12 ms. The
other 8.3 ms is what's asked of Controllers that haven't changed, which is
what goes. What's left depends on how many change each Tick.

For run-game as it is now it's worth less: its races have about 350
Controllers, most of them moving or animated, and the engine's time is
already down to about 24 ms a second. It would matter there for longer
courses, or if scenery stopped being left out by hand.

### What a game changes

Anything a Controller's data reads that isn't a signal. run-game does this a
lot: its accessors and `style` functions read the `world`'s plain fields, and
only move because every paint asks again. Each would need its own signal, or
to read one that changes when the world does, such as `world.ticks()`. That's
the same work as making a Controller draw correctly under the DOM Renderer,
which is a fair test of it: a game that works under both already follows the
rule.

To soften it, a Controller could say that it doesn't follow the rule (a
`volatile: true` option, read every paint as now), so a game can move its
Controllers over one type at a time, the scenery first.

A Draw Hook is outside the rule: it's called every paint the Sprite is on the
screen, and can read what it likes.

## 2. Solids are read once a Tick

### How it is

Each Controller with `blockedBySolid` asks the Scene for every solid's rect
after it moves, every Tick. The Scene goes through all its Controllers for
each one that asks, and makes a new list of rects. With 200 blocked
Controllers and 300 solids among 2,000 Controllers, that's 400,000 Controllers
looked at and 60,000 rects made each Tick: 3.2 ms.

It's done that way because a solid might move during the Tick, or stop being
solid, between one Controller asking and the next.

### The change

The Scene works out the solids' rects once, as a Tick starts, and every
Controller in that Tick is blocked by those.

### What it saves

Measured with the rects kept for a Tick in place of the Scene's own: 3.2 ms
down to 0.8 ms a Tick with 200 blocked Controllers, and 0.66 ms down to
0.25 ms with 20.

### What a game changes

Nothing, for solids that stay put, which is nearly all of them. A solid that
moves blocks others where it was as the Tick started, not where it's got to
by the time they move: so a moving platform is a Tick behind for whoever's
pushed by it, where now it depends on which of the two was added to the Scene
first. A game that needs the solids as they are now can still call
`getSolidControllerRects()` itself.

## 3. The DOM Renderer places Sprites with `translate`

### How it is

A DOM Sprite is put where it goes with `top` and `left`. Changing those makes
the browser lay the page out again, for every Sprite that moves, every Tick.

### The change

Place it with the `translate` property instead, which the browser applies
without laying anything out. A `translate` in a Controller's `style` still
moves it as well: the two are added together, which ScoopJS can already do,
as the Canvas Renderer reads `translate` itself.

### What it saves

Moving and turning 1,000 Sprites every frame, in Chrome: the page's work for
a frame goes from 3.6 ms to 2.4 ms. Layout goes from 0.34 ms to nothing, and
the rest is the browser having less to paint again.

### What a game changes

Anything that counts on a Sprite's `top` and `left`: an `onMount` that reads
them from `$ref`, a class that sets them, or a `style` that does. A
`translate` set by a class, not by `style`, would be overridden where now
it's added.

## 4. The Asset Resolver follows signals under the Canvas Renderer too

### How it is

`resolveAsset` is documented as following signals, and under the DOM Renderer
it does: it's called once for each Frame, and again when a signal it read
changes. The Canvas Renderer calls it for every Sprite on the screen, every
paint, which is the game's own code run thousands of times a second.

### The change

The Canvas Renderer keeps what `resolveAsset` gave for each image, and asks
again only when a signal it read changes: the same as the DOM Renderer.

### What it saves

One call into the game for each Sprite painted. How much that is depends on
the game's function, so there's no figure: nothing for a game without one,
and whatever the function costs, for each Sprite, for a game with one.

### What a game changes

A `resolveAsset` whose answer changes without a signal changing, such as one
that reads the date. It would need a signal to say so.

## 5. Where a Controller was created is only kept when asked for

### How it is

`createController` keeps where it was called from, for a Canvas Issue to say
where the Controller that has one was created. That's kept for every
Controller, though few ever have an issue. This pass put off writing it out
until it's wanted, which made creating a Controller about 30% quicker, but
what's left is still 3.4 µs of the 7.5 µs it takes to create one.

### The change

Keep it only while a switch is on: on by default in development, off in a
built game.

### What it saves

Nearly half the time it takes to create a Controller. It only shows in a game
that creates them as it runs, such as a splash for every footstep.

### What a game changes

Nothing in development. In a built game a Canvas Issue has no `createdAt` or
`calledFrom` unless the game switches it on. This is the one proposal that
changes what a feature gives, and only there.

## Looked at and left

- **Reading each style once a paint**, not once for each thing that wants
  it. It would change what a Draw Hook that sets a signal mid-paint does, and
  measured no faster in a race in run-game.
- **Keeping a carrier's transform for its parts within a paint.** Worth it
  only with many Attached Controllers, and a race in run-game has four. It has the same
  catch as the one above.
- **Making `age` a plain number.** It would save a signal write for every
  Controller every Tick, but under the DOM Renderer a part made with
  `createConnectedController` moves by following it, so it would take a
  feature away.
- **Passing `onEnterFrame` and a Draw Hook the same object every time.** The
  objects made are too few to measure.
- **Telling the Canvas Renderer its scale, in place of measuring the canvas
  every paint.** Measuring it doesn't show up in a profile of run-game.

## Not breaking, and not done yet

For whoever picks this up, what's left that needs no change to a game:

- **The DOM Sprite's style is one effect.** A Sprite that moves has its whole
  style put together again, its Controller's `style` included, for Solid to
  find that only `top` and `left` changed. With 1,000 Sprites that's most of
  the 7.4 ms a Tick takes. Splitting it is delicate, since `style` can
  override any of it, which is why it wasn't done in this pass.
- **A cap on the Canvas Renderer's pixel density**, as an option. A phone
  with three pixels to one paints nine times the pixels, and pixel art
  doesn't need them.
