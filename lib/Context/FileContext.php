<?php

declare(strict_types=1);
/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Context;

use OCA\Text\Db\Document;
use OCA\Text\Service\FileService;
use OCA\Text\Service\LockService;
use OCP\Files\File;
use OCP\Files\GenericFileException;
use OCP\Files\Lock\ILock;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\IL10N;
use OCP\IUser;
use OCP\Lock\LockedException;
use OCP\Share\IShare;
use Override;
use Psr\Log\LoggerInterface;

class FileContext implements ILockingContext {
	/** Content of the file as this request read or wrote it, before any encoding conversion */
	private ?string $content = null;

	public function __construct(
		private readonly FileService $fileService,
		private readonly IL10N $l10n,
		private readonly LockService $lockService,
		private readonly LoggerInterface $logger,
		private readonly IUser|IShare $auth,
		string $type,
		private readonly int $id,
		private ?File $file,
	) {
		if ($type !== 'file') {
			throw new NotFoundException('Incompatible type for file context: ' . $type);
		}
	}

	#[Override]
	public function getId(): int {
		return $this->id;
	}

	#[Override]
	public function getType(): string {
		return 'file';
	}

	#[Override]
	public function toString(): string {
		return $this->getType() . ' (' . $this->getId() . ')';
	}

	/**
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 */
	#[Override]
	public function getFile(): File {
		if ($this->file !== null) {
			return $this->file;
		}
		$id = $this->getId();
		if ($this->auth instanceof IUser) {
			$user = $this->auth;
			$this->file = $this->fileService->getFileById($id, $user->getUID());
		} else {
			$share = $this->auth;
			$this->file = $this->fileService->getFileByIdFromShare($id, $share);
		}
		return $this->file;
	}

	/**
	 * @throws NotFoundException
	 * @throws NotPermittedException
	 */
	#[Override]
	public function buildDocument(): Document {
		try {
			$file = $this->getFile();
		} catch (NotFoundException|NotPermittedException $e) {
			$this->logger->warning('No permission to access this file', ['exception' => $e]);
			throw new NotFoundException($this->l10n->t('File not found'), $e->getCode(), $e);
		}
		// Block using text when the share does not allow viewing the content
		if (!$this->fileService->canSeeContent($file)) {
			throw new NotPermittedException(
				$this->l10n->t('This file cannot be displayed as download is disabled by the share')
			);
		}
		$document = new Document();
		$document->setContextType('file');
		$document->setContextId($this->getId());
		$document->setLastSavedVersion(0);
		$document->setLastSavedVersionTime($file->getMTime());
		$document->setLastSavedVersionEtag($file->getEtag());
		$document->setChecksum($this->computeCheckSum());
		// This is a new document - so it needs a fresh base version etag.
		$document->setBaseVersionEtag(uniqid());
		return $document;
	}

	#[Override]
	public function prepareSession(): SessionInfo {
		return new SessionInfo(
			readOnly: $this->isReadOnly(),
			canAttachFiles: $this->getOwner() !== null,
			lock: $this->getLock(),
		);
	}

	public function isReadOnly(): bool {
		return $this->fileService->isReadOnly($this->getFile(), $this->auth);
	}

	#[Override]
	public function lockForEditing(): bool {
		return $this->lock();
	}

	/**
	 * Update the document last saved version metadata to be in line with the data saved in the context.
	 *
	 * @throws GenericFileException if the file changed and reading the content fails.
	 * @throws LockedException if the file changed and a lock prevents reading the content.
	 * @throws NotPermittedException if the file changed and reading is not allowed.
	 */
	public function updateDocument(Document $document): void {
		if ($this->isReadOnly()) {
			$this->logger->debug('Not updating read only document', ['context' => $this->toString()]);
			return;
		}

		$file = $this->getFile();
		$fileChecksum = $this->computeCheckSum();
		$this->logger->debug('computed checksum', ['checksum' => $fileChecksum]);

		$document->setChecksum($fileChecksum);
		$document->setLastSavedVersionTime($file->getMTime());
		$document->setLastSavedVersionEtag($file->getEtag());
	}

	public function loadContent(): ?string {
		return $this->fileService->loadContent($this->getFile(), $this->content);
	}

	/**
	 * Read the file again the next time its content is needed
	 */
	public function forgetContent(): void {
		$this->content = null;
	}

	public function save(string $content, callable $afterSave): void {
		$this->lockService->runInScope($this->getFile(), function () use ($content, $afterSave): void {
			$this->getFile()->putContent($content);
			$this->content = $content;
			$afterSave();
		});
	}

	#[Override]
	public function cleanup(): void {
		$this->unlock();
	}

	private function computeCheckSum(): string {
		$this->content ??= $this->getFile()->getContent();
		return hash('crc32', $this->content);
	}

	#[Override]
	public function getLock(): ?ILock {
		return $this->lockService->getLockByOthers($this->getFile());
	}

	private function getOwner(): ?IUser {
		return $this->getFile()->getOwner();
	}

	private function lock(): bool {
		$file = $this->getFile();
		// Disable file locking for Readme.md files, because in the
		// current setup, this makes it almost impossible to delete these files.
		if (strcasecmp($file->getName(), 'Readme.md') !== 0) {
			return $this->lockService->lock($file);
		}
		return true;
	}

	private function unlock(): void {
		$file = $this->getFile();
		// Disable file locking for Readme.md files, because in the
		// current setup, this makes it almost impossible to delete these files.
		if (strcasecmp($file->getName(), 'Readme.md') !== 0) {
			$this->lockService->unlock($file);
		}
	}

}
