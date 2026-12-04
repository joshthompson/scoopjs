---
"@joshthompson/scoopjs": patch
---

The Canvas Renderer paints with far less work of its own, and draws exactly what it drew before. A Controller's style is only read again once it has changed, where it was read several times a paint; the draw order is only sorted again once a Controller has come or gone; a Sprite's transform is worked out without a matrix for every step; and the canvas is only told its alpha, filter, shadow and smoothing where they change from one Sprite to the next. In a race in run-game the engine's own script time is down by about 40%, and on the stress page by about 70%.

A Tick is lighter too: the Frame stepper asks each Controller for its Frames, state and interval once a step rather than twice, and where a Controller was created is only written out if it turns out to have a Canvas Issue, which makes creating one about 30% quicker.
