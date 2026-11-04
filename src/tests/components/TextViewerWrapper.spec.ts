/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { IFile } from '@nextcloud/files'

import axios from '@nextcloud/axios'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, defineCustomElement, nextTick } from 'vue'
import { trackClosingSave } from '../../helpers/closingSaves.ts'

const saveWhenDirty = vi.hoisted(() => vi.fn(async () => {}))
const getFileContents = vi.hoisted(() => vi.fn())

// The editor itself is not what is tested here, only what it is handed
vi.mock('../../components/ViewerComponent.vue', () => ({
	default: defineComponent({
		name: 'ViewerComponent',
		props: ['filename', 'fileid', 'forceSource', 'mime', 'content', 'active', 'onLoadedHandler'],
		methods: { saveWhenDirty },
		template: '<div />',
	}),
}))
vi.mock('../../components/ViewerVersionComparison.vue', () => ({
	default: defineComponent({
		name: 'ViewerVersionComparison',
		props: ['base', 'file', 'part'],
		template: '<div />',
	}),
}))

vi.mock('@nextcloud/files/dav', () => ({ getClient: () => ({ getFileContents }), getRootPath: () => '/files/alice' }))

import TextViewerWrapper from '../../views/TextViewerWrapper.vue'

const currentSource = 'https://cloud.example.com/remote.php/dav/files/alice/notes.md'
const versionSource = 'https://cloud.example.com/remote.php/dav/versions/alice/versions/42/1691420501'

/**
 * A markdown file, or one of its older versions.
 *
 * @param root - Where the file lives
 * @param source - Its URL
 */
function makeFile(root = '/files/alice', source = currentSource, mime = 'text/markdown'): IFile {
	// Only what the wrapper reads: @nextcloud/files is mocked for all tests
	return { fileid: 42, source, encodedSource: source, root, path: '/notes.md', mime, attributes: {} } as unknown as IFile
}

/**
 * An older version of the markdown file.
 *
 * @param mime - Its mime type
 */
function makeVersion(mime = 'text/markdown'): IFile {
	return makeFile('/versions/alice/versions/42', versionSource, mime)
}

/** Let a closing editor register its save, and what waits for it go on */
const settle = () => new Promise((resolve) => setTimeout(resolve)).then(flushPromises)

/**
 * Show a file alone, or as one side of a comparison, and find what shows it.
 *
 * @param file - The file shown
 * @param files - The files compared
 */
function show(file: IFile, files?: IFile[]) {
	const wrapper = mount(TextViewerWrapper, { props: files ? { file, files, comparison: 'side-by-side' } : { file } })
	return { wrapper, viewer: wrapper.findComponent({ name: 'ViewerComponent' }) }
}

beforeEach(() => {
	vi.spyOn(axios, 'get').mockResolvedValue({ data: 'stored' })
})

afterEach(() => {
	vi.restoreAllMocks()
})

