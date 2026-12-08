/**
 * How the Canvas Renderer follows a Scene's Controllers: what it's worked
 * out for each (where it's drawn, how it's styled, where it comes in the
 * draw order), kept until a signal that went into it changes, as the DOM
 * Renderer's Sprites are. A paint then only reads what it kept, so it costs
 * what's on the screen and what's changed, not every Controller there is.
 *
 * Nothing is worked out as signals change, only noted, so a Controller
 * that changes several times between paints is still read once a paint.
 *
 * A volatile Controller isn't followed: it's read afresh every paint, for
 * values that change without a signal saying so. Nor, for a while, is one
 * whose signals turn out to change every paint, since following it then
 * costs more than reading it does.
 *
 * One asleep, in a Scene with `sleepBeyond`, isn't read at all, however
 * it changes: it's further off the screen than it reaches. Whatever's
 * changed is read once it wakes.
 */
import {
	createEffect,
	createMemo,
	createReaction,
	createRoot,
	onCleanup,
	untrack,
} from 'solid-js'
import type { AnyController } from './Controller'
import type { Scene } from './Scene'
import { drawOrder, zIndexOf } from './drawOrder'
import { type Matrix, boxAround, spriteTransform } from './geometry'
import {
	type EffectiveStyle,
	type OwnStyle,
	effectiveStyle,
	ownStyle,
} from './styleTranslator'
import type { Rect } from './types'

/** How a Controller is painted: its style, and where, unless it's hidden. */
export interface Placed {
	style: EffectiveStyle
	/** Its own style, for its Canvas Issues. */
	own: OwnStyle
	/** Its Sprite's transform, and the box around it: not for one that's hidden. */
	m?: Matrix
	box?: Rect
}

/** Works out how a Controller is painted, from the Controller as it is now. */
export function place(controller: AnyController): Placed {
	const style = effectiveStyle(controller)
	const own = ownStyle(controller)
	if (style.hidden) return { style, own }
	const m = spriteTransform(controller)
	// Each part has a box of its own, since one can reach out past its
	// carrier, with all its Draw Hook reaches past its Sprite's
	const { width, height } = controller.sprite()
	return {
		style,
		own,
		m,
		box: boxAround(m, width, height, controller.drawReach),
	}
}

/** Whether a Controller says it's volatile, or else its Scene does. */
export function isVolatile(scene: Scene, controller: AnyController) {
	return controller.volatile ?? scene.options.volatile ?? false
}

/** One Controller, as the Canvas Renderer follows it. */
export interface Followed {
	controller: AnyController
	/**
	 * Whether it's read afresh every paint, come what may: it's volatile, or
	 * something carrying it is, and it's drawn where that is.
	 */
	volatile: boolean
	/** How it's painted, as of the last `order()`. */
	placed: Placed
	/** Its `z-index`, as of the last `order()`. */
	z: number
	/**
	 * Asleep, so not to be painted: what's kept for it may be out of date,
	 * or never have been read at all.
	 */
	asleep: boolean
}

interface Entry extends Followed {
	/** Reads it again, following the signals it reads. */
	track: (read: () => void) => void
	unfollow: () => void
	/** A signal it read has changed since it was last read. */
	stale: boolean
	gone: boolean
	/** The last time round the cast it was in the Scene, and was gone through. */
	seen: number
	listed: number
	/** The last paint it was read again for, and how many running that makes. */
	readAt: number
	streak: number
	/** How many more paints it's read afresh for, without being followed. */
	rest: number
	/** How many it will be, the next time it turns out to be restless. */
	restFor: number
	/** What it's attached to at the top, which sleeps for it: itself if nothing. */
	top: AnyController
	/** Changed while it was asleep, so read once it wakes. */
	deferred: boolean
}

export interface Following {
	/**
	 * Every Controller in the Scene, in the order they're drawn, each brought
	 * up to date first: call it once a paint.
	 */
	order: () => Followed[]
	dispose: () => void
}

