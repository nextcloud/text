/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Locator, Page } from '@playwright/test'
import type { ViewerSection } from '../support/sections/ViewerSection.ts'

import { runOcc } from '@nextcloud/e2e-test-server/docker'
import { createRandomUser, login } from '@nextcloud/e2e-test-server/playwright'
import { expect, mergeTests, request } from '@playwright/test'
import { test as randomUserTest } from '../support/fixtures/random-user.ts'
import { test as uploadFileTest } from '../support/fixtures/upload-file.ts'

const test = mergeTests(randomUserTest, uploadFileTest)

// Core's testing provider answers with this, then the input it got
const SUMMARY = /^This is a fake response message:/
const now = Math.floor(Date.now() / 1000)

async function providerFails(fail: boolean) {
	await runOcc(['config:app:set', 'testing', 'fail-testing-text2textchat', '--type=boolean', `--value=${fail}`])
}

// As the README tells admins, then until the web server's config cache has it
async function turnSummaries(enabled: boolean) {
	await runOcc(['config:app:set', 'text', 'version_summaries_enabled', '--type=boolean', `--value=${enabled}`])
	const admin = await request.newContext({
		baseURL: process.env.baseURL ?? 'http://localhost:8089/index.php/',
		extraHTTPHeaders: { 'OCS-APIRequest': 'true', Authorization: 'Basic ' + btoa('admin:admin') },
	})
	// A malformed lookup is refused as such while summaries are on
	await expect.poll(async () => {
		const response = await admin.get('../ocs/v2.php/apps/text/version-summaries/1?fromHash=x&toHash=x&format=json')
		return (await response.json()).ocs.data.error
	}, { timeout: 15_000 }).toBe(enabled ? 'invalid_fingerprint' : 'disabled')
	await admin.dispose()
}

async function processTasks() {
	await runOcc(['taskprocessing:worker', '--timeout=4', '--interval=1'])
}

function countSummaryRequests(page: Page) {
	const methods: string[] = []
	page.on('request', (request) => request.url().includes('/apps/text/version-summaries/') && methods.push(request.method()))
	return () => [methods.filter((method) => method === 'GET').length, methods.filter((method) => method === 'POST').length]
}

async function compareToCurrent(page: Page, viewer: ViewerSection, index = 1) {
	const versions = await viewer.openSidebarTab('Versions')
	await versions.getByRole('button').nth(index).click()
	await page.getByRole('menuitem', { name: 'Compare to current version' }).click()
}

