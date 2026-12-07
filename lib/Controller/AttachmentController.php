<?php

declare(strict_types=1);
/**
 * SPDX-FileCopyrightText: 2021 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Controller;

use Exception;
use OCA\Text\Context\ContextManager;
use OCA\Text\Context\IContext;
use OCA\Text\Db\DocumentMapper;
use OCA\Text\Exception\InvalidSessionException;
use OCA\Text\Exception\UploadException;
use OCA\Text\Middleware\Attribute\RequireDocumentSession;
use OCA\Text\Middleware\Attribute\RequireDocumentSessionOrUserOrShareToken;
use OCA\Text\Service\AttachmentService;
use OCA\Text\Service\FileService;
use OCP\AppFramework\ApiController;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\DataDownloadResponse;
use OCP\AppFramework\Http\DataResponse;
use OCP\AppFramework\Http\RedirectResponse;
use OCP\Constants;
use OCP\Files\IMimeTypeDetector;
use OCP\Files\InvalidPathException;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\IL10N;
use OCP\IRequest;
use OCP\IUser;
use OCP\Share\Exceptions\ShareNotFound;
use OCP\Share\IManager as ShareManager;
use OCP\Share\IShare;
use OCP\Util;
use Psr\Log\LoggerInterface;

class AttachmentController extends ApiController implements ISessionAwareController {
	use TSessionAwareController;
	public const array IMAGE_MIME_TYPES = [
		'image/png',
		'image/jpeg',
		'image/jpg',
		'image/gif',
		'image/x-xbitmap',
		'image/x-ms-bmp',
		'image/bmp',
		'image/svg+xml',
		'image/webp',
		'image/heic',
		'image/heif',
	];
	public const array BROWSER_SUPPORTED_IMAGE_MIME_TYPES = [
		'image/png',
		'image/jpeg',
		'image/jpg',
		'image/gif',
		'image/x-xbitmap',
		'image/x-ms-bmp',
		'image/bmp',
		'image/svg+xml',
		'image/webp',
	];

	public function __construct(
		string $appName,
		IRequest $request,
		private IL10N $l10n,
		private LoggerInterface $logger,
		private IMimeTypeDetector $mimeTypeDetector,
		private AttachmentService $attachmentService,
		private ShareManager $shareManager,
		private DocumentMapper $documentMapper,
		private ContextManager $contextManager,
		private FileService $fileService,
	) {
		parent::__construct($appName, $request);
	}

	#[NoAdminRequired]
	#[PublicPage]
	#[RequireDocumentSessionOrUserOrShareToken]
	public function getAttachmentList(int $fileId = 0, string $shareToken = ''): DataResponse {
		$auth = $this->getAuth($shareToken, false);
		$context = $this->getContext($auth, $fileId);
		try {
			$session = $this->getSession();
		} catch (InvalidSessionException) {
			$session = null;
		}
		$attachments = $this->attachmentService->getAttachmentList($context, $auth, $session);
		return new DataResponse($attachments);
	}

	#[NoAdminRequired]
	#[PublicPage]
	#[RequireDocumentSession]
	public function insertAttachmentFile(string $filePath): DataResponse {
		$user = $this->getUser();
		$context = $this->getContext($user);
		try {
			$insertResult = $this->attachmentService->insertAttachmentFile($context, $filePath, $user);
			if (isset($insertResult['error'])) {
				return new DataResponse($insertResult, Http::STATUS_BAD_REQUEST);
			} else {
				return new DataResponse($insertResult);
			}
		} catch (Exception $e) {
			$this->logger->error('File insertion error', ['exception' => $e]);
			return new DataResponse(['error' => 'File insertion error'], Http::STATUS_BAD_REQUEST);
		}
	}

	#[NoAdminRequired]
	#[PublicPage]
	#[RequireDocumentSession]
	public function uploadAttachment(string $token = ''): DataResponse {
		try {
			$file = $this->getUploadedFile('file');
			if (isset($file['tmp_name'], $file['name'], $file['type'])) {
				$newFileResource = fopen($file['tmp_name'], 'rb');
				if ($newFileResource === false) {
					throw new Exception('Could not read file');
				}
				$newFileName = $file['name'];
				$auth = $this->getAuth($token);
				$context = $this->getContext($auth);
				$uploadResult = $this->attachmentService->uploadAttachment($context, $newFileName, $newFileResource, $auth);
				if (isset($uploadResult['error'])) {
					return new DataResponse($uploadResult, Http::STATUS_BAD_REQUEST);
				} else {
					return new DataResponse($uploadResult);
				}
			}
			return new DataResponse(['error' => 'No uploaded file'], Http::STATUS_BAD_REQUEST);
		} catch (InvalidPathException $e) {
			$this->logger->error('Upload error', ['exception' => $e]);
			$error = $e->getMessage() ?: 'Upload error';
			return new DataResponse(['error' => $error], Http::STATUS_BAD_REQUEST);
		} catch (Exception $e) {
			$this->logger->error('Upload error', ['exception' => $e]);
			return new DataResponse(['error' => 'Upload error'], Http::STATUS_BAD_REQUEST);
		}
	}

	#[NoAdminRequired]
	#[PublicPage]
	#[RequireDocumentSession]
	public function createAttachment(): DataResponse {
		$user = $this->getUser();
		$context = $this->getContext($user);
		try {
			$newFileName = $this->request->getParam('fileName', 'text.md');
			$createResult = $this->attachmentService->createAttachmentFile($context, $newFileName, $user);
			if (isset($createResult['error'])) {
				return new DataResponse($createResult, Http::STATUS_BAD_REQUEST);
			} else {
				return new DataResponse($createResult);
			}
		} catch (InvalidPathException $e) {
			$this->logger->error('File creation error', ['exception' => $e]);
			$error = $e->getMessage() ?: 'Upload error';
			return new DataResponse(['error' => $error], Http::STATUS_BAD_REQUEST);
		} catch (Exception $e) {
			$this->logger->error('File creation error', ['exception' => $e]);
			return new DataResponse(['error' => 'File creation error'], Http::STATUS_BAD_REQUEST);
		}
	}

	private function getUploadedFile(string $key): array {
		$file = $this->request->getUploadedFile($key);
		$phpFileUploadErrors = [
			UPLOAD_ERR_OK => $this->l10n->t('The file was uploaded'),
			UPLOAD_ERR_INI_SIZE => $this->l10n->t('The uploaded file exceeds the upload_max_filesize directive in php.ini'),
			UPLOAD_ERR_FORM_SIZE => $this->l10n->t('The uploaded file exceeds the MAX_FILE_SIZE directive that was specified in the HTML form'),
			UPLOAD_ERR_PARTIAL => $this->l10n->t('The file was only partially uploaded'),
			UPLOAD_ERR_NO_FILE => $this->l10n->t('No file was uploaded'),
			UPLOAD_ERR_NO_TMP_DIR => $this->l10n->t('Missing a temporary folder'),
			UPLOAD_ERR_CANT_WRITE => $this->l10n->t('Could not write file to disk'),
			UPLOAD_ERR_EXTENSION => $this->l10n->t('A PHP extension stopped the file upload'),
		];

		if ($file === null || empty($file)) {
			$error = $this->l10n->t('No file uploaded or file size exceeds maximum of %s', [Util::humanFileSize(Util::uploadLimit())]);
			throw new UploadException($error);
		}
		if (array_key_exists('error', $file) && $file['error'] !== UPLOAD_ERR_OK) {
			$error = $phpFileUploadErrors[$file['error']];
			throw new UploadException($error);
		}
		return $file;
	}

	/**
	 * Serve the image files in the editor
	 *
	 * @return DataDownloadResponse|DataResponse
	 *
	 * @psalm-return DataDownloadResponse<200, string, array<never, never>>|DataResponse<404, '', array<never, never>>
	 */
	#[NoAdminRequired]
	#[PublicPage]
	#[NoCSRFRequired]
	#[RequireDocumentSessionOrUserOrShareToken]
	public function getImageFile(
		string $imageFileName,
		string $shareToken = '',
		int $preferRawImage = 0,
		int $fileId = 0,
	): DataResponse|DataDownloadResponse {
		$auth = $this->getAuth($shareToken, false);
		try {
			$context = $this->getContext($auth, $fileId);
			$imageFile = $this->attachmentService->getImageFile($context, $imageFileName, $preferRawImage === 1, $auth);
			if ($imageFile !== null) {
				$response = new DataDownloadResponse(
					$imageFile->getContent(),
					$imageFile->getName(),
					$this->getSecureMimeType($imageFile->getMimeType())
				);
				$response->cacheFor(3600 * 24, false, true);
				return $response;
			}

			return  new DataResponse('', Http::STATUS_NOT_FOUND);
		} catch (Exception $e) {
			$this->logger->error('getImageFile error', ['exception' => $e]);
			return new DataResponse('', Http::STATUS_NOT_FOUND);
		}
	}

	/**
	 * Serve the media files in the editor
	 *
	 * @return DataDownloadResponse|DataResponse
	 *
	 * @psalm-return DataDownloadResponse<200, string, array<never, never>>|DataResponse<404, '', array<never, never>>
	 */
	#[NoAdminRequired]
	#[PublicPage]
	#[NoCSRFRequired]
	#[RequireDocumentSessionOrUserOrShareToken]
	public function getMediaFile(
		string $mediaFileName,
		string $shareToken = '',
		int $fileId = 0,
	): DataResponse|DataDownloadResponse {
		$auth = $this->getAuth($shareToken, false);
		try {
			$context = $this->getContext($auth, $fileId);
			$mediaFile = $this->attachmentService->getMediaFile($context, $mediaFileName, $auth);
			return $mediaFile !== null
				? new DataDownloadResponse(
					$mediaFile->getContent(),
					$mediaFile->getName(),
					$this->getSecureMimeType($mediaFile->getMimeType())
				)
				: new DataResponse('', Http::STATUS_NOT_FOUND);
		} catch (Exception $e) {
			$this->logger->error('getMediaFile error', ['exception' => $e]);
			return new DataResponse('', Http::STATUS_NOT_FOUND);
		}
	}

	/**
	 * Serve the media files preview in the editor
	 * @return DataDownloadResponse|DataResponse|RedirectResponse
	 */
	#[NoAdminRequired]
	#[PublicPage]
	#[NoCSRFRequired]
	#[RequireDocumentSessionOrUserOrShareToken]
	public function getMediaFilePreview(string $mediaFileName, string $shareToken = '', int $fileId = 0) {
		$auth = $this->getAuth($shareToken, false);
		try {
			$context = $this->getContext($auth, $fileId);
			$preview = $this->attachmentService->getMediaFilePreview($context, $mediaFileName);
			if ($preview === null) {
				return new DataResponse('', Http::STATUS_NOT_FOUND);
			}
			if ($preview['type'] === 'file') {
				return new DataDownloadResponse(
					$preview['file']->getContent(),
					$mediaFileName,
					$this->getSecureMimeType($preview['file']->getMimeType())
				);
			} elseif ($preview['type'] === 'icon') {
				return new RedirectResponse($preview['iconUrl']);
			}
		} catch (Exception $e) {
			$this->logger->error('getMediaFilePreview error', ['exception' => $e]);
		}
		return new DataResponse('', Http::STATUS_NOT_FOUND);
	}

	private function getContext(IShare|IUser $auth, int $fileId = 0): IContext {
		try {
			$documentId = $this->getDocumentId();
		} catch (InvalidSessionException $e) {
			// Fallback for scenarios without a session. (MarkdownContentEditor with fileId)
			return $this->contextManager->getContext('file', $fileId, $auth);
		}
		try {
			$document = $this->documentMapper->find($documentId);
		} catch (DoesNotExistException $e) {
			throw new NotFoundException('Text file for document '
				. $documentId
				. ' was not found.', 0, $e);
		}
		$type = $document->getContextType();
		$id = $document->getContextId();
		return $this->contextManager->getContext($type, $id, $auth);
	}

	private function getAuth(string $shareToken, bool $updatePermissionRequired = true): IShare|IUser {
		if ($shareToken !== '') {
			try {
				$share = $this->shareManager->getShareByToken($shareToken);
				if ($share->getPassword() !== null && !$this->fileService->isShareAuthenticated($share)) {
					throw new InvalidSessionException();
				}
				if ($updatePermissionRequired && !$this->hasUpdatePermissions($share)) {
					throw new NotPermittedException('No write permissions');
				}
				return $share;
			} catch (ShareNotFound) {
				throw new InvalidSessionException();
			}
		} else {
			return $this->getUser();
		}
	}

	/**
	 * Check if the shared access has write permissions
	 */
	private function hasUpdatePermissions(IShare $share): bool {
		return (
			in_array(
				$share->getShareType(),
				[IShare::TYPE_LINK, IShare::TYPE_EMAIL, IShare::TYPE_ROOM],
				true
			)
			&& $share->getPermissions() & Constants::PERMISSION_UPDATE
			&& $share->getNode()->getPermissions() & Constants::PERMISSION_UPDATE);
	}

	/**
	 * Allow all supported mimetypes
	 * Use mimetype detector for the other ones
	 *
	 * @param string $mimetype
	 * @return string
	 */
	private function getSecureMimeType(string $mimetype): string {
		if (in_array($mimetype, self::IMAGE_MIME_TYPES, true)) {
			return $mimetype;
		}
		return $this->mimeTypeDetector->getSecureMimeType($mimetype);
	}
}
