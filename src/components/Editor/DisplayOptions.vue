<!--
  - SPDX-FileCopyrightText: 2024 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcActions
		v-model:open="open"
		data-text-link-options="select"
		class="link-options"
		@open="onOpen">
		<template #icon>
			<DotsVerticalIcon :size="20" />
		</template>
		<template v-if="radioOptions.length">
			<NcActionCaption :name="t('text', 'Preview options')" />
			<NcActionRadio
				v-for="option in radioOptions"
				:key="option.value"
				:data-text-preview-option="option.value"
				name="preview-option"
				:value="option.value"
				:modelValue="type"
				@change="(e) => toggle(e.currentTarget.value)">
				{{ option.label }}
			</NcActionRadio>

			<NcActionSeparator />
		</template>

		<!-- Open link -->
		<NcActionButton v-if="href" closeAfterClick @click="openLink">
			<template #icon>
				<OpenIcon :size="20" />
			</template>
			{{ t('text', 'Open in new tab') }}
		</NcActionButton>

		<!-- Copy link -->
		<NcActionButton v-if="href" closeAfterClick @click="copyLink">
			<template #icon>
				<CheckIcon v-if="copySuccess" :size="20" />
				<NcLoadingIcon v-else-if="copyLoading" :size="20" />
				<ContentCopyIcon v-else :size="20" />
			</template>
			{{ t('text', 'Copy link') }}
		</NcActionButton>

		<!-- Remove link -->
		<NcActionButton closeAfterClick @click="deleteNode">
			<template #icon>
				<DeleteOutlineIcon :size="20" />
			</template>
			{{ deleteLabel || t('text', 'Remove link') }}
		</NcActionButton>
	</NcActions>
</template>

<script>
import { t } from '@nextcloud/l10n'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import NcActionCaption from '@nextcloud/vue/components/NcActionCaption'
import NcActionRadio from '@nextcloud/vue/components/NcActionRadio'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionSeparator from '@nextcloud/vue/components/NcActionSeparator'
import NcLoadingIcon from '@nextcloud/vue/components/NcLoadingIcon'
import CheckIcon from 'vue-material-design-icons/Check.vue'
import ContentCopyIcon from 'vue-material-design-icons/ContentCopy.vue'
import DotsVerticalIcon from 'vue-material-design-icons/DotsVertical.vue'
import OpenIcon from 'vue-material-design-icons/OpenInNew.vue'
import DeleteOutlineIcon from 'vue-material-design-icons/TrashCanOutline.vue'
import { useOpenLinkHandler } from '../../composables/useOpenLinkHandler.ts'
import CopyToClipboardMixin from '../../mixins/CopyToClipboardMixin.js'

export default {
	name: 'DisplayOptions',

	components: {
		CheckIcon,
		ContentCopyIcon,
		DotsVerticalIcon,
		NcActions,
		NcActionButton,
		NcActionCaption,
		NcActionRadio,
		NcActionSeparator,
		NcLoadingIcon,
		DeleteOutlineIcon,
		OpenIcon,
	},

	mixins: [CopyToClipboardMixin],

	props: {
		type: {
			type: String,
			required: true,
		},

		href: {
			type: String,
			default: '',
		},

		/**
		 * Display options as `{ value, label }`, defaults to the link options
		 */
		options: {
			type: Array,
			default: null,
		},

		deleteLabel: {
			type: String,
			default: '',
		},
	},

	emits: ['toggle', 'open', 'delete'],

	setup() {
		const { openLinkHandler } = useOpenLinkHandler()
		return { openLinkHandler }
	},

	data() {
		return {
			open: false,
		}
	},

	computed: {
		isPreview() {
			return this.type === 'link-preview'
		},

		radioOptions() {
			return this.options ?? [
				{ value: 'text-only', label: t('text', 'Text only') },
				{ value: 'link-preview', label: t('text', 'Show link preview') },
			]
		},
	},

	methods: {
		onOpen() {
			this.$emit('open')
		},

		toggle(type) {
			this.open = false
			this.$emit('toggle', type)
		},

		openLink() {
			if (!this.href) {
				return
			}
			this.openLinkHandler.openLink(this.href)
		},

		async copyLink() {
			await this.copyToClipboard(this.href)
		},

		deleteNode() {
			this.$emit('delete')
		},

		t,
	},
}
</script>

<style lang="scss" scoped>
div[contenteditable='false'] {
	padding: 0;
	margin: 0;
}
</style>
