/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Route } from '@playwright/test'

import { expect, mergeTests } from '@playwright/test'
import { test as editorTest } from '../../support/fixtures/editor.ts'
import { test as uploadFileTest } from '../../support/fixtures/upload-file.ts'

const test = mergeTests(editorTest, uploadFileTest)

const CREATE = /\/apps\/text\/session\/file\/\d+\/create$/
const SYNC_REQUESTS = /\/apps\/text\/session\/\d+\/(push|sync|save)$/
const OUTDATED_MESSAGE = 'The editor was updated. Please reload the page.'

/**
 * Let the request pass to the server as if it came from an outdated editor
 *
 * @param route the intercepted request
 */
async function sendAsOutdatedEditor(route: Route) {
	const data = route.request().postDataJSON()
	await route.continue({ postData: { ...data, schemaVersion: 0 } })
}

test('offers to reload the page if the editor is outdated when opening', async ({
	editor,
	open,
	page,
}) => {
	let createCount = 0
	await page.route(CREATE, (route) => {
		createCount++
		return sendAsOutdatedEditor(route)
	})
	await open()

	const status = page.locator('.document-status')
	await expect(status).toContainText(OUTDATED_MESSAGE)
	await expect(status.getByRole('button', { name: 'Reload' })).toBeVisible()

	// Reconnecting with the same editor code fails again, so the editor must not retry.
	await page.waitForTimeout(3_000)
	expect(createCount).toBe(1)

	await page.unroute(CREATE)
	await status.getByRole('button', { name: 'Reload' }).click()
	await expect(editor.sessionList).toBeVisible()
	await expect(status).not.toContainText(OUTDATED_MESSAGE)
})

test('keeps unsaved changes if the editor is outdated while editing', async ({
	editor,
	open,
	page,
	reader,
}) => {
	await open()
	await expect(editor.sessionList).toBeVisible()
	const content = editor.el.locator('.ProseMirror')
	await expect(content).toHaveAttribute('contenteditable', 'true')

	// Hold the requests until typing is done, the first rejection makes the editor read-only.
	let typed: () => void = () => {}
	const typing = new Promise<void>((resolve) => {
		typed = resolve
	})
	await page.route(SYNC_REQUESTS, async (route) => {
		await typing
		await sendAsOutdatedEditor(route)
	})
	await editor.typeHeading('Typed with an outdated editor')
	typed()

	const status = page.locator('.document-status')
	await expect(status).toContainText(OUTDATED_MESSAGE)
	await expect(content).toHaveAttribute('contenteditable', 'false')

	await page.unroute(SYNC_REQUESTS)
	await status.getByRole('button', { name: 'Reload' }).click()
	await expect(reader.getHeading({ name: 'Typed with an outdated editor' })).toBeVisible()
})
