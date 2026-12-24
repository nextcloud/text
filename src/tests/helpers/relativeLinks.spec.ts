/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { getCurrentUser } from '@nextcloud/auth'
import { showError } from '@nextcloud/dialogs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveReference } from '../../apis/references.ts'
import { openLink as defaultOpenLink, fileIdUrl, isRelativeHref } from '../../helpers/links.js'
import { clearRelativeTargetCache, createDocumentLinkHandler, resolveRelativePath } from '../../helpers/relativeLinks.ts'
import { client } from '../../services/WebdavClient.ts'

vi.mock('@nextcloud/files/dav', () => ({
	defaultRootPath: '/files/user1',
	getDefaultPropfind: () => '<propfind/>',
	resultToNode: ({ type, ...data }: { type: string }) => ({ ...data, type: type === 'directory' ? 'folder' : 'file' }),
}))

vi.mock('@nextcloud/dialogs', () => ({
	showError: vi.fn(),
}))

vi.mock('../../services/WebdavClient.ts', () => ({
	client: { stat: vi.fn() },
}))

vi.mock('../../apis/references.ts', () => ({
	resolveReference: vi.fn(),
}))

const DOCUMENT = '/RelLinks/index.md'

/**
 * Let the WebDAV client find the given files
 *
 * @param files - file ids by path
 * @param folders - paths of folders
 */
function serveFiles(files: Record<string, number>, folders: string[] = []) {
	vi.mocked(client.stat).mockImplementation(async (path: string) => {
		const fileid = files[path.replace('/files/user1', '')]
		if (!fileid) {
			throw Object.assign(new Error('Not found'), { status: 404 })
		}
		const type = folders.includes(path.replace('/files/user1', '')) ? 'directory' : 'file'
		return { data: { type, fileid } } as never
	})
}

describe('isRelativeHref', () => {
	it.each(['page.md', './page.md', '../page.md', 'sub/page.md#section', 'Page'])('%s is relative', (href) => {
		expect(isRelativeHref(href)).toBe(true)
	})

	it.each(['https://example.org', 'mailto:a@example.org', '/abs/page.md', '//example.org/a', '#anchor', '?query', '', null, undefined])('%s is not relative', (href) => {
		expect(isRelativeHref(href)).toBe(false)
	})
})

describe('resolveRelativePath', () => {
	it.each([
		['sub/page.md', '/RelLinks/index.md', '/RelLinks/sub/page.md'],
		['./sub/page.md', '/RelLinks/index.md', '/RelLinks/sub/page.md'],
		['../index.md', '/RelLinks/sub/page.md', '/RelLinks/index.md'],
		['../../../top.md', '/RelLinks/sub/page.md', '/top.md'],
		['with%20space.md', '/RelLinks/index.md', '/RelLinks/with space.md'],
		['b.md', '/My Notes/100%/a.md', '/My Notes/100%/b.md'],
		['page.md?fileId=123', '/RelLinks/index.md', '/RelLinks/page.md'],
	])('resolves %s relative to %s', (href, documentPath, path) => {
		expect(resolveRelativePath(href, documentPath)?.path).toBe(path)
	})

	it('keeps the fragment', () => {
		expect(resolveRelativePath('sub/page.md#section', DOCUMENT)).toEqual({ path: '/RelLinks/sub/page.md', hash: '#section' })
	})

	it('returns null for malformed escapes', () => {
		expect(resolveRelativePath('%E0%A4%A.md', DOCUMENT)).toBeNull()
	})
})

