/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { ShallowRef } from 'vue'
import type { ComparedEnds } from '../comparison/versionEnds.ts'

import axios, { isAxiosError } from '@nextcloud/axios'
import { getCanonicalLocale, t } from '@nextcloud/l10n'
import { generateOcsUrl } from '@nextcloud/router'
import { getViewer } from '@nextcloud/viewer'
import { onScopeDispose, shallowRef } from 'vue'
import { invalidateFileVersions, useFileVersions } from '../comparison/versions.ts'
import { logger } from '../helpers/logger.ts'

/** The two texts a comparison loaded, which a summary must match */
export interface SummaryTexts {
	fromHash: string
	toHash: string
	/** Whether both are valid UTF-8 */
	utf8: boolean
	/** Bytes of the larger one */
	size: number
}

/** What the summary of a pair shows */
export type SummaryView
	= | { kind: 'none' }
		| { kind: 'ready' }
		| { kind: 'unavailable', text: string }
		| { kind: 'waiting', position: number | null }
		| { kind: 'done', summary: string }
		/** What went wrong, and what the user can do about it */
		| { kind: 'problem', text: string, next?: 'tryAgain' | 'reload' | 'retry' }

export interface PairSummary {
	view: ShallowRef<SummaryView>
	generate: () => Promise<void>
	/** Send again what got no answer */
	retry: () => Promise<void>
}

/** The summary of a pair as the server answers, `SummaryAnswer` of `VersionSummaryService` */
interface Answer {
	state: 'absent' | 'queued' | 'running' | 'done' | 'failed'
	summary: string | null
	error: { code: string, message: string | null } | null
	queuePosition: number | null
	/** Whether a summary can be started now, and why not: only when there is none, or it failed */
	generation: { available: boolean, reason: string | null, retryAfter: number | null } | null
}

interface Entry extends PairSummary {
	users: number
	timer?: ReturnType<typeof setTimeout>
	/** A lookup came due while no element showed the pair, or the page was hidden */
	due: boolean
	disposed: boolean
	lookup: () => Promise<void>
}

/** Seconds between two lookups of a summary under way, growing to the last */
const DELAYS = [2, 3, 5, 8, 10]
const TIMEOUT_MS = 30_000
/** Bytes of each version a summary may read, `VersionSummaryService::MAX_END_BYTES` */
const MAX_END_BYTES = 2_000_000
/** The window of the limit on starts, `UserRateLimit` of `VersionSummaryController::generate()` */
const RATE_LIMIT_MS = 120_000

const entries = new Map<string, Entry>()
let listening = false

/**
 * The summary of the changes between the two texts a comparison loaded,
 * shared by every element showing them: one lookup when first shown, one
 * poller while a summary is under way, kept until the viewer closes.
 *
 * @param ends The ends compared.
 * @param texts What identifies the texts loaded.
 */
export function useVersionSummary(ends: ComparedEnds, texts: SummaryTexts): PairSummary {
	if (!listening) {
		listening = true
		getViewer().addEventListener('close', () => {
			for (const entry of entries.values()) {
				entry.disposed = true
				clearTimeout(entry.timer)
			}
			entries.clear()
		})
		document.addEventListener('visibilitychange', () => entries.forEach(wake))
	}
	// The versions too: a refusal names them, though others may have the same texts
	const key = [ends.fileId, ends.from, ends.to, texts.fromHash, texts.toHash].join(':')
	const entry = entries.get(key) ?? createEntry(ends, texts)
	entries.set(key, entry)
	entry.users++
	wake(entry)
	onScopeDispose(() => {
		entry.users--
	})
	return entry
}

/**
 * Look up what came due while nobody could see it.
 *
 * @param entry The summary of a pair.
 */
function wake(entry: Entry) {
	if (entry.due && entry.users > 0 && !document.hidden) {
		entry.due = false
		entry.lookup()
	}
}

