<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Migration;

use OC\DB\Connection;
use OC\DB\MigrationService;
use OCP\IDBConnection;
use OCP\Server;
use PHPUnit\Framework\Attributes\Group;

/**
 * Fresh installs only run changeSchema, so the upgrade path is driven explicitly.
 */
#[Group('DB')]
class TextStepsIndexOracleTest extends \Test\TestCase {
	private Connection $connection;

	public function setUp(): void {
		parent::setUp();
		$this->connection = Server::get(Connection::class);
		if ($this->connection->getDatabaseProvider() !== IDBConnection::PLATFORM_ORACLE) {
			$this->markTestSkipped('Oracle only');
		}
	}

	public function testFreshInstallHasAscendingIndex(): void {
		self::assertSame(['document_id', 'id'], $this->getIndexColumns());
	}

	public function testUpgradeCreatesAscendingIndex(): void {
		$this->connection->executeStatement('DROP INDEX text_steps_doc_id_id_index');

		$this->executeStep('080000Date20260331132113');

		self::assertSame(['document_id', 'id'], $this->getIndexColumns());
		$this->assertSchemaComparisonWorks();
	}

	public function testRepairReplacesDescendingIndex(): void {
		$this->connection->executeStatement('DROP INDEX text_steps_doc_id_id_index');
		$this->connection->executeStatement('CREATE INDEX text_steps_doc_id_id_index ON `*PREFIX*text_steps` (`document_id`, `id` DESC)');

		try {
			try {
				$this->connection->migrateToSchema($this->connection->createSchema(), true);
				self::fail('A descending index on Oracle is expected to break the schema comparison');
			} catch (\Doctrine\DBAL\Schema\SchemaException) {
			}

			$this->executeStep('080000Date20261020120000');

			self::assertSame(['document_id', 'id'], $this->getIndexColumns());
			$this->assertSchemaComparisonWorks();
		} finally {
			// Leave an ascending index behind for the rest of the suite, whatever happened above
			$table = $this->connection->createSchema()->getTable($this->connection->getPrefix() . 'text_steps');
			if ($table->hasIndex('text_steps_doc_id_id_index') && $this->getIndexColumns() !== ['document_id', 'id']) {
				$this->connection->executeStatement('DROP INDEX text_steps_doc_id_id_index');
			}
			if (!$this->connection->createSchema()->getTable($this->connection->getPrefix() . 'text_steps')->hasIndex('text_steps_doc_id_id_index')) {
				$this->connection->executeStatement('CREATE INDEX text_steps_doc_id_id_index ON `*PREFIX*text_steps` (`document_id`, `id`)');
			}
		}
	}

	private function executeStep(string $version): void {
		(new MigrationService('text', $this->connection))->executeStep($version);
	}

	private function getIndexColumns(): array {
		$table = $this->connection->createSchema()->getTable($this->connection->getPrefix() . 'text_steps');
		return array_map(
			static fn (string $column): string => trim($column, '"'),
			$table->getIndex('text_steps_doc_id_id_index')->getColumns(),
		);
	}

	private function assertSchemaComparisonWorks(): void {
		// A DESC key would be a hidden column here and break this comparison for every later migration
		self::assertIsString($this->connection->migrateToSchema($this->connection->createSchema(), true));
	}
}
