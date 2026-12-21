/*!
 * SPDX-FileCopyrightText: 2025 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Connection } from '../types/Connection.ts'
import type { Document } from '../types/Document.ts'
import type { Lock } from '../types/Lock.ts'
import type { GuestSession, Session } from '../types/Session.ts'

import { getRequestToken } from '@nextcloud/auth'
import axios from '@nextcloud/axios'
import { generateUrl } from '@nextcloud/router'
import { SCHEMA_VERSION } from '../schemaVersion.ts'

export interface OpenContextParams {
	type: string
	id: number
	filePath: string // not send to the api but included in the connection
	baseVersionEtag?: string
}

export interface OpenShareParams {
	token: string
	fileId: number
	filePath: string
	baseVersionEtag?: string
	guestName?: string
}

export interface OpenData {
	document: Document
	session: Session
	readOnly: boolean
	content: string
	documentState?: string
	lock?: Lock | null
	canAttachFiles: boolean
}

/**
 * Open editing connection to a file when logged in
 *
 * @param params Parameters identifying the document
 */
export async function openContext(params: OpenContextParams): Promise<{ connection: Connection, data: OpenData }> {
	const { type, id, baseVersionEtag } = params
	const url = generateUrl(`/apps/text/session/${type}/${id}/create`)
	const response = await axios.put(url, { baseVersionEtag, schemaVersion: SCHEMA_VERSION })
	const { document, session } = response.data
	const connection = {
		documentId: document.id,
		sessionId: session.id,
		sessionToken: session.token,
		baseVersionEtag: document.baseVersionEtag,
		filePath: params.filePath,
	}
	return { connection, data: response.data }
}

/**
 * Open editing connection to the document
 *
 * @param params Parameters identifying the document
 */
export async function openShare(params: OpenShareParams): Promise<{ connection: Connection, data: OpenData }> {
	const url = generateUrl(`/apps/text/public/session/${params.fileId}/create`)
	const response = await axios.put(url, { ...params, schemaVersion: SCHEMA_VERSION })
	const { document, session } = response.data
	const connection = {
		documentId: document.id,
		sessionId: session.id,
		sessionToken: session.token,
		baseVersionEtag: document.baseVersionEtag,
		filePath: params.filePath,
		shareToken: params.token,
	}
	return { connection, data: response.data }
}

/**
 * Update the guest name
 *
 * @param guestName the name to use for the local user
 * @param connection connection to update the guest name for
 */
export async function update(
	guestName: string,
	connection: Connection,
): Promise<GuestSession> {
	if (!connection.shareToken) {
		throw new Error('Cannot set guest name without a share token!')
	}
	const id = connection.documentId
	const url = generateUrl(`/apps/text/public/session/${id}/session`)
	const response = await axios.post(url, {
		documentId: connection.documentId,
		sessionId: connection.sessionId,
		sessionToken: connection.sessionToken,
		token: connection.shareToken,
		guestName,
	})
	return response.data
}

/**
 * @param connection to close
 */
function closeUrl(connection: Connection) {
	const id = connection.documentId
	return connection.shareToken
		? generateUrl(`/apps/text/public/session/${id}/close`)
		: generateUrl(`/apps/text/session/${id}/close`)
}

/**
 * @param connection to close
 */
function closeData(connection: Connection) {
	return {
		documentId: connection.documentId,
		sessionId: connection.sessionId,
		sessionToken: connection.sessionToken,
		token: connection.shareToken,
	}
}

/**
 * Close the session
 *
 * @param connection to close
 */
export async function close(connection: Connection) {
	const response = await axios.post(closeUrl(connection), closeData(connection))
	return response.data
}

/**
 * Close the session via `navigator.sendBeacon()`, which still works while the page unloads
 *
 * @param connection to close
 * @return whether the browser queued the request
 */
export function closeViaSendBeacon(connection: Connection): boolean {
	const blob = new Blob(
		[JSON.stringify({ ...closeData(connection), requesttoken: getRequestToken() ?? '' })],
		{ type: 'application/json' },
	)
	return navigator.sendBeacon(closeUrl(connection), blob)
}
