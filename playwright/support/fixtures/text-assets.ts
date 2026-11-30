/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { test as base } from '@playwright/test'

interface TextAssetsFixture {
	getLoadedTextAssetsSize: () => Promise<number>
}

const TEXT_ASSET = /\/text\/(js|css)\/[^?]+\.(m?js|css)(\?|$)/

/**
 * Tracks the scripts and styles of the text app loaded by the page.
 * `getLoadedTextAssetsSize` returns their total uncompressed size in bytes.
 */
export const test = base.extend<TextAssetsFixture>({
	getLoadedTextAssetsSize: async ({ page }, use) => {
		const sizes: Promise<number>[] = []
		page.on('response', (response) => {
			if (TEXT_ASSET.test(response.url())) {
				sizes.push(response.body().then((body) => body.length))
			}
		})
		await use(async () => (await Promise.all(sizes))
			.reduce((sum, size) => sum + size, 0))
	},
})
