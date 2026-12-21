<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2019 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Db;

use OCP\AppFramework\Db\SnowflakeAwareEntity;
use OCP\DB\Schema\ColumnType;

/**
 * @method getCurrentVersion(): int
 * @method setCurrentVersion(int $version): void
 * @method getLastSavedVersion(): int
 * @method setLastSavedVersion(int $version): void
 * @method getInitialVersion(): int
 * @method setInitialVersion(int $version): void
 * @method getLastSavedVersionTime(): int
 * @method setLastSavedVersionTime(int $time): void
 * @method getLastSavedVersionEtag(): string
 * @method setLastSavedVersionEtag(string $etag): void
 * @method getBaseVersionEtag(): string
 * @method setBaseVersionEtag(string $etag): void
 * @method getChecksum(): ?string
 * @method setChecksum(?string $checksum): void
 * @method getContextType(): string
 * @method setContextType(string $contextType): void
 * @method getContextId(): int
 * @method setContextId(int $contextId): void
 * @method getSchemaVersion(): int
 * @method setSchemaVersion(int $schemaVersion): void
 */
class Document extends SnowflakeAwareEntity implements \JsonSerializable {
	/** @var ?string $id
	 * @psalm-suppress NonInvariantDocblockPropertyType
	 */
	public $id = null;
	// TODO: Remove obsolete field `currentVersion`
	protected int $currentVersion = 0;
	protected int $lastSavedVersion = 0;
	protected int $initialVersion = 0;
	protected int $lastSavedVersionTime = 0;
	protected int $lastAttachmentCleanup = 0;
	protected string $lastSavedVersionEtag = '';
	protected string $baseVersionEtag = '';
	protected ?string $checksum = null;
	protected string $contextType = '';
	protected int $contextId = 0;
	protected int $schemaVersion = 0;

	public function __construct() {
		$this->addType('id', ColumnType::String);
		$this->addType('currentVersion', ColumnType::Integer);
		$this->addType('lastSavedVersion', ColumnType::Integer);
		$this->addType('lastSavedVersionTime', ColumnType::Integer);
		$this->addType('lastAttachmentCleanup', ColumnType::Bigint);
		$this->addType('initialVersion', ColumnType::Integer);
		$this->addType('checksum', ColumnType::String);
		$this->addType('contextType', ColumnType::String);
		$this->addType('contextId', ColumnType::Integer);
		$this->addType('schemaVersion', ColumnType::Integer);
	}

	public function getLastAttachmentCleanup(): int {
		return $this->lastAttachmentCleanup;
	}

	public function setLastAttachmentCleanup(int $time): void {
		$this->setter('lastAttachmentCleanup', [$time]);
	}

	public function jsonSerialize(): array {
		return [
			'id' => $this->id,
			'lastSavedVersion' => $this->lastSavedVersion,
			'lastSavedVersionTime' => $this->lastSavedVersionTime,
			'baseVersionEtag' => $this->baseVersionEtag,
			'initialVersion' => $this->initialVersion,
			'checksum' => $this->checksum,
			'contextType' => $this->contextType,
			'contextId' => $this->contextId,
		];
	}

	/**
	 * Short identifier - mostly for logging
	 */
	public function toString(): string {
		return $this->contextType . ' (' . $this->contextId . ')';
	}
}
