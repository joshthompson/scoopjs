import type { Accessor } from 'solid-js'
import type { ControllerBaseType } from './Controller'
import type { Rect } from './types'

export type SolidRectInner = boolean | Rect
/**
 * What of a controller other controllers can't move through: nothing
 * (`false`), its whole size (`true`), or a rect relative to its position.
 */
export type SolidRect = SolidRectInner | Accessor<SolidRectInner>

/** Whether two rects overlap. Touching edges count. */
export function isOverlapping(a: Rect | undefined, b: Rect | undefined) {
	if (!a || !b) return false
	return !(
		a.x + a.width < b.x ||
		a.x > b.x + b.width ||
		a.y + a.height < b.y ||
		a.y > b.y + b.height
	)
}

/**
 * Stops a point (a controller's `x` and `y`) that has just moved from
 * `prevX, prevY` going into any solid controller in its scene, letting it
 * slide along the solid instead.
 */
export function blockBySolids(
	data: ControllerBaseType,
	prevX: number,
	prevY: number,
) {
	const x = data.x()
	const y = data.y()
	if (x === prevX && y === prevY) return

	const rects = data.scene?.solidRectsThisTick() ?? []

	const dx = x - prevX
	const dy = y - prevY

	// STEP 1 — attempt full move
	const t = earliestHit(rects, 0, 0, prevX, prevY, dx, dy)

	if (t === 1) {
		// no collision → accept full move
		return
	}

	// Move up to the point of impact
	const safeT = Math.max(0, t - 0.0001)

	const midX = prevX + dx * safeT
	const midY = prevY + dy * safeT

	data.setX?.(midX)
	data.setY?.(midY)

	// STEP 2 — sliding:
	//
	// Determine which axis was blocked.
	// If collision normal mostly horizontal → block x, keep y.
	// If collision normal mostly vertical → block y, keep x.

	let remainX = dx * (1 - safeT)
	let remainY = dy * (1 - safeT)

	if (Math.abs(hitNormalX) > Math.abs(hitNormalY)) {
		// horizontal collision → cannot continue on X
		remainX = 0
	} else {
		// vertical collision → cannot continue on Y
		remainY = 0
	}

	// STEP 3 — attempt sliding move
	if (remainX !== 0 || remainY !== 0) {
		const t2 = earliestHit(rects, 0, 0, midX, midY, remainX, remainY)

		if (t2 === 1) {
			data.setX?.(midX + remainX)
			data.setY?.(midY + remainY)
		} else {
			const safeT2 = Math.max(0, t2 - 0.0001)
			data.setX?.(midX + remainX * safeT2)
			data.setY?.(midY + remainY * safeT2)
		}
	}
}

/**
 * `blockBySolids` for a controller's whole rect rather than its corner: what
 * a controller made with `blockedBySolid` goes through every tick.
 */
export function blockBySolidsRectPlayer(
	data: ControllerBaseType,
	prevX: number,
	prevY: number,
) {
	let x = data.x()
	let y = data.y()
	const width = data.width?.() ?? 0
	const height = data.height?.() ?? data.width?.() ?? 0

	if (x === prevX && y === prevY) return

	const rects = data.scene?.solidRectsThisTick() ?? []
	const dx = x - prevX
	const dy = y - prevY

	if (dx === 0 && dy === 0) return

	// Each solid grown by the rect's size, so the rect moves as a point
	const tMin = earliestHit(rects, width, height, prevX, prevY, dx, dy)

	// Nothing in the way: the move stands as it is. Otherwise every free move
	// would come up short by the margin below, and set the position for nothing.
	if (tMin === 1) return

	const safeT = Math.max(0, tMin - 0.0001)

	// Move up to collision
	x = prevX + dx * safeT
	y = prevY + dy * safeT
	data.setX?.(x)
	data.setY?.(y)

	// Sliding
	let remainX = dx * (1 - safeT)
	let remainY = dy * (1 - safeT)

	if (Math.abs(hitNormalX) > Math.abs(hitNormalY)) {
		remainX = 0
	} else {
		remainY = 0
	}

	if (remainX !== 0 || remainY !== 0) {
		const tSlideMin = earliestHit(rects, width, height, x, y, remainX, remainY)
		const safeSlideT = Math.max(0, tSlideMin - 0.0001)
		data.setX?.(x + remainX * safeSlideT)
		data.setY?.(y + remainY * safeSlideT)
	}
}

