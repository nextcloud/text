<!--
  - SPDX-FileCopyrightText: 2024 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NodeViewWrapper
		data-text-el="preview"
		class="preview"
		:class="{ 'preview--card': isCard }"
		as="div"
		contenteditable="false">
		<NodeViewContent />
		<div class="link-preview-header">
			<DisplayOptions
				v-if="isEditable"
				:href="href"
				:type="display"
				@toggle="setDisplay"
				@delete="deleteNode" />
		</div>
		<template v-if="resolved">
			<ReferenceCard
				v-if="isCard"
				:name="cardInfo.name"
				:details="cardInfo.details"
				:context="cardInfo.context"
				:thumbnailUrl="cardInfo.thumbnailUrl"
				:ariaLabel="t('text', 'Open {name}', { name: cardInfo.name })"
				@click="openLink" />
			<div v-else-if="imagePreviewUrl" class="preview__image">
				<button
					type="button"
					class="preview__image-button"
					:aria-label="t('text', 'Open image {name}', { name: cardInfo.name })"
					@click="openImage">
					<img :src="imagePreviewUrl" :alt="cardInfo.name">
				</button>
			</div>
			<NcReferenceList
				v-else
				:text="href"
				:referenceData="reference ? [reference] : null"
				:limit="1"
				:interactive="!extension.options.isEmbedded"
				displayFallback />
		</template>
	</NodeViewWrapper>
</template>

<script>
import { t } from '@nextcloud/l10n'
import { NodeViewContent, nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'
import { NcReferenceList } from '@nextcloud/vue/components/NcRichText'
import DisplayOptions from '../components/Editor/DisplayOptions.vue'
import ReferenceCard from '../components/ReferenceCard.vue'
import { resolveReference } from '../apis/references.ts'
import { useFileProps } from '../composables/useFileProps.ts'
import { useOpenLinkHandler } from '../composables/useOpenLinkHandler.ts'
import { getFilePath, getImagePreviewUrl, getReferenceCardInfo } from '../helpers/referenceCard.ts'

export default {
	name: 'PreviewView',

	components: {
		NodeViewWrapper,
		NodeViewContent,
		NcReferenceList,
		DisplayOptions,
		ReferenceCard,
	},

	props: nodeViewProps,

	setup() {
		const { openLinkHandler } = useOpenLinkHandler()
		const { fileId } = useFileProps()
		return { openLinkHandler, documentId: fileId }
	},

	data() {
		return {
			isEditable: false,
			reference: null,
			resolved: false,
		}
	},

	computed: {
		href() {
			return this.node.attrs.href
		},

		display() {
			return this.node.attrs.title === 'card' ? 'card' : 'preview'
		},

		isCard() {
			return this.display === 'card'
		},

		cardInfo() {
			return getReferenceCardInfo(this.reference, this.href, this.node.textContent, this.documentId)
		},

		imagePreviewUrl() {
			return getImagePreviewUrl(this.reference)
		},
	},

	watch: {
		href() {
			this.resolve()
		},
	},

	beforeMount() {
		this.isEditable = this.editor.isEditable
		this.editor.on('update', this.onUpdate)
		this.resolve()
	},

	beforeUnmount() {
		this.editor.off('update', this.onUpdate)
	},

	methods: {
		async resolve() {
			const href = this.href
			const reference = await resolveReference(href)
			if (href === this.href) {
				this.reference = reference
				this.resolved = true
			}
		},

		setDisplay(display) {
			if (display === 'text-only') {
				this.editor
					.chain()
					.focus()
					.setTextSelection(this.getPos() + 1)
					.unsetPreview()
					.run()
				return
			}
			this.updateAttributes({ title: display })
		},

		openLink() {
			this.openLinkHandler.openLink(this.href)
		},

		openImage() {
			const path = getFilePath(this.reference)
			if (path && window.OCA?.Viewer) {
				window.OCA.Viewer.open({ path })
				return
			}
			this.openLink()
		},

		onUpdate({ editor }) {
			this.isEditable = editor.isEditable
		},

		t,
	},
}
</script>

<style lang="scss" scoped>
[data-text-el='preview'] [data-node-view-content] {
	display: none;
}

.preview {
	position: relative;
	padding-block-start: calc(var(--default-grid-baseline) * 3 + 7px);
	padding-inline: calc(var(--default-grid-baseline) * 3 + 6px);
}

.preview--card {
	display: flex;
	align-items: center;

	.link-preview-header {
		position: static;
		order: 1;
		margin-inline-start: calc(var(--default-grid-baseline) * 2);
	}
}

.preview__image {
	display: flex;
	justify-content: center;

	.preview__image-button {
		display: flex;
		margin: 0;
		padding: 0;
		border: 0;
		background: transparent;
		cursor: pointer;
	}

	img {
		display: block;
		max-width: 100%;
		max-height: calc(100vh - 100px);
	}
}

:deep(div.widgets--list a.widget-default) {
	color: var(--color-main-text);
	margin: 0;
	padding: 0;
	text-decoration: none;
	max-width: calc(100vw - 156px);
}

:deep(.widget-default--details) {
	overflow: hidden;
	p {
		margin-bottom: 4px !important;
	}
}

:deep(.plyr__video-wrapper) {
	max-height: 400px;
	overflow: hidden;
}

:deep(video) {
	max-height: 400px;
	height: auto;
	width: 100%;
	display: block;
	object-fit: contain;
}

.link-preview-header {
	position: absolute;
	top: calc(var(--default-grid-baseline) * 6);
	inset-inline-end: calc(var(--default-grid-baseline) * 6);

	background-color: var(--color-main-background);
	z-index: 1;
}
</style>
