/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { describe, expect, it, vi } from 'vitest'
import CollaborativeEditor from '../../components/CollaborativeEditor.vue'
import { closingSaveOf } from '../../helpers/closingSaves.ts'

const saveWhenDirty = (CollaborativeEditor as { methods: { saveWhenDirty: (this: object) => Promise<boolean> } }).methods.saveWhenDirty

function editor(dirty: boolean, saved: boolean | undefined, conflict = false) {
	return { dirty, hasOutdatedDocument: false, hasSyncCollision: conflict, save: async () => saved }
}

describe('CollaborativeEditor saveWhenDirty', () => {
	it.each([
		['there is nothing to save', editor(false, undefined), true],
		['the save went through', editor(true, true), true],
		// SaveService resolves without a result after a 403 or a 409
		['the server refused the save', editor(true, undefined), false],
		['a conflict keeps it from saving', editor(true, true, true), false],
		['the server deferred the save', editor(true, false), false],
	])('says whether the file holds the content when %s', async (_, state, holds) => {
		expect(await saveWhenDirty.call(state)).toBe(holds)
	})
})

describe('CollaborativeEditor closing', () => {
	const beforeUnmount = (CollaborativeEditor as { beforeUnmount: (this: object) => Promise<void> }).beforeUnmount

	it('saves only after it checked whether the file moved, and lets a comparison opened meanwhile wait for that save', async () => {
		let checked!: () => void
		let saved!: (saved: boolean) => void
		const fileDeletedCheck = new Promise<void>((resolve) => {
			checked = resolve
		})
		const saving = new Promise<boolean>((resolve) => {
			saved = resolve
		})
		const save = vi.fn(() => saving)
		const unmounted = beforeUnmount.call({ richWorkspace: true, context: { type: 'file', id: 31 }, fileDeletedCheck, saveWhenDirty: save, close: async () => {} })
		let compared = false
		const comparison = closingSaveOf(31).then(() => {
			compared = true
		})
		// The check ends after the comparison looked for the save
		await new Promise((resolve) => setTimeout(resolve, 10))
		expect(save).not.toHaveBeenCalled()
		checked()
		await new Promise((resolve) => setTimeout(resolve))
		expect(compared).toBe(false)

		saved(true)
		await Promise.all([comparison, unmounted])
		expect(compared).toBe(true)
	})
})
