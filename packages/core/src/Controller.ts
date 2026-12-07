import {
	type Accessor,
	type JSX,
	type Setter,
	type Signal,
	createSignal,
	getListener,
} from 'solid-js'
import type { Scene } from './Scene'
import { recordCreation, tracingCreation } from './canvasIssues'
import {
	type SolidRect,
	blockBySolidsRectPlayer,
	isOverlapping,
} from './collision'
import type { Sprite } from './components/Sprite'
import { noteAttached, recordParts } from './controllerParts'
import { type FrameStep, createFrameStepper, frameInterval } from './frames'
import { drawnBox } from './geometry'
import type { Vector } from './types'

type Accessorise<T> = {
	[K in keyof T]: Accessor<T[K]>
}

export type ControllerBaseType = {
	id: string
	type: string
	x: Accessor<Sprite['x']>
	y: Accessor<Sprite['y']>
	setX?: Setter<Sprite['x']>
	setY?: Setter<Sprite['y']>
	scene?: Scene
	style?: Accessor<Sprite['style']>
	width: Accessor<Sprite['width']>
	height: Accessor<number>
	inner?: {
		rotation?: Accessor<number>
		origin?: Accessor<Vector>
		/** Styles for the frame image, without the controllers attached to it. */
		style?: Accessor<JSX.CSSProperties>
	}
	/** Drawn inside the sprite, and drawn again when a signal it reads changes. */
	children?: Accessor<JSX.Element>
} & Partial<Accessorise<Omit<Sprite, 'inner' | 'children'>>>

/** A Controller of any shape, for code that works with every one. */
// biome-ignore lint/suspicious/noExplicitAny: controllers of any shape
export type AnyController = Controller<any>

export interface Controller<CP extends ControllerBaseType> {
	type: string
	id: string
	frames?: Sprite['frames']
	solid: SolidRect
	onEnterFrame: (scene: Scene) => void
	destroy: () => void
	hitTest: (other: AnyController) => boolean
	distanceTo: (x: number, y: number) => number
	direction: (x: number, y: number) => number
	attach: (controller: AnyController) => void
	setGame: (scene: Scene) => void
	data: CP
	sprite: Accessor<Sprite>
	age: Accessor<number>
	childControllers: Accessor<AnyController[]>
	/** The Controller this one is attached to, if it's attached to one. */
	carrier: Accessor<AnyController | undefined>
	/** The Frame its Sprite shows, which is `$currentFrame`. */
	currentFrame: Accessor<number>
	/**
	 * Moves its Frame on by one step of a frame clock, and its Attached
	 * Controllers' with it. The Scene calls this: a game doesn't need to.
	 */
	stepFrame: (step: FrameStep) => void
	/**
	 * Its Draw Hook, with the Controller's own data filled in, for the Canvas
	 * Renderer to call. Only there if it was given one.
	 */
	draw?: (painting: DrawPainting) => void
	/** How far its Draw Hook paints past its box, side by side: see `drawReach`. */
	drawReach?: Reach
	/**
	 * Whether the Canvas Renderer reads it afresh every paint: see
	 * `ControllerProps.volatile`. Its Scene's `volatile` without one.
	 */
	volatile?: boolean
	/** `false` if it never sleeps: see `ControllerProps.sleeps`. */
	sleeps?: boolean
}

/** How far each side of a Sprite's box a Draw Hook paints past it. */
export interface Reach {
	left: number
	top: number
	right: number
	bottom: number
}

/** A `drawReach` as a game gives it: one number for every side, or some sides'. */
export type DrawReach = number | Partial<Reach>

const reachOf = (reach: DrawReach): Reach =>
	typeof reach === 'number'
		? { left: reach, top: reach, right: reach, bottom: reach }
		: {
				left: reach.left ?? 0,
				top: reach.top ?? 0,
				right: reach.right ?? 0,
				bottom: reach.bottom ?? 0,
			}

/** What the Canvas Renderer hands a Controller's Draw Hook. */
export interface DrawPainting {
	/**
	 * Already in the Sprite's own box, with its alpha, filter and shadow set.
	 * On WebKit, which has no canvas `filter`, the colour filters aren't set
	 * on it: only `drawDefault()` is recoloured, and whatever the hook draws
	 * itself isn't.
	 */
	ctx: CanvasRenderingContext2D
	/**
	 * Paints the current Frame into the box, as the Canvas Renderer would,
	 * colour filters and all, on WebKit too.
	 */
	drawDefault: () => void
	/**
	 * An image to draw, through the Scene's Asset Resolver, as a Frame is:
	 * undefined until it's loaded, when the Canvas Renderer paints again.
	 * Each is loaded once, and one that can't be is a Canvas Issue.
	 */
	image: (url: string) => DrawImage | undefined
	$scene: Scene
}

