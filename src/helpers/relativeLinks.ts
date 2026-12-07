/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { generateUrl } from '@nextcloud/router'
import pathNormalize from 'path-normalize'

/**
 * Link format written by the old file picker: `<path>?fileId=<id>`.
 * The file id wins over the path next to it.
 */
export const FILE_ID_LINK = /^([^?]*)\?fileId=(\d+)/

/**
 * Whether a link target is a plain relative path like `sub/page.md`
 *
 * @param href the link target as written in the Markdown source
 */
export function isRelativeLink(href: string | null | undefined): href is string {
	if (!href) {
		return false
	}
	if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href)) {
		return false
	}
	if (href.startsWith('/') || href.startsWith('#') || href.startsWith('?')) {
		return false
	}
	return !FILE_ID_LINK.test(href)
}

/**
 * Resolve a relative link target against the folder of a file.
 *
 * Plain path math, like relative attachments in `AttachmentResolver`:
 * `..` past the root folder stays in the root folder.
 *
 * @param href the link target as written in the Markdown source
 * @param filePath path of the file that contains the link, e.g. `/Notes/index.md`
 * @return absolute path of the link target, or null if `href` is not a relative path
 */
export function resolveRelativePath(
	href: string | null | undefined,
	filePath: string | null | undefined,
): string | null {
	if (!isRelativeLink(href) || !filePath) {
		return null
	}
	const target = href.split(/[?#]/)[0]
	if (!target) {
		return null
	}
	let decoded = target
	try {
		decoded = decodeURIComponent(target)
	} catch {
		// keep the undecoded target
	}
	const dir = `/${filePath}`.split('/').slice(0, -1).join('/')
	const path = pathNormalize(`${dir}/${decoded}`)
	return path.length > 1 ? path.replace(/\/$/, '') : '/'
}

/**
 * URL that opens a path in the user's files
 *
 * The server looks up the path and redirects to the file, or to its folder
 * when the file does not exist. Being a plain URL, it works for every way
 * of opening a link: click, middle click, new tab, link bubble, preview.
 *
 * @param path absolute path in the user's files
 */
export function relativeLinkUrl(path: string): string {
	const url = new URL(generateUrl('/apps/text/link'), window.origin)
	url.searchParams.set('path', path)
	return url.href
}
