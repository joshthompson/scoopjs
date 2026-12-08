/**
 * Which of a Scene's Controllers are asleep: far enough outside what the
 * camera sees, in a Scene with `sleepBeyond`, that its Ticks pass them by.
 * One asleep doesn't run its `onEnterFrame` (nor its Attached Controllers
 * theirs), doesn't age, and doesn't step its Frames, as though the Scene
 * were paused for it alone; nor does the Canvas Renderer read or paint it,
 * since it's further off the screen than it reaches. It's still in the
 * Scene in every other way: found by its id and type, and solid.
 *
 * One that draws nothing never sleeps: it has no Frames, Draw Hook,
 * children or Attached Controllers, so where it is says nothing about
 * whether it's seen. That's a game's own Controller, running the game.
 *
 * Finding who's near the camera mustn't cost a pass over every Controller
 * each Tick, or it would cost much of what sleeping saves. So those asleep
 * are filed in a grid by where they are, and only those filed near the
 * camera are looked at, when it moves. Each one's position and size are
 * followed while it sleeps, so one that something else moves is looked at
 * again. One that can't be followed, being volatile, or moving with the
 * camera by parallax, is looked at every Tick, which costs about what
 * ticking a still one does: sleeping saves it its `onEnterFrame` and its
 * Frames.
 *
 * Where a Controller is, here, is its `x`, `y`, `width` and `height`, moved
 * by its parallax: not what its style or its parts reach past that, which
 * `sleepBeyond` has to allow for.
 */
import { createReaction, createRoot, untrack } from 'solid-js'
import type { AnyController } from './Controller'
import type { Scene } from './Scene'
import type { CanvasControllers } from './components/DomRenderer'
import { isVolatile } from './following'

/** The grid's squares, in the Scene's pixels. */
const CELL = 512
// Squares are counted to this many each way from 0, so each has a key
// that's an exact number. Further out they share the last one, which costs
// some looking but gets nothing wrong.
const MOST_CELLS = 2 ** 20
// One that would be filed in more squares than this is looked at every
// Tick instead.
const MOST_CELLS_EACH = 1024
// How often each one awake is looked at, to see whether it's gone far
// enough out to fall asleep: every so many Ticks, a few each Tick. Looking
// costs about half what ticking a still one does, and falling asleep a few
// Ticks late costs nothing. One just come into the Scene is looked at
// straight away, so one added far off never runs.
const FALL_ASLEEP_EVERY = 8

type Listed = CanvasControllers[number]

/** One listing of a Controller in the Scene, as sleeping goes. */
interface Rec {
	listed: Listed
	controller: AnyController
	/** Where it comes in the Scene's list, which is the order it ticks in. */
	index: number
	asleep: boolean
	/** The last time round the list it was in the Scene. */
	seen: number
	/** While it's asleep, where it was as it was filed. */
	x: number
	y: number
	width: number
	height: number
	/** The squares it's filed in: none if it's looked at every Tick. */
	cells: number[] | undefined
	/** Something it read for where it is has changed since it was filed. */
	moved: boolean
	/** Reads where it is, following it. Made the first time it sleeps. */
	track?: (read: () => void) => void
	unfollow?: () => void
}

export interface Sleep {
	/**
	 * The Controllers awake for this Tick, in the order the Scene lists
	 * them, once it's worked out who's woken and who's fallen asleep: call
	 * it once a Tick, as the Tick starts.
	 */
	tick: () => readonly { controller: AnyController }[]
	/** Those awake as of the last `tick()`. */
	awake: () => readonly { controller: AnyController }[]
	/** Whether one the Scene lists, not one attached to another, is asleep. */
	isAsleep: (controller: AnyController) => boolean
	/** A count that goes up whenever anyone falls asleep, wakes, comes or goes. */
	changes: () => number
	/**
	 * Those the Scene lists that have fallen asleep or woken since the count
	 * was `since`; or `undefined` if Controllers have come or gone since, or
	 * it's too long ago to say, when everyone has to be looked at.
	 */
	changedSince: (since: number) => readonly AnyController[] | undefined
	dispose: () => void
}

