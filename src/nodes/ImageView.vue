<!--
  - SPDX-FileCopyrightText: 2019 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->

<template>
	<NodeViewWrapper :contenteditable="isEditable">
		<figure
			ref="wrapper"
			class="image image-view"
			data-component="image-view"
			:data-attachment-type="attachmentType"
			:class="{ 'icon-loading': !loaded, 'image-view--failed': failed }"
			:data-src="src">
			<div
				v-if="canDisplayImage"
				ref="imageView"
				class="image__view"
				@mouseenter="showIcons = true"
				@mouseleave="showIcons = false">
				<transition name="fade">
					<template v-if="!failed">
						<div
							v-if="showCard"
							contenteditable="false"
							class="media">
							<button
								type="button"
								class="media-wrapper media-wrapper__attachment"
								:disabled="isMediaAttachment && !attachment?.fullUrl && !canOpenInViewer"
								:aria-label="t('text', 'Open attachment {name}', { name: alt || attachment?.name || src })"
								@click="onCardClick">
								<img
									v-show="loaded"
									:src="imageUrl"
									:alt="alt"
									class="image__main"
									@load="onLoaded">
								<div class="metadata">
									<span class="name">{{ alt }}</span>
									<span class="size">{{ attachmentSize }}</span>
								</div>
							</button>
							<div v-if="showDisplayOptions" class="buttons">
								<PreviewOptions
									:type="display"
									:options="displayOptions"
									:deleteLabel="t('text', 'Delete this attachment')"
									@toggle="setDisplay"
									@delete="onDelete" />
							</div>
							<div v-else-if="showDeleteIcon" class="buttons">
								<NcButton
									:aria-label="t('text', 'Delete this attachment')"
									:title="t('text', 'Delete this attachment')"
									@click="onDelete">
									<template #icon>
										<DeleteIcon />
									</template>
								</NcButton>
							</div>
						</div>
						<div
							v-else-if="showFileEmbed"
							contenteditable="false"
							class="media media__embed">
							<NcReferenceList
								:text="fileReferenceUrl"
								:limit="1"
								:interactive="!extension.options.isEmbedded"
								displayFallback />
						</div>
						<div v-else contenteditable="false" class="media media__image">
							<button
								type="button"
								class="media-wrapper"
								:aria-label="t('text', 'Open image {name}', { name: alt || attachment?.name || src })"
								@click="handleImageClick">
								<img
									v-show="loaded"
									:src="imageUrl"
									:alt="alt"
									class="image__main"
									@load="onLoaded">
							</button>
						</div>
					</template>
					<template v-else>
						<ImageIcon
							class="image__main image__main--broken-icon"
							:size="100" />
					</template>
				</transition>
				<div v-if="showDisplayOptions && !showCard" class="image__display-options">
					<PreviewOptions
						:type="display"
						:options="displayOptions"
						:deleteLabel="t('text', 'Delete this attachment')"
						@toggle="setDisplay"
						@delete="onDelete" />
				</div>
				<transition name="fade">
					<div
						v-if="showImage"
						v-show="loaded"
						class="image__caption"
						:title="alt">
						<figcaption v-if="!isEditable">
							{{ alt }}
						</figcaption>
						<div v-else class="image__caption__wrapper">
							<input
								v-show="!isMediaAttachment"
								ref="altInput"
								type="text"
								class="image__caption__input"
								:value="alt"
								@blur="updateAlt"
								@keyup="updateAlt">
							<div
								v-if="showImageDeleteIcon"
								contenteditable="false"
								class="image__caption__delete">
								<NcButton
									:aria-label="t('text', 'Delete this image')"
									:title="t('text', 'Delete this image')"
									@click="onDelete">
									<template #icon>
										<DeleteIcon />
									</template>
								</NcButton>
							</div>
						</div>
					</div>
				</transition>
				<div class="image__modal">
					<ShowImageModal
						:images="embeddedImageList"
						:startIndex="imageIndex"
						:show="showImageModal"
						@close="showImageModal = false" />
				</div>
			</div>
			<div v-else-if="canDisplayPlaceholder" class="image__placeholder">
				<NcBlurHash
					:hash="imageBlurhash"
					:style="blurhashSize"
					aria-hidden="true" />
			</div>
			<div v-else class="image-view__cant_display">
				<transition name="fade">
					<div v-show="loaded" class="image__caption">
						<input
							ref="altInput"
							type="text"
							:value="alt"
							:disabled="!isEditable"
							@blur="updateAlt"
							@keyup.enter="updateAlt">
					</div>
				</transition>
			</div>
			<small v-if="errorMessage" class="image__error-message">
				{{ errorMessage }}
			</small>
		</figure>
	</NodeViewWrapper>
