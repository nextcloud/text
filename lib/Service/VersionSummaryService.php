<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Service;

use OCA\Text\AppInfo\Application;
use OCA\Text\Db\VersionSummary;
use OCA\Text\Db\VersionSummaryMapper;
use OCA\Text\Exception\VersionNotFoundException;
use OCA\Text\Exception\VersionSummaryException;
use OCA\Text\Model\VersionEnd;
use OCP\AppFramework\Http;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\Files\File;
use OCP\Files\NotFoundException;
use OCP\IUser;
use OCP\Lock\LockedException;
use OCP\TaskProcessing\Exception\Exception as TaskProcessingException;
use OCP\TaskProcessing\Exception\NotFoundException as TaskNotFoundException;
use OCP\TaskProcessing\IManager;
use OCP\TaskProcessing\Task;
use OCP\TaskProcessing\TaskTypes\TextToTextChat;
use Psr\Log\LoggerInterface;

/**
 * Summaries of the changes between two exact texts of a Markdown file, made
 * by the instance's AI provider in tasks without a user.
 *
 * A summary is keyed by the file and the SHA-256 of both texts, so it fits
 * every comparison of those texts, whoever asks. Looking one up reads no
 * file; starting one reads both ends and compares their hashes with the ones
 * the browser computed from what it shows, so a summary is never made from
 * other texts.
 *
 * A row outlives the core task it tracks: a row is deleted only once its task
 * is, a purge leaves rows still being started to the request starting them,
 * which checks again after storing its task, and Cleanup finds a task whose id
 * was never stored by the custom id of its row. A worker may still pick up a
 * task in the moment between scheduling it and that check.
 *
 * @psalm-type SummaryAnswer = array{
 *     state: 'absent'|'queued'|'running'|'done'|'failed',
 *     summary: string|null,
 *     error: array{code: string, message: string|null}|null,
 *     queuePosition: int|null,
 *     progress: float|null,
 *     generation: array{available: bool, reason: string|null, retryAfter: int|null}|null,
 * }
 */
class VersionSummaryService {
	private const string CUSTOM_ID_PREFIX = 'text-version-summary:';

	/** Summaries the instance may start per hour */
	public const int HOURLY_LIMIT = 60;
	/** Summaries one person may start per hour */
	public const int USER_HOURLY_LIMIT = 10;
	/** Bytes of each version a summary may read */
	public const int MAX_END_BYTES = 2_000_000;
	/** Bytes a summary may send: the changed parts of both versions and the instructions */
	public const int MAX_INPUT_BYTES = 240_000;

	private const int HOUR = 3600;
	private const int KEEP_SECONDS = 30 * 86400;
	private const int STUCK_SECONDS = 86400;
	/** How long a request may take from claiming a row to storing its task */
	private const int ORPHAN_SECONDS = 600;
	private const int BATCH = 500;

	public function __construct(
		private readonly ConfigService $configService,
		private readonly VersionAccessService $versionAccessService,
		private readonly VersionSummaryMapper $mapper,
		private readonly IManager $taskProcessing,
		private readonly ITimeFactory $timeFactory,
		private readonly LoggerInterface $logger,
	) {
	}

	/**
	 * The summary of a pair of texts, if there is one, and whether one could
	 * be started. Reads no file, writes nothing and starts nothing.
	 *
	 * @return SummaryAnswer
	 * @throws VersionSummaryException
	 */
	public function lookup(IUser $user, int $fileId, string $fromHash, string $toHash): array {
		$this->authorize($user, $fileId, $fromHash, $toHash);
		return $this->respond($user, $this->mapper->findPair($fileId, $fromHash, $toHash));
	}

