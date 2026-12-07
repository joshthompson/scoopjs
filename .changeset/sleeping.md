---
"@joshthompson/scoopjs": minor
---

Controllers can sleep far from the camera. A Scene's new `sleepBeyond` lets a Controller that far outside what the camera sees sleep: its `onEnterFrame` doesn't run, it doesn't age, and its Frames don't step, until the camera comes near. A Tick then costs what's near the camera, not the whole Scene: on a 5,000-Controller level, about 0.3 ms down to a few microseconds on a laptop. A Controller's `sleeps: false` keeps it awake however far off it goes. Nothing sleeps without `sleepBeyond`.
