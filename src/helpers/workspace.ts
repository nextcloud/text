/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { loadState } from '@nextcloud/initial-state'

/**
 * Whether folder descriptions are available and enabled for the current user
 */
export function isRichWorkspaceEnabled(): boolean {
	return loadState<boolean>('text', 'workspace_available')
		&& loadState<boolean>('text', 'workspace_enabled')
}
