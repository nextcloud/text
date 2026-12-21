/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Version of the editor schema, keep in sync with SCHEMA_VERSION in lib/AppInfo/Application.php
 */
export const SCHEMA_VERSION = 1

/**
 * Reason given by the server when it rejects a request because of another schema version,
 * keep in sync with SchemaVersionMismatchException::REASON
 */
export const SCHEMA_VERSION_MISMATCH = 'schema_version_mismatch'
