/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Page } from '@playwright/test'

import { expect, mergeTests } from '@playwright/test'
import { test as editorTest } from '../support/fixtures/editor.ts'
import { test as randomUserTest } from '../support/fixtures/random-user.ts'

const test = mergeTests(editorTest, randomUserTest)

/**
 * Get the HTML of a link, a table and a list
 *
 * @param id The prefix of the ids of the link, the table, the list and their parts
 */
function getContent(id: string) {
	return `<a id="${id}-link" href="#">Link</a>
		<table id="${id}-table"><tbody><tr><td id="${id}-cell">Cell</td></tr></tbody></table>
		<ul id="${id}-list"><li id="${id}-item">Item</li></ul>`
}

// Replaces the widget of file links by one with a link, a table and a list, and an editor with the same
const widget = `<div>${getContent('widget')}</div><div class="ProseMirror">${getContent('nested')}</div>`

/**
 * Check which parts have the content styles of a document
 *
 * @param page The page
 * @param id The prefix of the ids of the link, the table, the list and their parts
 */
function getContentStyles(page: Page, id: string) {
	return page.evaluate((id) => {
		const style = (part: string) =>
			getComputedStyle(document.getElementById(`${id}-${part}`)!)
		return {
			link: style('link').textDecorationLine === 'underline',
			table: style('table').marginBottom !== '0px',
			cell: style('cell').borderBottomStyle === 'solid',
			list: style('list').marginInlineStart !== '0px',
			item: style('item').paddingInlineStart !== '0px',
		}
	}, id)
}

test.beforeEach(async ({ baseURL, editor, page, user }) => {
	await page.addInitScript((html) => {
		Object.assign(window, {
			_vue_richtext_widgets: {
				file: {
					id: 'file',
					hasInteractiveView: false,
					callback: (el: HTMLElement) => {
						el.innerHTML = html
					},
					onDestroy: () => {},
				},
			},
		})
	}, widget)
	const target = await user.uploadFile({ name: 'target.txt', content: 'Target' })
	const link = new URL(`f/${target.id}`, baseURL).href
	const file = await user.uploadFile({
		name: 'document.md',
		content: `[Link](https://cloud.test)\n\n| Head |\n|--|\n| Cell |\n\n* Item\n\n[${link}](${link} (preview))\n`,
	})
	await file.open()
	await expect(editor.content.locator('#widget-link')).toBeVisible()
})

test('Content styles apply to the document, but not to its link previews', async ({
	editor,
	page,
}) => {
	await expect(editor.content.locator('a[href="https://cloud.test"]')).toHaveCSS(
		'text-decoration-line',
		'underline',
	)
	await expect(
		editor.content.getByRole('cell', { name: 'Cell' }).first(),
	).toHaveCSS('border-bottom-style', 'solid')
	await expect(
		editor.content.getByRole('listitem').filter({ hasText: 'Item' }).first(),
	).toHaveCSS('padding-inline-start', '3px')

	expect(await getContentStyles(page, 'widget')).toEqual({
		link: false,
		table: false,
		cell: false,
		list: false,
		item: false,
	})
})

test('Content styles apply to an editor inside of a link preview', async ({
	page,
}) => {
	expect(await getContentStyles(page, 'nested')).toEqual({
		link: true,
		table: true,
		cell: true,
		list: true,
		item: true,
	})
})

test('Content styles leave the row actions of a table to the table', async ({
	editor,
}) => {
	const rowActions = editor.content.locator('td.row-actions').first()

	await expect(rowActions).toHaveCSS('position', 'sticky')
	await expect(rowActions).toHaveCSS('border-bottom-width', '0px')
})
