/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Editor } from '@tiptap/core'

import { flushPromises, shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, test, vi } from 'vitest'
import LinkBubbleView from '../../../components/Link/LinkBubbleView.vue'
import Link from '../../../marks/Link.ts'
import createCustomEditor from '../../testHelpers/createCustomEditor.ts'

let editor: Editor

function mountBubble(props: { href: string, editHref?: string }) {
	editor = createCustomEditor('<p><a href="sub/page.md">Test</a></p>', [Link])
	return shallowMount(LinkBubbleView, {
		props: { editor, nodeStart: 1, ...props },
		global: { stubs: { NcTextField: { template: '<input>', methods: { focus() {} } } } },
	})
}

afterEach(async () => {
	await flushPromises()
	editor?.destroy()
})

describe('LinkBubbleView', () => {
	const routeUrl = 'http://localhost:3000/apps/text/link?path=%2FNotes%2Fsub%2Fpage.md'

	test('edits a relative link as written', async () => {
		const wrapper = mountBubble({ href: routeUrl, editHref: 'sub/page.md' })
		const vm = wrapper.vm as unknown as { startEdit: () => void, newHref: string }
		vm.startEdit()
		expect(vm.newHref).toBe('sub/page.md')
	})

	test('keeps a relative link when the edit changes nothing', async () => {
		const wrapper = mountBubble({ href: routeUrl, editHref: 'sub/page.md' })
		const vm = wrapper.vm as unknown as { startEdit: () => void, updateLink: () => void, setLinkContent: () => void }
		const setLinkContent = vi.spyOn(vm, 'setLinkContent')
		vm.startEdit()
		await flushPromises()
		vm.updateLink()
		expect(setLinkContent).not.toHaveBeenCalled()
		expect(editor.getHTML()).toContain('href="sub/page.md"')
	})

	test('shows a relative link as written, without a preview', () => {
		const wrapper = mountBubble({ href: routeUrl, editHref: 'sub/page.md' })
		const vm = wrapper.vm as unknown as { title: string, showPreview: boolean }
		expect(vm.title).toBe('sub/page.md')
		expect(vm.showPreview).toBe(false)
	})

	test('shows other links by their href', () => {
		const wrapper = mountBubble({ href: 'https://example.org/', editHref: 'https://example.org/' })
		expect((wrapper.vm as unknown as { title: string }).title).toBe('https://example.org/')
	})

	test('edits other links by their href', () => {
		const wrapper = mountBubble({ href: 'https://example.org/' })
		const vm = wrapper.vm as unknown as { startEdit: () => void, newHref: string }
		vm.startEdit()
		expect(vm.newHref).toBe('https://example.org/')
	})
})
