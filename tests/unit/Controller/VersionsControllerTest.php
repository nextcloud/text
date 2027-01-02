<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Controller;

use OCA\Text\Model\VersionEnd;
use OCA\Text\Service\VersionAccessService;
use OCP\AppFramework\Http;
use OCP\Files\File;
use OCP\Files\IRootFolder;
use OCP\Files\IUserFolder;
use OCP\Files\NotFoundException;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserSession;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\MockObject\MockObject;
use Test\TestCase;

class VersionsControllerTest extends TestCase {
	private VersionAccessService&MockObject $versionAccessService;
	private IUserSession&MockObject $userSession;
	private IRootFolder&MockObject $rootFolder;
	private VersionsController $controller;

	protected function setUp(): void {
		parent::setUp();
		$this->versionAccessService = $this->createMock(VersionAccessService::class);
		$this->userSession = $this->createMock(IUserSession::class);
		$this->rootFolder = $this->createMock(IRootFolder::class);
		$this->controller = new VersionsController('text', $this->createMock(IRequest::class), $this->versionAccessService, $this->rootFolder, $this->userSession);
	}

	public static function dataNotFound(): array {
		return [
			'without a user' => [false, false],
			'for a file the user cannot compare' => [true, false],
			// As for a file whose owner is gone
			'when the versions backend cannot find the file' => [true, true],
		];
	}

	#[DataProvider('dataNotFound')]
	public function testAnswersNotFound(bool $signedIn, bool $comparable): void {
		$this->userSession->method('getUser')->willReturn($signedIn ? $this->createMock(IUser::class) : null);
		$resolve = $this->versionAccessService->expects($signedIn ? $this->once() : $this->never())->method('resolveFile');
		if ($comparable) {
			$resolve->willReturn($this->createMock(File::class));
		} else {
			$resolve->willThrowException(new NotFoundException());
		}
		$this->versionAccessService->expects($comparable ? $this->once() : $this->never())->method('listVersions')->willThrowException(new NotFoundException());

		$response = $this->controller->index(42);

		$this->assertSame([Http::STATUS_NOT_FOUND, []], [$response->getStatus(), $response->getData()]);
	}

	public function testListsTheVersionsWithThePathOfTheFile(): void {
		$user = $this->createMock(IUser::class);
		$user->method('getUID')->willReturn('alice');
		$this->userSession->method('getUser')->willReturn($user);
		$file = $this->createMock(File::class);
		$file->method('getPath')->willReturn('/alice/files/Notes/plan.md');
		$userFolder = $this->createMock(IUserFolder::class);
		$userFolder->method('getRelativePath')->with('/alice/files/Notes/plan.md')->willReturn('/Notes/plan.md');
		$this->rootFolder->method('getUserFolder')->with('alice')->willReturn($userFolder);
		$versions = [new VersionEnd('current', 2000, 30, '', 'alice', 'Alice', null), new VersionEnd('1000', 1000, 20, 'Draft', 'bob', 'Bob', null)];
		$this->versionAccessService->method('resolveFile')->with($user, 42)->willReturn($file);
		$this->versionAccessService->method('listVersions')->with($user, $file)->willReturn($versions);
		$this->versionAccessService->method('hasVersions')->willReturn(true);

		$response = $this->controller->index(42);

		$this->assertSame(Http::STATUS_OK, $response->getStatus());
		$this->assertSame(['fileId' => 42, 'path' => '/Notes/plan.md', 'versions' => $versions, 'versionsAvailable' => true], $response->getData());
	}
}