	/**
	 * Start summarizing a pair of texts, or answer with the summary that is
	 * there or under way.
	 *
	 * @return SummaryAnswer
	 * @throws VersionSummaryException
	 */
	public function generate(IUser $user, int $fileId, string $from, string $to, string $fromHash, string $toHash): array {
		$file = $this->authorize($user, $fileId, $fromHash, $toHash);

		$existing = $this->mapper->findPair($fileId, $fromHash, $toHash);
		if ($existing !== null && $existing->getState() === VersionSummary::STATE_PENDING) {
			// Its task may have ended without the result being stored yet
			$this->finalize($existing);
			$existing = $this->mapper->findById($existing->getId());
		}
		if ($existing !== null && $existing->getState() !== VersionSummary::STATE_FAILED) {
			return $this->respond($user, $existing);
		}

		// None, or a failed one to try again
		$type = $this->taskType($user) ?? throw new VersionSummaryException('no_provider', Http::STATUS_SERVICE_UNAVAILABLE);
		$cap = $this->capReached($user->getUID());
		if ($cap !== null) {
			throw $cap;
		}
		if ($fromHash === $toHash) {
			throw new VersionSummaryException('no_changes', Http::STATUS_UNPROCESSABLE_ENTITY);
		}
		$request = $this->request($this->readEnds($user, $file, $from, $to, $fromHash, $toHash), $type);
		return $this->respond($user, $this->start($user, $fileId, $fromHash, $toHash, $request, $existing));
	}

	/**
	 * Check the user, the file and the hashes, in the order that reveals
	 * nothing before the user may know it.
	 *
	 * @throws VersionSummaryException
	 */
	private function authorize(IUser $user, int $fileId, string $fromHash, string $toHash): File {
		if (!$this->configService->isVersionSummariesEnabled()) {
			throw new VersionSummaryException('disabled');
		}
		if (!$this->configService->isVersionSummariesAvailableFor($user)) {
			throw new VersionSummaryException('not_found');
		}
		if (!preg_match('/^[0-9a-f]{64}$/D', $fromHash) || !preg_match('/^[0-9a-f]{64}$/D', $toHash)) {
			throw new VersionSummaryException('invalid_fingerprint', Http::STATUS_BAD_REQUEST);
		}
		try {
			return $this->versionAccessService->resolveSendableFile($user, $fileId);
		} catch (NotFoundException) {
			throw new VersionSummaryException('not_found');
		}
	}

	/**
	 * Both ends, read as they are now and checked against the hashes the
	 * browser sent
	 *
	 * @return array{from: string, to: string}
	 * @throws VersionSummaryException
	 */
	private function readEnds(IUser $user, File $file, string $from, string $to, string $fromHash, string $toHash): array {
		try {
			$versions = $this->versionAccessService->listVersions($user, $file);
		} catch (NotFoundException) {
			// The versions backend could not find the file, as for a share whose owner is gone
			throw new VersionSummaryException('not_found');
		}
		try {
			$ends = [
				'from' => $this->versionAccessService->resolveEnd($file, $versions, $from),
				'to' => $this->versionAccessService->resolveEnd($file, $versions, $to),
			];
		} catch (VersionNotFoundException) {
			throw new VersionSummaryException('version_missing');
		}
		if (!self::isOlder($ends['from'], $ends['to'])) {
			throw new VersionSummaryException('invalid_order', Http::STATUS_BAD_REQUEST);
		}
		if ((float)$ends['from']->size > self::MAX_END_BYTES || (float)$ends['to']->size > self::MAX_END_BYTES) {
			throw new VersionSummaryException('too_large', Http::STATUS_REQUEST_ENTITY_TOO_LARGE);
		}

		try {
			$texts = [
				'from' => $this->versionAccessService->read($file, $ends['from'], self::MAX_END_BYTES),
				'to' => $this->versionAccessService->read($file, $ends['to'], self::MAX_END_BYTES),
			];
		} catch (VersionNotFoundException) {
			throw new VersionSummaryException('version_missing');
		} catch (LockedException) {
			// A save holds the file; the browser asks again
			throw new VersionSummaryException('busy', Http::STATUS_SERVICE_UNAVAILABLE);
		}
		if ($texts['from'] === null || $texts['to'] === null) {
			throw new VersionSummaryException('too_large', Http::STATUS_REQUEST_ENTITY_TOO_LARGE);
		}
		if (!hash_equals($fromHash, hash('sha256', $texts['from'])) || !hash_equals($toHash, hash('sha256', $texts['to']))) {
			throw new VersionSummaryException('texts_changed', Http::STATUS_CONFLICT);
		}
		return $texts;
	}

