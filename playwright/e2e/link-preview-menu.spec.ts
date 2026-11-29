/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { expect, mergeTests } from '@playwright/test'
import { test as editorTest } from '../support/fixtures/editor.ts'
import { test as randomUserTest } from '../support/fixtures/random-user.ts'

const test = mergeTests(editorTest, randomUserTest)

for (const direction of ['ltr', 'rtl']) {
	test(`The menu of a link preview is at its end in ${direction}`, async ({ baseURL, editor, page, user }) => {
		const target = await user.uploadFile({ name: 'target.txt', content: 'Target' })
		const link = new URL(`f/${target.id}`, baseURL).href
		const file = await user.uploadFile({ name: 'document.md', content: `[${link}](${link} (preview))\n` })
		await file.open()
		await expect(editor.content.locator('.widget-custom, .widget-default').first()).toBeVisible()

		await page.evaluate((direction) => {
			document.body.dir = direction
		}, direction)

		const preview = (await editor.content.locator('[data-text-el="preview"]').boundingBox())!
		const menu = (await editor.content.locator('.link-preview-header').boundingBox())!
		const left = menu.x - preview.x
		const right = preview.x + preview.width - menu.x - menu.width
		const [start, end] = direction === 'ltr' ? [left, right] : [right, left]
		expect(end).toBeLessThan(start)
	})
}
