<?php

namespace OCA\Text\Db;

use PHPUnit\Framework\Attributes\Group;

#[Group('DB')]
class SessionMapperTest extends \Test\TestCase {

	private SessionMapper $sessionMapper;
	private StepMapper $stepMapper;
	private DocumentMapper $documentMapper;

	public function setUp(): void {
		parent::setUp();
		$this->sessionMapper = \OCP\Server::get(SessionMapper::class);
		$this->stepMapper = \OCP\Server::get(StepMapper::class);
		$this->documentMapper = \OCP\Server::get(DocumentMapper::class);
	}

	public function testDeleteInactiveWithoutSteps() {
		$this->sessionMapper->deleteByDocumentId(1);
		$this->sessionMapper->deleteByDocumentId(2);
		$this->sessionMapper->insert(Session::fromParams([
			'userId' => 'admin',
			'documentId' => 1,
			'lastContact' => 1337,
			'token' => uniqid(),
			'color' => '00ff00',
		]));
		$this->sessionMapper->insert(Session::fromParams([
			'userId' => 'admin',
			'documentId' => 2,
			'lastContact' => 1337,
			'token' => uniqid(),
			'color' => '00ff00',
		]));
		$this->sessionMapper->deleteInactiveWithoutSteps(1);
		self::assertCount(0, $this->sessionMapper->findAll(1));
		self::assertCount(1, $this->sessionMapper->findAll(2));
		$this->sessionMapper->deleteInactiveWithoutSteps();
		self::assertCount(0, $this->sessionMapper->findAll(2));
	}

	public function testDeleteInactiveWithoutStepsKeep() {
		$this->stepMapper->deleteAll(1);
		$this->sessionMapper->deleteByDocumentId(1);
		$this->sessionMapper->deleteByDocumentId(2);

		$s1 = $this->sessionMapper->insert(Session::fromParams([
			'userId' => 'admin',
			'documentId' => 1,
			'lastContact' => 1337,
			'token' => uniqid(),
			'color' => '00ff00',
		]));
		$s2 = $this->sessionMapper->insert(Session::fromParams([
			'userId' => 'admin',
			'documentId' => 2,
			'lastContact' => 1337,
			'token' => uniqid(),
			'color' => '00ff00',
		]));
		$this->stepMapper->insert(Step::fromParams([
			'sessionId' => $s1->getId(),
			'documentId' => 1,
			'data' => 'YJSDATA',
			'version' => 1,
		]));
		self::assertCount(1, $this->sessionMapper->findAll(1));

		$this->sessionMapper->deleteInactiveWithoutSteps(1);
		self::assertCount(1, $this->sessionMapper->findAll(1));
		self::assertCount(1, $this->sessionMapper->findAll(2));

		$this->sessionMapper->deleteInactiveWithoutSteps();
		self::assertCount(1, $this->sessionMapper->findAll(1));
		self::assertCount(0, $this->sessionMapper->findAll(2));
	}

	public function testDeleteInactiveWithoutStepsMultiple() {
		$this->sessionMapper->deleteByDocumentId(1);

		$count = 1010;
		for ($i = 0;$i < $count;$i++) {
			$this->sessionMapper->insert(Session::fromParams([
				'userId' => 'admin',
				'documentId' => 1,
				'lastContact' => 1337,
				'token' => uniqid(),
				'color' => '00ff00',
			]));
		}

		self::assertCount($count, $this->sessionMapper->findAll(1));

		$deleted = $this->sessionMapper->deleteInactiveWithoutSteps();
		self::assertEquals($count, $deleted);

		self::assertCount(0, $this->sessionMapper->findAll(1));
	}

	public function testDeleteOldSessions() {
		$this->stepMapper->deleteAll(1);
		$this->sessionMapper->deleteByDocumentId(1);

		$fourMonthsAgo = time() - (120 * 24 * 60 * 60);
		$oneWeekAgo = time() - (7 * 24 * 60 * 60);

		// Create old and recent session
		$oldSession = $this->sessionMapper->insert(Session::fromParams([
			'userId' => 'admin',
			'documentId' => 1,
			'lastContact' => $fourMonthsAgo,
			'token' => uniqid(),
			'color' => '00ff00',
		]));
		$recentSession = $this->sessionMapper->insert(Session::fromParams([
			'userId' => 'admin',
			'documentId' => 1,
			'lastContact' => $oneWeekAgo,
			'token' => uniqid(),
			'color' => 'ff0000',
		]));

		// Verify 2 sessions
		self::assertCount(2, $this->sessionMapper->findAll(1));

		// Delete sessions older than 90 days
		$threeMonths = 90 * 24 * 60 * 60;
		$deletedCount = $this->sessionMapper->deleteOldSessions($threeMonths);
		self::assertEquals(1, $deletedCount);

		// Should have 1 recent session remaining
		$remainingSessions = $this->sessionMapper->findAll(1);
		self::assertCount(1, $remainingSessions);
		self::assertEquals($recentSession->getId(), $remainingSessions[0]->getId());
	}

