<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Controller;

use OCP\AppFramework\Http\RedirectResponse;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\IUserFolder;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\IRequest;
use OCP\IURLGenerator;
use PHPUnit\Framework\MockObject\MockObject;
use Test\TestCase;

class LinkControllerTest extends TestCase {
	private IRootFolder&MockObject $rootFolder;
	private IUserFolder&MockObject $userFolder;
	private IURLGenerator&MockObject $urlGenerator;

	protected function setUp(): void {
		parent::setUp();
		$this->userFolder = $this->createMock(IUserFolder::class);
		$this->rootFolder = $this->createMock(IRootFolder::class);
		$this->rootFolder->method('getUserFolder')
			->with('alice')
			->willReturn($this->userFolder);
		$this->urlGenerator = $this->createMock(IURLGenerator::class);
		$this->urlGenerator->method('linkToRouteAbsolute')
			->willReturnCallback(static fn (string $route, array $params): string => $route . '?' . http_build_query($params));
	}

	private function controller(?string $userId = 'alice'): LinkController {
		return new LinkController(
			'text',
			$this->createMock(IRequest::class),
			$this->rootFolder,
			$this->urlGenerator,
			$userId,
		);
	}

	private function fileWithId(int $id): File&MockObject {
		$file = $this->createMock(File::class);
		$file->method('getId')->willReturn($id);
		return $file;
	}

	public function testRedirectsToExistingFile(): void {
		$this->userFolder->expects($this->once())
			->method('get')
			->with('/Notes/sub/page.md')
			->willReturn($this->fileWithId(42));

		$response = $this->controller()->open('/Notes/sub/page.md');

		$this->assertInstanceOf(RedirectResponse::class, $response);
		$this->assertSame('files.View.showFile?fileid=42', $response->getRedirectURL());
	}

	public function testRedirectsToExistingFolder(): void {
		$folder = $this->createMock(Folder::class);
		$folder->method('getId')->willReturn(7);
		$this->userFolder->method('get')->with('/Notes/sub')->willReturn($folder);

		$response = $this->controller()->open('/Notes/sub');

		$this->assertSame('files.View.showFile?fileid=7', $response->getRedirectURL());
	}

	public function testNormalizesEmptyAndDotSegments(): void {
		$this->userFolder->expects($this->once())
			->method('get')
			->with('/Notes/page.md')
			->willReturn($this->fileWithId(3));

		$response = $this->controller()->open('//Notes/./page.md');

		$this->assertSame('files.View.showFile?fileid=3', $response->getRedirectURL());
	}

	public function testMissingFileRedirectsToItsFolder(): void {
		$this->userFolder->method('get')->willThrowException(new NotFoundException());

		$response = $this->controller()->open('/Notes/sub/missing.md');

		$this->assertSame('files.view.index?' . http_build_query(['dir' => '/Notes/sub']), $response->getRedirectURL());
	}

	public function testForbiddenFileRedirectsToItsFolder(): void {
		$this->userFolder->method('get')->willThrowException(new NotPermittedException());

		$response = $this->controller()->open('/Notes/secret.md');

		$this->assertSame('files.view.index?' . http_build_query(['dir' => '/Notes']), $response->getRedirectURL());
	}

	public static function invalidPaths(): array {
		return [
			'empty' => [''],
			'relative' => ['Notes/page.md'],
			'parent segment' => ['/Notes/../../other/page.md'],
			'parent at start' => ['/../page.md'],
			'null byte' => ["/Notes/page.md\0.png"],
		];
	}

	/**
	 * @dataProvider invalidPaths
	 */
	public function testInvalidPathsRedirectToRootFolder(string $path): void {
		$this->userFolder->expects($this->never())->method('get');

		$response = $this->controller()->open($path);

		$this->assertSame('files.view.index?' . http_build_query(['dir' => '/']), $response->getRedirectURL());
	}

	public function testWithoutUserRedirectsToRootFolder(): void {
		$this->rootFolder->expects($this->never())->method('getUserFolder');

		$response = $this->controller(null)->open('/Notes/page.md');

		$this->assertSame('files.view.index?' . http_build_query(['dir' => '/']), $response->getRedirectURL());
	}
}
