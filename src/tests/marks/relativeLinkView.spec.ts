/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMarkdownSerializer } from '../../extensions/Markdown.js'
import { openLink as defaultOpenLink, fileIdUrl } from '../../helpers/links.js'
import { clearRelativeTargetCache, createDocumentLinkHandler } from '../../helpers/relativeLinks.ts'
import Link from '../../marks/Link.ts'
import { relativeLinkView } from '../../marks/relativeLinkView.ts'
import { client } from '../../services/WebdavClient.ts'
import createCustomEditor from '../testHelpers/createCustomEditor.ts'

vi.mock('@nextcloud/files/dav', () => ({
	defaultRootPath: '/files/user1',
	getDefaultPropfind: () => '<propfind/>',
	resultToNode: (data: object) => data,
}))

vi.mock('../../services/WebdavClient.ts', () => ({
	client: { stat: vi.fn() },
}))

const DOCUMENT = '/RelLinks/index.md'

describe('relative link view', () => {
	beforeEach(() => {
		vi.spyOn(window, 'open').mockImplementation(() => null)
		vi.mocked(client.stat).mockImplementation(async (path: string) => {
			if (path !== '/files/user1/RelLinks/sub/page.md') {
				throw Object.assign(new Error('Not found'), { status: 404 })
			}
			return { data: { fileid: 42 } } as never
		})
	})

	afterEach(() => {
		clearRelativeTargetCache()
		vi.clearAllMocks()
		vi.restoreAllMocks()
		document.body.replaceChildren()
	})

	const documentLinkHandler = () => createDocumentLinkHandler(defaultOpenLink, () => DOCUMENT)

	function setup(href: string, linkHandler: ReturnType<typeof documentLinkHandler> | null = documentLinkHandler()) {
		const openLink = vi.fn()
		const editor = createCustomEditor(`<p><a href="${href}">Test</a></p>`, [Link.configure({ documentLinkHandler: linkHandler ?? undefined, openLink })])
		document.body.appendChild(editor.view.dom)
		const link = () => editor.view.dom.querySelector('a')!
		return { editor, openLink, link, linkHandler }
	}

	const flush = () => new Promise((resolve) => setTimeout(resolve))

	it('sets the file URL as href once the pointer entered the link', async () => {
		const { editor, link } = setup('sub/page.md#section')
		expect(link().getAttribute('href')).toBe('sub/page.md#section')
		expect(client.stat).not.toHaveBeenCalled()

		link().dispatchEvent(new Event('pointerenter'))
		await flush()

		expect(link().getAttribute('href')).toBe(fileIdUrl(42) + '#section')
		expect(createMarkdownSerializer(editor.schema).serialize(editor.state.doc)).toBe('[Test](sub/page.md#section)')
		editor.destroy()
	})

	it('lets the editor ignore changes of the href only', () => {
		const { editor } = setup('sub/page.md')
		const mark = editor.schema.marks.link.create({ href: 'sub/page.md' })
		const view = relativeLinkView({ mark, inline: true }, documentLinkHandler())
		const mutation = (attributeName: string) => ({ type: 'attributes', target: view.dom, attributeName }) as unknown as MutationRecord
		expect(view.ignoreMutation?.(mutation('href'))).toBe(true)
		expect(view.ignoreMutation?.(mutation('title'))).toBe(false)
		editor.destroy()
	})

	it('sets the href of links that were resolved before right away', async () => {
		const first = setup('sub/page.md')
		first.link().dispatchEvent(new Event('pointerenter'))
		await flush()
		first.editor.destroy()

		const { editor, link } = setup('sub/page.md', first.linkHandler)
		expect(link().getAttribute('href')).toBe(fileIdUrl(42))
		expect(client.stat).toHaveBeenCalledOnce()
		editor.destroy()
	})

	it('sets the URL the editor resolves the link to', async () => {
		const resolveLinkHref = vi.fn((href: string) => href === fileIdUrl(42) && 'https://example.org/page')
		const { editor, link } = setup('sub/page.md', createDocumentLinkHandler(vi.fn(), () => DOCUMENT, resolveLinkHref))
		link().dispatchEvent(new Event('pointerenter'))
		await flush()
		expect(link().getAttribute('href')).toBe('https://example.org/page')
		editor.destroy()
	})

	it.each([
		['other links', 'https://example.org/', documentLinkHandler()],
		['links in editors without document', 'sub/page.md', null],
	])('does not look up %s', async (_, href, linkHandler) => {
		const { editor, link } = setup(href, linkHandler)
		link().dispatchEvent(new Event('pointerenter'))
		await flush()
		expect(client.stat).not.toHaveBeenCalled()
		expect(link().getAttribute('href')).toBe(href)
		editor.destroy()
	})

	it('passes the relative href to the link handler once the file URL is set', async () => {
		const { editor, openLink, link } = setup('sub/page.md')
		link().dispatchEvent(new Event('pointerenter'))
		await flush()
		link().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
		expect(openLink).toHaveBeenCalledExactlyOnceWith('sub/page.md')
		editor.destroy()
	})

	it.each([
		['the link to a file', 'sub/page.md', fileIdUrl(42)],
		['the link to a missing file', 'missing.md', new URL('missing.md', window.location.href).href],
	])('opens %s on middle click right after entering it', async (_, href, url) => {
		const { editor, link } = setup(href)
		link().dispatchEvent(new Event('pointerenter'))
		link().dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))
		expect(window.open).not.toHaveBeenCalled()
		await flush()
		expect(window.open).toHaveBeenCalledExactlyOnceWith(url, '_blank')
		editor.destroy()
	})

	it('opens the file on middle click once it was looked up', async () => {
		const { editor, link } = setup('sub/page.md')
		link().dispatchEvent(new Event('pointerenter'))
		await flush()
		link().dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))
		expect(window.open).toHaveBeenCalledExactlyOnceWith(fileIdUrl(42), '_blank')
		editor.destroy()
	})
})
