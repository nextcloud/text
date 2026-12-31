/*!
 * SPDX-FileCopyrightText: 2020 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { loadState } from '@nextcloud/initial-state'
import { generateUrl } from '@nextcloud/router'

/**
 * Href to be used in the dom
 *
 * @param {import('@tiptap/pm/model').Mark} mark to compute href for
 */
function domHref(mark) {
	const ref = mark.attrs.href
	if (!ref) {
		return ref
	}
	if (!window.OCA?.Viewer) {
		return ref
	}
	if (ref.match(/^[a-zA-Z]*:/)) {
		return ref
	}
	if (ref.startsWith('#')) {
		return ref
	}
	// Don't rewrite links in collectives app context
	if (loadState('core', 'active-app', '') === 'collectives') {
		return ref
	}
	// Don't rewrite links to the collectives app
	if (ref.includes('/apps/collectives/')) {
		return ref
	}

	// Rewrite links with old format from file picker to `/f/<fileId>`
	const match = ref.match(/^([^?]*)\?fileId=(\d+)/)
	if (match) {
		const [, , id] = match
		return fileIdUrl(id)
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
 * Whether the href is relative to the document: no scheme, no absolute path, not only a fragment or query
 *
 * @param {string|null|undefined} href the link href
 */
function isRelativeHref(href) {
	return !!href
		&& !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href)
		&& !/^[/#?]/.test(href)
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

export { domHref, fileIdUrl, isLinkToSelfWithHash, isRelativeHref, openLink, parseHref }
