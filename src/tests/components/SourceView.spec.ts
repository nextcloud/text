/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import axios from '@nextcloud/axios'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SourceView from '../../components/SourceView.vue'
import { trackClosingSave } from '../../helpers/closingSaves.ts'

const source = 'https://cloud.example/remote.php/dav/files/alice/notes.txt'

function mountSource(fileid: number, props: Record<string, unknown> = {}) {
	return mount(SourceView, {
		props: { filename: '/notes.txt', fileid, source, mime: 'text/plain', ...props },
		global: { provide: { isEmbedded: false }, stubs: { PlainTextReader: true, MarkdownContentEditor: true } },
	})
}

afterEach(() => {
	vi.restoreAllMocks()
})

const settle = () => new Promise((resolve) => setTimeout(resolve)).then(flushPromises)

describe('SourceView', () => {
	it('shows a file as the editor closing on it saved it, as text also where the browser could read JSON', async () => {
		const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: '{"a":1}' })
		let saved!: (done: boolean) => void
		const wrapper = mountSource(21, { mime: 'application/json' })
		// The viewer closes the editor after the view started
		trackClosingSave(21, new Promise<boolean>((resolve) => {
			saved = resolve
		}))
		await settle()
		expect(get).not.toHaveBeenCalled()

		saved(true)
		await flushPromises()
		// Files come without caching rules: a cached copy would miss the save
		expect(get).toHaveBeenCalledWith(source, expect.objectContaining({ responseType: 'text', headers: { 'Cache-Control': 'no-cache' } }))
		wrapper.unmount()
	})

	it('shows a file at once where it need not wait for an editor saving it', async () => {
		const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: 'old' })
		trackClosingSave(23, Promise.resolve(false))
		const version = mountSource(23, { skipClosingSave: true })
		await settle()
		expect(get).toHaveBeenCalledOnce()
		expect(version.emitted('loaded')).toEqual([[true]])
		version.unmount()

		// The failed save is still told to what shows the current file
		const current = mountSource(23)
		await settle()
		expect(current.emitted('errored')).toEqual([[expect.any(Error)]])
		current.unmount()
	})

	it('shows a failed closing save in both panes instead of the stored file, and the stored file when opened again', async () => {
		const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: 'server' })
		const panes = [mountSource(25), mountSource(25)]
		// The viewer closes the editor after the view started; it could not save at all
		trackClosingSave(25, Promise.resolve(false))
		await settle()

		// A pane that loaded would clear the other's error in the viewer
		expect(get).not.toHaveBeenCalled()
		for (const pane of panes) {
			expect(pane.emitted('loaded')).toBeUndefined()
			expect(pane.emitted('errored')).toEqual([[expect.any(Error)]])
			pane.unmount()
		}

		const again = mountSource(25)
		await settle()
		expect(get).toHaveBeenCalledOnce()
		expect(again.emitted('loaded')).toEqual([[true]])
		again.unmount()
	})
})