const cellOf = (at: number) =>
	Math.max(-MOST_CELLS, Math.min(MOST_CELLS - 1, Math.floor(at / CELL)))
const keyOf = (column: number, row: number) =>
	(column + MOST_CELLS) * 2 * MOST_CELLS + (row + MOST_CELLS)

/**
 * Whether a Controller draws nothing, under either Renderer, so it can't
 * be said to be seen or not: a game's own, running the game, as often as
 * not at 0, 0 and no size. Read untracked, as sleeping reads everything.
 */
function drawsNothing(controller: AnyController) {
	return (
		!controller.draw &&
		!controller.data.children &&
		controller.sprite().frames.length === 0 &&
		controller.childControllers().length === 0
	)
}

/** Sleeps `scene`'s Controllers while they're `sleepBeyond` outside what its camera sees. */
export function createSleep(scene: Scene): Sleep {
	let listed: CanvasControllers | undefined
	let recs: Rec[] = []
	let awake: Rec[] = []
	const byListing = new Map<Listed, Rec>()
	const byController = new Map<AnyController, Rec>()
	let changes = 0
	// Who's fallen asleep or woken, from the count after `logFrom` on, each
	// noted with the count it took the count to: started again when anyone
	// comes or goes, and when it's grown long.
	let log: AnyController[] = []
	let logCounts: number[] = []
	let logFrom = 0
	const LOG_MOST = 4096
	const note = (rec: Rec) => {
		log.push(rec.controller)
		logCounts.push(changes + 1)
	}
	const grid = new Map<number, Set<Rec>>()
	const everyTick = new Set<Rec>()
	let moved: Rec[] = []
	let times = 0
	let ticks = 0
	/** Those just come into the Scene, to be looked at this Tick. */
	let fresh: Rec[] = []
	// What it wakes within, as of the last Tick: worked out again only when
	// the camera moves.
	let wakeX = Number.NaN
	let wakeY = Number.NaN
	let wakeRight = Number.NaN
	let wakeBottom = Number.NaN

	// Where the Controller being read is, set by `read`, so reading one
	// makes nothing.
	let x = 0
	let y = 0
	let width = 0
	let height = 0
	let cameraX = 0
	let cameraY = 0
	/** Reads where a Controller is into the above: whether parallax moves it with the camera. */
	const read = (controller: AnyController) => {
		const data = controller.data
		const parallax = data.parallax?.() ?? 1
		x = data.x()
		y = data.y()
		width = data.width()
		height = data.height?.() ?? 0
		if (parallax !== 1) {
			x += cameraX * (1 - parallax)
			y += cameraY * (1 - parallax)
		}
		if (width < 0) {
			x += width
			width = -width
		}
		if (height < 0) {
			y += height
			height = -height
		}
		return parallax !== 1
	}
	const meets = (
		left: number,
		top: number,
		right: number,
		bottom: number,
		atX: number,
		atY: number,
		w: number,
		h: number,
	) => atX <= right && atX + w >= left && atY <= bottom && atY + h >= top

	const unfile = (rec: Rec) => {
		if (rec.cells) {
			for (const key of rec.cells) {
				const cell = grid.get(key)
				if (!cell) continue
				cell.delete(rec)
				if (!cell.size) grid.delete(key)
			}
			rec.cells = undefined
		} else everyTick.delete(rec)
	}

	/**
	 * Files one that's asleep by where it is now, following that unless it
	 * can't be followed.
	 */
	const file = (rec: Rec) => {
		const { controller } = rec
		const volatile = isVolatile(scene, controller)
		let parallaxed: boolean
		if (volatile) parallaxed = read(controller)
		else {
			rec.track ??= createRoot((unfollow) => {
				rec.unfollow = unfollow
				return createReaction(() => {
					if (!rec.asleep || rec.moved) return
					rec.moved = true
					moved.push(rec)
				})
			})
			parallaxed = false
			rec.track(() => {
				parallaxed = read(controller)
			})
		}
		rec.x = x
		rec.y = y
		rec.width = width
		rec.height = height
		const left = cellOf(x)
		const right = cellOf(x + width)
		const top = cellOf(y)
		const bottom = cellOf(y + height)
		const cells = (right - left + 1) * (bottom - top + 1)
		// Also for one that's somewhere that isn't a number
		if (parallaxed || volatile || !(cells <= MOST_CELLS_EACH)) {
			everyTick.add(rec)
			return
		}
		const keys: number[] = []
		for (let column = left; column <= right; column++) {
			for (let row = top; row <= bottom; row++) {
				const key = keyOf(column, row)
				let cell = grid.get(key)
				if (!cell) {
					cell = new Set()
					grid.set(key, cell)
				}
				cell.add(rec)
				keys.push(key)
			}
		}
		rec.cells = keys
	}

	const forget = (rec: Rec) => {
		if (rec.asleep) unfile(rec)
		rec.asleep = false
		rec.unfollow?.()
		rec.unfollow = undefined
		rec.track = undefined
		byListing.delete(rec.listed)
		if (byController.get(rec.controller) === rec) {
			byController.delete(rec.controller)
		}
	}

	/** Catches up with Controllers that have come or gone. */
	const relist = (list: CanvasControllers) => {
		const before = listed
		listed = list
		times++
		changes++
		log = []
		logCounts = []
		logFrom = changes
		// Only added to the end, as `addController` adds them, so the rest
		// are as they were
		let kept = 0
		if (before && before.length <= list.length) {
			while (kept < before.length && list[kept] === before[kept]) kept++
			if (kept < before.length) kept = 0
		}
		if (kept) {
			for (let i = kept; i < list.length; i++) {
				const listing = list[i]
				// Listed twice over, it's the one record
				if (byListing.has(listing)) continue
				const rec = makeRec(listing, i)
				recs.push(rec)
				awake.push(rec)
				fresh.push(rec)
			}
			return
		}
		const all: Rec[] = []
		for (let i = 0; i < list.length; i++) {
			const listing = list[i]
			let rec = byListing.get(listing)
			if (rec?.seen === times) continue
			if (!rec) {
				rec = makeRec(listing, i)
				fresh.push(rec)
			}
			rec.index = i
			rec.seen = times
			all.push(rec)
		}
		for (const rec of recs) if (rec.seen !== times) forget(rec)
		recs = all
		// Those asleep keep their place in the list, and stay asleep
		awake = recs.filter((rec) => !rec.asleep)
	}

	const makeRec = (listing: Listed, index: number): Rec => {
		const rec: Rec = {
			listed: listing,
			controller: listing.controller,
			index,
			asleep: false,
			seen: times,
			x: 0,
			y: 0,
			width: 0,
			height: 0,
			cells: undefined,
			moved: false,
		}
		byListing.set(listing, rec)
		if (!byController.has(listing.controller)) {
			byController.set(listing.controller, rec)
		}
		return rec
	}

	const tick = () =>
		untrack(() => {
			const beyond = Math.max(0, scene.options.sleepBeyond ?? 0)
			// It falls asleep a little further out than it wakes, so one at
			// the edge doesn't keep waking and falling asleep.
			const further = beyond + Math.max(beyond / 2, 32)
			const camera = scene.canvas.get()
			cameraX = camera.x()
			cameraY = camera.y()
			const cameraRight = cameraX + camera.width()
			const cameraBottom = cameraY + camera.height()
			const left = cameraX - beyond
			const top = cameraY - beyond
			const right = cameraRight + beyond
			const bottom = cameraBottom + beyond

			const list = scene.controllers.get()
			if (list !== listed) relist(list)

			const woken: Rec[] = []
			const wake = (rec: Rec) => {
				if (!rec.asleep) return
				unfile(rec)
				rec.asleep = false
				woken.push(rec)
				note(rec)
			}

			// Whoever's filed near the camera, once it's moved
			if (
				left !== wakeX ||
				top !== wakeY ||
				right !== wakeRight ||
				bottom !== wakeBottom
			) {
				wakeX = left
				wakeY = top
				wakeRight = right
				wakeBottom = bottom
				const near: Rec[] = []
				const nearAny = (cell: Set<Rec>) => {
					for (const rec of cell) {
						if (
							meets(
								left,
								top,
								right,
								bottom,
								rec.x,
								rec.y,
								rec.width,
								rec.height,
							)
						) {
							near.push(rec)
						}
					}
				}
				const fromColumn = cellOf(left)
				const toColumn = cellOf(right)
				const fromRow = cellOf(top)
				const toRow = cellOf(bottom)
				// Through the squares near the camera, or, if there are more of
				// those than squares with anyone in, through those
				if ((toColumn - fromColumn + 1) * (toRow - fromRow + 1) > grid.size) {
					for (const cell of grid.values()) nearAny(cell)
				} else {
					for (let column = fromColumn; column <= toColumn; column++) {
						for (let row = fromRow; row <= toRow; row++) {
							const cell = grid.get(keyOf(column, row))
							if (cell) nearAny(cell)
						}
					}
				}
				for (const rec of near) wake(rec)
			}
			// Whoever something's moved, filed again where they are now
			if (moved.length) {
				const changed = moved
				moved = []
				for (const rec of changed) {
					rec.moved = false
					if (!rec.asleep) continue
					unfile(rec)
					file(rec)
					if (
						meets(left, top, right, bottom, rec.x, rec.y, rec.width, rec.height)
					) {
						wake(rec)
					}
				}
			}
			// Whoever can't be followed
			if (everyTick.size) {
				const near: Rec[] = []
				for (const rec of everyTick) {
					read(rec.controller)
					if (meets(left, top, right, bottom, x, y, width, height)) {
						near.push(rec)
					}
				}
				for (const rec of near) wake(rec)
			}

			// Whoever's gone far enough out to fall asleep
			const sleepLeft = cameraX - further
			const sleepTop = cameraY - further
			const sleepRight = cameraRight + further
			const sleepBottom = cameraBottom + further
			let fallen = 0
			const fallsAsleep = (rec: Rec) => {
				if (rec.asleep || rec.controller.sleeps === false) return
				if (drawsNothing(rec.controller)) return
				read(rec.controller)
				if (
					meets(
						sleepLeft,
						sleepTop,
						sleepRight,
						sleepBottom,
						x,
						y,
						width,
						height,
					)
				) {
					return
				}
				rec.asleep = true
				file(rec)
				fallen++
				note(rec)
			}
			for (const rec of fresh) fallsAsleep(rec)
			fresh = []
			const looking = awake
			for (
				let i = ticks++ % FALL_ASLEEP_EVERY;
				i < looking.length;
				i += FALL_ASLEEP_EVERY
			) {
				fallsAsleep(looking[i])
			}

			if (fallen || woken.length) {
				changes++
				if (log.length > LOG_MOST) {
					log = []
					logCounts = []
					logFrom = changes
				}
				// Those still awake, and those woken, in the Scene's order
				woken.sort((a, b) => a.index - b.index)
				const next: Rec[] = []
				let w = 0
				for (const rec of awake) {
					if (rec.asleep) continue
					while (w < woken.length && woken[w].index < rec.index) {
						next.push(woken[w++])
					}
					next.push(rec)
				}
				while (w < woken.length) next.push(woken[w++])
				awake = next
			}
			return awake
		})

	return {
		tick,
		awake: () => awake,
		isAsleep: (controller) => byController.get(controller)?.asleep ?? false,
		changes: () => changes,
		changedSince: (since) => {
			if (since < logFrom) return undefined
			// The first noted after `since`
			let from = logCounts.length
			while (from > 0 && logCounts[from - 1] > since) from--
			return log.slice(from)
		},
		dispose: () => {
			for (const rec of recs) rec.unfollow?.()
			recs = []
			awake = []
			fresh = []
			moved = []
			byListing.clear()
			byController.clear()
			grid.clear()
			everyTick.clear()
		},
	}
}
