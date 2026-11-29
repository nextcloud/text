<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Tests\Unit\Service;

use Closure;
use OCA\Text\Service\ConfigService;
use OCA\Text\Service\InitialStateProvider;
use OCP\AppFramework\Services\IInitialState;
use OCP\TaskProcessing\IManager;
use PHPUnit\Framework\TestCase;

class InitialStateProviderTest extends TestCase {
	public function testProvidesOnlyCurrentAssistantTaskTypes(): void {
		$initialState = new class implements IInitialState {
			public array $states = [];

			public function provideInitialState(string $key, $data): void {
				$this->states[$key] = $data;
			}

			public function provideLazyInitialState(string $key, Closure $closure): void {
			}
		};

		$configService = $this->createMock(ConfigService::class);
		$configService->method('isRichWorkspaceAvailable')->willReturn(true);
		$configService->method('isRichWorkspaceEnabledForUser')->willReturn(true);
		$configService->method('isOpenReadOnlyEnabled')->willReturn(false);
		$configService->method('getDefaultFileExtension')->willReturn('md');
		$configService->method('isRichEditingEnabled')->willReturn(true);
		$configService->method('isNotifyPushSyncEnabled')->willReturn(false);
		$configService->method('isFullWidthEditor')->willReturn(false);
		$configService->method('getOfflineReadonlyDelay')->willReturn(300);

		$taskType = static fn (string $name): array => [
			'name' => $name,
			'description' => '',
			'inputShape' => [],
			'outputShape' => [],
		];
		$taskTypes = [
			'core:text2text' => $taskType('Free prompt'),
			'core:text2text:formalization' => $taskType('Formalize text'),
			'core:text2text:headline' => $taskType('Generate a headline'),
			'core:text2text:reformulation' => $taskType('Reformulate text'),
			'core:text2text:simplification' => $taskType('Simplify text'),
			'core:text2text:summary' => $taskType('Summarize'),
			'core:text2text:topics' => $taskType('Extract topics'),
			'core:text2text:changetone' => $taskType('Change Tone'),
			'core:text2text:improve' => $taskType('Improve text'),
			'core:text2text:proofread' => $taskType('Proofread'),
			'core:text2text:translate' => $taskType('Translate'),
		];

		$taskProcessingManager = $this->createMock(IManager::class);
		$taskProcessingManager->method('getAvailableTaskTypes')->willReturn($taskTypes);

		$provider = new InitialStateProvider($initialState, $configService, $taskProcessingManager, 'user');
		$provider->provideState();

		$this->assertSame([
			'core:text2text',
			'core:text2text:summary',
			'core:text2text:changetone',
			'core:text2text:improve',
			'core:text2text:proofread',
		], array_column($initialState->states['taskprocessing'], 'id'));
		$this->assertTrue($initialState->states['translation_available']);
	}
}