function createEntry(ends: ComparedEnds, texts: SummaryTexts): Entry {
	const url = generateOcsUrl('apps/text/version-summaries/{fileId}', { fileId: ends.fileId })
	const params = { fromHash: texts.fromHash, toHash: texts.toHash }
	/** The request whose answer counts: a newer one makes older answers stale */
	let latest = 0
	let attempt = 0
	/** When a limit ends, by the browser's clock in milliseconds */
	let retryAt: number | undefined
	let last = lookup

	const entry: Entry = { view: shallowRef({ kind: 'none' }), users: 0, due: false, disposed: false, lookup, generate, retry: () => last() }

	async function lookup() {
		await send(false)
	}

	async function generate() {
		attempt = 0
		await send(true)
	}

	async function send(start: boolean) {
		clearTimeout(entry.timer)
		last = start ? generate : lookup
		const request = ++latest
		const before = entry.view.value
		if (start) {
			entry.view.value = { kind: 'waiting', position: null }
		}
		try {
			const { data, headers } = start
				? await axios.post(url, { ...params, from: ends.from, to: ends.to }, { timeout: TIMEOUT_MS })
				: await axios.get(url, { params, timeout: TIMEOUT_MS })
			if (request === latest && !entry.disposed) {
				apply(data.ocs.data, headers)
			}
		} catch (error) {
			if (request === latest && !entry.disposed) {
				refuse(error, start ? before : entry.view.value, start)
			}
		}
		if (request === latest && !entry.disposed) {
			schedule()
		}
	}

	function apply(answer: Answer, headers: unknown) {
		const { available = false, reason = null, retryAfter = null } = answer.generation ?? {}
		retryAt = retryAfter === null ? undefined : localTime(retryAfter, headers)
		const why = unavailableText(reason)
		switch (answer.state) {
			case 'queued':
			case 'running':
				entry.view.value = { kind: 'waiting', position: answer.queuePosition }
				return
			case 'done':
				// The pickers name the versions the summary is of
				useFileVersions(ends.fileId).load()
				entry.view.value = { kind: 'done', summary: answer.summary ?? '' }
				return
			case 'failed': {
				const text = answer.error?.code === 'invalid_output'
					? t('text', 'The AI answer could not be used.')
					: [t('text', 'The summary could not be created.'), answer.error?.message].filter(Boolean).join(' ')
				entry.view.value = available
					? { kind: 'problem', text: `${text} ${t('text', 'Trying again sends both versions to the AI provider.')}`, next: 'tryAgain' }
					: { kind: 'problem', text: `${text} ${why}` }
				return
			}
			default:
				entry.view.value = available ? { kind: 'ready' } : { kind: 'unavailable', text: why }
		}
	}

	/**
	 * Show why a request was refused.
	 *
	 * @param error What the request threw.
	 * @param before The view the request was sent from.
	 * @param start Whether it was to start a summary.
	 */
	function refuse(error: unknown, before: SummaryView, start: boolean) {
		const response = isAxiosError(error) ? error.response : undefined
		const status = response?.status
		const body = (response?.data as { ocs?: { data?: { error?: string, retryAfter?: number | null } } } | undefined)?.ocs?.data
		const reason = body?.error
		retryAt = body?.retryAfter ? localTime(body.retryAfter, response?.headers) : undefined
		if (status === undefined || (status >= 500 && (reason === undefined || reason === 'busy'))) {
			logger.warn('No answer from the server for a summary of changes', { error })
			// A summary under way is looked up again anyway
			entry.view.value = before.kind === 'waiting' && !start ? before : { kind: 'problem', text: t('text', 'No answer from the server.'), next: 'retry' }
			return
		}
		if (status === 404 && before.kind === 'none') {
			// Turned off, or the file went away, before anything was offered
			entry.view.value = before
			return
		}
		switch (reason) {
			case 'disabled':
				entry.view.value = { kind: 'problem', text: t('text', 'Summaries were turned off by your administrator.') }
				return
			case 'version_missing':
				invalidateFileVersions(ends.fileId)
				entry.view.value = { kind: 'problem', text: t('text', 'One of these versions no longer exists. Choose another version.') }
				return
			case 'texts_changed':
				entry.view.value = { kind: 'problem', text: t('text', 'This file changed after you opened the comparison.'), next: 'reload' }
				return
			case 'no_changes':
			case 'no_provider':
			case 'instance_cap':
			case 'user_cap':
			case 'too_large':
			case 'unsupported_encoding':
				entry.view.value = { kind: 'unavailable', text: unavailableText(reason) }
				return
		}
		if (status === 429) {
			retryAt = Date.now() + RATE_LIMIT_MS
			entry.view.value = { kind: 'unavailable', text: t('text', 'You asked for several summaries in a short time. Try again after {time}.', { time: timeOf(retryAt) }) }
		} else {
			entry.view.value = { kind: 'problem', text: status === 404 ? t('text', 'You can no longer open this file.') : t('text', 'The summary could not be created.') }
		}
	}

	/** Look again while a summary is under way, or once a limit ends */
	function schedule() {
		const { kind } = entry.view.value
		const delay = kind === 'waiting'
			? DELAYS[Math.min(attempt++, DELAYS.length - 1)]! * 1000
			// Capped, so a far-off time cannot overflow the timer
			: retryAt && (kind === 'unavailable' || kind === 'problem') ? Math.min(Math.max(retryAt - Date.now(), 1000), 3_600_000) : undefined
		if (delay !== undefined) {
			entry.timer = setTimeout(() => {
				entry.due = true
				wake(entry)
			}, delay)
		}
	}

	/**
	 * Why no summary can be started now.
	 *
	 * @param reason The server's reason.
	 */
	function unavailableText(reason: string | null): string {
		const time = retryAt === undefined ? '' : timeOf(retryAt)
		switch (reason) {
			case 'instance_cap':
				return t('text', 'This Nextcloud has reached its limit of summaries for this hour. Try again after {time}.', { time })
			case 'user_cap':
				return t('text', 'You have reached your limit of summaries for this hour. Try again after {time}.', { time })
			case 'too_large':
				return t('text', 'These versions are too long to summarize.')
			case 'unsupported_encoding':
				return t('text', 'Summaries are only available for files saved as UTF-8.')
			case 'no_changes':
				return t('text', 'The two versions are identical.')
			default:
				return t('text', 'Summaries are not available: no AI provider is set up. Ask your administrator.')
		}
	}

	if (!texts.utf8) {
		entry.view.value = { kind: 'unavailable', text: unavailableText('unsupported_encoding') }
	} else if (texts.size > MAX_END_BYTES) {
		entry.view.value = { kind: 'unavailable', text: unavailableText('too_large') }
	} else {
		entry.due = true
	}
	return entry
}

/**
 * When a limit ends by the browser's clock, from the time the server gave by its own.
 *
 * @param retryAfter Seconds since the epoch, by the server's clock.
 * @param headers The headers of the answer, which give the server's time.
 */
function localTime(retryAfter: number, headers: unknown): number {
	const server = Date.parse(String((headers as Record<string, unknown> | undefined)?.date ?? ''))
	return retryAfter * 1000 + Date.now() - (Number.isNaN(server) ? Date.now() : server)
}

/**
 * A time of day in the user's language.
 *
 * @param milliseconds Since the epoch.
 */
function timeOf(milliseconds: number) {
	return new Date(milliseconds).toLocaleTimeString(getCanonicalLocale(), { timeStyle: 'short' })
}
