/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { IFile } from '@nextcloud/files'

import axios from '@nextcloud/axios'
import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { createComparisonSession } from '../../comparison/session.ts'
import { useSharedComparison } from '../../comparison/sharedComparison.ts'
import { trackClosingSave } from '../../helpers/closingSaves.ts'

vi.mock('../../comparison/session.ts', () => ({
	createComparisonSession: vi.fn((before: string, after: string) => ({ before, after, destroy: vi.fn() })),
}))
vi.mock('@nextcloud/viewer', () => ({ getViewer: () => new EventTarget() }))
vi.mock('@nextcloud/auth', async (importOriginal) => ({ ...await importOriginal<object>(), getCurrentUser: () => ({ uid: 'alice' }) }))
vi.mock('@nextcloud/sharing/public', () => ({ isPublicShare: () => false }))

const base = { source: 'https://cloud.example/v/1', encodedSource: 'https://cloud.example/v/1', path: '/plan.md' } as unknown as IFile
const file = { source: 'https://cloud.example/f/plan.md', encodedSource: 'https://cloud.example/f/plan.md', path: '/plan.md' } as unknown as IFile

// A file as the server sends it
const bytes = (text: string) => new TextEncoder().encode(text).buffer

// Let a load that just started fetch both files and compare them
async function settle() {
	await new Promise((resolve) => setTimeout(resolve))
	await flushPromises()
}

afterEach(() => {
	vi.restoreAllMocks()
	// Also when a test failed before undoing them
	vi.useRealTimers()
})

describe('useSharedComparison', () => {
	it('shows only the latest of overlapping reloads', async () => {
		let late!: (data: string) => void
		const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: bytes('newest'), headers: {} })
		const reloaded = { ...file, source: 'https://cloud.example/f/reloaded.md' } as unknown as IFile
		const scope = effectScope()
		const comparison = scope.run(() => useSharedComparison(base, reloaded))!
		await settle()

		// The first reload still fetches the newer file when the second one ends
		get.mockResolvedValueOnce({ data: bytes('old'), headers: {} }).mockReturnValueOnce(new Promise((resolve) => {
			late = (data) => resolve({ data: bytes(data), headers: {} })
		}) as never)
		comparison.reload()
		await settle()
		comparison.reload()
		await settle()
		late('stale')
		await flushPromises()

		expect(comparison.texts.value?.after.text).toBe('newest')
		scope.stop()
	})

	it('loads the file again only once the viewer shows a newer state than the one it loaded', async () => {
		// The editor the comparison replaces saved the file, so the viewer shows it at its new etag
		const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: bytes('text'), headers: { etag: '"after-save"' } })
		const current = (etag: string) => ({ ...file, fileid: 13, attributes: { etag } }) as unknown as IFile
		const scope = effectScope()
		scope.run(() => useSharedComparison(base, current('"before-save"')))
		await settle()
		scope.run(() => useSharedComparison(base, current('after-save')))
		await settle()
		expect(get).toHaveBeenCalledTimes(2)

		// Restoring a version from the sidebar swaps in the file at its new etag
		scope.run(() => useSharedComparison(base, current('after-restore')))
		await settle()
		expect(get).toHaveBeenCalledTimes(4)
		scope.stop()
	})

	it('loads the newer file once every editor closing on it has saved it', async () => {
		const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: bytes('saved'), headers: {} })
		const source = 'https://cloud.example/remote.php/dav/files/alice/Notes/edited.md'
		const edited = { ...file, source, encodedSource: source, path: '/Notes/edited.md', fileid: 7 } as unknown as IFile
		const version = 'https://cloud.example/remote.php/dav/versions/alice/versions/7/100'
		const older = { source: version, encodedSource: version, path: '/100', fileid: 7 } as unknown as IFile
		let saved!: () => void
		const scope = effectScope()
		scope.run(() => useSharedComparison(older, edited))
		// The viewer closes the editors after the comparison started: one still saves, another closes without changes
		trackClosingSave(7, new Promise<boolean>((resolve) => {
			saved = () => resolve(true)
		}))
		trackClosingSave(7, Promise.resolve(true))
		await settle()
		expect(get).not.toHaveBeenCalled()

		saved()
		await settle()
		// Files come without caching rules: a stale copy would not show the save
		expect(get).toHaveBeenCalledWith(source, expect.objectContaining({ headers: { 'Cache-Control': 'no-cache' } }))
		// Links and images resolve from the current file's folder, without asking for its versions
		expect(get).toHaveBeenCalledTimes(2)
		expect(createComparisonSession).toHaveBeenLastCalledWith('saved', 'saved', { filePath: '/Notes/edited.md' })
		scope.stop()
	})

	it.each([
		['could not save', 9, () => Promise.reject(new Error('Request failed with status code 500'))],
		// A save the server refused, as after a conflict or a lost write permission
		['saved nothing to the file', 10, () => Promise.resolve(false)],
	])('shows its error when the editor it replaces %s, and loads the file as the server has it when opened again', async (_, fileid, closing) => {
		const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: bytes('server'), headers: {} })
		const edited = { ...file, source: `https://cloud.example/f/${fileid}.md`, encodedSource: `https://cloud.example/f/${fileid}.md`, fileid } as unknown as IFile
		trackClosingSave(fileid, closing())
		const scope = effectScope()
		const failed = scope.run(() => useSharedComparison(base, edited))!
		await settle()
		expect(failed.error.value).toBe(true)
		expect(get).not.toHaveBeenCalled()

		const other = { ...base, source: 'https://cloud.example/v/2', encodedSource: 'https://cloud.example/v/2' } as unknown as IFile
		const again = scope.run(() => useSharedComparison(other, edited))!
		await settle()
		expect(again.error.value).toBe(false)
		expect(get).toHaveBeenCalledTimes(2)
		scope.stop()
	})

	it('compares two old versions with links from the file\'s folder, without waiting for a save of the current file', async () => {
		const version = (revision: number) => {
			const source = `https://cloud.example/remote.php/dav/versions/alice/versions/12/${revision}`
			// An old version's node only knows its revision
			return { source, encodedSource: source, path: `/${revision}`, fileid: 12 } as unknown as IFile
		}
		// The editor of the current file is still saving, and never ends
		trackClosingSave(12, new Promise<boolean>(() => {}))
		vi.spyOn(axios, 'get').mockImplementation(async (url: string) => url.includes('/ocs/v2.php/apps/text/versions/12')
			? { data: { ocs: { data: { path: '/Notes/plan.md', versions: [], versionsAvailable: true } } } }
			: { data: bytes(url.endsWith('/100') ? 'older' : 'newer'), headers: {} })
		const scope = effectScope()
		const comparison = scope.run(() => useSharedComparison(version(100), version(200)))!
		await settle()

		expect(comparison.error.value).toBe(false)
		expect(createComparisonSession).toHaveBeenLastCalledWith('older', 'newer', { filePath: '/Notes/plan.md' })
		scope.stop()
	})

	it('shows its error when the editor it replaces does not save in time', async () => {
		vi.useFakeTimers()
		const get = vi.spyOn(axios, 'get')
		const edited = { ...file, source: 'https://cloud.example/f/stuck.md', encodedSource: 'https://cloud.example/f/stuck.md', fileid: 8 } as unknown as IFile
		const scope = effectScope()
		const comparison = scope.run(() => useSharedComparison(base, edited))!
		trackClosingSave(8, new Promise<boolean>(() => {}))

		await vi.advanceTimersByTimeAsync(15_000)

		expect(comparison.error.value).toBe(true)
		expect(get).not.toHaveBeenCalled()
		scope.stop()
	})
})
