/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { describe, expect, test } from 'vitest'
import { canPreviewAttachment, defaultAttachmentTitle, getAttachmentDisplay, getAttachmentView } from '../../helpers/attachmentDisplay.ts'

describe('getAttachmentDisplay', () => {
	test.each([
		['preview', true, 'preview'],
		['preview', false, 'preview'],
		['card', true, 'card'],
		['card', false, 'card'],
		[null, true, 'preview'],
		[null, false, 'card'],
		[undefined, false, 'card'],
		['', true, 'preview'],
		['Sunset', true, 'preview'],
		['Sunset', false, 'card'],
	])('title %j for image %j is shown as %s', (title, isImage, expected) => {
		expect(getAttachmentDisplay(title, isImage)).toBe(expected)
	})
})

describe('getAttachmentView', () => {
	test.each([
		['card', true, true, true, 'card'],
		['card', false, true, true, 'card'],
		['preview', true, false, false, 'image'],
		['preview', false, true, true, 'embed'],
		['preview', false, true, false, 'card'],
		['preview', false, false, true, 'card'],
	] as const)('%s with image %j, viewable %j, user %j is rendered as %s', (display, isImage, isViewable, hasUser, expected) => {
		expect(getAttachmentView({ display, isImage, isViewable, hasUser })).toBe(expected)
	})
})

describe('canPreviewAttachment', () => {
	test.each([
		[true, false, true],
		[false, true, true],
		[false, false, false],
	])('image %j, viewable %j: %j', (isImage, isViewable, expected) => {
		expect(canPreviewAttachment(isImage, isViewable)).toBe(expected)
	})
})

describe('defaultAttachmentTitle', () => {
	test('images default to preview', () => {
		expect(defaultAttachmentTitle(true)).toBe('preview')
	})

	test('other files default to card', () => {
		expect(defaultAttachmentTitle(false)).toBe('card')
	})
})
