import { describe, expect, it } from 'vitest'
import { createTickClock } from '../src/tickClock'

/**
 * The Ticks due on each of `count` refreshes of a screen at `hz`, each
 * timestamp out by up to `jitter` ms either way, as browsers' are, the same
 * way every run.
 */
function ticksOn(
	hz: number,
	count: number,
	tickLength = 1000 / 60,
	jitter = 0,
) {
	const clock = createTickClock(tickLength)
	let seed = 1
	const random = () => {
		seed = (seed * 16807) % 2147483647
		return seed / 2147483647
	}
	const due: number[] = []
	for (let refresh = 0; refresh <= count; refresh++) {
		const now = 1000 + (refresh * 1000) / hz + (random() * 2 - 1) * jitter
		due.push(clock.due(now))
	}
	// The first only starts the clock
	expect(due[0]).toBe(0)
	return due.slice(1)
}

const sum = (list: number[]) => list.reduce((total, n) => total + n, 0)

describe('createTickClock', () => {
	it('ticks once every refresh at 60 Hz', () => {
		expect(new Set(ticksOn(60, 600))).toEqual(new Set([1]))
	})

	it('ticks on every other refresh at 120 Hz, however its timestamps jitter', () => {
		// As a Mac's 120 Hz screen's were seen to: 7.3 to 9.4 ms apart
		const due = ticksOn(120, 1200, 1000 / 60, 1)
		expect(sum(due)).toBe(600)
		for (let refresh = 0; refresh < due.length; refresh += 2) {
			expect(due[refresh] + due[refresh + 1]).toBe(1)
		}
		// The same one of each two, all along
		expect(new Set(due.filter((_, i) => i % 2 === 0))).toHaveProperty('size', 1)
	})

	it('ticks twice every refresh at 30 Hz, as a phone saving power refreshes', () => {
		expect(new Set(ticksOn(30, 300))).toEqual(new Set([2]))
	})

	it('keeps to real time on a screen that isn’t a multiple of it', () => {
		for (const hz of [90, 144, 75, 59.94]) {
			const due = ticksOn(hz, Math.round(hz * 10), 1000 / 60, 0.5)
			expect(Math.abs(sum(due) - 600)).toBeLessThanOrEqual(1)
			expect(Math.max(...due)).toBeLessThanOrEqual(hz < 60 ? 2 : 1)
		}
	})

	it('ticks 25 times a second for 40 ms Ticks on a 60 Hz screen', () => {
		const due = ticksOn(60, 600, 40)
		expect(sum(due)).toBe(250)
		expect(Math.max(...due)).toBe(1)
	})

	it('catches up on a late refresh, but only so far', () => {
		const clock = createTickClock(10)
		clock.due(0)
		expect(clock.due(30)).toBe(3)
		// A long stall: four, and the rest let go
		expect(clock.due(1000)).toBe(4)
		expect(clock.due(1010)).toBe(1)
	})

	it('starts again after a reset, owing nothing', () => {
		const clock = createTickClock(10)
		clock.due(0)
		clock.reset()
		expect(clock.due(500)).toBe(0)
		expect(clock.due(510)).toBe(1)
	})
})
