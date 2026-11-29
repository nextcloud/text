/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { runOcc } from '@nextcloud/e2e-test-server/docker'
import { expect, mergeTests } from '@playwright/test'
import { readFile } from 'fs/promises'
import { test as editorTest } from '../../support/fixtures/editor.ts'
import { test as uploadFileTest } from '../../support/fixtures/upload-file.ts'

const test = mergeTests(editorTest, uploadFileTest)

test.beforeAll(async () => {
	await runOcc(['app:enable', 'photos'])
})

test.afterAll(async () => {
	await runOcc(['app:disable', 'photos'])
})

test('loads an image below the fold only after scrolling it into view', async ({ editor, file, open, page, user }) => {
	test.slow()
	const spacerName = 'spacer.png'
	const imageName = 'bottom.png'
	const attachmentsFolder = `.attachments.${file.id}`

	await user.request.fetch(`/remote.php/webdav/${attachmentsFolder}`, { method: 'MKCOL' })
	const imageData = await readFile('img/screenshots/screenshot2.png')
	for (const name of [spacerName, imageName]) {
		await user.request.put(`/remote.php/webdav/${attachmentsFolder}/${name}`, {
			data: imageData,
			headers: { 'Content-Type': 'image/png' },
			failOnStatusCode: true,
		})
	}

	const spacers = Array.from({ length: 4 }, () => `![spacer](${attachmentsFolder}/${spacerName})`).join('\n\n')
	await user.request.put(`/remote.php/webdav/${file.name}`, {
		data: `# Lazy image\n\n${spacers}\n\n![bottom](${attachmentsFolder}/${imageName})`,
		headers: { 'Content-Type': 'text/markdown' },
		failOnStatusCode: true,
	})

	const imageRequests: string[] = []
	page.on('request', (request) => {
		if (request.url().includes(`imageFileName=${imageName}`)) {
			imageRequests.push(request.url())
		}
	})

	await open()
	await expect(editor.content).toBeVisible()
	const imageView = page.locator(`[data-component="image-view"][data-src="${attachmentsFolder}/${imageName}"]`)
	await expect(imageView).toHaveCount(1)

	await page.waitForTimeout(1000)
	expect(imageRequests).toEqual([])

	await imageView.scrollIntoViewIfNeeded()
	await expect.poll(() => imageRequests.length).toBeGreaterThan(0)
	await expect(imageView.locator('img')).toBeVisible()
})
