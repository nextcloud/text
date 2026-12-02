/**
 * SPDX-FileCopyrightText: 2023-2024 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { getExtensionField } from '@tiptap/core'
import testEditor from '../testHelpers/testEditor.ts'
import Link from './../../marks/Link.ts'
import Preview from './../../nodes/Preview.js'

const test = testEditor.override('extensions', [Preview, Link])

describe('Preview extension', () => {
	test('exposes toMarkdown function', () => {
		const toMarkdown = getExtensionField(Preview, 'toMarkdown', Preview)
		expect(typeof toMarkdown).toEqual('function')
	})

	test('exposes the toMarkdown function in the prosemirror schema', ({
		editor,
	}) => {
		const preview = editor.schema.nodes.preview
		expect(preview.spec.toMarkdown).toBeDefined()
	})

	test('markdown syntax is preserved through editor', ({ markdownThroughEditor }) => {
		const markdown = '[link](https://example.org (preview))'
		expect(markdownThroughEditor(markdown)).toBe(markdown)
	})

	test('serializes HTML to markdown', ({ editor, serializeMarkdown }) => {
		const markdown = '[link](https://example.org (preview))'
		const link = '<a href="https://example.org" title="preview">link</a>'
		editor.commands.setContent(link)
		expect(serializeMarkdown()).toBe(markdown)
	})

	test('card syntax is preserved through editor', ({ markdownThroughEditor }) => {
		const markdown = '[link](https://example.org (card))'
		expect(markdownThroughEditor(markdown)).toBe(markdown)
	})

	test('detects card links', ({ editor }) => {
		editor.commands.setContent('<a href="https://example.org" title="card">link</a><p>hello</p>')
		const node = editor.state.doc.content.firstChild
		expect(node.type.name).toBe('preview')
		expect(node.attrs.title).toBe('card')
	})

	test('detects links', ({ editor }) => {
		const link = '<a href="https://example.org" title="preview">link</a>'
		editor.commands.setContent(`${link}<p>hello></p>`)
		const node = editor.state.doc.content.firstChild
		expect(node.type.name).toBe('preview')
		expect(node.attrs.title).toBe('preview')
		expect(node.attrs.href).toBe('https://example.org')
	})
})

describe('setPreview Tiptap command', () => {
	/**
	 * Returns range of the first link in the document, or null if no link is found
	 *
	 * @param {object} doc - ProseMirror document
	 */
	function findLinkRange(doc) {
		let from = null
		let to = null

		doc.descendants((node, pos) => {
			if (
				from === null
				&& node.isText
				&& node.marks.some((m) => m.type.name === 'link')
			) {
				from = pos
				to = pos + node.nodeSize
			}
		})
		return { from, to }
	}

	test('returns false on plain text', ({ editor }) => {
		editor.commands.setContent('<p>plain text</p>')
		const result = editor.commands.setPreview()
		expect(result).toBe(false)
	})

	test('converts standalone link with cursor at start', ({ editor }) => {
		editor.commands.setContent('<p><a href="https://example.org">link</a></p>')
		const { from } = findLinkRange(editor.state.doc)
		editor.commands.setTextSelection(from)
		editor.commands.setPreview()
		expect(editor.state.doc.childCount).toBe(1)
		expect(editor.state.doc.firstChild.type.name).toBe('preview')
		expect(editor.state.doc.firstChild.attrs.href).toBe('https://example.org')
	})

	test('uses preview as default display mode', ({ editor }) => {
		editor.commands.setContent('<p><a href="https://example.org">link</a></p>')
		editor.commands.setTextSelection(findLinkRange(editor.state.doc).from)
		editor.commands.setPreview()
		expect(editor.state.doc.firstChild.attrs.title).toBe('preview')
	})

	test('converts link into a card', ({ editor }) => {
		editor.commands.setContent('<p><a href="https://example.org">link</a></p>')
		editor.commands.setTextSelection(findLinkRange(editor.state.doc).from)
		editor.commands.setPreview('card')
		expect(editor.state.doc.firstChild.type.name).toBe('preview')
		expect(editor.state.doc.firstChild.attrs.title).toBe('card')
	})

	test('converts standalone link with cursor at end of link text', ({
		editor,
	}) => {
		editor.commands.setContent('<p><a href="https://example.org">link</a></p>')
		const { to } = findLinkRange(editor.state.doc)
		editor.commands.setTextSelection(to)
		editor.commands.setPreview()
		expect(editor.state.doc.childCount).toBe(1)
		expect(editor.state.doc.firstChild.type.name).toBe('preview')
		expect(editor.state.doc.firstChild.attrs.href).toBe('https://example.org')
	})

	test('splits inline link with text on both sides', ({ editor }) => {
		editor.commands.setContent('<p>before <a href="https://example.org">link</a> after</p>')
		const { to } = findLinkRange(editor.state.doc)
		editor.commands.setTextSelection(to)
		editor.commands.setPreview()
		expect(editor.state.doc.childCount).toBe(3)
		expect(editor.state.doc.child(1).type.name).toBe('preview')
		expect(editor.state.doc.child(1).attrs.href).toBe('https://example.org')
	})

	test('splits inline link with text before only', ({ editor }) => {
		editor.commands.setContent('<p>before <a href="https://example.org">link</a></p>')
		const { to } = findLinkRange(editor.state.doc)
		editor.commands.setTextSelection(to)
		editor.commands.setPreview()
		expect(editor.state.doc.childCount).toBe(2)
		expect(editor.state.doc.child(1).type.name).toBe('preview')
		expect(editor.state.doc.child(1).attrs.href).toBe('https://example.org')
	})

	test('splits inline link with text after only', ({ editor }) => {
		editor.commands.setContent('<p><a href="https://example.org">link</a> after</p>')
		const { to } = findLinkRange(editor.state.doc)
		editor.commands.setTextSelection(to)
		editor.commands.setPreview()
		expect(editor.state.doc.childCount).toBe(2)
		expect(editor.state.doc.firstChild.type.name).toBe('preview')
		expect(editor.state.doc.firstChild.attrs.href).toBe('https://example.org')
	})
})

describe('unsetPreview Tiptap command', () => {
	for (const title of ['preview', 'card']) {
		test(`keeps the link when turning a ${title} into text`, ({ editor, serializeMarkdown }) => {
			editor.commands.setContent(`<a href="https://example.org" title="${title}">example</a>`)
			editor.chain().setTextSelection(1).unsetPreview().run()
			expect(editor.state.doc.firstChild.type.name).toBe('paragraph')
			expect(serializeMarkdown()).toBe('[example](https://example.org)')
		})
	}

	test('leaves the cursor at the start of the link', ({ editor }) => {
		editor.commands.setContent('<a href="https://example.org" title="preview">example</a>')
		editor.chain().setTextSelection(1).unsetPreview().run()
		expect(editor.state.selection.empty).toBe(true)
		expect(editor.state.selection.from).toBe(1)
	})

	test('uses the link as text when the preview has no text', ({ editor, serializeMarkdown }) => {
		editor.commands.setContent({
			type: 'doc',
			content: [{ type: 'preview', attrs: { href: 'https://example.org', title: 'card' } }],
		})
		editor.chain().setTextSelection(1).unsetPreview().run()
		expect(serializeMarkdown()).toBe('<https://example.org>')
	})
})
