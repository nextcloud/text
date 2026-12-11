/**
 * SPDX-FileCopyrightText: 2025 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { ShallowRef } from 'vue'
import type { SaveData } from '../apis/save.ts'
import type { Connection } from '../types/Connection.ts'
import type { Document } from '../types/Document.ts'
import type { SessionTransport } from './SessionTransport.ts'

import { showError } from '@nextcloud/dialogs'
import debounce from 'debounce'
import mitt from 'mitt'
import { saveViaSendBeacon } from '../apis/save.ts'
import { logger } from '../helpers/logger.js'
import { ERROR_TYPE } from '../types/ErrorType.ts'
import { browserSessionTransport } from './SessionTransport.ts'

// Time constants in seconds:
// Only autosave after 1 second typing breaks
const AUTOSAVE_DEBOUNCE = 1
// Server only accepts auutosaves every 10 seconds
const SERVER_AUTOSAVE_INTERVAL = 10

type ErrorType = (typeof ERROR_TYPE)[keyof typeof ERROR_TYPE]

export declare type EventTypes = {
	/* error */
	error: { type: ErrorType, data?: object }

	/* Emitted after successful save */
	save: { document: Document }
}

class SaveService {
	bus = mitt<EventTypes>()
	connection: ShallowRef<Connection | undefined>
	lastSaveAttempt = 0
	pendingAutosave = 0
	getSaveData
	pushChanges
	autosave
	clear
	readonly transport: SessionTransport

	constructor({
		connection,
		getSaveData,
		pushChanges = async () => {},
		transport = browserSessionTransport,
	}: {
		connection: ShallowRef<Connection | undefined>
		getSaveData: () => SaveData
		pushChanges?: () => Promise<void>
		transport?: SessionTransport
	}) {
		this.transport = transport
		this.connection = connection
		this.getSaveData = getSaveData
		this.pushChanges = pushChanges
		this.autosave = debounce(this._autosave.bind(this), AUTOSAVE_DEBOUNCE * 1000)
		this.clear = this.clearAutosave.bind(this)
	}

	/**
	 * Save the current state
	 *
	 * @param options for saving
	 * @param options.force force save for handling conflicts
	 * @param options.manualSave user initiated the saving - not autosave
	 * @return true on success, false if autosave was throttled by the server
	 */
	async save({ force = false, manualSave = true } = {}) {
		logger.debug('[SaveService] saving', { force, manualSave })
		// Save the version that includes the local changes
		await this.pushChanges()
		// Pushing may have invalidated the session
		if (!this.connection.value) {
			logger.warn('Could not save due to missing connection')
			return
		}
		const data = this.getSaveData()
		try {
			this.lastSaveAttempt = Date.now()
			const response = await this.transport.save(this.connection.value, {
				...data,
				force,
				manualSave,
			})
			const saved = response.data.document.lastSavedVersion >= data.version
			// Before emitting, so listeners can schedule an autosave for newer changes
			if (saved) {
				this.clearAutosave()
			}
			// update the document - even if the save was throttled
			this.bus.emit('save', response.data)
			if (!saved) {
				logger.debug('[SaveService] Server throttled save request.', { response })
				return false
			}
			logger.debug('[SaveService] saved', { response })
			return true
		} catch (e) {
			logger.error('Failed to save document.', { error: e })
			const response = (
				e as { response?: { status?: number, data?: { error?: string, outsideChange?: string } } }
			).response
			if (response?.status === 403) {
				// Document is now read-only; permissionChange from sync will update the UI
				return
			}
			if (response?.status === 409) {
				this.bus.emit('error', {
					type: ERROR_TYPE.SAVE_COLLISION,
					data: { outsideChange: response.data?.outsideChange },
				})
				return
			}
			if (response?.status === 412) {
				this.bus.emit('error', {
					type: ERROR_TYPE.LOAD_ERROR,
					data: response,
				})
				if (response.data?.error) {
					showError(response.data.error)
				}
			}
			throw e
		}
	}

	/**
	 * Save while the page unloads
	 *
	 * @param options for saving
	 * @param options.close the session once the changes are saved
	 * @return whether the browser queued the request
	 */
	saveViaSendBeacon({ close = false } = {}): boolean {
		if (this.transport !== browserSessionTransport) {
			return false
		}
		if (!this.connection.value) {
			return false
		}
		const success = saveViaSendBeacon(this.connection.value, this.getSaveData(), close)
		if (success) {
			logger.debug('[SaveService] saved using sendBeacon')
		}
		return success
	}

	forceSave() {
		return this.save({ force: true })
	}

	_autosave() {
		const now = Date.now()
		const nextSaveAttempt = this.lastSaveAttempt + SERVER_AUTOSAVE_INTERVAL * 1000
		// Server won't accept autosaves yet
		if (now < nextSaveAttempt) {
			if (!this.pendingAutosave) {
				const wait = nextSaveAttempt - now
				logger.debug(`Just saved, will try again in ${Math.ceil(wait / 1000)} seconds.`)
				this.pendingAutosave = window.setTimeout(() => {
					// Reset so a failing save can schedule the next attempt
					this.pendingAutosave = 0
					this.autosave()
				}, wait)
			}
			return
		}
		logger.debug('Autosaving')
		this.save({ manualSave: false })
			.then((saved) => {
				// server did not save due to throttling
				if (saved === false) {
					this.autosave()
				}
			})
			.catch((error) => {
				logger.error('Failed to autosave document.', { error })
				this.autosave()
			})
	}

	clearAutosave() {
		this.autosave.clear()
		if (this.pendingAutosave) {
			window.clearTimeout(this.pendingAutosave)
			this.pendingAutosave = 0
		}
	}
}

export { SaveService }