/** An image a Draw Hook can draw, loaded, with its natural size. */
export interface DrawImage {
	image: CanvasImageSource
	width: number
	height: number
}

/** What a Draw Hook is called with. */
export interface DrawData<T extends ControllerBaseType> extends DrawPainting {
	$: T
	$currentFrame: number
}

interface OnEnterFrameData<T extends ControllerBaseType> {
	$: T
	$scene: Scene
	$age: number
	$currentFrame: number
	$controller: Controller<T>
}

interface OnMountData<T extends ControllerBaseType> {
	$: T
	$scene: Scene
	$currentFrame: number
	$controller: Controller<T>
	$ref: HTMLDivElement | undefined
}

export interface ControllerProps<T extends ControllerBaseType> {
	init: () => T
	frames?: Sprite['frames']
	solid?: SolidRect
	blockedBySolid?: boolean
	randomStartFrame?: Sprite['randomStartFrame']
	class?: Sprite['class']
	style?: Sprite['style']
	onEnterFrame?: (data: OnEnterFrameData<T>) => void
	onMount?: (data: OnMountData<T>) => void
	/**
	 * The Draw Hook: paints the Sprite under the Canvas Renderer in place of
	 * its current Frame, for what the Canvas Renderer can't draw from style.
	 * Its Attached Controllers are still painted after it. The DOM Renderer
	 * never calls it. On WebKit, which has no canvas `filter`, the style's
	 * colour filters only recolour what `drawDefault()` paints, not what the
	 * hook draws itself.
	 */
	draw?: (data: DrawData<T>) => void
	/**
	 * How far its Draw Hook paints past its Sprite's box, in the Sprite's own
	 * pixels, so turning with it: one number for every side, or some sides'.
	 * The Canvas Renderer skips a Controller the camera can't see, so art
	 * that reaches well past its box would vanish near the screen's edges.
	 * With this it's painted while any of what it reaches is in view. Only
	 * for painting: what it collides with is still its box.
	 */
	drawReach?: DrawReach
	/**
	 * Has the Canvas Renderer read this Controller afresh every paint, rather
	 * than follow its signals: for one whose values change without a signal
	 * changing, such as an `x` read from a plain object. Everything it
	 * carries is read afresh with it. `false` has it followed in a Scene
	 * that's `volatile`. Its Scene's `volatile` without one.
	 */
	volatile?: boolean
	/**
	 * `false` keeps it awake however far it is from the camera, in a Scene
	 * with `sleepBeyond`: for one that has to keep going out of sight, such
	 * as a rival in a race. Others sleep while they're far off.
	 */
	sleeps?: boolean
}

type ExtractControllerType<T> = T extends Controller<infer A> ? A : never

// How `attach` tells a Controller what's carrying it, without anyone else
// being able to.
const setCarriers = new WeakMap<
	AnyController,
	Setter<AnyController | undefined>
>()

const joinClasses = (...classes: (string | undefined)[]) =>
	classes.filter(Boolean).join(' ')

