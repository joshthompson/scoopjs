/**
 * What `createController` keeps of each Controller for the engine itself:
 * the options and data it was made from, so the Canvas Renderer can read
 * one value of its Sprite without the Sprite building the rest, and
 * somewhere to keep what it last made of them. Not part of the public API:
 * a Controller a game builds by hand has none, and is read through its
 * `sprite()` instead.
 */
import { type JSX, createSignal } from 'solid-js'
import type { AnyController, ControllerBaseType } from './Controller'

export interface ControllerParts<Kept = unknown> {
	/** Its options' own `style` and `class`, read as they are now. */
	options: { style?: JSX.CSSProperties; class?: string }
	data: ControllerBaseType
	/** Whatever the style translator last made of its style, for it to keep. */
	style?: Kept
}

// Kept on the Controller itself, where it's found far faster than in a map
// of them, which matters several times a Sprite, every paint. It doesn't
// show up in the Controller's keys, nor is it copied with it.
const parts = Symbol('scoopjs.parts')

export function recordParts(controller: AnyController, kept: ControllerParts) {
	Object.defineProperty(controller, parts, { value: kept })
}

export function partsOf<Kept = unknown>(
	controller: AnyController,
): ControllerParts<Kept> | undefined {
	return (controller as { [parts]?: ControllerParts<Kept> })[parts]
}

// Changed whenever `createController`'s `attach` attaches anything, so a
// Scene can follow this one signal to find out, rather than a signal for
// each of its Controllers' parts: following thousands costs it far more
// than adding or removing one does otherwise.
const [attached, setAttached] = createSignal(undefined, { equals: false })

/** Reads the signal `noteAttached` changes, for whatever's following it. */
export const attachments: () => void = attached

/** Says something made by `createController` has attached a part. */
export function noteAttached() {
	setAttached(undefined)
}
