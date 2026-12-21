<?php

namespace OCA\Text\Tests;

use OCA\Text\AppInfo\Application;
use OCA\Text\Controller\ISessionAwareController;
use OCA\Text\Controller\TSessionAwareController;
use OCA\Text\Db\Document;
use OCA\Text\Db\Session;
use OCA\Text\Exception\AccountDisabledException;
use OCA\Text\Exception\InvalidSessionException;
use OCA\Text\Exception\SchemaVersionMismatchException;
use OCA\Text\Middleware\Attribute\RequireSchemaVersion;
use OCA\Text\Middleware\SessionMiddleware;
use OCA\Text\Service\DocumentService;
use OCA\Text\Service\FileService;
use OCA\Text\Service\SessionService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IL10N;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use PHPUnit\Framework\Attributes\DataProvider;
use Test\TestCase;

class SessionMiddlewareTest extends TestCase {
	private SessionMiddleware $middleware;
	private IRequest $request;
	private SessionService $sessionService;
	private DocumentService $documentService;
	private IUserSession $userSession;
	private IUserManager $userManager;
	private FileService $fileService;
	private string $documentId;
	private int $fileId = 999;

	protected function setUp(): void {
		parent::setUp();

		$this->request = $this->createMock(IRequest::class);
		$this->sessionService = $this->createMock(SessionService::class);
		$this->documentService = $this->createMock(DocumentService::class);
		$this->userSession = $this->createMock(IUserSession::class);
		$this->userManager = $this->createMock(IUserManager::class);
		$this->fileService = $this->createMock(FileService::class);

		$document = new Document();
		$document->setContextId($this->fileId);
		$document->setContextType('file');
		$document->generateId();
		$this->documentId = $document->id;
		$this->documentService->method('getDocument')->with($document->id)->willReturn($document);

		$this->middleware = new SessionMiddleware(
			$this->request,
			$this->sessionService,
			$this->documentService,
			$this->userSession,
			$this->createMock(IL10N::class),
			$this->userManager,
			$this->fileService,
		);
	}

	public function testUnauthenticatedAccessBlocked(): void {
		$this->expectException(InvalidSessionException::class);

		$this->fileService->expects($this->once())->method('checkFileAccessFromShare')->with(999, 'token')->willThrowException(new InvalidSessionException());

		$this->invokeMiddleware('token');
	}

	public function testAuthenticatedSingleIdAllowed(): void {
		$this->fileService->expects($this->once())->method('checkFileAccessFromShare')->with(999, 'token');

		$this->invokeMiddleware('token');
		$this->assertTrue(true);
	}

	public function testLoggedInUserWithValidToken(): void {
		$this->fileService->expects($this->once())->method('checkFileAccessFromShare')->with(999, 'token');

		$controller = $this->createMock(ISessionAwareController::class);
		$controller->expects($this->never())->method('setUser');

		$this->invokeMiddleware('token', 'user1', $controller);
	}

	public function testLoggedInUserWithOwnFile(): void {
		$user = $this->createMock(IUser::class);
		$user->method('getUID')->willReturn('user1');

		$this->fileService->expects($this->once())->method('checkFileAccessForUser')->with(999, 'user1');

		$controller = $this->createMock(ISessionAwareController::class);
		$controller->expects($this->once())->method('setUser');

		$this->invokeMiddleware(null, 'user1', $controller);
	}

	public function testLoggedInUserMissingFile(): void {
		$this->expectException(InvalidSessionException::class);

		$user = $this->createMock(IUser::class);
		$user->method('getUID')->willReturn('user1');

		$this->fileService->expects($this->once())->method('checkFileAccessForUser')->with(999, 'user1')->willThrowException(new InvalidSessionException());

		$this->invokeMiddleware(null, 'user1');
	}