describe('createDocumentLinkHandler', () => {
	beforeEach(() => {
		vi.spyOn(window, 'open').mockImplementation(() => null)
		serveFiles({ '/RelLinks/sub/page.md': 42, '/RelLinks/sub/': 41 }, ['/RelLinks/sub/'])
	})

	afterEach(() => {
		clearRelativeTargetCache()
		vi.clearAllMocks()
		vi.restoreAllMocks()
	})

	const urlOf = (href: string) => new URL(href, window.location.href).href

	describe('with the default handler', () => {
		const handler = () => createDocumentLinkHandler(defaultOpenLink, () => DOCUMENT)

		it('opens the file a relative link points to in a new tab', async () => {
			await handler().openLink('sub/page.md#section')
			expect(client.stat).toHaveBeenCalledWith('/files/user1/RelLinks/sub/page.md', expect.anything())
			expect(window.open).toHaveBeenCalledExactlyOnceWith(fileIdUrl(42) + '#section', '_blank')
		})

		it('opens folders in a new tab', async () => {
			await handler().openLink('sub/')
			expect(window.open).toHaveBeenCalledWith(fileIdUrl(41), '_blank')
		})

		it('looks up each file once', async () => {
			await handler().openLink('sub/page.md')
			await handler().openLink('./sub/page.md#section')
			expect(client.stat).toHaveBeenCalledOnce()
			expect(window.open).toHaveBeenLastCalledWith(fileIdUrl(42) + '#section', '_blank')
		})

		it('looks up missing files again', async () => {
			await handler().openLink('missing.md')
			await handler().openLink('missing.md')
			expect(client.stat).toHaveBeenCalledTimes(2)
		})

		it('remembers the URLs relative links resolved to', async () => {
			const linkHandler = handler()
			expect(linkHandler.resolvedHref('sub/page.md')).toBeUndefined()
			await linkHandler.resolveHref('sub/page.md')
			await linkHandler.resolveHref('missing.md')
			expect(linkHandler.resolvedHref('sub/page.md')).toBe(fileIdUrl(42))
			expect(linkHandler.resolvedHref('missing.md')).toBeUndefined()
		})

		it('shows an error if there is no such file', async () => {
			await handler().openLink('missing.md')
			expect(showError).toHaveBeenCalledOnce()
			expect(window.open).not.toHaveBeenCalled()
		})

		it('falls back to the browser URL if the lookup fails', async () => {
			vi.mocked(client.stat).mockRejectedValueOnce(Object.assign(new Error('Server error'), { status: 500 }))
			await handler().openLink('sub/page.md')
			expect(window.open).toHaveBeenCalledWith(urlOf('sub/page.md'), '_blank')
			expect(showError).not.toHaveBeenCalled()
		})

		it('does not look up files without a logged in user', async () => {
			vi.mocked(getCurrentUser).mockReturnValueOnce(null)
			await handler().openLink('sub/page.md')
			expect(client.stat).not.toHaveBeenCalled()
			expect(window.open).toHaveBeenCalledWith(urlOf('sub/page.md'), '_blank')
		})

		it('resolves relative links to the file for previews', async () => {
			expect(await handler().resolveHref('sub/page.md')).toBe(fileIdUrl(42))
			expect(await handler().resolveHref('missing.md')).toBeNull()
			expect(resolveReference).not.toHaveBeenCalled()
		})
	})

	describe('with a custom handler', () => {
		it('passes other links unchanged', async () => {
			const openLink = vi.fn()
			await createDocumentLinkHandler(openLink, () => DOCUMENT).openLink('https://example.org/')
			expect(openLink).toHaveBeenCalledExactlyOnceWith('https://example.org/')
			expect(window.open).not.toHaveBeenCalled()
		})

		it('opens other links in a new tab if it did not handle them', async () => {
			const openLink = vi.fn().mockReturnValue(false)
			await createDocumentLinkHandler(openLink, () => DOCUMENT).openLink('https://example.org/')
			expect(openLink).toHaveBeenCalledExactlyOnceWith('https://example.org/')
			expect(window.open).toHaveBeenCalledExactlyOnceWith('https://example.org/', '_blank')
		})

		it('passes relative links unchanged without document path', async () => {
			const openLink = vi.fn()
			await createDocumentLinkHandler(openLink, () => undefined).openLink('sub/page.md')
			expect(openLink).toHaveBeenCalledExactlyOnceWith('sub/page.md')
		})

		it('gets the link relative to the browser URL first', async () => {
			const openLink = vi.fn()
			await createDocumentLinkHandler(openLink, () => DOCUMENT).openLink('sub/page.md')
			expect(openLink).toHaveBeenCalledExactlyOnceWith(urlOf('sub/page.md'))
			expect(client.stat).not.toHaveBeenCalled()
		})

		it('gets the file URL if it did not handle the browser URL', async () => {
			const openLink = vi.fn().mockResolvedValueOnce(false)
			await createDocumentLinkHandler(openLink, () => DOCUMENT).openLink('sub/page.md#section')
			expect(openLink.mock.calls).toEqual([[urlOf('sub/page.md#section')], [fileIdUrl(42) + '#section']])
			expect(window.open).not.toHaveBeenCalled()
		})

		it('opens the file in a new tab if it handles neither URL', async () => {
			const openLink = vi.fn().mockReturnValue(false)
			await createDocumentLinkHandler(openLink, () => DOCUMENT).openLink('sub/page.md')
			expect(openLink).toHaveBeenCalledTimes(2)
			expect(window.open).toHaveBeenCalledExactlyOnceWith(fileIdUrl(42), '_blank')
		})

		it('shows an error if it did not handle the browser URL and there is no such file', async () => {
			const openLink = vi.fn().mockReturnValue(false)
			await createDocumentLinkHandler(openLink, () => DOCUMENT).openLink('missing.md')
			expect(openLink).toHaveBeenCalledOnce()
			expect(showError).toHaveBeenCalledOnce()
			expect(window.open).not.toHaveBeenCalled()
		})

		it('previews the browser URL if a reference provider resolves it', async () => {
			vi.mocked(resolveReference).mockResolvedValueOnce({ accessible: true, richObjectType: 'collectives_page' })
			expect(await createDocumentLinkHandler(vi.fn(), () => DOCUMENT).resolveHref('sub/page.md')).toBe(urlOf('sub/page.md'))
			expect(client.stat).not.toHaveBeenCalled()
		})

		it.each([
			['no reference', null],
			['an inaccessible reference', { accessible: false, richObjectType: 'collectives_page' }],
			['an open graph reference', { accessible: true, richObjectType: 'open-graph' }],
		])('previews the file for %s', async (_, reference) => {
			vi.mocked(resolveReference).mockResolvedValueOnce(reference)
			expect(await createDocumentLinkHandler(vi.fn(), () => DOCUMENT).resolveHref('sub/page.md')).toBe(fileIdUrl(42))
		})

		describe('that resolves links', () => {
			const resolving = (resolveLinkHref: (href: string) => string | false) => createDocumentLinkHandler(vi.fn(), () => DOCUMENT, vi.fn(resolveLinkHref))

			it('resolves the browser URL first', async () => {
				const linkHandler = resolving(() => 'https://example.org/page')
				expect(await linkHandler.resolveHref('sub/page.md')).toBe('https://example.org/page')
				expect(client.stat).not.toHaveBeenCalled()
				expect(resolveReference).not.toHaveBeenCalled()
			})

			it('resolves the file URL if it did not resolve the browser URL', async () => {
				const resolveLinkHref = vi.fn((href: string) => href === fileIdUrl(42) && 'https://example.org/page')
				const linkHandler = createDocumentLinkHandler(vi.fn(), () => DOCUMENT, resolveLinkHref)
				expect(await linkHandler.resolveHref('sub/page.md')).toBe('https://example.org/page')
				expect(resolveLinkHref.mock.calls).toEqual([[urlOf('sub/page.md')], [fileIdUrl(42)]])
			})

			it('uses the file URL if it resolves neither URL', async () => {
				expect(await resolving(() => false).resolveHref('sub/page.md')).toBe(fileIdUrl(42))
			})

			it('returns null for missing files', async () => {
				expect(await resolving(() => false).resolveHref('missing.md')).toBeNull()
			})
		})
	})
})
