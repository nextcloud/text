/*!
 * SPDX-FileCopyrightText: 2025 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Locator, Page } from '@playwright/test'
import type { EditorSection } from '../support/sections/EditorSection.ts'

import { expect, mergeTests } from '@playwright/test'
import { test as editorTest } from '../support/fixtures/editor.ts'
import { test as randomUserTest } from '../support/fixtures/random-user.ts'
import { test as uploadFileTest } from '../support/fixtures/upload-file.ts'

const test = mergeTests(editorTest, randomUserTest, uploadFileTest)

test.use({
	fileName: 'versions.md',
	fileContent: '# V3',
})

test.describe('Versions with close timestamps', () => {
	test.use({
		oldVersions: [
			[
				{ content: '# V1', mtime: 1691420501 },
				{ content: '# V2', mtime: 1691420521 },
			],
			{ scope: 'test' },
		],
	})

	test('Show up separately', async ({ editor, open, viewer }) => {
		await open()
		const versions = await viewer.openSidebarTab('Versions')
		await checkVersions(versions, editor)
	})
})

test.describe('Versions with distant timestamps', () => {
	test.use({
		oldVersions: [
			[
				{ content: '# V1', mtime: 1691420501 },
				{ content: '# V2', mtime: 1691424242 },
			],
			{ scope: 'test' },
		],
	})

	test('Show up', async ({ editor, open, viewer }) => {
		await open()
		const versions = await viewer.openSidebarTab('Versions')
		await checkVersions(versions, editor)
	})

	test('Compare', async ({ open, page, viewer }) => {
		await open()
		const versions = await viewer.openSidebarTab('Versions')
		await versions.getByRole('button').nth(2).click()
		await page
			.getByRole('menuitem', { name: 'Compare to current version' })
			.click()

		// Side by side: the older version on the left, the current file on the right
		const before = page.getByRole('article', { name: 'Before' })
		const after = page.getByRole('article', { name: 'After' })
		await expect(before.getByRole('heading', { name: 'V1' })).toBeVisible()
		await expect(after.getByRole('heading', { name: 'V3' })).toBeVisible()
		await expect(page.locator('.text-comparison-change--current')).toHaveCount(2)
		await expect(page.locator('.text-comparison__navigation')).toContainText('Change 1 of 1')
		// Both are only read
		await expect(page.locator('.ProseMirror[contenteditable="true"]')).toHaveCount(0)

		// D shows the list of changes
		await page.keyboard.press('d')
		const change = page.locator('[data-comparison-select]')
		await expect(change).toHaveCount(1)
		await expect(change).toContainText('Text changed')
		await expect(change.locator('del')).toHaveText('1')
		await expect(change.locator('ins')).toHaveText('3')
		await expect(before).toHaveCount(0)
	})

	test('Compare what was typed just before', async ({ editor, open, page, viewer }) => {
		await open()
		await editor.content.getByRole('heading', { name: 'V3' }).click()
		await editor.press('End')
		await editor.type(' draft')
		await delaySaves(page)
		const versions = await viewer.openSidebarTab('Versions')
		await versions.getByRole('button').nth(2).click()
		await page
			.getByRole('menuitem', { name: 'Compare to current version' })
			.click()

		await expect(page.getByRole('article', { name: 'After' }).getByRole('heading', { name: 'V3 draft' })).toBeVisible()
	})
})

test.describe('Versions of a plain text file', () => {
	test.use({
		fileName: 'versions.txt',
		fileContent: 'V2',
		oldVersions: [
			[{ content: 'V1', mtime: 1691420501 }],
			{ scope: 'test' },
		],
	})

	test('Compare what was typed just before', async ({ editor, open, page, viewer }) => {
		await open()
		await editor.press('End')
		await editor.type(' draft')
		await delaySaves(page)
		const versions = await viewer.openSidebarTab('Versions')
		// The oldest version is at the end of the list
		await versions.getByRole('button').last().click()
		await page
			.getByRole('menuitem', { name: 'Compare to current version' })
			.click()

		const sources = page.locator('.source-viewer')
		await expect(sources).toHaveCount(2)
		await expect(sources.filter({ hasText: 'V1' })).toBeVisible()
		await expect(sources.filter({ hasText: 'V2 draft' })).toBeVisible()
	})
})

/**
 * Let the save on closing land only after the comparison started
 *
 * @param page Page the editor saves from
 */
async function delaySaves(page: Page) {
	await page.route('**/apps/text/session/*/save', async (route) => {
		await new Promise((resolve) => setTimeout(resolve, 1500))
		await route.continue()
	})
}

/**
 * Go through the different versions and check them in the editor
 *
 * Assumes 3 versions with content `# V1`, `# V2` and `# V3`
 * @param versions Versions tab content
 * @param editor editor section to inspect for headings
 */
async function checkVersions(versions: Locator, editor: EditorSection) {
	expect(await versions.getByRole('link')).toHaveCount(3)
	// the oldest version is at the end of the versions list
	await versions.getByRole('link').nth(2).click()
	await expect(editor.getHeading({ name: 'V1' })).toBeVisible()
	await versions.getByRole('link').nth(1).click()
	await expect(editor.getHeading({ name: 'V2' })).toBeVisible()
	// current version
	await versions.getByRole('link').nth(0).click()
	// https://github.com/nextcloud/viewer/issues/3052
	// await expect(editor.getHeading({ name: 'V3' })).toBeVisible()
}
