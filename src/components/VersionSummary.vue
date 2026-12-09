<!--
  - SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->

<template>
	<div
		ref="root"
		class="text-version-summary"
		tabindex="-1"
		data-text-version-summary>
		<span v-if="!session.failed" class="text-version-summary__count">
			{{ n('text', '{count} change', '{count} changes', changes, { count: changes }) }}
		</span>
		<template v-if="view.kind === 'ready' || view.kind === 'unavailable'">
			<NcAssistantButton :disabled="view.kind === 'unavailable'" :text="t('text', 'Summarize changes')" @click="start" />
			<span class="text-version-summary__note">{{ note }}</span>
		</template>
		<span v-else-if="view.kind === 'waiting'" class="text-version-summary__note">
			<NcLoadingIcon :size="20" />
			{{ t('text', 'Summarizing changes…') }}
			<template v-if="view.position !== null">{{ t('text', 'Position {position} in the queue', { position: view.position }) }}</template>
		</span>
		<NcPopover
			v-else-if="view.kind === 'done'"
			v-model:shown="open"
			class="text-version-summary__popover"
			popupRole="dialog"
			placement="bottom-start">
			<template #trigger="{ attrs }">
				<NcButton
					v-bind="attrs"
					class="text-version-summary__gist"
					variant="tertiary"
					:title="gist">
					<template #icon>
						<NcAssistantIcon :size="20" />
					</template>
					<span dir="auto">{{ gist }}</span>
				</NcButton>
			</template>
			<section class="text-version-summary__panel" :aria-labelledby="titleId">
				<header class="text-version-summary__head">
					<h2 :id="titleId">
						{{ t('text', 'Summary of changes') }}
					</h2>
					<NcButton
						variant="tertiary"
						:aria-label="copied ? t('text', 'Copied') : t('text', 'Copy summary')"
						:title="copied ? t('text', 'Copied') : t('text', 'Copy summary')"
						@click="copy(copyText)">
						<template #icon>
							<CheckIcon v-if="copied" :size="20" />
							<ContentCopyIcon v-else :size="20" />
						</template>
					</NcButton>
				</header>
				<p class="text-version-summary__notice">
					{{ range }} · {{ t('text', 'AI-generated, may omit or misstate changes') }}
				</p>
				<!-- Each line in the language of the newer version, whatever the interface's direction -->
				<div class="text-version-summary__text" tabindex="0" data-text-version-summary-text>
					<p v-for="(line, index) in parts.gist" :key="index" dir="auto">
						{{ line }}
					</p>
					<section v-for="(group, index) in parts.groups" :key="index">
						<h3 v-if="group.label" dir="auto">
							{{ group.label }}
						</h3>
						<p v-for="(paragraph, paragraphIndex) in group.paragraphs" :key="paragraphIndex" dir="auto">
							{{ paragraph }}
						</p>
						<ul v-if="group.items.length" dir="auto">
							<li v-for="(item, itemIndex) in group.items" :key="itemIndex">
								{{ item }}
							</li>
						</ul>
					</section>
				</div>
				<template v-if="sections.some(({ name }) => name !== undefined)">
					<h3 :id="sectionsId">
						{{ t('text', 'Changed sections') }}
					</h3>
					<ul class="text-version-summary__sections" :aria-labelledby="sectionsId">
						<li v-for="section in sections" :key="section.id">
							<NcButton size="small" dir="auto" @click="jump(section.id)">
								{{ section.name ?? t('text', 'Beginning') }} ({{ section.count }})
							</NcButton>
						</li>
					</ul>
				</template>
			</section>
		</NcPopover>
		<template v-else-if="view.kind === 'problem'">
			<span class="text-version-summary__note text-version-summary__note--problem">{{ view.text }}</span>
			<NcButton
				v-if="view.next"
				ref="nextButton"
				class="text-version-summary__action"
				@click="actions[view.next].run()">
				{{ actions[view.next].label }}
			</NcButton>
		</template>
		<p class="text-comparison__sr-only" role="status">
			{{ announcement }}
		</p>
	</div>
</template>

<script setup lang="ts">
import type { ComparisonSession } from '../comparison/session.ts'
import type { ComparedPair, End } from '../comparison/versionEnds.ts'
import type { SummaryTexts, SummaryView } from '../versionSummary/summaries.ts'

