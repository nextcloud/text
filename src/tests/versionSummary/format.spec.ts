/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { describe, expect, it } from 'vitest'
import { parseSummary } from '../../versionSummary/format.ts'

const items = (...texts: string[]) => ({ paragraphs: [], items: texts })

describe('parseSummary', () => {
	it.each([
		['the gist, then the changes under their names', 'The launch moves two weeks later.\n\nTimeline\n- Build ends 12 March.\n\nBudget:\n- 48,000 EUR to 55,000 EUR.\n- 4,000 EUR for the agency.', { gist: ['The launch moves two weeks later.'], groups: [{ label: 'Timeline', ...items('Build ends 12 March.') }, { label: 'Budget', ...items('48,000 EUR to 55,000 EUR.', '4,000 EUR for the agency.') }] }],
		['a gist alone', 'Only spelling fixes.', { gist: ['Only spelling fixes.'], groups: [] }],
		['two sentences of gist, and changes right under them without a name', 'The budget grows.\nThe deadline moves.\n- Budget: 100 to 110\n* Deadline: April to May', { gist: ['The budget grows.', 'The deadline moves.'], groups: [items('Budget: 100 to 110', 'Deadline: April to May')] }],
		['a list without a gist', '- The pilot runs 3 weeks.', { gist: [], groups: [items('The pilot runs 3 weeks.')] }],
		['no Markdown the answer should not have, and a closing line', '**Rent goes up.**\n\n## Rent\n- From **850 EUR** to 920 EUR.\nAlso: spelling fixes.', { gist: ['Rent goes up.'], groups: [{ label: 'Rent', ...items('From 850 EUR to 920 EUR.') }, { paragraphs: ['Also: spelling fixes.'], items: [] }] }],
		['values that only look like emphasis', '- Limit changed from 2**10 to 2**12.\n- __init__.py moved.', { gist: [], groups: [items('Limit changed from 2**10 to 2**12.', '__init__.py moved.')] }],
	])('shows %s', (_, summary, parts) => {
		expect(parseSummary(summary)).toEqual(parts)
	})
})
