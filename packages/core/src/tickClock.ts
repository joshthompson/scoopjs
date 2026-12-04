/**
 * The most Ticks a refresh of the screen catches up on, after one that came
 * late. Past this the rest is let go: the game slows for a moment, rather
 * than spending the next refresh catching up, and being late for it too.
 */
const MOST_TICKS_A_REFRESH = 4

/**
 * The display Tick clock (`tickClock: 'display'`): how many Ticks are due on
 * each refresh of the screen, for Ticks `tickLength` ms long.
 *
 * Time carries over from one refresh to the next, so Ticks keep to real
 * time: 60 a second on any screen, for a `tickLength` of `1000 / 60`. And a
 * Tick due within a quarter of one of a refresh is run on it, early, so a
 * screen refreshing a whole number of times a Tick ticks on the same
 * refreshes every time (every one at 60 Hz, every other one at 120 Hz),
 * though a refresh's timestamp is often a millisecond or more out.
 */
export function createTickClock(tickLength: number) {
	const slack = tickLength / 4
	/** The last refresh's timestamp, if there's been one since it started. */
	let last: number | undefined
	/** The time since the last Tick that's not yet been ticked: a little under 0, after one run early. */
	let owed = 0
	return {
		/**
		 * How many Ticks to run on the refresh at `now`, a timestamp from
		 * `requestAnimationFrame`. None on the first: it only starts the clock.
		 */
		due(now: number) {
			if (last === undefined) {
				last = now
				return 0
			}
			owed += Math.max(0, now - last)
			last = now
			let ticks = 0
			while (owed >= tickLength - slack) {
				if (ticks === MOST_TICKS_A_REFRESH) {
					owed = 0
					break
				}
				ticks++
				owed -= tickLength
			}
			return ticks
		},
		/** Starts it again from the next refresh: after time it wasn't to tick, off the screen. */
		reset() {
			last = undefined
			owed = 0
		},
	}
}