export function createController<CP extends ControllerBaseType>(
	options: ControllerProps<CP>,
): Controller<CP> {
	// How many Ticks it's had. A plain number until something follows it,
	// such as a part `createConnectedController` moves by it, and a signal
	// from then on: writing a signal every Tick costs half of what a still
	// Controller's `onEnterFrame` does, and most are never followed.
	let ageNow = 0
	let ageFollowed: Signal<number> | undefined
	const age = () => {
		if (!getListener()) return ageNow
		ageFollowed ??= createSignal(ageNow)
		return ageFollowed[0]()
	}
	const onEnterFrame = options.onEnterFrame
	const [childControllers, setChildControllers] = createSignal<AnyController[]>(
		[],
	)
	const [carrier, setCarrier] = createSignal<AnyController | undefined>()
	const data: CP = options.init()
	const frames = () => data.frames?.() ?? options.frames ?? []
	// Stepped here rather than by whatever draws the Sprite, so the Frame is
	// the same whichever Renderer draws it, and `$currentFrame` is exactly
	// the Frame on screen.
	const { currentFrame, step: stepOwnFrame } = createFrameStepper({
		frameCount: () => frames().length,
		frameInterval: () => frameInterval(data.frameInterval?.()),
		playing: () => data.state?.() === 'play',
		frame: () => data.frame?.(),
		randomStartFrame: options.randomStartFrame,
	})
	const stepFrame = (step: FrameStep) => {
		// One with a Frame or none, that the game gives no others nor a
		// `frame` to show, never changes Frame: most scenery. Asked every
		// time, in case the game gives it some later.
		if (data.frames || data.frame || (options.frames?.length ?? 0) > 1) {
			stepOwnFrame(step)
		}
		const parts = childControllers()
		for (let i = 0; i < parts.length; i++) parts[i].stepFrame(step)
	}
	const destroy = () => {}
	const setGame = (scene: Scene) => {
		data.scene = scene
	}
	// Compares where the two are drawn, worked out from the controllers
	// themselves rather than from the page, so a scene behaves the same
	// whatever draws it.
	const hitTest = (other: AnyController) =>
		isOverlapping(drawnBox(controller), drawnBox(other))
	const distanceTo = (x: number, y: number) => {
		return Math.hypot(data.x() - x, data.y() - y)
	}
	const direction = (x: number, y: number) => {
		return Math.atan2(y - data.y(), x - data.x())
	}
	const attach = (part: AnyController) => {
		setChildControllers([...childControllers(), part])
		setCarriers.get(part)?.(controller)
		noteAttached()
	}

	const controller: Controller<CP> = {
		id: data.id,
		type: data.type,
		frames: options.frames,
		solid: options.solid ?? false,
		onEnterFrame: ($scene) => {
			// Where it was, only for one that solids block
			const blocked = options.blockedBySolid
			const prevX = blocked ? data.x() : 0
			const prevY = blocked ? data.y() : 0

			if (onEnterFrame) {
				onEnterFrame({
					$: data,
					$scene,
					$age: age(),
					$currentFrame: currentFrame(),
					$controller: controller,
				})
			}

			if (blocked) blockBySolidsRectPlayer(data, prevX, prevY)
			ageNow++
			ageFollowed?.[1](ageNow)

			const parts = childControllers()
			for (let i = 0; i < parts.length; i++) parts[i].onEnterFrame($scene)
		},
		destroy,
		hitTest,
		distanceTo,
		direction,
		attach,
		setGame,
		age,
		data,
		childControllers,
		carrier,
		currentFrame,
		stepFrame,
		sprite: () => sprite,
	}
	const draw = options.draw
	if (draw) {
		controller.draw = (painting) =>
			draw({ ...painting, $: data, $currentFrame: currentFrame() })
	}
	if (options.drawReach !== undefined) {
		controller.drawReach = reachOf(options.drawReach)
	}
	if (options.volatile !== undefined) controller.volatile = options.volatile
	if (options.sleeps !== undefined) controller.sleeps = options.sleeps
	setCarriers.set(controller, setCarrier)
	// Where it was created, for a Canvas Issue to say. Only the error is
	// kept: its stack is written out if the Controller turns out to have an
	// issue, which costs far more than making it does.
	if (tracingCreation()) recordCreation(controller, new Error())
	recordParts(controller, { options, data })

	// One sprite for the controller's whole life, each of its values worked out
	// when it's read. A sprite then only redoes the parts that read whatever
	// changed: a runner moving doesn't recalculate their frames, their insides
	// or their name.
	const sprite: Sprite = {
		get frames() {
			return frames()
		},
		get frame() {
			return data?.frame?.()
		},
		randomStartFrame: options.randomStartFrame ?? false,
		get class() {
			return joinClasses(options.class, data.class?.())
		},
		get style() {
			return { ...options.style, ...data.style?.() }
		},
		get x() {
			return data.x()
		},
		get y() {
			return data.y()
		},
		get origin() {
			return data.origin?.()
		},
		get xScale() {
			return data.xScale?.() ?? 1
		},
		get yScale() {
			return data.yScale?.() ?? 1
		},
		get width() {
			return data.width()
		},
		get height() {
			return data.height?.() ?? 0
		},
		get parallax() {
			return data.parallax?.() ?? 1
		},
		get rotation() {
			return data.rotation?.() ?? 0
		},
		get state() {
			return data.state?.()
		},
		get frameInterval() {
			return data.frameInterval?.()
		},
		// Left for the sprite to call, so they're redrawn when something they
		// show changes rather than whenever the controller moves.
		children: data.children,
		get inner() {
			return {
				rotation: data.inner?.rotation?.(),
				origin: data.inner?.origin?.(),
				style: data.inner?.style?.(),
			}
		},
		get currentFrame() {
			return currentFrame()
		},
		// `$ref` is passed on unread, since under the Canvas Renderer reading
		// it is a Canvas Issue.
		onMount: (mounted) => {
			options.onMount?.({
				$: data,
				// biome-ignore lint/style/noNonNullAssertion: set before the sprite mounts
				$scene: data.scene!,
				$controller: controller,
				$currentFrame: currentFrame(),
				get $ref() {
					return mounted.$ref
				},
			})
		},
		controllers: childControllers,
	}

	return controller
}

