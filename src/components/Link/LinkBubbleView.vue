<!--
  - SPDX-FileCopyrightText: 2023 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->

<template>
	<div :key="key" class="link-view-bubble">
		<!-- link header with buttons -->
		<div class="link-view-bubble__header">
			<div class="link-view-bubble__title">
				{{ title }}
			</div>
			<!-- open link -->
			<NcButton
				:disabled="!isSafeHref"
				:title="openLinkTitle"
				:aria-label="openLinkTitle"
				variant="tertiary"
				@click="openLink(href)">
				<template #icon>
					<OpenInNewIcon :size="20" />
				</template>
			</NcButton>

			<!-- edit/save -->
			<div v-if="isEditable" class="edit-buttons">
				<NcButton
					v-if="!edit"
					:title="t('text', 'Edit link')"
					:aria-label="t('text', 'Edit link')"
					variant="tertiary"
					@click="startEdit">
					<template #icon>
						<PencilOutlineIcon :size="20" />
					</template>
				</NcButton>
				<NcButton
					v-else
					:title="t('text', 'Save changes')"
					:aria-label="t('text', 'Save changes')"
					variant="tertiary"
					@click="updateLink">
					<template #icon>
						<CheckIcon :size="20" />
					</template>
				</NcButton>
			</div>

			<!-- preview options / dismiss changes -->
			<DisplayOptions
				v-if="isEditable && !edit"
				:href="href"
				type="text-only"
				@toggle="setPreview"
				@delete="removeLink" />
			<NcButton
				v-else-if="isEditable"
				:title="t('text', 'Cancel')"
				:aria-label="t('text', 'Cancel')"
				variant="tertiary"
				@click="stopEdit">
				<template #icon>
					<CloseIcon :size="20" />
				</template>
			</NcButton>
		</div>

		<!-- link edit form -->
		<div v-if="isEditable && edit" class="link-view-bubble__edit">
			<NcTextField
				v-model="newText"
				name="newText"
				:label="t('text', 'Link text')"
				@keyup.enter.prevent="updateLink" />
			<NcTextField
				ref="hrefField"
				v-model="newHref"
				name="newHref"
				:label="t('text', 'URL')"
				@keyup.enter.prevent="updateLink" />
		</div>

		<!-- link preview -->
		<NcReferenceList
			v-else-if="showPreview && previewHref"
			ref="referencelist"
			:text="previewHref"
			:limit="1"
			:interactive="false"
			displayFallback
			class="link-view-bubble__reference-list"
			@loaded="onReferenceListLoaded" />
	</div>
</template>

<script>
import { t } from '@nextcloud/l10n'
import { getMarkRange } from '@tiptap/core'
import NcButton from '@nextcloud/vue/components/NcButton'
import { NcReferenceList } from '@nextcloud/vue/components/NcRichText'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import CheckIcon from 'vue-material-design-icons/Check.vue'
import CloseIcon from 'vue-material-design-icons/Close.vue'
import OpenInNewIcon from 'vue-material-design-icons/OpenInNew.vue'
import PencilOutlineIcon from 'vue-material-design-icons/PencilOutline.vue'
import DisplayOptions from '../Editor/DisplayOptions.vue'
import { useOpenLinkHandler } from '../../composables/useOpenLinkHandler.ts'
import { isRelativeHref } from '../../helpers/links.js'
import * as Link from '../../marks/Link.ts'

const PROTOCOLS_WITH_PREVIEW = ['http:', 'https:']

