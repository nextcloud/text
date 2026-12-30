/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Editor } from '@tiptap/core'

import { GapCursor } from '@tiptap/pm/gapcursor'
import { TextSelection } from '@tiptap/pm/state'
import { describe, expect } from 'vitest'
import RichText from '../../extensions/RichText.ts'
import markdownit from '../../markdownit/index.ts'
import testEditor from '../testHelpers/testEditor.ts'

const test = testEditor.extend({
	allExtensions: [RichText.configure({ editing: true })],
})

const table = '| a |\n|---|\n| 1 |\n\n'
const comment = '[^comment-1]:\n'
	+ '    - @[jane](mention://user/jane) *(2026-07-15T13:12Z)*\n'
	+ '      Comment\n\n'
const footnote = '[^1]: Note\n'

/**
 * Moves the selection to the end of the text in the last top level node.
 *
 * @param editor the editor to move the selection in
 */
function selectEnd(editor: Editor) {
	const { tr, doc } = editor.state
	editor.view.dispatch(tr.setSelection(TextSelection.create(doc, doc.content.size - 4)))
}

/**
 * Places a gap cursor directly after the table and returns its position.
 *
 * @param editor the editor with a table as the second top level node
 */
function gapAfterTable(editor: Editor) {
	const { doc } = editor.state
	const pos = doc.child(0).nodeSize + doc.child(1).nodeSize
	editor.view.dispatch(editor.state.tr.setSelection(new GapCursor(doc.resolve(pos))))
	return pos
}

/**
 * Returns the name of the top level node that contains the selection head.
 *
 * @param editor the editor to inspect
 */
function headSection(editor: Editor) {
	return editor.state.selection.$head.node(1).type.name
}

describe('selection in hidden annotations', () => {
	test('keeps the gap cursor when moving from it into comments', ({ editor }) => {
		editor.commands.setContent(markdownit.render(`Text[^comment-1]\n\n${table}${comment}`))
		const gap = gapAfterTable(editor)
		selectEnd(editor)
		expect(editor.state.selection).toBeInstanceOf(GapCursor)
		expect(editor.state.selection.head).toBe(gap)
	})

	test('moves a selection in comments to the text before them', ({ editor }) => {
		editor.commands.setContent(markdownit.render(`Text[^comment-1]\n\n${comment}`))
		selectEnd(editor)
		expect(headSection(editor)).toBe('paragraph')
		expect(editor.state.selection.$head.parent.textContent).toBe('Text')
	})

	test('keeps the gap cursor when moving from it into hidden footnotes', ({ editor }) => {
		editor.commands.setContent(markdownit.render(`Text[^1]\n\n${table}${footnote}`))
		editor.commands.toggleAnnotationsVisibility()
		const gap = gapAfterTable(editor)
		selectEnd(editor)
		expect(editor.state.selection).toBeInstanceOf(GapCursor)
		expect(editor.state.selection.head).toBe(gap)
	})

	test('moves out of footnotes when annotations get hidden', ({ editor }) => {
		editor.commands.setContent(markdownit.render(`Text[^comment-1][^1]\n\n${comment}${footnote}`))
		selectEnd(editor)
		expect(headSection(editor)).toBe('footnotes')
		editor.commands.toggleAnnotationsVisibility()
		expect(headSection(editor)).toBe('paragraph')
		expect(editor.state.selection.$head.parent.textContent).toBe('Text')
	})

	test('keeps a selection in visible footnotes', ({ editor }) => {
		editor.commands.setContent(markdownit.render(`Text[^1]\n\n${footnote}`))
		selectEnd(editor)
		expect(headSection(editor)).toBe('footnotes')
	})
})
