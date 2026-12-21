/*!
 * SPDX-FileCopyrightText: 2025 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { ShallowRef } from 'vue'
import type { Connection } from '../types/Connection.ts'
import type { Document } from '../types/Document.ts'

import { getRequestToken } from '@nextcloud/auth'
import axios from '@nextcloud/axios'
import { generateUrl } from '@nextcloud/router'
import { unref } from 'vue'
import { SCHEMA_VERSION } from '../schemaVersion.ts'

export interface SaveData {
	version: number
	autosaveContent: string
	documentState: string
}

export interface SaveOptions {
	force: boolean
	manualSave: boolean
}

interface SaveResponse {
	data: { document: Document }
}

/**
 * Save document
 *
 * @param connection the active connection
 * @param data data save
 */
export function save(
	connection: ShallowRef<Connection> | Connection,
	data: SaveData & SaveOptions,
): Promise<SaveResponse> {
	const con = unref(connection)
	const pub = con.shareToken ? '/public' : ''
	const url = generateUrl(`apps/text${pub}/session/${con.documentId}/save`)

	return axios.post(url, {
		documentId: con.documentId,
		sessionId: con.sessionId,
		sessionToken: con.sessionToken,
		token: con.shareToken,
		baseVersionEtag: con.baseVersionEtag,
		schemaVersion: SCHEMA_VERSION,
		filePath: con.filePath,
		version: data.version,
		autosaveContent: data.autosaveContent,
		documentState: data.documentState,
		force: data.force,
		manualSave: data.manualSave,
	})
}

/**
 * Save document via `navigator.sendBeacon()`, which still works while the page unloads
 *
 * @param connection the active connection
 * @param data data to save
 * @param close the session once the changes are saved
 */
export function saveViaSendBeacon(
	connection: Connection,
	data: SaveData,
	close = false,
): boolean {
	const con = unref(connection)
	const pub = con.shareToken ? '/public' : ''
	const url = generateUrl(`apps/text${pub}/session/${con.documentId}/save`)

	const blob = new Blob(
		[
			JSON.stringify({
				documentId: con.documentId,
				sessionId: con.sessionId,
				sessionToken: con.sessionToken,
				token: con.shareToken,
				baseVersionEtag: con.baseVersionEtag,
				schemaVersion: SCHEMA_VERSION,
				filePath: con.filePath,
				version: data.version,
				autosaveContent: data.autosaveContent,
				documentState: data.documentState,
				force: false,
				manualSave: true,
				close,
				requesttoken: getRequestToken() ?? '',
			}),
		],
		{
			type: 'application/json',
		},
	)
	return navigator.sendBeacon(url, blob)
}
