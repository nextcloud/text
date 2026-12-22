<!--
  - SPDX-FileCopyrightText: 2019 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<div id="files-setting-richworkspace">
		<NcFormBox>
			<NcFormBoxSwitch v-model="showWorkspace" @update:modelValue="toggle">
				{{ t('text', 'Show folder description') }}
			</NcFormBoxSwitch>
		</NcFormBox>
	</div>
</template>

<script>
import axios from '@nextcloud/axios'
import { emit } from '@nextcloud/event-bus'
import { t } from '@nextcloud/l10n'
import { generateUrl } from '@nextcloud/router'
import NcFormBox from '@nextcloud/vue/components/NcFormBox'
import NcFormBoxSwitch from '@nextcloud/vue/components/NcFormBoxSwitch'
import { isRichWorkspaceEnabled } from '../helpers/workspace.ts'

export default {
	name: 'FilesSettings',
	components: {
		NcFormBox,
		NcFormBoxSwitch,
	},

	data() {
		return {
			showWorkspace: isRichWorkspaceEnabled(),
		}
	},

	methods: {
		toggle(enabled) {
			// FIXME: save to app config
			emit(enabled ? 'Text::showRichWorkspace' : 'Text::hideRichWorkspace')
			axios.post(generateUrl('/apps/text/settings'), {
				key: 'workspace_enabled',
				value: enabled ? '1' : '0',
			})
		},

		t,
	},
}
</script>
