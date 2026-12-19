/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/*
 * Property based tests for the markdown round trip.
 *
 * A failure prints the smallest input that breaks the property and the seed to replay it.
 * Run more cases locally with MARKDOWN_PROPERTY_RUNS=100000 and a random seed with MARKDOWN_PROPERTY_SEED=random.
 */

import type { Extensions } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'

import { Editor } from '@tiptap/core'
import * as fc from 'fast-check'
import { describe, expect } from 'vitest'
import { createMarkdownSerializer } from '../extensions/Markdown.js'
import markdownit from '../markdownit/index.ts'
import test from './testHelpers/testEditor.ts'

const numRuns = Number(process.env.MARKDOWN_PROPERTY_RUNS ?? 300)
const seed = process.env.MARKDOWN_PROPERTY_SEED === 'random'
	? undefined
	: Number(process.env.MARKDOWN_PROPERTY_SEED ?? 42)
const timeout = 10_000 + numRuns * 20

// Characters with a meaning in markdown, `$` is left out as text like `$a$` turns into math
const SYNTAX = ['a', ' ', '\n', '*', '_', '`', '#', '-', '+', '>', '[', ']', '(', ')', '!', '|', '\\', '~', '1', '.', '<', '&', '=', ':', '^']

/**
 * Editor that is recreated regularly, as one editor gets slow over thousands of `setContent` calls
 *
 * @param extensions editor extensions
 */
function recyclingEditor(extensions: Extensions) {
	let editor = new Editor({ extensions })
	let uses = 0
	const serializer = createMarkdownSerializer(editor.schema)
	return {
		load(content: string | object) {
			if (++uses % 200 === 0) {
				editor.destroy()
				editor = new Editor({ extensions })
			}
			editor.commands.setContent(content)
			return editor.state.doc
		},
		serialize: (doc: PMNode) => serializer.serialize(doc),
		destroy: () => editor.destroy(),
	}
}

/**
 * Document structure with the attributes that markdown can express
 *
 * @param node document node
 */
function structure(node: PMNode): string {
	if (node.isText) {
		const marks = node.marks.map((m) => m.type.name + (m.attrs.href ? `{${m.attrs.href}}` : '')).sort()
		return (marks.length ? `[${marks.join('+')}]` : '') + JSON.stringify(node.text)
	}
	const attrs = ['level', 'checked', 'start']
		.filter((key) => (node.attrs[key] ?? null) !== null)
		.map((key) => `${key}=${node.attrs[key]}`)
	const children: string[] = []
	node.content.forEach((child) => children.push(structure(child)))
	return `${node.type.name}${attrs.length ? `<${attrs}>` : ''}(${children})`
}

// Tables are covered by the document property, cell splitting edge cases are not covered yet
const markdown = fc.array(fc.oneof(
	{ weight: 4, arbitrary: fc.constantFrom(...SYNTAX) },
	{ weight: 1, arbitrary: fc.constantFrom('- ', '1. ', '> ', '# ', '- [ ] ', '[x](y)', '![i](j)', '\n\n', '    ', '==', '^[n]', '[^1]') },
), { maxLength: 30 }).map((parts) => parts.join(''))

// Words never start or end with whitespace: markdown moves it out of marks
const word = fc.array(fc.constantFrom('a', 'b', ...SYNTAX.filter((c) => !/\s/.test(c))), { minLength: 1, maxLength: 6 })
	.map((chars) => chars.join(''))
const marks = fc.subarray([{ type: 'strong' }, { type: 'em' }, { type: 'strike' }, { type: 'underline' }, { type: 'link', attrs: { href: 'https://example.org/a' } }])
// Marked words are separated by spaces: emphasis delimiters next to word characters
// do not always open or close emphasis (`*~~a~~*a`, `a__a__`)
const inline = fc.array(fc.oneof(
	{ weight: 6, arbitrary: fc.record({ type: fc.constant('text'), text: word, marks }) },
	{ weight: 1, arbitrary: fc.record({ type: fc.constant('text'), text: word.filter((t) => !t.includes('`')), marks: fc.constant([{ type: 'code' }]) }) },
), { minLength: 1, maxLength: 4 })
	.map((nodes) => nodes.flatMap((node, i) => (i ? [{ type: 'text', text: ' ' }, node] : [node])))
