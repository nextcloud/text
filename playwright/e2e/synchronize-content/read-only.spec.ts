/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { expect, mergeTests } from '@playwright/test'
import { test as editorTest } from '../../support/fixtures/editor.ts'
import { setAppConfig } from '../../support/fixtures/settings.ts'
import { test as uploadFileTest } from '../../support/fixtures/upload-file.ts'

const test = mergeTests(editorTest, uploadFileTest)

const originalContent = 'Heading\n=======\n\n1) one\n2) two\n\n    indented code\n\nText.\n'

test.use({
	fileName: 'read-only.md',
	fileContent: originalContent,
})

test.describe('read-only mode', () => {
	test.beforeEach(async ({ request }) => {
		await setAppConfig(request, 'text', 'open_read_only_enabled', '1')
	})

	test.afterEach(async ({ request }) => {
		await setAppConfig(request, 'text', 'open_read_only_enabled', null)
	})

	test('does not rewrite a Markdown file that is only viewed', async ({ open, close, file, fileContent, page }) => {
		await open()
		await expect(page.locator('[data-text-el="readonly-bar"]')).toBeVisible()

		// Match the reported reproduction window: autosave must not rewrite the file
		// simply because the read-only viewer initialized its editor state.
		await page.waitForTimeout(20_000)
		await close()

		expect(await file.getContent()).toBe(fileContent)
	})
})