import { showError } from '@nextcloud/dialogs'
import { n, t } from '@nextcloud/l10n'
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue'
import NcAssistantButton from '@nextcloud/vue/components/NcAssistantButton'
import NcAssistantIcon from '@nextcloud/vue/components/NcAssistantIcon'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcLoadingIcon from '@nextcloud/vue/components/NcLoadingIcon'
import NcPopover from '@nextcloud/vue/components/NcPopover'
import CheckIcon from 'vue-material-design-icons/Check.vue'
import ContentCopyIcon from 'vue-material-design-icons/ContentCopy.vue'
import { formatDates, isCurrent } from '../comparison/versionEnds.ts'
import { useFileVersions } from '../comparison/versions.ts'
import { parseSummary } from '../versionSummary/format.ts'
import { useVersionSummary } from '../versionSummary/summaries.ts'

const props = defineProps<{
	pair: ComparedPair
	texts: SummaryTexts
	session: ComparisonSession
	fileName: string
	/** Load both texts again, after the file changed */
	reload: () => void
}>()

const { view, generate, retry } = useVersionSummary(props.pair, props.texts)
const { versions } = useFileVersions(props.pair.fileId)
const root = useTemplateRef<HTMLElement>('root')
const nextButton = useTemplateRef<{ $el: HTMLElement }>('nextButton')
const titleId = useId()
const sectionsId = useId()
const open = ref(false)
const started = ref(false)

const changes = computed(() => props.session.visibleChanges.value.length)

const actions = {
	tryAgain: { label: t('text', 'Try again'), run: start },
	reload: { label: t('text', 'Reload comparison'), run: () => props.reload() },
	retry: { label: t('text', 'Retry now'), run: () => retry() },
}

const note = computed(() => view.value.kind === 'unavailable'
	? view.value.text
	: t('text', 'The texts of both versions are sent to the AI provider of this Nextcloud.'))

// The button goes away: the keyboard stays in the summary
async function start() {
	started.value = true
	const hadFocus = root.value?.contains(document.activeElement) ?? false
	const done = generate()
	if (hadFocus) {
		await nextTick()
		root.value?.focus()
	}
	await done
	// After a failure, the keyboard goes where the user can go on, unless it moved elsewhere
	if (hadFocus && document.activeElement === root.value) {
		await nextTick()
		nextButton.value?.$el.focus()
	}
}

const parts = computed(() => view.value.kind === 'done' ? parseSummary(view.value.summary) : { gist: [], groups: [] })

const gist = computed(() => {
	const [group] = parts.value.groups
	return parts.value.gist[0] ?? group?.paragraphs[0] ?? group?.items[0] ?? ''
})

/**
 * The changes under each heading of the newer version, for jumping to the first.
 * As the list of changes: a block removed right before a heading counts under the one above.
 */
const sections = computed(() => {
	if (props.session.failed) {
		return []
	}
	const headings: { pos: number, name: string }[] = []
	props.session.editors.after.state.doc.forEach((node, pos) => {
		if (node.type.name === 'heading' && node.textContent.trim()) {
			headings.push({ pos, name: node.textContent.trim() })
		}
	})
	const found = new Map<number, { id: string, name?: string, count: number }>()
	for (const change of props.session.visibleChanges.value) {
		const heading = headings.findLast(({ pos }) => change.operation === 'delete' ? pos < change.after.from : pos <= change.after.from)
		const section = found.get(heading?.pos ?? -1)
		if (section) {
			section.count++
		} else {
			found.set(heading?.pos ?? -1, { id: change.id, name: heading?.name, count: 1 })
		}
	}
	return [...found.values()]
})

/**
 * Show the first change of a section in the comparison: in the documents, or in the list of changes.
 *
 * @param id Id of the change.
 */
async function jump(id: string) {
	open.value = false
	props.session.select(id)
	await nextTick()
	// Also when it was the current change already, and the reader scrolled away from it
	props.session.scrollToCurrent()
	root.value?.closest('.text-comparison')?.querySelector(`[data-comparison-select="${id}"]`)?.scrollIntoView({ block: 'nearest' })
}

/** Names and labels as typed: Vue escapes what it shows */
const raw = { escape: false, sanitize: false }