	/**
	 * Whether one end is older than the other: the current file is the newest
	 * whatever its time, which restoring a version sets back to that version's
	 */
	private static function isOlder(VersionEnd $end, VersionEnd $other): bool {
		if ($end->id === VersionEnd::CURRENT) {
			return false;
		}
		return $other->id === VersionEnd::CURRENT || $end->mtime < $other->mtime;
	}

	/**
	 * The chat task type of the provider this user may use, if there is one
	 *
	 * @return array<string, mixed>|null
	 */
	private function taskType(IUser $user): ?array {
		return $this->taskProcessing->getAvailableTaskTypes(false, $user->getUID())[TextToTextChat::ID] ?? null;
	}

	/**
	 * The request that summarizes the changes between two texts: only the
	 * parts around the changes of a long text
	 *
	 * @param array{from: string, to: string} $texts
	 * @param array<string, mixed> $type
	 * @return array{system_prompt: string, input: string, history: list<never>, max_tokens?: int}
	 * @throws VersionSummaryException
	 */
	private function request(array $texts, array $type): array {
		if (!mb_check_encoding($texts['from'], 'UTF-8') || !mb_check_encoding($texts['to'], 'UTF-8')) {
			throw new VersionSummaryException('unsupported_encoding', Http::STATUS_UNPROCESSABLE_ENTITY);
		}
		[$before, $after] = MarkdownSectionExtractor::extract($texts['from'], $texts['to']);
		if ($before === $after) {
			throw new VersionSummaryException('no_changes', Http::STATUS_UNPROCESSABLE_ENTITY);
		}
		$request = VersionSummaryPrompt::request($before, $after);
		if (strlen($request['system_prompt']) + strlen($request['input']) > self::MAX_INPUT_BYTES) {
			throw new VersionSummaryException('too_large', Http::STATUS_REQUEST_ENTITY_TOO_LARGE);
		}
		if (!isset($type['optionalInputShape']['max_tokens'])) {
			unset($request['max_tokens']);
		}
		return $request;
	}

	/**
	 * The hourly limit a new summary would pass, if any: the instance's, then
	 * the person's; and until when. Every summary asked for counts, also one
	 * that failed: its tokens were spent.
	 *
	 * The limits count the rows of the one table that keeps the summaries.
	 * Deleting a file deletes its rows, so someone who deletes the files they
	 * summarized can start more within the hour; the rate limit on starting,
	 * 5 in 2 minutes per person, still holds.
	 */
	private function capReached(string $userId): ?VersionSummaryException {
		$now = $this->now();
		$limits = [
			['instance_cap', null, self::HOURLY_LIMIT],
			['user_cap', $userId, self::USER_HOURLY_LIMIT],
		];
		foreach ($limits as [$reason, $of, $limit]) {
			$requested = $this->mapper->countRequestedSince($now - self::HOUR, $of);
			if ($requested['count'] >= $limit) {
				return new VersionSummaryException($reason, Http::STATUS_TOO_MANY_REQUESTS, ($requested['oldest'] ?? $now) + self::HOUR);
			}
		}
		return null;
	}

