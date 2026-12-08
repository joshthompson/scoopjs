import type { LoadedImage } from './canvasPainter'
import type { Matrix } from './geometry'
import type { ColourFilter, EffectiveStyle } from './styleTranslator'

/** A colour filter as the context's own `filter` takes it. */
function cssFilter({ name, amount }: ColourFilter) {
	return name === 'hue-rotate' ? `${name}(${amount}deg)` : `${name}(${amount})`
}

/**
 * A colour filter rounded, so that one animating doesn't recolour a Frame
 * every Tick: to a whole degree for `hue-rotate`, and to 0.01 for the rest.
 */
function rounded({ name, amount }: ColourFilter): ColourFilter {
	const round = name === 'hue-rotate' ? 1 : 100
	return { name, amount: Math.round(amount * round) / round }
}

/** A 3×3 matrix taking a pixel's red, green and blue to new ones. */
type ColourMatrix = [number, number, number][]

/**
 * The matrix for a colour filter, as the Filter Effects spec gives them,
 * worked on red, green and blue as they are, without a linear colour space,
 * as CSS's filter functions are.
 */
function colourMatrix({ name, amount }: ColourFilter): ColourMatrix {
	switch (name) {
		case 'brightness':
			return [
				[amount, 0, 0],
				[0, amount, 0],
				[0, 0, amount],
			]
		case 'saturate': {
			const s = amount
			return [
				[0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s],
				[0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s],
				[0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s],
			]
		}
		case 'sepia': {
			const s = 1 - amount
			return [
				[0.393 + 0.607 * s, 0.769 - 0.769 * s, 0.189 - 0.189 * s],
				[0.349 - 0.349 * s, 0.686 + 0.314 * s, 0.168 - 0.168 * s],
				[0.272 - 0.272 * s, 0.534 - 0.534 * s, 0.131 + 0.869 * s],
			]
		}
		case 'grayscale': {
			const s = 1 - amount
			return [
				[0.2126 + 0.7874 * s, 0.7152 - 0.7152 * s, 0.0722 - 0.0722 * s],
				[0.2126 - 0.2126 * s, 0.7152 + 0.2848 * s, 0.0722 - 0.0722 * s],
				[0.2126 - 0.2126 * s, 0.7152 - 0.7152 * s, 0.0722 + 0.9278 * s],
			]
		}
		case 'hue-rotate': {
			const cos = Math.cos((amount * Math.PI) / 180)
			const sin = Math.sin((amount * Math.PI) / 180)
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

/**
 * Recolours pixels in place, one filter after another. Each step's colours
 * are clamped before the next, as a page's are between filter functions.
 *
 * Every matrix is laid out in one flat array, and nothing is made for each
 * pixel: WebKit, the only engine that recolours this way, makes what's
 * made for a pixel every time, which took six times as long.
 */
export function recolourPixels(
	pixels: Uint8ClampedArray,
	filters: ColourFilter[],
) {
	const steps = filters.length
	const m = new Float64Array(steps * 9)
	for (let s = 0; s < steps; s++) {
		const rows = colourMatrix(filters[s])
		for (let row = 0; row < 3; row++) {
			for (let column = 0; column < 3; column++) {
				m[s * 9 + row * 3 + column] = rows[row][column]
			}
		}
	}
	for (let i = 0; i < pixels.length; i += 4) {
		let r = pixels[i]
		let g = pixels[i + 1]
		let b = pixels[i + 2]
		for (let at = 0; at < steps * 9; at += 9) {
			const red = m[at] * r + m[at + 1] * g + m[at + 2] * b
			const green = m[at + 3] * r + m[at + 4] * g + m[at + 5] * b
			const blue = m[at + 6] * r + m[at + 7] * g + m[at + 8] * b
			r = Math.min(255, Math.max(0, red))
			g = Math.min(255, Math.max(0, green))
			b = Math.min(255, Math.max(0, blue))
		}
		pixels[i] = r
		pixels[i + 1] = g
		pixels[i + 2] = b
	}
}

/**
 * A copy of an image with its colours filtered, or the image itself when it
 * can't be read, as one from another site without CORS can't.
 */
function recolour(loaded: LoadedImage, filters: ColourFilter[]): LoadedImage {
	const { width, height } = loaded
	if (!(width > 0 && height > 0)) return loaded
	const copy = document.createElement('canvas')
	copy.width = width
	copy.height = height
	const context = copy.getContext('2d', { willReadFrequently: true })
	if (!context) return loaded
	context.drawImage(loaded.image, 0, 0, width, height)
	try {
		const pixels = context.getImageData(0, 0, width, height)
		recolourPixels(pixels.data, filters)
		context.putImageData(pixels, 0, 0)
	} catch {
		return loaded
	}
	return { image: copy, width, height }
}

// How many recoloured images are kept. An animated filter makes a new one for
// each value it rounds to, and the ones it's moved on from go first.
const keptCopies = 256

/**
 * How many paints in a row an image has to be drawn with the same colour
 * filters before a filtered copy of it is kept: a filter that's animating
 * changes sooner, and is left to the context. A Scene can repaint between
 * Ticks, so it's more paints than one value of an animated filter lasts.
 */
export const steadyPaints = 30

/**
 * How many pixels of filtered copies are kept, where the context has a
 * `filter` of its own: 64MB of them. Past that, the copies drawn longest ago
 * go, and an image a quarter that size or more is never copied.
 */
export const keptPixels = 16_000_000

/**
 * A copy of an image with the context's own `filter` drawn into it, so it can
 * be painted from then on with no filter at all.
 */
function filtered(
	loaded: LoadedImage,
	filter: string,
): LoadedImage | undefined {
	const { width, height } = loaded
	if (!(width > 0 && height > 0)) return
	const copy = document.createElement('canvas')
	copy.width = width
	copy.height = height
	const context = copy.getContext('2d')
	if (!context) return
	context.filter = filter
	context.drawImage(loaded.image, 0, 0, width, height)
	return { image: copy, width, height }
}

/** One thing kept for an image and a filter on it. */
interface Kept<T> {
	image: LoadedImage
	filter: string
	value: T
}

/**
 * Things kept for an image and a filter on it, the least recently used
 * first. Kept by the image itself, then by the filter, rather than by a
 * string made of the image's URL and the filter: a URL can be a data URL
 * thousands of characters long, and making and finding that string for
 * every filtered Sprite, every paint, cost more than the rest of what's
 * done for it.
 */
class ByImage<T> {
	private byImage = new Map<LoadedImage, Map<string, Kept<T>>>()
	private order = new Set<Kept<T>>()

	get size() {
		return this.order.size
	}

	get(image: LoadedImage, filter: string): T | undefined {
		return this.byImage.get(image)?.get(filter)?.value
	}

	/** `get`, counting it as used now, so it's the last to go. */
	use(image: LoadedImage, filter: string): T | undefined {
		const kept = this.byImage.get(image)?.get(filter)
		if (!kept) return
		this.order.delete(kept)
		this.order.add(kept)
		return kept.value
	}

	set(image: LoadedImage, filter: string, value: T) {
		let filters = this.byImage.get(image)
		if (!filters) {
			filters = new Map()
			this.byImage.set(image, filters)
		}
		const old = filters.get(filter)
		if (old) this.order.delete(old)
		const kept = { image, filter, value }
		filters.set(filter, kept)
		this.order.add(kept)
	}

	delete(image: LoadedImage, filter: string) {
		const filters = this.byImage.get(image)
		const kept = filters?.get(filter)
		if (!filters || !kept) return
		this.order.delete(kept)
		filters.delete(filter)
		if (filters.size === 0) this.byImage.delete(image)
	}

	/** The one used longest ago. */
	oldest(): Kept<T> | undefined {
		return this.order.values().next().value
	}

	clear() {
		this.byImage.clear()
		this.order.clear()
	}
}

// A list of colour filters as the context's `filter` takes it, worked out
// once for each list: a Controller's list stays the same object for as long
// as its style does.
const cssFilters = new WeakMap<ColourFilter[], string>()
function cssOf(colours: ColourFilter[]) {
	let css = cssFilters.get(colours)
	if (css === undefined) {
		css = colours.length ? colours.map(cssFilter).join(' ') : 'none'
		cssFilters.set(colours, css)
	}
	return css
}

// The same list rounded, for recolouring, and what it's kept by
const roundedFilters = new WeakMap<
	ColourFilter[],
	{ colours: ColourFilter[]; key: string }
>()
function roundedOf(colours: ColourFilter[]) {
	let kept = roundedFilters.get(colours)
	if (!kept) {
		const all = colours.map(rounded)
		kept = { colours: all, key: all.map(cssFilter).join(' ') }
		roundedFilters.set(colours, kept)
	}
	return kept
}

/**
 * Puts a Controller's style onto a context, for painting it: its alpha,
 * filter and shadow. Where the context has no `filter`, the colour filters
 * are drawn by recolouring each image instead, once for each rounded value.
 */
export function createFilterApplier(context: CanvasRenderingContext2D) {
	// Asked once. Where a context has no `filter` of its own, as WebKit's
	// hasn't, it's not a string.
	const native = typeof context.filter === 'string'
	// The colour filters set last, rounded, which a context without `filter`
	// keeps here, and what its copies are kept by
	let colours: ColourFilter[] = []
	let coloursKey = ''
	// Recoloured images by image and rounded filters, the least recently
	// used first.
	const copies = new ByImage<LoadedImage>()

	// Where the context does have a `filter`, it still costs the browser far
	// more to draw an image through it than to draw one plainly: every such
	// draw is filtered again. So an image drawn with the same filters paint
	// after paint is filtered once, into a copy, and painted from that.
	//
	// The filters wanted for the Frame about to be painted, when they're left
	// for `image` to set or to do without.
	let pending: string | undefined
	// Which paint this is, to tell paints in a row from paints apart
	let paintCount = 0
	// For each image and filters not yet copied: the last paint it was drawn
	// in, and how many in a row up to then.
	const steady = new ByImage<{ last: number; run: number }>()
	// Filtered copies by image and filters, the least recently used first
	const steadyCopies = new ByImage<LoadedImage>()
	let steadyPixels = 0

	// What was last set on the context, so that nothing is set again to what
	// it is already: most Sprites have no style, and telling the context so
	// for each costs about half what drawing it does. Only good for as long
	// as nothing else sets them, so it's forgotten as each paint starts.
	let known = false
	let alpha = 1
	let filter = 'none'
	let shadowColour = ''
	let shadowX = 0
	let shadowY = 0
	let shadowBlur = 0

	/**
	 * A filtered copy of an image, once it's been drawn with these filters
	 * for enough paints in a row, and if there's room to keep it.
	 */
	const steadyCopy = (loaded: LoadedImage, wanted: string) => {
		const seen = steady.get(loaded, wanted)
		if (!seen) {
			// An animated filter is a new one every Tick: forget them all
			// rather than keep count of every value it's been.
			if (steady.size >= 4096) steady.clear()
			steady.set(loaded, wanted, { last: paintCount, run: 1 })
			return
		}
		if (seen.last !== paintCount) {
			seen.run = seen.last === paintCount - 1 ? seen.run + 1 : 1
			seen.last = paintCount
		}
		if (seen.run < steadyPaints) return
		const pixels = loaded.width * loaded.height
		if (pixels > keptPixels / 4) return
		const copy = filtered(loaded, wanted)
		if (!copy) return
		steady.delete(loaded, wanted)
		steadyCopies.set(loaded, wanted, copy)
		steadyPixels += pixels
		while (steadyPixels > keptPixels) {
			const oldest = steadyCopies.oldest()
			if (!oldest) break
			steadyCopies.delete(oldest.image, oldest.filter)
			steadyPixels -= oldest.value.width * oldest.value.height
		}
		return copy
	}

	return {
		/**
		 * Forgets what's set on the context, so the next `apply` sets all of
		 * it: for the start of a paint, since resizing a canvas resets its
		 * context, and something else may have drawn on it since the last.
		 */
		forget() {
			known = false
			paintCount++
		},

		/**
		 * Sets everything a Controller's style says on the context, and resets
		 * what it doesn't say, so nothing is left from the last Controller.
		 * `m` is the Sprite's transform, and `density` the backing store's
		 * pixels to one of the Renderer's, which takes in the screen's density
		 * and however much CSS scales the canvas, so a shadow is as big as it
		 * would be on the page whatever scales it.
		 *
		 * `frameOnly` says the Controller paints nothing but its Frame, which
		 * `image` is then asked for. Its colour filters are left for `image`
		 * to set, since a Frame drawn from a filtered copy needs none. A Draw
		 * Hook draws what it likes, so its context is always given them.
		 */
		apply(
			style: EffectiveStyle,
			m: Matrix,
			density: number,
			frameOnly = false,
		) {
			if (!known || alpha !== style.alpha) {
				alpha = style.alpha
				context.globalAlpha = alpha
			}
			pending = undefined
			if (native) {
				// Most have none, which needs nothing looked up
				const wanted = style.colours.length ? cssOf(style.colours) : 'none'
				if (frameOnly && wanted !== 'none') {
					pending = wanted
				} else if (!known || filter !== wanted) {
					filter = wanted
					context.filter = wanted
				}
			} else if (style.colours.length === 0) {
				colours = style.colours
			} else {
				const kept = roundedOf(style.colours)
				colours = kept.colours
				coloursKey = kept.key
			}
			// A canvas's shadow isn't moved by its transform, so it's put
			// where the transform would have taken it, as a page's is.
			const { shadow } = style
			const x = shadow ? shadow.x : 0
			const y = shadow ? shadow.y : 0
			const blur = shadow ? shadow.blur : 0
			const colour = shadow?.colour ?? 'rgba(0, 0, 0, 0)'
			const offsetX = density * (m.a * x + m.c * y)
			const offsetY = density * (m.b * x + m.d * y)
			// Nor is its blur the same length. `drop-shadow`'s is the standard
			// deviation of the blur, as an SVG feDropShadow's is, but a canvas
			// blurs by half its `shadowBlur`, so it's given twice as much: the
			// two then match pixel for pixel in Chrome.
			const blurred =
				2 * density * blur * Math.sqrt(Math.abs(m.a * m.d - m.b * m.c))
			if (!known || shadowColour !== colour) {
				shadowColour = colour
				context.shadowColor = colour
			}
			if (!known || shadowX !== offsetX) {
				shadowX = offsetX
				context.shadowOffsetX = offsetX
			}
			if (!known || shadowY !== offsetY) {
				shadowY = offsetY
				context.shadowOffsetY = offsetY
			}
			if (!known || shadowBlur !== blurred) {
				shadowBlur = blurred
				context.shadowBlur = blurred
			}
			known = true
		},

		/**
		 * An image as it should be painted with the colour filters set last:
		 * itself where the context draws them, or else a copy recoloured.
		 * The image is the one the painter keeps for its URL, so the same
		 * image is the same object every time.
		 */
		image(loaded: LoadedImage): LoadedImage {
			if (native) {
				if (pending === undefined) return loaded
				// Drawn most recently, so the last to go
				const copy =
					steadyCopies.use(loaded, pending) ?? steadyCopy(loaded, pending)
				const wanted = copy ? 'none' : pending
				if (!known || filter !== wanted) {
					filter = wanted
					context.filter = wanted
				}
				return copy ?? loaded
			}
			if (colours.length === 0) return loaded
			const kept = copies.use(loaded, coloursKey)
			if (kept) return kept
			const copy = recolour(loaded, colours)
			copies.set(loaded, coloursKey, copy)
			if (copies.size > keptCopies) {
				const oldest = copies.oldest()
				if (oldest) copies.delete(oldest.image, oldest.filter)
			}
			return copy
		},
	}
}
