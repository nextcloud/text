<?php

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Db;

use OCP\AppFramework\Db\TTransactional;
use OCP\IDBConnection;
use OCP\Server;
use PHPUnit\Framework\Attributes\Group;

#[Group('DB')]
class StepMapperTest extends \Test\TestCase {
	use TTransactional;

	private StepMapper $stepMapper;
	private IDBConnection $db;

	public function setUp(): void {
		parent::setUp();
		$this->stepMapper = Server::get(StepMapper::class);
		$this->db = Server::get(IDBConnection::class);
	}

	public function testClearAllDeletesMoreStepsThanOneBatch(): void {
		// Start from an empty table: the count below must be exact, and SessionMapperTest leaves
		// steps with explicit ids behind, which the PostgreSQL sequence would hand out again
		$this->db->getQueryBuilder()->delete('text_steps')->executeStatement();

		$this->atomic(function (): void {
			for ($i = 0; $i < 2500; $i++) {
				$this->stepMapper->insert(Step::fromParams([
					'sessionId' => 1,
					'documentId' => (string)($i % 3),
					'data' => 'YJSDATA',
					'version' => $i + 1,
				]));
			}
		}, $this->db);
		self::assertSame(2500, $this->countSteps());

		$this->stepMapper->clearAll();

		self::assertSame(0, $this->countSteps());
	}

	private function countSteps(): int {
		$qb = $this->db->getQueryBuilder();
		$result = $qb->select($qb->func()->count('*'))
			->from('text_steps')
			->executeQuery();
		$count = (int)$result->fetchOne();
		$result->closeCursor();
		return $count;
	}
}
