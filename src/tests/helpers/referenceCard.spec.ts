/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Reference } from '../../helpers/referenceCard.ts'

import { formatFileSize } from '@nextcloud/files'
import { describe, expect, test } from 'vitest'
import { getFilePath, getImagePreviewUrl, getReferenceCardInfo } from '../../helpers/referenceCard.ts'

function fileReference(richObject: Record<string, unknown>): Reference {
	return {
		accessible: true,
		richObjectType: 'file',
		richObject: {
			id: 42,
			name: 'photo.jpg',
			size: 2048,
			path: '/Projects/photo.jpg',
			mimetype: 'image/jpeg',
			'preview-available': true,
			...richObject,
		},
		openGraphObject: { id: 'x', name: 'photo.jpg', thumb: 'https://nextcloud.example.com/thumb' },
	}
}

describe('getReferenceCardInfo', () => {
	test('shows name, size and folder of a linked file', () => {
		expect(getReferenceCardInfo(fileReference({}), 'https://nextcloud.example.com/f/42')).toEqual({
			name: 'photo.jpg',
			details: formatFileSize(2048),
			context: '/Projects',
			thumbnailUrl: 'https://nextcloud.example.com/thumb',
		})
	})

	test('shows the link text for files the user can not access', () => {
		const href = 'https://nextcloud.example.com/f/43'
		const fallback = { id: href, name: href, description: null, thumb: null, link: href }
		const reference = { accessible: false, richObjectType: 'file', richObject: fallback, openGraphObject: fallback }
		expect(getReferenceCardInfo(reference, href, 'Budget.xlsx')).toEqual({
			name: 'Budget.xlsx',
			details: '',
			context: '',
			thumbnailUrl: null,
		})
		expect(getImagePreviewUrl(reference)).toBeNull()
		expect(getFilePath(reference)).toBeNull()
	})

	test('shows no folder for attachments of the document', () => {
		const reference = fileReference({ path: '/Notes/.attachments.7/photo.jpg' })
		expect(getReferenceCardInfo(reference, '', '', 7).context).toBe('')
	})

	test('shows the folder for attachments of other documents', () => {
		const reference = fileReference({ path: '/Notes/.attachments.8/photo.jpg' })
		expect(getReferenceCardInfo(reference, '', '', 7).context).toBe('/Notes/.attachments.8')
		expect(getReferenceCardInfo(reference, '').context).toBe('/Notes/.attachments.8')
	})

	test('shows the root folder for files in the root', () => {
		expect(getReferenceCardInfo(fileReference({ path: '/photo.jpg' }), '').context).toBe('/')
	})

	test('uses the open graph data of other references', () => {
		const reference = {
			richObjectType: 'deck-board',
			richObject: {},
			openGraphObject: { name: 'Board', description: 'Our tasks', thumb: null },
		}
		expect(getReferenceCardInfo(reference, 'https://nextcloud.example.com/apps/deck/1')).toEqual({
			name: 'Board',
			details: 'Our tasks',
			context: '',
			thumbnailUrl: null,
		})
	})

	test.each([
		['link text', 'link text'],
		['', 'https://nextcloud.example.com/x'],
	])('falls back to link text %j for unresolved links', (linkText, name) => {
		expect(getReferenceCardInfo(null, 'https://nextcloud.example.com/x', linkText).name).toBe(name)
	})
})

describe('getImagePreviewUrl', () => {
	test('returns the preview URL of a linked image', () => {
		expect(getImagePreviewUrl(fileReference({}))).toMatch(/\/core\/preview\?fileId=42&x=1024&y=1024&a=1$/)
	})

	test.each([
		['an image without preview', fileReference({ 'preview-available': false })],
		['a pdf', fileReference({ mimetype: 'application/pdf' })],
		['another reference', { richObjectType: 'deck-board', richObject: {} }],
		['an unresolved link', null],
	])('returns null for %s', (_, reference) => {
		expect(getImagePreviewUrl(reference)).toBeNull()
	})
})

describe('getFilePath', () => {
	test('returns the path of a linked file', () => {
		expect(getFilePath(fileReference({}))).toBe('/Projects/photo.jpg')
	})

	test('returns null for other references', () => {
		expect(getFilePath({ richObjectType: 'deck-board', richObject: {} })).toBeNull()
	})
})
