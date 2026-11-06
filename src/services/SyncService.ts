/**
 * SPDX-FileCopyrightText: 2019 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { ShallowRef } from 'vue'
import type { OpenData } from '../apis/connect.ts'
import type { Connection } from '../types/Connection.ts'
import type { Document } from '../types/Document.ts'
import type { ErrorType } from '../types/ErrorType.ts'
import type { Lock } from '../types/Lock.ts'
import type { GuestSession, Session, UserSession } from '../types/Session.ts'
import type { Step } from '../types/Step.ts'
import type { SessionTransport } from './SessionTransport.ts'

import mitt from 'mitt'
import { closeViaSendBeacon } from '../apis/connect.ts'
import { logger } from '../helpers/logger.js'
import { awarenessSteps } from '../helpers/steps.ts'
import { documentStateToStep } from '../helpers/yjs.ts'
import { ERROR_TYPE } from '../types/ErrorType.ts'
import Outbox from './Outbox.ts'
import PollingBackend from './PollingBackend.ts'
import { browserSessionTransport } from './SessionTransport.ts'

/**
 * Timeout after which the editor will consider a document without changes being synced as idle
 * The session will be terminated and the document will stay open in read-only mode with a button to reconnect if needed
 *
 */
const IDLE_TIMEOUT = 1440

const COLLABORATOR_IDLE_TIME = 60

const COLLABORATOR_DISCONNECT_TIME = 90

/**
 * Test if a session is a guest session
 *
 * @param session to test.
 */
export function isGuest(session: Session): session is GuestSession {
	return 'guestName' in session && typeof session.guestName === 'string'
}

/**
 * Test if a session is a logged in user session
 *
 * @param session to test.
 */
export function isUser(session: Session): session is UserSession {
	return 'userId' in session && typeof session.userId === 'string'
}

export declare type EventTypes = {
	/* Document state */
	opened: OpenData

	/* received new steps */
	sync: { steps: Step[] }

	/* state changed (dirty) */
	stateChange: { initialLoading?: boolean }

	/* local yjs changes have been pushed to the server */
	changesPushed: { version: number }

	/* local yjs changes are waiting to be pushed to the server */
	pendingChanges: { pending: boolean }

	/* error */
	error: { type: ErrorType, data?: object }

	/* Events for session and document meta data */
	change: { sessions: Session[], document: Document }

	/* Emitted once a document becomes idle */
	idle: void

	/* Emitted if the connection has been closed */
	close: void

	/* Emitted if the read only state of the document has changed */
	permissionChange: { readOnly: boolean, lock: Lock | null }

	/* Emitted if someone else locked or unlocked the file while the read only state stayed the same */
	lock: { lock: Lock | null }
}

