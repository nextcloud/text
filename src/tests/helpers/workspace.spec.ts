/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { loadState } from '@nextcloud/initial-state'
import { describe, expect, test, vi } from 'vitest'
import { isRichWorkspaceEnabled } from '../../helpers/workspace.ts'

vi.mock('@nextcloud/initial-state', () => ({
	loadState: vi.fn(),
}))

/**
 * Mock the initial state of the text app
 *
 * @param state - initial state values by key
 */
function mockState(state: Record<string, boolean>) {
	vi.mocked(loadState).mockImplementation((app, key) => state[key])
}

describe('isRichWorkspaceEnabled', () => {
	test.each([
		[true, true, true],
		[true, false, false],
		[false, true, false],
		[false, false, false],
	])('available %s, enabled for user %s: %s', (available, enabled, expected) => {
		mockState({ workspace_available: available, workspace_enabled: enabled })
		expect(isRichWorkspaceEnabled()).toBe(expected)
	})
})
