/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

export type AttachmentDisplay = 'preview' | 'card'

/**
 * Display modes stored as Markdown link or image title
 */
export const DISPLAY_TITLES: string[] = ['preview', 'card']

/**
 * Display mode of an attachment, stored in the Markdown image title.
 * Without a known mode, images are shown as preview and other files as card.
 *
 * @param title - the title attribute of the image node
 * @param isImage - whether the attachment is an image
 */
export function getAttachmentDisplay(title: string | null | undefined, isImage: boolean): AttachmentDisplay {
	if (title === 'preview' || title === 'card') {
		return title
	}
	return isImage ? 'preview' : 'card'
}

/**
 * Whether an attachment can be shown as preview
 *
 * @param isImage - whether the attachment is an image
 * @param isViewable - whether the viewer can show the attachment
 */
export function canPreviewAttachment(isImage: boolean, isViewable: boolean): boolean {
	return isImage || isViewable
}

/**
 * How to render an attachment. Files other than images are only embedded
 * for logged in users, as the files reference widget needs a user folder.
 *
 * @param options - the attachment state
 * @param options.display - the display mode
 * @param options.isImage - whether the attachment is an image
 * @param options.isViewable - whether the viewer can show the attachment
 * @param options.hasUser - whether a user is logged in
 */
export function getAttachmentView({ display, isImage, isViewable, hasUser }: {
	display: AttachmentDisplay
	isImage: boolean
	isViewable: boolean
	hasUser: boolean
}): 'image' | 'card' | 'embed' {
	if (display === 'card') {
		return 'card'
	}
	if (isImage) {
		return 'image'
	}
	return isViewable && hasUser ? 'embed' : 'card'
}

/**
 * Title to store for an attachment inserted with its default display mode
 *
 * @param isImage - whether the attachment is an image
 */
export function defaultAttachmentTitle(isImage: boolean): AttachmentDisplay {
	return getAttachmentDisplay(null, isImage)
}