	public function testLoggedInUserWithValidTokenMissingPassword(): void {
		$this->expectException(InvalidSessionException::class);

		$user = $this->createMock(IUser::class);
		$user->method('getUID')->willReturn('user1');

		$this->fileService->expects($this->once())->method('checkFileAccessFromShare')->with(999, 'token')->willThrowException(new InvalidSessionException());

		$this->invokeMiddleware('token', 'user1');
	}

	public function testDocumentSessionWithEnabledUserAllowed(): void {
		$session = new Session();
		$session->setUserId('alice');

		$user = $this->createMock(IUser::class);
		$user->method('isEnabled')->willReturn(true);

		$this->sessionService->method('getValidSession')->willReturn($session);
		$this->userManager->method('get')->with('alice')->willReturn($user);
		$this->documentService->method('getDocument')->willReturn($this->createMock(Document::class));

		$controller = $this->createMock(ISessionAwareController::class);
		$controller->expects($this->once())->method('setUser')->with($user);

		$this->invokeAssertDocumentSession($controller);
		$this->assertTrue(true);
	}

	public function testDocumentSessionWithDisabledUserBlocked(): void {
		$this->expectException(AccountDisabledException::class);

		$session = new Session();
		$session->setUserId('alice');

		$user = $this->createMock(IUser::class);
		$user->method('isEnabled')->willReturn(false);

		$this->sessionService->method('getValidSession')->willReturn($session);
		$this->userManager->method('get')->with('alice')->willReturn($user);

		$controller = $this->createMock(ISessionAwareController::class);
		$controller->expects($this->never())->method('setUser');

		$this->invokeAssertDocumentSession($controller);
	}

	public function testDocumentSessionWithNonexistentUserBlocked(): void {
		$this->expectException(AccountDisabledException::class);

		$session = new Session();
		$session->setUserId('alice');

		$this->sessionService->method('getValidSession')->willReturn($session);
		$this->userManager->method('get')->with('alice')->willReturn(null);

		$controller = $this->createMock(ISessionAwareController::class);
		$controller->expects($this->never())->method('setUser');

		$this->invokeAssertDocumentSession($controller);
	}

	public function testDocumentSessionGuestSessionSkipsUserCheck(): void {
		$session = new Session();

		$this->sessionService->method('getValidSession')->willReturn($session);
		$this->userManager->expects($this->never())->method('get');
		$this->documentService->method('getDocument')->willReturn($this->createMock(Document::class));

		$controller = $this->createMock(ISessionAwareController::class);

		$this->invokeAssertDocumentSession($controller, 'shareToken123');
		$this->assertTrue(true);
	}

	public static function incompleteSessionParamsProvider(): array {
		return [
			'no session params' => [null, null, null],
			'missing documentId' => [null, 1, 'sessionToken'],
			'missing sessionId' => ['123', null, 'sessionToken'],
			'missing sessionToken' => ['123', 1, null],
		];
	}

	#[DataProvider('incompleteSessionParamsProvider')]
	public function testDocumentSessionWithIncompleteParamsSkipsLookup(?string $documentId, ?int $sessionId, ?string $sessionToken): void {
		$this->expectException(InvalidSessionException::class);

		$this->request->method('getParam')->willReturnMap([
			['documentId', null, $documentId],
			['sessionId', null, $sessionId],
			['sessionToken', null, $sessionToken],
		]);
		$this->sessionService->expects($this->never())->method('getValidSession');

		$controller = $this->createMock(ISessionAwareController::class);
		self::invokePrivate($this->middleware, 'assertDocumentSession', [$controller]);
	}

	public function testBaseVersionEtagWithoutDocumentIdSkipsLookup(): void {
		$this->request->method('getParam')->willReturnMap([
			['documentId', null, null],
			['baseVersionEtag', null, 'etag'],
		]);

		$documentService = $this->createMock(DocumentService::class);
		$documentService->expects($this->never())->method('getDocument');
		$middleware = new SessionMiddleware(
			$this->request,
			$this->sessionService,
			$documentService,
			$this->userSession,
			$this->createMock(IL10N::class),
			$this->userManager,
			$this->fileService,
		);

		self::invokePrivate($middleware, 'assertDocumentBaseVersionEtag');
	}

