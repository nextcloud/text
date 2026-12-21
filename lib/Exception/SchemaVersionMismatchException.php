<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Exception;

class SchemaVersionMismatchException extends \Exception {
	/** Keep in sync with SCHEMA_VERSION_MISMATCH in src/schemaVersion.ts */
	public const string REASON = 'schema_version_mismatch';
}
