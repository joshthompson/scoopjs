import {
	type Accessor,
	type Component,
	type JSX,
	batch,
	createMemo,
	createRoot,
	untrack,
} from 'solid-js'
import type { AnyController } from './Controller'
import { type ObjectSignal, createObjectSignal } from './ObjectSignal'
import { type CanvasIssue, canvasIssuesOf } from './canvasIssues'
import type { Canvas, CanvasControllers } from './components/DomRenderer'
import { attachments, partsOf as recordedParts } from './controllerParts'
import { drawOrder } from './drawOrder'
import { parseFrame } from './frames'
import { drawnBox } from './geometry'
import { type Sleep, createSleep } from './sleep'
import { effectiveStyle } from './styleTranslator'
import { createTickClock } from './tickClock'
import type { Rect, Vector } from './types'

// biome-ignore lint/suspicious/noExplicitAny: a scene's props are the game's own
export type SceneComponent<T extends {} = any> = Component<
	{
		setScene: (scene: string, mode?: string) => void
		mode?: string
	} & T
>

/**
 * Every Controller attached to `carrier`, however deep: a hand on an arm on
 * a runner is the runner's part too. Each straight after what carries it.
 *
 * Read for the Scene's lookup, which follows `attachments` to hear of a
 * part attached to anything `createController` made, and follows only the
 * parts of a Controller a game built by hand, which may attach its own way.
 */
function partsOf(carrier: AnyController, into: AnyController[] = []) {
	const parts = recordedParts(carrier)
		? untrack(carrier.childControllers)
		: carrier.childControllers()
	for (const part of parts) {
		into.push(part)
		partsOf(part, into)
	}
	return into
}

export interface SceneOptions {
	width: number
	height: number
	x?: number
	y?: number
	setup?: (scene: Scene) => void
	afterEnterFrames?: (data: { $scene: Scene }) => void
	images?: string[] // These are other assets that are not in controllers
	/** How long a tick is, in milliseconds. Defaults to 40. */
	frameRate?: number
	assetOrder?: (string | string[])[]
	/**
	 * Swaps an image URL for the one to actually show, for every frame the
	 * scene preloads and every sprite it draws: a game's seasonal variants,
	 * say. Can read signals: sprites follow whatever it returns.
	 */
	resolveAsset?: (url: string) => string
	/**
	 * Moves one layer of the canvas by the camera, rather than every sprite:
	 * cheaper with a lot of sprites, since a sprite then only restyles when it
	 * moves itself. The layer is a stacking context, so a sprite's `z-index`
	 * only orders it among the other sprites, never over the canvas's
	 * `overlay`. Off by default.
	 */
	cameraLayer?: boolean
	/**
	 * Keeps every image a sprite switches between painted, invisibly, so
	 * switching to one doesn't flash blank while a big image decodes for the
	 * first time. Costs a layer per extra image. Off by default.
	 */
	standbyFrames?: boolean
	/**
	 * What Controllers step through their Frames on. `'tick'` (the default) is
	 * the scene's tick, so a sprite changes frame in the same update as it
	 * moves. `'display'` is the screen's own refresh, timed to the
	 * millisecond, for frame intervals that aren't a whole number of ticks.
	 * Either way the Scene steps them, whichever Renderer draws it.
	 */
	frameClock?: 'tick' | 'display'
	/**
	 * What the Scene's Ticks run on. `'timer'` (the default) is a timer of
	 * their own, every `frameRate` ms. `'display'` is the screen's refresh:
	 * each refresh runs the Ticks due by then, so they keep to real time, and
	 * what they moved is drawn in the same refresh. For a `frameRate` that's a
	 * whole number of refreshes (`1000 / 60`, on a 60 or 120 Hz screen) it
	 * ticks on the same refreshes every time, and every Tick is seen; a timer
	 * drifts against the screen, and some are drawn over before they're
	 * shown (browsers also run a timer to the whole ms, so `1000 / 60` ticks
	 * 62.5 times a second on one). It doesn't tick while the page is hidden.
	 */
	tickClock?: 'timer' | 'display'
	/**
	 * Has the Canvas Renderer read every Controller afresh every paint, and
	 * ask the Asset Resolver for every image every paint, rather than follow
	 * their signals: for a game whose Controllers' values change without a
	 * signal changing. It costs every paint the whole Scene. A Controller's
	 * own `volatile` says otherwise for that one. The DOM Renderer only ever
	 * follows signals. Off by default.
	 */
	volatile?: boolean
	/**
	 * For finding what should be volatile: has the Canvas Renderer check, as
	 * it paints, that what it's following is still how each Controller is,
	 * and report one that's changed without a signal as a Canvas Issue. It
	 * reads every Controller every paint to do it, so it's for development,
	 * not for shipping a game with. Off by default.
	 */
	checkSignals?: boolean
	/**
	 * Lets Controllers sleep while they're this far outside what the camera
	 * sees, in the Scene's pixels: their `onEnterFrame` doesn't run, they
	 * don't age, their Frames don't step, and the Canvas Renderer neither
	 * reads nor paints them, until the camera comes within this of them
	 * again. What a Tick and a paint cost is then what's near the camera,
	 * not the whole Scene. Where a Controller is, for this, is its `x`, `y`,
	 * `width` and `height`, so allow for whatever its style or its parts
	 * draw past that, and for how far the camera moves in a Tick. A
	 * Controller's own `sleeps: false` keeps it awake however far off it
	 * goes, and one that draws nothing never sleeps. Without it, none sleep.
	 */
	sleepBeyond?: number
	/**
	 * For benchmarking only: draws no Sprite's `children`, under either
	 * Renderer, and the Canvas Renderer doesn't report them. The two Renderers
	 * then draw the same Frames and nothing else, so comparing them compares
	 * how fast each draws, not how much. Not for shipping a game with. Off by
	 * default.
	 */
	skipChildren?: boolean
}