</template>

<script>
import { getCurrentUser } from '@nextcloud/auth'
import { showError } from '@nextcloud/dialogs'
import { emit } from '@nextcloud/event-bus'
import { t } from '@nextcloud/l10n'
import { nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'
import { onClickOutside } from '@vueuse/core'
import { ref, useTemplateRef } from 'vue'
import NcBlurHash from '@nextcloud/vue/components/NcBlurHash'
import NcButton from '@nextcloud/vue/components/NcButton'
import { NcReferenceList } from '@nextcloud/vue/components/NcRichText'
import PreviewOptions from '../components/Editor/PreviewOptions.vue'
import ShowImageModal from '../components/ImageView/ShowImageModal.vue'
import { useAttachmentResolver } from '../components/Editor.provider.ts'
import { TrashCan as DeleteIcon, Image as ImageIcon } from '../components/icons.js'
import { canPreviewAttachment, getAttachmentDisplay, getAttachmentView } from '../helpers/attachmentDisplay.ts'
import { fileIdUrl } from '../helpers/links.js'
import { logger } from '../helpers/logger.ts'

/**
 * Whether the viewer can open an attachment
 *
 * @param {object} attachment the attachment to open
 */
function canOpenInViewer(attachment) {
	const viewer = window.OCA?.Viewer
	return Boolean(viewer
		// Viewer is not in use
		&& !viewer.file
		// Viewer supports mimetype
		&& viewer.mimetypes.includes(attachment?.mimetype)
		// Attachment is accessible via DAV, i.e. not in a single file share
		&& attachment?.davPath)
}

/**
 * Whether the viewer can show files of the attachment's mimetype
 *
 * @param {object} attachment the attachment to show
 */
function isViewable(attachment) {
	return Boolean(window.OCA?.Viewer?.mimetypes?.includes(attachment?.mimetype))
}

class LoadImageError extends Error {
	constructor(reason, imageUrl) {
		super(reason?.message || t('text', 'Failed to load'))
		this.reason = reason
		this.imageUrl = imageUrl
	}
}

export default {
	name: 'ImageView',
	components: {
		ImageIcon,
		DeleteIcon,
		NcButton,
		NcBlurHash,
		NcReferenceList,
		PreviewOptions,
		ShowImageModal,
		NodeViewWrapper,
	},

	mixins: [useAttachmentResolver],
	props: nodeViewProps,
	emits: ['error'],

	setup() {
		const imageView = useTemplateRef('imageView')
		const showIcons = ref(false)
		onClickOutside(imageView, () => {
			showIcons.value = false
		})
		return { imageView, showIcons }
	},

	data() {
		return {
			attachment: null,
			attachmentPromise: null,
			imageLoaded: false,
			imageWidth: 0,
			imageHeight: 0,
			wrapperWidth: 0,
			resizeObserver: null,
			imageBlurhash: null,
			loaded: false,
			failed: false,
			imageUrl: null,
			errorMessage: null,
			attachmentSize: null,
			showImageModal: false,
			imageIndex: null,
			isEditable: false,
			isLastInserted: false,
			embeddedImageList: [],
			loadIntersectionObserver: null,
		}
	},

	computed: {
		attachmentType() {
			if (this.attachment) {
				return this.attachment.isImage ? 'image' : 'media'
			} else {
				return null
			}
		},

		isMediaAttachment() {
			return this.attachmentType === 'media'
		},

		canOpenInViewer() {
			return canOpenInViewer(this.attachment)
		},

		showDeleteIcon() {
			return this.isEditable && this.showIcons
		},

		showImageDeleteIcon() {
			return this.showDeleteIcon && this.showImage && !this.showDisplayOptions
		},

		/**
		 * Block attachment stored in the attachments folder of the document
		 */
		isDocumentAttachment() {
			return this.node.type.name === 'image' && Boolean(this.attachment?.fileId)
		},

		display() {
			if (!this.isDocumentAttachment) {
				return this.isMediaAttachment ? 'card' : 'preview'
			}
			return getAttachmentDisplay(this.node.attrs.title, this.attachment.isImage)
		},

		attachmentView() {
			return getAttachmentView({
				display: this.display,
				isImage: !this.isMediaAttachment,
				isViewable: isViewable(this.attachment),
				hasUser: Boolean(getCurrentUser()),
			})
		},

		showFileEmbed() {
			return this.attachmentView === 'embed'
		},

		showCard() {
			return this.attachmentView === 'card'
		},

		showImage() {
			return this.attachmentView === 'image'
		},

		showDisplayOptions() {
			return this.isEditable && this.isDocumentAttachment
		},

		displayOptions() {
			const options = [{ value: 'card', label: t('text', 'Card') }]
			if (canPreviewAttachment(!this.isMediaAttachment, isViewable(this.attachment))) {
				options.push({ value: 'preview', label: t('text', 'Preview') })
			}
			return options
		},

		fileReferenceUrl() {
			return fileIdUrl(this.attachment.fileId)
		},

		canDisplayImage() {
			if (this.failed && this.loaded) {
				return true
			}

			return this.loaded && this.imageLoaded
		},

		canDisplayPlaceholder() {
			return this.imageHeight > 0
		},

		blurhashSize() {
			if (this.imageWidth > 0 && this.imageHeight > 0) {
				const ratio = this.imageWidth / this.imageHeight
				const newWidth
					= this.wrapperWidth - 12 > this.imageWidth
						? this.imageWidth
						: this.wrapperWidth - 12
				const newHeight = newWidth / ratio

				return {
					width: `${newWidth}px`,
					height: `${newHeight}px`,
				}
			}
			return {}
		},

		src: {
			get() {
				return this.node.attrs.src || ''
			},

			set(src) {
				this.updateAttributes({
					src,
				})
			},
		},

		alt: {
			get() {
				return this.node.attrs.alt ? this.node.attrs.alt : ''
			},

			set(alt) {
				this.updateAttributes({
					alt,
				})
			},
		},
	},

	watch: {
		src(current) {
			this.attachment = null
			this.attachmentPromise = this.$attachmentResolver.resolve(current)
			this.loadAttachmentMetadata()
			this.loadPreview().catch(this.onImageLoadFailure)
		},
	},

	beforeMount() {
		this.isEditable = this.editor.isEditable
		this.editor.on('update', this.onUpdate)
		this.editor.on('transaction', this.onTransaction)
	},

	mounted() {
		this.attachmentPromise = this.$attachmentResolver.resolve(this.src)
		this.loadAttachmentMetadata()
		this.setupResizeObserver()

		// Load image directly if lazy loading is disabled
		if (this.extension?.options?.noLazyImages === true) {
			this.loadPreview().catch(this.onImageLoadFailure)
			return
		}

		this.$nextTick(() => {
			// nextTick is necessary, intersection detection is slightly unreliable without it
			const options = {
				root: null,
				threshold: 0,
			}
			const startImageLoad = (entries, observer) => {
				if (entries[0].isIntersecting) {
					observer.disconnect()
					this.loadPreview().catch(this.onImageLoadFailure)
				}
			}
			this.loadIntersectionObserver = new IntersectionObserver(
				startImageLoad,
				options,
			)
			this.loadIntersectionObserver.observe(this.$el)
		})
	},

	beforeUnmount() {
		this.editor.off('update', this.onUpdate)
		this.editor.off('transaction', this.onTransaction)
		this.loadIntersectionObserver?.disconnect()
		this.resizeObserver?.disconnect()
	},

	methods: {
		onUpdate({ editor }) {
			this.isEditable = editor.isEditable
		},

		onTransaction({ transaction }) {
			const trMeta = transaction.getMeta('insertedAttachmentSrc')
			if (trMeta?.src === this.src) {
				this.isLastInserted = true
			}
		},

		setupResizeObserver() {
			if (!this.$refs.wrapper) {
				return
			}
			this.resizeObserver = new ResizeObserver((entries) => {
				const width = entries[0].contentRect.width
				if (width > 0) {
					this.wrapperWidth = width
				}
			})

			this.resizeObserver.observe(this.$refs.wrapper)
		},

		async loadAttachmentMetadata() {
			try {
				this.attachment = await this.attachmentPromise

				const metadata = this.attachment?.metadata || null

				if (metadata) {
					const size = metadata['photos-size']?.value
					this.imageWidth = size?.width || 0
					this.imageHeight = size?.height || 0

					this.imageBlurhash = metadata.blurhash?.value || null
				}
			} catch (err) {
				// TODO: bump up to warn when the Photos dependency is gone (i.e., we can expect the metadata to exist)
				logger.debug('Failed to load attachment metadata', { err })
			}
		},

		async loadPreview() {
			if (!this.attachment) {
				this.attachment = await this.attachmentPromise
			}
			if (!this.attachment.previewUrl) {
				throw new Error('Attachment source was not resolved')
			}
			return new Promise((resolve, reject) => {
				const img = new Image()
				img.onload = async () => {
					this.imageUrl = this.attachment.previewUrl
					this.imageLoaded = true
					this.loaded = true
					this.attachmentSize = this.attachment.size
					// once the image is loaded, we can stop tracking the container width
					//  since we only use it for sizing the placeholder
					this.resizeObserver?.disconnect()
				}
				img.onerror = (e) => {
					reject(new LoadImageError(e, this.attachment.previewUrl))
				}
				img.src = this.attachment.previewUrl
			})
		},

		onImageLoadFailure(err) {
			this.failed = true
			this.imageLoaded = false
			this.loaded = true
			this.errorMessage = err.message

			if (err instanceof LoadImageError) {
				this.errorMessage = `${this.errorMessage} ${this.src}`
			}

			this.$emit('error', { error: err, src: this.src })
		},

		updateAlt(event) {
			this.updateAttributes({
				alt: event.target.value,
			})
		},

		onLoaded() {
			this.loaded = true
			this.$nextTick(() => {
				if (this.isLastInserted) {
					this.$refs.altInput?.focus()
				}
			})
		},

		async updateEmbeddedImageList() {
			this.embeddedImageList = []
			// Get all images that succeeded to load
			const imageViews = Array.from(document.querySelectorAll('figure[data-component="image-view"][data-attachment-type="image"]:not(.image-view--failed).image-view'))
			for (const imgv of imageViews) {
				const src = imgv.getAttribute('data-src')
				if (!this.embeddedImageList.find((i) => i.src === src)) {
					// Don't add duplicates (e.g. when several editors are loaded in HTML document)
					const attachment = await this.$attachmentResolver.resolve(imgv.getAttribute('data-src'))
					this.embeddedImageList.push({
						src,
						...attachment,
					})
				}
			}
		},

		handleAttachmentClick() {
			if (canOpenInViewer(this.attachment)) {
				OCA.Viewer.open({ path: this.attachment.davPath })
				return
			}

			// Download file
			if (this.attachment.fullUrl) {
				window.location.assign(this.attachment.fullUrl)
			}
		},

		async handleImageClick() {
			await this.updateEmbeddedImageList()
			this.imageIndex = this.embeddedImageList.findIndex((i) => i.src === this.src)
			if (this.imageIndex !== -1) {
				this.showImageModal = true
			} else {
				logger.error(
					'Could not find image in attachments list',
					this.attachment,
				)
				showError(t('text', 'Could not find image in attachments list.'))
			}
		},

		onCardClick() {
			if (this.isMediaAttachment) {
				this.handleAttachmentClick()
			} else {
				this.handleImageClick()
			}
		},

		setDisplay(display) {
			this.updateAttributes({ title: display })
		},

		onDelete() {
			emit('text:image-node:delete', this.imageUrl)
			this.deleteNode()
		},

		t,
	},
}
</script>

<style scoped lang="scss">
.image {
	margin: 0;
	padding: 0;

	&,
	* {
		-webkit-user-modify: read-only !important;
	}
}

.image__caption {
	text-align: center;
	color: var(--color-text-lighter);
	display: flex;
	align-items: center;
	justify-content: center;
	&__wrapper {
		position: relative;
	}
	&__delete {
		display: flex;
		flex-basis: 20%;
		align-items: center;
		width: 20px !important;
		height: 20px;
		position: absolute;
		bottom: -1px;
		right: -3px;
		&,
		svg {
			cursor: pointer;
		}
	}
	.image__caption__wrapper {
		flex-basis: 80%;
	}
	input[type='text'] {
		width: 85%;
		text-align: center;
		background-color: transparent;
		border: none !important;
		color: var(--color-text-maxcontrast) !important;

		&:focus {
			border: 2px solid var(--color-border-dark) !important;
			color: var(--color-main-text) !important;
		}
	}
	figcaption {
		color: var(--color-text-maxcontrast) !important;
		max-width: 80%;
		text-align: center;
		width: fit-content;
	}
}

.image__loading {
	height: 100px;
}

.image__placeholder {
	padding: 7px 6px;
	margin-bottom: 26px;
	position: relative;
	text-align: center;
}

.image__main {
	max-height: calc(100vh - 50px - 50px);
	margin: auto;
}

.image__main--broken-icon,
.image__error-message {
	color: var(--color-text-maxcontrast);
}

.image__error-message {
	display: block;
	text-align: center;
}

.image__view {
	text-align: center;
	position: relative;

	img {
		max-width: 100%;
	}

	&:hover {
		input[type='text'] {
			border: 2px solid var(--color-border-dark) !important;
			color: var(--color-main-text) !important;
		}
	}
}

.media {
	display: flex;
	align-items: center;
	justify-content: left;
	padding-bottom: 0;

	&__image {
		justify-content: center;
	}

	.media-wrapper {
		display: flex;
		padding: 0;
		border: 0;
		background: transparent;
		font: inherit;
		cursor: pointer;
		&:disabled {
			cursor: default;
		}
		text-decoration: none;
		color: var(--color-main-text);

		&__attachment {
			border: 2px solid var(--color-border);
			border-radius: var(--border-radius-large);
			padding: 8px;

			img {
				width: var(--default-clickable-area);
				height: var(--default-clickable-area);
			}
		}

		.metadata {
			margin-left: 8px;
			display: flex;
			flex-direction: column;
			align-items: start;

			span {
				line-height: 20px;
				font-weight: normal;

				&.size {
					color: var(--color-text-maxcontrast);
				}
			}
		}
	}

	.buttons {
		margin-left: 8px;
	}

	&__embed {
		display: block;
		text-align: start;
	}
}

.image__display-options {
	position: absolute;
	top: calc(var(--default-grid-baseline) * 3);
	inset-inline-end: calc(var(--default-grid-baseline) * 3);
	z-index: 1;
	background-color: var(--color-main-background);
	border-radius: var(--border-radius-element);
}

.fade-enter-active {
	transition: opacity 0.3s ease-in-out;
}

.fade-enter-to {
	opacity: 1;
}

.fade-enter-from {
	opacity: 0;
}
</style>
