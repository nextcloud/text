/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { SaveService } from '../../services/SaveService.ts'
import type { EventTypes, SyncService } from '../../services/SyncService.ts'
import type { Connection } from '../../types/Connection.ts'
import type { Document } from '../../types/Document.ts'

import { Editor, Extension } from '@tiptap/core'
import DocumentExtension from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import { Plugin } from '@tiptap/pm/state'
import { mount } from '@vue/test-utils'
import mitt from 'mitt'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick, shallowRef } from 'vue'
import { Doc } from 'yjs'
import * as saveApi from '../../apis/save.ts'
import { provideSaveService } from '../../composables/useSaveService.ts'

vi.mock('../../apis/save.ts')

const connection = shallowRef<Connection | undefined>({
	documentId: '123',
	sessionId: 345,
	sessionToken: 'sessionToken',
	filePath: './',
	baseVersionEtag: 'etag',
})

/**
 * Mount a component providing the save service with a stubbed sync service.
 *
 * @param options options
 * @param options.version version on the stupped sync service
 * @param options.editor editor that emits updates
 */
function setup({ version = 2, editor = { on: vi.fn(), off: vi.fn() } as unknown as Editor } = {}) {
	const syncService = {
		bus: mitt<EventTypes>(),
		version,
		sendRemainingSteps: vi.fn(async () => {}),
	}
	const setDirty = vi.fn<(val: boolean) => Promise<void>>(async () => {})
	let saveService: SaveService | undefined
	mount(defineComponent({
		template: '<div />',
		setup() {
			({ saveService } = provideSaveService(
				connection,
				editor,
				syncService as unknown as SyncService,
				() => 'content',
				new Doc(),
				setDirty as unknown as (val: boolean) => Promise<never>,
			))
		},
	}))
	const document = { lastSavedVersion: 1, lastSavedVersionTime: 0 } as Document
	syncService.bus.emit('change', { document, sessions: [] })
	return { syncService, setDirty, saveService: saveService! }
}

describe('provideSaveService', () => {
	beforeEach(() => {
		vi.useFakeTimers()
		vi.mocked(saveApi.save).mockResolvedValue({
			data: { document: { lastSavedVersion: 2, lastSavedVersionTime: 0 } },
		} as Awaited<ReturnType<typeof saveApi.save>>)
	})

	afterEach(() => {
		vi.useRealTimers()
		vi.clearAllMocks()
	})

	it.each([false, true])('does not autosave when editability changes to %s', async (editable) => {
		const editor = new Editor({
			editable: !editable,
			extensions: [DocumentExtension, Paragraph, Text],
		})
		setup({ editor, version: -1 })

		editor.setEditable(editable)
		expect(editor.isEditable).toBe(editable)
		await vi.advanceTimersByTimeAsync(1000)
		editor.destroy()

		expect(saveApi.save).not.toHaveBeenCalled()
	})

	it.each([false, true])('autosaves a content change (appended: %s)', async (append) => {
		const editor = new Editor({
			extensions: [DocumentExtension, Paragraph, Text, Extension.create({
				addProseMirrorPlugins: () => [new Plugin({
					appendTransaction: (transactions, _oldState, state) => transactions.some((tr) => tr.getMeta('appendText'))
						? state.tr.insertText('Edit', 1)
						: null,
				})],
			})],
		})
		setup({ editor })

		if (append) {
			editor.view.dispatch(editor.state.tr.setMeta('appendText', true))
		} else {
			editor.commands.insertContent('Edit')
		}
		expect(editor.getText()).toBe('Edit')
		await vi.advanceTimersByTimeAsync(1000)
		editor.destroy()

		expect(saveApi.save).toHaveBeenCalledOnce()
	})

	it('is dirty while local changes are pending', async () => {
		const { syncService, setDirty } = setup()
		syncService.bus.emit('pendingChanges', { pending: true })
		await nextTick()
		expect(setDirty.mock.lastCall?.[0]).toBe(true)
		syncService.bus.emit('pendingChanges', { pending: false })
		await nextTick()
		expect(setDirty.mock.lastCall?.[0]).toBe(false)
	})

	it('autosaves changes pushed without an editor update', async () => {
		const { syncService } = setup()
		syncService.bus.emit('changesPushed', { version: 2 })
		await vi.advanceTimersByTimeAsync(1000)
		expect(saveApi.save).toHaveBeenCalledWith(connection.value, expect.objectContaining({ version: 2 }))
	})

	it('autosaves changes pushed while saving', async () => {
		const { syncService, saveService } = setup()
		vi.mocked(saveApi.save).mockImplementationOnce(async () => {
			syncService.version = 3
			syncService.bus.emit('changesPushed', { version: 3 })
			return { data: { document: { lastSavedVersion: 2, lastSavedVersionTime: 0 } } } as Awaited<ReturnType<typeof saveApi.save>>
		})
		await saveService.save()
		await vi.advanceTimersByTimeAsync(11_000)
		expect(saveApi.save).toHaveBeenLastCalledWith(connection.value, expect.objectContaining({ version: 3 }))
	})

	it('does not autosave pushed changes that are already saved', async () => {
		const { syncService } = setup()
		syncService.bus.emit('changesPushed', { version: 1 })
		await vi.advanceTimersByTimeAsync(1000)
		expect(saveApi.save).not.toHaveBeenCalled()
	})

	it('saves version 0 before any steps were received', async () => {
		const { saveService } = setup({ version: -1 })
		await saveService.save()
		expect(saveApi.save).toHaveBeenCalledWith(connection.value, expect.objectContaining({ version: 0 }))
	})
})
