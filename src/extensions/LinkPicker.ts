/**
 * SPDX-FileCopyrightText: 2023 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Range } from '@tiptap/core'
import type { EditorState } from '@tiptap/pm/state'
import type { SuggestionOptions } from '@tiptap/suggestion'

import { Extension } from '@tiptap/core'
import { isChangeOrigin } from '@tiptap/extension-collaboration'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { findSuggestionMatch, Suggestion } from '@tiptap/suggestion'
import suggestions from '../components/Suggestion/LinkPicker/suggestions.js'

declare module '@tiptap/core' {
	interface Commands<ReturnType> {
		linkPicker: {
			/**
			 * Insert the trigger character after the cursor or selection and open the link picker,
			 * also within words.
			 */
			openLinkPicker: () => ReturnType
		}
	}
}

export interface LinkPickerOptions {
	suggestion: Omit<SuggestionOptions, 'editor'>
}

interface LinkPickerState {
	active: boolean
	range: Range
	query: string | null
	text: string | null
}

const TRIGGER_CHAR = '/'

export const LinkPickerPluginKey = new PluginKey<LinkPickerState>('linkPicker')

/**
 * Position of the trigger character inserted by `openLinkPicker`, or `null`.
 * Only kept while the cursor is in the query following that trigger character.
 */
export const LinkPickerTriggerKey = new PluginKey<number | null>('linkPickerTrigger')

/**
 * Start of the suggestion text in front of the cursor
 *
 * @param state Editor state
 * @param allowedPrefixes Characters allowed in front of the trigger character, `null` for any
 */
function suggestionStart(state: EditorState, allowedPrefixes: string[] | null): number | null {
	if (!state.selection.empty) {
		return null
	}
	const match = findSuggestionMatch({
		char: TRIGGER_CHAR,
		allowSpaces: false,
		allowToIncludeChar: false,
		allowedPrefixes,
		startOfLine: false,
		$position: state.selection.$from,
	})
	return match?.range.from ?? null
}

/**
 * @param state Editor state
 * @param pos Position of the trigger character
 */
function isAllowedAt(state: EditorState, pos: number): boolean {
	return state.doc.resolve(pos).parent.type.name !== 'codeBlock'
}

export default Extension.create<LinkPickerOptions>({
	name: 'linkPicker',

	addOptions() {
		return {
			suggestion: {
				char: TRIGGER_CHAR,
				// Typed trigger characters need to follow whitespace, see `allow`
				allowedPrefixes: null,
				pluginKey: LinkPickerPluginKey,
				allow: ({ state, range }) => {
					if (!isAllowedAt(state, range.from)) {
						return false
					}
					return suggestionStart(state, [' ']) === range.from
						|| LinkPickerTriggerKey.getState(state) === range.from
				},
				...suggestions(),
			},
		}
	},

	addCommands() {
		return {
			openLinkPicker: () => ({ state, tr, dispatch }) => {
				const { to } = tr.selection
				if (!isAllowedAt(state, to)) {
					return false
				}
				if (dispatch) {
					tr.insertText(TRIGGER_CHAR, to)
						.setSelection(TextSelection.create(tr.doc, to + TRIGGER_CHAR.length))
						.setMeta(LinkPickerTriggerKey, { pos: to })
				}
				return true
			},
		}
	},

	addKeyboardShortcuts() {
		return {
			// Remove the trigger character and query of a link picker opened by `openLinkPicker`
			Escape: () => {
				const { state } = this.editor
				const picker = LinkPickerPluginKey.getState(state)
				if (!picker?.active || LinkPickerTriggerKey.getState(state) !== picker.range.from) {
					return false
				}
				return this.editor.commands.deleteRange(picker.range)
			},
		}
	},

	addProseMirrorPlugins() {
		return [
			// Needs to come before the suggestion plugin, which reads its state in `allow`
			new Plugin<number | null>({
				key: LinkPickerTriggerKey,
				state: {
					init: () => null,
					apply: (tr, pos, oldState, newState) => {
						const meta = tr.getMeta(LinkPickerTriggerKey)
						if (meta) {
							return meta.pos
						}
						if (pos === null || tr.getMeta(LinkPickerPluginKey)?.exit) {
							return null
						}
						const start = suggestionStart(newState, null)
						// Remote changes replace the whole document, but keep the cursor in place
						if (isChangeOrigin(tr)) {
							return start
						}
						return start === tr.mapping.map(pos) ? start : null
					},
				},
			}),
			Suggestion({
				editor: this.editor,
				...this.options.suggestion,
			}),
		]
	},
})
