<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Migration;

use OCA\Text\Service\VersionSummaryService;
use OCP\IDBConnection;
use OCP\Migration\IOutput;
use PHPUnit\Framework\Attributes\DataProvider;
use Test\TestCase;

class PurgeVersionSummariesTest extends TestCase {
	public static function dataRuns(): array {
		return [
			'before its table exists' => [false, null, 0],
			'everything removed' => [true, true, 0],
			'tasks that stay' => [true, false, 1],
		];
	}

	#[DataProvider('dataRuns')]
	public function testTurnsSummariesOffAndPurgesWhenTextIsDisabledOrRemoved(bool $tableExists, ?bool $removed, int $warnings): void {
		$connection = $this->createMock(IDBConnection::class);
		$connection->method('tableExists')->with('text_version_summaries')->willReturn($tableExists);
		$service = $this->createMock(VersionSummaryService::class);
		// Rows being started too: no request is left to remove them while Text is disabled
		$service->expects($this->exactly($removed === null ? 0 : 1))->method('turnOff')->with(true)->willReturn((bool)$removed);
		$output = $this->createMock(IOutput::class);
		$output->expects($this->exactly($warnings))->method('warning');

		(new PurgeVersionSummaries($service, $connection))->run($output);
	}
}