const paragraph = inline.map((content) => ({ type: 'paragraph', content }))
const listItems = (type: string) => fc.array(paragraph.map((p) => ({ type, content: [p] })), { minLength: 1, maxLength: 2 })
const emptyParagraph = fc.constant({ type: 'paragraph' })
const block = fc.oneof(
	{ weight: 4, arbitrary: paragraph },
	{ weight: 1, arbitrary: fc.record({ type: fc.constant('heading'), attrs: fc.record({ level: fc.integer({ min: 1, max: 6 }) }), content: inline }) },
	{ weight: 1, arbitrary: paragraph.map((p) => ({ type: 'blockquote', content: [p] })) },
	{ weight: 1, arbitrary: listItems('listItem').map((content) => ({ type: 'bulletList', content })) },
	{ weight: 1, arbitrary: listItems('listItem').map((content) => ({ type: 'orderedList', content })) },
	{ weight: 1, arbitrary: listItems('taskItem').map((content) => ({ type: 'taskList', content })) },
	{ weight: 1, arbitrary: emptyParagraph.map((p) => ({ type: 'taskList', content: [{ type: 'taskItem', content: [p] }] })) },
	{ weight: 1, arbitrary: fc.tuple(word, fc.constantFrom('', '\n', '\n\n')).map(([text, end]) => ({ type: 'codeBlock', content: [{ type: 'text', text: text + end }] })) },
	{ weight: 1, arbitrary: fc.tuple(inline, paragraph).map(([header, cell]) => ({
		type: 'table',
		content: [
			{ type: 'tableHeadRow', content: [{ type: 'tableHeader', content: header }] },
			{ type: 'tableRow', content: [{ type: 'tableCell', content: [cell] }] },
		],
	})) },
)
// Lists next to each other merge in markdown, a paragraph keeps them apart
const doc = fc.array(block, { minLength: 1, maxLength: 3 })
	.map((blocks) => ({ type: 'doc', content: blocks.flatMap((b, i) => (i ? [{ type: 'paragraph', content: [{ type: 'text', text: 'p' }] }, b] : [b])) }))

describe('Markdown round trip', () => {
	test('saving twice gives the same markdown as saving once', async ({ allExtensions }) => {
		const editor = recyclingEditor(allExtensions)
		const save = (input: string) => editor.serialize(editor.load(markdownit.render(input)))

		const short = [...SYNTAX, ...SYNTAX.flatMap((a) => SYNTAX.map((b) => a + b))]
		for (const input of short) {
			const once = save(input)
			expect(save(once), JSON.stringify(input)).toBe(once)
		}

		await fc.assert(fc.property(markdown, (input) => {
			// Inline footnotes are numbered without looking at existing labels like `[^1]`, not covered yet
			fc.pre(!(input.includes('^[') && input.includes('[^')))
			const once = save(input)
			// Emphasis delimiters next to each other do not always pair up again (`***`), not covered yet
			fc.pre(!/[*_]{2}/.test(once.replace(/\\[*_]/g, '')))
			// Whitespace at the end of the document is not kept
			expect(save(once).trimEnd()).toBe(once.trimEnd())
		}), { numRuns, seed })
		editor.destroy()
	}, timeout)

	test('documents read back the same after saving', async ({ allExtensions }) => {
		const editor = recyclingEditor(allExtensions)

		await fc.assert(fc.property(doc, (json) => {
			const before = editor.load(json)
			const expected = structure(before)
			const saved = editor.serialize(before)
			expect(structure(editor.load(markdownit.render(saved))), saved).toBe(expected)
		}), { numRuns, seed })
		editor.destroy()
	}, timeout)
})
