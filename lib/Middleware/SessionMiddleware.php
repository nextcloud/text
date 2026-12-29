<?php

/**
 * SPDX-FileCopyrightText: 2023 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Middleware;

use OCA\Text\AppInfo\Application;
use OCA\Text\Controller\ISessionAwareController;
use OCA\Text\Db\Document;
use OCA\Text\Exception\AccountDisabledException;
use OCA\Text\Exception\InvalidDocumentBaseVersionEtagException;
use OCA\Text\Exception\InvalidSessionException;
use OCA\Text\Exception\SchemaVersionMismatchException;
use OCA\Text\Middleware\Attribute\RequireDocumentBaseVersionEtag;
use OCA\Text\Middleware\Attribute\RequireDocumentSession;
use OCA\Text\Middleware\Attribute\RequireDocumentSessionOrUserOrShareToken;
use OCA\Text\Middleware\Attribute\RequireSchemaVersion;
use OCA\Text\Service\DocumentService;
use OCA\Text\Service\FileService;
use OCA\Text\Service\SessionService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\JSONResponse;
use OCP\AppFramework\Http\Response;
use OCP\AppFramework\Middleware;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\IL10N;
use OCP\IRequest;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\User\Exceptions\UserNotFoundException;
use ReflectionException;

class SessionMiddleware extends Middleware {
	private ?Document $document = null;

	public function __construct(
		private readonly IRequest $request,
		private readonly SessionService $sessionService,
		private readonly DocumentService $documentService,
		private readonly IUserSession $userSession,
		private readonly IL10N $l10n,
		private readonly IUserManager $userManager,
		private readonly FileService $fileService,
	) {
	}

	/**
	 * @throws ReflectionException
	 * @throws SchemaVersionMismatchException
	 * @throws InvalidDocumentBaseVersionEtagException
	 * @throws InvalidSessionException
	 * @throws AccountDisabledException
	 */
	public function beforeController(Controller $controller, string $methodName): void {
		if (!$controller instanceof ISessionAwareController) {
			return;
		}

		$runtimeDigest = $this->request->getParam('runtimeDigest');
		if ($runtimeDigest !== null && $methodName !== 'close'
			&& (!is_string($runtimeDigest) || !(new \OCA\Text\Service\RuntimeManifest())->matches($runtimeDigest))) {
			throw new InvalidDocumentBaseVersionEtagException();
		}

		$reflectionMethod = new \ReflectionMethod($controller, $methodName);

		if (!empty($reflectionMethod->getAttributes(RequireSchemaVersion::class))) {
			$this->assertSchemaVersion();
		}

		if (!empty($reflectionMethod->getAttributes(RequireDocumentSessionOrUserOrShareToken::class))) {
			try {
				$this->assertDocumentSession($controller);
			} catch (InvalidSessionException) {
				$this->assertUserOrShareToken($controller);
			}
		}

		if (!empty($reflectionMethod->getAttributes(RequireDocumentBaseVersionEtag::class))) {
			$this->assertDocumentBaseVersionEtag();
		}

		if (!empty($reflectionMethod->getAttributes(RequireDocumentSession::class))) {
			$this->assertDocumentSession($controller);
		}
	}

	/**
	 * @throws SchemaVersionMismatchException
	 */
	private function assertSchemaVersion(): void {
		// Clients from before schema versioning send none, they use the first schema version.
		$schemaVersion = (int)($this->request->getParam('schemaVersion') ?? 1);
		if ($schemaVersion !== Application::SCHEMA_VERSION) {
			throw new SchemaVersionMismatchException();
		}
	}

	/**
	 * @throws InvalidDocumentBaseVersionEtagException
	 */
	private function assertDocumentBaseVersionEtag(): void {
		$documentId = (string)$this->request->getParam('documentId');

		if ($documentId === '') {
			return;
		}

		$baseVersionEtag = $this->request->getParam('baseVersionEtag');

		$document = $this->getDocument($documentId);
		if ($baseVersionEtag && $document?->getBaseVersionEtag() !== $baseVersionEtag) {
			throw new InvalidDocumentBaseVersionEtagException();
		}
	}

	/**
	 * @throws InvalidSessionException
	 * @throws AccountDisabledException
	 */
	private function assertDocumentSession(ISessionAwareController $controller): void {
		$documentId = (string)$this->request->getParam('documentId');
		$sessionId = (int)$this->request->getParam('sessionId');
		$token = (string)$this->request->getParam('sessionToken');

		if ($documentId === '' || $sessionId <= 0 || $token === '') {
			throw new InvalidSessionException();
		}

		$session = $this->sessionService->getValidSession($documentId, $sessionId, $token);
		if (!$session) {
			throw new InvalidSessionException();
		}

		if (!$session->isGuest()) {
			$user = $this->userManager->get($session->getUserId());
			if ($user === null || !$user->isEnabled()) {
				throw new AccountDisabledException();
			}
			$controller->setUser($user);
		}

		$document = $this->getDocument($documentId);
		if (!$document) {
			throw new InvalidSessionException();
		}

		$controller->setSession($session);
		$controller->setDocumentId($documentId);
		$controller->setDocument($document);
	}

	/**
	 * Fallback for loading attachments without a session.
	 *
	 * @throws NotPermittedException
	 * @throws UserNotFoundException
	 * @throws InvalidSessionException
	 */
	private function assertUserOrShareToken(ISessionAwareController $controller): void {
		$fileId = (int)$this->request->getParam('fileId');
		$shareToken = (string)$this->request->getParam('shareToken');
		$user = $this->userSession->getUser();

		if ($shareToken !== '' && $fileId > 0) {
			$this->fileService->checkFileAccessFromShare($fileId, $shareToken);
			return;
		}

		if ($user !== null && $fileId > 0) {
			$this->fileService->checkFileAccessForUser($fileId, $user->getUID());
			$controller->setUser($user);
			return;
		}

		throw new InvalidSessionException();
	}

	private function getDocument(string $documentId): ?Document {
		if ($this->document?->getId() !== $documentId) {
			$this->document = $this->documentService->getDocument($documentId);
		}
		return $this->document;
	}

	public function afterException($controller, $methodName, \Exception $exception): JSONResponse|Response {
		if ($exception instanceof SchemaVersionMismatchException) {
			return new JSONResponse([
				'error' => $this->l10n->t('The editor was updated. Please reload the page.'),
				'reason' => SchemaVersionMismatchException::REASON,
				'schemaVersion' => Application::SCHEMA_VERSION,
			], Http::STATUS_PRECONDITION_FAILED);
		}

		if ($exception instanceof InvalidDocumentBaseVersionEtagException) {
			return new JSONResponse(['error' => $this->l10n->t('Editing session has expired. Please reload the page.')], Http::STATUS_PRECONDITION_FAILED);
		}

		if ($exception instanceof AccountDisabledException) {
			return new JSONResponse([], Http::STATUS_FORBIDDEN);
		}

		if ($exception instanceof InvalidSessionException) {
			return new JSONResponse([], Http::STATUS_FORBIDDEN);
		}

		if ($controller instanceof ISessionAwareController) {
			if ($exception instanceof NotFoundException) {
				return new JSONResponse([], Http::STATUS_NOT_FOUND);
			}
			if ($exception instanceof NotPermittedException) {
				return new JSONResponse([], Http::STATUS_FORBIDDEN);
			}
		}

		return parent::afterException($controller, $methodName, $exception);
	}
}