export class Scene<C extends AnyController = AnyController> {
	/** The timer the Scene ticks on: 0 on the display Tick clock, which has none. */
	interval: number
	private animationFrame: number | undefined
	/** Whether the Scene's in the middle of a refresh of the screen, ticking: see `nextRefresh`. */
	private refreshing = false
	/** What's to run at the end of this refresh: see `nextRefresh`. */
	private refreshJobs: (() => void)[] = []
	/** How long a tick is, in milliseconds. */
	frameRate: number
	/**
	 * Run every tick after the controllers have moved and their Frames have
	 * stepped, even while paused: in the same update as everything else,
	 * rather than each on a clock of its own. A Sprite used without a
	 * Controller steps its Frames on one.
	 */
	tickers = new Set<() => void>()
	/**
	 * Every controller, the attached ones too, and the same again by id and by
	 * type. Looked up many times a tick, but only worked out again when a
	 * controller is added, removed or attached.
	 */
	private lookup: Accessor<{
		all: AnyController[]
		byId: Map<string, AnyController>
		byType: Map<string, AnyController[]>
	}>
	private disposeLookup: () => void
	/** Who's asleep, in a Scene with `sleepBeyond`. */
	private sleep: Sleep | undefined
	loading = createObjectSignal(false)
	/** Whether any of the scene is on the screen, as its Renderer sees it. */
	visible = createObjectSignal(true)
	modal = createObjectSignal(undefined as JSX.Element | undefined)
	loadingAssetCount = createObjectSignal(0)
	loadingAssetTotal = createObjectSignal(0)
	controllers = createObjectSignal([] as CanvasControllers)
	canvas: ObjectSignal<Canvas>

	constructor(
		public id: string,
		public options: SceneOptions,
	) {
		// Setup signals
		this.canvas = createObjectSignal(this.createCanvas())
		const lookup = createRoot((dispose) => ({
			dispose,
			memo: createMemo(() => {
				const all = this.controllers.get().map(({ controller }) => controller)
				attachments()
				// Every top one first, then each one's parts
				const tops = all.length
				for (let i = 0; i < tops; i++) partsOf(all[i], all)
				const byId = new Map<string, AnyController>()
				const byType = new Map<string, AnyController[]>()
				for (const controller of all) {
					// The first with an id, as a search through them would find
					if (!byId.has(controller.id)) byId.set(controller.id, controller)
					const ofType = byType.get(controller.type)
					if (ofType) ofType.push(controller)
					else byType.set(controller.type, [controller])
				}
				return { all, byId, byType }
			}),
		}))
		this.lookup = lookup.memo
		this.disposeLookup = lookup.dispose
		if (this.options.sleepBeyond !== undefined) {
			this.sleep = createSleep(this)
		}

		// Setup onEnterFrame functions for controllers. Batched, so the page
		// updates once a tick with everything that moved, rather than after
		// every single signal a controller sets. Nothing happens while the scene
		// is off the screen: it carries on from where it was once it's back.
		this.frameRate = this.options.frameRate ?? 40
		const tick = () =>
			batch(() => {
				const paused = !this.isActive()
				// Who's awake, in a Scene where they can sleep
				const awake = this.sleep?.tick()
				if (!paused) {
					// Where the solids are as the Tick starts, for every
					// Controller they block: read once, and only while
					// something asks.
					this.inTick = true
					this.tickSolids = this.solidsAsked
						? this.getSolidControllerRects()
						: undefined
					this.solidsAsked = false
					try {
						for (const { controller } of awake ?? this.controllers.get()) {
							controller.onEnterFrame(this)
						}
					} finally {
						this.inTick = false
						this.tickSolids = undefined
					}
				}
				// Frames step after everything's moved, so a Sprite changes
				// Frame in the same update as it moves. Paused, they don't move
				// on, but still jump to a `frame` a game sets.
				if (this.options.frameClock !== 'display') {
					// The same step for every one of them
					const step = { elapsed: this.frameRate, paused }
					for (const { controller } of this.ticking()) {
						controller.stepFrame(step)
					}
				}
				for (const ticker of this.tickers) ticker()
				this.options.afterEnterFrames?.({ $scene: this })
			})
		const ticksOnDisplay = this.options.tickClock === 'display'
		this.interval = ticksOnDisplay
			? 0
			: window.setInterval(() => this.visible.get() && tick(), this.frameRate)

		// On the `'display'` Tick clock, Ticks run on the screen's refresh;
		// on the `'display'` frame clock, Frames step on it. Either way, the
		// Frames step after the Ticks, all together just before the browser
		// paints, and then whatever's waiting to paint what they moved.
		const framesOnDisplay = this.options.frameClock === 'display'
		if (ticksOnDisplay || framesOnDisplay) {
			const clock = createTickClock(this.frameRate)
			const refresh = (now: number) => {
				this.refreshing = true
				try {
					if (!this.visible.get()) {
						// Off the screen it doesn't tick, nor catch up after
						clock.reset()
					} else {
						if (ticksOnDisplay) {
							for (let due = clock.due(now); due > 0; due--) tick()
						}
						if (framesOnDisplay) {
							const paused = !this.isActive()
							batch(() => {
								const step = { now, paused }
								for (const { controller } of this.ticking()) {
									controller.stepFrame(step)
								}
							})
						}
					}
				} finally {
					this.refreshing = false
					const jobs = this.refreshJobs
					this.refreshJobs = []
					for (const job of jobs) job()
				}
				this.animationFrame = requestAnimationFrame(refresh)
			}
			this.animationFrame = requestAnimationFrame(refresh)
		}

		// Run setup
		this.setup()
	}

