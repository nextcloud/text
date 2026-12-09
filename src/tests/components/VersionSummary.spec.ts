/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { ComparedPair } from '../../comparison/versionEnds.ts'
import type { SummaryView } from '../../versionSummary/summaries.ts'

import { showError } from '@nextcloud/dialogs'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref, shallowRef } from 'vue'
import ComparisonChangeList from '../../components/ComparisonChangeList.vue'
import VersionSummary from '../../components/VersionSummary.vue'
import { createComparisonSession } from '../../comparison/session.ts'

const view = shallowRef<SummaryView>({ kind: 'ready' })
const generate = vi.fn(async () => {})
vi.mock('../../versionSummary/summaries.ts', () => ({ useVersionSummary: () => ({ view, generate, retry: vi.fn() }) }))
const versions = ref([
	{ id: 'current', mtime: 2000, label: 'Draft <v2> & final', author: null },
	{ id: '1000', mtime: 1000, label: '', author: { id: 'ann', displayName: 'Ann & Bob <ab@example.com>' } },
])
vi.mock('../../comparison/versions.ts', () => ({ useFileVersions: () => ({ versions }) }))
vi.mock('@nextcloud/dialogs', () => ({ showError: vi.fn() }))

// Shows the panel in place, as the popover does once opened
const NcPopover = defineComponent((_, { slots }) => () => h('div', [slots.trigger?.({ attrs: {} }), slots.default?.()]))
const session = createComparisonSession('# Plan\n\nRuns 2 weeks\n\n# Budget\n\n10 €', '# Plan\n\nRuns 3 weeks\n\n# Budget\n\n12 €')
const reload = vi.fn()
// Errors the component let through, which the browser would report as unhandled
const errorHandler = vi.fn()

function show(comparison = session) {
	const pair = { fileId: 7, from: '1000', to: 'current', nodes: {} as ComparedPair['nodes'], saved: { from: 1000, to: 2000 } }
	const texts = { fromHash: 'a'.repeat(64), toHash: 'b'.repeat(64), utf8: true, size: 50 }
	return mount(VersionSummary, { props: { pair, texts, session: comparison, fileName: 'plan.md', reload }, global: { stubs: { NcPopover }, config: { errorHandler } } })
}

afterEach(() => {
	vi.clearAllMocks()
})

describe('VersionSummary', () => {
	it('counts the changes at once, and starts a summary on request', async () => {
		view.value = { kind: 'ready' }
		const wrapper = show()

		expect(wrapper.text()).toContain('2 changes')
		expect(wrapper.text()).toContain('The texts of both versions are sent to the AI provider of this Nextcloud.')
		await wrapper.find('button').trigger('click')
		expect(generate).toHaveBeenCalledOnce()
	})

	it('shows the gist, then the whole summary with the versions as named, and copies it', async () => {
		view.value = { kind: 'done', summary: 'The pilot runs longer.\n\n- Budget: 12 €' }
		const writeText = vi.fn().mockResolvedValue(undefined)
		Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
		const wrapper = show()

		expect(wrapper.find('.text-version-summary__gist').text()).toBe('The pilot runs longer.')
		const notice = wrapper.find('.text-version-summary__notice').text()
		expect(notice).toContain('Ann & Bob <ab@example.com>')
		expect(notice).toContain('the current version "Draft <v2> & final"')
		await wrapper.find('[aria-label="Copy summary"]').trigger('click')
		expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/^AI summary of changes in plan\.md, From .+ \(AI-generated, may omit or misstate changes\):\n\nThe pilot runs longer\.\n\n- Budget: 12 €$/))
		await flushPromises()
		expect(wrapper.find('[aria-label="Copied"]').exists()).toBe(true)
	})

	it.each([
		['missing', undefined],
		['refused', { writeText: () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')) }],
	])('says so when the clipboard is %s', async (_, clipboard) => {
		view.value = { kind: 'done', summary: 'The pilot runs longer.' }
		Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true })
		const wrapper = show()

		await wrapper.find('[aria-label="Copy summary"]').trigger('click')
		await flushPromises()
		expect(errorHandler).not.toHaveBeenCalled()
		expect(showError).toHaveBeenCalledWith('Could not copy to the clipboard')
		expect(wrapper.find('[aria-label="Copy summary"]').exists()).toBe(true)
	})

	it('jumps from a changed section to its first change, also when it is the current one already', async () => {
		view.value = { kind: 'done', summary: 'The pilot runs longer.' }
		const select = vi.spyOn(session, 'select')
		const scroll = vi.spyOn(session, 'scrollToCurrent')
		const wrapper = show()

		const chips = wrapper.findAll('.text-version-summary__sections button')
		expect(chips.map((chip) => chip.text())).toEqual(['Plan (1)', 'Budget (1)'])
		await chips[1]!.trigger('click')
		expect(select).toHaveBeenCalledWith(session.visibleChanges.value[1]!.id)
		await chips[1]!.trigger('click')
		await flushPromises()
		expect(scroll).toHaveBeenCalledTimes(2)
	})

	it('counts the changes of each section as the list of changes does', () => {
		view.value = { kind: 'done', summary: 'The note is gone.' }
		// Removed right before a heading: under the section above it
		const removal = createComparisonSession('# Plan\n\nRuns 2 weeks\n\nOld note\n\n# Budget\n\n10 €', '# Plan\n\nRuns 3 weeks\n\n# Budget\n\n12 €')
		const chips = show(removal).findAll('.text-version-summary__sections button').map((chip) => chip.text())
		const list = mount(ComparisonChangeList, { props: { changes: removal.visibleChanges.value, currentId: null, afterDocument: removal.editors.after.state.doc } })
		const sections = list.findAll('.text-comparison__sections > li').map((section) => `${section.find('h3').text()} (${section.findAll('.text-comparison__change').length})`)

		expect(chips).toEqual(['Plan (2)', 'Budget (1)'])
		expect(chips).toEqual(sections)
		removal.destroy()
	})

	it('reloads the comparison after the file changed', async () => {
		view.value = { kind: 'problem', text: 'This file changed after you opened the comparison.', next: 'reload' }
		const wrapper = show()

		await wrapper.find('button').trigger('click')
		expect(reload).toHaveBeenCalledOnce()
	})

	it('tells assistive technology once that a summary is under way', async () => {
		view.value = { kind: 'ready' }
		const wrapper = show()
		view.value = { kind: 'waiting', position: 2 }
		await nextTick()
		view.value = { kind: 'waiting', position: 1 }
		await nextTick()

		expect(wrapper.find('[role="status"]').text()).toBe('Summarizing changes…')
		expect(wrapper.text()).toContain('Position 1 in the queue')
	})
})