export default {
	name: 'LinkBubbleView',

	components: {
		DisplayOptions,
		CheckIcon,
		CloseIcon,
		NcButton,
		NcReferenceList,
		NcTextField,
		OpenInNewIcon,
		PencilOutlineIcon,
	},

	props: {
		editor: {
			type: Object,
			required: true,
		},

		href: {
			type: String,
			default: null,
		},

		nodeStart: {
			type: Number,
			default: null,
		},

		focusInput: {
			type: Boolean,
			default: false,
		},
	},

	setup() {
		const { openLinkHandler } = useOpenLinkHandler()
		return { openLinkHandler }
	},

	data() {
		return {
			isEditable: false,
			edit: true,
			newText: '',
			newHref: '',
			referenceTitle: null,
			resolvedHref: null,
		}
	},

	computed: {
		key() {
			return this.href || 'no-href'
		},

		/**
		 * NcReferenceList only accepts full URLs with origin.
		 */
		sanitizedHref() {
			try {
				const url = new URL(this.href, window.location)
				return url.href
			} catch {
				return this.href
			}
		},

		/**
		 * Relative links get resolved relative to the document
		 */
		isRelative() {
			return isRelativeHref(this.href) && !!this.openLinkHandler.resolveHref
		},

		previewHref() {
			return this.isRelative ? this.resolvedHref : this.sanitizedHref
		},

		title() {
			return this.referenceTitle || this.previewHref || this.href
		},

		showPreview() {
			try {
				const url = new URL(this.href, window.location)
				return this.href && PROTOCOLS_WITH_PREVIEW.includes(url.protocol)
			} catch {
				return false
			}
		},

		isSafeHref() {
			try {
				const url = new URL(this.href, window.location)
				return !!this.href && Link.PROTOCOLS_TO_LINK_TO.includes(url.protocol)
			} catch {
				return false
			}
		},

		openLinkTitle() {
			if (this.isSafeHref) {
				return t('text', 'Open link')
			}

			if (!this.href) {
				return t('text', 'No link available to open')
			}

			return t('text', 'Cannot open links with unsafe protocols')
		},
	},

	watch: {
		href: {
			handler: 'resolveHref',
			immediate: true,
		},

		key() {
			this.resetBubble()
			this.startEditIfEmpty()
		},

		focusInput(value) {
			if (value && this.isEditable) {
				this.startEdit()
			}
		},
	},

	beforeMount() {
		this.isEditable = this.editor.isEditable
		this.editor.on('update', this.onUpdate)
	},

	beforeUnmount() {
		this.editor.off('update', this.onUpdate)
	},

	methods: {
		onUpdate({ editor }) {
			this.isEditable = editor.isEditable
		},

		resetBubble() {
			this.edit = false
			this.newText = ''
			this.newHref = ''
			this.referenceTitle = null
		},

		openLink(href) {
			this.openLinkHandler.openLink(href)
		},

		async resolveHref() {
			this.resolvedHref = null
			if (!this.isRelative) {
				return
			}
			const href = this.href
			const resolvedHref = await this.openLinkHandler.resolveHref(href)
			if (href === this.href) {
				this.resolvedHref = resolvedHref
			}
		},

		linkRange() {
			if (this.nodeStart === null) {
				return null
			}
			const { doc, schema } = this.editor.state
			try {
				return getMarkRange(doc.resolve(this.nodeStart), schema.marks.link) ?? null
			} catch {
				return null
			}
		},

		linkText() {
			const range = this.linkRange()
			return range
				? this.editor.state.doc.textBetween(range.from, range.to)
				: ''
		},

		/**
		 * Command chain with the active link selected, so commands apply to it
		 */
		chainOnLink() {
			const chain = this.editor.chain()
			const range = this.linkRange()
			return range ? chain.setTextSelection(range) : chain
		},

		onReferenceListLoaded() {
			this.referenceTitle
				= this.$refs.referencelist.firstReference?.openGraphObject?.name
					?? null
		},

		setPreview(display) {
			if (display === 'text-only') {
				return
			}
			this.chainOnLink()
				.hideLinkBubble()
				.setPreview(display)
				.run()
		},

		startEdit() {
			this.edit = true
			this.newText = this.linkText()
			this.newHref = this.href ?? ''
			this.$nextTick(() => {
				this.$refs.hrefField.focus()
			})
		},

		startEditIfEmpty() {
			if (this.isEditable && !this.href) {
				this.startEdit()
			}
		},

		stopEdit() {
			this.edit = false
			this.newText = ''
			this.newHref = ''
		},

		updateLink() {
			const text = this.newText === '' || this.newText === this.linkText()
				? null
				: this.newText
			if (text !== null || this.href !== this.newHref) {
				this.setLinkContent(this.newHref, text)
			}
			this.stopEdit()
		},

		setLinkContent(href, text) {
			const range = this.linkRange()
			// Store current selection to restore it after setLink
			const { ranges } = this.editor.view.state.selection
			const from = Math.min(...ranges.map((range) => range.$from.pos))
			const to = Math.max(...ranges.map((range) => range.$to.pos))

			const chain = this.chainOnLink()
			if (text !== null && range) {
				const end = range.from + text.length
				chain
					.command(({ tr }) => {
						tr.insertText(text, range.from, range.to)
						return true
					})
					.setTextSelection({ from: range.from, to: end })
					.setLink({ href })
					.setTextSelection(end)
			} else {
				chain
					.extendMarkRange('link')
					.setLink({ href })
					.setTextSelection({ from, to })
			}
			chain.focus().run()
		},

		removeLink() {
			this.chainOnLink()
				// Explicitly hide bubble to prevent flickering before it's removed
				.hideLinkBubble()
				.unsetLink()
				.focus()
				.run()
			this.stopEdit()
		},

		t,
	},
}
</script>

<style lang="scss" scoped>
.link-view-bubble {
	padding: 4px;
	width: 350px;
	background-color: var(--color-main-background);
	border-radius: var(--border-radius-large);
	filter: drop-shadow(0 1px 10px var(--color-box-shadow));
	box-sizing: initial !important;

	&__header {
		display: flex;
		justify-content: flex-end;

		.edit-buttons {
			display: flex;
		}
	}

	&__title {
		align-self: center;
		padding-left: calc(var(--default-grid-baseline, 4px) * 3);
		margin-right: auto;

		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: bold;
	}

	&__reference-list {
		padding: 4px;
		padding-top: 0;

		:deep(a.widget-default) {
			margin: 0;
			border: 0;
			border-radius: unset;
		}

		:deep(img.widget-default--image) {
			border-radius: var(--border-radius-large);
		}
	}

	&__edit {
		padding: 4px;
		padding-top: 0;

		.input-field {
			margin-bottom: 12px;
		}
	}
}
</style>
