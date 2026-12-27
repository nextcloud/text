<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2019 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Service;

use Exception;
use InvalidArgumentException;
use OCA\NotifyPush\Queue\IQueue;
use OCA\Text\Context\ContextManager;
use OCA\Text\Context\FileContext;
use OCA\Text\Context\IContext;
use OCA\Text\Context\ILockingContext;
use OCA\Text\Context\NewSessionData;
use OCA\Text\Db\Document;
use OCA\Text\Db\Session;
use OCA\Text\Exception\DocumentLockedException;
use OCA\Text\Exception\DocumentSaveConflictException;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\DataResponse;
use OCP\Files\InvalidPathException;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\IL10N;
use OCP\IUser;
use OCP\Share\IShare;
use Psr\Log\LoggerInterface;
use RuntimeException;

class ApiService {
	public function __construct(
		private readonly ConfigService $configService,
		private readonly ContextManager $contextManager,
		private readonly SessionService $sessionService,
		private readonly DocumentService $documentService,
		private readonly LoggerInterface $logger,
		private readonly IL10N $l10n,
		private readonly ?IQueue $queue,
	) {
	}

	public function create(IContext $context, ?string $baseVersionEtag, ?string $guestName = null): DataResponse {
		try {
			$newDocument = $context->buildDocument();
		} catch (NotFoundException $e) {
			return new DataResponse(['error' => $e->getMessage()], Http::STATUS_NOT_FOUND);
		} catch (NotPermittedException $e) {
			return new DataResponse(['error' => $e->getMessage()], Http::STATUS_FORBIDDEN);
		}

		try {
			$document = $this->documentService->getOrCreateDocument($newDocument);
			$documentId = $document->id;
			if ($documentId === null) {
				throw new RuntimeException('Persisted document must have an id.');
			}
		} catch (Exception $e) {
			$this->logger->error($e->getMessage(), ['exception' => $e]);
			return new DataResponse(['error' => 'Failed to create the document session'], Http::STATUS_INTERNAL_SERVER_ERROR);
		}
		$documentData = $this->documentService->getDocumentData($documentId, $document);

		if ($baseVersionEtag !== null && $baseVersionEtag !== $document->getBaseVersionEtag()) {
			$error = $this->l10n->t('Editing session has expired. Please reload the page.');
			return new DataResponse(['error' => $error], Http::STATUS_PRECONDITION_FAILED);
		}

		$sessionInfo = $context->prepareSession();
		if ($documentData->documentState === null) {
			$this->logger->debug('Sending content for ' . $document->toString());
			// The stored document can belong to a newer content than the one this request has read
			if ($context instanceof FileContext && $document->getChecksum() !== $newDocument->getChecksum()) {
				$context->forgetContent();
			}
			$sessionInfo->content = $context->loadContent();
		}

		$this->sessionService->removeInactiveSessionsWithoutSteps($documentId);
		$session = $this->sessionService->initSession($documentId, $guestName);
		$displayName = $this->sessionService->getNameForSession($session);

		$newSession = new NewSessionData(
			documentData: $documentData,
			sessionInfo: $sessionInfo,
			session: $session,
			displayName: $displayName,
		);

		return new DataResponse(
			$newSession->jsonSerialize()
		);
	}

	public function close(string $documentId, int $sessionId, string $sessionToken, IShare|IUser $auth): DataResponse {
		$this->sessionService->closeSession($documentId, $sessionId, $sessionToken);
		$this->sessionService->removeInactiveSessionsWithoutSteps($documentId);
		if (!$this->sessionService->hasRecentlyActiveSessions($documentId)) {
			$document = $this->documentService->getDocument($documentId);
			if ($document !== null) {
				$type = $document->getContextType();
				$id = $document->getContextId();
				try {
					$context = $this->contextManager->getContext($type, $id, $auth);
					$context->cleanup();
				} catch (NotFoundException|NotPermittedException $e) {
					$this->logger->info('Could not clean up context after closing the last session', ['exception' => $e]);
				}
			}
		}
		return new DataResponse([]);
	}

