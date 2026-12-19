<?php

declare(strict_types=1);

namespace OC\Hooks {
	class Emitter {
	}
}

namespace OC\AppFramework\OCS {
	class BaseResponse {
	}
}

namespace OC\Files\Storage\Wrapper {
	use OCP\Files\Storage\IStorage;

	class Wrapper implements IStorage {
		public function __construct(array $parameters) {
		}
	}
}

namespace OCA\Collectives\Mount {

	use OC\Files\Storage\Wrapper\Wrapper;
	use OCP\Files\Storage\IConstructableStorage;

	class CollectiveStorage extends Wrapper implements IConstructableStorage {
	}
}

namespace OCA\Files\Event {
	class LoadAdditionalScriptsEvent extends \OCP\EventDispatcher\Event {
	}
}

namespace OCA\Files_Sharing\Event {
	abstract class BeforeTemplateRenderedEvent extends \OCP\EventDispatcher\Event {
		abstract public function getShare(): \OCP\Share\IShare;
	}
}

namespace OCA\Files_Sharing {
	abstract class SharedStorage implements \OCP\Files\Storage\IStorage {
		abstract public function getShare(): \OCP\Share\IShare;
	}
}

namespace OCA\TpAssistant\Event {

	use OCP\TextProcessing\Task;

	abstract class BeforeAssistantNotificationEvent extends \OCP\EventDispatcher\Event {
		abstract public function getTask(): Task;
		abstract public function setWantsNotification(bool $wantsNotification): void;
		abstract public function setNotificationTarget(?string $notificationTarget): void;
	}
}

namespace OCA\NotifyPush\Queue {
	interface IQueue {
		/**
		 * @param string $channel
		 * @param mixed $message
		 * @return void
		 */
		public function push(string $channel, $message);
	}
}

namespace OCA\Files_Versions\Events {
	abstract class VersionRestoredEvent extends \OCP\EventDispatcher\Event {
		abstract public function getVersion(): \OCA\Files_Versions\Versions\IVersion;
	}
}

namespace OCA\Files_Versions\Versions {
	abstract class IVersion {
		abstract public function getSourceFile(): \OCP\Files\File;
		/** @return int|string */
		abstract public function getRevisionId();
		abstract public function getTimestamp(): int;
		abstract public function getSize(): int|float;
	}

	interface IMetadataVersion {
		public function getMetadataValue(string $key): ?string;
	}

	interface IVersionManager {
		/** @return IVersion[] */
		public function getVersionsForFile(\OCP\IUser $user, \OCP\Files\FileInfo $file): array;
		/** @return resource|false */
		public function read(IVersion $version);
	}

	class BackendNotFoundException extends \Exception {
	}
}

namespace OCA\DAV\Connector\Sabre {
	class PublicAuth {
		public const DAV_AUTHENTICATED = '';

		public static function isShareInSession(\OCP\ISession $session, \OCP\Share\IShare $share): bool {
		}
	}
}
