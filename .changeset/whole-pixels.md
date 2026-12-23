---
"@joshthompson/scoopjs": minor
---

- A `pixelated` Canvas Renderer paints at a whole number of the canvas's
  pixels to each of the Scene's, the nearest to its size on the screen, and
  the page scales the canvas the rest of the way. Pixel art a Draw Hook
  fills a pixel at a time no longer shows hairlines between its pixels at a
  density like 2.74, where each edge fell part way across one of the
  canvas's pixels and was blended with what's behind it.
- New `wholePixels` prop, to turn it on without `pixelated`, or off with it.