	/**
	 * Claim the pair, or take over its failed row, and schedule its task
	 *
	 * @param array{system_prompt: string, input: string, history: list<never>, max_tokens?: int} $request
	 * @param VersionSummary|null $failed The failed row of the pair, to try again
	 * @throws VersionSummaryException
	 */
	private function start(IUser $user, int $fileId, string $fromHash, string $toHash, array $request, ?VersionSummary $failed): VersionSummary {
		$now = $this->now();
		if ($failed === null) {
			$row = $this->mapper->claim($fileId, $fromHash, $toHash, $user->getUID(), $now);
			if ($row === null) {
				// Another request claimed the pair meanwhile
				return $this->mapper->findPair($fileId, $fromHash, $toHash) ?? throw new VersionSummaryException('busy', Http::STATUS_SERVICE_UNAVAILABLE);
			}
		} else {
			$row = $failed;
			$oldTaskId = $row->getTaskId();
			// A row tracks one task: the old one goes first, or the row stays failed
			if ($oldTaskId !== null && !$this->deleteTask($oldTaskId, $row->getId())) {
				return $row;
			}
			// Cleanup may have detached the old task meanwhile
			if (!$this->mapper->reclaim($row->getId(), $oldTaskId, $user->getUID(), $now)
				&& ($oldTaskId === null || !$this->mapper->reclaim($row->getId(), null, $user->getUID(), $now))) {
				return $this->mapper->findById($row->getId()) ?? $row;
			}
		}

		try {
			$task = $this->schedule($request, $row->getId());
		} catch (\Throwable $e) {
			$this->logger->warning('Could not schedule a summary of changes', ['exception' => $e]);
			// Core may have stored the task before failing
			if (!$this->deleteTasksOf($row->getId())) {
				// Cleanup finds the task by its custom id while the row waits without one
				throw new VersionSummaryException('busy', Http::STATUS_SERVICE_UNAVAILABLE);
			}
			$this->mapper->finish($row->getId(), taskId: null, state: VersionSummary::STATE_FAILED, summary: null, errorCode: 'provider_failed', errorMessage: null, now: $this->now());
			return $this->mapper->findById($row->getId()) ?? $row;
		}

		if (!$this->mapper->attachTask($row->getId(), (int)$task->getId(), $this->now())) {
			// Cleanup or a purge took the row over meanwhile
			$this->deleteTask((int)$task->getId(), $row->getId());
			return $this->mapper->findById($row->getId()) ?? $row;
		}
		$row = $this->mapper->findById($row->getId()) ?? $row;

		// A purge skipped the row while it was being started: the feature or the file may be gone
		try {
			$this->assertStillAllowed($user, $fileId);
		} catch (VersionSummaryException $e) {
			$this->deleteRows([$row]);
			throw $e;
		}
		return $row;
	}

	/**
	 * Summaries are still on and the file still may be sent, as read now
	 *
	 * @throws VersionSummaryException
	 */
	private function assertStillAllowed(IUser $user, int $fileId): void {
		if (!$this->configService->isVersionSummariesEnabled(true)) {
			throw new VersionSummaryException('disabled');
		}
		try {
			$this->versionAccessService->resolveSendableFile($user, $fileId);
		} catch (NotFoundException) {
			throw new VersionSummaryException('not_found');
		}
	}

	/**
	 * Schedule a user-less chat task, paid by the instance
	 *
	 * @param array{system_prompt: string, input: string, history: list<never>, max_tokens?: int} $request
	 * @throws \Throwable
	 */
	private function schedule(array $request, int $rowId): Task {
		$task = new Task(TextToTextChat::ID, $request, Application::APP_NAME, null, self::CUSTOM_ID_PREFIX . $rowId);
		$task->setIncludeWatermark(false);
		$this->taskProcessing->scheduleTask($task);
		return $task;
	}

	/**
	 * The summary a successful task answered, or null when it cannot be shown
	 */
	private function summaryOf(Task $task): ?string {
		$answer = $task->getOutput()['output'] ?? null;
		$input = $task->getInput()['input'] ?? null;
		return is_string($answer) ? VersionSummaryPrompt::summary($answer, is_string($input) ? $input : '') : null;
	}

	/**
	 * The task of a row: the task, false when it is gone, null when the row has none
	 */
	private function taskOf(VersionSummary $row): Task|false|null {
		$taskId = $row->getTaskId();
		if ($taskId === null) {
			return null;
		}
		try {
			return $this->taskProcessing->getTask($taskId);
		} catch (TaskNotFoundException) {
			return false;
		}
	}

