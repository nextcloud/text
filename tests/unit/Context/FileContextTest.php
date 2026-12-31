<?php

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Tests;

use OCA\Text\Context\FileContext;
use OCA\Text\Db\Document;
use OCA\Text\Service\EncodingService;
use OCA\Text\Service\FileService;
use OCA\Text\Service\LockService;
use OCP\Files\File;
use OCP\Files\IRootFolder;
use OCP\Files\Lock\ILock;
use OCP\Files\Storage\IStorage;
use OCP\IL10N;
use OCP\ISession;
use OCP\IUser;
use OCP\Lock\LockedException;
use OCP\Share\IManager;
use PHPUnit\Framework\MockObject\MockObject;
use Psr\Log\LoggerInterface;

class FileContextTest extends \PHPUnit\Framework\TestCase {
	private FileService&MockObject $fileService;
	private LockService&MockObject $lockService;

	public function setUp(): void {
		$this->fileService = $this->createMock(FileService::class);
		$this->lockService = $this->createMock(LockService::class);
	}

	private function context(string $name): FileContext {
		$file = $this->createMock(File::class);
		$file->method('getName')->willReturn($name);
		return $this->contextOf($file, $this->fileService);
	}

	private function contextOf(File $file, FileService $fileService): FileContext {
		return new FileContext(
			$fileService,
			$this->createMock(IL10N::class),
			$this->lockService,
			$this->createMock(LoggerInterface::class),
			$this->createMock(IUser::class),
			'file',
			456,
			$file,
		);
	}

	public function testOpeningDoesNotLock(): void {
		$this->fileService->method('isReadOnly')->willReturn(false);
		$this->lockService->expects(self::never())->method('lock');

		self::assertFalse($this->context('notes.md')->prepareSession()->readOnly);
	}

	public function testOpeningFileLockedByOthersIsReadOnly(): void {
		$this->fileService->method('isReadOnly')->willReturn(true);

		self::assertTrue($this->context('notes.md')->prepareSession()->readOnly);
	}

	public function testEditingLocks(): void {
		$this->lockService->expects(self::once())->method('lock')->willReturn(false);

		self::assertFalse($this->context('notes.md')->lockForEditing());
	}

	public function testEditingReadmeDoesNotLock(): void {
		$this->lockService->expects(self::never())->method('lock');

		self::assertTrue($this->context('Readme.md')->lockForEditing());
	}

	public function testGetLockOfOthers(): void {
		$lock = $this->createMock(ILock::class);
		$this->lockService->method('getLockByOthers')->willReturn($lock);

		self::assertSame($lock, $this->context('notes.md')->getLock());
	}

	private function realFileService(): FileService {
		$this->lockService->method('runInScope')->willReturnCallback(static fn (File $file, callable $callback) => $callback());
		return new FileService(
			new EncodingService(),
			$this->createMock(ISession::class),
			$this->createMock(IRootFolder::class),
			$this->lockService,
			$this->createMock(LoggerInterface::class),
			$this->createMock(IManager::class),
		);
	}

	private function fileWithContent(string $content, int $reads): File&MockObject {
		$file = $this->createMock(File::class);
		$file->method('isUpdateable')->willReturn(true);
		$file->method('getEtag')->willReturn('etag');
		$file->method('getMTime')->willReturn(1000);
		$file->method('getStorage')->willReturn($this->createMock(IStorage::class));
		$file->expects(self::exactly($reads))->method('getContent')->willReturn($content);
		return $file;
	}

	public function testOpeningReadsTheFileOnce(): void {
		$context = $this->contextOf($this->fileWithContent('# Title', 1), $this->realFileService());

		self::assertSame(hash('crc32', '# Title'), $context->buildDocument()->getChecksum());
		self::assertSame('# Title', $context->loadContent());
	}

	public function testChecksumIsComputedBeforeTheEncodingConversion(): void {
		$utf16 = "\xff\xfe" . mb_convert_encoding('Grüße', 'UTF-16LE', 'UTF-8');
		$context = $this->contextOf($this->fileWithContent($utf16, 1), $this->realFileService());

		self::assertSame(hash('crc32', $utf16), $context->buildDocument()->getChecksum());
		self::assertSame("\u{FEFF}Grüße", $context->loadContent());
	}

	public function testSavingReadsTheOldContentOnceAndKeepsTheNewOne(): void {
		$file = $this->fileWithContent('old', 1);
		$file->expects(self::once())->method('putContent')->with('new');
		$context = $this->contextOf($file, $this->realFileService());
		$document = new Document();

		$context->updateDocument($document);
		self::assertSame(hash('crc32', 'old'), $document->getChecksum());
		self::assertSame('old', $context->loadContent());

		$context->save('new', static fn () => $context->updateDocument($document));
		self::assertSame(hash('crc32', 'new'), $document->getChecksum());
		self::assertSame('new', $context->loadContent());
	}

	public function testAFailedReadIsRepeated(): void {
		$file = $this->createMock(File::class);
		$file->method('isUpdateable')->willReturn(true);
		$calls = 0;
		$file->method('getContent')->willReturnCallback(static function () use (&$calls): string {
			return $calls++ === 0 ? throw new LockedException('file') : 'content';
		});
		$context = $this->contextOf($file, $this->realFileService());

		try {
			$context->updateDocument(new Document());
			self::fail('The lock has to be reported');
		} catch (LockedException) {
		}
		self::assertSame('content', $context->loadContent());
	}
}
