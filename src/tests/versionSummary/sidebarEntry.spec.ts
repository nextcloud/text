/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { INode } from '@nextcloud/files'

import axios from '@nextcloud/axios'
import { isPublicShare } from '@nextcloud/sharing/public'
import { describe, expect, it, vi } from 'vitest'
import { useFileVersions } from '../../comparison/versions.ts'
import { canSummarize } from '../../versionSummary/sidebarEntry.ts'
import { recentChangesBase, summarizeRecentChanges } from '../../versionSummary/summarizeRecentChanges.ts'

vi.mock('@nextcloud/files', async () => await vi.importActual('@nextcloud/files'))
const viewer = vi.hoisted(() => Object.assign(new EventTarget(), { compare: vi.fn(async () => {}) }))
vi.mock('@nextcloud/viewer', () => ({ getViewer: () => viewer }))
vi.mock('@nextcloud/auth', async (importOriginal) => ({ ...await importOriginal<object>(), getCurrentUser: () => ({ uid: 'user1' }) }))
vi.mock('@nextcloud/sharing/public', () => ({ isPublicShare: vi.fn(() => false) }))

const version = (id: string, mtime: number) => ({ id, mtime, size: 10, label: '', author: null })
const node = (fields: Record<string, unknown> = {}) => ({ type: 'file', mime: 'text/markdown', permissions: 1, attributes: {}, fileid: 7, source: 'https://cloud.example/remote.php/dav/files/user1/plan.md', ...fields }) as unknown as INode
const now = 100_000

describe('summarizing the recent changes from the Files sidebar', () => {
	it.each([
		['the newest version at least an hour older', [version('current', now), version('a', now - 600), version('b', now - 3600), version('c', now - 9000)], 'b'],
		['the oldest version of a young file', [version('current', now), version('a', now - 600), version('b', now - 1200)], 'b'],
		// Restoring sets the current file's time to the restored version's; the replaced content is the newest version
		['the latest change after a restore', [version('current', now - 90_000), version('a', now), version('b', now - 3600)], 'b'],
		['nothing without older versions', [version('current', now)], undefined],
	])('starts at %s', (_, versions, id) => {
		expect(recentChangesBase(versions)?.id).toBe(id)
	})

	it.each([
		['a readable Markdown file', {}, true],
		['Markdown under its other type', { mime: 'text/x-web-markdown' }, true],
		// The server checks downloads again
		['share attributes it cannot read', { attributes: { 'share-attributes': '{not json' } }, true],
		['another type', { mime: 'text/plain' }, false],
		['a folder', { type: 'folder' }, false],
		['an unreadable file', { permissions: 0 }, false],
		['an encrypted file', { attributes: { 'is-encrypted': 1 } }, false],
		['an end-to-end encrypted file', { attributes: { 'e2ee-is-encrypted': 1 } }, false],
		['a share without downloads', { attributes: { 'share-attributes': JSON.stringify([{ scope: 'permissions', key: 'download', value: false }]) } }, false],
		['a link share hiding downloads', { attributes: { 'hide-download': true } }, false],
	])('is offered for %s: %s', (_, fields, offered) => {
		expect(canSummarize({ node: node(fields) } as never)).toBe(offered)
	})

	it('is not offered on a public share', () => {
		vi.mocked(isPublicShare).mockReturnValueOnce(true)
		expect(canSummarize({ node: node() } as never)).toBe(false)
	})

	it('lists the versions once, for the pickers of the comparison it opens too', async () => {
		const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: { ocs: { data: { path: '/plan.md', versionsAvailable: true, versions: [version('current', now), version('a', now - 7200)] } } } })

		await summarizeRecentChanges(node())
		await useFileVersions(7).load()

		expect(get).toHaveBeenCalledOnce()
		expect(viewer.compare).toHaveBeenCalledOnce()
	})
})