	/**
	 * What a finished task says, without storing it, or null while it waits or runs
	 *
	 * @return array{state: int, summary: string|null, code: string|null, message: string|null}|null
	 */
	private function outcome(Task|false $task): ?array {
		if ($task === false) {
			return ['state' => VersionSummary::STATE_FAILED, 'summary' => null, 'code' => 'task_missing', 'message' => null];
		}
		if ($task->getStatus() === Task::STATUS_SUCCESSFUL) {
			$summary = $this->summaryOf($task);
			return $summary === null
				? ['state' => VersionSummary::STATE_FAILED, 'summary' => null, 'code' => 'invalid_output', 'message' => null]
				: ['state' => VersionSummary::STATE_DONE, 'summary' => $summary, 'code' => null, 'message' => null];
		}
		return match ($task->getStatus()) {
			Task::STATUS_FAILED => ['state' => VersionSummary::STATE_FAILED, 'summary' => null, 'code' => 'provider_failed', 'message' => $task->getUserFacingErrorMessage()],
			Task::STATUS_CANCELLED => ['state' => VersionSummary::STATE_FAILED, 'summary' => null, 'code' => 'cancelled', 'message' => null],
			default => null,
		};
	}

	/**
	 * Store the outcome of a pending row's finished task, once
	 *
	 * @return Task|null The task when it still waits or runs
	 */
	private function finalize(VersionSummary $row): ?Task {
		$task = $row->getState() === VersionSummary::STATE_PENDING ? $this->taskOf($row) : null;
		if ($task === null) {
			return null;
		}
		$outcome = $this->outcome($task);
		if ($outcome === null) {
			return $task === false ? null : $task;
		}
		$this->mapper->finish($row->getId(), taskId: $row->getTaskId(), state: $outcome['state'], summary: $outcome['summary'], errorCode: $outcome['code'], errorMessage: $outcome['message'], now: $this->now());
		return null;
	}

	/**
	 * Store the outcome of a task of a summary when core says it finished.
	 * The task stays: an external app reads it back right after reporting it.
	 */
	public function onTaskFinished(Task $task): void {
		$rowId = self::summaryIdOf($task);
		$taskId = $task->getId();
		$row = $rowId === null || $taskId === null ? null : $this->mapper->findByTaskId($taskId);
		if ($row !== null && $row->getId() === $rowId) {
			$this->finalize($row);
		}
	}

	/**
	 * The summary a task of core is for, or null for any task that is not one
	 * of Text's user-less summary tasks. Reads only the task, so it can check
	 * the tasks of every app.
	 */
	public static function summaryIdOf(Task $task): ?int {
		$customId = $task->getCustomId() ?? '';
		if ($task->getUserId() !== null
			|| $task->getAppId() !== Application::APP_NAME
			|| $task->getTaskTypeId() !== TextToTextChat::ID
			|| !str_starts_with($customId, self::CUSTOM_ID_PREFIX)) {
			return null;
		}
		$id = substr($customId, strlen(self::CUSTOM_ID_PREFIX));
		return ctype_digit($id) && (string)(int)$id === $id ? (int)$id : null;
	}

	/**
	 * A row as the browser sees it, and whether a new summary could be started
	 * where there is none to show
	 *
	 * @return SummaryAnswer
	 */
	private function respond(IUser $user, ?VersionSummary $row): array {
		$answer = $this->answer($row);
		if ($answer['state'] === 'absent' || $answer['state'] === 'failed') {
			$answer['generation'] = $this->availability($user);
		}
		return $answer;
	}

	/**
	 * @return SummaryAnswer
	 */
	private function answer(?VersionSummary $row): array {
		$answer = [
			'state' => 'absent',
			'summary' => null,
			'error' => null,
			'queuePosition' => null,
			'progress' => null,
			'generation' => null,
		];
		if ($row === null) {
			return $answer;
		}

		$stored = $row->getState();
		$summary = $row->getSummary();
		$code = $row->getErrorCode();
		$message = $row->getErrorMessage();
		$task = null;
		if ($stored === VersionSummary::STATE_PENDING) {
			$task = $this->taskOf($row);
			$outcome = $task === null ? null : $this->outcome($task);
			if ($outcome !== null) {
				['state' => $stored, 'summary' => $summary, 'code' => $code, 'message' => $message] = $outcome;
			}
		}

		if ($stored === VersionSummary::STATE_DONE) {
			$answer['state'] = 'done';
			$answer['summary'] = $summary;
		} elseif ($stored === VersionSummary::STATE_FAILED) {
			$answer['state'] = 'failed';
			$answer['error'] = ['code' => $code ?? 'provider_failed', 'message' => $message];
		} elseif ($task instanceof Task && $task->getStatus() === Task::STATUS_RUNNING) {
			$answer['state'] = 'running';
			$answer['progress'] = $task->getProgress();
		} else {
			$answer['state'] = 'queued';
			$answer['queuePosition'] = $task instanceof Task ? $this->queuePosition($task) : null;
		}
		return $answer;
	}

