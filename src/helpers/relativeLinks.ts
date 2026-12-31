/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { FileStat, ResponseDataDetailed } from 'webdav'

import { getCurrentUser } from '@nextcloud/auth'
import { showError } from '@nextcloud/dialogs'
import { defaultRootPath, getDefaultPropfind, resultToNode } from '@nextcloud/files/dav'
import { t } from '@nextcloud/l10n'
import { resolveReference } from '../apis/references.ts'
import { client } from '../services/WebdavClient.ts'
import { openLink as defaultOpenLink, fileIdUrl, isRelativeHref } from './links.js'
import { logger } from './logger.ts'

/**
 * Opens a link. Returns `false` (or a promise of `false`) if it did not handle the link.
 */
export type OpenLink = (href: string) => unknown

/**
 * Returns the URL a link points to. Returns `false` (or a promise of `false`) if it did not handle the link.
 */
export type ResolveLinkHref = (href: string) => string | false | Promise<string | false>

export interface DocumentLinkHandler {
	openLink: (href: string) => Promise<void>
	/** Absolute URL a link points to, or null if it points to a missing file next to the document */
	resolveHref: (href: string) => Promise<string | null>
	/** URL a relative link was resolved to before, if any */
	resolvedHref: (href: string) => string | undefined
}

/**
 * Path of the link target, resolved against the folder of the document
 *
 * @param href - relative link href
 * @param documentPath - path of the document, e.g. `/Notes/index.md`
 * @return the target path and the fragment of the href, or null if the href is malformed
 */
export function resolveRelativePath(href: string, documentPath: string): { path: string, hash: string } | null {
	try {
		const base = new URL('https://localhost')
		base.pathname = documentPath.split('/').map(encodeURIComponent).join('/')
		const url = new URL(href, base)
		const path = url.pathname.split('/').map(decodeURIComponent).join('/')
		return { path, hash: url.hash }
	} catch {
		return null
	}
}

/** `/f/<fileId>` URLs of the files and folders found so far, by path */
const fileIdUrls = new Map<string, Promise<string | null | undefined>>()

/**
 * Look up the file or folder at the path
 *
 * @param path - path in the files of the user
 * @return its `/f/<fileId>` URL, null if it does not exist, or undefined if it cannot be looked up
 */
async function fetchFileIdUrl(path: string): Promise<string | null | undefined> {
	try {
		const result = await client.stat(`${defaultRootPath}${path}`, {
			details: true,
			data: getDefaultPropfind(),
		}) as ResponseDataDetailed<FileStat>
		const node = resultToNode(result.data)
		return node.fileid ? fileIdUrl(node.fileid) : undefined
	} catch (error) {
		if ((error as { status?: number }).status === 404) {
			return null
		}
		logger.warn('Failed to look up relative link target', { path, error })
		return undefined
	}
}

/**
 * Look up the file or folder a relative link points to.
 * Found files are cached, so links can be looked up ahead of opening them.
 *
 * @param href - relative link href
 * @param documentPath - path of the document in the files of the user
 * @return its `/f/<fileId>` URL with the fragment of the href, null if it does not exist, or undefined if it cannot be looked up
 */
export async function fetchRelativeTargetUrl(href: string, documentPath: string): Promise<string | null | undefined> {
	const target = getCurrentUser() && resolveRelativePath(href, documentPath)
	if (!target) {
		return undefined
	}
	let url = fileIdUrls.get(target.path)
	if (!url) {
		url = fetchFileIdUrl(target.path)
		fileIdUrls.set(target.path, url)
		url.then((found) => {
			if (!found) {
				fileIdUrls.delete(target.path)
			}
		})
	}
	const found = await url
	return found ? found + target.hash : found
}

/**
 * Forget the files found so far
 */
export function clearRelativeTargetCache() {
	fileIdUrls.clear()
}

/**
 * Tell the user that a link points to a missing file
 *
 * @param href - relative link href
 */
function showMissingTarget(href: string) {
	showError(t('text', 'Link target not found: {href}', { href }))
}

/**
 * Whether a reference provider other than the generic link preview resolves the link
 *
 * @param url - absolute URL
 */
async function isResolvableReference(url: string) {
	const reference = await resolveReference(url)
	return !!reference
		&& reference.accessible !== false
		&& !!reference.richObjectType
		&& reference.richObjectType !== 'open-graph'
}

/**
 * Wrap a link handler to resolve links relative to the document.
 *
 * Without a custom handler, relative links open the `/f/<fileId>` URL of the file next to the document.
 * A custom handler gets relative links resolved against the browser URL first.
 * If it returns `false`, it gets the `/f/<fileId>` URL of the file next to the document.
 * Links a custom handler returns `false` for open in a new tab.
 * Relative links to missing files show an error.
 * Relative links resolve to URLs in the same order, asking `resolveLinkHref` instead of `openLink`.
 *
 * @param openLink - the link handler of the editor
 * @param getDocumentPath - returns the path of the document in the files of the user
 * @param resolveLinkHref - returns the URL of links the editor handles
 */
export function createDocumentLinkHandler(openLink: OpenLink, getDocumentPath: () => string | undefined, resolveLinkHref?: ResolveLinkHref): DocumentLinkHandler {
	const isCustom = openLink !== defaultOpenLink
	const resolvedHrefs = new Map<string, string>()

	const resolveRelativeHref = async (href: string, url: string, documentPath: string) => {
		if (resolveLinkHref) {
			const resolved = await resolveLinkHref(url)
			if (resolved !== false) {
				return resolved
			}
		} else if (isCustom && await isResolvableReference(url)) {
			return url
		}
		const targetUrl = await fetchRelativeTargetUrl(href, documentPath)
		if (targetUrl && resolveLinkHref) {
			const resolved = await resolveLinkHref(targetUrl)
			if (resolved !== false) {
				return resolved
			}
		}
		return targetUrl
	}

	return {
		async openLink(href) {
			const documentPath = getDocumentPath()
			if (!documentPath || !isRelativeHref(href)) {
				if (await openLink(href) === false) {
					defaultOpenLink(href)
				}
				return
			}
			const url = new URL(href, window.location.href).href
			if (isCustom && await openLink(url) !== false) {
				return
			}
			const targetUrl = await fetchRelativeTargetUrl(href, documentPath)
			if (targetUrl === null) {
				showMissingTarget(href)
				return
			}
			if (isCustom && targetUrl && await openLink(targetUrl) !== false) {
				return
			}
			defaultOpenLink(targetUrl ?? url)
		},

		async resolveHref(href) {
			const url = new URL(href, window.location.href).href
			const documentPath = getDocumentPath()
			if (!documentPath || !isRelativeHref(href)) {
				return url
			}
			const resolved = await resolveRelativeHref(href, url, documentPath)
			if (resolved) {
				resolvedHrefs.set(`${documentPath}:${href}`, resolved)
			}
			return resolved === undefined ? url : resolved
		},

		resolvedHref(href) {
			return resolvedHrefs.get(`${getDocumentPath()}:${href}`)
		},
	}
}
