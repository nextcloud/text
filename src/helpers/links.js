/**
 * SPDX-FileCopyrightText: 2020 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { loadState } from '@nextcloud/initial-state'
import { generateUrl } from '@nextcloud/router'
import { isPublicShare } from '@nextcloud/sharing/public'
import { FILE_ID_LINK, isRelativeLink, relativeLinkUrl, resolveRelativePath } from './relativeLinks.ts'

/**
 * Whether links are rewritten for the current context.
 *
 * Only inside the viewer, and not in Collectives, which routes links itself.
 */
function rewritesLinks() {
	return !!window.OCA?.Viewer
		&& loadState('core', 'active-app', '') !== 'collectives'
}

/**
 * Path in the user's files that a relative link points to.
 *
 * Null for links that are not relative paths, and where relative links are
 * left alone: outside the viewer, in Collectives and on public shares.
 *
 * @param {string} href the link target as written in the Markdown source
 * @param {string} [relativePath] path of the open Markdown file
 * @return {string|null}
 */
function relativeLinkPath(href, relativePath) {
	if (!rewritesLinks() || isPublicShare()) {
		return null
	}
	return resolveRelativePath(href, relativePath)
}

/**
 * Href to be used in the dom
 *
 * @param {import('@tiptap/pm/model').Mark} mark to compute href for
 * @param {string} [relativePath] path of the open Markdown file, to resolve relative links against
 */
function domHref(mark, relativePath) {
	const ref = mark.attrs.href
	if (!ref) {
		return ref
	}
	if (!rewritesLinks()) {
		return ref
	}
	if (ref.match(/^[a-zA-Z]*:/)) {
		return ref
	}
	if (ref.startsWith('#')) {
		return ref
	}
	// Don't rewrite links to the collectives app
	if (ref.includes('/apps/collectives/')) {
		return ref
	}

	// Rewrite links with old format from file picker to `/f/<fileId>`
	const match = ref.match(FILE_ID_LINK)
	if (match) {
		const [, , id] = match
		return fileIdUrl(id)
	}

	// Relative links point to files next to the open Markdown file
	const path = relativeLinkPath(ref, relativePath)
	if (path) {
		return relativeLinkUrl(path)
	}
	return ref
}

/**
 * Absolute `/f/<fileId>` URL of a file, as resolved by the files reference provider
 *
 * @param {number|string} fileId id of the file
 */
function fileIdUrl(fileId) {
	return new URL(generateUrl(`/f/${fileId}`), window.origin).href
}

/**
 *
 * @param {Element} dom element to parse
 */
function parseHref(dom) {
	// Rendered relative links keep their original target, see `domHref`
	const mdHref = dom.getAttribute('data-md-href')
	if (isRelativeLink(mdHref)) {
		return mdHref
	}
	const ref = dom.getAttribute('href')
	if (!ref) {
		return ref
	}
	const match = ref.match(/\?dir=([^&]*)&openfile=([^&]*)#relPath=([^&]*)/)
	if (match) {
		const [, , id] = match
		return fileIdUrl(id)
	}
	return ref
}

/**
 *
 * @param {string} href url to check
 */
function isLinkToSelfWithHash(href) {
	const locationNoHash
		= window.location.origin + window.location.pathname + window.location.search
	return href?.startsWith('#') || href?.startsWith(locationNoHash + '#')
}

/**
 * Open links, to be used as custom click handler
 *
 * @param {string} href the link href
 */
function openLink(href) {
	const linkUrl = new URL(href, window.location.href)
	window.open(linkUrl.href, '_blank')
}

export { domHref, fileIdUrl, isLinkToSelfWithHash, openLink, parseHref, relativeLinkPath }