	/**
	 * Runs `job` on the screen's next refresh, as `requestAnimationFrame`
	 * does; or, asked in the middle of a refresh the Scene's ticking in (on
	 * the display Tick clock), at the end of that one, after its Ticks, so
	 * what they moved is drawn in the refresh they moved in, not the one
	 * after. Returns what calls it off.
	 */
	nextRefresh(job: () => void): () => void {
		if (this.refreshing) {
			this.refreshJobs.push(job)
			return () => {
				const at = this.refreshJobs.indexOf(job)
				if (at >= 0) this.refreshJobs.splice(at, 1)
			}
		}
		const request = requestAnimationFrame(() => job())
		return () => cancelAnimationFrame(request)
	}

	/**
	 * Whether `controller` is asleep: see `SceneOptions.sleepBeyond`. An
	 * Attached Controller sleeps with whatever carries it. As of the last
	 * Tick.
	 */
	isAsleep(controller: AnyController): boolean {
		if (!this.sleep) return false
		let top = controller
		for (let carrier = top.carrier(); carrier; carrier = carrier.carrier()) {
			top = carrier
		}
		return this.sleep.isAsleep(top)
	}

	/**
	 * A count that goes up whenever a Controller falls asleep or wakes, so
	 * whatever keeps who's asleep knows when to look again. For the Canvas
	 * Renderer: not for games.
	 */
	sleepChanges(): number {
		return this.sleep?.changes() ?? 0
	}

	/**
	 * The Controllers the Scene lists that have fallen asleep or woken since
	 * `sleepChanges()` was `since`, or `undefined` if everyone has to be
	 * looked at again. For the Canvas Renderer: not for games.
	 */
	sleptOrWokenSince(since: number): readonly AnyController[] | undefined {
		return this.sleep ? this.sleep.changedSince(since) : []
	}

	/** The Controllers to tick: those awake, in a Scene where they can sleep. */
	private ticking(): readonly { controller: AnyController }[] {
		return this.sleep ? this.sleep.awake() : this.controllers.get()
	}

	/** The image to show for `url`: see `SceneOptions.resolveAsset`. */
	resolveAsset(url: string) {
		return this.options.resolveAsset?.(url) ?? url
	}

	addController(...controllers: (C | undefined)[]) {
		const added: CanvasControllers = []
		for (const controller of controllers) {
			if (!controller) continue
			controller.setGame(this)
			added.push({ id: controller.id, controller })
		}
		// All at once, so the lookups are worked out once, not once for each
		if (added.length) {
			this.controllers.set([...this.controllers.get(), ...added])
		}
	}

	removeController(id: string) {
		this.controllers.set(
			this.controllers.get().filter(({ id: name }) => name !== id),
		)
	}

	/** Shared between callers, so don't change the array you get back. */
	getAllControllers() {
		return this.lookup().all
	}

