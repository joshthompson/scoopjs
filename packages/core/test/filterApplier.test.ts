import { describe, expect, it } from 'vitest'
import { recolourPixels } from '../src/filterApplier'
import type { ColourFilter } from '../src/styleTranslator'

/**
 * How pixels were recoloured before the loop was made faster, kept to check
 * the faster one against: each filter's matrix as rows, a step at a time.
 */
function recolouredAsBefore(pixels: Uint8ClampedArray, matrices: number[][][]) {
	const clamp = (n: number) => Math.min(255, Math.max(0, n))
	for (let i = 0; i < pixels.length; i += 4) {
		let r = pixels[i]
		let g = pixels[i + 1]
		let b = pixels[i + 2]
		for (const [red, green, blue] of matrices) {
			;[r, g, b] = [
				clamp(red[0] * r + red[1] * g + red[2] * b),
				clamp(green[0] * r + green[1] * g + green[2] * b),
				clamp(blue[0] * r + blue[1] * g + blue[2] * b),
			]
		}
		pixels[i] = r
		pixels[i + 1] = g
		pixels[i + 2] = b
	}
}

/** The Filter Effects spec's matrix for each filter, as `filterApplier` has it. */
function matrixOf({ name, amount }: ColourFilter): number[][] {
	const s = amount
	switch (name) {
		case 'brightness':
			return [
				[s, 0, 0],
				[0, s, 0],
				[0, 0, s],
			]
		case 'saturate':
			return [
				[0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s],
				[0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s],
				[0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s],
			]
		case 'sepia': {
			const t = 1 - s
			return [
				[0.393 + 0.607 * t, 0.769 - 0.769 * t, 0.189 - 0.189 * t],
				[0.349 - 0.349 * t, 0.686 + 0.314 * t, 0.168 - 0.168 * t],
				[0.272 - 0.272 * t, 0.534 - 0.534 * t, 0.131 + 0.869 * t],
			]
		}
		case 'grayscale': {
			const t = 1 - s
			return [
				[0.2126 + 0.7874 * t, 0.7152 - 0.7152 * t, 0.0722 - 0.0722 * t],
				[0.2126 - 0.2126 * t, 0.7152 + 0.2848 * t, 0.0722 - 0.0722 * t],
				[0.2126 - 0.2126 * t, 0.7152 - 0.7152 * t, 0.0722 + 0.9278 * t],
			]
		}
		case 'hue-rotate': {
			const cos = Math.cos((s * Math.PI) / 180)
			const sin = Math.sin((s * Math.PI) / 180)
			return [
				[
					0.213 + cos * 0.787 - sin * 0.213,
					0.715 - cos * 0.715 - sin * 0.715,
					0.072 - cos * 0.072 + sin * 0.928,
				],
				[
					0.213 - cos * 0.213 + sin * 0.143,
					0.715 + cos * 0.285 + sin * 0.14,
					0.072 - cos * 0.072 - sin * 0.283,
				],
				[
					0.213 - cos * 0.213 - sin * 0.787,
					0.715 - cos * 0.715 + sin * 0.715,
					0.072 + cos * 0.928 + sin * 0.072,
				],
			]
		}
	}
}

/** Numbers from a fixed seed, so a failure can be run again. */
function seeded(seed: number) {
	let state = seed
	return () => {
		state = (state * 1664525 + 1013904223) % 2 ** 32
		return state / 2 ** 32
	}
}

describe('recolourPixels', () => {
	it('recolours every pixel exactly as before, through any filters', () => {
		const random = seeded(7)
		const names: ColourFilter['name'][] = [
			'brightness',
			'saturate',
			'sepia',
			'grayscale',
			'hue-rotate',
		]
		for (let round = 0; round < 50; round++) {
			const filters: ColourFilter[] = Array.from(
				{ length: Math.floor(random() * 4) },
				() => {
					const name = names[Math.floor(random() * names.length)]
					const amount =
						name === 'hue-rotate' ? random() * 720 - 360 : random() * 3
					return { name, amount }
				},
			)
			const pixels = new Uint8ClampedArray(64 * 4)
			for (let i = 0; i < pixels.length; i++) {
				pixels[i] = Math.floor(random() * 256)
			}
			const expected = pixels.slice()
			recolouredAsBefore(expected, filters.map(matrixOf))
			recolourPixels(pixels, filters)
			expect(pixels).toEqual(expected)
		}
	})
})
