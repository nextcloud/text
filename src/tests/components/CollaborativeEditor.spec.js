/**
 * SPDX-FileCopyrightText: 2026 NginxL <8777777+NginxL@users.noreply.github.com>
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { describe, expect, test } from 'vitest'
import CollaborativeEditor from '../../components/CollaborativeEditor.vue'

const showOpenReadOnlyEdit = CollaborativeEditor.computed.showOpenReadOnlyEdit

describe('showOpenReadOnlyEdit', () => {
	test('allows the edit action for writable files when open read-only is enabled', () => {
		expect(showOpenReadOnlyEdit.call({
			openReadOnlyEnabled: true,
			readOnly: false,
		})).toBe(true)
	})

	test('hides the edit action for users without write permission', () => {
		expect(showOpenReadOnlyEdit.call({
			openReadOnlyEnabled: true,
			readOnly: true,
		})).toBe(false)
	})

	test('does not add the edit action when open read-only is disabled', () => {
		expect(showOpenReadOnlyEdit.call({
			openReadOnlyEnabled: false,
			readOnly: false,
		})).toBe(false)
	})
})
