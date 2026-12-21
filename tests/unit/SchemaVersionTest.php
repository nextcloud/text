<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Tests;

use OCA\Text\AppInfo\Application;
use OCA\Text\Exception\SchemaVersionMismatchException;
use PHPUnit\Framework\TestCase;

class SchemaVersionTest extends TestCase {
	public function testMatchesFrontendSchemaVersion(): void {
		$source = file_get_contents(__DIR__ . '/../../src/schemaVersion.ts');
		self::assertSame(1, preg_match('/export const SCHEMA_VERSION = (\d+)$/m', $source, $matches));
		self::assertSame(Application::SCHEMA_VERSION, (int)$matches[1]);
		self::assertStringContainsString("export const SCHEMA_VERSION_MISMATCH = '" . SchemaVersionMismatchException::REASON . "'", $source);
	}
}