	/**
	 * Whether a summary could be started now, and why not, as far as is known
	 * without reading the texts
	 *
	 * @return array{available: bool, reason: string|null, retryAfter: int|null}
	 */
	private function availability(IUser $user): array {
		if (!in_array(TextToTextChat::ID, $this->taskProcessing->getAvailableTaskTypeIds(false, $user->getUID()), true)) {
			return ['available' => false, 'reason' => 'no_provider', 'retryAfter' => null];
		}
		$cap = $this->capReached($user->getUID());
		if ($cap !== null) {
			return ['available' => false, 'reason' => $cap->reason, 'retryAfter' => $cap->retryAfter];
		}
		return ['available' => true, 'reason' => null, 'retryAfter' => null];
	}

	private function queuePosition(Task $task): ?int {
		try {
			return $this->taskProcessing->getTaskQueuePosition((int)$task->getId(), null);
		} catch (\Exception) {
			return null;
		}
	}

	/**
	 * Turn summaries off and remove every summary and task. A request that is
	 * starting a summary reads off again once its task is stored, and removes
	 * both.
	 *
	 * @param bool $evenIfStarting Remove rows still being started too, where no
	 *                             request is left to do it, as when Text is disabled
	 * @return bool Whether everything is gone; otherwise Cleanup removes the rest while summaries stay off
	 */
	public function turnOff(bool $evenIfStarting = false): bool {
		$this->configService->setVersionSummariesEnabled(false);
		try {
			return $this->purgeAll($evenIfStarting);
		} catch (\Throwable $e) {
			$this->logger->warning('Could not remove the summaries of changes yet', ['exception' => $e]);
			return false;
		}
	}

	/**
	 * Remove every summary and task
	 *
	 * @return bool Whether everything is gone
	 */
	private function purgeAll(bool $evenIfStarting = false): bool {
		// Past the rows that stay, so that they hold up none of the others
		$allGone = true;
		$after = 0;
		do {
			$rows = $this->mapper->findAfter($after, self::BATCH);
			$allGone = $this->deleteRows($rows, $evenIfStarting) && $allGone;
			$after = $rows === [] ? $after : $rows[array_key_last($rows)]->getId();
		} while (count($rows) === self::BATCH);
		return $allGone;
	}

	/**
	 * Remove the summaries of a file; one still being started is removed by
	 * its request, or by Cleanup once it finds the file gone
	 *
	 * @return bool Whether all are gone
	 */
	public function purgeFile(int $fileId): bool {
		$rows = $this->mapper->findByFileId($fileId);
		return $rows === [] || $this->deleteRows($rows);
	}

	/**
	 * Delete rows whose tasks are gone. A row whose task could not be removed
	 * stays, so that the next purge or Cleanup can find its task again, and so
	 * does a row still being started, whose task may not be stored yet.
	 *
	 * @param list<VersionSummary> $rows
	 * @return bool Whether every row is gone
	 */
	private function deleteRows(array $rows, bool $evenIfStarting = false): bool {
		$deleted = [];
		foreach ($rows as $row) {
			$taskId = $row->getTaskId();
			if ($taskId !== null) {
				$tasksGone = $this->deleteTask($taskId, $row->getId());
			} elseif ($row->getState() !== VersionSummary::STATE_PENDING) {
				$tasksGone = true;
			} elseif (!$evenIfStarting && $row->getCreatedAt() > $this->now() - self::ORPHAN_SECONDS) {
				$tasksGone = false;
			} else {
				// Scheduled, but its id not stored: only its custom id finds it
				$tasksGone = $this->deleteTasksOf($row->getId());
			}
			if ($tasksGone) {
				$deleted[] = $row->getId();
			}
		}
		$this->mapper->deleteByIds($deleted);
		return count($deleted) === count($rows);
	}

