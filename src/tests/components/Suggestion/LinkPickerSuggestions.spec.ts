/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type * as NcRichText from '@nextcloud/vue/components/NcRichText'
import type { CommandProps, Editor, RawCommands } from '@tiptap/core'

import { Extension } from '@tiptap/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getLinkWithPicker } from '@nextcloud/vue/components/NcRichText'
import LinkPicker, { LinkPickerPluginKey } from '../../../extensions/LinkPicker.ts'
import { Link } from '../../../marks/index.js'
import createCustomEditor from '../../testHelpers/createCustomEditor.ts'

vi.mock('@nextcloud/vue/components/NcRichText', async (importOriginal) => ({
	...await importOriginal<typeof NcRichText>(),
	getLinkWithPicker: vi.fn(),
}))

const InsertPreview = Extension.create({
	name: 'insertPreviewMock',
	addCommands() {
		return {
			insertPreview: (link: string) => ({ commands }: CommandProps) => commands.insertContent(`[${link}]`),
		} as unknown as Partial<RawCommands>
	},
})

describe('link picker provider entries', () => {
	let editor: Editor
	let settle: { resolve: (link: string) => void, reject: (error: Error) => void }

	const text = () => editor.state.doc.textContent
	const pickProvider = () => {
		const range = LinkPickerPluginKey.getState(editor.state)?.range
		const linkPicker = editor.extensionManager.extensions.find((extension) => extension.name === 'linkPicker')
		linkPicker?.options.suggestion.command({ editor, range, props: { providerId: 'collectives' } })
	}
	const linkedTexts = () => {
		const texts: [string, string][] = []
		editor.state.doc.descendants((node) => {
			const link = node.marks.find((mark) => mark.type.name === 'link')
			if (node.isText && link) {
				texts.push([node.text ?? '', link.attrs.href])
			}
		})
		return texts
	}
	const settled = () => new Promise((resolve) => setTimeout(resolve))

	beforeEach(() => {
		vi.mocked(getLinkWithPicker).mockImplementation(() => new Promise((resolve, reject) => {
			settle = { resolve, reject }
		}))
		editor = createCustomEditor('<p>Hello world</p>', [
			InsertPreview,
			Link,
			LinkPicker.configure({ suggestion: { render: () => ({}) } }),
		])
	})

	afterEach(() => {
		editor.destroy()
		vi.clearAllMocks()
	})

	describe('typed trigger character', () => {
		beforeEach(() => {
			editor.chain().setTextSelection(7).insertContent('/coll').run()
		})

		it('removes the query and closes the suggestion before the picker opens', () => {
			pickProvider()
			expect(getLinkWithPicker).toHaveBeenCalledWith('collectives', true)
			expect(text()).toBe('Hello world')
			expect(LinkPickerPluginKey.getState(editor.state)?.active).toBe(false)
		})

		it('leaves no query behind and focuses the editor when the picker gets cancelled', async () => {
			const focus = vi.spyOn(editor.view, 'focus')
			pickProvider()
			settle.reject(new Error('User cancellation'))
			await settled()
			await new Promise((resolve) => requestAnimationFrame(resolve))
			expect(text()).toBe('Hello world')
			expect(focus).toHaveBeenCalled()
		})

		it('inserts a link preview at the former query position', async () => {
			pickProvider()
			settle.resolve('https://nextcloud.example.com/page')
			await settled()
			expect(text()).toBe('Hello [https://nextcloud.example.com/page]world')
		})

		it('inserts text results followed by a space', async () => {
			pickProvider()
			settle.resolve('some text')
			await settled()
			expect(text()).toBe('Hello some text world')
		})

		it('inserts at the mapped position after changes while the picker is open', async () => {
			pickProvider()
			editor.view.dispatch(editor.state.tr.insertText('Oh ', 1))
			settle.resolve('https://nextcloud.example.com/page')
			await settled()
			expect(text()).toBe('Oh Hello [https://nextcloud.example.com/page]world')
		})
	})

	describe('opened with selected text', () => {
		const url = 'https://nextcloud.example.com/page'

		it('links the selected text', async () => {
			editor.chain().setTextSelection({ from: 1, to: 6 }).openLinkPicker().run()
			editor.commands.insertContent('coll')
			pickProvider()
			settle.resolve(url)
			await settled()
			expect(text()).toBe('Hello world')
			expect(linkedTexts()).toEqual([['Hello', url]])
		})

		it('links selected text spanning paragraphs', async () => {
			editor.commands.setContent('<p>Hello</p><p>world</p>')
			editor.chain().setTextSelection({ from: 3, to: 11 }).openLinkPicker().run()
			pickProvider()
			settle.resolve(url)
			await settled()
			expect(text()).toBe('Helloworld')
			expect(linkedTexts()).toEqual([['llo', url], ['wor', url]])
		})

		it('restores the selection when the picker gets cancelled', async () => {
			editor.chain().setTextSelection({ from: 1, to: 6 }).openLinkPicker().run()
			pickProvider()
			settle.reject(new Error('User cancellation'))
			await settled()
			expect(text()).toBe('Hello world')
			expect([editor.state.selection.from, editor.state.selection.to]).toEqual([1, 6])
		})

		it('inserts a link preview if the selected text changed in the meantime', async () => {
			editor.chain().setTextSelection({ from: 1, to: 6 }).openLinkPicker().run()
			pickProvider()
			editor.view.dispatch(editor.state.tr.insertText('X', 3))
			settle.resolve(url)
			await settled()
			expect(text()).toBe(`HeXllo[${url}] world`)
			expect(linkedTexts()).toEqual([])
		})

		it('inserts text results after the selected text', async () => {
			editor.chain().setTextSelection({ from: 1, to: 6 }).openLinkPicker().run()
			pickProvider()
			settle.resolve('some text')
			await settled()
			expect(text()).toBe('Hellosome text  world')
			expect(linkedTexts()).toEqual([])
		})

		it('inserts a link preview when opened without selection', async () => {
			editor.chain().setTextSelection(6).openLinkPicker().run()
			pickProvider()
			settle.resolve(url)
			await settled()
			expect(text()).toBe(`Hello[${url}] world`)
			expect(linkedTexts()).toEqual([])
		})
	})
})
