/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { runOcc } from '@nextcloud/e2e-test-server/docker'
import { expect, mergeTests } from '@playwright/test'
import { test as editorTest } from '../../support/fixtures/editor.ts'
import { test as uploadFileTest } from '../../support/fixtures/upload-file.ts'

const test = mergeTests(editorTest, uploadFileTest)

test.use({ fileContent: '## Hello world\n' })

test('does not save an untouched file', async ({ close, editor, open, page }) => {
	const saves: string[] = []
	page.on('request', (request) => {
		if (/\/session\/.*\/save/.test(request.url())) {
			saves.push(request.url())
		}
	})
	const push = page.waitForResponse(/\/session\/.*\/push/)
	await open()
	await expect(editor.getHeading({ name: 'Hello world' })).toBeVisible()
	await push
	await expect(editor.saveIndicator).not.toHaveAccessibleName(/Unsaved changes/)
	await close()
	expect(saves).toEqual([])
})

test.describe('open read-only by default', () => {
	test.use({ mtime: Math.floor(Date.now() / 1000) - 10 })

	test.beforeAll(async () => {
		await runOcc(['config:app:set', 'text', 'open_read_only_enabled', '--value=1'], { failOnError: true })
	})

	test.afterAll(async () => {
		await runOcc(['config:app:delete', 'text', 'open_read_only_enabled'], { failOnError: true })
	})

	test('preserves Markdown on open and reopen without editing', async ({ close, file, fileContent, open, page, viewer }) => {
		await page.clock.install()
		const saves: string[] = []
		page.on('request', (request) => {
			if (/\/session\/.*\/save/.test(request.url())) {
				saves.push(request.url())
			}
		})

		for (let opening = 0; opening < 2; opening++) {
			const sync = page.waitForResponse(/\/session\/.*\/sync$/)
			await open()
			await expect(viewer.el.getByRole('heading', { name: 'Hello world' })).toBeVisible()
			await expect(viewer.el.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
			await sync
			await page.clock.runFor(2_000)
			await close()
			expect(await file.getContent()).toBe(fileContent)
			expect(saves).toEqual([])
		}
	})
})