// The normal of the side the last `earliestHit` hit first, and what `sweep`
// found for the last solid it hit. Kept here rather than in an object for
// each hit, as there's a sweep for every solid, for every Controller that
// solids block, every Tick.
let hitNormalX = 0
let hitNormalY = 0
let sweptT = 0
let sweptNormalX = 0
let sweptNormalY = 0

/**
 * How far along a move from (px, py) by (dx, dy) a point first hits any of
 * `rects`, each grown right and down by `growX` and `growY` (a rect's size,
 * to move it as a point), from 0 to just under 1; or 1 if it hits nothing.
 * The side it hits is left in `hitNormalX` and `hitNormalY`. Of two hit at
 * once, the first listed.
 *
 * A solid well clear of the box the move sweeps out is passed over without
 * working out where the move would meet it. Clear by more than the move
 * and its position could be out by in rounding, so the answer is exactly
 * what sweeping every one would give.
 */
function earliestHit(
	rects: Rect[],
	growX: number,
	growY: number,
	px: number,
	py: number,
	dx: number,
	dy: number,
) {
	const slack =
		1e-9 * (1 + Math.abs(px) + Math.abs(py) + Math.abs(dx) + Math.abs(dy))
	const left = Math.min(px, px + dx) - slack
	const right = Math.max(px, px + dx) + slack
	const top = Math.min(py, py + dy) - slack
	const bottom = Math.max(py, py + dy) + slack
	let tMin = 1
	let normalX = 0
	let normalY = 0
	for (let i = 0; i < rects.length; i++) {
		const rect = rects[i]
		const x = rect.x - growX
		const y = rect.y - growY
		const width = rect.width + growX
		const height = rect.height + growY
		if (x > right || x + width < left || y > bottom || y + height < top) {
			continue
		}
		if (sweep(px, py, dx, dy, x, y, width, height) && sweptT < tMin) {
			tMin = sweptT
			normalX = sweptNormalX
			normalY = sweptNormalY
		}
	}
	hitNormalX = normalX
	hitNormalY = normalY
	return tMin
}

/**
 * Whether a point moving from (px, py) by (dx, dy) enters the rect (x, y,
 * width, height) along the way: if so, when, from 0 to 1, and the normal of
 * the side it enters by are left in `sweptT`, `sweptNormalX` and
 * `sweptNormalY`.
 */
function sweep(
	px: number,
	py: number,
	dx: number,
	dy: number,
	x: number,
	y: number,
	width: number,
	height: number,
) {
	let tEntry = Number.NEGATIVE_INFINITY
	let tExit = Number.POSITIVE_INFINITY
	let nx = 0
	let ny = 0

	// X
	if (dx !== 0) {
		const tx1 = (x - px) / dx
		const tx2 = (x + width - px) / dx
		const txEntry = Math.min(tx1, tx2)
		const txExit = Math.max(tx1, tx2)

		if (txEntry > tEntry) {
			tEntry = txEntry
			nx = tx1 < tx2 ? -1 : 1 // normal direction
			ny = 0
		}

		tExit = Math.min(tExit, txExit)
	} else if (px < x || px > x + width) {
		return false
	}

	// Y
	if (dy !== 0) {
		const ty1 = (y - py) / dy
		const ty2 = (y + height - py) / dy
		const tyEntry = Math.min(ty1, ty2)
		const tyExit = Math.max(ty1, ty2)

		if (tyEntry > tEntry) {
			tEntry = tyEntry
			nx = 0
			ny = ty1 < ty2 ? -1 : 1
		}

		tExit = Math.min(tExit, tyExit)
	} else if (py < y || py > y + height) {
		return false
	}

	if (tEntry >= 0 && tEntry <= 1 && tEntry <= tExit) {
		sweptT = tEntry
		sweptNormalX = nx
		sweptNormalY = ny
		return true
	}

	return false
}
