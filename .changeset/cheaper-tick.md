---
"@joshthompson/scoopjs": patch
---

A Tick costs less for every Controller, with nothing behaving any differently. A Controller's `age` is a plain number until something follows it, and a signal from then on, so one that nothing follows no longer writes a signal every Tick. A Controller that can never change Frame, with one Frame or none and no `frame` or `frames` from its data, is no longer stepped. A still Controller's Tick costs less than half what it did, and an animated one's about a sixth less.
