<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Db;

use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;
use OCP\Server;
use PHPUnit\Framework\Attributes\Group;
use Test\TestCase;

#[Group('DB')]
class VersionSummaryMapperTest extends TestCase {
	/** A storage no real file uses, for the file cache rows of these tests */
	private const int STORAGE = 987_655;

	private VersionSummaryMapper $mapper;

	protected function setUp(): void {
		parent::setUp();
		$this->mapper = Server::get(VersionSummaryMapper::class);
		$this->clear();
	}

	protected function tearDown(): void {
		$this->clear();
		parent::tearDown();
	}

	private function clear(): void {
		$db = Server::get(IDBConnection::class);
		$db->getQueryBuilder()->delete('text_version_summaries')->executeStatement();
		$qb = $db->getQueryBuilder();
		$qb->delete('filecache')->where($qb->expr()->eq('storage', $qb->createNamedParameter(self::STORAGE, IQueryBuilder::PARAM_INT)))->executeStatement();
	}

	private function claim(string $pair, string $userId = 'alice', int $at = 100, int $fileId = 42): ?VersionSummary {
		return $this->mapper->claim($fileId, hash('sha256', $pair), hash('sha256', "$pair changed"), $userId, $at);
	}

	public function testClaimsAPairOnce(): void {
		$first = $this->claim('plan');

		$this->assertNull($this->claim('plan', 'bob', 101));
		// Claimed outside a transaction, which PostgreSQL would abort on the duplicate
		$row = $this->mapper->findPair(42, hash('sha256', 'plan'), hash('sha256', 'plan changed'));
		$this->assertSame([$first->getId(), VersionSummary::STATE_PENDING, 'alice', 100], [$row->getId(), $row->getState(), $row->getRequestedBy(), $row->getCreatedAt()]);
	}

	public function testChangesARowOnlyAsItWasRead(): void {
		$id = $this->claim('plan')->getId();
		$this->assertTrue($this->mapper->attachTask($id, 7, 101));
		$this->assertFalse($this->mapper->attachTask($id, 8, 101));
		$this->assertFalse($this->mapper->finish($id, 6, VersionSummary::STATE_DONE, 'old task', null, null, 102));
		$this->assertTrue($this->mapper->finish($id, 7, VersionSummary::STATE_FAILED, null, 'provider_failed', null, 102));
		$this->assertFalse($this->mapper->finish($id, 7, VersionSummary::STATE_DONE, 'late', null, null, 103));

		$this->assertFalse($this->mapper->reclaim($id, 6, 'bob', 104));
		$this->assertTrue($this->mapper->reclaim($id, 7, 'bob', 104));
		$this->assertFalse($this->mapper->reclaim($id, 7, 'carol', 105));
		$row = $this->mapper->findById($id);
		$this->assertSame([VersionSummary::STATE_PENDING, null, null, 'bob', 104], [$row->getState(), $row->getTaskId(), $row->getErrorCode(), $row->getRequestedBy(), $row->getCreatedAt()]);
	}

	public function testCountsWhatEveryoneAndOnePersonAskedForWhateverBecameOfIt(): void {
		$this->mapper->finish($this->claim('a', 'alice', 100)->getId(), null, VersionSummary::STATE_FAILED, null, 'task_missing', null, 100);
		$this->mapper->finish($this->claim('b', 'bob', 200)->getId(), null, VersionSummary::STATE_DONE, 'Summary', null, null, 200);
		$this->claim('c', 'alice', 300);
		$this->claim('d', 'dave', 400);

		$this->assertSame(['count' => 3, 'oldest' => 200], $this->mapper->countRequestedSince(150));
		$this->assertSame(['count' => 2, 'oldest' => 100], $this->mapper->countRequestedSince(0, 'alice'));
		$this->assertSame(['count' => 0, 'oldest' => null], $this->mapper->countRequestedSince(0, 'carol'));
	}

	public function testFindsTheSummariesOfFilesThatAreGone(): void {
		$gone = $this->claim('a', fileId: PHP_INT_MAX - 1);
		$goneToo = $this->claim('c', fileId: PHP_INT_MAX - 1);
		$kept = $this->claim('a', fileId: $this->addFile('files/notes/plan.md'));
		// Unreachable while in the trash, and right again once restored; its row goes with the trash
		$trashed = $this->claim('a', fileId: $this->addFile('files_trashbin/files/notes.d1/plan.md'));
		// A folder of that name on another storage holds files in use
		$named = $this->claim('a', fileId: $this->addFile('files_trashbin/plan.md'));

		$found = array_map(fn ($row) => $row->getId(), $this->mapper->findOfMissingFiles(10));

		$this->assertEqualsCanonicalizing([$gone->getId(), $goneToo->getId()], $found);
		$this->assertSame([$gone->getId()], array_map(fn ($row) => $row->getId(), $this->mapper->findOfMissingFiles(1)));
		$this->assertNotContains($kept->getId(), $found);
		$this->assertNotContains($trashed->getId(), $found);
		$this->assertNotContains($named->getId(), $found);
	}

	private function addFile(string $path): int {
		$qb = Server::get(IDBConnection::class)->getQueryBuilder();
		$qb->insert('filecache')->values([
			'storage' => $qb->createNamedParameter(self::STORAGE, IQueryBuilder::PARAM_INT),
			'path' => $qb->createNamedParameter($path),
			'path_hash' => $qb->createNamedParameter(md5($path)),
			'name' => $qb->createNamedParameter(basename($path)),
		])->executeStatement();
		return $qb->getLastInsertId();
	}
}
