---
"@joshthompson/scoopjs": patch
---

Faster, with nothing drawn or blocked any differently. Adding, removing or attaching a Controller costs well under half what it did in a large Scene: the Scene and the Canvas Renderer no longer follow a signal for every Controller to notice it. Controllers that solids block are checked only against the solids near their move, with nothing made for each one. On WebKit, recolouring an image for a colour filter is six times as fast, and a filtered Sprite with a data-URL Frame no longer costs a long string every paint. The Scene's `checkSignals` costs about a third of what it did.