const summarize = (page: Page) => page.getByRole('button', { name: 'Summarize changes' })
const gist = (page: Page) => page.locator('.text-version-summary__gist')
const problem = (page: Page) => page.locator('.text-version-summary__note--problem')
// Shown in full, in the narrow pane beside the other version too: inside the window, no word cut off
async function expectWhole(locator: Locator) {
	await expect(locator).toBeInViewport({ ratio: 1 })
	await expect.poll(() => locator.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
}

// Side by side, the documents start level: the headers above them end at one height, and so do their first lines
async function expectLevel(page: Page) {
	await expect.poll(() => page.evaluate(() => {
		const [before, after] = ['before', 'after'].map((side) => {
			const pane = document.querySelector(`.text-version-comparison--${side}`)!
			return [pane.querySelector('.text-comparison__header')!.getBoundingClientRect().bottom, pane.querySelector('.ProseMirror > *')!.getBoundingClientRect().top]
		})
		return [Math.round(before![0]! - after![0]!), Math.round(before![1]! - after![1]!)]
	})).toEqual([0, 0])
}

// The whole summary, in the panel the gist opens
async function summaryText(page: Page) {
	// Polled at growing intervals after the worker ran
	await expect(gist(page)).toHaveText(SUMMARY, { timeout: 20_000 })
	await gist(page).click()
	// Open once the keyboard is in it
	await expect(page.getByRole('button', { name: 'Copy summary' })).toBeFocused()
	return page.locator('[data-text-version-summary-text]')
}

// What the suite changes, as it was before, to put back afterwards
const before = { testing: false, enabled: false, preferences: null as string | null }

test.beforeAll(async () => {
	before.testing = 'testing' in (JSON.parse((await runOcc(['app:list', '--enabled', '--output=json'])).stdout).enabled ?? {})
	before.enabled = (await runOcc(['config:app:get', 'text', 'version_summaries_enabled'], { failOnError: false })).stdout.trim() === 'true'
	const preferences = await runOcc(['config:app:get', 'core', 'ai.taskprocessing_provider_preferences'], { failOnError: false })
	before.preferences = preferences.exitCode === 0 ? preferences.stdout.trim() : null
	// Only here: its providers add the assistant to every editor's menu
	await runOcc(['app:enable', 'testing'])
	await runOcc(['config:app:set', 'core', 'ai.taskprocessing_provider_preferences', '--value={"core:text2text:chat":"testing-text2textchat"}'])
	await turnSummaries(true)
})

test.afterAll(async () => {
	await turnSummaries(before.enabled)
	await (before.preferences === null
		? runOcc(['config:app:delete', 'core', 'ai.taskprocessing_provider_preferences'])
		: runOcc(['config:app:set', 'core', 'ai.taskprocessing_provider_preferences', `--value=${before.preferences}`]))
	if (!before.testing) {
		await runOcc(['app:disable', 'testing'])
	}
})

test.beforeEach(async () => {
	await providerFails(false)
	await processTasks()
})

test.describe('A file another app wrote, ending in a line break', () => {
	test.use({
		fileName: 'plan.md',
		fileContent: '# Plan\n\nThe pilot runs 3 weeks.\n\n# Budget\n\n12,000 EUR\n',
		oldVersions: [[{ content: '# Plan\n\nThe pilot runs 2 weeks.\n\n# Budget\n\n10,000 EUR\n', mtime: now - 7200 }], { scope: 'test' }],
	})

	test('summarizes the versions on request, jumps to a section, and shows the summary to a reader at once', async ({ baseURL, browser, open, page, viewer }) => {
		await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
		const count = countSummaryRequests(page)
		// The editor saves the file as it closes, without the line break the summary must match
		await open()
		await compareToCurrent(page, viewer)
		await expect(page.locator('[data-text-version-summary]')).toContainText('2 changes')
		await expectWhole(page.getByText('The texts of both versions are sent to the AI provider of this Nextcloud.'))
		await expectLevel(page)
		expect(count()).toEqual([1, 0])

		await summarize(page).click()
		await expect(page.getByText('Summarizing changes…').first()).toBeVisible()
		await expectLevel(page)
		await processTasks()
		await expect(gist(page)).toHaveText(SUMMARY, { timeout: 20_000 })
		await expectLevel(page)
		await expect(await summaryText(page)).toHaveText(SUMMARY)
		await expect(page.getByText('AI-generated, may omit or misstate changes')).toBeVisible()
		await page.getByRole('button', { name: 'Copy summary' }).click()
		await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/^AI summary of changes in plan\.md, From .* to the current version \(.*\) \(AI-generated, may omit or misstate changes\):\n\nThis is a fake response message/)
		await page.getByRole('button', { name: 'Budget (1)' }).click()
		await expect(page.locator('.text-comparison__navigation')).toContainText('Change 2 of 2')
		expect(count()[1]).toBe(1)

		const reader = await createRandomUser()
		await page.request.post('/ocs/v2.php/apps/files_sharing/api/v1/shares', {
			data: { path: '/plan.md', shareType: 0, shareWith: reader.userId, permissions: 1 },
			headers: { Accept: 'application/json', 'OCS-APIRequest': 'true' },
			failOnStatusCode: true,
		})
		const phone = await browser.newPage({ storageState: undefined, baseURL, viewport: { width: 390, height: 844 } })
		await login(phone.request, reader)
		const readerCount = countSummaryRequests(phone)
		await phone.goto('apps/files')
		await phone.locator('[data-cy-files-list-row-name="plan.md"]').getByRole('button', { name: 'Actions' }).click()
		await phone.getByRole('menuitem', { name: 'Details' }).click()
		// A phone offers no "Compare to current version": only the sidebar's entry
		await phone.locator('.app-sidebar-header').getByRole('button', { name: 'Actions' }).click()
		await phone.getByRole('menuitem', { name: 'Summarize recent changes' }).click()

		await expect(await summaryText(phone)).toBeInViewport()
		expect(readerCount()).toEqual([1, 0])
		await phone.close()
	})

	test('reloads texts that changed after the comparison opened, and tries again after a failure', async ({ open, page, user, viewer }) => {
		await open()
		await compareToCurrent(page, viewer)
		await expect(summarize(page)).toBeVisible()
		await user.uploadFile({ name: 'plan.md', content: '# Plan\n\nThe pilot runs 4 weeks.\n', mtime: now + 10 })
		await summarize(page).click()
		await expect(problem(page)).toHaveText('This file changed after you opened the comparison.')
		await expectWhole(problem(page))
		await expectWhole(page.locator('.text-version-summary').getByText('Reload comparison'))
		await expectLevel(page)
		await page.getByRole('button', { name: 'Reload comparison' }).click()
		await expect(page.getByRole('article', { name: 'After' }).getByText('4 weeks')).toBeVisible()

		await providerFails(true)
		await summarize(page).click()
		await processTasks()
		await expect(problem(page)).toContainText('The summary could not be created.', { timeout: 20_000 })
		await expectWhole(problem(page))
		await expectWhole(page.locator('.text-version-summary').getByText('Try again'))
		await expectLevel(page)
		await providerFails(false)
		await page.getByRole('button', { name: 'Try again' }).click()
		await processTasks()
		await expect(await summaryText(page)).toContainText('The pilot runs 4 weeks.')
	})
})

