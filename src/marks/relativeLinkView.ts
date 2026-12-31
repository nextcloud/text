/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { MarkViewRendererProps } from '@tiptap/core'
import type { MarkView, ViewMutationRecord } from '@tiptap/pm/view'
import type { DocumentLinkHandler } from '../helpers/relativeLinks.ts'

import { DOMSerializer } from '@tiptap/pm/model'
import { isRelativeHref } from '../helpers/links.js'

/**
 * Render a link. A relative link gets the URL it resolves to as DOM href,
 * so middle click and the browser's link actions open it.
 * The link is resolved when the pointer enters it or a touch starts on it.
 *
 * @param props - mark view props
 * @param props.mark - the link mark
 * @param props.inline - whether the content is inline
 * @param linkHandler - resolves links relative to the document
 */
export function relativeLinkView({ mark, inline }: Pick<MarkViewRendererProps, 'mark' | 'inline'>, linkHandler?: Pick<DocumentLinkHandler, 'resolveHref' | 'resolvedHref'>): MarkView {
	const { dom, contentDOM } = DOMSerializer.renderSpec(document, mark.type.spec.toDOM!(mark, inline))
	const link = dom as HTMLAnchorElement
	const href = mark.attrs.href as string
	if (!linkHandler || !isRelativeHref(link.getAttribute('href'))) {
		return { dom, contentDOM }
	}
	link.dataset.relativeHref = href

	const setHref = (url: string | null | undefined) => {
		if (url && link.getAttribute('href') !== url) {
			link.setAttribute('href', url)
		}
	}
	setHref(linkHandler.resolvedHref(href))

	let pending: Promise<void> | null = null
	const resolve = () => {
		pending ??= linkHandler.resolveHref(href)
			.then(setHref)
			.finally(() => {
				pending = null
			})
	}

	link.addEventListener('pointerenter', resolve)
	link.addEventListener('touchstart', resolve, { passive: true })
	// Middle click right after entering the link: wait for the link to resolve
	link.addEventListener('auxclick', (event) => {
		if (!pending || event.button !== 1 || event.ctrlKey || event.metaKey || event.shiftKey) {
			return
		}
		event.preventDefault()
		event.stopPropagation()
		pending.then(() => window.open(link.href, '_blank'))
	})

	return {
		dom,
		contentDOM,
		ignoreMutation: (mutation: ViewMutationRecord) => mutation.type === 'attributes'
			&& mutation.target === link
			&& mutation.attributeName === 'href',
	}
}
