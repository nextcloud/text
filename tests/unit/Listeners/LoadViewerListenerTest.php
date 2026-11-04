<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Listeners;

use OCA\Text\Service\ConfigService;
use OCP\AppFramework\Http\Events\BeforeTemplateRenderedEvent;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\AppFramework\Services\IInitialState;
use OCP\IUser;
use OCP\IUserSession;
use PHPUnit\Framework\Attributes\DataProvider;
use Test\TestCase;

class LoadViewerListenerTest extends TestCase {
	public static function dataPages(): array {
		return [
			'off' => [false, TemplateResponse::RENDER_AS_USER, true, []],
			'error page' => [true, TemplateResponse::RENDER_AS_ERROR, true, []],
			'user' => [true, TemplateResponse::RENDER_AS_USER, true, ['version_summaries' => true]],
			'guest' => [true, TemplateResponse::RENDER_AS_USER, false, ['version_summaries' => false]],
		];
	}

	#[DataProvider('dataPages')]
	public function testTellsPagesWhetherComparisonsOfferSummaries(bool $enabled, string $renderAs, bool $available, array $expected): void {
		$user = $this->createMock(IUser::class);
		$session = $this->createMock(IUserSession::class);
		$session->method('getUser')->willReturn($user);
		$config = $this->createMock(ConfigService::class);
		$config->method('isVersionSummariesEnabled')->willReturn($enabled);
		$config->method('isVersionSummariesAvailableFor')->with($user)->willReturn($available);
		$provided = [];
		$initialState = $this->createMock(IInitialState::class);
		$initialState->method('provideLazyInitialState')->willReturnCallback(function (string $key, \Closure $value) use (&$provided): void {
			$provided[$key] = $value();
		});

		(new LoadViewerListener($initialState, $session, $config))
			->handle(new BeforeTemplateRenderedEvent(true, new TemplateResponse('files', 'index', [], $renderAs)));

		$this->assertSame($expected, $provided);
	}
}