	public function testDeleteOrphanedSteps() {
		$this->documentMapper->clearAll();
		$this->sessionMapper->clearAll();
		$this->stepMapper->clearAll();

		$eightDaysAgo = time() - (8 * 24 * 60 * 60);

		// Create document
		$document = Document::fromParams([
			'contextId' => 123,
			'contextType' => 'file',
			'currentVersion' => 0,
			'lastSavedVersion' => 100,
			'lastSavedVersionTime' => time()
		]);
		$document->generateId();
		$document = $this->documentMapper->insert($document);

		// Create Orphaned step without document (delete)
		$this->stepMapper->insert(Step::fromParams([
			'sessionId' => 99999,
			'documentId' => 99999,
			'data' => 'ORPHANED_NO_DOC',
			'version' => 1
		]));

		// Orphaned "old" step with document and old version (delete)
		$this->stepMapper->insert(Step::fromParams([
			'id' => 1,
			'sessionId' => 99999,
			'documentId' => $document->id,
			'data' => 'ORPHANED_OLD_VERSION',
			'timestamp' => $eightDaysAgo,
			'version' => 1
		]));

		// Orphaned "new" step with document and current version (keep)
		$this->stepMapper->insert(Step::fromParams([
			'id' => 100,
			'sessionId' => 99999,
			'documentId' => $document->id,
			'data' => 'ORPHANED_CURRENT_VERSION',
			'version' => 2
		]));

		// Orphaned step with document and new version (keep)
		$this->stepMapper->insert(Step::fromParams([
			'id' => 101,
			'sessionId' => 99999,
			'documentId' => $document->id,
			'data' => 'ORPHANED_NEW_VERSION',
			'timestamp' => $eightDaysAgo,
			'version' => 3
		]));

		// Verify steps for document 1 and 99999
		self::assertCount(3, $this->stepMapper->find($document->id, 0));
		self::assertCount(1, $this->stepMapper->find(99999, 0));

		// Delete orphaned steps older than 7 days
		$sevenDays = 7 * 24 * 60 * 60;
		$deletedCount = $this->sessionMapper->deleteOrphanedSteps($sevenDays);
		self::assertEquals(2, $deletedCount);
	}

	public function testFindDocumentIdsWithContactSince(): void {
		$now = time();
		$lastContacts = [
			101 => [$now - 400],
			102 => [$now - 400, $now],
			103 => [$now - 2000],
			104 => [$now - 2000, $now - 400],
		];
		foreach ($lastContacts as $documentId => $contacts) {
			$this->sessionMapper->deleteByDocumentId($documentId);
			foreach ($contacts as $lastContact) {
				$this->sessionMapper->insert(Session::fromParams([
					'userId' => 'admin',
					'documentId' => $documentId,
					'lastContact' => $lastContact,
					'token' => uniqid(),
					'color' => '00ff00',
				]));
			}
		}

		$documentIds = array_intersect(
			$this->sessionMapper->findDocumentIdsWithContactSince($now - 1000),
			['101', '102', '103', '104'],
		);

		self::assertEqualsCanonicalizing(['101', '102', '104'], $documentIds);
	}

	public function testHasContactSince(): void {
		$this->sessionMapper->deleteByDocumentId('105');
		$this->sessionMapper->insert(Session::fromParams([
			'userId' => 'admin',
			'documentId' => '105',
			'lastContact' => 1000,
			'token' => uniqid(),
			'color' => '00ff00',
		]));

		self::assertTrue($this->sessionMapper->hasContactSince('105', 1000));
		self::assertFalse($this->sessionMapper->hasContactSince('105', 1001));
		self::assertFalse($this->sessionMapper->hasContactSince('106', 0));
	}

	public function testGetLatestStepTimestamp(): void {
		$this->stepMapper->deleteAll('107');
		self::assertNull($this->stepMapper->getLatestTimestamp('107'));
		foreach ([2000, 1000] as $timestamp) {
			$this->stepMapper->insert(Step::fromParams([
				'sessionId' => 1,
				'documentId' => '107',
				'data' => 'YJSDATA',
				'version' => Step::VERSION_STORED_IN_ID,
				'timestamp' => $timestamp,
			]));
		}

		self::assertSame(1000, $this->stepMapper->getLatestTimestamp('107'));
		$this->stepMapper->deleteAll('107');
	}

	public function testHasContactSinceExceptUser(): void {
		$this->sessionMapper->deleteByDocumentId('108');
		foreach (['alice', null] as $userId) {
			$this->sessionMapper->insert(Session::fromParams([
				'userId' => $userId,
				'guestName' => $userId === null ? 'Guest' : null,
				'documentId' => '108',
				'lastContact' => $userId === null ? 1000 : 2000,
				'token' => uniqid(),
				'color' => '00ff00',
			]));
		}

		self::assertTrue($this->sessionMapper->hasContactSince('108', 1500));
		self::assertFalse($this->sessionMapper->hasContactSince('108', 1500, 'alice'));
		self::assertTrue($this->sessionMapper->hasContactSince('108', 900, 'alice'), 'guests count as others');
		self::assertTrue($this->sessionMapper->hasContactSince('108', 1500, 'bob'));
		$this->sessionMapper->deleteByDocumentId('108');
	}
}
