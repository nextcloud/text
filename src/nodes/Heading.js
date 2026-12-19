/*!
 * SPDX-FileCopyrightText: 2022 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import TipTapHeading from '@tiptap/extension-heading'
import headingAnchor from '../plugins/headingAnchor.ts'

const Heading = TipTapHeading.extend({
	toMarkdown(state, node) {
		state.write(state.repeat('#', node.attrs.level) + ' ')
		const start = state.out.length
		state.renderInline(node, false)
		// A trailing `#` run after a space is the optional closing sequence of the heading
		if (node.lastChild?.isText && node.lastChild.text.endsWith('#')) {
			state.out = state.out.slice(0, start) + state.out.slice(start).replace(/(^|[ \t])(#+)$/, '$1\\$2')
		}
		state.closeBlock(node)
	},

	addKeyboardShortcuts() {
		return this.options.levels.reduce(
			(items, level) => ({
				...items,
				[`Mod-Shift-${level}`]: () => this.editor.commands.toggleHeading({ level }),
			}),
			{},
		)
	},

	addProseMirrorPlugins() {
		return [headingAnchor()]
	},
})

export default Heading
