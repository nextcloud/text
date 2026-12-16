/*!
 * SPDX-FileCopyrightText: 2022 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import TiptapParagraph from '@tiptap/extension-paragraph'

const Paragraph = TiptapParagraph.extend({
	parseHTML() {
		return this.parent?.()?.map((rule) => Object.assign(rule, { preserveWhitespace: 'full' }))
	},

	// Todo: remove our custom toMarkdown() once #139 got resolved upstream:
	// https://code.haverbeke.berlin/prosemirror/prosemirror-markdown/issues/139
	toMarkdown(state, node) {
		// Markdown has no empty paragraphs. prosemirror-markdown >= 1.14.1 emits
		// a blank line for them, so skip their (empty) inline content.
		if (node.childCount) {
			state.renderInline(node)
		}
		state.closeBlock(node)
	},

	addKeyboardShortcuts() {
		return {
			/**
			 * <Backspace> at beginning of new paragraph
			 * Convert leading paragraph break into hard break
			 */
			Backspace: () => {
				// Check that cursor is at beginning of text
				const selection = this.editor.state.selection
				if (selection.$from.parentOffset !== 0) {
					return false
				}

				const node = selection.$from.parent
				const index = selection.$from.index(selection.$from.depth - 1)
				// Check there is a leading sibling
				if (index === 0) {
					return false
				}

				const parent = selection.$from.node(selection.$from.depth - 1)
				const previousNode = parent.child(index - 1)
				// Check this and the previous sibling are paragraphs
				if (
					node.type.name === this.name
					&& previousNode.type.name === this.name
				) {
					return this.editor.chain().joinBackward().setHardBreak().run()
				}
				return false
			},
		}
	},
})

export default Paragraph
