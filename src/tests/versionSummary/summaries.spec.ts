/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { EffectScope } from 'vue'

import axios from '@nextcloud/axios'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { invalidateFileVersions, useFileVersions } from '../../comparison/versions.ts'
import { useVersionSummary } from '../../versionSummary/summaries.ts'

const viewer = vi.hoisted(() => new EventTarget())
const loadVersions = vi.hoisted(() => vi.fn())
vi.mock('@nextcloud/viewer', () => ({ getViewer: () => viewer }))
vi.mock('../../comparison/versions.ts', () => ({ invalidateFileVersions: vi.fn(), useFileVersions: vi.fn(() => ({ load: loadVersions })) }))

const ends = { fileId: 7, from: '1000', to: 'current' }
const texts = { fromHash: 'a'.repeat(64), toHash: 'b'.repeat(64), utf8: true, size: 100 }
const available = { available: true, reason: null, retryAfter: null }

function answer(fields: Record<string, unknown> = {}, headers = {}) {
	return { headers, data: { ocs: { data: { state: 'absent', summary: null, error: null, queuePosition: null, generation: available, ...fields } } } }
}

function refusal(status?: number, error?: string, retryAfter: number | null = null) {
	const response = status && { status, headers: {}, data: { ocs: { data: error ? { error, retryAfter } : [] } } }
	return Object.assign(new Error('refused'), { isAxiosError: true, response })
}

let get: ReturnType<typeof vi.spyOn>
let post: ReturnType<typeof vi.spyOn>
const scopes: EffectScope[] = []
const hidden = vi.spyOn(document, 'hidden', 'get')

// Shows the summary of the pair in one more element, as the comparison does
function show(pairTexts = texts, pairEnds = ends) {
	const scope = effectScope()
	scopes.push(scope)
	return scope.run(() => useVersionSummary(pairEnds, pairTexts))!
}

beforeEach(() => {
	vi.useFakeTimers()
	hidden.mockReturnValue(false)
	get = vi.spyOn(axios, 'get').mockResolvedValue(answer())
	post = vi.spyOn(axios, 'post').mockResolvedValue(answer({ state: 'queued', queuePosition: 1 }))
})

afterEach(() => {
	scopes.splice(0).forEach((scope) => scope.stop())
	viewer.dispatchEvent(new CustomEvent('close'))
	vi.clearAllMocks()
	vi.useRealTimers()
})

