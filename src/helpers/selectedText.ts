/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Range } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'

/**
 * Text that was selected when the link picker got opened
 */
export interface SelectedText {
	length: number
	text: string
}

/**
 * Range of the selected text ending at `end`, if it is still unchanged
 *
 * @param doc Document to look for the text in
 * @param end Position where the selected text ends
 * @param selectedText The selected text
 */
export function selectedTextRange(doc: Node, end: number, selectedText: SelectedText | null): Range | null {
	if (!selectedText) {
		return null
	}
	const from = end - selectedText.length
	if (from < 0 || doc.textBetween(from, end, '\n') !== selectedText.text) {
		return null
	}
	return { from, to: end }
}
