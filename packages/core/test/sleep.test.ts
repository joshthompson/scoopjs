import { createSignal } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
	type AnyController,
	type ControllerBaseType,
	type ControllerProps,
	createController,
} from '../src/Controller'
import { Scene, type SceneOptions } from '../src/Scene'

/**
 * A 10 by 10 Controller at (`x`, `y`), with four Frames playing, that
 * notes each Tick it runs in.
 */
function thing(
	id: string,
	x: number,
	y = 0,
	options: Partial<ControllerProps<ControllerBaseType>> & {
		parallax?: number
	} = {},
) {
	const [atX, setX] = createSignal(x)
	const [atY, setY] = createSignal(y)
	const ran: number[] = []
	const controller = createController<ControllerBaseType>({
		frames: ['a.png', 'b.png', 'c.png', 'd.png'],
		onEnterFrame: ({ $age }) => ran.push($age),
		...options,
		init: () => ({
			id,
			type: 'thing',
			x: atX,
			y: atY,
			setX,
			setY,
			width: () => 10,
			height: () => 10,
			state: () => 'play',
			frameInterval: () => 10,
			parallax:
				options.parallax === undefined ? undefined : () => options.parallax,
		}),
	})
	return Object.assign(controller, { ran, setX, setY })
}

describe('sleeping', () => {
	beforeEach(() => vi.useFakeTimers())
	afterEach(() => vi.useRealTimers())

	/** A 100 by 100 Scene with 10 ms Ticks, letting Controllers sleep 50 out. */
	async function scene(
		controllers: AnyController[],
		options: Partial<SceneOptions> = {},
	) {
		const created = new Scene('test', {
			width: 100,
			height: 100,
			frameRate: 10,
			sleepBeyond: 50,
			setup: (s) => s.addController(...controllers),
			...options,
		})
		// Loading waits on the Frames' images, which jsdom never loads
		await vi.advanceTimersByTimeAsync(0)
		created.loading.set(false)
		return created
	}

	it("passes by those far off: they don't run, age or step their Frames", async () => {
		const near = thing('near', 120)
		const far = thing('far', 1000)
		const s = await scene([near, far])
		vi.advanceTimersByTime(30)
		expect(near.ran).toEqual([0, 1, 2])
		expect(near.currentFrame()).toBe(3)
		expect(far.ran).toEqual([])
		expect(far.age()).toBe(0)
		expect(far.currentFrame()).toBe(0)
		s.destroy()
	})

	it('wakes them as the camera comes near, and they carry on from where they were', async () => {
		const far = thing('far', 1000)
		const s = await scene([far])
		vi.advanceTimersByTime(20)
		// The camera's right edge 60 short of it: still asleep
		s.canvas.get().setX(840)
		vi.advanceTimersByTime(20)
		expect(far.ran).toEqual([])
		// 40 short: within 50, so awake
		s.canvas.get().setX(860)
		vi.advanceTimersByTime(20)
		expect(far.ran).toEqual([0, 1])
		expect(far.currentFrame()).toBe(2)
		s.destroy()
	})

	it('wakes one that something else moves near at once', async () => {
		const far = thing('far', 1000)
		const s = await scene([far])
		vi.advanceTimersByTime(10)
		far.setX(30)
		vi.advanceTimersByTime(20)
		expect(far.ran).toEqual([0, 1])
		s.destroy()
	})

	it('sleeps one that goes far off within a few Ticks', async () => {
		const leaving = thing('leaving', 0)
		const s = await scene([leaving])
		vi.advanceTimersByTime(10)
		leaving.setX(-500)
		vi.advanceTimersByTime(80)
		const ran = leaving.ran.length
		expect(ran).toBeLessThanOrEqual(9)
		vi.advanceTimersByTime(100)
		expect(leaving.ran.length).toBe(ran)
		expect(leaving.age()).toBe(ran)
		s.destroy()
	})

	it('falls asleep a little further out than it wakes', async () => {
		const edge = thing('edge', 145)
		const s = await scene([edge])
		vi.advanceTimersByTime(10)
		// Woken within 50 of the camera, it's still awake 60 out
		edge.setX(160)
		vi.advanceTimersByTime(100)
		expect(edge.ran).toHaveLength(11)
		edge.setX(400)
		vi.advanceTimersByTime(100)
		const ran = edge.ran.length
		vi.advanceTimersByTime(100)
		expect(edge.ran).toHaveLength(ran)
		s.destroy()
	})

	it('keeps one awake that says it never sleeps', async () => {
		const rival = thing('rival', 5000, 0, { sleeps: false })
		const s = await scene([rival])
		vi.advanceTimersByTime(30)
		expect(rival.ran).toEqual([0, 1, 2])
		s.destroy()
	})

	it("never sleeps one that draws nothing, as a game's own Controller doesn't", async () => {
		const ran: number[] = []
		const game = createController<ControllerBaseType>({
			onEnterFrame: ({ $age }) => ran.push($age),
			init: () => ({
				id: 'game',
				type: 'game',
				x: () => 0,
				y: () => 0,
				width: () => 0,
				height: () => 0,
			}),
		})
		const s = await scene([game])
		s.canvas.get().setX(5000)
		vi.advanceTimersByTime(30)
		expect(ran).toEqual([0, 1, 2])
		expect(s.isAsleep(game)).toBe(false)
		s.destroy()
	})

	it('sleeps one that draws nothing itself but carries something that does', async () => {
		const ran: number[] = []
		const carrier = createController<ControllerBaseType>({
			onEnterFrame: ({ $age }) => ran.push($age),
			init: () => ({
				id: 'carrier',
				type: 'carrier',
				x: () => 1000,
				y: () => 0,
				width: () => 10,
				height: () => 10,
			}),
		})
		const part = thing('part', 1000)
		carrier.attach(part)
		const s = await scene([carrier])
		vi.advanceTimersByTime(30)
		expect(ran).toEqual([])
		expect(s.isAsleep(carrier)).toBe(true)
		expect(s.isAsleep(part)).toBe(true)
		s.destroy()
	})

	it('only sleeps them in a Scene with sleepBeyond', async () => {
		const far = thing('far', 5000)
		const s = await scene([far], { sleepBeyond: undefined })
		vi.advanceTimersByTime(30)
		expect(far.ran).toEqual([0, 1, 2])
		s.destroy()
	})

	it('ticks those awake in the order the Scene lists them, woken or not', async () => {
		const order: string[] = []
		const noting = (id: string, x: number) =>
			thing(id, x, 0, { onEnterFrame: () => order.push(id) })
		const a = noting('a', 0)
		const b = noting('b', 1000)
		const c = noting('c', 20)
		const d = noting('d', 2000)
		const s = await scene([a, b, c, d])
		vi.advanceTimersByTime(10)
		expect(order).toEqual(['a', 'c'])
		order.length = 0
		d.setX(40)
		b.setX(30)
		vi.advanceTimersByTime(10)
		expect(order).toEqual(['a', 'b', 'c', 'd'])
		s.destroy()
	})

	it('sleeps their Attached Controllers with them', async () => {
		const carrier = thing('carrier', 1000)
		const part = thing('part', 0)
		carrier.attach(part)
		const s = await scene([carrier])
		vi.advanceTimersByTime(20)
		expect(part.ran).toEqual([])
		expect(part.currentFrame()).toBe(0)
		carrier.setX(0)
		vi.advanceTimersByTime(20)
		expect(part.ran).toEqual([0, 1])
		s.destroy()
	})

	it('sleeps one added far off, and forgets one taken out', async () => {
		const s = await scene([])
		vi.advanceTimersByTime(10)
		const late = thing('late', 1000)
		const gone = thing('gone', 2000)
		s.addController(late)
		s.addController(gone)
		vi.advanceTimersByTime(10)
		expect(late.ran).toEqual([])
		s.removeController('gone')
		gone.setX(0)
		vi.advanceTimersByTime(10)
		expect(gone.ran).toEqual([])
		late.setX(0)
		vi.advanceTimersByTime(10)
		expect(late.ran).toEqual([0])
		// Put back near the camera, it's awake from the start
		s.addController(gone)
		vi.advanceTimersByTime(10)
		expect(gone.ran).toEqual([0])
		s.destroy()
	})

	it('looks every Tick at one that moves without a signal, if it says it does', async () => {
		const place = { x: 1000 }
		const drifting = createController<ControllerBaseType>({
			volatile: true,
			frames: ['a.png'],
			onEnterFrame: () => ran.push(1),
			init: () => ({
				id: 'drifting',
				type: 'thing',
				x: () => place.x,
				y: () => 0,
				width: () => 10,
				height: () => 10,
			}),
		})
		const ran: number[] = []
		const s = await scene([drifting])
		vi.advanceTimersByTime(20)
		expect(ran).toEqual([])
		place.x = 0
		vi.advanceTimersByTime(10)
		expect(ran).toEqual([1])
		s.destroy()
	})

	it('goes by where parallax leaves one as the camera moves', async () => {
		// With no parallax it moves with the camera, so stays in view
		const sky = thing('sky', 20, 0, { parallax: 0 })
		const s = await scene([sky])
		s.canvas.get().setX(5000)
		vi.advanceTimersByTime(20)
		expect(sky.ran).toEqual([0, 1])
		s.destroy()
	})

	it('goes by the camera’s size as well as where it is', async () => {
		const far = thing('far', 300)
		const s = await scene([far])
		vi.advanceTimersByTime(10)
		expect(far.ran).toEqual([])
		s.canvas.get().setWidth(260)
		vi.advanceTimersByTime(10)
		expect(far.ran).toEqual([0])
		s.destroy()
	})

	it('wakes them however far it reaches, in a Scene that sleeps them a long way off', async () => {
		const far = thing('far', 5e8, 5e8)
		const s = await scene([far], { sleepBeyond: 1e12 })
		far.setX(2e12)
		vi.advanceTimersByTime(10)
		expect(far.ran).toEqual([])
		far.setX(5e11)
		vi.advanceTimersByTime(10)
		expect(far.ran).toEqual([0])
		s.destroy()
	})

	it('still pauses everyone, asleep or not, under a Modal', async () => {
		const near = thing('near', 0)
		const s = await scene([near])
		s.modal.set('paused')
		vi.advanceTimersByTime(20)
		expect(near.ran).toEqual([])
		s.modal.set(undefined)
		vi.advanceTimersByTime(10)
		expect(near.ran).toEqual([0])
		s.destroy()
	})

	it('finds those asleep by id and type, and they still block as solids', async () => {
		const wall = createController<ControllerBaseType>({
			solid: true,
			init: () => ({
				id: 'wall',
				type: 'wall',
				x: () => 3000,
				y: () => 0,
				width: () => 10,
				height: () => 10,
			}),
		})
		const s = await scene([wall])
		vi.advanceTimersByTime(20)
		expect(s.getControllerById('wall')).toBe(wall)
		expect(s.getControllersByType('wall')).toEqual([wall])
		expect(s.getSolidControllerRects()).toEqual([
			{ x: 3000, y: 0, width: 10, height: 10 },
		])
		s.destroy()
	})
})