export function createConnectedController<
	C extends AnyController,
	T extends {} = ControllerBaseType,
>(options: {
	type: string | ((baseType: string) => string)
	base: C
	frames?: ControllerProps<ExtractControllerType<C>>['frames']
	offset: Vector
	/** @deprecated The same as `origin`, which wins if both are given. */
	transformOrigin?: Vector
	/** The point it turns and flips about, from its top left: (0, 0) without one. */
	origin?: Vector
	solid?: SolidRect
	width: ($: ExtractControllerType<C>) => number
	height: ($: ExtractControllerType<C>) => number
	x?: ($: ExtractControllerType<C>, $age: number) => number
	y?: ($: ExtractControllerType<C>, $age: number) => number
	xScale?: ($: ExtractControllerType<C>) => number
	rotation?: ($: ExtractControllerType<C>, $age: number) => number
	frameInterval?: ($: ExtractControllerType<C>) => number
	state?: ($: ExtractControllerType<C>) => Sprite['state']
	onEnterFrame?: ControllerProps<
		ExtractControllerType<Controller<T & ControllerBaseType>>
	>['onEnterFrame']
	onMount?: ControllerProps<
		ExtractControllerType<Controller<T & ControllerBaseType>>
	>['onMount']
	/** Its Draw Hook, as `createController`'s `draw`. */
	draw?: ControllerProps<
		ExtractControllerType<Controller<T & ControllerBaseType>>
	>['draw']
	/** How far its Draw Hook paints past its box, as `createController`'s `drawReach`. */
	drawReach?: DrawReach
	/** Read afresh every paint, as `createController`'s `volatile`. */
	volatile?: boolean
	/** Kept awake far from the camera, as `createController`'s `sleeps`. */
	sleeps?: boolean
	frame?: ($: ExtractControllerType<C>) => number
	style?: ($: ExtractControllerType<C>) => JSX.CSSProperties
	randomStartFrame?: boolean
	init?: ($: ExtractControllerType<C>, $age: number) => T
}): Controller<T & ControllerBaseType> {
	// biome-ignore lint/suspicious/noExplicitAny: controllers of any shape
	return createController<any>({
		frames: options.frames,
		randomStartFrame: options.randomStartFrame ?? false,
		// Read from the options, not the data, as for any Controller
		solid: options.solid,
		init() {
			const baseData = options.base.data as ExtractControllerType<C>
			const origin = options.origin ?? options.transformOrigin

			return {
				id: `${options.base.id}-${options.type}`,
				type:
					typeof options.type === 'function'
						? options.type(options.base.type)
						: `${options.base.type}-${options.type}`,

				x: () =>
					options.offset.x +
					(options.x ? options.x(baseData, options.base.age()) : 0),
				y: () =>
					options.offset.y +
					(options.y ? options.y(baseData, options.base.age()) : 0),
				rotation: () => options.rotation?.(baseData, options.base.age()) ?? 0,
				xScale: () => options.xScale?.(baseData) ?? 1,
				origin: () => ({ x: origin?.x ?? 0, y: origin?.y ?? 0 }),
				frame: () => options.frame?.(baseData),
				frameInterval: () => options.frameInterval?.(baseData),
				state: () => options.state?.(baseData),
				// Given the base's data, which a Sprite's own width and height
				// aren't
				width: () => options.width(baseData),
				height: () => options.height(baseData),
				style: () => options.style?.(baseData),
				...options.init?.(baseData, options.base.age()),
			}
		},
		onEnterFrame: options.onEnterFrame,
		onMount: options.onMount,
		draw: options.draw,
		drawReach: options.drawReach,
		volatile: options.volatile,
		sleeps: options.sleeps,
	})
}
