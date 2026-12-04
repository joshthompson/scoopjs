import { describe, expect, it } from 'vitest'
import { styleTranslate } from '../src/geometry'

describe("what a DOM Sprite's own style moves it by, to add where it is", () => {
	it('is nothing without a translate of its own', () => {
		expect(styleTranslate(undefined, 10, 10)).toEqual({ x: 0, y: 0 })
		expect(styleTranslate({ opacity: 0.5 }, 10, 10)).toEqual({ x: 0, y: 0 })
		expect(styleTranslate({ translate: 'none' }, 10, 10)).toEqual({
			x: 0,
			y: 0,
		})
	})

	it("is its translate's lengths, and percentages of the Sprite's size", () => {
		expect(styleTranslate({ translate: '5px' }, 40, 80)).toEqual({ x: 5, y: 0 })
		expect(styleTranslate({ translate: '-50% 25%' }, 40, 80)).toEqual({
			x: -20,
			y: 20,
		})
	})

	it.each([
		['a translate with a z', { translate: '1px 2px 3px' }],
		['a translate worked out by the browser', { translate: 'calc(1px + 2%)' }],
		["a top of the style's own", { top: '4px' }],
		["a left of the style's own", { left: 0 }],
	])('is not to be added to with %s, so top and left place it', (_, style) => {
		expect(styleTranslate(style, 10, 10)).toBeUndefined()
	})
})
