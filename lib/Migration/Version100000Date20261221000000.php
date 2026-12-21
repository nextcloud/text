<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Schema\ColumnType as SchemaColumnType;
use OCP\Migration\Attributes\AddColumn;
use OCP\Migration\Attributes\ColumnType;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

#[AddColumn(table: 'text_documents', name: 'schema_version', type: ColumnType::INTEGER, description: 'Version of the editor schema the document state was created with')]
class Version100000Date20261221000000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		$schema = $schemaClosure();
		$table = $schema->getTable('text_documents');
		if (!$table->hasColumn('schema_version')) {
			$table->addColumn('schema_version', SchemaColumnType::Integer, [
				'notnull' => true,
				'default' => 1,
				'unsigned' => true,
			]);
			return $schema;
		}

		return null;
	}
}
