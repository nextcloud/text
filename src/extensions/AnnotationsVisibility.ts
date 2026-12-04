/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Node as PMNode } from '@tiptap/pm/model'

import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, Selection, TextSelection } from '@tiptap/pm/state'
import { Mapping } from '@tiptap/pm/transform'

type AnnotationsVisibilityStorage = {
	hidden: boolean
}

declare module '@tiptap/core' {
	interface Commands<ReturnType> {
		annotationsVisibility: {
			toggleAnnotationsVisibility: () => ReturnType
		}
	}
	interface Storage {
		annotationsVisibility: AnnotationsVisibilityStorage
	}
}

const AnnotationsVisibility = Extension.create({
	name: 'annotationsVisibility',

	addStorage(): AnnotationsVisibilityStorage {
		return {
			hidden: false,
		}
	},

	addCommands() {
		return {
			toggleAnnotationsVisibility: () => ({ tr, dispatch }) => {
				if (dispatch) {
					// Storage is not part of the ProseMirror doc, so mutating it does not
					// iself trigger a transaction. Dispatch an empty tr so subscribers re-read
					// storage and refresh their reactive views.
					this.storage.hidden = !this.storage.hidden
					tr.setMeta('addToHistory', false)
					dispatch(tr)
				}
				return true
			},
		}
	},

	/**
	 * Keeps the selection out of annotations that are not rendered: comments
	 * always, footnotes while annotations are hidden. A selection that ends up
	 * inside them moves to the nearest text position outside, preferring the
	 * direction the selection head moved in.
	 */
	addProseMirrorPlugins() {
		const storage = this.storage
		const isHidden = (node: PMNode) => node.type.name === 'comments'
			|| (storage.hidden && node.type.name === 'footnotes')

		return [
			new Plugin({
				key: new PluginKey('annotationsSelection'),
				appendTransaction(transactions, oldState, newState) {
					const { selection, doc } = newState
					const { $head } = selection
					if ($head.depth === 0 || !isHidden($head.node(1))) {
						return null
					}
					let start = $head.index(0)
					let end = start + 1
					while (start > 0 && isHidden(doc.child(start - 1))) {
						start--
					}
					while (end < doc.childCount && isHidden(doc.child(end))) {
						end++
					}
					const $before = doc.resolve($head.posAtIndex(start, 0))
					const $after = doc.resolve($head.posAtIndex(end, 0))
					const isOutside = (pos: number) => pos <= $before.pos || pos >= $after.pos
					const mapping = new Mapping(transactions.flatMap((tr) => tr.mapping.maps))
					const previous = oldState.selection.map(doc, mapping)
					const backward = () => Selection.findFrom($before, -1, true)
					const forward = () => Selection.findFrom($after, 1, true)
					const back = selection.head < previous.head
					const target = (back ? backward() : forward())
						?? (isOutside(previous.head) ? previous : null)
						?? (back ? forward() : backward())
					if (!target) {
						return null
					}
					if (target === previous) {
						return newState.tr.setSelection(previous)
					}
					const $anchor = isOutside(selection.anchor) ? selection.$anchor : target.$head
					return newState.tr.setSelection(TextSelection.between($anchor, target.$head))
				},
			}),
		]
	},
})

export default AnnotationsVisibility