function describe(end: End, date: string) {
	const entry = versions.value?.find(({ id }) => id === props.pair[end])
	const details = [date, entry?.author?.displayName].filter(Boolean).join(', ')
	if (isCurrent(props.pair[end])) {
		return entry?.label
			? t('text', 'the current version "{label}" ({details})', { label: entry.label, details }, undefined, raw)
			: t('text', 'the current version ({details})', { details }, undefined, raw)
	}
	return entry?.label ? t('text', '"{label}" ({details})', { label: entry.label, details }, undefined, raw) : details
}

const range = computed(() => {
	// Both ends saved within one minute are told apart by their seconds
	const [from, to] = formatDates([props.pair.saved.from, props.pair.saved.to])
	return t('text', 'From {from} to {to}', { from: describe('from', from!), to: describe('to', to!) }, undefined, raw)
})

// Not @vueuse/core's useClipboard: its code would join a chunk that every Files page loads
const copied = ref(false)
async function copy(text: string) {
	try {
		// Missing where the page is not served over HTTPS
		await navigator.clipboard.writeText(text)
	} catch {
		showError(t('text', 'Could not copy to the clipboard'))
		return
	}
	copied.value = true
	setTimeout(() => {
		copied.value = false
	}, 1500)
}

const copyText = computed(() => {
	const heading = t('text', 'AI summary of changes in {file}, {range} (AI-generated, may omit or misstate changes):', { file: props.fileName, range: range.value }, undefined, raw)
	return `${heading}\n\n${view.value.kind === 'done' ? view.value.summary : ''}`
})

// Said once: not the queue position, which would be read out on each change
const announcement = ref('')
watch(view, (now: SummaryView) => {
	switch (now.kind) {
		case 'waiting':
			announcement.value = t('text', 'Summarizing changes…')
			break
		case 'done':
			announcement.value = t('text', 'The AI summary of the changes is ready.')
			break
		case 'problem':
			announcement.value = now.text
			break
		case 'unavailable':
			// What was never offered is not news
			announcement.value = started.value ? now.text : ''
	}
})
</script>

<style lang="scss">
.text-version-summary {
	$g: var(--default-grid-baseline);

	display: flex;
	flex: 0 1 auto;
	flex-wrap: wrap;
	align-items: center;
	gap: $g calc(2 * $g);
	min-inline-size: 0;
	padding-block: $g;

	&:focus-visible {
		outline: 2px solid var(--color-main-text);
	}

	&__count {
		flex-shrink: 0;
		color: var(--color-text-maxcontrast);
		white-space: nowrap;
	}

	// Beside the button while a few words fit there, below it otherwise; never cut short
	&__note {
		display: flex;
		flex: 1 1 15em;
		align-items: center;
		gap: $g;
		min-inline-size: 0;
		color: var(--color-text-maxcontrast);
		font-size: var(--font-size-small, 13px);
		line-height: 1.3;
		overflow-wrap: anywhere;

		&--problem {
			display: block;
			color: var(--color-error-text);
		}
	}

	&__action {
		flex-shrink: 0;
	}

	// The first sentence stays beside the count, cut short where the line ends
	&__popover {
		flex: 1 1 0;
		min-inline-size: 0;
	}

	& &__gist {
		max-inline-size: 100%;
	}

	&__panel {
		display: flex;
		flex-direction: column;
		gap: $g;
		inline-size: min(560px, calc(100vw - 8 * $g));
		max-block-size: min(70vh, 640px);
		padding: calc(3 * $g);

		h2, h3 {
			margin: 0;
			font-size: var(--default-font-size);
			font-weight: bold;
		}
	}

	&__head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	&__notice {
		color: var(--color-text-maxcontrast);
		font-size: var(--font-size-small, 13px);
	}

	&__text {
		flex: 1 1 auto;
		min-block-size: 0;
		overflow-y: auto;
		overflow-wrap: anywhere;
		line-height: 1.6;
		user-select: text;

		p, ul {
			margin: 0 0 $g;
		}

		ul {
			padding-inline-start: 1.25em;
			list-style: disc outside;
		}

		h3 {
			margin-block-start: calc(2 * $g);
		}
	}

	&__sections {
		display: flex;
		flex-wrap: wrap;
		gap: $g;
	}
}
</style>
