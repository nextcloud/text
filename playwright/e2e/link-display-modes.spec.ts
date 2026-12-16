/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { expect, mergeTests } from '@playwright/test'
import { test as editorTest } from '../support/fixtures/editor.ts'
import { test as randomUserTest } from '../support/fixtures/random-user.ts'

const test = mergeTests(editorTest, randomUserTest)

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC', 'base64')

test('shows a linked image as card and as image', async ({ baseURL, editor, page, user }) => {
	const image = await user.uploadFile({ name: 'image.png', content: png, contentType: 'image/png' })
	const link = new URL(`f/${image.id}`, baseURL).href
	const file = await user.uploadFile({ name: 'document.md', content: `[image.png](${link} (card))\n` })
	await file.open()

	const preview = editor.content.locator('[data-text-el="preview"]')
	await expect(preview.locator('.reference-card')).toContainText('image.png')

	await preview.locator('.link-preview-header button').click()
	await page.getByRole('menuitemradio', { name: 'Preview' }).click()
	await expect(preview.locator('.preview__image img')).toBeVisible()
	await expect(preview.locator('.reference-card')).toHaveCount(0)

	await editor.press('Control+s')
	await expect.poll(() => file.getContent()).toBe(`[image.png](${link} (preview))`)
})

test('switches a link to a file between text, card and preview', async ({ baseURL, editor, page, user }) => {
	const target = await user.uploadFile({ name: 'target.txt', content: 'Target' })
	const link = new URL(`f/${target.id}`, baseURL).href
	const file = await user.uploadFile({ name: 'document.md', content: `[target](${link})\n` })
	await file.open()

	await editor.content.getByRole('link', { name: 'target' }).click()
	await page.locator('.link-view-bubble .link-options button').click()
	await page.getByRole('menuitemradio', { name: 'Card' }).click()
	const preview = editor.content.locator('[data-text-el="preview"]')
	await expect(preview.locator('.reference-card')).toContainText('target.txt')

	await preview.locator('.link-preview-header button').click()
	await page.getByRole('menuitemradio', { name: 'Preview' }).click()
	await expect(preview.locator('.widget-file')).toBeVisible()
	await expect(preview.locator('.reference-card')).toHaveCount(0)

	await preview.locator('.link-preview-header button').click()
	await page.getByRole('menuitemradio', { name: 'Text only' }).click()
	await expect(preview).toHaveCount(0)
	await expect(editor.content.getByRole('link', { name: 'target' })).toHaveAttribute('href', link)

	await editor.press('Control+s')
	await expect.poll(() => file.getContent()).toBe(`[target](${link})`)
})
