import { createSignal } from 'solid-js'
import { describe, expect, it } from 'vitest'
import type { ControllerBaseType } from '../src/Controller'
import type { Scene } from '../src/Scene'
import {
	blockBySolids,
	blockBySolidsRectPlayer,
	isOverlapping,
} from '../src/collision'
import type { Rect } from '../src/types'
import {
	blockBySolidsBefore,
	blockBySolidsRectPlayerBefore,
} from './helpers/collisionBefore'

describe('isOverlapping', () => {
	const a = { x: 0, y: 0, width: 10, height: 10 }

	it('is true for rects that overlap', () => {
		expect(isOverlapping(a, { x: 5, y: 5, width: 10, height: 10 })).toBe(true)
	})

	it('is true for rects that only touch', () => {
		expect(isOverlapping(a, { x: 10, y: 0, width: 10, height: 10 })).toBe(true)
	})

	it('is false for rects apart, on either axis', () => {
		expect(isOverlapping(a, { x: 11, y: 0, width: 10, height: 10 })).toBe(false)
		expect(isOverlapping(a, { x: 0, y: -11, width: 10, height: 10 })).toBe(
			false,
		)
	})

	it('is false when either is missing', () => {
		expect(isOverlapping(a, undefined)).toBe(false)
	})
})

/** A controller's data at `x, y`, in a scene whose only solid is `solids`. */
function mover(x: number, y: number, solids: Rect[], size = 0) {
	const [getX, setX] = createSignal(x)
	const [getY, setY] = createSignal(y)
	const data: ControllerBaseType = {
		id: 'mover',
		type: 'mover',
		x: getX,
		y: getY,
		setX,
		setY,
		width: () => size,
		height: () => size,
		scene: { solidRectsThisTick: () => solids } as unknown as Scene,
	}
	return data
}

const wall = { x: 10, y: -100, width: 10, height: 200 }

describe('blockBySolids', () => {
	it('lets a move through when nothing is in the way', () => {
		const data = mover(0, 0, [wall])
		data.setX?.(5)
		blockBySolids(data, 0, 0)
		expect(data.x()).toBe(5)
	})

	it('stops a point at the wall it would have gone into', () => {
		const data = mover(0, 0, [wall])
		data.setX?.(15)
		blockBySolids(data, 0, 0)
		expect(data.x()).toBeCloseTo(10, 2)
		expect(data.x()).toBeLessThan(10)
	})

	it('slides along a wall it hits at an angle', () => {
		const data = mover(0, 0, [wall])
		data.setX?.(20)
		data.setY?.(20)
		blockBySolids(data, 0, 0)
		expect(data.x()).toBeLessThan(10)
		expect(data.y()).toBeCloseTo(20, 2)
	})
})

describe('blockBySolidsRectPlayer', () => {
	it('lets a move through when nothing is in the way', () => {
		const data = mover(0, 0, [wall], 4)
		data.setX?.(5)
		data.setY?.(3)
		blockBySolidsRectPlayer(data, 0, 0)
		// All of it, not most of it
		expect(data.x()).toBe(5)
		expect(data.y()).toBe(3)
	})

	it('stops a rect at the wall with its far side, not its corner', () => {
		const data = mover(0, 0, [wall], 4)
		data.setX?.(15)
		blockBySolidsRectPlayer(data, 0, 0)
		expect(data.x()).toBeCloseTo(6, 2)
		expect(data.x()).toBeLessThan(6)
	})
})

describe('blocking, made faster', () => {
	/** Numbers from a fixed seed, so a failure can be run again. */
	function seeded(seed: number) {
		let state = seed
		return () => {
			state = (state * 1664525 + 1013904223) % 2 ** 32
			return state / 2 ** 32
		}
	}

	/**
	 * Solids on a grid of whole numbers, and moves that often end exactly on
	 * one's edge or corner, where rounding would show a difference first.
	 */
	function scenarios(seed: number) {
		const random = seeded(seed)
		const whole = (n: number) => Math.round(random() * n)
		const near = (n: number) => (random() < 0.5 ? whole(n) : random() * n)
		return Array.from({ length: 4000 }, () => ({
			solids: Array.from({ length: 1 + whole(12) }, () => ({
				x: whole(60) - 10,
				y: whole(60) - 10,
				width: 1 + whole(15),
				height: 1 + whole(15),
			})),
			from: { x: near(50), y: near(50) },
			by: { x: near(30) - 15, y: near(30) - 15 },
			size: random() < 0.3 ? 0 : 1 + whole(8),
		}))
	}

	it('blocks a rect exactly where it did before', () => {
		let blocked = 0
		for (const { solids, from, by, size } of scenarios(1)) {
			const to = { x: from.x + by.x, y: from.y + by.y }
			const now = mover(to.x, to.y, solids, size)
			const before = mover(to.x, to.y, solids, size)
			blockBySolidsRectPlayer(now, from.x, from.y)
			blockBySolidsRectPlayerBefore(before, from.x, from.y)
			expect([now.x(), now.y()]).toEqual([before.x(), before.y()])
			if (before.x() !== to.x || before.y() !== to.y) blocked++
		}
		// Enough of them hit something to say so
		expect(blocked).toBeGreaterThan(800)
	})

	it('blocks a point exactly where it did before', () => {
		let blocked = 0
		for (const { solids, from, by } of scenarios(2)) {
			const to = { x: from.x + by.x, y: from.y + by.y }
			const now = mover(to.x, to.y, solids)
			const before = mover(to.x, to.y, solids)
			blockBySolids(now, from.x, from.y)
			blockBySolidsBefore(before, from.x, from.y)
			expect([now.x(), now.y()]).toEqual([before.x(), before.y()])
			if (before.x() !== to.x || before.y() !== to.y) blocked++
		}
		expect(blocked).toBeGreaterThan(500)
	})
})
