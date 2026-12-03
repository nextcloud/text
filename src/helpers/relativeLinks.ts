/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { loadState } from '@nextcloud/initial-state'
import { generateUrl } from '@nextcloud/router'
import { isPublicShare } from '@nextcloud/sharing/public'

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
	return !/[?&]fileId=\d+/.test(href)
}

/**
 * Resolve a relative link in a Markdown file against the folder of that file.
 *
 * Only plain relative paths are resolved (`sub/page.md`, `./page.md`, `../other/page.md`).
 * Links with a scheme, absolute paths, anchors, `?fileId=` links,
 * links on public shares and links in Collectives (which resolves
 * page links itself) are left to the existing handling.
 *
 * @param href the link target as written in the Markdown source
 * @param relativePath path of the open Markdown file in the user's files, e.g. `/Notes/index.md`
 * @return absolute path of the link target in the user's files, or null
 */
export function resolveRelativeLink(
	href: string | null | undefined,
	relativePath: string | null | undefined,
): string | null {
	if (!isRelativeLink(href) || !relativePath || isPublicShare()
		|| loadState<string>('core', 'active-app', '') === 'collectives') {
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

	const base = relativePath.startsWith('/') ? relativePath : `/${relativePath}`
	const segments = base.split('/').slice(1, -1)
	for (const segment of decoded.split('/')) {
		if (segment === '' || segment === '.') {
			continue
		}
		if (segment === '..') {
			if (segments.length === 0) {
				return null
			}
			segments.pop()
			continue
		}
		segments.push(segment)
	}
	return `/${segments.join('/')}`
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
