/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import PreviewView from '../../../nodes/PreviewView.vue'

vi.mock('@nextcloud/sharing/public', () => ({ isPublicShare: () => false }))

const routeUrl = 'http://localhost:3000/apps/text/link?path=%2FWiki%2Fsub%2Fpage.md'

function mountPreview(href: string) {
	return shallowMount(PreviewView, {
		props: {
			node: { attrs: { href } },
			extension: { options: { relativePath: '/Wiki/file.md', isEmbedded: false } },
			editor: { isEditable: true, on: vi.fn(), off: vi.fn() },
			getPos: () => 0,
			updateAttributes: vi.fn(),
			deleteNode: vi.fn(),
			decorations: [],
			selected: false,
			view: {},
			innerDecorations: {},
			HTMLAttributes: {},
		} as never,
		global: { stubs: { NodeViewWrapper: { template: '<div><slot /></div>' } } },
	})
}

describe('PreviewView', () => {
	beforeEach(() => {
		vi.stubGlobal('OCA', { ...window.OCA, Viewer: {} })
	})

	afterEach(() => {
		vi.unstubAllGlobals()
	})

	test('opens, copies and previews a relative link through the Text route', () => {
		const wrapper = mountPreview('sub/page.md')
		expect(wrapper.findComponent({ name: 'DisplayOptions' }).props('href')).toBe(routeUrl)
		expect(wrapper.findComponent({ name: 'NcReferenceList' }).props('text')).toBe(routeUrl)
	})

	test('keeps other links as they are', () => {
		const wrapper = mountPreview('https://example.org/')
		expect(wrapper.findComponent({ name: 'DisplayOptions' }).props('href')).toBe('https://example.org/')
	})
})
