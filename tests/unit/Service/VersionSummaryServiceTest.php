<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Service;

use OCA\Text\Db\VersionSummary;
use OCA\Text\Db\VersionSummaryMapper;
use OCA\Text\Exception\VersionNotFoundException;
use OCA\Text\Exception\VersionSummaryException;
use OCA\Text\Model\VersionEnd;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\Files\File;
use OCP\Files\NotFoundException;
use OCP\IDBConnection;
use OCP\IUser;
use OCP\Lock\LockedException;
use OCP\Server;
use OCP\TaskProcessing\Exception\NotFoundException as TaskNotFoundException;
use OCP\TaskProcessing\IManager;
use OCP\TaskProcessing\Task;
use OCP\TaskProcessing\TaskTypes\TextToTextChat;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\MockObject\MockObject;
use Psr\Log\LoggerInterface;
use Test\TestCase;

#[Group('DB')]
class VersionSummaryServiceTest extends TestCase {
	private const string BEFORE = "# Plan\n\nThe pilot runs 2 weeks.\n";
	private const string AFTER = "# Plan\n\nThe pilot runs 3 weeks.\n";
	private const int NOW = 1_800_000_000;
	/** A storage no real file uses, for the file cache rows of these tests */
	private const int STORAGE = 987_654;

	private VersionSummaryMapper $mapper;
	private IUser&MockObject $user;
	private File&MockObject $file;
	private VersionSummaryService $service;
	private int $fileId;

	/** @var array<string, string> Bytes of each end */
	private array $contents = ['1000' => self::BEFORE, 'current' => self::AFTER];
	/** When the current file was last written: restoring a version sets it to that version's time */
	private int $currentMtime = 2000;
	private int $now = self::NOW;
	private bool $enabled = true;
	private bool $sendable = true;
	/** What the versions backend throws, if anything */
	private ?\Exception $failure = null;
	/** Whether a save holds the lock of the current file */
	private bool $locked = false;
	private int $listings = 0;
	private int $reads = 0;

	/** @var array<string, array<string, mixed>> The task types of the provider */
	private array $types = [TextToTextChat::ID => ['optionalInputShape' => []]];
	/** @var array<int, Task> Tasks core holds, by id */
	private array $stored = [];
	private int $nextTaskId = 100;
	/** @var \Closure(Task): void How core schedules a task */
	private \Closure $schedule;
	/** How many deletions of a task fail from now on */
	private int $deleteFailures = 0;
	/** @var list<int> Tasks core cannot load */
	private array $broken = [];
	/** @var \Closure(Task): void|null What else happens when core deletes a task */
	private ?\Closure $onDelete = null;

	protected function setUp(): void {
		parent::setUp();
		$this->clearTables();
		$this->fileId = $this->addFile('files/plan.md');
		$this->schedule = $this->store(...);

		$this->user = $this->user('alice');
		$this->file = $this->createMock(File::class);
		$this->file->method('getId')->willReturn($this->fileId);
		$this->file->method('getMTime')->willReturn(2000);
		$this->mapper = Server::get(VersionSummaryMapper::class);
		$this->service = $this->serviceWith();
	}

	protected function tearDown(): void {
		$this->clearTables();
		parent::tearDown();
	}

