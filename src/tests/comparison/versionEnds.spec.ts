/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { IFile } from '@nextcloud/files'

import { getCurrentUser } from '@nextcloud/auth'
import { isPublicShare } from '@nextcloud/sharing/public'
import { describe, expect, it, vi } from 'vitest'
import { comparedEnds, comparedPair, endOf, formatDate, formatDates, isOlder } from '../../comparison/versionEnds.ts'

vi.mock('@nextcloud/sharing/public', () => ({ isPublicShare: vi.fn(() => false) }))
vi.mock('@nextcloud/auth', async (importOriginal) => ({ ...await importOriginal<object>(), getCurrentUser: vi.fn(() => ({ uid: 'alice' })) }))

// A node of the viewer, with only what the ends are read from
function node(path: string, fileid = 7): IFile {
	return { source: 'https://cloud.example' + path, fileid } as unknown as IFile
}

// As Files builds them (apps/files_versions/src/utils/versions.ts) and as
// Collectives does (src/util/viewer.ts): the same endpoints
const version = node('/remote.php/dav/versions/alice/versions/7/1691420501')
const current = node('/remote.php/dav/files/alice/Notes/plan.md')

describe('versionEnds', () => {
	it.each([
		['a version', version, { fileId: 7, id: '1691420501' }],
		['the current file', current, { fileId: 7, id: 'current' }],
		['a file in the trash bin', node('/remote.php/dav/trashbin/alice/trash/plan.md.d1691420501'), undefined],
		['a source that is no URL', { source: 'not a url' } as unknown as IFile, undefined],
	])('reads which end %s is', (_, end, expected) => {
		expect(endOf(end)).toEqual(expected)
	})

	it.each([
		['two versions of one file, older first', version, current, {}, { fileId: 7, from: '1691420501', to: 'current' }],
		['nothing for versions of two files', version, node('/remote.php/dav/files/alice/other.md', 8), {}, undefined],
		['nothing for the same end twice', current, current, {}, undefined],
		['nothing on a public share', version, current, { publicShare: true }, undefined],
		['nothing without a user', version, current, { signedOut: true }, undefined],
	])('compares %s', (_, base, file, { publicShare = false, signedOut = false }: { publicShare?: boolean, signedOut?: boolean }, expected) => {
		vi.mocked(isPublicShare).mockReturnValueOnce(publicShare)
		if (signedOut) {
			vi.mocked(getCurrentUser).mockReturnValueOnce(null)
		}
		expect(comparedEnds(base, file)).toEqual(expected)
	})

	it('dates the current file as the server sent its text, at either end, and a version by its node', () => {
		const at = (seconds: number, end: IFile) => ({ ...end, mtime: new Date(seconds * 1000) }) as IFile
		const older = at(1691420501, version)
		const newer = at(1691430000, current)

		expect(comparedPair(older, newer)?.saved).toEqual({ from: 1691420501, to: 1691430000 })
		expect(comparedPair(older, newer, { before: { modified: 1 }, after: { modified: 1691439999 } })?.saved).toEqual({ from: 1691420501, to: 1691439999 })
		// Collectives compares the current file as the older end after a restore
		expect(comparedPair(newer, older, { before: { modified: 1691439999 }, after: { modified: 1 } })?.saved).toEqual({ from: 1691439999, to: 1691420501 })
	})

	it.each([
		// The current file is newer than every version, also when a restore set an older time
		[{ id: '300', mtime: 300 }, { id: 'current', mtime: 200 }, true],
		[{ id: 'current', mtime: 200 }, { id: '300', mtime: 300 }, false],
		[{ id: '100', mtime: 100 }, { id: '300', mtime: 300 }, true],
		[{ id: '300', mtime: 300 }, { id: '100', mtime: 100 }, false],
		[{ id: '100', mtime: 100 }, { id: '100', mtime: 100 }, false],
	])('orders %o before %o: %s', (end, other, older) => {
		expect(isOlder(end, other)).toBe(older)
	})

	it('shows seconds only where another date falls in the same minute', () => {
		const at = (minute: number, second: number) => new Date(2026, 2, 4, 9, minute, second).getTime() / 1000
		const [first, second, alone] = formatDates([at(7, 10), at(7, 30), at(9, 30)])

		expect(first).toContain(':10')
		expect(second).toContain(':30')
		expect(alone).toBe(formatDate(at(9, 30)))
	})
})