	/**
	 * @throws NotFoundException
	 */
	public function push(Session $session, Document $document, int $version, array $steps, string $awareness, ?int $recoveryAttempt, IShare|IUser $auth): DataResponse {
		if ($document->id === null) {
			throw new RuntimeException('Document needs to have an id to push.');
		}
		try {
			$session = $this->sessionService->updateSessionAwareness($session, $awareness);
		} catch (DoesNotExistException $e) {
			// Session was removed in the meantime. #3875
			return new DataResponse(['error' => $this->l10n->t('Editing session has expired. Please reload the page.')], Http::STATUS_PRECONDITION_FAILED);
		}
		try {
			$result = $this->documentService->addStep($document, $session, $steps, $version, $recoveryAttempt, $auth);
			$this->addToPushQueue($document->id, [$awareness, ...array_values($steps)]);
		} catch (InvalidArgumentException $e) {
			return new DataResponse(['error' => $e->getMessage()], Http::STATUS_UNPROCESSABLE_ENTITY);
		} catch (DoesNotExistException) {
			// Either no write access or session was removed in the meantime (#3875).
			return new DataResponse(['error' => $this->l10n->t('Editing session has expired. Please reload the page.')], Http::STATUS_PRECONDITION_FAILED);
		} catch (NotPermittedException) {
			return new DataResponse(['error' => $this->l10n->t('This document is read-only.')], Http::STATUS_FORBIDDEN);
		} catch (DocumentLockedException $e) {
			return new DataResponse([
				'error' => $this->l10n->t('This file is currently locked.'),
				'lock' => $e->getLock(),
			], Http::STATUS_LOCKED);
		}
		return new DataResponse($result);
	}

	private function addToPushQueue(string $documentId, array $steps): void {
		if ($this->queue === null || !$this->configService->isNotifyPushSyncEnabled()) {
			return;
		}

		$sessions = $this->sessionService->getActiveSessions($documentId);
		$userIds = array_values(array_filter(array_unique(
			array_map(fn ($session): ?string => $session['userId'], $sessions)
		)));
		foreach ($userIds as $userId) {
			$this->queue->push('notify_custom', [
				'user' => $userId,
				'message' => 'text_steps',
				'body' => [
					'documentId' => $documentId,
					'steps' => array_values(array_filter($steps)),
				],
			]);
		}
	}

	public function sync(Document $document, IShare|IUser $auth, int $version = 0): DataResponse {
		if ($document->id === null) {
			throw new RuntimeException('Document needs to have an id to sync.');
		}
		$result = [];
		try {
			$result = [
				'steps' => $this->documentService->getSteps($document->id, $version),
				'sessions' => $this->sessionService->getAllSessions($document->id),
				'document' => $document,
			];

			// ensure file is still present and accessible
			$type = $document->getContextType();
			$id = $document->getContextId();
			$context = $this->contextManager->getContext($type, $id, $auth);
			$result['readOnly'] = $context->isReadOnly();
			if ($context instanceof ILockingContext) {
				$result['lock'] = $context->getLock();
			}
		} catch (NotPermittedException|NotFoundException|InvalidPathException $e) {
			$this->logger->info($e->getMessage(), ['exception' => $e]);
			return new DataResponse([
				'message' => 'File not found'
			], Http::STATUS_NOT_FOUND);
		} catch (DoesNotExistException $e) {
			$this->logger->info($e->getMessage(), ['exception' => $e]);
			return new DataResponse([
				'message' => 'Document no longer exists'
			], Http::STATUS_NOT_FOUND);
		}

		return new DataResponse($result, Http::STATUS_OK);
	}

	/**
	 * @param ?Session $closeAfterSave session to close once the changes are saved, e.g. when the page unloads
	 */
	public function save(Document $document, IShare|IUser $auth, int $version, string $autosaveContent, string $documentState, bool $force = false, bool $manualSave = false, ?Session $closeAfterSave = null): DataResponse {
		try {
			$type = $document->getContextType();
			$id = $document->getContextId();
			$context = $this->contextManager->getContext($type, $id, $auth);
		} catch (NotFoundException $e) {
			$this->logger->info($e->getMessage(), ['exception' => $e]);
			return new DataResponse([
				'message' => 'File not found'
			], Http::STATUS_NOT_FOUND);
		}

		try {
			$saved = $this->documentService->autosave($document, $context, $version, $autosaveContent, $documentState, $force, $manualSave);
		} catch (DocumentSaveConflictException $e) {
			return new DataResponse(['outsideChange' => $e->getContent()], Http::STATUS_CONFLICT);
		} catch (NotPermittedException) {
			return new DataResponse([
				'error' => $this->l10n->t('Read-only permission cannot save document changes. Please reload the page.')
			], Http::STATUS_FORBIDDEN);
		} catch (NotFoundException) {
			return new DataResponse([], Http::STATUS_NOT_FOUND);
		} catch (Exception $e) {
			$this->logger->error($e->getMessage(), ['exception' => $e]);
			return new DataResponse([
				'message' => 'Failed to autosave document'
			], Http::STATUS_INTERNAL_SERVER_ERROR);
		}

		// Keep the session if the changes were not saved, so they are not lost with it
		if ($closeAfterSave !== null && $saved->getLastSavedVersion() >= $version) {
			$this->close((string)$document->id, $closeAfterSave->getId(), $closeAfterSave->getToken(), $auth);
		}
		return new DataResponse(['document' => $saved]);
	}

	public function updateSession(Session $session, string $guestName): DataResponse {
		return new DataResponse($this->sessionService->updateSession($session, $guestName));
	}

}
