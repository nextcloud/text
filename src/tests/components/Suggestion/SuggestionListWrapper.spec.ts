/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Editor } from '@tiptap/core'

import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SuggestionListWrapper from '../../../components/Suggestion/SuggestionListWrapper.vue'
import createCustomEditor from '../../testHelpers/createCustomEditor.ts'

type Wrapper = ReturnType<typeof createWrapper>

const items = [{ label: 'First' }, { label: 'Second' }, { label: 'Third' }]
const editorAttributes = ['aria-controls', 'aria-autocomplete', 'aria-haspopup', 'aria-activedescendant']

/**
 * Mount the list with default props
 *
 * @param props Props overriding the defaults
 */
function createWrapper(props: Record<string, unknown> = {}) {
	return mount(SuggestionListWrapper, {
		props: { items, command: vi.fn(), label: 'Smart Picker', ...props },
		slots: { default: '<template #default="{ item }">{{ item.label }}</template>' },
	})
}

describe('SuggestionListWrapper', () => {
	let editor: Editor
	let wrapper: Wrapper | null

	const mounted = (): Wrapper => {
		if (!wrapper) {
			throw new Error('List is not mounted')
		}
		return wrapper
	}
	const editorAttribute = (name: string) => editor.view.dom.getAttribute(name)
	const listId = () => mounted().get('[role="listbox"]').attributes('id')
	const options = () => mounted().findAll('[role="option"]')
	const pressKey = (key: string) => mounted().vm.onKeyDown({ event: new KeyboardEvent('keydown', { key }) })

	beforeEach(() => {
		editor = createCustomEditor('<p>Hello world</p>', [])
		wrapper = createWrapper({ editor })
	})

	afterEach(() => {
		wrapper?.unmount()
		editor.destroy()
	})

	it('renders a labelled listbox with options', () => {
		expect(mounted().get('[role="listbox"]').attributes('aria-label')).toBe('Smart Picker')
		expect(options().map((option) => option.text())).toEqual(['First', 'Second', 'Third'])
		expect(options().map((option) => option.attributes('aria-selected'))).toEqual(['true', 'false', 'false'])
	})

	it('points the editor to the list and the selected option', () => {
		expect(editorAttribute('aria-controls')).toBe(listId())
		expect(editorAttribute('aria-autocomplete')).toBe('list')
		expect(editorAttribute('aria-haspopup')).toBe('listbox')
		expect(editorAttribute('aria-activedescendant')).toBe(options()[0]?.attributes('id'))
	})

	it('follows the selection with the keyboard', async () => {
		pressKey('ArrowDown')
		await mounted().vm.$nextTick()
		expect(options().map((option) => option.attributes('aria-selected'))).toEqual(['false', 'true', 'false'])
		expect(editorAttribute('aria-activedescendant')).toBe(options()[1]?.attributes('id'))
	})

	it('uses unique ids per list', () => {
		const other = createWrapper()
		expect(other.get('[role="listbox"]').attributes('id')).not.toBe(listId())
		other.unmount()
	})

	it('removes the editor attributes when unmounted', () => {
		mounted().unmount()
		wrapper = null
		for (const name of editorAttributes) {
			expect(editor.view.dom.hasAttribute(name)).toBe(false)
		}
	})

	it('has no active option without results', () => {
		mounted().unmount()
		wrapper = createWrapper({ editor, items: [] })
		expect(options()).toHaveLength(1)
		expect(options()[0]?.attributes('aria-disabled')).toBe('true')
		expect(editor.view.dom.hasAttribute('aria-activedescendant')).toBe(false)
		expect(editorAttribute('aria-controls')).toBe(listId())
	})
})
