<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Listeners;

use OCA\Files\Event\LoadAdditionalScriptsEvent;
use OCA\Text\Service\ConfigService;
use OCA\Text\Service\InitialStateProvider;
use OCP\EventDispatcher\IEventDispatcher;
use OCP\IUser;
use OCP\IUserSession;
use OCP\Util;
use PHPUnit\Framework\Attributes\DataProvider;
use Test\TestCase;

class FilesLoadAdditionalScriptsListenerTest extends TestCase {
	protected function setUp(): void {
		parent::setUp();
		self::invokePrivate(Util::class, 'scripts', [[]]);
		self::invokePrivate(Util::class, 'scriptDeps', [[]]);
	}

	public static function dataUsers(): array {
		return [
			'off' => [false, false, false],
			'user' => [true, true, true],
			'guest' => [true, false, false],
		];
	}

	#[DataProvider('dataUsers')]
	public function testLoadsTheSummaryScriptForWhoCanSummarize(bool $enabled, bool $available, bool $loaded): void {
		$user = $this->createMock(IUser::class);
		$session = $this->createMock(IUserSession::class);
		$session->method('getUser')->willReturn($user);
		$config = $this->createMock(ConfigService::class);
		$config->method('isVersionSummariesEnabled')->willReturn($enabled);
		$config->method('isVersionSummariesAvailableFor')->with($user)->willReturn($available);

		(new FilesLoadAdditionalScriptsListener($this->createMock(InitialStateProvider::class), $this->createMock(IEventDispatcher::class), $config, $session))
			->handle(new LoadAdditionalScriptsEvent());

		$this->assertContains('text/js/text-files', Util::getScripts());
		$this->assertSame($loaded, in_array('text/js/text-version-summaries', Util::getScripts(), true));
	}
}
