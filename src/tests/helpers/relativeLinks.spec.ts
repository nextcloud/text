/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { beforeEach, describe, expect, test, vi } from 'vitest'
import {
	isRelativeLink,
	relativeLinkUrl,
	resolveRelativeLink,
} from '../../helpers/relativeLinks.ts'

const { publicShare, activeApp } = vi.hoisted(() => ({
	publicShare: { value: false },
	activeApp: { value: 'files' },
}))

vi.mock('@nextcloud/initial-state', async (importOriginal) => ({
	...(await importOriginal()),
	loadState: (app: string, key: string, fallback: unknown) => (app === 'core' && key === 'active-app' ? activeApp.value : fallback),
}))

vi.mock('@nextcloud/sharing/public', () => ({
	isPublicShare: () => publicShare.value,
}))

const file = '/Notes/links/index.md'

describe('resolveRelativeLink', () => {
	beforeEach(() => {
		publicShare.value = false
		activeApp.value = 'files'
	})

	test.each([
		['sub/page.md', '/Notes/links/sub/page.md'],
		['./sub/page.md', '/Notes/links/sub/page.md'],
		['page.md', '/Notes/links/page.md'],
		['../other/page.md', '/Notes/other/page.md'],
		['../../top.md', '/top.md'],
		['../../', '/'],
		['example.com/page', '/Notes/links/example.com/page'],
		['sub/', '/Notes/links/sub'],
		['.', '/Notes/links'],
		['sub/page.md#heading', '/Notes/links/sub/page.md'],
		['My%20Page.md', '/Notes/links/My Page.md'],
		['My Page.md', '/Notes/links/My Page.md'],
		['100%.md', '/Notes/links/100%.md'],
	])('resolves %s', (href, expected) => {
		expect(resolveRelativeLink(href, file)).toBe(expected)
	})

	test('resolves against a path without leading slash', () => {
		expect(resolveRelativeLink('page.md', 'Notes/index.md')).toBe('/Notes/page.md')
	})

	test('resolves next to a file in the root folder', () => {
		expect(resolveRelativeLink('page.md', '/index.md')).toBe('/page.md')
		expect(resolveRelativeLink('./', '/index.md')).toBe('/')
	})

	test.each([
		['https://example.org/page.md'],
		['mailto:name@example.org'],
		['/apps/files/files?dir=/Notes'],
		['#heading'],
		['?dir=/Notes'],
		['page.md?fileId=123'],
		['../../../outside.md'],
		[''],
	])('leaves %s alone', (href) => {
		expect(resolveRelativeLink(href, file)).toBe(null)
	})

	test('needs the path of the open file', () => {
		expect(resolveRelativeLink('page.md', undefined)).toBe(null)
	})

	test('leaves links in Collectives alone', () => {
		activeApp.value = 'collectives'
		expect(resolveRelativeLink('page.md', file)).toBe(null)
	})

	test('leaves links on public shares alone', () => {
		publicShare.value = true
		expect(resolveRelativeLink('page.md', file)).toBe(null)
	})
})

describe('isRelativeLink', () => {
	// In Markdown a link target without a scheme is a relative path,
	// as on GitHub and in browsers, even if it looks like a domain.
	test.each([['sub/page.md'], ['./page.md'], ['../page.md'], ['example.com/page'], ['user@host']])('%s is relative', (href) => {
		expect(isRelativeLink(href)).toBe(true)
	})

	// The file id is exact, the path next to it may be outdated.
	test('a link with ?fileId= is not resolved by its path', () => {
		expect(isRelativeLink('sub/page.md?fileId=123')).toBe(false)
	})
})

describe('relativeLinkUrl', () => {
	test('links to the Text route with the path', () => {
		expect(relativeLinkUrl('/Notes/links/sub/page.md'))
			.toBe('http://localhost:3000/apps/text/link?path=%2FNotes%2Flinks%2Fsub%2Fpage.md')
	})

	test('encodes spaces, hashes and ampersands', () => {
		const url = new URL(relativeLinkUrl('/My Notes/a&b #1.md'))
		expect(url.searchParams.get('path')).toBe('/My Notes/a&b #1.md')
		expect(url.hash).toBe('')
	})
})
