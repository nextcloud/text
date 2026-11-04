<?php

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

declare(strict_types=1);

use Nextcloud\Rector\Set\NextcloudSets;
use Rector\Config\RectorConfig;
use Rector\Renaming\Rector\Name\RenameClassRector;

return RectorConfig::configure()
	->withPaths([
		__DIR__ . '/appinfo',
		__DIR__ . '/lib',
		__DIR__ . '/tests',
	])
	->withPhpSets(php83: true)
	->withTypeCoverageLevel(0)
	->withSets([
		NextcloudSets::NEXTCLOUD_35,
	])
	->withSkip([
		// Drives the private OC\DB\Connection, which still throws Doctrine exceptions
		RenameClassRector::class => [
			__DIR__ . '/tests/unit/Migration/TextStepsIndexOracleTest.php',
		],
	])
	->withDeadCodeLevel(0)
	->withCodeQualityLevel(0);
