/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { MockInstance } from 'vitest'

import axios from '@nextcloud/axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { invalidateFileVersions, useFileVersions } from '../../comparison/versions.ts'

const viewer = vi.hoisted(() => new EventTarget())
vi.mock('@nextcloud/viewer', () => ({ getViewer: () => viewer }))

const versions = [
	{ id: 'current', mtime: 1691430000, size: 30, label: '', author: null },
	{ id: '1691420501', mtime: 1691420501, size: 10, label: '', author: null },
]
const response = (list = versions) => ({ data: { ocs: { data: { fileId: 7, path: '/Notes/plan.md', versions: list } } } })

// An answer the test gives later
function deferred() {
	let settle!: (value: unknown) => void
	let fail!: (error: Error) => void
	const promise = new Promise((resolve, reject) => {
		settle = resolve
		fail = reject
	})
	return { promise, settle, fail }
}

let get: MockInstance<typeof axios.get>

beforeEach(() => {
	get = vi.spyOn(axios, 'get').mockResolvedValue(response())
})

afterEach(() => {
	vi.restoreAllMocks()
	viewer.dispatchEvent(new CustomEvent('close'))
})

describe('useFileVersions', () => {
	it('asks once per file, also while a fetch is on its way, until the viewer closes', async () => {
		const answer = deferred()
		get.mockReturnValueOnce(answer.promise as never)
		const fileVersions = useFileVersions(7)
		fileVersions.load()
		const waiting = useFileVersions(7).load().then(() => fileVersions.path.value)
		answer.settle(response())

		expect(await waiting).toBe('/Notes/plan.md')
		await useFileVersions(7).load()
		expect(get).toHaveBeenCalledTimes(1)
		expect(fileVersions.versions.value).toEqual(versions)

		viewer.dispatchEvent(new CustomEvent('close'))
		await useFileVersions(7).load()
		expect(get).toHaveBeenCalledTimes(2)
	})

	it.each([
		['brings', (stale: ReturnType<typeof deferred>) => stale.settle(response())],
		['fails', (stale: ReturnType<typeof deferred>) => stale.fail(new Error('stale'))],
	])('drops what a fetch on its way when the versions were invalidated %s', async (_, end) => {
		const stale = deferred()
		get.mockReturnValueOnce(stale.promise as never).mockResolvedValueOnce(response(versions.slice(0, 1)))
		const fileVersions = useFileVersions(7)
		const loading = fileVersions.load()

		invalidateFileVersions(7)
		await fileVersions.load()
		end(stale)
		await loading

		expect(fileVersions.versions.value).toHaveLength(1)
		expect(fileVersions.failed.value).toBe(false)
	})
})
