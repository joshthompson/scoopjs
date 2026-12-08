---
"@joshthompson/scoopjs": minor
---

Controllers asleep cost the Canvas Renderer nothing, and a game's own Controller never sleeps. In a Scene with `sleepBeyond`, the Canvas Renderer no longer reads or paints a Controller that's asleep, nor its Attached Controllers: it's further off the screen than it reaches, as `sleepBeyond` already had to allow for. Whatever changed while it slept is read once it wakes. On a 5,000-Controller level, a Tick and its paint go from about 0.29 ms to 0.11 ms on a laptop. Give a `sleepBeyond` that also covers how far the camera moves in a Tick. A Controller that draws nothing (no Frames, Draw Hook, `children` or Attached Controllers), such as a game's own Controller running the game at 0, 0 and no size, now never sleeps: before, it fell asleep as soon as the camera moved away, and the game stopped. New `scene.isAsleep(controller)`.
