<?php

declare(strict_types=1);
/**
 * SPDX-FileCopyrightText: 2020 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Listeners;

use OCA\Files\Event\LoadAdditionalScriptsEvent;
use OCA\Text\Service\ConfigService;
use OCA\Text\Service\InitialStateProvider;
use OCP\Collaboration\Reference\RenderReferenceEvent;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventDispatcher;
use OCP\EventDispatcher\IEventListener;
use OCP\IUserSession;

/**
 * @implements IEventListener<Event>
 */
class FilesLoadAdditionalScriptsListener implements IEventListener {
	public function __construct(
		private readonly InitialStateProvider $initialStateProvider,
		private readonly IEventDispatcher $eventDispatcher,
		private readonly ConfigService $configService,
		private readonly IUserSession $userSession,
	) {
	}

	public function handle(Event $event): void {
		if (!$event instanceof LoadAdditionalScriptsEvent) {
			return;
		}

		\OCP\Util::addInitScript('text', 'text-init');
		\OCP\Util::addScript('text', 'text-files');
		// Add associated styles
		\OCP\Util::addStyle('text', 'text-init');
		\OCP\Util::addStyle('text', 'text-files');
		// Only for who can summarize: Files pages load nothing for them otherwise
		if ($this->configService->isVersionSummariesAvailableFor($this->userSession->getUser())) {
			\OCP\Util::addScript('text', 'text-version-summaries');
		}

		$this->initialStateProvider->provideState();
		// The viewer no longer has an event of its own to hang this on: the
		// smart picker and link previews of a file opened from here need it
		$this->eventDispatcher->dispatchTyped(new RenderReferenceEvent());
	}
}