class SyncService {
	connection: ShallowRef<Connection | undefined>
	version = -1
	pushError = 0
	backend?: PollingBackend
	#sendIntervalId?: NodeJS.Timeout
	#outbox = new Outbox({
		onChange: (hasUpdate) => this.bus.emit('pendingChanges', { pending: hasUpdate }),
	})

	bus = mitt<EventTypes>()
	#openConnection: () => Promise<OpenData>
	#lastStepPush = Date.now()
	#pushing?: Promise<void>
	readonly transport: SessionTransport

	constructor({
		connection,
		openConnection,
		transport = browserSessionTransport,
	}: {
		connection: ShallowRef<Connection | undefined>
		openConnection: () => Promise<OpenData>
		transport?: SessionTransport
	}) {
		this.transport = transport
		this.connection = connection
		this.#openConnection = openConnection
	}

	hasActiveConnection(): this is {
		connection: ShallowRef<Connection>
	} {
		return Boolean(this.connection.value)
	}

	async open() {
		if (this.hasActiveConnection()) {
			logger.debug('already connected', { connection: this.connection })
			return
		}
		const data = await this.#openConnection().catch((e) => this.#emitError(e))
		if (!data) {
			// Error was already emitted above
			return
		}
		if (!this.connection.value) {
			logger.error('Opened the connection but now it is undefined')
			return
		}
		this.#lastStepPush = Date.now()
		this.backend = new PollingBackend(this, this.connection.value, data)
		// Make sure to only emit this once the backend is in place.
		this.bus.emit('opened', data)
	}

	startSync() {
		this.backend?.connect()
	}

	syncUp() {
		this.backend?.resetRefetchTimer()
	}

	#emitError(error: { response?: object, code?: string }) {
		const eventData
			= !error.response || error.code === 'ECONNABORTED'
				? { type: ERROR_TYPE.CONNECTION_FAILED, data: {} }
				: { type: ERROR_TYPE.LOAD_ERROR, data: error.response }
		this.bus.emit('error', eventData)
	}

	#emitDocumentStateStep(documentState: string, version: number) {
		const documentStateStep = documentStateToStep(documentState, version)
		this.bus.emit('sync', {
			steps: [documentStateStep],
		})
	}

	sendStep(step: Uint8Array<ArrayBufferLike>) {
		this.#outbox.storeStep(step)
		this.sendSteps()
	}

	sendRecoveryStep(step: Uint8Array<ArrayBufferLike>) {
		this.#outbox.setRecoveringSync()
		this.#outbox.storeStep(step)
		this.sendSteps()
	}

	sendSteps() {
		// If already waiting to send, do nothing.
		if (this.#sendIntervalId) {
			return
		}
		this.#sendIntervalId = setInterval(() => {
			if (!this.connection.value) {
				// Closed or rejected: the next step after reconnecting starts a new interval
				clearInterval(this.#sendIntervalId)
				this.#sendIntervalId = undefined
				return
			}
			if (!this.#pushing) {
				this.sendStepsNow().catch((err) => logger.error(err))
			}
		}, 200)
	}

	/**
	 * Push the outbox to the server.
	 * Joins a push that is still in flight, as it would otherwise send the same steps twice.
	 */
	sendStepsNow(): Promise<void> {
		this.#pushing ??= this.#push().finally(() => {
			this.#pushing = undefined
		})
		return this.#pushing
	}

	async drain() {
		clearInterval(this.#sendIntervalId)
		this.#sendIntervalId = undefined
		for (let pass = 0; pass < 32; pass++) {
			if (!this.hasActiveConnection()) {
				throw new Error('No active Text session')
			}
			if (!this.#pushing && !this.#outbox.hasPending) {
				return this.version
			}
			await (this.#pushing ?? this.sendStepsNow())
		}
		throw new Error('Text updates did not drain')
	}

	async #push() {
		clearInterval(this.#sendIntervalId)
		this.#sendIntervalId = undefined
		const hadUpdate = this.#outbox.hasUpdate
		if (!this.hasActiveConnection()) {
			return
		}
		const sendable = this.#outbox.getDataToSend()
		return this.transport.push(this.connection, {
			version: this.version,
			...sendable,
		})
			.then((response) => {
				this.#outbox.clearSentData(sendable)
				const { steps, documentState, version } = response.data as {
					steps: Step[]
					documentState: string
					version: number
				}
				if (documentState) {
					this.#emitDocumentStateStep(documentState, version)
				}
				this.pushError = 0
				if (steps?.length > 0) {
					this.receiveSteps({ steps })
					if (hadUpdate) {
						// this.version has been increased in receiveSteps
						this.bus.emit('changesPushed', { version: this.version })
						logger.debug('changesPushed', { version: this.version })
					}
				}
			})
			.catch((err) => {
				const { response, code } = err
				if (response?.status === 423) {
					// Someone else locked the file. Keep the changes until it is unlocked,
					// the next sync makes the editor read-only.
					logger.warn('Failed to push the steps to the server, the file is locked')
					this.backend?.pollNow()
					throw new Error('Failed to apply steps, the file is locked.', { cause: err })
				}
				this.pushError++
				logger.error('Failed to push the steps to the server', err)
				if (!response || code === 'ECONNABORTED') {
					this.bus.emit('error', {
						type: ERROR_TYPE.CONNECTION_FAILED,
						data: {},
					})
				}
				if (response?.status === 412) {
					this.bus.emit('error', {
						type: ERROR_TYPE.LOAD_ERROR,
						data: response,
					})
				} else if (response?.status === 403) {
					// The server no longer accepts this session (expired, document reset or access revoked).
					// Stop syncing instead of retrying with a dead session.
					logger.error('Failed to push steps - session is no longer valid')
					this.invalidateSession()
					this.bus.emit('error', {
						type: ERROR_TYPE.PUSH_FORBIDDEN,
						data: {},
					})
				} else {
					this.bus.emit('error', {
						type: ERROR_TYPE.PUSH_FAILURE,
						data: {},
					})
				}
				throw new Error('Failed to apply steps. Retry!', { cause: err })
			})
	}

	receiveSteps({
		steps,
		sessions = [],
	}: {
		steps: Step[]
		sessions?: Session[]
	}) {
		const versionAfter = Math.max(this.version, ...steps.map((s) => s.version))
		this.bus.emit('sync', {
			steps: [...awarenessSteps(sessions), ...steps],
		})
		if (this.version < versionAfter) {
			// Steps up to version where emitted but it looks like they were not processed.
			// Otherwise the WebsocketPolyfill would have increased the version counter.
			logger.warn(`Failed to process steps leading up to version ${versionAfter}.`)
		}
		// Polling also delivers awareness without any steps, which does not count as activity
		if (steps.length > 0) {
			this.#lastStepPush = Date.now()
		}
	}

	checkIdle() {
		const lastPushMinutesAgo = (Date.now() - this.#lastStepPush) / 1000 / 60
		if (lastPushMinutesAgo > IDLE_TIMEOUT) {
			logger.debug(`[SyncService] Document is idle for ${IDLE_TIMEOUT} minutes, suspending connection`)
			this.bus.emit('idle')
			return true
		}
		return false
	}

	async sendRemainingSteps() {
		// A push in flight may fail or miss steps added since it started
		await this.#pushing?.catch(() => {})
		if (!this.#outbox.hasUpdate) {
			return
		}
		logger.debug('sending final steps')
		return this.sendStepsNow().catch((err) => logger.error(err))
	}

	invalidateSession() {
		this.backend?.disconnect()
		this.connection.value = undefined
	}

	/**
	 * Drop the session without further requests if the server removed it, for example along with the deleted file
	 */
	async invalidateSessionIfRemoved() {
		const connection = this.connection.value
		if (!connection) {
			return
		}
		try {
			await this.transport.sync(connection, { version: this.version })
		} catch (err) {
			const status = (err as { response?: { status?: number } }).response?.status
			if (status && [403, 404, 412].includes(status) && this.connection.value === connection) {
				logger.debug('Session was removed on the server', { status })
				this.invalidateSession()
			}
		}
	}

	/**
	 * Close the session while the page unloads
	 */
	closeViaSendBeacon() {
		if (this.transport !== browserSessionTransport) {
			return
		}
		if (this.connection.value && closeViaSendBeacon(this.connection.value)) {
			this.invalidateSession()
		}
	}

	async close() {
		this.backend?.disconnect()

		const activeConnection = this.connection.value

		// Clear connection immediately so hasActiveConnection turns false and we can reconnect.
		this.connection.value = undefined
		this.bus.emit('close')

		if (activeConnection) {
			await this.transport.close(activeConnection)
				// Log and ignore possible network issues.
				.catch((e) => {
					logger.info('Failed to close connection.', { e })
				})
		}
	}
}

export default SyncService
export {
	COLLABORATOR_DISCONNECT_TIME,
	COLLABORATOR_IDLE_TIME,
	ERROR_TYPE,
	IDLE_TIMEOUT,
	SyncService,
}
