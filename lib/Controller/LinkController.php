<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Controller;

use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\RedirectResponse;
use OCP\Files\IRootFolder;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\IRequest;
use OCP\IURLGenerator;

/**
 * Opens the target of a relative link between Markdown files.
 *
 * The editor resolves a relative link like `sub/page.md` against the folder
 * of the open file and links to this route with the resulting path. Files
 * only opens files by id, so the path is looked up here and redirected.
 */
class LinkController extends Controller {
	public function __construct(
		string $appName,
		IRequest $request,
		private readonly IRootFolder $rootFolder,
		private readonly IURLGenerator $urlGenerator,
		private readonly ?string $userId,
	) {
		parent::__construct($appName, $request);
	}

	/**
	 * Redirect to a file or folder in the user's files by its path
	 *
	 * Redirects to the file when it exists, otherwise to the closest folder
	 * the path points into, so a broken link still lands somewhere useful.
	 *
	 * @param string $path Absolute path in the user's files, e.g. `/Notes/sub/page.md`
	 */
	#[NoAdminRequired]
	#[NoCSRFRequired]
	public function open(string $path = ''): RedirectResponse {
		$segments = self::segments($path);
		if ($segments === null || $this->userId === null) {
			return $this->folderRedirect([]);
		}

		$userFolder = $this->rootFolder->getUserFolder($this->userId);
		try {
			$node = $userFolder->get('/' . implode('/', $segments));
			return new RedirectResponse($this->urlGenerator->linkToRouteAbsolute(
				'files.View.showFile',
				['fileid' => $node->getId()],
			));
		} catch (NotFoundException|NotPermittedException) {
			return $this->folderRedirect(array_slice($segments, 0, -1));
		}
	}

	/**
	 * Split an absolute path into its segments
	 *
	 * @return list<string>|null null for paths that are not absolute or try to leave the folder
	 */
	private static function segments(string $path): ?array {
		if (!str_starts_with($path, '/') || str_contains($path, "\0")) {
			return null;
		}
		$segments = [];
		foreach (explode('/', $path) as $segment) {
			if ($segment === '' || $segment === '.') {
				continue;
			}
			if ($segment === '..') {
				return null;
			}
			$segments[] = $segment;
		}
		return $segments;
	}

	/**
	 * @param list<string> $segments
	 */
	private function folderRedirect(array $segments): RedirectResponse {
		return new RedirectResponse($this->urlGenerator->linkToRouteAbsolute(
			'files.view.index',
			['dir' => '/' . implode('/', $segments)],
		));
	}
}
