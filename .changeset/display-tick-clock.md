---
"@joshthompson/scoopjs": minor
---

A Scene can tick on the screen's refresh: `tickClock: 'display'`. Each refresh runs the Ticks due by then, keeping to real time, and the Canvas Renderer paints what they moved in that same refresh. Ticks `1000 / 60` long then land on every refresh at 60 Hz and every other one at 120 Hz, so every Tick is shown; on the default timer, which browsers run to the whole millisecond (62.5 Ticks a second in Chrome), a Tick was drawn over unseen a few times a second. A late refresh catches up on up to four Ticks. New `scene.nextRefresh(job)`, which runs a job at the end of the refresh a Tick's in. The timer stays the default.
