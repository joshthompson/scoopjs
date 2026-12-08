// Gives every release in Core's CHANGELOG.md a title: a bold line straight
// under its `## x.y.z` heading. Runs after `changeset version`, which writes
// the heading bare.
//
// The title goes under the heading, not in it, because the release Action
// finds a version's notes by a heading that is exactly the version. The docs
// site shows it in the heading (see docs/.vitepress/config.ts).
//
// A release without a title gets the first sentence of its biggest change,
// up to a full stop or colon. Edit it in the Version Packages PR to say what
// the release is about. A release that already has a title is left alone.

import { readFileSync, writeFileSync } from 'node:fs'

const file = new URL('../packages/core/CHANGELOG.md', import.meta.url)
const lines = readFileSync(file, 'utf8').split('\n')
const isVersion = (line) => /^## \d+\.\d+\.\d+\S*$/.test(line)
const nextText = (from) => {
	let i = from
	while (i < lines.length && lines[i].trim() === '') i++
	return i
}

for (let i = 0; i < lines.length; i++) {
	if (!isVersion(lines[i])) continue
	if (lines[nextText(i + 1)]?.startsWith('**')) continue

	// The entries come under "### Major Changes", "### Minor Changes" and
	// "### Patch Changes", biggest first, so the first entry is the biggest.
	let entry
	for (let j = i + 1; j < lines.length && !isVersion(lines[j]); j++) {
		if (lines[j].startsWith('- ')) {
			entry = lines[j]
			break
		}
	}
	if (!entry) continue

	// Drop the PR and commit links before the summary: "- [#1](…) [`abc`](…) - ".
	const summary = entry.replace(/^- (?:\[[^\]]*\]\([^)]*\) )*- /, '- ').slice(2)
	const sentence = summary.split(/(?<=[^.]\.)\s|:\s/)[0].replace(/\.$/, '')
	lines.splice(i + 1, 0, '', `**${sentence}.**`)
}

writeFileSync(file, lines.join('\n'))
