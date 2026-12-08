# Scenes

A **Scene** is one running game world: its Controllers, its Tick and the
camera onto it. A game can have several, such as a menu and a level, and
puts one on the page with a [Renderer](/renderers/).

```ts
import { Scene } from 'scoopjs'

const scene = new Scene('level-1', {
	width: 960,
	height: 540,
	frameRate: 1000 / 60,
	setup: (scene) => {
		// add the level's Controllers here
	},
})
```

The first argument is the Scene's id. It's written on the Renderer's
element as `data-game-scene`, and named in [Canvas
Issues](/renderers/canvas-issues) about the Scene.

The Scene starts as soon as it's made: it runs `setup`, starts loading its
images, and starts ticking.

## Options

| Option | Type | What it does |
|---|---|---|
| `width`, `height` | `number` | The size of the view, in the Scene's pixels. The Renderer is this size on the page. |
| `x`, `y` | `number` | Where the camera starts. 0 unless given. |
| `setup` | `(scene) => void` | Runs once, as the Scene is made. Add the Controllers here. |
| `frameRate` | `number` | How long a Tick is, in milliseconds. 40 unless given. |
| `afterEnterFrames` | `({ $scene }) => void` | Runs at the end of every Tick, paused or not. |
| `images` | `string[]` | More images to preload, besides the Frames of the Controllers added in `setup`. See [Assets](/guide/assets). |
| `assetOrder` | `(string \| string[])[]` | Controller types, front to back, for the draw order. See [Draw order](/guide/sprites-and-frames#draw-order). |
| `resolveAsset` | `(url) => string` | The Asset Resolver: swaps an image URL for the one to show. See [Assets](/guide/assets#the-asset-resolver). |
| `tickClock` | `'timer' \| 'display'` | What Ticks run on. `'timer'` unless given. See [below](#the-tick-clock). |
| `frameClock` | `'tick' \| 'display'` | What Frames step on. `'tick'` unless given. See [below](#the-frame-clock). |
| `sleepBeyond` | `number` | Lets Controllers sleep while they're this far outside what the camera sees, so a Tick and a paint cost what's near the camera. None sleep unless given. See [below](#sleeping-far-from-the-camera). |
| `cameraLayer` | `boolean` | DOM Renderer only: moves one layer by the camera, not every Sprite. See [DOM Renderer](/renderers/dom-renderer#cameralayer). |
| `standbyFrames` | `boolean` | DOM Renderer only: keeps every image a Sprite switches between painted. See [DOM Renderer](/renderers/dom-renderer#standbyframes). |
| `skipChildren` | `boolean` | For benchmarking only: neither Renderer draws any Sprite's `children`. Don't ship a game with it on. |
| `volatile` | `boolean` | Canvas Renderer only: reads every Controller afresh every paint, not when its signals change. See [Canvas Renderer](/renderers/canvas-renderer#following-signals). |
| `checkSignals` | `boolean` | Canvas Renderer only, for development: reports each Controller that changes without a signal as a [Canvas Issue](/renderers/canvas-issues). Roughly doubles what a paint costs. |

## Ticks and the frame rate

A **Tick** is one step of a Scene: each Controller moves, then every Ticker
runs. The Scene runs one every `frameRate` milliseconds, on a timer unless
it's on the [display Tick clock](#the-tick-clock).

`frameRate` is a length, not a rate. The default, 40, is 25 Ticks a second.
For 60 a second, give it `1000 / 60`.

On each Tick, in one Solid `batch`:

1. Unless the Scene is paused, every awake Controller's `onEnterFrame`
   runs, in the order they were added, each Controller's Attached
   Controllers straight after it. Every one is awake unless the Scene
   lets them [sleep](#sleeping-far-from-the-camera).
2. Every awake Controller's Frame steps on (on the `'tick'` frame clock).
3. Every Ticker runs.
4. `afterEnterFrames` runs.

### Paused

`scene.isActive()` is false while the Scene is loading or a Modal is up.
Then Controllers don't move, `$age` doesn't count up, and Frames don't step,
but Tickers and `afterEnterFrames` still run. A Controller's `frame`, if a
game sets one, is still shown at once.

### Off the screen

A Scene only ticks while some of it is on the screen. Its Renderer watches
its own element with an `IntersectionObserver` and sets `scene.visible`.
While it's false, nothing runs at all, Tickers included, and the Scene picks
up where it left off when it's back.

A game that moves its Renderer about itself, such as one far out of view
while a camera pans, can pass `runOffScreen` to the Renderer to keep it
ticking.

## The Tick clock

The `tickClock` option says what the Scene's Ticks run on.

- **`'timer'`** (the default): a timer of their own, every `frameRate`
  milliseconds, whatever the screen's doing.
- **`'display'`**: the screen's Refreshes, through `requestAnimationFrame`.
  Each Refresh runs the Ticks that are due by then, and what they moved is
  drawn in that same Refresh.

A timer drifts against the screen, so now and then two Ticks land between
one Refresh and the next, and the first is drawn over before it's ever
shown; then a Refresh comes with no Tick at all, and shows the same picture
again. Browsers also run a timer to the whole millisecond: given
`1000 / 60`, Chrome ticks every 16 ms, 62.5 times a second.

On the display clock, a `frameRate` that's a whole number of Refreshes
ticks on the same Refreshes every time: `1000 / 60` ticks on every one at
60 Hz and every other one at 120 Hz, and every Tick is shown. On any other
screen (90 or 144 Hz, or 40 ms Ticks at 60 Hz) it still keeps to real
time, carrying the time left over from one Refresh to the next, as the
timer does on average.

A Refresh that comes late catches up on the Ticks it missed, up to four,
and lets the rest go: after a long stall the game slows for a moment
rather than running a burst of Ticks. A browser doesn't refresh a page
that's hidden, so on the display clock a Scene doesn't tick in a tab
that's in the background, where a timer would still tick about once a
second. Off the screen, as on the timer, it doesn't tick at all, and it
doesn't catch up once it's back.

A Renderer that paints the Scene itself, as the Canvas Renderer does, asks
for its paint with `scene.nextRefresh(paint)`, which on the display clock
runs it at the end of the Refresh the Tick's in, rather than in the next.

## The frame clock

The `frameClock` option says what Controllers step through their Frames on.

- **`'tick'`** (the default): the Scene's Tick. A Sprite changes Frame in
  the same update as it moves. A Frame interval that isn't a whole number of
  Ticks still comes out right on average, since the time left over carries
  to the next Tick.
- **`'display'`**: the screen's refresh, through `requestAnimationFrame`,
  timed to the millisecond. Use it when Frame intervals matter more than
  being in step with movement.

Either way the Scene steps the Frames, whichever Renderer draws it. See
[Frames and animation](/guide/controllers#frames-and-animation).

## The camera: `scene.canvas`

`scene.canvas` is a signal holding the Scene's view of itself: where the
camera is, and how big the view is. Each value is a signal of its own.

```ts
const camera = scene.canvas.get()

camera.x() // where the camera is, in the Scene's pixels
camera.setX(400) // move it
camera.setY(camera.y() + 10)
camera.width() // the size of the view, which is the Renderer's size
```

Moving the camera moves every Sprite the other way on the screen. A Sprite
with `parallax` moves by less; see
[Parallax](/guide/sprites-and-frames#parallax).

To follow a player, move the camera at the end of each Tick:

```ts
import { type AnyController, Scene } from 'scoopjs'

declare const player: AnyController

const scene = new Scene('level', {
	width: 960,
	height: 540,
	afterEnterFrames: ({ $scene }) => {
		const camera = $scene.canvas.get()
		camera.setX(player.data.x() - camera.width() / 2)
	},
})
```

`scene.setWidth(width)` changes the view's width, and the Renderer's with it.
The name `canvas` is older than the Canvas Renderer: it has nothing to do
with a `<canvas>` element.

## Sleeping far from the camera

Every Controller in a Scene runs every Tick, wherever it is, and the
Canvas Renderer looks at every one each time it paints. On a long level
that's most of what a frame costs: 5,000 Controllers, most of them
scenery, cost over 2 ms a Tick and paint on a laptop, and several times
that on a phone, though only a few dozen are anywhere near the screen.
With `sleepBeyond`, the same level costs about a tenth of a millisecond.

With `sleepBeyond`, a Controller that far outside what the camera sees,
in the Scene's pixels, is **asleep**: the Scene passes it by, as though it
were paused for it alone.

```ts
const scene = new Scene('level', {
	width: 960,
	height: 540,
	sleepBeyond: 300,
})
```

While it's asleep, a Controller:

- doesn't run its `onEnterFrame`, nor do its Attached Controllers;
- doesn't age: `$age` carries on from where it was once it wakes;
- doesn't step its Frames, nor do its Attached Controllers;
- isn't read or painted by the Canvas Renderer, nor are its Attached
  Controllers: it's further off the screen than it reaches. Whatever
  changed while it slept is read once it wakes.

It's still in the Scene in every other way: the lookups find it, and it's
still solid to Controllers that solids block. `scene.isAsleep(controller)`
says whether one is.

It wakes as soon as the camera comes within `sleepBeyond` of it, or it
comes within that of the camera, at the start of the next Tick. It falls
asleep a little further out than that, and within a few Ticks of going
there, so one at the edge doesn't keep waking and falling asleep. A
Controller added far from the camera is asleep from the start, and never
runs until the camera comes near.

Where a Controller is, for sleeping, is its `x`, `y`, `width` and
`height`, moved by its `parallax`. Its style can draw it further out than
that (a `translate`, a rotation, a scale), and so can its Draw Hook and its
Attached Controllers. Who's asleep is worked out as a Tick starts, so the
camera can move a Tick's worth before it paints, or a few Ticks' worth on
the [display Tick clock](#the-tick-clock) catching up. Give a
`sleepBeyond` that covers all of that, so that nothing on the screen is
asleep.

A Controller that has to keep going out of sight, such as a rival in a
race or a timer, says `sleeps: false`. Then it runs every Tick, however
far off it is. So should one that's only moved by its own `onEnterFrame`
copying where something is from the game's own state: asleep, it doesn't
move, so it doesn't wake as what it shows comes near. Giving its `x` and
`y` as signals of that state instead lets it sleep.

A Controller that draws nothing (no Frames, Draw Hook, `children` or
Attached Controllers) never sleeps, since where it is says nothing about
whether it's seen. That's usually the game's own Controller, at 0, 0 and
no size, running the game every Tick.

Sleeping costs little itself. Those asleep are kept by where they are, so
only those near the camera are looked at as it moves, and one that
something else moves is looked at again. A
[volatile](/renderers/canvas-renderer#following-signals) Controller,
whose position can change without a signal, has to be looked at every
Tick, as does one with `parallax`, which moves with the camera: that
costs about what ticking a still Controller does, so sleeping saves those
only their `onEnterFrame` and their Frames. In a volatile Scene the level
above ticks in about a third of the time, not a hundredth. With every
Controller near the camera, none of them asleep, a Tick costs about 15%
more than without `sleepBeyond`.

## Controllers

```ts
scene.addController(player, enemy, coin) // add several at once
scene.removeController('coin-3') // by id
scene.getControllerById('player') // the first with that id
scene.getControllersByType('coin') // every one of that type
scene.getAllControllers() // all of them
```

- `addController` skips `undefined`, so `scene.addController(maybe)` is
  safe. It works at any time, not only in `setup`.
- `removeController` removes every Controller added with that id.
- The three lookups include [Attached
  Controllers](/guide/attached-controllers), however deep. They're kept up
  to date as Controllers come and go, so they're cheap to call every Tick.
  The arrays they give back are shared: don't change them.
- `scene.controllers` is the signal of the Controllers added to the Scene
  itself, as `{ id, controller }` records, without the attached ones.
- `scene.controllersAt(point)` is the Pointer Pick. See
  [Input](/guide/input#which-controller-was-clicked).

## Loading

While a Scene loads its images it's paused, and `scene.loading.get()` is
true. `scene.loadingAssetCount` and `scene.loadingAssetTotal` count them, for
a loading screen. Pass the screen to the Renderer's `loading` prop, and it's
shown over the Scene until loading's done:

```tsx
import { DomRenderer, type Scene } from 'scoopjs'

const Loading = (props: { scene: Scene }) => (
	<p class="loading">
		Loading {props.scene.loadingAssetCount.get()} of{' '}
		{props.scene.loadingAssetTotal.get()}
	</p>
)

export const Level = (props: { scene: Scene }) => (
	<DomRenderer scene={props.scene} loading={Loading} />
)
```

What's loaded, and how to swap images, is in [Assets](/guide/assets).

## Tickers

A **Ticker** is a function run at the end of every Tick, whether the Scene
is paused or not. `scene.tickers` is a plain `Set`:

```ts
let ticks = 0
const count = () => {
	ticks++
}
scene.tickers.add(count)
// later
scene.tickers.delete(count)
```

Tickers run after every Controller has moved and every Frame has stepped,
in the same batch, so whatever they change is drawn in the same update. They
suit things that belong to the Scene rather than to one Controller, like a
clock or a [Plugin](/guide/plugins). They also run while paused, so a
Ticker that should stop with the game checks `scene.isActive()`.

## The Modal

A **Modal** is whatever's shown over a Scene. It pauses the Controllers
while it's up. Set `scene.modal` to show one, and to `undefined` to close
it:

```tsx
import type { Scene } from 'scoopjs'

export function pause(scene: Scene) {
	scene.modal.set(
		<div class="paused">
			<p>Paused</p>
			<button type="button" onClick={() => scene.modal.set(undefined)}>
				Carry on
			</button>
		</div>,
	)
}
```

It's drawn over the Sprites and the `dialog`, in the middle of the Scene,
with a shade behind it. The shade is the CSS custom property
`--scoopjs-modal-backdrop`, `rgba(0, 0, 0, 0.5)` unless you set it on the
Renderer (`transparent` for none):

```tsx
<DomRenderer
	scene={scene}
	style={{ '--scoopjs-modal-backdrop': 'transparent' }}
/>
```

The Modal is a page element under both Renderers.

## Destroying a Scene

`scene.destroy()` stops its timer and its display-refresh loop, and clears
its Tickers. A destroyed Scene can't be started again.

A Renderer destroys its Scene when it's unmounted, so the timer doesn't run
on for as long as the page is open. A game that switches between Scenes
makes a new Scene each time it shows one:

```tsx
import { DomRenderer, Scene, type SceneComponent } from 'scoopjs'

export const Level: SceneComponent = (props) => {
	const scene = new Scene('level', {
		width: 960,
		height: 540,
		setup: (scene) => {
			// add this level's Controllers
		},
	})
	return (
		<DomRenderer
			scene={scene}
			onClick={() => props.setScene('menu')}
		/>
	)
}
```

`SceneComponent` is a type for that pattern: a component given `setScene`,
to move to another, and an optional `mode`. ScoopJS doesn't switch Scenes
itself; the game decides which component to show.
