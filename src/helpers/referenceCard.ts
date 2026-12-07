/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { formatFileSize } from '@nextcloud/files'
import { generateUrl } from '@nextcloud/router'

export interface Reference {
	accessible?: boolean
	richObjectType?: string
	richObject?: Record<string, unknown> | null
	openGraphObject?: {
		id?: string
		name?: string
		description?: string | null
		thumb?: string | null
		link?: string
	} | null
}

export interface ReferenceCardInfo {
	name: string
	details: string
	context: string
	thumbnailUrl: string | null
}

/**
 * Rich object of a resolved link to a file of this instance
 *
 * @param reference - the resolved reference
 */
function fileRichObject(reference: Reference | null) {
	// Links to files the user can't access only come with the open graph fallback
	if (reference?.richObjectType !== 'file' || !reference.accessible || typeof reference.richObject?.path !== 'string') {
		return null
	}
	return reference.richObject as {
		id: number | string
		name: string
		size: number
		path: string
		mimetype: string
		'preview-available'?: boolean
	}
}

/**
 * What a card shows for a link
 *
 * @param reference - the resolved reference, null if it could not be resolved
 * @param href - the link target
 * @param linkText - the link text in the document
 * @param documentId - file id of the document, to recognize its attachments
 */
export function getReferenceCardInfo(reference: Reference | null, href: string, linkText = '', documentId?: number): ReferenceCardInfo {
	const file = fileRichObject(reference)
	if (file) {
		const folders = file.path.split('/').slice(0, -1)
		const isAttachment = documentId !== undefined && folders.at(-1) === `.attachments.${documentId}`
		return {
			name: file.name,
			details: formatFileSize(file.size),
			context: isAttachment ? '' : (folders.join('/') || '/'),
			thumbnailUrl: reference?.openGraphObject?.thumb ?? null,
		}
	}
	const openGraph = reference?.openGraphObject
	const name = openGraph?.name !== href ? openGraph?.name : undefined
	return {
		name: name || linkText || href,
		details: openGraph?.description || '',
		context: '',
		thumbnailUrl: openGraph?.thumb ?? null,
	}
}

/**
 * Preview image URL for a link to an image file of this instance
 *
 * @param reference - the resolved reference
 * @return the URL, or null if the link is no previewable image
 */
export function getImagePreviewUrl(reference: Reference | null): string | null {
	const file = fileRichObject(reference)
	if (!file || !file.mimetype.startsWith('image/') || !file['preview-available']) {
		return null
	}
	return generateUrl('/core/preview?fileId={fileId}&x=1024&y=1024&a=1', { fileId: String(file.id) })
}

/**
 * Path of a linked file in the user's folder, for opening it in the viewer
 *
 * @param reference - the resolved reference
 */
export function getFilePath(reference: Reference | null): string | null {
	return fileRichObject(reference)?.path ?? null
}