	/**
	 * @param ?\Closure(bool): bool $enabled Whether summaries are on, as cached or read fresh
	 */
	private function serviceWith(?VersionSummaryMapper $mapper = null, ?\Closure $enabled = null): VersionSummaryService {
		$config = $this->createMock(ConfigService::class);
		$config->method('isVersionSummariesEnabled')->willReturnCallback($enabled ?? fn () => $this->enabled);
		$config->method('isVersionSummariesAvailableFor')->willReturnCallback(fn (IUser $user) => $this->enabled && $user->getBackendClassName() !== 'Guests');
		$config->method('setVersionSummariesEnabled')->willReturnCallback(function (bool $enabled): void {
			$this->enabled = $enabled;
		});

		$access = $this->createMock(VersionAccessService::class);
		$access->method('resolveSendableFile')->willReturnCallback(fn () => $this->sendable ? $this->file : throw new NotFoundException());
		$access->method('listVersions')->willReturnCallback(function (): array {
			$this->listings++;
			return $this->failure === null ? [
				new VersionEnd('current', $this->currentMtime, strlen($this->contents['current']), '', 'bob', 'Bob', null),
				new VersionEnd('1000', 1000, strlen($this->contents['1000']), '', null, null, null),
			] : throw $this->failure;
		});
		$access->method('resolveEnd')->willReturnCallback(function (File $file, array $versions, string $id): VersionEnd {
			foreach ($versions as $end) {
				if ($end->id === $id) {
					return $end;
				}
			}
			throw new VersionNotFoundException($id);
		});
		$access->method('read')->willReturnCallback(function (File $file, VersionEnd $end, int $max): ?string {
			$this->reads++;
			if ($this->locked) {
				throw new LockedException('plan.md');
			}
			return strlen($this->contents[$end->id]) > $max ? null : $this->contents[$end->id];
		});

		$tasks = $this->createMock(IManager::class);
		$tasks->method('getAvailableTaskTypes')->willReturnCallback(fn () => $this->types);
		$tasks->method('getAvailableTaskTypeIds')->willReturnCallback(fn () => array_keys($this->types));
		$tasks->method('scheduleTask')->willReturnCallback(fn (Task $task) => ($this->schedule)($task));
		$tasks->method('getTaskQueuePosition')->willReturn(3);
		$tasks->method('getTask')->willReturnCallback(fn (int $id) => match (true) {
			in_array($id, $this->broken, true) => throw new \OCP\TaskProcessing\Exception\Exception('Could not decode the task'),
			default => $this->stored[$id] ?? throw new TaskNotFoundException(),
		});
		$tasks->method('getTasks')->willReturnCallback(fn (?string $userId, ?string $type, ?string $appId, ?string $customId) => array_values(array_filter(
			$this->stored,
			fn (Task $task) => $task->getAppId() === $appId && $task->getCustomId() === $customId,
		)));
		$tasks->method('cancelTask')->willReturnCallback(function (int $id): void {
			$this->stored[$id]->setStatus(Task::STATUS_CANCELLED);
		});
		$tasks->method('deleteTask')->willReturnCallback(function (Task $task): void {
			if ($this->deleteFailures-- > 0) {
				throw new \RuntimeException('database busy');
			}
			unset($this->stored[$task->getId()]);
			$this->onDelete?->__invoke($task);
		});

		$time = $this->createMock(ITimeFactory::class);
		$time->method('getTime')->willReturnCallback(fn () => $this->now);
		return new VersionSummaryService($config, $access, $mapper ?? $this->mapper, $tasks, $time, $this->createMock(LoggerInterface::class));
	}