describe('useVersionSummary', () => {
	it('looks up once for every element showing the pair, and not for texts it cannot take', async () => {
		const first = show()
		expect(show()).toBe(first)
		const latin1 = show({ ...texts, toHash: 'c'.repeat(64), utf8: false })
		const long = show({ ...texts, toHash: 'd'.repeat(64), size: 2_000_001 })
		await flushPromises()

		expect(get).toHaveBeenCalledOnce()
		expect(get.mock.calls[0]).toEqual([expect.stringContaining('/ocs/v2.php/apps/text/version-summaries/7'), { params: { fromHash: texts.fromHash, toHash: texts.toHash }, timeout: 30_000 }])
		expect(first.view.value).toEqual({ kind: 'ready' })
		expect(latin1.view.value).toEqual({ kind: 'unavailable', text: 'Summaries are only available for files saved as UTF-8.' })
		expect(long.view.value).toEqual({ kind: 'unavailable', text: 'These versions are too long to summarize.' })
	})

	it('starts on request, and polls ever more slowly until done, never while the page is hidden', async () => {
		const summary = show()
		await flushPromises()
		await summary.generate()
		expect(post).toHaveBeenCalledWith(expect.any(String), { from: '1000', to: 'current', fromHash: texts.fromHash, toHash: texts.toHash }, { timeout: 30_000 })
		expect(summary.view.value).toEqual({ kind: 'waiting', position: 1 })

		get.mockResolvedValue(answer({ state: 'running' }))
		await vi.advanceTimersByTimeAsync(2000)
		expect(get).toHaveBeenCalledTimes(2)
		await vi.advanceTimersByTimeAsync(2000)
		expect(get).toHaveBeenCalledTimes(2)
		hidden.mockReturnValue(true)
		await vi.advanceTimersByTimeAsync(60_000)
		expect(get).toHaveBeenCalledTimes(2)

		get.mockResolvedValue(answer({ state: 'done', summary: 'The pilot runs longer.' }))
		hidden.mockReturnValue(false)
		document.dispatchEvent(new Event('visibilitychange'))
		await flushPromises()
		expect(summary.view.value).toEqual({ kind: 'done', summary: 'The pilot runs longer.' })
		// The pickers name the versions summarized
		expect(useFileVersions).toHaveBeenCalledWith(7)
		expect(loadVersions).toHaveBeenCalled()
		await vi.advanceTimersByTimeAsync(60_000)
		expect(get).toHaveBeenCalledTimes(3)
	})

	it.each([
		[refusal(404, 'version_missing')],
		[refusal(409, 'texts_changed')],
	])('starts afresh for other versions with the same texts, after a refusal of these', async (refused) => {
		post.mockRejectedValueOnce(refused)
		const refusedPair = show()
		await flushPromises()
		await refusedPair.generate()
		expect(refusedPair.view.value).toMatchObject({ kind: 'problem' })

		const other = show(texts, { ...ends, from: '900' })
		await flushPromises()
		expect(other.view.value).toEqual({ kind: 'ready' })
		await other.generate()
		expect(post).toHaveBeenLastCalledWith(expect.any(String), { from: '900', to: 'current', fromHash: texts.fromHash, toHash: texts.toHash }, { timeout: 30_000 })
		expect(other.view.value).toEqual({ kind: 'waiting', position: 1 })
	})

	it('drops answers to older requests, and all answers once the viewer closed', async () => {
		let settle!: (value: unknown) => void
		get.mockReturnValueOnce(new Promise((resolve) => {
			settle = resolve
		}))
		const summary = show()
		await summary.generate()
		settle(answer({ state: 'done', summary: 'Old' }))
		await flushPromises()
		expect(summary.view.value).toEqual({ kind: 'waiting', position: 1 })

		viewer.dispatchEvent(new CustomEvent('close'))
		await vi.advanceTimersByTimeAsync(60_000)
		expect(get).toHaveBeenCalledOnce()
	})

	it.each([
		[refusal(409, 'texts_changed'), { kind: 'problem', text: 'This file changed after you opened the comparison.', next: 'reload' }, 0],
		[refusal(404, 'version_missing'), { kind: 'problem', text: 'One of these versions no longer exists. Choose another version.' }, 1],
		[refusal(404, 'disabled'), { kind: 'problem', text: 'Summaries were turned off by your administrator.' }, 0],
		[refusal(503, 'no_provider'), { kind: 'unavailable', text: 'Summaries are not available: no AI provider is set up. Ask your administrator.' }, 0],
		[refusal(429, 'user_cap', 1_000_600), { kind: 'unavailable', text: expect.stringMatching(/^You have reached your limit of summaries for this hour\. Try again after \S/) }, 0],
		[refusal(429), { kind: 'unavailable', text: expect.stringMatching(/^You asked for several summaries in a short time\. Try again after \S/) }, 0],
		[refusal(503, 'busy'), { kind: 'problem', text: 'No answer from the server.', next: 'retry' }, 0],
		[refusal(), { kind: 'problem', text: 'No answer from the server.', next: 'retry' }, 0],
	])('says what a refused start means (%#)', async (error, view, invalidations) => {
		const summary = show()
		await flushPromises()
		post.mockRejectedValueOnce(error)

		await summary.generate()

		expect(summary.view.value).toEqual(view)
		// The pickers list the versions there are now
		expect(invalidateFileVersions).toHaveBeenCalledTimes(invalidations)
	})

	it('sends a start again that got no answer', async () => {
		const summary = show()
		await flushPromises()
		post.mockRejectedValueOnce(refusal())
		await summary.generate()

		await summary.retry()

		expect(post).toHaveBeenCalledTimes(2)
		expect(summary.view.value).toEqual({ kind: 'waiting', position: 1 })
	})

	it.each(['disabled', 'not_found'])('shows nothing where the opening lookup is refused (%s)', async (reason) => {
		get.mockRejectedValueOnce(refusal(404, reason))
		const summary = show()
		await flushPromises()

		expect(summary.view.value).toEqual({ kind: 'none' })
	})

	it('keeps polling a summary under way through a lost connection', async () => {
		get.mockResolvedValueOnce(answer({ state: 'queued', queuePosition: 2 }))
		const summary = show()
		await flushPromises()

		get.mockRejectedValueOnce(refusal(502))
		await vi.advanceTimersByTimeAsync(2000)
		expect(summary.view.value).toEqual({ kind: 'waiting', position: 2 })

		get.mockResolvedValueOnce(answer({ state: 'done', summary: 'Done' }))
		await vi.advanceTimersByTimeAsync(3000)
		expect(summary.view.value).toEqual({ kind: 'done', summary: 'Done' })
	})

	it('looks again once a limit ends, by the server\'s clock', async () => {
		vi.setSystemTime(1_000_000_000)
		// The server is 5 minutes behind; its limit ends in 10 minutes
		const serverNow = 1_000_000 - 300
		const capped = { available: false, reason: 'instance_cap', retryAfter: serverNow + 600 }
		get.mockResolvedValueOnce(answer({ generation: capped }, { date: new Date(serverNow * 1000).toUTCString() }))
		const summary = show()
		await flushPromises()
		expect(summary.view.value).toEqual({ kind: 'unavailable', text: expect.stringContaining('This Nextcloud has reached its limit') })

		await vi.advanceTimersByTimeAsync(590_000)
		expect(get).toHaveBeenCalledOnce()
		await vi.advanceTimersByTimeAsync(20_000)
		expect(get).toHaveBeenCalledTimes(2)
		expect(summary.view.value).toEqual({ kind: 'ready' })
	})
})
