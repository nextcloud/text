/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { digest } from 'lib0/hash/sha256'
import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { decodeText, loadText } from '../../comparison/decode.ts'

vi.mock('lib0/hash/sha256', async (importOriginal) => {
	const original = await importOriginal<{ digest: (data: Uint8Array) => Uint8Array }>()
	return { ...original, digest: vi.fn(original.digest) }
})

const bytes = (...values: number[]) => new Uint8Array(values)
const utf8 = (text: string) => new TextEncoder().encode(text)

describe('decode', () => {
	it('lets a byte order mark win over the charset, and falls back to UTF-8 on an unknown one', () => {
		expect(decodeText(bytes(0xFF, 0xFE, 0x23, 0x00, 0x20, 0x00, 0x41, 0x00), 'text/markdown;charset=UTF-8')).toBe('# A')
		expect(decodeText(utf8('é'), 'text/plain; charset=nonsense')).toBe('é')
	})

	it('fingerprints the bytes as the server does, only once a summary asks', () => {
		vi.mocked(digest).mockClear()
		const content = utf8('﻿# Plan\n')
		const loaded = loadText(content.buffer, { 'last-modified': 'Mon, 07 Aug 2023 15:01:41 GMT' })
		expect(loaded).toMatchObject({ text: '# Plan\n', size: 10, modified: 1691420501 })
		expect(digest).not.toHaveBeenCalled()

		expect(loaded.sha256).toBe(createHash('sha256').update(content).digest('hex'))
		expect(loaded.sha256).toBe(loaded.sha256)
		expect(digest).toHaveBeenCalledOnce()
	})

	it('knows when the bytes are not UTF-8', () => {
		expect(loadText(utf8('# Café').buffer).utf8).toBe(true)
		expect(loadText(bytes(0x63, 0x61, 0x66, 0xE9).buffer).utf8).toBe(false)
		expect(loadText(bytes(0xFF, 0xFE, 0x23, 0x00).buffer).utf8).toBe(false)
	})
})