// One that's changed for this many paints running is read afresh for the
// next so many, then followed again to see whether it's settled: for twice
// as many paints each time it hasn't. Following one read costs around ten
// times what reading it afresh does, so it only pays for one that's still.
const RESTLESS_AFTER = 2
const REST_FOR = 60
const REST_AT_MOST = 960

/**
 * Follows `scene`'s Controllers until it's disposed of. `mounted` is told
 * each Controller as it comes into the Scene, and `changed` whenever one
 * comes, goes, steps to another Frame, or has a signal it read change.
 */
export function follow(
	scene: Scene,
	mounted: (controller: AnyController) => void,
	changed: () => void,
): Following {
	return createRoot((dispose) => {
		const followed = new Map<AnyController, Entry>()
		let stale: Entry[] = []
		let volatiles: Entry[] = []
		const restless = new Set<Entry>()
		// Those changed while asleep, to read once they wake
		const deferred = new Set<Entry>()
		// Each one the Scene lists, with it and everything attached to it
		let byTop = new Map<AnyController, Entry[]>()
		// The Scene's count of who's fallen asleep and woken, and the cast,
		// as of when each one's `asleep` was last looked at
		let sleepCount = -1
		let sleepCast = -1
		let order: Followed[] = []
		let orderStale = true
		let paint = 0

		const followOne = (controller: AnyController) =>
			createRoot((unfollow) => {
				const entry: Entry = {
					controller,
					volatile: false,
					placed: undefined as unknown as Placed,
					z: 0,
					unfollow,
					stale: true,
					gone: false,
					seen: 0,
					listed: 0,
					readAt: -1,
					streak: 0,
					rest: 0,
					restFor: REST_FOR,
					top: controller,
					asleep: false,
					deferred: false,
					track: createReaction(() => {
						if (entry.gone || entry.stale) return
						entry.stale = true
						stale.push(entry)
						changed()
					}),
				}
				stale.push(entry)
				// A Frame stepping, which on the `'display'` frame clock
				// happens between Ticks
				createEffect(() => {
					controller.currentFrame()
					changed()
				})
				return entry
			})

		const carriedByVolatile = (controller: AnyController) => {
			for (
				let carrier = controller.carrier();
				carrier;
				carrier = carrier.carrier()
			) {
				if (isVolatile(scene, carrier)) return true
			}
			return false
		}

		// Who's in the Scene, with what's kept for each. One taken out and
		// put back is followed, and mounted, again.
		//
		// It follows the Scene's list of Controllers and nothing else: that
		// changes whenever one comes, goes or is attached, which is all that
		// changes who's here or who carries whom. So the rest is read
		// untracked, since following a signal for each of thousands of
		// Controllers costs far more than going through them again. Each
		// time round is counted, and an entry marked with the count it was
		// last seen in, rather than a set made of them all.
		let castCount = 0
		const cast = createMemo(() => {
			const present = scene.getAllControllers()
			const count = ++castCount
			untrack(() => {
				for (const controller of present) {
					const entry = followed.get(controller)
					if (entry) entry.seen = count
				}
				for (const [controller, entry] of followed) {
					if (entry.seen === count) continue
					entry.gone = true
					restless.delete(entry)
					deferred.delete(entry)
					followed.delete(controller)
					entry.unfollow()
				}
				volatiles = []
				byTop = new Map()
				for (const controller of present) {
					let entry = followed.get(controller)
					if (!entry) {
						entry = followOne(controller)
						followed.set(controller, entry)
						mounted(controller)
					}
					// One the Scene lists twice is followed once
					if (entry.listed === count) continue
					entry.listed = count
					entry.seen = count
					// Read here, so one attached to something else is looked at
					// again
					entry.volatile =
						isVolatile(scene, controller) || carriedByVolatile(controller)
					if (entry.volatile) volatiles.push(entry)
					let top = controller
					for (let c = top.carrier(); c; c = c.carrier()) top = c
					entry.top = top
					const family = byTop.get(top)
					if (family) family.push(entry)
					else byTop.set(top, [entry])
				}
			})
			orderStale = true
			return present
		})
		createEffect(() => {
			cast()
			changed()
		})
		onCleanup(() => {
			for (const entry of followed.values()) {
				entry.gone = true
				entry.unfollow()
			}
			followed.clear()
		})

		const read = (entry: Entry) => {
			const placed = place(entry.controller)
			entry.placed = placed
			const z = placed.own.translated.zIndex
			if (z !== entry.z) {
				entry.z = z
				orderStale = true
			}
		}
		const readTracked = (entry: Entry) => {
			entry.stale = false
			entry.track(() => read(entry))
		}

		const z = (controller: AnyController) =>
			followed.get(controller)?.z ?? zIndexOf(controller)
		const inOrder = () => {
			const entries: Followed[] = []
			for (const controller of drawOrder(scene, z)) {
				const entry = followed.get(controller)
				if (entry) entries.push(entry)
			}
			order = entries
		}
		// The draw order is kept too, until a `z-index` changes or the cast
		// does: a Controller coming, going or being attached is all else that
		// goes into it. It's worked out untracked, as the cast is.

		/** Left unread while it's asleep, to be read once it wakes. */
		const defer = (entry: Entry) => {
			entry.stale = true
			entry.deferred = true
			deferred.add(entry)
		}

		/**
		 * Who's asleep, looked at again only when someone's fallen asleep or
		 * woken, or come or gone: those woken read, if they changed while
		 * asleep.
		 */
		const lookForSleepers = () => {
			const count = scene.sleepChanges()
			if (count === sleepCount && castCount === sleepCast) return
			// Only those who've fallen asleep or woken since, if that's known
			const changed =
				castCount === sleepCast
					? scene.sleptOrWokenSince(sleepCount)
					: undefined
			sleepCount = count
			sleepCast = castCount
			if (changed) {
				for (const top of changed) {
					const family = byTop.get(top)
					if (!family) continue
					const asleep = scene.isAsleep(top)
					for (const entry of family) {
						entry.asleep = asleep
						if (!asleep && entry.deferred) wake(entry)
					}
				}
				return
			}
			for (const entry of followed.values()) {
				entry.asleep = scene.isAsleep(entry.top)
			}
			for (const entry of deferred) if (!entry.asleep) wake(entry)
		}

		/** One woken that changed while it was asleep, read as it is now. */
		const wake = (entry: Entry) => {
			deferred.delete(entry)
			entry.deferred = false
			entry.stale = false
			entry.streak = 1
			entry.readAt = paint
			readTracked(entry)
		}

		const upToDate = () => {
			paint++
			cast()
			lookForSleepers()
			const changedSince = stale
			stale = []
			for (const entry of changedSince) {
				if (entry.gone || !entry.stale || entry.deferred) continue
				if (entry.asleep) {
					defer(entry)
					continue
				}
				if (entry.volatile || entry.rest > 0) {
					entry.stale = false
					continue
				}
				if (entry.readAt === paint - 1) entry.streak++
				else {
					// It had settled
					entry.streak = 1
					entry.restFor = REST_FOR
				}
				entry.readAt = paint
				if (entry.streak >= RESTLESS_AFTER) {
					// Read with the others that aren't followed, below
					entry.stale = false
					entry.rest = entry.restFor
					entry.restFor = Math.min(entry.restFor * 2, REST_AT_MOST)
					restless.add(entry)
				} else readTracked(entry)
			}
			for (const entry of volatiles) if (!entry.asleep) read(entry)
			for (const entry of restless) {
				if (entry.volatile) restless.delete(entry)
				else if (entry.asleep) {
					restless.delete(entry)
					entry.rest = 0
					defer(entry)
				} else if (--entry.rest > 0) read(entry)
				else {
					restless.delete(entry)
					entry.streak = 1
					entry.readAt = paint
					readTracked(entry)
				}
			}
			// A volatile Scene's order can change without anything saying so
			if (scene.options.volatile) inOrder()
			else if (orderStale) {
				orderStale = false
				inOrder()
			}
			return order
		}

		return {
			order: () => untrack(upToDate),
			dispose,
		}
	})
}
