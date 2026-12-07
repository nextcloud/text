/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { Slice } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { describe, expect } from 'vitest'
import test from '../testHelpers/testEditor.ts'

const img = '<img src=".attachments.1/sheet.xlsx" alt="sheet.xlsx">'

/**
 * Names of the node types in the document, by depth
 *
 * @param editor - the editor
 * @param editor.state - its state
 */
function types(editor: { state: { doc: { descendants: (f: (node: { type: { name: string } }) => void) => void } } }) {
	const names: string[] = []
	editor.state.doc.descendants((node) => {
		names.push(node.type.name)
	})
	return names
}

describe('ImageInline', () => {
	test('pasted alone in a paragraph becomes a block image', ({ editor, serializeMarkdown }) => {
		editor.commands.setContent('<p></p>')
		editor.view.pasteHTML(img)
		expect(types(editor)).toEqual(['image', 'paragraph'])
		expect(serializeMarkdown()).toBe('![sheet.xlsx](.attachments.1/sheet.xlsx)')
	})

	test('dropped alone in a paragraph becomes a block image', ({ editor }) => {
		editor.commands.setContent('<p></p>')
		const node = editor.schema.nodes.imageInline!.create({ src: '.attachments.1/sheet.xlsx', alt: 'sheet.xlsx' })
		const slice = new Slice(editor.schema.nodes.paragraph!.create(null, node).content, 0, 0)
		editor.view.dispatch(editor.state.tr.replaceSelection(slice).setMeta('uiEvent', 'drop'))
		expect(types(editor)).toEqual(['image', 'paragraph'])
	})

	test('pasted into text stays inline', ({ editor }) => {
		editor.commands.setContent('<p>foo bar</p>')
		editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 4)))
		editor.view.pasteHTML(img)
		expect(types(editor)).toEqual(['paragraph', 'text', 'imageInline', 'text'])
	})

	test('stays inline when not pasted', ({ editor }) => {
		editor.commands.setContent('<p></p>')
		const node = editor.schema.nodes.imageInline!.create({ src: '.attachments.1/sheet.xlsx' })
		editor.commands.insertContent(node.toJSON())
		expect(types(editor)).toEqual(['paragraph', 'imageInline'])
	})
})
