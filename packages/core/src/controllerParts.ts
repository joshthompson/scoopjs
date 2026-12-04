/**
 * What `createController` keeps of each Controller for the engine itself:
 * the options and data it was made from, so the Canvas Renderer can read
 * one value of its Sprite without the Sprite building the rest, and
 * somewhere to keep what it last made of them. Not part of the public API:
 * a Controller a game builds by hand has none, and is read through its
 * `sprite()` instead.
 */
import type { JSX } from 'solid-js'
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
