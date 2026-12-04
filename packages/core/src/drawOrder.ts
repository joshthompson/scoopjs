import type { AnyController } from './Controller'
import type { Scene } from './Scene'
import { ownStyle } from './styleTranslator'

/** Where each type first comes in a Scene's `assetOrder`. */
function assetPriorities(scene: Scene) {
	// Looked up once rather than searched for on every comparison
	const assetOrder = new Map<string, number>()
	const types = scene.options.assetOrder
	if (!types) return assetOrder
	let index = 0
	for (const entry of types) {
		// A group of types is as if each were listed in turn
		if (typeof entry === 'string') {
			if (!assetOrder.has(entry)) assetOrder.set(entry, index)
			index++
			continue
		}
		for (const type of entry) {
			if (!assetOrder.has(type)) assetOrder.set(type, index)
			index++
		}
	}
	return assetOrder
}

/**
 * A Scene's own Controllers, not the attached ones, in `assetOrder`: the
 * order the DOM Renderer puts them on the page, the first at the bottom. A
 * type listed earlier is drawn over those after it, and a type that isn't
 * listed over all of them. Otherwise they're in the order they were added.
 */
export function sortByAssetOrder(scene: Scene): AnyController[] {
	const assetOrder = assetPriorities(scene)
	const priority = (type: string) => assetOrder.get(type) ?? -1
	return scene.controllers
		.get()
		.map(({ controller }) => controller)
		.toSorted((a, b) => priority(b.type) - priority(a.type))
}

// Each Scene's Controllers as last sorted by `assetOrder`, with what they
// were sorted by: sorting them is most of the work of a draw order, and a
// paint wants one every display frame, though the answer only changes when
// a Controller comes or goes.
const sorted = new WeakMap<
	Scene,
	{
		controllers: AnyController[]
		priorities: number[]
		ordered: AnyController[]
	}
>()

/**
 * `sortByAssetOrder`, for the draw order: the same answer, but only sorted
 * again once the Controllers, or where `assetOrder` puts any of them, are
 * no longer what they were last time. Not to be changed by whoever asks.
 */
function inAssetOrder(scene: Scene): AnyController[] {
	const assetOrder = assetPriorities(scene)
	const entries = scene.controllers.get()
	const last = sorted.get(scene)
	const count = entries.length
	let same = last !== undefined && last.controllers.length === count
	const controllers: AnyController[] = new Array(count)
	const priorities: number[] = new Array(count)
	for (let i = 0; i < count; i++) {
		const controller = entries[i].controller
		const priority = assetOrder.get(controller.type) ?? -1
		controllers[i] = controller
		priorities[i] = priority
		if (
			same &&
			(last?.controllers[i] !== controller || last.priorities[i] !== priority)
		) {
			same = false
		}
	}
	if (same && last) return last.ordered
	// Sorting is stable, so by where each is in the list, which has its
	// priority beside it, rather than looking each up on every comparison
	const order = controllers.map((_, i) => i)
	order.sort((i, j) => priorities[j] - priorities[i])
	const ordered = order.map((i) => controllers[i])
	sorted.set(scene, { controllers, priorities, ordered })
	return ordered
}

/**
 * Every Controller in a Scene, in the order they're drawn: the first at the
 * bottom, the last on top. By each one's `z-index` as it is now, unless
 * `zIndex` gives it some other way.
 */
export function drawOrder(
	scene: Scene,
	zIndex: (controller: AnyController) => number = zIndexOf,
): AnyController[] {
	const ordered: AnyController[] = []
	// Each Attached Controller straight after its carrier, in the order they
	// were attached, as they're nested inside it on the page. A carrier's
	// `transform` makes it a stacking context there, so its parts' `z-index`
	// only orders them among themselves and the carrier, which counts as 0:
	// a part below 0 goes under its carrier's Frame.
	const add = (carrier: AnyController) => {
		const parts = carrier.childControllers()
		// Most carry nothing, so there's nothing to order them among
		if (parts.length === 0) {
			ordered.push(carrier)
			return
		}
		const level = [{ controller: carrier, z: 0 }]
		for (const part of parts) level.push({ controller: part, z: zIndex(part) })
		for (const { controller } of level.sort(byZIndex)) {
			if (controller === carrier) ordered.push(carrier)
			else add(controller)
		}
	}
	const top = inAssetOrder(scene)
	// Sorting is stable, so there's nothing to sort where no `z-index` is
	// lower than the one before it: which is nearly always, as few have one.
	const zIndexes: number[] = new Array(top.length)
	let inOrder = true
	for (let i = 0; i < top.length; i++) {
		const z = zIndex(top[i])
		zIndexes[i] = z
		if (i > 0 && z < zIndexes[i - 1]) inOrder = false
	}
	if (inOrder) {
		for (let i = 0; i < top.length; i++) add(top[i])
		return ordered
	}
	const byZ = top
		.map((controller, i) => ({ controller, z: zIndexes[i] }))
		.sort(byZIndex)
	for (const { controller } of byZ) add(controller)
	return ordered
}

/** A Controller's style's `z-index`, as it is now. */
export const zIndexOf = (controller: AnyController) =>
	ownStyle(controller).translated.zIndex

/** Lowest `z-index` first. Sorting is stable, so ties stay in order. */
const byZIndex = (a: { z: number }, b: { z: number }) => a.z - b.z
