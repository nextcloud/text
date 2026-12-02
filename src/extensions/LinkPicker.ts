/**
 * SPDX-FileCopyrightText: 2023 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Range } from '@tiptap/core'
import type { EditorState } from '@tiptap/pm/state'
import type { SuggestionOptions } from '@tiptap/suggestion'
import type { SelectedText } from '../helpers/selectedText.ts'

import { Extension } from '@tiptap/core'
import { isChangeOrigin } from '@tiptap/extension-collaboration'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { findSuggestionMatch, Suggestion } from '@tiptap/suggestion'
import suggestions from '../components/Suggestion/LinkPicker/suggestions.js'
import { selectedTextRange } from '../helpers/selectedText.ts'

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

interface LinkPickerTrigger {
	pos: number
	// Text selected when opening, it ends at the trigger character
	selectedText: SelectedText | null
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
 * Trigger character inserted by `openLinkPicker`, or `null`.
 * Only kept while the cursor is in the query following that trigger character.
 */
export const LinkPickerTriggerKey = new PluginKey<LinkPickerTrigger | null>('linkPickerTrigger')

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
 * @param from Start of the text, before the cursor
 */
function textBeforeCursor(state: EditorState, from: number): string {
	return state.doc.textBetween(from, state.selection.from)
}

/**
 * Range of the text that was selected when the link picker got opened by `openLinkPicker`
 *
 * @param state Editor state
 */
function triggerSelectedRange(state: EditorState) {
	const trigger = LinkPickerTriggerKey.getState(state)
	return trigger ? selectedTextRange(state.doc, trigger.pos, trigger.selectedText) : null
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
		const linkPickerSuggestions = suggestions()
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
						|| LinkPickerTriggerKey.getState(state)?.pos === range.from
				},
				...linkPickerSuggestions,
				command: ({ editor, range, props }) => {
					const trigger = LinkPickerTriggerKey.getState(editor.state)
					const selectedText = trigger?.pos === range.from ? trigger.selectedText : null
					linkPickerSuggestions.command({ editor, range, props, selectedText })
				},
			},
		}
	},

	addCommands() {
		return {
			openLinkPicker: () => ({ state, tr, dispatch }) => {
				const { from, to, empty } = tr.selection
				if (!isAllowedAt(state, to)) {
					return false
				}
				if (dispatch) {
					const selectedText = tr.selection instanceof TextSelection && !empty
						? { length: to - from, text: tr.doc.textBetween(from, to, '\n') }
						: null
					tr.insertText(TRIGGER_CHAR, to)
						.setSelection(TextSelection.create(tr.doc, to + TRIGGER_CHAR.length))
						.setMeta(LinkPickerTriggerKey, { pos: to, selectedText })
				}
				return true
			},
		}
	},

	addKeyboardShortcuts() {
		return {
			// Remove the trigger character and query of a link picker opened by `openLinkPicker`
			// and restore the selection it was opened with
			Escape: () => {
				const { state } = this.editor
				const picker = LinkPickerPluginKey.getState(state)
				if (!picker?.active || LinkPickerTriggerKey.getState(state)?.pos !== picker.range.from) {
					return false
				}
				const selectedRange = triggerSelectedRange(state)
				const chain = this.editor.chain().deleteRange(picker.range)
				if (selectedRange) {
					chain.setTextSelection(selectedRange)
				}
				return chain.run()
			},
		}
	},

	addProseMirrorPlugins() {
		return [
			// Needs to come before the suggestion plugin, which reads its state in `allow`
			new Plugin<LinkPickerTrigger | null>({
				key: LinkPickerTriggerKey,
				state: {
					init: () => null,
					apply: (tr, trigger, oldState, newState) => {
						const meta = tr.getMeta(LinkPickerTriggerKey)
						if (meta) {
							return meta
						}
						if (trigger === null || tr.getMeta(LinkPickerPluginKey)?.exit) {
							return null
						}
						const start = suggestionStart(newState, null)
						if (start === null) {
							return null
						}
						// Changes from Yjs (remote changes, undo and redo) replace the whole document, but keep the cursor
						// in place. They must not touch the trigger character and query, or another `/` could be picked up.
						const isSameTrigger = isChangeOrigin(tr)
							? textBeforeCursor(newState, start) === textBeforeCursor(oldState, trigger.pos)
							: start === tr.mapping.map(trigger.pos)
						return isSameTrigger ? { ...trigger, pos: start } : null
					},
				},
				props: {
					// Keep showing the selected text while the cursor is in the query
					decorations: (state) => {
						const range = triggerSelectedRange(state)
						return range
							? DecorationSet.create(state.doc, [Decoration.inline(range.from, range.to, { class: 'link-picker-selected-text' })])
							: null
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
