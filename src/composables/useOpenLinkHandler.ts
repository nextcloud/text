/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { DocumentLinkHandler, OpenLink, ResolveLinkHref } from '../helpers/relativeLinks.ts'

import { inject, provide } from 'vue'
import { openLink } from '../helpers/links.js'
import { createDocumentLinkHandler } from '../helpers/relativeLinks.ts'

export const OPEN_LINK_HANDLER = Symbol('editor:open-link-handler')

interface OpenLinkHandler {
	openLink: OpenLink
	resolveHref?: DocumentLinkHandler['resolveHref']
	resolveLinkHref?: ResolveLinkHref
}

/**
 * Inject provided link handler
 */
export function useOpenLinkHandler() {
	const openLinkHandler = inject<OpenLinkHandler>(OPEN_LINK_HANDLER, { openLink })
	return { openLinkHandler }
}

/**
 * Provide a link handler that resolves links relative to the document
 *
 * @param getDocumentPath - returns the path of the document in the files of the user
 */
export function provideDocumentLinkHandler(getDocumentPath: () => string | undefined) {
	const { openLinkHandler } = useOpenLinkHandler()
	const documentLinkHandler = createDocumentLinkHandler(openLinkHandler.openLink, getDocumentPath, openLinkHandler.resolveLinkHref)
	provide(OPEN_LINK_HANDLER, documentLinkHandler)
	return { openLinkHandler: documentLinkHandler }
}
