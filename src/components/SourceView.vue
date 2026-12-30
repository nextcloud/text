<!--
  - SPDX-FileCopyrightText: 2025 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->

<template>
	<div
		id="editor-container"
		data-text-el="editor-container"
		class="text-editor source-viewer">
		<Component
			:is="readerComponent"
			:content="content"
			:fileId="fileid"
			readOnly
			hideMenuBar />
		<NcButton
			v-if="isEmbedded"
			class="toggle-interactive"
			@click="$emit('edit')">
			{{ t('text', 'Edit') }}
			<template #icon>
				<PencilOutlineIcon />
			</template>
		</NcButton>
	</div>
</template>

<script>
import { t } from '@nextcloud/l10n'
import { defineComponent } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import PencilOutlineIcon from 'vue-material-design-icons/PencilOutline.vue'
import MarkdownContentEditor from './Editor/MarkdownContentEditor.vue'
import PlainTextReader from './PlainTextReader.vue'

export default defineComponent({
	name: 'SourceView',
	components: {
		NcButton,
		PencilOutlineIcon,
		PlainTextReader,
		MarkdownContentEditor,
	},

	inject: ['isEmbedded'],
	props: {
		/** The text of the file */
		content: {
			type: String,
			default: '',
		},

		fileid: {
			type: Number,
			default: null,
		},

		mime: {
			type: String,
			default: null,
		},
	},

	emits: ['edit'],

	computed: {
		isMarkdown() {
			return (
				this.mime === 'text/markdown' || this.mime === 'text/x-web-markdown'
			)
		},

		readerComponent() {
			return this.isMarkdown ? MarkdownContentEditor : PlainTextReader
		},
	},

	methods: {
		t,
	},
})
</script>

<style lang="scss" scoped>
.source-viewer {
	display: block;

	.editor__content-wrapper {
		margin-top: var(--header-height);
	}

	.toggle-interactive {
		position: sticky;
		bottom: 0;
		right: 0;
		z-index: 1;
		margin-left: auto;
		margin-right: 0;
	}
}
</style>
