/**
 * SPDX-FileCopyrightText: 2025 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import AxeBuilder from '@axe-core/playwright'
import { test as base } from '@playwright/test'

type AxeFixture = {
	makeAxeBuilder: () => AxeBuilder
}

export const test = base.extend<AxeFixture>({
	makeAxeBuilder: async ({ page }, use) => {
		// Fade transitions blend colors mid-animation and cause flaky color-contrast results.
		// Reduced motion is not enough: the server ignores it when a theme is enforced.
		await page.addInitScript(() => {
			document.addEventListener('DOMContentLoaded', () => {
				const style = document.createElement('style')
				style.textContent = '*, *::before, *::after { transition-duration: 0s !important; transition-delay: 0s !important; animation-duration: 0s !important; animation-delay: 0s !important; }'
				document.head.append(style)
			})
		})
		const makeAxeBuilder = () => new AxeBuilder({ page })
			// Test against WCAG 2.0 and 2.1 Level A and AA
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])

			// Use legacy mode for compatibility with custom Playwright fixtures
			// See: https://github.com/dequelabs/axe-core-npm/blob/develop/packages/playwright/error-handling.md
			.setLegacyMode()

		await use(makeAxeBuilder)
	},
})

export { expect } from '@playwright/test'
