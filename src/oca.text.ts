/**
 * SPDX-FileCopyrightText: 2022 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { loadState } from '@nextcloud/initial-state'

export interface OCA_Text {
	OpenReadOnlyEnabled: boolean
}

/**
 * Initialize the global OCA.Text state
 */
export function initialize() {
	window.OCA.Text = {
		...(window?.OCA?.Text ?? {}),
		OpenReadOnlyEnabled: loadState<boolean>('text', 'open_read_only_enabled'),
	}
}