describe('the text viewer wrapper', () => {
	it('opens the file itself for editing', () => {
		const file = makeFile()
		const editor = mount(TextViewerWrapper, { props: { file } }).findComponent({ name: 'ViewerComponent' })

		expect(editor.props('forceSource')).toBe(false)
		expect(editor.props('fileid')).toBe(42)
		expect(axios.get).not.toHaveBeenCalled()
	})

	// A version carries the id of the file it belongs to. It is still read
	// from its source, but keeps the id to resolve its attachments
	it('opens an older version from its source, to read', async () => {
		// Alone, it does not wait for an editor saving the file
		trackClosingSave(43, Promise.resolve(false))
		const { wrapper, viewer } = show({ ...makeVersion(), fileid: 43 } as unknown as IFile)
		await flushPromises()

		expect(viewer.props('forceSource')).toBe(true)
		expect(viewer.props('fileid')).toBe(43)
		expect(viewer.props('content')).toBe('stored')
		expect(axios.get).toHaveBeenCalledWith(versionSource, expect.anything())
		expect(wrapper.emitted('loaded')).toHaveLength(1)
	})

	it('reads an end-to-end encrypted file through the client that decrypts it', async () => {
		getFileContents.mockResolvedValue({ data: 'decrypted', headers: { 'content-type': 'text/markdown' } })
		const { wrapper, viewer } = show({ ...makeFile(), attributes: { 'e2ee-is-encrypted': 1 } } as unknown as IFile)
		await vi.waitFor(() => expect(wrapper.emitted('loaded')).toHaveLength(1))

		expect(viewer.props('forceSource')).toBe(true)
		expect(viewer.props('content')).toBe('decrypted')
		expect(getFileContents).toHaveBeenCalledWith('/files/alice/notes.md', { details: true })
		expect(axios.get).not.toHaveBeenCalled()
	})

	it('shows the file it was handed last, whichever loads first', async () => {
		let slow!: (response: { data: string }) => void
		vi.mocked(axios.get).mockReturnValueOnce(new Promise((resolve) => {
			slow = resolve
		}))
		const { wrapper, viewer } = show(makeVersion())
		await wrapper.setProps({ file: makeFile('/versions/alice/versions/42', `${versionSource}0`) })
		await flushPromises()
		slow({ data: 'the version before' })
		await flushPromises()

		expect(viewer.props('content')).toBe('stored')
		expect(wrapper.emitted('loaded')).toHaveLength(1)
	})

	// A download from the viewer would otherwise get the last saved version
	it('saves edits not written yet before the viewer downloads the file', async () => {
		window.customElements.define('text-viewer-test', defineCustomElement(TextViewerWrapper, { shadowRoot: false }))
		const element = document.createElement('text-viewer-test') as HTMLElement & { file: IFile }
		element.file = makeFile()
		document.body.append(element)
		await nextTick()

		const pending: Promise<unknown>[] = []
		element.dispatchEvent(new CustomEvent('before-download', { detail: { file: element.file, waitUntil: (promise: Promise<unknown>) => pending.push(promise) } }))
		await Promise.all(pending)

		expect(saveWhenDirty).toHaveBeenCalledOnce()
		expect(pending).toHaveLength(1)
		element.remove()
	})

	it('stops the viewer from swiping, so text can be selected', () => {
		const wrapper = mount(TextViewerWrapper, { props: { file: makeFile() } })

		expect(wrapper.emitted('update:canSwipe')).toEqual([[false]])
	})

	it('lists the changes in the differences view', () => {
		const version = makeVersion()
		const file = makeFile()
		const wrapper = mount(TextViewerWrapper, { props: { file, files: [version, file], comparison: 'differences' } })
		const comparison = wrapper.findComponent({ name: 'ViewerVersionComparison' })

		expect(comparison.props('base')).toEqual(version)
		expect(comparison.props('file')).toEqual(file)
		expect(comparison.props('part')).toBe('changes')
		expect(wrapper.findComponent({ name: 'ViewerComponent' }).exists()).toBe(false)
	})

	it.each([
		['older', 'before'],
		['newer', 'after'],
	])('shows the %s Markdown document side by side', (which, part) => {
		const version = makeVersion()
		const file = makeFile()
		const shown = which === 'older' ? version : file
		const wrapper = mount(TextViewerWrapper, { props: { file: shown, files: [version, file], comparison: 'side-by-side' } })
		const comparison = wrapper.findComponent({ name: 'ViewerVersionComparison' })

		expect(comparison.props('base')).toEqual(version)
		expect(comparison.props('file')).toEqual(file)
		expect(comparison.props('part')).toBe(part)
	})

	it('reports a comparison loaded once it has', () => {
		const file = makeFile()
		const wrapper = mount(TextViewerWrapper, { props: { file, files: [makeVersion(), file], comparison: 'differences' } })

		wrapper.findComponent({ name: 'ViewerVersionComparison' }).vm.$emit('loaded')

		expect(wrapper.emitted('loaded')).toHaveLength(1)
	})

	it('shows plain text side by side, only read', async () => {
		const version = makeVersion('text/plain')
		const file = makeFile(undefined, undefined, 'text/plain')
		const { wrapper, viewer } = show(file, [version, file])
		await settle()

		expect(wrapper.findComponent({ name: 'ViewerVersionComparison' }).exists()).toBe(false)
		expect(viewer.props('forceSource')).toBe(true)
		expect(viewer.props('fileid')).toBe(42)
		expect(viewer.props('content')).toBe('stored')
		// As text, also where the browser could read JSON, and not from a cached copy
		expect(axios.get).toHaveBeenCalledWith(currentSource, expect.objectContaining({ responseType: 'text', headers: { 'Cache-Control': 'no-cache' } }))
	})

	it('compares plain text as the editor closing on it saved it', async () => {
		const file = makeFile(undefined, undefined, 'text/plain')
		const { wrapper } = show(file, [makeVersion('text/plain'), file])
		let saved!: (done: boolean) => void
		// The viewer closes the editor after the view started
		trackClosingSave(42, new Promise<boolean>((resolve) => {
			saved = resolve
		}))
		await settle()
		expect(axios.get).not.toHaveBeenCalled()

		saved(true)
		await flushPromises()
		expect(axios.get).toHaveBeenCalledOnce()
		expect(wrapper.emitted('loaded')).toHaveLength(1)
	})

	it('shows a failed closing save on both sides instead of the stored file, and the stored file when opened again', async () => {
		const files = [makeVersion('text/plain'), makeFile(undefined, undefined, 'text/plain')]
		const sides = files.map((file) => show(file, files).wrapper)
		trackClosingSave(42, Promise.resolve(false))
		await settle()

		// A side that loaded would clear the other's error in the viewer
		expect(axios.get).not.toHaveBeenCalled()
		for (const side of sides) {
			expect(side.emitted('loaded')).toBeUndefined()
			expect(side.emitted('errored')).toEqual([[expect.any(Error)]])
		}

		const { wrapper: again } = show(files[1]!, files)
		await settle()
		expect(axios.get).toHaveBeenCalledOnce()
		expect(again.emitted('loaded')).toHaveLength(1)
	})
})
