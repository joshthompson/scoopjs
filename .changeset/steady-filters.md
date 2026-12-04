---
"@joshthompson/scoopjs": patch
---

The Canvas Renderer draws a colour filter that stays the same once. An image drawn with the same `filter` colour functions for 30 paints in a row is filtered into a copy, and painted from that with no filter, since a browser filters an image again every time it's drawn through a canvas's filter. An animated filter, and a Sprite with a Draw Hook, are drawn as before. Up to 16 million pixels of copies are kept.
