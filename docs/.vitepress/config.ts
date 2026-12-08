import { readFileSync } from 'node:fs'
import { type MarkdownRenderer, defineConfig } from 'vitepress'

// The version in the nav is Core's own, read at build time, so a release
// shows on the site without anyone remembering to change it here.
const { version } = JSON.parse(
	readFileSync(
		new URL('../../packages/core/package.json', import.meta.url),
		'utf8',
	),
) as { version: string }

const repo = 'https://github.com/joshthompson/scoopjs'

// On the Changelog, a release's title is the bold line under its
// `## x.y.z` heading (scripts/title-releases.mjs writes it there, since the
// release Action needs the heading to be just the version). This moves it
// into the heading, "0.4.0 — Faster, by reading less", so the outline shows
// it too. It runs after the anchors are made, so links to #_0-4-0 still work
// and the anchor link stays last.
function titleReleases(md: MarkdownRenderer) {
	md.core.ruler.push('release-titles', (state) => {
		if (state.env.relativePath === 'changelog.md') moveTitles(state)
	})
}
type State = Parameters<
	Parameters<MarkdownRenderer['core']['ruler']['push']>[1]
>[0]
function moveTitles(state: State) {
	const t = state.tokens
	for (let i = 0; i + 5 < t.length; i++) {
		const [open, heading, , para, body, close] = t.slice(i, i + 6)
		if (open.type !== 'heading_open' || open.tag !== 'h2') continue
		if (!/^\d+\.\d+\.\d+\S*$/.test(heading.content)) continue
		if (para.type !== 'paragraph_open' || close.type !== 'paragraph_close')
			continue
		// The paragraph is only bold, perhaps with empty text either side.
		const parts = (body.children ?? []).filter(
			(p) => !(p.type === 'text' && p.content === ''),
		)
		const end = parts.findIndex((p) => p.type === 'strong_close')
		if (parts[0]?.type !== 'strong_open' || end !== parts.length - 1) continue
		const title = parts.slice(1, -1)
		const last = title.at(-1)
		if (last?.type === 'text') last.content = last.content.replace(/\.$/, '')
		// After the version, before the anchor link the heading already has.
		const dash = new state.Token('text', '', 0)
		dash.content = ' — '
		heading.children?.splice(1, 0, dash, ...title)
		t.splice(i + 3, 3)
	}
}

export default defineConfig({
	title: 'ScoopJS',
	description:
		'A game engine for SolidJS, where Solid components are the game objects',
	// A project site: https://joshthompson.github.io/scoopjs/
	base: '/scoopjs/',
	lang: 'en-GB',
	markdown: {
		config(md) {
			titleReleases(md)
		},
	},
	themeConfig: {
		nav: [
			{
				text: 'Guide',
				link: '/getting-started',
				activeMatch: '^/(getting-started|guide/)',
			},
			{ text: 'Renderers', link: '/renderers/', activeMatch: '^/renderers/' },
			{ text: 'API', link: '/api' },
			{
				text: `v${version}`,
				items: [
					{ text: 'Versions', link: '/versions' },
					{ text: 'Changelog', link: '/changelog' },
				],
			},
		],
		sidebar: [
			{
				text: 'Introduction',
				items: [
					{ text: 'What ScoopJS is', link: '/' },
					{ text: 'Getting started', link: '/getting-started' },
				],
			},
			{
				text: 'Guide',
				items: [
					{ text: 'Scenes', link: '/guide/scenes' },
					{ text: 'Controllers', link: '/guide/controllers' },
					{ text: 'Attached Controllers', link: '/guide/attached-controllers' },
					{ text: 'Sprites and Frames', link: '/guide/sprites-and-frames' },
					{ text: 'Collision', link: '/guide/collision' },
					{ text: 'Input', link: '/guide/input' },
					{ text: 'Assets', link: '/guide/assets' },
					{ text: 'Plugins', link: '/guide/plugins' },
				],
			},
			{
				text: 'Renderers',
				items: [
					{ text: 'Choosing a Renderer', link: '/renderers/' },
					{ text: 'DOM Renderer', link: '/renderers/dom-renderer' },
					{ text: 'Canvas Renderer', link: '/renderers/canvas-renderer' },
					{ text: 'Draw Hooks', link: '/renderers/draw-hooks' },
					{ text: 'Canvas Issues', link: '/renderers/canvas-issues' },
					{
						text: 'Moving to the Canvas Renderer',
						link: '/renderers/moving-to-canvas',
					},
				],
			},
			{
				text: 'Reference',
				items: [
					{ text: 'API', link: '/api' },
					{ text: 'Glossary', link: '/glossary' },
				],
			},
			{
				text: 'Project',
				items: [
					{ text: 'Versions', link: '/versions' },
					{ text: 'Upgrading to 0.4', link: '/upgrading-to-0.4' },
					{ text: 'Changelog', link: '/changelog' },
					{
						text: 'Decisions',
						link: '/adr/',
						collapsed: false,
						items: [
							{
								text: '0001: Plugins are composition',
								link: '/adr/0001-plugins-are-composition',
							},
							{
								text: '0002: The Canvas Renderer translates or reports',
								link: '/adr/0002-canvas-renderer-translates-or-reports',
							},
						],
					},
				],
			},
		],
		socialLinks: [{ icon: 'github', link: repo }],
		editLink: {
			pattern: `${repo}/edit/main/docs/:path`,
			text: 'Edit this page on GitHub',
		},
		search: { provider: 'local' },
		outline: { level: [2, 3] },
		footer: {
			message: 'Released under the MIT Licence.',
		},
	},
})
