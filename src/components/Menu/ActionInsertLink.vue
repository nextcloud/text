<!--
  - SPDX-FileCopyrightText: 2022 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->

<template>
	<NcActions
		class="entry-action entry-action__insert-link"
		:title="actionEntry.label"
		:aria-label="actionEntry.label"
		:class="activeClass"
		:container="menuIDSelector"
		:data-text-action-entry="actionEntry.key"
		:name="actionEntry.label"
		:open="menuOpen"
		@update:open="onUpdateOpen">
		<template #icon>
			<component
				:is="icon"
				:name="actionEntry.label"
				:aria-label="actionEntry.label" />
		</template>
		<NcActionButton
			v-if="state.active"
			:data-text-action-entry="`${actionEntry.key}-remove`"
			@click="removeLink">
			<template #icon>
				<LinkOff />
			</template>
			{{ t('text', 'Remove link') }}
		</NcActionButton>
		<NcActionButton v-if="hasMenubarLinkCustomAction" @click="linkCustomAction">
			<template #icon>
				<component :is="menubarLinkCustomAction.icon" />
			</template>
			{{ menubarLinkCustomAction.label }}
		</NcActionButton>
		<NcActionButton
			v-if="!isUsingDirectEditing"
			:disabled="!networkOnline"
			:data-text-action-entry="`${actionEntry.key}-file`"
			@click="linkFileAndCloseMenu">
			<template #icon>
				<Folder />
			</template>
			{{ t('text', 'Link to file or folder') }}
		</NcActionButton>
		<NcActionInput
			v-if="isInputMode"
			v-model="href"
			type="text"
			:data-text-action-entry="`${actionEntry.key}-input`"
			@submit="linkWebsite">
			<template #icon>
				<Web />
			</template>
			{{ t('text', 'Link to website') }}
		</NcActionInput>
		<NcActionButton
			v-else
			:data-text-action-entry="`${actionEntry.key}-website`"
			@click="linkWebsite">
			<template #icon>
				<Web />
			</template>
			{{
				state.active
					? t('text', 'Update link')
					: t('text', 'Link to website')
			}}
		</NcActionButton>
		<NcActionButton
			:data-text-action-entry="`${actionEntry.key}-picker`"
			@click="linkPicker">
			<template #icon>
				<Shape />
			</template>
			{{ t('text', 'Open the Smart Picker') }}
		</NcActionButton>
	</NcActions>
</template>

<script>
import { loadState } from '@nextcloud/initial-state'
import { t } from '@nextcloud/l10n'
import { getMarkAttributes, isActive } from '@tiptap/core'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import NcActionInput from '@nextcloud/vue/components/NcActionInput'
import NcActions from '@nextcloud/vue/components/NcActions'
import { useFileProps } from '../../composables/useFileProps.ts'
import { useLinkFile } from '../../composables/useLinkFile.ts'
import { useNetworkState } from '../../composables/useNetworkState.ts'
import { logger } from '../../helpers/logger.ts'
import { HOOK_MENUBAR_LINK_CUSTOM_ACTION } from '../Editor.provider.ts'
import { Folder, LinkOff, Loading, Shape, Web } from '../icons.js'
import { BaseActionEntry } from './BaseActionEntry.js'
import { useMenuIDMixin } from './MenuBar.provider.js'

