/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import TiptapDocument from '@tiptap/extension-document'
import { GapCursor } from '@tiptap/pm/gapcursor'
import { Plugin, PluginKey, Selection } from '@tiptap/pm/state'

const Document = TiptapDocument.extend({
	content: 'block+ comments? footnotes?',
	// The trailing `comments`/`footnotes` make `footnotes` the default
	// type after the first block, so without this override the gap
	// cursor's textblock check rejects every position but the start.
	allowGapCursor: true,

	addProseMirrorPlugins() {
		return [
			new Plugin({
				key: new PluginKey('gapCursorBeforeAnnotations'),
				appendTransaction(transactions, oldState, newState) {
					const { selection, doc, schema } = newState
					if (!(selection instanceof GapCursor) || selection.$head.depth > 0) {
						return null
					}
					// A gap cursor marks where a paragraph can be inserted. With the
					// override above it is also offered after `comments` and
					// `footnotes`, where no paragraph is allowed.
					const index = selection.$head.index()
					if (doc.canReplaceWith(index, index, schema.nodes.paragraph)) {
						return null
					}
					// Move to the nearest text position, preferring the direction the
					// cursor was moving in. Comments are never rendered, so skip
					// them and move to the content before them instead.
					const oldHead = transactions.reduce((pos, tr) => tr.mapping.map(pos), oldState.selection.head)
					const dir = selection.head < oldHead ? -1 : 1
					let target = Selection.near(selection.$head, dir)
					if (target.$head.depth > 0 && target.$head.node(1).type.name === 'comments') {
						target = Selection.near(doc.resolve(target.$head.before(1)), -1)
					}
					return newState.tr.setSelection(target)
				},
			}),
		]
	},
})

export default Document
