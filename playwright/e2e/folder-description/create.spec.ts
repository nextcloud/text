/**
 * SPDX-FileCopyrightText: 2025 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { expect, mergeTests } from '@playwright/test'
import { test as editorTest } from '../../support/fixtures/editor.ts'
import { test as randomUserTest } from '../../support/fixtures/random-user.ts'
import { setTextSetting } from '../../support/fixtures/settings.ts'
import { test as textAssetsTest } from '../../support/fixtures/text-assets.ts'

const test = mergeTests(editorTest, randomUserTest, textAssetsTest)

test('from new menu', async ({ page, editor }) => {
	await page.goto('/apps/files')
	await page.getByRole('button', { name: 'New' }).click()
	await page.getByRole('menuitem', { name: 'Add folder description' }).click()
	await editor.content.click()
	await editor.typeHeading('Hello world')
	await expect(editor.getHeading({ name: 'Hello world' })).toBeVisible()
	await expect(page.locator('#rich-workspace .text-editor .text-editor__wrapper')).toBeVisible()
	await expect(page
		.locator('[data-cy-files-list-row-name="Readme.md"]')
		.getByLabel('Actions')).toBeVisible()
})

test('not in new menu when disabled by the user', async ({ page, user }) => {
	await setTextSetting(user, 'workspace_enabled', '0')
	await page.goto('apps/files')
	await page.getByRole('button', { name: 'New' }).click()
	await expect(page.getByRole('menuitem', { name: 'New folder' })).toBeVisible()
	await expect(page.getByRole('menuitem', { name: 'Add folder description' })).toHaveCount(0)
})

test('loads the editor only once a description exists', async ({ page, editor, getLoadedTextAssetsSize }) => {
	await page.goto('apps/files')
	await page.waitForLoadState('networkidle')
	expect(await getLoadedTextAssetsSize()).toBeLessThan(2_000_000)

	await page.getByRole('button', { name: 'New' }).click()
	await page.getByRole('menuitem', { name: 'Add folder description' }).click()
	await editor.content.click()
	await editor.typeHeading('Hello world')
	await expect(editor.getHeading({ name: 'Hello world' })).toBeVisible()
	expect(await getLoadedTextAssetsSize()).toBeGreaterThan(2_000_000)
})
