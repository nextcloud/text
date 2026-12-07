/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { describe, expect, test } from 'vitest'
import {
	isRelativeLink,
	relativeLinkUrl,
	resolveRelativePath,
} from '../../helpers/relativeLinks.ts'

const file = '/Notes/links/index.md'

describe('resolveRelativePath', () => {
	test.each([
		['sub/page.md', '/Notes/links/sub/page.md'],
		['./sub/page.md', '/Notes/links/sub/page.md'],
		['page.md', '/Notes/links/page.md'],
		['../other/page.md', '/Notes/other/page.md'],
		['../../top.md', '/top.md'],
		['../../', '/'],
		['../../../outside.md', '/outside.md'],
		['example.com/page', '/Notes/links/example.com/page'],
		['sub/', '/Notes/links/sub'],
		['.', '/Notes/links'],
		['sub/page.md#heading', '/Notes/links/sub/page.md'],
		['My%20Page.md', '/Notes/links/My Page.md'],
		['My Page.md', '/Notes/links/My Page.md'],
		['100%.md', '/Notes/links/100%.md'],
	])('resolves %s', (href, expected) => {
		expect(resolveRelativePath(href, file)).toBe(expected)
	})

	test('resolves against a path without leading slash', () => {
		expect(resolveRelativePath('page.md', 'Notes/index.md')).toBe('/Notes/page.md')
	})

	test('resolves next to a file in the root folder', () => {
		expect(resolveRelativePath('page.md', '/index.md')).toBe('/page.md')
		expect(resolveRelativePath('./', '/index.md')).toBe('/')
	})

	test.each([
		['https://example.org/page.md'],
		['mailto:name@example.org'],
		['/apps/files/files?dir=/Notes'],
		['#heading'],
		['?dir=/Notes'],
		['page.md?fileId=123'],
		[''],
	])('leaves %s alone', (href) => {
		expect(resolveRelativePath(href, file)).toBe(null)
	})

	test('needs the path of the open file', () => {
		expect(resolveRelativePath('page.md', undefined)).toBe(null)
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

	// Only the file picker format is handled by file id, see `domHref`.
	test('a link with fileId as a later parameter is resolved by its path', () => {
		expect(isRelativeLink('sub/page.md?x=1&fileId=5')).toBe(true)
		expect(resolveRelativePath('sub/page.md?x=1&fileId=5', file)).toBe('/Notes/links/sub/page.md')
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