	getControllerById<T = AnyController>(id: string) {
		return this.lookup().byId.get(id) as T | undefined
	}

	/** Shared between callers, so don't change the array you get back. */
	getControllersByType<T = AnyController>(type: string) {
		return (this.lookup().byType.get(type) ?? []) as T[]
	}

	/**
	 * The Pointer Pick: the Controllers drawn over `point`, topmost first,
	 * whichever Renderer draws them. Those hidden by their style, or by a carrier's, aren't
	 * drawn, so they're left out. `point` is in the scene's coordinates, as
	 * the Renderers' `onClick`, `onMouseDown` and `onMouseUp` give it.
	 */
	controllersAt(point: Vector): C[] {
		return drawOrder(this)
			.filter((controller) => {
				if (effectiveStyle(controller).hidden) return false
				const box = drawnBox(controller)
				return (
					point.x >= box.x &&
					point.x <= box.x + box.width &&
					point.y >= box.y &&
					point.y <= box.y + box.height
				)
			})
			.reverse() as C[]
	}

	/**
	 * Every Canvas Issue so far: what the Canvas Renderer has been asked to
	 * draw and can't, once per Controller type and feature, as plain records
	 * that can go straight to JSON. The same as it logs with `console.error`.
	 * Empty under the DOM Renderer, which draws everything.
	 */
	canvasIssues(): CanvasIssue[] {
		return canvasIssuesOf(this)
	}

	private inTick = false
	private solidsAsked = false
	private tickSolids: Rect[] | undefined

	/**
	 * The solid boxes that block Controllers this Tick: where the solids were
	 * as the Tick started, the same list for every Controller that asks, so
	 * don't change it. One that asks first in a Tick gets them as they are
	 * then. Outside a Tick it's `getSolidControllerRects()`, as they are now.
	 */
	solidRectsThisTick(): Rect[] {
		if (!this.inTick) return this.getSolidControllerRects()
		this.solidsAsked = true
		this.tickSolids ??= this.getSolidControllerRects()
		return this.tickSolids
	}

	/** The solid boxes of the Scene's Controllers, as they are now. */
	getSolidControllerRects(): Rect[] {
		const rects: Rect[] = []
		for (const { controller } of this.controllers.get()) {
			if (!(controller.solid && controller.sprite())) continue
			const solid = controller.solid as Accessor<Rect> | Rect | true
			if (solid === true) {
				rects.push({
					x: controller.data.x(),
					y: controller.data.y(),
					width: controller.data.width(),
					height: controller.data.height(),
				})
				continue
			}
			const rect = typeof solid === 'function' ? solid() : solid
			rects.push({
				x: controller.data.x() + rect.x,
				y: controller.data.y() + rect.y,
				width: rect.width,
				height: rect.height,
			})
		}
		return rects
	}

	isActive() {
		return !this.loading.get() && !this.modal.get()
	}

	destroy() {
		clearInterval(this.interval)
		if (this.animationFrame !== undefined) {
			cancelAnimationFrame(this.animationFrame)
		}
		this.refreshJobs = []
		this.tickers.clear()
		this.disposeLookup()
		this.sleep?.dispose()
	}

	setWidth(width: number) {
		this.options.width = width
		this.canvas.get().setWidth(width)
	}

	createCanvas(): Canvas {
		return {
			...createObjectSignal(this.options.width, 'width'),
			...createObjectSignal(this.options.height, 'height'),
			controllers: this.controllers.get,
			...createObjectSignal(this.options.x ?? 0, 'x'),
			...createObjectSignal(this.options.y ?? 0, 'y'),
		}
	}

	async setup() {
		this.options.setup?.(this)
		for (const { controller } of this.controllers.get()) {
			controller.setGame(this)
		}
		this.load()
	}

	async load() {
		this.loading.set(true)
		await this.preloadAssets()
		this.loading.set(false)
	}

	async preloadAssets() {
		const frameAssets = this.controllers
			.get()
			.flatMap(({ controller }) => controller.frames ?? [])
			// Preload whichever variant Sprite will actually render
			.map((frame) => this.resolveAsset(parseFrame(frame).url))

		const imageAssets = [
			...new Set([...frameAssets, ...(this.options.images ?? [])]),
		]
		this.loadingAssetCount.set(0)
		this.loadingAssetTotal.set(imageAssets.length)
		const assetLoaded = () =>
			this.loadingAssetCount.set(this.loadingAssetCount.get() + 1)
		const images = imageAssets.map((path) =>
			new Promise<void>((resolve) => {
				const img = new Image()
				img.src = path
				img.onload = () => assetLoaded() && resolve()
				img.onerror = () => assetLoaded() && resolve()
			}).catch(() => console.error(`Error preloading "${path}"`)),
		)
		await Promise.allSettled(images)
	}
}
