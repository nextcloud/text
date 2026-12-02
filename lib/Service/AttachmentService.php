<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2021 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Service;

use OCA\DAV\Connector\Sabre\PublicAuth;
use OCA\Text\Context\IContext;
use OCA\Text\Controller\AttachmentController;
use OCA\Text\Db\Session;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IFilenameValidator;
use OCP\Files\IMimeTypeDetector;
use OCP\Files\InvalidPathException;
use OCP\Files\IRootFolder;
use OCP\Files\Node;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\Files\SimpleFS\ISimpleFile;
use OCP\FilesMetadata\IFilesMetadataManager;
use OCP\IPreview;
use OCP\ISession;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\Lock\LockedException;
use OCP\Share\Exceptions\ShareNotFound;
use OCP\Share\IManager as ShareManager;
use OCP\Share\IShare;
use OCP\User\Exceptions\UserNotFoundException;
use OCP\Util;

readonly class AttachmentService {
	public function __construct(
		private IRootFolder $rootFolder,
		private ShareManager $shareManager,
		private IPreview $previewManager,
		private IMimeTypeDetector $mimeTypeDetector,
		private IURLGenerator $urlGenerator,
		private IFilenameValidator $filenameValidator,
		private IFilesMetadataManager $filesMetadataManager,
		private ISession $session,
		private FileService $fileService,
	) {
	}

	/**
	 * Get image content or preview from file name
	 *
	 * @throws InvalidPathException
	 * @throws UserNotFoundException
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 */
	public function getImageFile(IContext $context, string $imageFileName, bool $preferRawImage, IShare|IUser $auth): File|ISimpleFile|null {
		$textFile = $this->getTextFile($context);
		$preferRawImage = $preferRawImage && $this->canDownload($textFile, $auth);
		return $this->getImageFileContent($imageFileName, $textFile, $preferRawImage);
	}

	/**
	 * @throws InvalidPathException
	 * @throws UserNotFoundException
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 */
	private function getImageFileContent(string $imageFileName, File $textFile, bool $preferRawImage): File|ISimpleFile|null {
		$attachmentFolder = $this->getAttachmentDirectoryForFile($textFile, true);
		$imageFile = $attachmentFolder->get($imageFileName);
		if ($imageFile instanceof File && self::isImage($imageFile)) {
			// previews of gifs are static images, always provide the real gif
			if ($imageFile->getMimetype() === 'image/gif') {
				return $imageFile;
			}
			// we might prefer the raw image
			if ($preferRawImage && in_array($imageFile->getMimetype(), AttachmentController::BROWSER_SUPPORTED_IMAGE_MIME_TYPES, true)) {
				return $imageFile;
			}
			if ($this->previewManager->isMimeSupported($imageFile->getMimeType())) {
				return $this->previewManager->getPreview($imageFile, 1024, 1024);
			}
			// fallback: raw image
			return $imageFile;
		}
		return null;
	}

	/**
	 * Get media file from file name
	 *
	 * @throws NotFoundException
	 * @throws InvalidPathException
	 * @throws NotPermittedException
	 * @throws UserNotFoundException
	 */
	public function getMediaFile(IContext $context, string $mediaFileName, IShare|IUser $auth): ?File {
		$textFile = $this->getTextFile($context);
		if (!$this->canDownload($textFile, $auth)) {
			return null;
		}
		return $this->getMediaFullFile($mediaFileName, $textFile);
	}

	private function canDownload(File $textFile, IShare|IUser $auth): bool {
		if ($auth instanceof IShare) {
			return $auth->canDownload();
		}
		return !$this->fileService->isDownloadDisabled($textFile);
	}

	/**
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 * @throws InvalidPathException
	 * @throws UserNotFoundException
	 */
	private function getMediaFullFile(string $mediaFileName, File $textFile): ?File {
		$attachmentFolder = $this->getAttachmentDirectoryForFile($textFile, true);
		$mediaFile = $attachmentFolder->get($mediaFileName);
		if ($mediaFile instanceof File) {
			return $mediaFile;
		}
		return null;
	}

	/**
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 * @throws InvalidPathException
	 * @throws UserNotFoundException
	 */
	public function getMediaFilePreview(IContext $context, string $mediaFileName): ?array {
		$textFile = $this->getTextFile($context);
		return $this->getMediaFilePreviewFile($mediaFileName, $textFile);
	}

	/**
	 * Get media preview or mimetype icon address
	 *
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 * @throws InvalidPathException
	 * @throws UserNotFoundException
	 */
	private function getMediaFilePreviewFile(string $mediaFileName, File $textFile): ?array {
		$attachmentFolder = $this->getAttachmentDirectoryForFile($textFile, true);
		$mediaFile = $attachmentFolder->get($mediaFileName);
		if ($mediaFile instanceof File) {
			if ($this->previewManager->isMimeSupported($mediaFile->getMimeType())) {
				try {
					return [
						'type' => 'file',
						'file' => $this->previewManager->getPreview($mediaFile, 1024, 1024),
					];
				} catch (NotFoundException) {
					// the preview might not be found even if the mimetype is supported
				}
			}
			// fallback: mimetype icon URL
			return [
				'type' => 'icon',
				'iconUrl' => $this->mimeTypeDetector->mimeTypeIcon($mediaFile->getMimeType()),
			];
		}
		return null;
	}

	/**
	 * @throws InvalidPathException
	 * @throws UserNotFoundException
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 */
	public function getAttachmentList(IContext $context, IShare|IUser $auth, ?Session $session = null): array {
		$textFile = $this->getTextFile($context);
		try {
			$attachmentDir = $this->getAttachmentDirectoryForFile($textFile);
		} catch (NotFoundException) {
			return [];
		}

		$shareTokenUrlString = ($auth instanceof IShare)
			? '&shareToken=' . rawurlencode($auth->getToken())
			: '';
		$urlParamsBase = $session
			? '?documentId=' . $session->getDocumentId() . '&sessionId=' . $session->getId() . '&sessionToken=' . rawurlencode($session->getToken()) . $shareTokenUrlString
			: '?fileId=' . $context->getId() . $shareTokenUrlString;

		$attachments = [];
		$canDownload = $this->canDownload($textFile, $auth);

		// Folder davPath need to be relative to.
		$davFolder = ($auth instanceof IUser)
			? $this->rootFolder->getUserFolder($auth->getUID())
			: $this->getShareFolder($auth->getToken());

		$fileNodes = [];
		$fileIds = [];
		foreach ($attachmentDir->getDirectoryListing() as $node) {
			if ($node instanceof File) {
				// we only want Files
				$fileNodes[] = $node;
				$fileIds[] = $node->getId();
			}
		}

		// this is done outside the loop for efficiency
		$metadataMap = $this->filesMetadataManager->getMetadataForFiles($fileIds);

		foreach ($fileNodes as $node) {
			$isImage = self::isImage($node);
			$name = $node->getName();
			$fileId = $node->getId();
			$metadata = $metadataMap[$fileId] ?? null;
			$attachments[] = [
				'fileId' => $fileId,
				'name' => $name,
				'size' => Util::humanFileSize($node->getSize()),
				'mimetype' => $node->getMimeType(),
				'mtime' => $node->getMTime(),
				'isImage' => $isImage,
				'davPath' => $davFolder?->getRelativePath($node->getPath()),
				'metadata' => $metadata,
				'fullUrl' => match (true) {
					$isImage => $this->urlGenerator->linkToRouteAbsolute('text.Attachment.getImageFile') . $urlParamsBase . '&imageFileName=' . rawurlencode($name) . ($canDownload ? '&preferRawImage=1' : ''),
					$canDownload => $this->urlGenerator->linkToRouteAbsolute('text.Attachment.getMediaFile') . $urlParamsBase . '&mediaFileName=' . rawurlencode($name),
					default => null,
				},
				'previewUrl' => $isImage
					? $this->urlGenerator->linkToRouteAbsolute('text.Attachment.getImageFile') . $urlParamsBase . '&imageFileName=' . rawurlencode($name)
					: $this->urlGenerator->linkToRouteAbsolute('text.Attachment.getMediaFilePreview') . $urlParamsBase . '&mediaFileName=' . rawurlencode($name),
			];
		}

		return $attachments;
	}

	/**
	 * Save an uploaded file in the attachment folder
	 *
	 * @param resource $newFileResource
	 *
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 * @throws InvalidPathException
	 * @throws UserNotFoundException
	 */
	public function uploadAttachment(IContext $context, string $newFileName, $newFileResource, IShare|IUser $auth): array {
		if ($auth instanceof IShare && $auth->getPassword() !== null) {
			$key = PublicAuth::DAV_AUTHENTICATED;

			if (!$this->session->exists($key)) {
				throw new NotPermittedException('Share not authenticated');
			}

			$allowedShareIds = $this->session->get($key);
			if (!is_array($allowedShareIds)) {
				throw new NotPermittedException('Share not authenticated');
			}

			if (!in_array($auth->getId(), $allowedShareIds, true)) {
				throw new NotPermittedException('Share not authenticated');
			}
		}

		$textFile = $this->getTextFile($context);
		if (!$textFile->isUpdateable()) {
			throw new NotPermittedException('No write permissions');
		}
		$saveDir = $this->getAttachmentDirectoryForFile($textFile, true);
		// The filecache stores names in Unicode NFC, while uploads from macOS may use NFD
		$normalizedFileName = \Normalizer::normalize($newFileName, \Normalizer::FORM_C);
		if ($normalizedFileName !== false) {
			$newFileName = $normalizedFileName;
		}
		$fileName = self::getUniqueFileName($saveDir, $newFileName);
		$this->filenameValidator->validateFilename($fileName);
		$savedFile = $saveDir->newFile($fileName, $newFileResource);
		return [
			'name' => $fileName,
			'dirname' => $saveDir->getName(),
			'id' => $savedFile->getId(),
			'isImage' => self::isImage($savedFile),
		];
	}

	/**
	 * Copy a file from a user's storage in the attachment folder
	 *
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 * @throws InvalidPathException
	 * @throws UserNotFoundException
	 */
	public function insertAttachmentFile(IContext $context, string $path, IUser $user): array {
		$textFile = $this->getTextFile($context);
		if (!$textFile->isUpdateable()) {
			throw new NotPermittedException('No write permissions');
		}
		$originalFile = $this->getFileFromPath($path, $user->getUID());
		$saveDir = $this->getAttachmentDirectoryForFile($textFile, true);
		$fileName = self::getUniqueFileName($saveDir, $originalFile->getName());
		$targetPath = $saveDir->getPath() . '/' . $fileName;
		$targetFile = $originalFile->copy($targetPath);
		return [
			'name' => $fileName,
			'dirname' => $saveDir->getName(),
			'id' => $targetFile->getId(),
			'mimetype' => $targetFile->getMimetype(),
			'isImage' => self::isImage($targetFile),
		];
	}

	private static function isImage(Node $node): bool {
		return in_array($node->getMimetype(), AttachmentController::IMAGE_MIME_TYPES, true);
	}

	/**
	 * create a new file in the attachment folder
	 *
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 * @throws InvalidPathException
	 * @throws UserNotFoundException
	 */
	public function createAttachmentFile(IContext $context, string $newFileName, IUser $user): array {
		$textFile = $this->getTextFile($context);
		if (!$textFile->isUpdateable()) {
			throw new NotPermittedException('No write permissions');
		}
		$saveDir = $this->getAttachmentDirectoryForFile($textFile, true);
		$fileName = self::getUniqueFileName($saveDir, $newFileName);
		$newFile = $saveDir->newFile($fileName);
		return [
			'name' => $newFile->getName(),
			'dirname' => $saveDir->getName(),
			'id' => $newFile->getId(),
			'mimetype' => $newFile->getMimetype(),
		];
	}

	/**
	 * Get unique file name in a directory. Add '(n)' suffix.
	 */
	public static function getUniqueFileName(Folder $dir, string $fileName): string {
		$extension = pathinfo($fileName, PATHINFO_EXTENSION);
		$counter = 1;
		$uniqueFileName = $fileName;
		if ($extension !== '') {
			while ($dir->nodeExists($uniqueFileName)) {
				$counter++;
				$uniqueFileName = (string)preg_replace('/\.' . $extension . '$/', ' (' . $counter . ').' . $extension, $fileName);
			}
		} else {
			while ($dir->nodeExists($uniqueFileName)) {
				$counter++;
				$uniqueFileName = (string)preg_replace('/$/', ' (' . $counter . ')', $fileName);
			}
		}
		return $uniqueFileName;
	}

	/**
	 * Get or create file-specific attachment folder
	 *
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 * @throws InvalidPathException
	 * @throws UserNotFoundException
	 */
	private function getAttachmentDirectoryForFile(File $textFile, bool $create = false): Folder {
		$owner = $textFile->getOwner();
		if ($owner === null) {
			throw new NotFoundException('File has no owner');
		}
		$ownerId = $owner->getUID();
		$ownerUserFolder = $this->rootFolder->getUserFolder($ownerId);
		$ownerTextFile = $ownerUserFolder->getFirstNodeById($textFile->getId());
		if ($ownerTextFile !== null) {
			$ownerParentFolder = $ownerTextFile->getParent();
			$attachmentFolderName = '.attachments.' . $textFile->getId();
			if ($ownerParentFolder->nodeExists($attachmentFolderName)) {
				$attachmentFolder = $ownerParentFolder->get($attachmentFolderName);
				if ($attachmentFolder instanceof Folder) {
					return $attachmentFolder;
				}
			} elseif ($create) {
				return $ownerParentFolder->newFolder($attachmentFolderName);
			}
		}
		throw new NotFoundException('Attachment dir for document ' . $textFile->getId() . ' was not found or could not be created.');
	}

	/**
	 * Get a user file from file ID
	 *
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 * @throws UserNotFoundException
	 */
	private function getFileFromPath(string $filePath, string $userId): File {
		$userFolder = $this->rootFolder->getUserFolder($userId);
		if ($userFolder->nodeExists($filePath)) {
			$file = $userFolder->get($filePath);
			if ($file instanceof File && !$this->fileService->isDownloadDisabled($file)) {
				return $file;
			}
		}
		throw new NotFoundException();
	}

	/**
	 * Get a user file from file ID
	 *
	 * @throws UserNotFoundException
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 */
	private function getTextFile(IContext $context): File {
		$file = $context->getFile();
		if ($file instanceof File && $this->fileService->canSeeContent($file)) {
			return $file;
		}
		throw new NotFoundException('Text file for '
			. $context->toString()
			. ' was not found or download is disabled.'
		);
	}

	/**
	 * Get share folder
	 *
	 * @throws NotFoundException
	 */
	private function getShareFolder(string $shareToken): ?Folder {
		// is the file shared with this token?
		try {
			$share = $this->shareManager->getShareByToken($shareToken);
			if (in_array($share->getShareType(), [IShare::TYPE_LINK, IShare::TYPE_EMAIL])) {
				// shared file or folder?
				if ($share->getNodeType() === 'file') {
					return null;
				} elseif ($share->getNodeType() === 'folder') {
					$folder = $share->getNode();
					if ($folder instanceof Folder) {
						return $folder;
					}
					throw new NotFoundException('Share folder for ' . $shareToken . ' was not a folder.');
				}
			}
		} catch (ShareNotFound) {
			// same as below
		}
		throw new NotFoundException('Share folder for ' . $shareToken . ' was not found.');
	}

	/**
	 * Actually delete attachment files which are not pointed in the Markdown content
	 *
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 * @throws InvalidPathException
	 * @throws LockedException
	 * @throws UserNotFoundException
	 */
	public function cleanupAttachments(int $fileId): int {
		$textFile = $this->rootFolder->getFirstNodeById($fileId);
		if ($textFile instanceof File) {
			if ($textFile->getStorage()->instanceOfStorage(\OCA\Collectives\Mount\CollectiveStorage::class)) {
				// Don't cleanup attachments for Collectives pages
				return 0;
			}

			if ($textFile->getMimeType() === 'text/markdown') {
				// get IDs of the files inside the attachment dir
				try {
					$attachmentDir = $this->getAttachmentDirectoryForFile($textFile);
				} catch (NotFoundException) {
					// this only happens if the attachment dir was deleted by the user while editing the document
					return 0;
				}
				$content = $textFile->getContent();
				$contentAttachmentFileIds = self::getAttachmentIdsFromContent($content);
				$contentAttachmentNames = self::getAttachmentNamesFromContent($content, $fileId);

				$toDelete = array_filter($attachmentDir->getDirectoryListing(),
					fn ($node) => !in_array($node->getName(), $contentAttachmentNames)
							&& !in_array($node->getId(), $contentAttachmentFileIds)
				);
				foreach ($toDelete as $node) {
					$node->delete();
				}
				return count($toDelete);
			}
		}
		return 0;
	}

	/**
	 * Get attachment file ids listed in the Markdown file content
	 */
	public static function getAttachmentIdsFromContent(string $content): array {
		$matches = [];
		// matches [ANY_CONSIDERED_CORRECT_BY_PHP-MARKDOWN](ANY_URL/f/FILE_ID) and captures FILE_ID
		preg_match_all(
			'/\[(?>[^\[\]]+|\[(?>[^\[\]]+|\[(?>[^\[\]]+|\[(?>[^\[\]]+|\[(?>[^\[\]]+|\[(?>[^\[\]]+|\[\])*\])*\])*\])*\])*\])*\]\(\S+\/f\/(\d+)/',
			$content,
			$matches,
			PREG_SET_ORDER
		);
		return array_map(static fn (array $match) => intval($match[1]), $matches);
	}

	/**
	 * Get attachment file names listed in the Markdown file content
	 */
	public static function getAttachmentNamesFromContent(string $content, int $fileId): array {
		$matches = [];
		// matches ![ANY_CONSIDERED_CORRECT_BY_PHP-MARKDOWN](.attachments.DOCUMENT_ID/ANY_FILE_NAME "OPTIONAL_TITLE") and captures ANY_FILE_NAME
		$title = '(?:\s+(?:"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'|\([^)]*\)))?';
		preg_match_all(
			'/\!\[(?>[^\[\]]+|\[(?>[^\[\]]+|\[(?>[^\[\]]+|\[(?>[^\[\]]+|\[(?>[^\[\]]+|\[(?>[^\[\]]+|\[\])*\])*\])*\])*\])*\])*\]\(\.attachments\.' . $fileId . '\/([^)&]+?)' . $title . '\s*\)/',
			$content,
			$matches,
			PREG_SET_ORDER
		);
		return array_map(static fn (array $match) => urldecode($match[1]), $matches);
	}

	/**
	 * @throws InvalidPathException
	 * @throws UserNotFoundException
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 * @throws LockedException
	 */
	public function copyAttachments(File $source, File $target): array {
		try {
			$sourceAttachmentDir = $this->getAttachmentDirectoryForFile($source);
		} catch (NotFoundException) {
			// silently return if no attachment dir was found for source file
			return [];
		}
		// create a new attachment dir next to the new file
		$targetAttachmentDir = $this->getAttachmentDirectoryForFile($target, true);
		// copy the attachment files
		$fileIdMapping = [];
		foreach ($sourceAttachmentDir->getDirectoryListing() as $sourceAttachment) {
			if ($sourceAttachment instanceof File) {
				$newFile = $targetAttachmentDir->newFile($sourceAttachment->getName(), $sourceAttachment->getContent());
				$fileIdMapping[] = [
					$sourceAttachment->getId(),
					$newFile->getId()
				];
			}
		}
		return $fileIdMapping;
	}

	public function copyAttachmentsInFolder(Folder $sourceFolder, Folder $targetFolder): void {
		foreach ($sourceFolder->getDirectoryListing() as $sourceNode) {
			if ($sourceNode instanceof Folder && !str_starts_with($sourceNode->getName(), '.attachments.')) {
				try {
					$targetNode = $targetFolder->get($sourceNode->getName());
				} catch (NotFoundException) {
					// ignore if target node doesn't exist
					continue;
				}

				if ($targetNode instanceof Folder) {
					$this->copyAttachmentsInFolder($sourceNode, $targetNode);
				}
			} elseif ($sourceNode instanceof File
				&& $sourceNode->getMimeType() === 'text/markdown') {
				$sourceAttachmentDirName = '.attachments.' . $sourceNode->getId();
				try {
					$sourceAttachmentDir = $sourceFolder->get($sourceAttachmentDirName);
					$targetNode = $targetFolder->get($sourceNode->getName());
					$targetAttachmentDirName = '.attachments.' . $targetNode->getId();
					$targetAttachmentDir = $targetFolder->get($sourceAttachmentDirName);
				} catch (NotFoundException) {
					// ignore if either of the attachment dirs don't exist
					continue;
				}

				if ($targetNode instanceof File
					&& $sourceAttachmentDir instanceof Folder
					&& $targetAttachmentDir instanceof Folder) {
					$fileIdMapping = [];
					foreach ($sourceAttachmentDir->getDirectoryListing() as $sourceAttachment) {
						if ($sourceAttachment instanceof File && $targetAttachmentDir->nodeExists($sourceAttachment->getName())) {
							$fileIdMapping[] = [$sourceAttachment->getId(), $targetAttachmentDir->get($sourceAttachment->getName())->getId()];
						}
					}
					$targetAttachmentDir->move($targetFolder->getPath() . '/' . $targetAttachmentDirName);
					self::replaceAttachmentFolderId($sourceNode, $targetNode);
					self::replaceAttachmentFileIds($targetNode, $fileIdMapping);
				}
			}
		}
	}

	/**
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 * @throws InvalidPathException
	 * @throws LockedException
	 */
	public function moveAttachments(File $source, File $target): void {
		// if the parent directory has changed
		if ($source->getParent()->getPath() !== $target->getParent()->getPath()) {
			try {
				$sourceAttachmentDir = $this->getAttachmentDirectoryForFile($source);
			} catch (NotFoundException) {
				// silently return if no attachment dir was found for source file
				return;
			}
			// it is in the same directory as the source file in its owner's storage
			// in other words, we move the attachment dir only if the .md file is moved by its owner
			if ($source->getParent()->getId() === $sourceAttachmentDir->getParent()->getId()
			) {
				$sourceAttachmentDir->move($target->getParent()->getPath() . '/' . $sourceAttachmentDir->getName());
			}
		}
	}

	/**
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 * @throws InvalidPathException
	 * @throws UserNotFoundException
	 */
	public function deleteAttachments(File $source): void {
		// if there is an attachment dir for this file
		try {
			$sourceAttachmentDir = $this->getAttachmentDirectoryForFile($source);
		} catch (NotFoundException) {
			// silently return if no attachment dir was found
			return;
		}
		$sourceAttachmentDir->delete();
	}

	public static function replaceAttachmentFolderId(File $source, File $target): void {
		$sourceId = $source->getId();
		$targetId = $target->getId();
		$patterns = [
			// Replace `[title](.attachments.1/file.png)` with `[title](attachments.2/file.png)`
			// '/(\[[^]]+\]\(\s*\<?\.attachments\.)' . $sourceId . '(\/[^)]+\>?\s*\))/',
			'/(\[(?:\\\]|[^]])+\]\(\s*\<?\.attachments\.)' . $sourceId . '(\/[^)]+\>?\s*\))/',
			// Replace `[ref]: .attachments.1/file.png` with `[ref]: .attachments.2/file.png`
			'/(\[(?:\\\]|[^]])+\]:\s+.attachments\.)' . $sourceId . '(\/[^\s]+)/',
		];
		$replacements = [
			'${1}' . $targetId . '${2}',
			'${1}' . $targetId . '${2}',
		];
		$content = preg_replace($patterns, $replacements, $target->getContent());
		if ($content !== null) {
			$target->putContent($content);
		}
	}

	public static function replaceAttachmentFileIds(File $target, array $fileIdMapping): void {
		$patterns = [];
		$replacements = [];
		foreach ($fileIdMapping as $mapping) {
			$patterns[] = '/(\[(?:\\\]|[^]])+\]\(\s*\S+\/f\/)' . $mapping[0] . '(\s*)((?:\([^)]*\)|"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\')\s*)?\)/';
			// Replace `[title](URL/f/sourceId (card))` with `[title](URL/f/targetId (card))`
			$replacements[] = '${1}' . $mapping[1] . '${2}${3})';
		}
		$content = preg_replace($patterns, $replacements, $target->getContent());
		if ($content !== null) {
			$target->putContent($content);
		}
	}
}
