/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { ChainedCommands, Editor } from '@tiptap/core'
import type { SuggestionProps } from '@tiptap/suggestion'

import { Extension } from '@tiptap/core'
import { CodeBlock } from '@tiptap/extension-code-block'
import { Plugin, TextSelection } from '@tiptap/pm/state'
import { exitSuggestion } from '@tiptap/suggestion'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LinkPicker, { LinkPickerPluginKey } from '../../extensions/LinkPicker.ts'
import TextDirection from '../../extensions/TextDirection.ts'
import createCustomEditor from '../testHelpers/createCustomEditor.ts'

describe('LinkPicker extension', () => {
	let editor: Editor
	let suggestionProps: SuggestionProps | undefined

	const pickerState = () => {
		const state = LinkPickerPluginKey.getState(editor.state)
		if (!state) {
			throw new Error('Link picker plugin is not registered')
		}
		return state
	}
	const firstParagraphDir = () => editor.state.doc.firstChild?.attrs.dir
	const decorations = (selector: string) => [...editor.view.dom.querySelectorAll(selector)]
		.map((el) => el.textContent)
	const queryDecorations = () => decorations('.suggestion-query')
	const selectedTextDecorations = () => decorations('.link-picker-selected-text')
	const selection = () => ({ from: editor.state.selection.from, to: editor.state.selection.to })
	const pressEscape = () => editor.view.someProp('handleKeyDown', (handle) => handle(
		editor.view,
		new KeyboardEvent('keydown', { key: 'Escape' }),
	))
	const pickInsertAction = async (content: string) => {
		await vi.waitFor(() => expect(suggestionProps).toBeDefined())
		suggestionProps?.command({ action: (chain: ChainedCommands) => chain.insertContent(content) })
	}

	beforeEach(() => {
		suggestionProps = undefined
		const render = () => ({
			onStart: (props: SuggestionProps) => { suggestionProps = props },
			onUpdate: (props: SuggestionProps) => { suggestionProps = props },
		})
		editor = createCustomEditor('<p>Hello world</p>', [
			CodeBlock,
			LinkPicker.configure({
				suggestion: { items: () => [], render },
			}),
		])
	})

	afterEach(() => {
		editor.destroy()
	})

	describe('typing the trigger character', () => {
		it('opens after whitespace', () => {
			editor.chain().setTextSelection(7).insertContent('/').run()
			expect(pickerState()).toMatchObject({ active: true, range: { from: 7, to: 8 } })
		})

		it('does not open within a word', () => {
			editor.chain().setTextSelection(4).insertContent('/').run()
			expect(pickerState().active).toBe(false)
		})
	})

	describe('openLinkPicker command', () => {
		it('inserts the trigger character and opens within a word', () => {
			editor.chain().setTextSelection(4).openLinkPicker().run()
			expect(editor.state.doc.textContent).toBe('Hel/lo world')
			expect(editor.state.selection.from).toBe(5)
			expect(pickerState()).toMatchObject({
				active: true,
				range: { from: 4, to: 5 },
				query: '',
				text: '/',
			})
		})

		it('uses text typed after the trigger character as query', () => {
			editor.chain().setTextSelection(4).openLinkPicker().run()
			editor.commands.insertContent('ab')
			expect(pickerState()).toMatchObject({
				active: true,
				range: { from: 4, to: 7 },
				query: 'ab',
			})
		})

		it('styles the query while open', () => {
			editor.chain().setTextSelection(4).openLinkPicker().run()
			editor.commands.insertContent('ab')
			expect(queryDecorations()).toEqual(['/ab'])
		})

		it('inserts the trigger character after selected text', () => {
			editor.chain().setTextSelection({ from: 1, to: 6 }).openLinkPicker().run()
			expect(editor.state.doc.textContent).toBe('Hello/ world')
			expect(pickerState()).toMatchObject({ active: true, range: { from: 6, to: 7 } })
		})

		it('keeps showing selected text while open', () => {
			editor.chain().setTextSelection({ from: 1, to: 6 }).openLinkPicker().run()
			editor.commands.insertContent('ab')
			expect(selectedTextDecorations()).toEqual(['Hello'])
			expect(queryDecorations()).toEqual(['/ab'])
		})

		it('stops showing selected text when closed', () => {
			editor.chain().setTextSelection({ from: 1, to: 6 }).openLinkPicker().run()
			editor.commands.insertContent(' ')
			expect(pickerState().active).toBe(false)
			expect(selectedTextDecorations()).toEqual([])
		})

		it('replaces the trigger character and query with the picked entry', async () => {
			editor.chain().setTextSelection({ from: 1, to: 6 }).openLinkPicker().run()
			editor.commands.insertContent('ab')
			await pickInsertAction('X')
			expect(editor.state.doc.textContent).toBe('HelloX world')
			expect(pickerState().active).toBe(false)
		})

		it('does not open in a code block', () => {
			editor.commands.setContent('<pre><code>code</code></pre>')
			expect(editor.chain().setTextSelection(3).openLinkPicker().run()).toBe(false)
			expect(editor.state.doc.textContent).toBe('code')
		})

		it('does not open in a non-editable editor', () => {
			editor.setEditable(false)
			editor.chain().setTextSelection(4).openLinkPicker().run()
			expect(pickerState().active).toBe(false)
		})
	})

	describe('with transactions appended by other plugins', () => {
		beforeEach(() => {
			editor.destroy()
			editor = createCustomEditor('<p>Hello world</p>', [
				TextDirection.configure({ types: ['paragraph'] }),
				LinkPicker.configure({
					suggestion: { items: () => [], render: () => ({}) },
				}),
			])
		})

		it('opens within a paragraph without text direction', () => {
			expect(firstParagraphDir()).toBe(null)
			editor.chain().setTextSelection(4).openLinkPicker().run()
			expect(firstParagraphDir()).toBe('ltr')
			expect(pickerState()).toMatchObject({ active: true, range: { from: 4, to: 5 } })
		})

		it('keeps the query while typing in a paragraph without text direction', () => {
			editor.chain().setTextSelection(4).openLinkPicker().run()
			editor.commands.insertContent('ab')
			expect(pickerState()).toMatchObject({ active: true, range: { from: 4, to: 7 }, query: 'ab' })
		})

		it('follows the trigger character moved by appended transactions', () => {
			const PrependOnChange = Extension.create({
				name: 'prependOnChange',
				addProseMirrorPlugins: () => [new Plugin({
					appendTransaction: (transactions, oldState, newState) => {
						const isRootChange = transactions.some((tr) => tr.docChanged && !tr.getMeta('appendedTransaction'))
						return isRootChange ? newState.tr.insertText('X', 1) : null
					},
				})],
			})
			editor.destroy()
			editor = createCustomEditor('<p>Hello world</p>', [
				PrependOnChange,
				LinkPicker.configure({
					suggestion: { items: () => [], render: () => ({}) },
				}),
			])
			editor.chain().setTextSelection(4).openLinkPicker().run()
			expect(editor.state.doc.textContent).toBe('XHel/lo world')
			expect(pickerState()).toMatchObject({ active: true, range: { from: 5, to: 6 } })
			editor.commands.insertContent('ab')
			expect(editor.state.doc.textContent).toBe('XXHel/ablo world')
			expect(pickerState()).toMatchObject({ active: true, range: { from: 6, to: 9 }, query: 'ab' })
		})

		it('stays open when changes before the open picker cause appended transactions', () => {
			editor.chain().setTextSelection(4).openLinkPicker().run()
			editor.view.dispatch(editor.state.tr.insert(0, editor.schema.nodes.paragraph.create(null, editor.schema.text('New'))))
			expect(firstParagraphDir()).toBe('ltr')
			expect(pickerState()).toMatchObject({ active: true, range: { from: 9, to: 10 } })
		})
	})

	describe('closing', () => {
		beforeEach(() => {
			editor.chain().setTextSelection(4).openLinkPicker().run()
		})

		it('closes on whitespace', () => {
			editor.commands.insertContent(' ')
			expect(pickerState().active).toBe(false)
		})

		it('closes when the cursor moves before the trigger character', () => {
			editor.commands.setTextSelection(4)
			expect(pickerState().active).toBe(false)
		})

		it('closes when the trigger character is deleted', () => {
			editor.commands.deleteRange({ from: 4, to: 5 })
			expect(pickerState().active).toBe(false)
		})

		it('keeps the text and removes the styling on exit', () => {
			editor.commands.insertContent('ab')
			exitSuggestion(editor.view, LinkPickerPluginKey)
			expect(pickerState().active).toBe(false)
			expect(editor.state.doc.textContent).toBe('Hel/ablo world')
			expect(queryDecorations()).toEqual([])
		})
	})

	describe('Escape', () => {
		it('removes the trigger character inserted by the command', () => {
			editor.chain().setTextSelection(4).openLinkPicker().run()
			pressEscape()
			expect(editor.state.doc.textContent).toBe('Hello world')
			expect(editor.state.selection.from).toBe(4)
			expect(pickerState().active).toBe(false)
		})

		it('removes the query typed after the trigger character inserted by the command', () => {
			editor.chain().setTextSelection(4).openLinkPicker().run()
			editor.commands.insertContent('ab')
			pressEscape()
			expect(editor.state.doc.textContent).toBe('Hello world')
			expect(pickerState().active).toBe(false)
		})

		it('restores the selection the picker was opened with', () => {
			editor.chain().setTextSelection({ from: 1, to: 6 }).openLinkPicker().run()
			editor.commands.insertContent('ab')
			pressEscape()
			expect(editor.state.doc.textContent).toBe('Hello world')
			expect(selection()).toEqual({ from: 1, to: 6 })
			expect(selectedTextDecorations()).toEqual([])
		})

		it('does not restore the selection if the selected text changed', () => {
			editor.chain().setTextSelection({ from: 1, to: 6 }).openLinkPicker().run()
			editor.view.dispatch(editor.state.tr.insertText('X', 3))
			pressEscape()
			expect(editor.state.doc.textContent).toBe('HeXllo world')
			expect(selection()).toEqual({ from: 7, to: 7 })
		})

		it('opens again at the same position afterwards', () => {
			editor.chain().setTextSelection(4).openLinkPicker().run()
			pressEscape()
			editor.chain().openLinkPicker().run()
			expect(pickerState()).toMatchObject({ active: true, range: { from: 4, to: 5 } })
		})

		it('keeps a typed trigger character and query', () => {
			editor.chain().setTextSelection(7).insertContent('/ab').run()
			pressEscape()
			expect(editor.state.doc.textContent).toBe('Hello /abworld')
			expect(pickerState().active).toBe(false)
		})

		it('keeps a typed trigger character after a picker opened by the command was closed', () => {
			editor.chain().setTextSelection(4).openLinkPicker().run()
			for (const char of ' /ab') {
				editor.commands.insertContent(char)
			}
			pressEscape()
			expect(editor.state.doc.textContent).toBe('Hel/ /ablo world')
		})
	})

	it('does not reopen a dismissed trigger character after whitespace', () => {
		editor.chain().setTextSelection(7).openLinkPicker().run()
		exitSuggestion(editor.view, LinkPickerPluginKey)
		editor.commands.insertContent('a')
		expect(pickerState().active).toBe(false)
	})

	describe('whole document replaced', () => {
		const replaceDocument = (remote: boolean) => {
			const { tr } = editor.state
			tr.replaceWith(0, tr.doc.content.size, editor.state.doc.content)
			tr.setSelection(TextSelection.create(tr.doc, 7))
			if (remote) {
				tr.setMeta(ySyncPluginKey, { isChangeOrigin: true })
			}
			editor.view.dispatch(tr)
		}

		beforeEach(() => {
			editor.chain().setTextSelection(4).openLinkPicker().run()
			editor.commands.insertContent('ab')
		})

		it('keeps the query for remote changes', () => {
			replaceDocument(true)
			expect(pickerState()).toMatchObject({
				active: true,
				range: { from: 4, to: 7 },
				query: 'ab',
			})
		})

		it('closes for local changes', () => {
			replaceDocument(false)
			expect(pickerState().active).toBe(false)
		})
	})

	describe('changes from Yjs removing the trigger character', () => {
		const removeTriggerViaYjs = (meta: Record<string, boolean>) => {
			const { tr } = editor.state
			tr.replaceWith(0, tr.doc.content.size, editor.schema.nodes.paragraph.create(null, editor.schema.text('see Documents/Notes')))
			tr.setSelection(TextSelection.create(tr.doc, 20))
			tr.setMeta(ySyncPluginKey, { isChangeOrigin: true, ...meta })
			editor.view.dispatch(tr)
		}

		beforeEach(() => {
			editor.commands.setContent('<p>see Documents/Notes</p>')
			editor.chain().setTextSelection(20).openLinkPicker().run()
			expect(editor.state.doc.textContent).toBe('see Documents/Notes/')
		})

		it('closes instead of picking up another trigger character on undo', () => {
			removeTriggerViaYjs({ isUndoRedoOperation: true })
			expect(pickerState().active).toBe(false)
			pressEscape()
			expect(editor.state.doc.textContent).toBe('see Documents/Notes')
		})

		it('closes instead of picking up another trigger character on remote changes', () => {
			removeTriggerViaYjs({})
			expect(pickerState().active).toBe(false)
			pressEscape()
			expect(editor.state.doc.textContent).toBe('see Documents/Notes')
		})
	})

	describe('moving the cursor to another trigger character', () => {
		it('closes at a bare trigger character', () => {
			editor.commands.setContent('<p>Hello and/or world</p>')
			editor.chain().setTextSelection(4).openLinkPicker().run()
			editor.commands.setTextSelection(12)
			expect(editor.state.doc.textBetween(11, 12)).toBe('/')
			expect(pickerState().active).toBe(false)
		})

		it('closes at a trigger character followed by the same query', () => {
			editor.commands.setContent('<p>Hello x/ab world</p>')
			editor.chain().setTextSelection(4).openLinkPicker().run()
			editor.commands.insertContent('ab')
			editor.commands.setTextSelection(14)
			expect(editor.state.doc.textBetween(11, 14)).toBe('/ab')
			expect(pickerState().active).toBe(false)
		})
	})
})
