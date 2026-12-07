/**
 * SPDX-FileCopyrightText: 2020-2024 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { beforeEach, describe, expect, test, vi } from 'vitest'
import { domHref, parseHref } from '../../helpers/links.js'

// import loadState so we can mock it

global.OCA = {
	Viewer: {
		file: '/Wiki/file.md',
	},
}

global.OC = {
	config: { modRewriteWorking: true },
}

global._oc_webroot = ''

const state = vi.hoisted(() => ({ app: undefined }))
/**
 * Mock `@nextcloud/initial-state` as if we were using the given app.
 * @param {string} value - app to return in loadState
 */
function setApp(value) {
	state.app = value
}
vi.mock('@nextcloud/initial-state', async (importOriginal) => {
	const mod = await importOriginal()
	return {
		...mod,
		// replace some exports
		loadState: () => state.app,
	}
})

const share = vi.hoisted(() => ({ isPublic: false }))
vi.mock('@nextcloud/sharing/public', () => ({ isPublicShare: () => share.isPublic }))

const linkTo = (href) => domHref({ attrs: { href } })

describe('Preparing href attributes for the DOM', () => {
	beforeEach(() => setApp('files'))

	test('leave empty hrefs alone', () => {
		expect(linkTo('')).toBe('')
	})

	test('leave undefined hrefs alone', () => {
		expect(domHref({ attrs: {} })).toBe(undefined)
	})

	test('full url', () => {
		expect(linkTo('https://otherdomain.tld')).toBe('https://otherdomain.tld')
	})

	test('other protocols', () => {
		expect(linkTo('mailto:name@otherdomain.tld')).toBe('mailto:name@otherdomain.tld')
	})

	test('relative link with fileid (old format from file picker)', () => {
		expect(linkTo('otherfile?fileId=123')).toBe('http://localhost:3000/f/123')
	})

	test('relative path with ../ (old format from file picker)', () => {
		expect(linkTo('../other/otherfile?fileId=123')).toBe('http://localhost:3000/f/123')
	})

	test('absolute path (old format from file picker)', () => {
		expect(linkTo('/other/otherfile?fileId=123')).toBe('http://localhost:3000/f/123')
	})

	test('absolute path (old format from file picker)', () => {
		expect(linkTo('/otherfile?fileId=123')).toBe('http://localhost:3000/f/123')
	})

	test('relative link without the path of the open file is unchanged', () => {
		expect(linkTo('sub/page.md')).toBe('sub/page.md')
	})

	test('relative link opens its target through the Text route', () => {
		expect(domHref({ attrs: { href: 'sub/page.md' } }, '/Wiki/file.md'))
			.toBe('http://localhost:3000/apps/text/link?path=%2FWiki%2Fsub%2Fpage.md')
	})

	test('relative link with ../ opens its target through the Text route', () => {
		expect(domHref({ attrs: { href: '../other/page.md' } }, '/Wiki/file.md'))
			.toBe('http://localhost:3000/apps/text/link?path=%2Fother%2Fpage.md')
	})

	test('relative link with fileId uses the file id', () => {
		expect(domHref({ attrs: { href: 'sub/page.md?fileId=123' } }, '/Wiki/file.md'))
			.toBe('http://localhost:3000/f/123')
	})

	test('relative link outside the viewer is unchanged', () => {
		const viewer = global.OCA.Viewer
		delete global.OCA.Viewer
		expect(domHref({ attrs: { href: 'sub/page.md' } }, '/Wiki/file.md')).toBe('sub/page.md')
		global.OCA.Viewer = viewer
	})

	test('relative link on a public share is unchanged', () => {
		share.isPublic = true
		expect(domHref({ attrs: { href: 'sub/page.md' } }, '/Wiki/file.md')).toBe('sub/page.md')
		share.isPublic = false
	})

	test('relative link in collectives is unchanged', () => {
		setApp('collectives')
		expect(domHref({ attrs: { href: 'sub/page.md' } }, '/Wiki/file.md')).toBe('sub/page.md')
	})
})

describe('Extracting short urls from the DOM', () => {
	beforeEach(() => setApp('files'))

	const domStub = (href) => ({
		getAttribute() {
			return href
		},
	})

	test('leave empty hrefs alone', () => {
		expect(parseHref(domStub(''))).toBe('')
	})

	test('leave undefined hrefs alone', () => {
		expect(parseHref(domStub())).toBe(undefined)
	})

	test('relative link with fileid (old format from file picker)', () => {
		expect(parseHref(domStub('?dir=/other&openfile=123#relPath=../other/otherfile'))).toBe('http://localhost:3000/f/123')
	})

	test('rendered relative link keeps its original target', () => {
		const dom = {
			getAttribute: (name) => ({
				href: 'http://localhost:3000/apps/text/link?path=%2FWiki%2Fsub%2Fpage.md',
				'data-md-href': 'sub/page.md',
			})[name],
		}
		expect(parseHref(dom)).toBe('sub/page.md')
	})

	test('link without data-md-href is parsed from href', () => {
		const dom = { getAttribute: (name) => (name === 'href' ? 'https://example.org/' : null) }
		expect(parseHref(dom)).toBe('https://example.org/')
	})
})

describe('Inserting hrefs into the dom and extracting them again', () => {
	beforeEach(() => setApp('files'))

	const insertAndExtract = (attrs) => {
		const node = { attrs }
		const dom = {
			getAttribute() {
				return domHref(node)
			},
		}
		return parseHref(dom)
	}

	test('leave empty hrefs alone', () => {
		expect(insertAndExtract({ href: '' })).toBe('')
	})

	test('leave undefined hrefs alone', () => {
		expect(insertAndExtract({})).toBe(undefined)
	})

	test('old relative link format (from file picker) is rewritten', () => {
		expect(insertAndExtract({ href: 'otherfile?fileId=123' })).toBe('http://localhost:3000/f/123')
	})

	test('old relative link format with ../ (from file picker) is rewritten', () => {
		expect(insertAndExtract({ href: '../otherfile?fileId=123' })).toBe('http://localhost:3000/f/123')
	})

	test('old absolute link format (from file picker) is rewritten', () => {
		expect(insertAndExtract({ href: '/otherfile?fileId=123' })).toBe('http://localhost:3000/f/123')
	})

	test('default full URL link format is unchanged', () => {
		expect(insertAndExtract({ href: 'http://localhost:3000/f/123' })).toBe('http://localhost:3000/f/123')
	})

	test('absolute link to collectives page is unchanged', () => {
		expect(insertAndExtract({ href: '/apps/collectives/page?fileId=123' })).toBe('/apps/collectives/page?fileId=123')
	})
})

describe('Preparing href attributes for the DOM in Collectives app', () => {
	beforeEach(() => setApp('collectives'))

	test('relative link with fileid in Collectives', () => {
		expect(linkTo('otherfile?fileId=123')).toBe('otherfile?fileId=123')
	})
})
