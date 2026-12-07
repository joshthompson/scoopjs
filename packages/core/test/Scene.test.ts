import { createEffect, createRoot, createSignal } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
	type AnyController,
	type ControllerBaseType,
	createController,
} from '../src/Controller'
import { Scene } from '../src/Scene'

/** A controller that moves one to the right every tick. */
function walker(id: string) {
	return createController<ControllerBaseType>({
		init: () => {
			const [x, setX] = createSignal(0)
			const [y, setY] = createSignal(0)
			return {
				id,
				type: 'walker',
				x,
				y,
				setX,
				setY,
				width: () => 10,
				height: () => 10,
			}
		},
		onEnterFrame: ({ $ }) => $.setX?.($.x() + 1),
	})
}

describe('Scene', () => {
	beforeEach(() => vi.useFakeTimers())
	afterEach(() => vi.useRealTimers())

	/** A scene with `controllers` in it, done loading (it has no images). */
	async function scene(...controllers: ReturnType<typeof walker>[]) {
		const created = new Scene('test', {
			width: 100,
			height: 100,
			frameRate: 10,
			setup: (s) => s.addController(...controllers),
		})
		// Loading finishes in microtasks, with no time passing at all.
		await vi.advanceTimersByTimeAsync(0)
		expect(created.loading.get()).toBe(false)
		return created
	}

	it('moves every controller once a tick', async () => {
		const a = walker('a')
		const b = walker('b')
		const s = await scene(a, b)
		vi.advanceTimersByTime(30)
		expect(a.data.x()).toBe(3)
		expect(b.data.x()).toBe(3)
		expect(a.age()).toBe(3)
		s.destroy()
	})

	it('tells whatever follows age as each Controller ages, and only then', async () => {
		const a = walker('a')
		const b = walker('b')
		const s = await scene(a, b)
		vi.advanceTimersByTime(20)
		// Followed only from here, after it's aged untracked
		const ages: number[] = []
		const stop = createRoot((dispose) => {
			createEffect(() => ages.push(a.age()))
			return dispose
		})
		// Read during the Tick, before and after it ages, as it always was
		const seenByB: number[] = []
		const seen = createController<ControllerBaseType>({
			init: () => ({
				id: 'seer',
				type: 'seer',
				x: () => 0,
				y: () => 0,
				width: () => 1,
				height: () => 1,
			}),
			onEnterFrame: () => seenByB.push(a.age()),
		})
		s.removeController('b')
		s.addController(seen, b)
		vi.advanceTimersByTime(30)
		expect(ages).toEqual([2, 3, 4, 5])
		expect(seenByB).toEqual([3, 4, 5])
		expect(b.age()).toBe(5)
		stop()
		s.destroy()
	})

	it('runs its tickers and afterEnterFrames every tick, even paused', async () => {
		const ticker = vi.fn()
		const a = walker('a')
		const s = await scene(a)
		s.tickers.add(ticker)
		s.modal.set('paused')
		vi.advanceTimersByTime(20)
		expect(ticker).toHaveBeenCalledTimes(2)
		expect(a.data.x()).toBe(0)
		s.destroy()
	})

	it("doesn't tick while it's off the screen", async () => {
		const a = walker('a')
		const s = await scene(a)
		s.visible.set(false)
		vi.advanceTimersByTime(50)
		expect(a.data.x()).toBe(0)
		s.visible.set(true)
		vi.advanceTimersByTime(10)
		expect(a.data.x()).toBe(1)
		s.destroy()
	})

	it('stops ticking once destroyed', async () => {
		const a = walker('a')
		const s = await scene(a)
		s.destroy()
		vi.advanceTimersByTime(50)
		expect(a.data.x()).toBe(0)
	})

	it('finds controllers by id and by type, attached ones too', async () => {
		const a = walker('a')
		const child = walker('child')
		a.attach(child)
		const s = await scene(a)
		expect(s.getControllerById('child')).toBe(child)
		expect(s.getControllersByType('walker')).toEqual([a, child])
		s.destroy()
	})

	it('finds Attached Controllers however deep they are', async () => {
		const carrier = walker('carrier')
		const arm = walker('arm')
		const hand = walker('hand')
		arm.attach(hand)
		carrier.attach(arm)
		const s = await scene(carrier)
		expect(s.getAllControllers()).toEqual([carrier, arm, hand])
		expect(s.getControllerById('hand')).toBe(hand)
		expect(s.getControllersByType('walker')).toEqual([carrier, arm, hand])
		s.destroy()
	})

	it('finds a part attached once the carrier is in the Scene', async () => {
		const carrier = walker('carrier')
		const arm = walker('arm')
		const s = await scene(carrier)
		const seen: number[] = []
		createRoot(() =>
			createEffect(() => seen.push(s.getAllControllers().length)),
		)
		carrier.attach(arm)
		arm.attach(walker('hand'))
		expect(s.getAllControllers().map(({ id }) => id)).toEqual([
			'carrier',
			'arm',
			'hand',
		])
		expect(seen).toEqual([1, 2, 3])
		s.destroy()
	})

	it('finds a part attached to a Controller built by hand, its own way', async () => {
		const [parts, setParts] = createSignal<AnyController[]>([])
		const byHand = {
			id: 'by-hand',
			type: 'by-hand',
			setGame: () => {},
			childControllers: parts,
			carrier: () => undefined,
		} as unknown as AnyController
		const s = await scene(byHand as ReturnType<typeof walker>)
		setParts([walker('part')])
		expect(s.getControllerById('part')?.id).toBe('part')
		s.destroy()
	})

	it('finds the first controller with an id, and follows removals', async () => {
		const first = walker('same')
		const second = walker('same')
		const s = await scene(first, second)
		expect(s.getControllerById('same')).toBe(first)
		s.removeController('same')
		expect(s.getControllerById('same')).toBeUndefined()
		expect(s.getControllerById('nobody')).toBeUndefined()
		s.destroy()
	})

	it('adds several controllers in one go, skipping missing ones', async () => {
		const s = await scene()
		const seen: number[] = []
		createRoot(() => createEffect(() => seen.push(s.controllers.get().length)))
		s.addController(walker('a'), undefined, walker('b'))
		expect(seen).toEqual([0, 2])
		expect(s.getControllerById('b')?.data.scene).toBe(s)
		s.destroy()
	})

	it('passes asset URLs through resolveAsset, or leaves them be', () => {
		const plain = new Scene('plain', { width: 1, height: 1 })
		const dressed = new Scene('dressed', {
			width: 1,
			height: 1,
			resolveAsset: (url) => url.replace('.png', '-snow.png'),
		})
		expect(plain.resolveAsset('tree.png')).toBe('tree.png')
		expect(dressed.resolveAsset('tree.png')).toBe('tree-snow.png')
		plain.destroy()
		dressed.destroy()
	})

	describe('blocks Controllers by where its solids were as the Tick started', () => {
		/** Something solid, counting each time it's asked where. */
		function wall(id: string, at: number, onEnterFrame?: () => void) {
			let asked = 0
			const [x, setX] = createSignal(at)
			const controller = createController<ControllerBaseType>({
				solid: () => {
					asked++
					return { x: 0, y: 0, width: 10, height: 10 }
				},
				init: () => ({
					id,
					type: 'wall',
					x,
					y: () => 0,
					setX,
					width: () => 10,
					height: () => 10,
				}),
				onEnterFrame,
			})
			return { controller, asked: () => asked, setX }
		}

		function runner(id: string, y = 0) {
			return createController<ControllerBaseType>({
				blockedBySolid: true,
				init: () => {
					const [x, setX] = createSignal(0)
					const [yNow, setY] = createSignal(y)
					return {
						id,
						type: 'runner',
						x,
						y: yNow,
						setX,
						setY,
						width: () => 10,
						height: () => 10,
					}
				},
				onEnterFrame: ({ $ }) => $.setX?.($.x() + 1),
			})
		}

		it('asking each solid once a Tick, however many Controllers it blocks', async () => {
			const { controller, asked } = wall('wall', 50)
			const s = await scene(
				controller as never,
				runner('a') as never,
				runner('b', 20) as never,
				runner('c', 40) as never,
			)
			vi.advanceTimersByTime(10)
			const first = asked()
			vi.advanceTimersByTime(30)
			expect(asked() - first).toBe(3)
			s.destroy()
		})

		it('not where one has moved to since, earlier in the same Tick', async () => {
			// The wall jumps into the runner's way on the third Tick, before
			// the runner's turn: the runner still moves as if it hadn't.
			let ticks = 0
			const a = runner('a')
			const { controller, setX } = wall('wall', 500, () => {
				if (++ticks === 3) setX(12.5)
			})
			const s = await scene(controller as never, a as never)
			vi.advanceTimersByTime(30)
			expect(a.data.x()).toBe(3)
			s.destroy()
		})

		it('and as they are now from getSolidControllerRects()', async () => {
			const { controller, setX } = wall('wall', 50)
			const s = await scene(controller as never)
			setX(70)
			expect(s.getSolidControllerRects()).toEqual([
				{ x: 70, y: 0, width: 10, height: 10 },
			])
			expect(s.solidRectsThisTick()).toEqual(s.getSolidControllerRects())
			s.destroy()
		})
	})
})