	/**
	 * The periodic part: finish, recover, expire and delete
	 */
	public function cleanup(): void {
		$now = $this->now();
		// As stored: a cron or worker process may have read it before an admin changed it
		if (!$this->configService->isVersionSummariesEnabled(true)) {
			$this->purgeAll();
			return;
		}

		foreach ($this->mapper->findPendingWithTask(self::BATCH) as $row) {
			// One task core cannot load stops neither the others nor the rest of the cleanup
			try {
				$running = $this->finalize($row);
				if ($running !== null && $row->getUpdatedAt() < $now - self::STUCK_SECONDS && $this->deleteTask((int)$row->getTaskId(), $row->getId())) {
					$this->mapper->finish($row->getId(), taskId: $row->getTaskId(), state: VersionSummary::STATE_FAILED, summary: null, errorCode: 'timeout', errorMessage: null, now: $now);
				}
			} catch (\Exception $e) {
				$this->logger->warning('Could not check the task of a summary of changes', ['exception' => $e]);
			}
		}
		// A request that stopped between scheduling the task and storing its id
		foreach ($this->mapper->findPendingWithoutTaskBefore($now - self::ORPHAN_SECONDS, self::BATCH) as $row) {
			if ($this->deleteTasksOf($row->getId())) {
				$this->mapper->finish($row->getId(), taskId: null, state: VersionSummary::STATE_FAILED, summary: null, errorCode: 'task_missing', errorMessage: null, now: $now);
			}
		}
		foreach ($this->mapper->findFinishedWithTask(self::BATCH) as $row) {
			$taskId = (int)$row->getTaskId();
			// Only this task: a retry may have replaced it meanwhile
			if ($this->deleteTask($taskId, $row->getId())) {
				$this->mapper->detachTask($row->getId(), $taskId);
			}
		}
		// Files that are gone, also with a folder or a whole storage
		$this->deleteRows([
			...$this->mapper->findCreatedBefore($now - self::KEEP_SECONDS, self::BATCH),
			...$this->mapper->findOfMissingFiles(self::BATCH),
		]);
	}

	/**
	 * Cancel and delete a task of a summary, never a task of anything else
	 *
	 * @return bool Whether it is gone
	 */
	private function deleteTask(int $taskId, int $rowId): bool {
		try {
			$task = $this->taskProcessing->getTask($taskId);
		} catch (TaskNotFoundException) {
			return true;
		} catch (TaskProcessingException $e) {
			$this->logger->warning('Could not load a summary task', ['exception' => $e]);
			return false;
		}
		// Another task under this id is none of ours to delete
		return self::summaryIdOf($task) !== $rowId || $this->removeTask($task);
	}

	/**
	 * Cancel and delete the tasks of a summary, found by its custom id
	 *
	 * @return bool Whether all are gone
	 */
	private function deleteTasksOf(int $rowId): bool {
		try {
			$tasks = $this->taskProcessing->getTasks('', TextToTextChat::ID, Application::APP_NAME, self::CUSTOM_ID_PREFIX . $rowId);
		} catch (TaskProcessingException $e) {
			$this->logger->warning('Could not list the tasks of a summary', ['exception' => $e]);
			return false;
		}
		$removed = true;
		foreach ($tasks as $task) {
			if (self::summaryIdOf($task) === $rowId) {
				$removed = $this->removeTask($task) && $removed;
			}
		}
		return $removed;
	}

	/**
	 * @return bool Whether it is gone
	 */
	private function removeTask(Task $task): bool {
		try {
			if (in_array($task->getStatus(), [Task::STATUS_SCHEDULED, Task::STATUS_RUNNING], true)) {
				$this->taskProcessing->cancelTask((int)$task->getId());
			}
			$this->taskProcessing->deleteTask($task);
			return true;
		} catch (\Exception $e) {
			$this->logger->warning('Could not delete a summary task', ['exception' => $e]);
			return false;
		}
	}

	private function now(): int {
		return $this->timeFactory->getTime();
	}
}