test.describe('A file with two older versions', () => {
	test.use({
		fileName: 'steps.md',
		fileContent: '# Plan\n\nThe pilot runs 4 weeks.',
		oldVersions: [[
			{ content: '# Plan\n\nThe pilot runs 2 weeks.', mtime: now - 7200 },
			{ content: '# Plan\n\nThe pilot runs 3 weeks.', mtime: now - 1800 },
		], { scope: 'test' }],
	})

	test('summarizes the recent changes from the Files sidebar, then another pair', async ({ open, page, viewer }) => {
		const count = countSummaryRequests(page)
		await open()
		await viewer.openSidebarTab('Versions')
		await page.locator('.app-sidebar-header').getByRole('button', { name: 'Actions' }).click()
		await page.getByRole('menuitem', { name: 'Summarize recent changes' }).click()
		// From the newest version at least an hour older; nothing is sent before the user asks
		await summarize(page).click()
		await processTasks()
		await expect(await summaryText(page)).toContainText('The pilot runs 2 weeks.')

		// Escape closes the summary only, and gives the keyboard back to its line
		await page.keyboard.press('Escape')
		await expect(gist(page)).toBeFocused()
		await page.locator('[data-comparison-picker="from"]').getByRole('button').click()
		await page.getByRole('menuitemradio').nth(1).click()
		await summarize(page).click()
		await processTasks()
		const text = await summaryText(page)
		await expect(text).toContainText('The pilot runs 3 weeks.')
		await expect(text).not.toContainText('The pilot runs 2 weeks.')
		expect(count()[1]).toBe(2)
	})
})

// One line changed in each of 20 sections: more changes than fit on the screen, in a
// file short enough for the answer of core's fake provider, which repeats it, to be a summary
function topics(weeks: number) {
	return Array.from({ length: 20 }, (_, index) => `## Topic ${index}\n\nTopic ${index} runs ${weeks} weeks.\n`).join('\n')
}

