---
"@joshthompson/scoopjs": minor
---

Five changes for speed, each of which changes when the engine reads a game's values or what it puts on the page. No feature is taken away. To upgrade a game, follow [Upgrading to 0.4](https://joshthompson.github.io/scoopjs/upgrading-to-0.4), which says what to search for and how to fix it.

**The Canvas Renderer follows signals, as the DOM Renderer does.** It keeps where each Controller is drawn, its style and the draw order, and reads a Controller again only when a signal that went into them changes. A value that changes without a signal is no longer seen. Draw Hooks still run every paint. A real race in run-game spends 43% less time in engine and game script (36.3 ms a second down to 20.7), and a paint of a 5,000-Controller level where one in ten moves takes 71% less (3.82 ms down to 1.10). A Scene where everything moves costs what it did.

- To migrate: give a Controller that reads values that aren't signals `volatile: true`, and it's read afresh every paint as before, with everything attached to it. Or make the value a signal.
- `volatile: true` on the Scene does that for every Controller, and keeps 0.3's behaviour exactly. A Controller's own `volatile: false` opts it back in.
- `checkSignals: true` on the Scene, for development, reports each Controller that changes without a signal as a Canvas Issue: `position changed without a signal` or `style changed without a signal`.
- Changing `scene.options.assetOrder` in place after the Scene is made is no longer picked up, except in a volatile Scene.

**The Asset Resolver follows signals under the Canvas Renderer too.** `resolveAsset` is called once for each image, and again when a signal it read changes, where it was called for every Sprite, every paint. To migrate: keep what `resolveAsset` reads in a signal. `checkSignals` reports one that doesn't as `scene.resolveAsset changed without a signal`.

**Solids are read once a Tick.** Every Controller with `blockedBySolid` is checked against one list of solid boxes, made as the Tick starts, where each read every solid for itself. With 200 of them and 300 solids a Tick takes 76% less (3.34 ms down to 0.81). A solid that moves in its own `onEnterFrame` blocks from where it was as the Tick started. `scene.getSolidControllerRects()` still gives them as they are now, and the new `scene.solidRectsThisTick()` gives the Tick's list.

**The DOM Renderer places Sprites with `translate`.** A Sprite's `<div>` has `top: 0px; left: 0px` and its position in `translate`, which the browser moves without laying the page out again: layout for 1,000 moving Sprites goes from 22 ms a second to none. A `translate` in a Controller's `style` is added to it. To migrate: don't read or animate a Sprite's `top` and `left`. A Sprite whose style sets `top`, `left`, or a `translate` that can't be added to, is placed with `top` and `left` as before.

**Where a Controller was created is only kept in development.** A Canvas Issue's `createdAt` and `calledFrom` are there under Vite when the mode isn't `production`, and in Node when `NODE_ENV` isn't. Creating a Controller in a production build takes 63% less (7.7 µs down to 2.8). To migrate: call the new `traceCreation(true)` before creating Controllers, to keep the record anywhere.
