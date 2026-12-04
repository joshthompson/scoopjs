# ScoopJS

A game engine for SolidJS, where Solid components are the game objects.
Extracted from the [Scoop Bus Run Club](https://scoopbus.run) games.
Documentation: https://joshthompson.github.io/scoopjs/

| Package | What it is |
|---|---|
| [`@joshthompson/scoopjs`](packages/core) | Core: Scene, Controller, Sprite, the Renderers and collision |

A game draws its Scene with either Renderer, and switches by mounting the
other: the DOM Renderer, which draws each Sprite as page elements, or the
Canvas Renderer, which paints them all onto one `<canvas>`. See [Choosing a
Renderer](packages/core/README.md#choosing-a-renderer).

Optional extras will be plugin packages next to it (see
[docs/adr/0001](docs/adr/0001-plugins-are-composition.md)).

## Working on it

```sh
pnpm install
pnpm test        # Vitest
pnpm typecheck
pnpm lint        # biome
pnpm build
```

To try a change in a game before it's released, run `pnpm link
~/Projects/scoopjs/packages/core` in the game. The game's Vite config also
needs `resolve.dedupe: ['solid-js']`.

## Releasing

Run `pnpm changeset` with any change worth releasing, and commit the file it
writes. On `main`, the release Action keeps a "Version Packages" PR open, and
merging that PR publishes to GitHub Packages, for now. See [How releases
work](https://joshthompson.github.io/scoopjs/versions#how-releases-work).

Upgrading a game from 0.3: [docs/upgrading-to-0.4.md](docs/upgrading-to-0.4.md).

Words used here: [GLOSSARY.md](GLOSSARY.md).