	public static function dataOtherSchemaVersion(): array {
		return [
			'older' => [Application::SCHEMA_VERSION - 1],
			'newer' => [Application::SCHEMA_VERSION + 1],
		];
	}

	/**
	 * @dataProvider dataOtherSchemaVersion
	 */
	public function testOtherSchemaVersionRejected(int $schemaVersion): void {
		$this->request->method('getParam')->willReturnMap([
			['schemaVersion', null, $schemaVersion],
		]);

		$this->expectException(SchemaVersionMismatchException::class);
		$this->middleware->beforeController($this->createSchemaVersionController(), 'push');
	}

	public function testMissingSchemaVersionCountsAsFirstVersion(): void {
		$this->request->method('getParam')->willReturnMap([
			['schemaVersion', null, null],
		]);

		if (Application::SCHEMA_VERSION !== 1) {
			$this->expectException(SchemaVersionMismatchException::class);
		}
		$this->middleware->beforeController($this->createSchemaVersionController(), 'push');
		$this->addToAssertionCount(1);
	}

	public function testCurrentSchemaVersionAccepted(): void {
		$this->request->method('getParam')->willReturnMap([
			['schemaVersion', null, (string)Application::SCHEMA_VERSION],
		]);

		$this->middleware->beforeController($this->createSchemaVersionController(), 'push');
		$this->addToAssertionCount(1);
	}

	public function testAfterExceptionMapsSchemaVersionMismatchToPreconditionFailed(): void {
		$response = $this->middleware->afterException($this->createSchemaVersionController(), 'push', new SchemaVersionMismatchException());

		$this->assertInstanceOf(JSONResponse::class, $response);
		$this->assertSame(Http::STATUS_PRECONDITION_FAILED, $response->getStatus());
		$this->assertSame(SchemaVersionMismatchException::REASON, $response->getData()['reason']);
		$this->assertSame(Application::SCHEMA_VERSION, $response->getData()['schemaVersion']);
	}

	public function testAfterExceptionMapsAccountDisabledToForbidden(): void {
		$controller = $this->createMock(ISessionAwareController::class);

		$response = $this->middleware->afterException($controller, 'push', new AccountDisabledException());

		$this->assertInstanceOf(JSONResponse::class, $response);
		$this->assertSame(Http::STATUS_FORBIDDEN, $response->getStatus());
	}

	private function createSchemaVersionController(): Controller&ISessionAwareController {
		return new class('text', $this->request) extends Controller implements ISessionAwareController {
			use TSessionAwareController;

			#[RequireSchemaVersion]
			public function push(): void {
			}
		};
	}

	private function invokeAssertDocumentSession(ISessionAwareController $controller, ?string $shareToken = null): void {
		$this->request->method('getParam')->willReturnMap([
			['documentId', null, $this->documentId],
			['sessionId', null, 1],
			['sessionToken', null, 'sessionToken'],
			['token', null, $shareToken],
		]);

		self::invokePrivate($this->middleware, 'assertDocumentSession', [$controller]);
	}

	private function invokeMiddleware(?string $token, ?string $userName = null, ?ISessionAwareController $controller = null): void {
		$this->request->method('getParam')->willReturnMap([
			['fileId', null, $this->fileId],
			['shareToken', null, $token],
		]);

		$user = null;
		if ($userName !== null) {
			$user = $this->createMock(IUser::class);
			$user->method('getUID')->willReturn('user1');
		}
		$this->userSession->method('getUser')->willReturn($user);

		$controller ??= $this->createMock(ISessionAwareController::class);
		self::invokePrivate($this->middleware, 'assertUserOrShareToken', [$controller]);
	}
}
