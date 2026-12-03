/**
 * SPDX-FileCopyrightText: 2023 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { Extension } from '@tiptap/core'
import { hideLinkBubble, linkBubble } from '../plugins/links.ts'

const LinkBubble = Extension.create({
	name: 'linkViewBubble',

	addOptions() {
		return {
			relativePath: /** @type {string | undefined} */ (undefined),
		}
	},

	addCommands() {
		return {
			hideLinkBubble:
				() => ({ state, dispatch }) => {
					return hideLinkBubble(state, dispatch)
				},
		}
	},

	addProseMirrorPlugins() {
		return [
			linkBubble({
				editor: this.editor,
				relativePath: this.options.relativePath,
			}),
		]
	},
})

export default LinkBubble