test.describe('A file with many changed sections', () => {
	test.use({
		fileName: 'topics.md',
		fileContent: topics(3),
		oldVersions: [[{ content: topics(2), mtime: now - 7200 }], { scope: 'test' }],
	})

	test('jumps from the summary to a section, side by side and in the list of changes', async ({ open, page, viewer }) => {
		await open()
		await compareToCurrent(page, viewer)
		await summarize(page).click()
		await processTasks()
		await expect(gist(page)).toHaveText(SUMMARY, { timeout: 20_000 })
		// Away from the first change, which is the current one: its section's chip brings it back
		await page.locator('.text-comparison__document-scroller').first().evaluate((scroller) => scroller.scrollTo(0, scroller.scrollHeight))
		const first = page.getByRole('article', { name: 'After' }).getByText('Topic 0 runs')
		await expect(first).not.toBeInViewport()
		await summaryText(page)
		await page.getByRole('button', { name: 'Topic 0 (1)' }).click()
		await expect(first).toBeInViewport()

		await page.locator('.app-sidebar-header').getByRole('button', { name: 'Actions' }).click()
		await page.getByRole('menuitem', { name: 'Summarize recent changes' }).click()
		// The list of changes takes the place of the documents and their summary
		await expect(page.locator('.text-version-comparison--before')).toHaveCount(0)
		await summaryText(page)
		await page.getByRole('button', { name: 'Topic 19 (1)' }).click()
		const current = page.locator('.text-comparison__change[aria-current="true"]')
		await expect(page.locator('.text-comparison__sections > li', { has: current })).toContainText('Topic 19')
		await expect(current).toBeInViewport()
	})
})

// 35 sections of 100 lines, one line changed: longer than a summary may send whole
function handbook(weeks: number) {
	const topic = (index: number) => Array.from({ length: 100 }, (_, line) => index === 17 && line === 50
		? `The pilot runs ${weeks} weeks.`
		: `Line ${line} of topic ${index} keeps the same words in both versions of this handbook.`).join('\n')
	return '# Handbook\n\n' + Array.from({ length: 35 }, (_, index) => `## Topic ${index}\n\n${topic(index)}\n`).join('\n')
}

test.describe('A long file', () => {
	test.use({
		fileName: 'handbook.md',
		fileContent: handbook(3),
		oldVersions: [[{ content: handbook(2), mtime: now - 7200 }], { scope: 'test' }],
	})

	test('summarizes the sections that changed', async ({ open, page, viewer }) => {
		expect(handbook(3).length).toBeGreaterThan(250_000)
		await open()
		await compareToCurrent(page, viewer)
		await summarize(page).click()
		await processTasks()

		const text = await summaryText(page)
		await expect(text).toContainText('The pilot runs 3 weeks.')
		await expect(text).toContainText('[…]')
		await expect(text).not.toContainText('Topic 16')
	})
})

test.describe('Summaries turned off', () => {
	test.use({
		fileName: 'off.md',
		fileContent: '# Plan\n\nThe pilot runs 3 weeks.',
		oldVersions: [[{ content: '# Plan\n\nThe pilot runs 2 weeks.', mtime: now - 7200 }], { scope: 'test' }],
	})
	test.afterEach(() => turnSummaries(true))

	test('load and ask for nothing', async ({ open, page, viewer }) => {
		await turnSummaries(false)
		const loaded: string[] = []
		page.on('request', (request) => loaded.push(request.url()))
		await open()
		await compareToCurrent(page, viewer)
		await expect(page.getByRole('article', { name: 'After' })).toBeVisible()

		expect(loaded.filter((url) => /VersionSummary|sidebarEntry|version-summaries/.test(url))).toEqual([])
		await expect(page.locator('[data-text-version-summary]')).toHaveCount(0)
		await page.locator('.app-sidebar-header').getByRole('button', { name: 'Actions' }).click()
		await expect(page.getByRole('menuitem').first()).toBeVisible()
		await expect(page.getByRole('menuitem', { name: 'Summarize recent changes' })).toHaveCount(0)
	})
})