describe('hitTest', () => {
	it("goes by the controllers' own positions, not the page", () => {
		const a = walker('a')
		const b = walker('b')
		expect(a.hitTest(b)).toBe(true)
		b.data.setX?.(11)
		expect(a.hitTest(b)).toBe(false)
	})
})

describe('Scene on the display Tick clock', () => {
	beforeEach(() => vi.useFakeTimers())
	afterEach(() => vi.useRealTimers())

	/**
	 * A scene with `controllers` in it, ticking on the screen's refresh: a
	 * Tick a refresh, the fake timers' refreshes being 16 ms apart.
	 */
	async function scene(...controllers: ReturnType<typeof walker>[]) {
		const created = new Scene('test', {
			width: 100,
			height: 100,
			frameRate: 16,
			tickClock: 'display',
			setup: (s) => s.addController(...controllers),
		})
		await vi.advanceTimersByTimeAsync(0)
		// The first refresh only starts the clock
		vi.advanceTimersToNextFrame()
		return created
	}

	it('ticks once a refresh, with no timer of its own', async () => {
		const a = walker('a')
		const s = await scene(a)
		const x = a.data.x()
		for (let refresh = 0; refresh < 5; refresh++) vi.advanceTimersToNextFrame()
		expect(a.data.x()).toBe(x + 5)
		expect(s.interval).toBe(0)
		s.destroy()
	})

	it('paints what a Tick moved in the same refresh, with nextRefresh', async () => {
		const a = walker('a')
		const s = await scene(a)
		const painted: number[] = []
		s.tickers.add(() => s.nextRefresh(() => painted.push(a.data.x())))
		vi.advanceTimersToNextFrame()
		expect(painted).toEqual([a.data.x()])
		s.destroy()
	})

	it('asks for the next refresh with nextRefresh outside one', async () => {
		const s = await scene()
		const job = vi.fn()
		const cancel = s.nextRefresh(job)
		expect(job).not.toHaveBeenCalled()
		vi.advanceTimersToNextFrame()
		expect(job).toHaveBeenCalledTimes(1)
		s.nextRefresh(job)
		cancel()
		const other = s.nextRefresh(job)
		other()
		vi.advanceTimersToNextFrame()
		expect(job).toHaveBeenCalledTimes(2)
		s.destroy()
	})

	it("doesn't tick off the screen, nor catch up once it's back", async () => {
		const a = walker('a')
		const s = await scene(a)
		const x = a.data.x()
		s.visible.set(false)
		for (let refresh = 0; refresh < 10; refresh++) vi.advanceTimersToNextFrame()
		expect(a.data.x()).toBe(x)
		s.visible.set(true)
		// The clock starts again, then a Tick a refresh
		vi.advanceTimersToNextFrame()
		vi.advanceTimersToNextFrame()
		expect(a.data.x()).toBe(x + 1)
		s.destroy()
	})

	it('stops ticking once destroyed', async () => {
		const a = walker('a')
		const s = await scene(a)
		const x = a.data.x()
		s.destroy()
		for (let refresh = 0; refresh < 5; refresh++) vi.advanceTimersToNextFrame()
		expect(a.data.x()).toBe(x)
	})
})
