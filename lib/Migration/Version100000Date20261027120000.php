<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Schema\ColumnType;
use OCP\Migration\Attributes\CreateTable;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

#[CreateTable(table: 'text_version_summaries', description: 'AI summaries of the changes between two versions of a file, keyed by the content of both')]
class Version100000Date20261027120000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		if ($schema->hasTable('text_version_summaries')) {
			return null;
		}

		$table = $schema->createTable('text_version_summaries');
		$table->addColumn('id', ColumnType::Bigint, ['autoincrement' => true, 'notnull' => true, 'unsigned' => true]);
		$table->addColumn('file_id', ColumnType::Bigint, ['notnull' => true, 'unsigned' => true]);
		$table->addColumn('from_hash', ColumnType::String, ['notnull' => true, 'length' => 64]);
		$table->addColumn('to_hash', ColumnType::String, ['notnull' => true, 'length' => 64]);
		$table->addColumn('state', ColumnType::Smallint, ['notnull' => true, 'unsigned' => true]);
		$table->addColumn('task_id', ColumnType::Bigint, ['notnull' => false, 'unsigned' => true]);
		$table->addColumn('summary', ColumnType::Text, ['notnull' => false]);
		$table->addColumn('error_code', ColumnType::String, ['notnull' => false, 'length' => 32]);
		$table->addColumn('error_message', ColumnType::String, ['notnull' => false, 'length' => 4000]);
		// Who asked for it last, for the hourly limit of each person
		$table->addColumn('requested_by', ColumnType::String, ['notnull' => false, 'length' => 64]);
		$table->addColumn('created_at', ColumnType::Bigint, ['notnull' => true, 'unsigned' => true]);
		$table->addColumn('updated_at', ColumnType::Bigint, ['notnull' => true, 'unsigned' => true]);
		$table->setPrimaryKey(['id']);
		$table->addUniqueIndex(['file_id', 'from_hash', 'to_hash'], 'text_vsum_pair');
		$table->addIndex(['task_id'], 'text_vsum_task');
		$table->addIndex(['state', 'updated_at'], 'text_vsum_state');
		$table->addIndex(['created_at'], 'text_vsum_created');
		$table->addIndex(['requested_by', 'created_at'], 'text_vsum_requested');
		return $schema;
	}
}
