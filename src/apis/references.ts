/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Reference } from '../helpers/referenceCard.ts'

import { getCurrentUser } from '@nextcloud/auth'
import axios from '@nextcloud/axios'
import { generateOcsUrl } from '@nextcloud/router'
import { getSharingToken } from '@nextcloud/sharing/public'
import { logger } from '../helpers/logger.ts'

/**
 * Resolve a link through the reference providers, the same way as NcReferenceList does
 *
 * @param href - absolute link to resolve
 * @return the reference, or null if it cannot be resolved
 */
export async function resolveReference(href: string): Promise<Reference | null> {
	if (!/^https?:\/\//.test(href)) {
		return null
	}
	const isPublic = getCurrentUser() === null
	const sharingToken = isPublic ? getSharingToken() : null
	if (isPublic && !sharingToken) {
		return null
	}
	try {
		const response = isPublic
			? await axios.get(generateOcsUrl('references/resolvePublic'), { params: { reference: href, sharingToken } })
			: await axios.get(generateOcsUrl('references/resolve'), { params: { reference: href } })
		const references = Object.values(response.data.ocs.data.references ?? {}) as (Reference | null)[]
		return references[0] ?? null
	} catch (error) {
		logger.warn('Failed to resolve reference', { href, error })
		return null
	}
}