export default {
	name: 'ActionInsertLink',
	components: {
		NcActions,
		NcActionButton,
		NcActionInput,
		Folder,
		Loading,
		LinkOff,
		Web,
		Shape,
	},

	extends: BaseActionEntry,
	mixins: [useMenuIDMixin],
	inject: {
		menubarLinkCustomAction: {
			from: HOOK_MENUBAR_LINK_CUSTOM_ACTION,
			default: null,
		},
	},

	setup() {
		const base = BaseActionEntry.setup()
		const { networkOnline } = useNetworkState()
		const { relativePath } = useFileProps()
		const { linkFile } = useLinkFile({ editor: base.editor, relativePath })
		return {
			...base,
			linkFile,
			networkOnline,
		}
	},

	data: () => {
		return {
			href: '',
			isInputMode: false,
			/** Open state of the actions menu */
			menuOpen: false,
			isUsingDirectEditing:
				loadState('text', 'directEditingToken', null) !== null,
		}
	},

	computed: {
		activeClass() {
			return this.state.active ? 'is-active' : ''
		},

		hasMenubarLinkCustomAction() {
			return (
				typeof this.menubarLinkCustomAction?.action === 'function'
				&& this.menubarLinkCustomAction?.icon
			)
		},
	},

	methods: {
		/**
		 * Show the "Link to website" button instead of the URL input whenever the menu opens
		 *
		 * @param {boolean} open New open state reported by the menu
		 */
		onUpdateOpen(open) {
			if (open) {
				this.isInputMode = false
				this.href = ''
			}
			this.menuOpen = this.menuOpen || open
		},

		/**
		 * Open dialog and ask user which file to link to
		 * Triggered by the "link file" button
		 */
		async linkFileAndCloseMenu() {
			await this.linkFile()
			this.menuOpen = false
		},

		/**
		 * Allow user to enter an URL manually
		 * Triggered when by the "link url" button
		 *
		 * @param {Event} event Triggering event
		 */
		linkWebsite(event) {
			if (event?.type === 'submit') {
				const href = [...event.target.elements].filter((e) => e?.type === 'text')[0].value
				this.menuOpen = false
				this.isInputMode = false
				this.href = ''
				return this.setLink(href, href)
			}

			if (isActive(this.editor?.state, 'link')) {
				const attrs = getMarkAttributes(this.editor?.state, 'link')
				this.href = attrs.href
			}
			this.isInputMode = true
		},

		/**
		 * Save user entered URL as a link markup
		 * Triggered when the user submits the ActionInput
		 *
		 * @param {string} url href attribute of the link
		 * @param {string} text Text part of the link
		 */
		setLink(url, text) {
			// Heuristics for determining if we need a https:// prefix.
			const noPrefixes = [
				/^[a-zA-Z]+:/, // url with protocol ("mailTo:email@domain.tld")
				/^\//, // absolute path
				/\?fileId=/, // relative link with fileId
				/^\.\.?\//, // relative link starting with ./ or ../
				/^[^.]*[/$]/, // no dots before first '/' - not a domain name
				/^#/, // url fragment
			]
			if (url && !noPrefixes.find((regex) => url.match(regex))) {
				url = 'https://' + url
			}

			// Avoid issues when parsing urls later on in markdown that might be entered in an invalid format (e.g. "mailto: example@example.com")
			const href = url.replaceAll(' ', '%20')
			const chain = this.editor?.chain()
			chain.insertOrSetLink(text, { href })
			chain.focus().run()
		},

		/**
		 * Remove link markup at current position
		 * Triggered by the "remove link" button
		 */
		removeLink() {
			this.editor?.chain().unsetLink().focus().run()
			this.menuOpen = false
		},

		linkPicker() {
			this.menuOpen = false
			this.editor?.chain().focus().openLinkPicker().run()
		},

		linkCustomAction() {
			this.menubarLinkCustomAction
				.action()
				.then((result) => {
					this.insertLink(result)
				})
				.catch((error) => {
					logger.error('Custom link action promise rejected', error)
				})
		},

		insertLink(result) {
			if (!result) {
				return
			}
			const { link, title = '' } = typeof result === 'string' ? { link: result } : result
			const chain = this.editor?.chain()
			if (this.editor?.view.state?.selection.empty) {
				chain.focus().insertPreview(link, title).run()
			} else {
				chain.setLink({ href: link }).focus().run()
			}
		},

		t,
	},
}
</script>

<style scoped>
.action {
	/* to unify width of ActionInput and ActionButton */
	min-width: 218px;
}
</style>
