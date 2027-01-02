<!--
  - SPDX-FileCopyrightText: 2019 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->

<template>
	<div id="direct-editor" :class="{ 'icon-loading': saving }">
		<EditorReloader
			ref="editor"
			:initialSession
			:context
			active
			autofocus
			:mime="initial.mimetype"
			isDirectEditing
			@ready="loaded"
			@push:forbidden="onPushForbidden">
			<template v-if="isMobile" #header>
				<button class="icon-share" @click="share" />
				<button class="icon-close" @click="close" />
			</template>
		</EditorReloader>
	</div>
</template>

<script>
import { markRaw, reactive } from 'vue'
import EditorReloader from '../components/EditorReloader.vue'
import { logger } from '../helpers/logger.ts'

const log = reactive({
	messages: [],
	mtime: 0,
})

/**
 * Send a message to the host app
 *
 * @param {string} messageName name of the message
 * @param {object} attributes attributes to send
 */
function callMobileMessage(messageName, attributes) {
	logger.debug(`callMobileMessage ${messageName}`, { attributes })
	let message = messageName
	if (typeof attributes !== 'undefined') {
		message = {
			MessageName: messageName,
			Values: attributes,
		}
	}
	let attributesString = null
	try {
		attributesString = JSON.stringify(attributes)
	} catch {
		/* Continue without attributeString null */
	}

	// Forward to mobile handler
	if (
		window.DirectEditingMobileInterface
		&& typeof window.DirectEditingMobileInterface[messageName] === 'function'
	) {
		if (attributesString === null || typeof attributesString === 'undefined') {
			window.DirectEditingMobileInterface[messageName]()
		} else {
			window.DirectEditingMobileInterface[messageName](attributesString)
		}
	}

	// iOS webkit fallback
	if (
		window.webkit
		&& window.webkit.messageHandlers
		&& window.webkit.messageHandlers.DirectEditingMobileInterface
	) {
		window.webkit.messageHandlers.DirectEditingMobileInterface.postMessage(message)
	}

	window.postMessage(message)
}

window.addEventListener('message', function(message) {
	log.messages.push(message.data)
	logger.debug('postMessage', { message })
})

export default {
	name: 'DirectEditing',
	components: { EditorReloader },
	data() {
		return {
			initial: OCP.InitialState.loadState('text', 'file'),
			messages: log.messages,
			log,
			saving: false,
			closing: null,
		}
	},

	computed: {
		initialSession() {
			return JSON.parse(this.initial.session) || null
		},

		isMobile() {
			return (
				window.DirectEditingMobileInterface
				|| (window.webkit
					&& window.webkit.messageHandlers
					&& window.webkit.messageHandlers.DirectEditingMobileInterface)
			)
		},

		context() {
			return {
				id: this.initial.fileId,
				type: 'file',
			}
		},
	},

	beforeMount() {
		// API for the mobile apps, available once they received the loading message
		window.OCA = window.OCA ?? {}
		window.OCA.Text = {
			...window.OCA.Text,
			DirectEditing: {
				close: () => this.close(),
			},
		}
		callMobileMessage('loading')
	},

	mounted() {
		document
			.querySelector('meta[name="viewport"]')
			.setAttribute(
				'content',
				'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=0, viewport-fit=cover',
			)
	},

	methods: {
		/**
		 * Save, close the editing session and tell the mobile app to close the view
		 *
		 * @return {Promise<void>} resolves once the app was told to close, also if saving or closing failed
		 */
		close() {
			this.closing ??= markRaw(this.closeEditor())
			return this.closing
		},

		async closeEditor() {
			this.saving = true
			try {
				const timeout = new Promise((resolve) => setTimeout(resolve, 2000))
				await Promise.any([timeout, this.$refs.editor?.saveWhenDirty?.()])
				await this.$refs.editor?.close?.()
			} catch (error) {
				logger.error('Failed to close the editor', { error })
			} finally {
				callMobileMessage('close')
			}
		},

		share() {
			callMobileMessage('share')
		},

		loaded() {
			callMobileMessage('loaded')
		},

		reload() {
			callMobileMessage('reload')
		},

		onPushForbidden() {
			logger.warn('push was forbidden due to invalidated session')
			this.reload()
		},
	},
}
</script>

<style lang="scss">
body {
	position: fixed;
	background-color: var(--color-main-background);
}

#content[class='app-public'] {
	margin: 0;
	margin-top: 0;
	height: 100%;
	border-radius: 0;
}
</style>

<style scoped lang="scss">
#direct-editor {
	width: 100%;
	height: 100%;
	position: fixed;
	overflow: auto;
	box-sizing: border-box;
	padding-top: env(safe-area-inset-top);
	padding-right: max(var(--default-grid-baseline), env(safe-area-inset-right));
	padding-bottom: env(safe-area-inset-bottom);
	padding-left: max(var(--default-grid-baseline), env(safe-area-inset-left));

	&:deep(.text-editor) {
		height: 100%;
		top: 0;
	}
	&:deep(.text-editor__wrapper div.ProseMirror) {
		margin-top: 0;
	}
}

pre {
	width: 100%;
	max-width: 700px;
	margin: auto;
	background-color: var(--color-background-dark);
}

button {
	width: var(--default-clickable-area);
	height: var(--default-clickable-area);
	margin: 0;
	background-size: 16px;
	border: 0;
	background-color: transparent;
	opacity: 0.5;
	color: var(--color-main-text);
	background-position: center center;
	vertical-align: top;
	&:hover,
	&:focus,
	&:active {
		background-color: var(--color-background-dark);
	}
	&.is-active,
	&:hover,
	&:focus {
		opacity: 1;
	}
}
</style>