	private function clearTables(): void {
		$db = Server::get(IDBConnection::class);
		$db->getQueryBuilder()->delete('text_version_summaries')->executeStatement();
		$qb = $db->getQueryBuilder();
		$qb->delete('filecache')->where($qb->expr()->eq('storage', $qb->createNamedParameter(self::STORAGE, IQueryBuilder::PARAM_INT)))->executeStatement();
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

	private function user(string $uid, string $backend = 'Database'): IUser&MockObject {
		$user = $this->createMock(IUser::class);
		$user->method('getUID')->willReturn($uid);
		$user->method('getBackendClassName')->willReturn($backend);
		return $user;
	}

	private function store(Task $task): void {
		$task->setId($this->nextTaskId++);
		$task->setStatus(Task::STATUS_SCHEDULED);
		$this->stored[$task->getId()] = $task;
	}

	private static function hash(string $text): string {
		return hash('sha256', $text);
	}

	private function lookup(?IUser $user = null): array {
		return $this->service->lookup($user ?? $this->user, $this->fileId, self::hash(self::BEFORE), self::hash(self::AFTER));
	}

	private function generate(?IUser $user = null, string $after = self::AFTER): array {
		$this->contents['current'] = $after;
		return $this->service->generate($user ?? $this->user, $this->fileId, '1000', 'current', self::hash(self::BEFORE), self::hash($after));
	}

	private function refused(callable $call): VersionSummaryException {
		try {
			$call();
		} catch (VersionSummaryException $e) {
			return $e;
		}
		$this->fail('Expected a refusal');
	}

	private function row(string $after = self::AFTER): ?VersionSummary {
		return $this->mapper->findPair($this->fileId, self::hash(self::BEFORE), self::hash($after));
	}

	/**
	 * Summaries asked for by a person at a time, of other pairs
	 */
	private function requestedBefore(int $count, string $userId, int $at = self::NOW): void {
		for ($i = 0; $i < $count; $i++) {
			$this->mapper->claim($this->fileId, self::hash("$userId $at $i"), self::hash("$userId $at $i changed"), $userId, $at);
		}
	}

	private function requested(?string $userId = 'alice'): int {
		return $this->mapper->countRequestedSince(0, $userId)['count'];
	}

	private function finishTask(int $id, int $status, ?string $output = null, ?string $userFacing = null): Task {
		$task = $this->stored[$id];
		$task->setStatus($status);
		$task->setOutput($output === null ? null : ['output' => $output, 'reasoning' => 'ignored']);
		$task->setUserFacingErrorMessage($userFacing);
		return $task;
	}

	public function testRefusesWhileTurnedOffOrToGuests(): void {
		$e = $this->refused(fn () => $this->lookup($this->user('guest', 'Guests')));
		$this->assertSame(['not_found', 404], [$e->reason, $e->status]);

		$this->enabled = false;
		$e = $this->refused(fn () => $this->lookup());
		$this->assertSame(['disabled', 404], [$e->reason, $e->status]);
		$this->assertSame('disabled', $this->refused(fn () => $this->generate())->reason);
	}

	public function testRefusesAFileTheUserCannotSummarize(): void {
		$this->generate();
		$this->assertSame('queued', $this->lookup()['state']);
		// Unrelated users, download-disabled shares, end-to-end encrypted folders, removed members
		$this->sendable = false;

		$this->assertSame(['not_found', 404], [$this->refused(fn () => $this->lookup())->reason, $this->refused(fn () => $this->lookup())->status]);
		$this->assertSame('not_found', $this->refused(fn () => $this->generate(after: '# Else'))->reason);
	}

	public function testRefusesMalformedFingerprints(): void {
		foreach (['abc', strtoupper(self::hash(self::AFTER)), self::hash(self::BEFORE) . "\n"] as $hash) {
			$e = $this->refused(fn () => $this->service->lookup($this->user, $this->fileId, $hash, self::hash(self::AFTER)));
			$this->assertSame(['invalid_fingerprint', 400], [$e->reason, $e->status]);
		}
	}

	public function testLooksUpWithoutReadingOrWriting(): void {
		$answer = $this->lookup();

		$this->assertSame(['absent', ['available' => true, 'reason' => null, 'retryAfter' => null]], [$answer['state'], $answer['generation']]);
		$this->assertSame([0, 0], [$this->listings, $this->reads]);
		$this->assertNull($this->row());

		$this->generate();
		$this->assertSame(['queued', null], [$this->lookup()['state'], $this->lookup()['generation']]);
		$this->finishTask($this->row()->getTaskId(), Task::STATUS_SUCCESSFUL, "The pilot runs 3 weeks instead of 2.\n</summary>");
		// Core said it finished, the listener has not stored it yet
		$answer = $this->lookup();
		$this->assertSame(['done', 'The pilot runs 3 weeks instead of 2.', null], [$answer['state'], $answer['summary'], $answer['generation']]);
		$this->assertSame(VersionSummary::STATE_PENDING, $this->row()->getState());
	}

	public static function dataRefusedToStart(): array {
		$many = fn (string $c) => implode("\n\n", array_map(fn (int $i) => "Paragraph $i " . str_repeat($c, 100), range(1, 1500)));
		$long = implode("\n\n", array_map(fn (int $i) => "## Section $i\n\n" . str_repeat("Text of section $i. ", 40), range(1, 100)));
		return [
			'a version that is gone' => ['version_missing', 404, 'gone'],
			'the newer end first' => ['invalid_order', 400, 'swapped'],
			'a save holds the file' => ['busy', 503, 'locked'],
			// LegacyVersionsBackend, for a share whose owner is gone
			'the versions backend cannot find the file' => ['not_found', 404, 'no backend'],
			'the current file saved since it was loaded' => ['texts_changed', 409, 'saved since'],
			'identical texts' => ['no_changes', 422, '', self::BEFORE, self::BEFORE],
			'only the line endings of a long text' => ['no_changes', 422, '', $long, str_replace("\n", "\r\n", $long)],
			'not UTF-8' => ['unsupported_encoding', 422, '', "# caf\xe9\n"],
			'UTF-16' => ['unsupported_encoding', 422, '', "\xff\xfe#\x00 \x00A\x00"],
			'changes too many to send' => ['too_large', 413, '', $many('a'), $many('b')],
		];
	}

	#[DataProvider('dataRefusedToStart')]
	public function testRefusesToStart(string $reason, int $status, string $change, string $before = self::BEFORE, string $after = self::AFTER): void {
		$this->contents = ['1000' => $before, 'current' => $after];
		[$from, $to, $fromHash, $toHash] = ['1000', 'current', self::hash($before), self::hash($after)];
		match ($change) {
			'gone' => $from = '999',
			'swapped' => [$from, $to, $fromHash, $toHash] = [$to, $from, $toHash, $fromHash],
			'locked' => $this->locked = true,
			'no backend' => $this->failure = new NotFoundException('No owner'),
			'saved since' => $this->contents['current'] .= "More\n",
			'' => null,
		};

		$e = $this->refused(fn () => $this->service->generate($this->user, $this->fileId, $from, $to, $fromHash, $toHash));

		$this->assertSame([$reason, $status], [$e->reason, $e->status]);
		$this->assertSame([], $this->stored);
		$this->assertSame(0, $this->requested(null));
	}

	public function testReadsNoVersionOverTheLimit(): void {
		$e = $this->refused(fn () => $this->generate(after: str_repeat('a', VersionSummaryService::MAX_END_BYTES + 1)));

		$this->assertSame(['too_large', 413, 0], [$e->reason, $e->status, $this->reads]);
	}

	public function testTakesTheCurrentFileAsTheNewerEndAfterARestore(): void {
		// Restoring version 500 over the current file sets its mtime to 500
		$this->currentMtime = 500;

		$this->assertSame('queued', $this->generate()['state']);
	}

	public function testSchedulesOneUserlessTaskWithBothTexts(): void {
		$this->assertSame('queued', $this->generate()['state']);
		$this->assertSame('queued', $this->generate()['state']);

		$this->assertCount(1, $this->stored);
		$task = reset($this->stored);
		$this->assertSame([null, 'text', TextToTextChat::ID, false], [$task->getUserId(), $task->getAppId(), $task->getTaskTypeId(), $task->getIncludeWatermark()]);
		$this->assertSame('text-version-summary:' . $this->row()->getId(), $task->getCustomId());
		$input = $task->getInput();
		$nonce = substr($input['input'], strlen("BEFORE:\n<<<BEGIN-"), 12);
		// Without the room for the list of edits, which this provider takes no limit for
		$request = VersionSummaryPrompt::request(self::BEFORE, self::AFTER, $nonce);
		unset($request['max_tokens']);
		$this->assertSame($request, $input);
		// Rows are shared by content, so no dates or authors go to the model
		$this->assertStringNotContainsString('Bob', $input['input']);
		$this->assertSame([$task->getId(), 'alice'], [$this->row()->getTaskId(), $this->row()->getRequestedBy()]);
		$this->assertSame(1, $this->requested());
	}

	public function testLeavesRoomForTheListOfEditsWhenTheProviderTakesALimit(): void {
		$this->types = [TextToTextChat::ID => ['optionalInputShape' => ['max_tokens' => []]]];

		$this->generate();

		$this->assertSame(VersionSummaryPrompt::request(self::BEFORE, self::AFTER)['max_tokens'], reset($this->stored)->getInput()['max_tokens']);
	}

	public function testSendsOnlyThePartsAroundTheChangesOfALongText(): void {
		// About 1 MB
		$sections = array_map(fn (int $i) => "## Section $i\n\n" . str_repeat("Text of section $i. ", 40), range(1, 1200));
		$this->contents['1000'] = implode("\n\n", $sections);
		$sections[600] = "## Section 601\n\nThe pilot runs 3 weeks.";
		$this->contents['current'] = implode("\n\n", $sections);

		$this->service->generate($this->user, $this->fileId, '1000', 'current', self::hash($this->contents['1000']), self::hash($this->contents['current']));

		$input = reset($this->stored)->getInput()['input'];
		$this->assertStringContainsString("## Section 601\n\nThe pilot runs 3 weeks.", $input);
		$this->assertStringContainsString(MarkdownSectionExtractor::GAP, $input);
		$this->assertStringNotContainsString('Text of section 900.', $input);
	}

	public function testReportsWhatCoreSaysOfAPendingTask(): void {
		$this->generate();
		$this->assertSame(['queued', 3, null], [$this->lookup()['state'], $this->lookup()['queuePosition'], $this->lookup()['progress']]);
		$task = $this->stored[$this->row()->getTaskId()];
		$task->setStatus(Task::STATUS_RUNNING);
		$task->setProgress(0.4);

		$answer = $this->lookup();

		$this->assertSame(['running', null, 0.4], [$answer['state'], $answer['queuePosition'], $answer['progress']]);
	}

	public static function dataFinishedTasks(): array {
		return [
			'a summary' => [Task::STATUS_SUCCESSFUL, "The pilot runs 3 weeks instead of 2.\n</summary>", null, ['done', 'The pilot runs 3 weeks instead of 2.', null]],
			'an answer it cannot show' => [Task::STATUS_SUCCESSFUL, 'The pilot runs 3 weeks instead of 2.', null, ['failed', null, ['code' => 'invalid_output', 'message' => null]]],
			'the provider\'s own message' => [Task::STATUS_FAILED, null, 'The provider is over its quota.', ['failed', null, ['code' => 'provider_failed', 'message' => 'The provider is over its quota.']]],
		];
	}

	#[DataProvider('dataFinishedTasks')]
	public function testStoresWhatTheTaskAnsweredWhenItFinishes(int $status, ?string $output, ?string $userFacing, array $expected): void {
		$this->generate();

		$this->service->onTaskFinished($this->finishTask($this->row()->getTaskId(), $status, $output, $userFacing));
		$this->stored = [];

		$answer = $this->lookup();
		$this->assertSame($expected, [$answer['state'], $answer['summary'], $answer['error']]);
		$this->assertNotSame(VersionSummary::STATE_PENDING, $this->row()->getState());
	}

	public function testChecksLinksAgainstTheTextsOfItsTask(): void {
		$after = self::AFTER . "Board: https://example.com/board/7\n";
		$this->generate(after: $after);

		$this->service->onTaskFinished($this->finishTask($this->row($after)->getTaskId(), Task::STATUS_SUCCESSFUL, "The board link https://example.com/board/7 was added.\n</summary>"));

		$this->assertSame(VersionSummary::STATE_DONE, $this->row($after)->getState());
	}

	public function testIgnoresTasksThatAreNotItsOwn(): void {
		$this->generate();
		$own = $this->finishTask($this->row()->getTaskId(), Task::STATUS_SUCCESSFUL, "Summary\n</summary>");
		$foreign = [
			new Task(TextToTextChat::ID, [], 'assistant', null, $own->getCustomId()),
			new Task(TextToTextChat::ID, [], 'text', 'alice', $own->getCustomId()),
			new Task(TextToTextChat::ID, [], 'text', null, 'something-else'),
		];
		foreach ($foreign as $task) {
			$task->setId($own->getId());
			$this->service->onTaskFinished($task);
		}

		$this->assertSame(VersionSummary::STATE_PENDING, $this->row()->getState());
	}

	public function testDropsALateResultOfASummaryThatIsGone(): void {
		$this->generate();
		$task = $this->finishTask($this->row()->getTaskId(), Task::STATUS_SUCCESSFUL, "Summary\n</summary>");
		$this->service->turnOff();

		$this->service->onTaskFinished($task);

		$this->assertNull($this->row());
	}

	public static function dataRetries(): array {
		return [
			'once its failure is stored' => [true, false],
			'before its failure is stored' => [false, false],
			// Cleanup detaches the old task while the retry removes it
			'whose task Cleanup just detached' => [true, true],
		];
	}

	#[DataProvider('dataRetries')]
	public function testTriesAFailedSummaryAgainWithANewTask(bool $stored, bool $detached): void {
		$this->generate();
		$old = $this->finishTask($this->row()->getTaskId(), Task::STATUS_FAILED);
		if ($stored) {
			$this->service->onTaskFinished($old);
		}
		$failed = $this->row();
		$this->onDelete = $detached ? fn (Task $task) => $this->mapper->detachTask($failed->getId(), (int)$task->getId()) : null;
		$bob = $this->user('bob');

		$this->assertSame('queued', $this->generate($bob)['state']);

		$this->assertSame([reset($this->stored)->getId()], array_keys($this->stored));
		$this->assertSame([reset($this->stored)->getId(), null, 'bob'], [$this->row()->getTaskId(), $this->row()->getErrorCode(), $this->row()->getRequestedBy()]);
		// Counted for whoever asked again
		$this->assertSame([0, 1], [$this->requested(), $this->requested('bob')]);
	}

	public function testStartsNothingWhenTheTaskSucceededBeforeItsResultWasStored(): void {
		$this->generate();
		$this->finishTask($this->row()->getTaskId(), Task::STATUS_SUCCESSFUL, "The pilot runs 3 weeks.\n</summary>");

		$this->assertSame('done', $this->generate()['state']);
		$this->assertSame([VersionSummary::STATE_DONE, 1], [$this->row()->getState(), count($this->stored)]);
	}

	public function testKeepsStoredSummariesWithoutAProvider(): void {
		$this->generate();
		$this->service->onTaskFinished($this->finishTask($this->row()->getTaskId(), Task::STATUS_SUCCESSFUL, "Summary\n</summary>"));
		$this->types = [];

		$this->assertSame('done', $this->lookup()['state']);
		$e = $this->refused(fn () => $this->generate(after: '# Else'));
		$this->assertSame(['no_provider', 503], [$e->reason, $e->status]);
		$this->assertSame(['available' => false, 'reason' => 'no_provider', 'retryAfter' => null], $this->service->lookup($this->user, $this->fileId, self::hash(self::BEFORE), self::hash('# Else'))['generation']);
	}

	public function testLimitsEachPersonForOneHourWithinTheInstanceLimit(): void {
		$this->requestedBefore(VersionSummaryService::USER_HOURLY_LIMIT, 'alice');

		$e = $this->refused(fn () => $this->generate());
		$this->assertSame(['user_cap', 429, self::NOW + 3600], [$e->reason, $e->status, $e->retryAfter]);
		$this->assertSame(['available' => false, 'reason' => 'user_cap', 'retryAfter' => self::NOW + 3600], $this->lookup()['generation']);
		$this->assertSame('queued', $this->generate($this->user('bob'))['state']);

		$this->now = self::NOW + 3600;
		$this->assertSame('queued', $this->generate(after: '# Else')['state']);
	}

	public function testStopsAtTheInstanceLimit(): void {
		$this->requestedBefore(1, 'bob', self::NOW - 600);
		$this->requestedBefore(VersionSummaryService::HOURLY_LIMIT - 1, 'carol');

		$e = $this->refused(fn () => $this->generate());

		$this->assertSame(['instance_cap', 429, self::NOW - 600 + 3600], [$e->reason, $e->status, $e->retryAfter]);
		$this->assertSame([null, []], [$this->row(), $this->stored]);
		$this->assertSame(['available' => false, 'reason' => 'instance_cap', 'retryAfter' => self::NOW - 600 + 3600], $this->lookup()['generation']);
	}

	public function testKeepsTheErrorOfAFailedSummaryWhenTheLimitStopsTheRetry(): void {
		$this->generate();
		$this->service->onTaskFinished($this->finishTask($this->row()->getTaskId(), Task::STATUS_FAILED, null, 'Quota'));
		$this->requestedBefore(VersionSummaryService::HOURLY_LIMIT, 'bob');

		$this->assertSame('instance_cap', $this->refused(fn () => $this->generate())->reason);
		$this->assertSame(['failed', ['code' => 'provider_failed', 'message' => 'Quota']], [$this->lookup()['state'], $this->lookup()['error']]);
	}

	public function testRemovesATaskCoreStoredBeforeFailingToSchedule(): void {
		$this->schedule = function (Task $task): void {
			$this->store($task);
			throw new \RuntimeException('job list unavailable');
		};

		$answer = $this->generate();

		$this->assertSame(['failed', 'provider_failed', []], [$answer['state'], $answer['error']['code'], $this->stored]);
		$this->assertSame(['available' => true, 'reason' => null, 'retryAfter' => null], $answer['generation']);
	}

	public function testLeavesATaskCoreStoredButCouldNotRemoveToCleanup(): void {
		$this->schedule = function (Task $task): void {
			$this->store($task);
			throw new \RuntimeException('job list unavailable');
		};
		$this->deleteFailures = 1;

		$e = $this->refused(fn () => $this->generate());

		$this->assertSame(['busy', 503], [$e->reason, $e->status]);

		$this->assertSame([VersionSummary::STATE_PENDING, null, 1], [$this->row()->getState(), $this->row()->getTaskId(), count($this->stored)]);
		$this->now = self::NOW + 601;
		$this->service->cleanup();
		$this->assertSame([VersionSummary::STATE_FAILED, 'task_missing', []], [$this->row()->getState(), $this->row()->getErrorCode(), $this->stored]);
	}

	public function testKeepsAFailedSummaryWhoseOldTaskCouldNotBeRemoved(): void {
		$this->generate();
		$old = $this->finishTask($this->row()->getTaskId(), Task::STATUS_FAILED);
		$this->service->onTaskFinished($old);
		$this->deleteFailures = 1;

		$this->assertSame('failed', $this->generate()['state']);

		$this->assertSame([$old->getId()], array_keys($this->stored));
		$this->assertSame($old->getId(), $this->row()->getTaskId());
	}

	public static function dataNoLongerAllowed(): array {
		return [
			'turned off' => ['enabled', 'disabled'],
			'the file no longer sendable' => ['sendable', 'not_found'],
		];
	}

	#[DataProvider('dataNoLongerAllowed')]
	public function testTakesItsTaskBackWhenNoLongerAllowedWhileScheduling(string $property, string $reason): void {
		// A purge left the row to this request while it was being started
		$this->schedule = function (Task $task) use ($property): void {
			$this->store($task);
			$this->{$property} = false;
		};

		$this->assertSame($reason, $this->refused(fn () => $this->generate())->reason);

		$this->assertSame([null, []], [$this->row(), $this->stored]);
	}

	public function testLeavesTheSummaryAnotherRequestStarted(): void {
		// Another request claims the pair and schedules its task just before this one
		$mapper = new class(Server::get(IDBConnection::class), $this) extends VersionSummaryMapper {
			public function __construct(
				IDBConnection $db,
				private readonly VersionSummaryServiceTest $test,
			) {
				parent::__construct($db);
			}

			public function claim(int $fileId, string $fromHash, string $toHash, string $userId, int $now): ?VersionSummary {
				$row = parent::claim($fileId, $fromHash, $toHash, 'bob', $now);
				$this->test->scheduleFor($row);
				return null;
			}
		};

		$this->assertSame('queued', $this->serviceWith($mapper)->generate($this->user, $this->fileId, '1000', 'current', self::hash(self::BEFORE), self::hash(self::AFTER))['state']);

		$this->assertSame([777], array_keys($this->stored));
		$this->assertSame(777, $this->row()->getTaskId());
	}

	public function scheduleFor(VersionSummary $row): void {
		$task = new Task(TextToTextChat::ID, ['input' => ''], 'text', null, 'text-version-summary:' . $row->getId());
		$task->setId(777);
		$task->setStatus(Task::STATUS_SCHEDULED);
		$this->stored[777] = $task;
		$this->mapper->attachTask($row->getId(), 777, $this->now);
	}

	public function testPurgesSummariesAndTasksWhenTurnedOff(): void {
		$this->generate();
		$enabledWhileRemoving = null;
		$this->onDelete = function () use (&$enabledWhileRemoving): void {
			$enabledWhileRemoving = $this->enabled;
		};

		$this->assertTrue($this->service->turnOff());

		// Stored first, so that a start under way reads it once its task is stored
		$this->assertFalse($enabledWhileRemoving);
		$this->assertSame([null, []], [$this->row(), $this->stored]);
	}

	public function testLeavesARowBeingStartedToItsRequest(): void {
		// Claimed, its task not stored yet
		$this->mapper->claim($this->fileId, self::hash(self::BEFORE), self::hash(self::AFTER), 'bob', self::NOW - 599);

		$this->assertFalse($this->service->purgeFile($this->fileId));
		$this->assertFalse($this->service->turnOff());
		$this->assertNotNull($this->row());
		// Disabling Text leaves no request to remove it
		$this->assertTrue($this->service->turnOff(true));
		$this->assertNull($this->row());

		// A request that stopped before storing its task
		$this->mapper->claim($this->fileId, self::hash(self::BEFORE), self::hash(self::AFTER), 'bob', self::NOW - 600);
		$this->assertTrue($this->service->purgeFile($this->fileId));
		$this->assertNull($this->row());
	}

	public function testKeepsASummaryWhoseTaskCouldNotBeRemoved(): void {
		$this->generate();
		$taskId = $this->row()->getTaskId();
		$this->deleteFailures = 1;

		$this->assertFalse($this->service->turnOff());
		$this->assertSame([$taskId, [$taskId]], [$this->row()->getTaskId(), array_keys($this->stored)]);

		$this->assertTrue($this->service->turnOff());
		$this->assertSame([null, []], [$this->row(), $this->stored]);
	}

	public function testPurgesTheSummariesOfDeletedFiles(): void {
		$this->generate();

		$this->assertTrue($this->service->purgeFile($this->fileId + 1));
		$this->assertNotNull($this->row());
		$this->assertTrue($this->service->purgeFile($this->fileId));
		$this->assertSame([null, []], [$this->row(), $this->stored]);
	}

	public function testRecoversATaskWhoseIdWasNeverStored(): void {
		$row = $this->mapper->claim($this->fileId, self::hash(self::BEFORE), self::hash(self::AFTER), 'alice', self::NOW);
		$this->store($orphan = new Task(TextToTextChat::ID, [], 'text', null, 'text-version-summary:' . $row->getId()));
		// A user's own task that happens to carry the same ids stays
		$this->store($users = new Task(TextToTextChat::ID, [], 'text', 'alice', 'text-version-summary:' . $row->getId()));
		$this->now = self::NOW + 601;

		$this->service->cleanup();

		$this->assertSame([$users->getId()], array_keys($this->stored));
		$this->assertSame(['failed', 'task_missing'], [$this->lookup()['state'], $this->lookup()['error']['code']]);
	}

	public function testCleanupFinishesStuckAndOldSummaries(): void {
		$this->generate();
		$this->now += 86_400;
		$this->service->cleanup();
		$this->assertSame('queued', $this->lookup()['state']);

		$this->now += 1;
		$this->service->cleanup();
		$this->assertSame(['failed', 'timeout', []], [$this->lookup()['state'], $this->lookup()['error']['code'], $this->stored]);

		$this->now += 30 * 86_400;
		$this->service->cleanup();
		$this->assertNull($this->row());
	}

	public function testCleanupStoresFinishedTasksAndDeletesThem(): void {
		$this->generate();
		$this->finishTask($this->row()->getTaskId(), Task::STATUS_SUCCESSFUL, "Summary\n</summary>");
		// Another app's task stays
		$this->store($other = new Task(TextToTextChat::ID, [], 'text', 'alice', 'assistant-thing'));

		$this->service->cleanup();
		$this->assertSame(VersionSummary::STATE_DONE, $this->row()->getState());
		$this->service->cleanup();

		$this->assertSame([null, [$other->getId()]], [$this->row()->getTaskId(), array_keys($this->stored)]);
		$this->assertSame('done', $this->lookup()['state']);
	}

	public function testCleanupReadsTheSwitchAsStored(): void {
		$this->generate();
		// A cron or worker process that read the switch before an admin turned summaries on
		$this->serviceWith(enabled: fn (bool $fresh = false) => $fresh)->cleanup();

		$this->assertNotNull($this->row());

		$this->enabled = false;
		$this->service->cleanup();
		$this->assertSame([null, []], [$this->row(), $this->stored]);
	}

	public static function dataTaskItCannotLoad(): array {
		return [
			'storing finished tasks' => ['cleanup'],
			'turning off' => ['purge'],
			'deleting old summaries' => ['sweep'],
		];
	}

	#[DataProvider('dataTaskItCannotLoad')]
	public function testGoesOnPastATaskItCannotLoad(string $step): void {
		$this->generate();
		if ($step === 'sweep') {
			$this->service->onTaskFinished($this->finishTask($this->row()->getTaskId(), Task::STATUS_SUCCESSFUL, "Summary\n</summary>"));
		}
		$broken = $this->row()->getTaskId();
		$this->broken[] = $broken;
		$this->generate(after: '# Else');
		match ($step) {
			'cleanup' => $this->finishTask($this->row('# Else')->getTaskId(), Task::STATUS_SUCCESSFUL, "Summary\n</summary>"),
			'sweep' => $this->now += 31 * 86_400,
			'purge' => null,
		};

		$step === 'purge' ? $this->assertFalse($this->service->turnOff()) : $this->service->cleanup();

		// The row stays, so the next purge or Cleanup can find its task again
		$this->assertSame([$broken, [$broken]], [$this->row()?->getTaskId(), array_keys($this->stored)]);
		$step === 'cleanup'
			? $this->assertSame(VersionSummary::STATE_DONE, $this->row('# Else')->getState())
			: $this->assertNull($this->row('# Else'));
	}

	public function testPurgeGoesOnPastAFullBatchThatKeepsARow(): void {
		// A batch is 500 rows; the first holds a task core cannot load
		$first = $this->mapper->claim($this->fileId, self::hash('0'), self::hash('0 changed'), 'alice', self::NOW);
		$this->mapper->attachTask($first->getId(), 999, self::NOW);
		$this->broken[] = 999;
		$this->requestedBefore(500, 'alice', self::NOW - 601);

		$this->assertFalse($this->service->turnOff());

		$this->assertSame([$first->getId()], array_map(fn (VersionSummary $row) => $row->getId(), $this->mapper->findByFileId($this->fileId)));
	}
}
