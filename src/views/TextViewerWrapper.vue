<!--
  - SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->

<script setup lang="ts">
import type { IFile } from '@nextcloud/files'
import type { ViewerBeforeDownloadDetail } from '@nextcloud/viewer'
import type { ResponseDataDetailed } from 'webdav'

import axios from '@nextcloud/axios'
import { getClient, getRootPath } from '@nextcloud/files/dav'
import { t } from '@nextcloud/l10n'
import { computed, onMounted, provide, ref, useHost, useTemplateRef, watch } from 'vue'
import ViewerComponent from '../components/ViewerComponent.vue'
import ViewerVersionComparison from '../components/ViewerVersionComparison.vue'
import { HOOK_FILE_WRITTEN } from '../components/Editor.provider.ts'
import { closingSaveOf } from '../helpers/closingSaves.ts'
import { logger } from '../helpers/logger.ts'
import { openMimetypesMarkdown } from '../helpers/mime.js'

// Of what the viewer gives a handler's element (`ViewerProps` in
// @nextcloud/viewer), the editor only needs the file, and when comparing,
// the files compared and how
const props = defineProps<{
	file: IFile
	files?: IFile[]
	comparison?: 'side-by-side' | 'differences'
}>()

const emit = defineEmits<{
	loaded: []
	errored: [error: Error]
	'update:canSwipe': [canSwipe: boolean]
	'update:file': [file: IFile]
	// 'update:comparison': [comparison: 'side-by-side' | 'differences']
}>()

// An end-to-end encrypted file is read from its source, not opened collaboratively
const isEncrypted = computed(() => Boolean(props.file.attributes?.['e2ee-is-encrypted']))
// So is an older version of a file. It carries the file's own id, which is
// still needed to resolve its attachments
const isVersion = computed(() => props.file.root?.startsWith('/versions/') ?? false)
// Side by side, the current file is only read too, like the version next to it.
// Without an id, no editor can open the file
const forceSource = computed(() => isEncrypted.value
	|| isVersion.value
	|| !props.file.fileid
	|| props.comparison === 'side-by-side')

const isMarkdown = (file: IFile) => openMimetypesMarkdown.includes(file.mime ?? '')

// The part of a Markdown comparison this element shows, from the first file
// compared to the second: one of the documents side by side, or the changes
const comparisonPart = computed(() => {
	const [base, other] = props.files ?? []
	if (!props.comparison || !base || !other || !isMarkdown(base) || !isMarkdown(other)) {
		return undefined
	}
	if (props.comparison === 'differences') {
		return { base, other, part: 'changes' as const }
	}
	return { base, other, part: props.file.source === base.source ? 'before' as const : 'after' as const }
})

// The text of a file that is only read
const content = ref('')

watch(() => forceSource.value && !comparisonPart.value ? props.file.encodedSource : undefined, async (source, _, onCleanup) => {
	if (source === undefined) {
		return
	}
	// Set once another file is shown, or none
	let stale = false
	onCleanup(() => {
		stale = true
	})

	const { file, comparison } = props
	try {
		// The editor a comparison replaces may still be saving the file. The older
		// version waits too: both sides then show a failed save, which the viewer
		// clears once either loads
		if (comparison) {
			await closingSaveOf(file.fileid)
		}
	} catch (error) {
		logger.warn('The closing editor did not save', { error })
		if (!stale) {
			emit('errored', new Error(t('text', 'The latest edits could not be saved before comparing. Try again to compare the file as it is stored.')))
		}
		return
	}
	const text = await (isEncrypted.value ? fetchDecryptedContent(file) : fetchContent(source))
	if (stale) {
		return
	}
	content.value = text
	emit('loaded')
}, { immediate: true })

/**
 * Fetch the text of a file.
 *
 * @param source The URL of the file.
 */
async function fetchContent(source: string) {
	// Files are served without caching rules, so browsers may reuse an old copy
	const { data } = await axios.get<string>(source, { responseType: 'text', headers: { 'Cache-Control': 'no-cache' } })
	return data
}

/**
 * Fetch the text of an end-to-end encrypted file.
 *
 * @param file The file.
 */
async function fetchDecryptedContent(file: IFile) {
	const response = await getClient().getFileContents(
		`${getRootPath()}${file.path}`,
		{ details: true },
	) as ResponseDataDetailed<ArrayBuffer>
	const blob = new Blob([response.data], {
		type: response.headers['content-type'],
	})
	const reader = new FileReader()
	reader.readAsText(blob)
	return new Promise<string>((resolve) => {
		reader.onload = () => {
			resolve(reader.result as string)
		}
	})
}

/**
 * Show a change picked in the list in the documents side by side.
 */
function showChange() {
	// Once the viewer takes the view from its element:
	// emit('update:comparison', 'side-by-side')
}

// The viewer keeps the editor for a file the editor wrote itself, rather
// than mounting a new one for what it takes as another version
provide(HOOK_FILE_WRITTEN, (file: IFile) => emit('update:file', file))

// Swiping to select text would otherwise step to the next file
onMounted(() => emit('update:canSwipe', false))

// A download from the viewer gets the edits not saved yet too
const viewerComponent = useTemplateRef<InstanceType<typeof ViewerComponent>>('viewerComponent')
useHost()?.addEventListener('before-download', (event) => {
	const { detail } = event as CustomEvent<ViewerBeforeDownloadDetail>
	detail.waitUntil(viewerComponent.value?.saveWhenDirty() ?? Promise.resolve())
})
</script>

<template>
	<ViewerVersionComparison
		v-if="comparisonPart"
		:base="comparisonPart.base"
		:file="comparisonPart.other"
		:part="comparisonPart.part"
		@loaded="emit('loaded')"
		@select="showChange" />
	<ViewerComponent
		v-else
		ref="viewerComponent"
		:filename="file.path"
		:fileid="file.fileid"
		:forceSource
		:mime="file.mime"
		:content
		active
		:onLoadedHandler="() => emit('loaded')" />
</template>

<style lang="scss">
// The viewer centres the element a handler renders and leaves it to size
// itself, which suits a picture. The editor takes the width of its parent
// instead, so left inline the two sized each other and never settled.
text-viewer {
	display: block;
	width: 100%;
	height: 100%;
}
</style>
