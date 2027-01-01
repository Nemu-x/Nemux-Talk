<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Controller;

use DateTime;
use OCA\NemuxTalk\AppInfo\Application;
use OCA\NemuxTalk\Push\Crypto;
use OCA\NemuxTalk\Push\Delivery;
use OCA\NemuxTalk\Push\Push;
use OCA\NemuxTalk\Push\PushConfig;
use OCA\NemuxTalk\Push\Sender;
use OCA\NemuxTalk\Push\Store;
use OCA\NemuxTalk\Push\Vapid;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\ApiRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\OpenAPI;
use OCP\AppFramework\Http\Attribute\UserRateLimit;
use OCP\AppFramework\Http\DataResponse;
use OCP\AppFramework\OCSController;
use OCP\IRequest;
use OCP\ISession;
use OCP\Server;

/** The subscription of the browser that asks. Nobody can see or change those of others. */
#[OpenAPI(scope: OpenAPI::SCOPE_IGNORE)]
class PushController extends OCSController {
	public const COOKIE = 'nemux_talk_device';
	private const ACTIVATION_TTL = 300;
	private const TEST_TTL = 60;

	public function __construct(
		IRequest $request,
		private PushConfig $config,
		private Vapid $vapid,
		private Store $store,
		private Delivery $delivery,
		private ISession $session,
		private ?string $userId,
	) {
		parent::__construct(Application::APP_ID, $request);
	}

	#[NoAdminRequired]
	#[UserRateLimit(limit: 120, period: 600)]
	#[ApiRoute(verb: 'GET', url: '/api/v1/push')]
	public function status(): DataResponse {
		if (!$this->config->enabled()) {
			return self::error('disabled', Http::STATUS_CONFLICT);
		}
		return new DataResponse([
			'publicKey' => $this->vapid->publicKey(),
			'devices' => $this->store->countDevices((string)$this->userId),
		]);
	}

	/** Creates, confirms or changes the subscription. It is active once the token came back. */
	#[NoAdminRequired]
	#[UserRateLimit(limit: 30, period: 600)]
	#[ApiRoute(verb: 'POST', url: '/api/v1/push')]
	public function register(string $endpoint, string $p256dh, string $auth, bool $previews = true, bool $calls = true): DataResponse {
		if (!$this->config->enabled()) {
			return self::error('disabled', Http::STATUS_CONFLICT);
		}
		if (!$this->config->allowsEndpoint($endpoint)) {
			return self::error('endpoint', Http::STATUS_BAD_REQUEST);
		}
		[$point, $secret] = [Crypto::decode($p256dh), Crypto::decode($auth)];
		if (Crypto::peerKey($point) === null || strlen($secret) !== 16) {
			return self::error('keys', Http::STATUS_BAD_REQUEST);
		}

		$uid = (string)$this->userId;
		$device = (string)$this->request->getCookie(self::COOKIE);
		if (preg_match('/^[0-9a-f]{32}$/D', $device) !== 1) {
			$device = bin2hex(random_bytes(16));
		}
		['id' => $id, 'active' => $active] = $this->store->save(
			$uid,
			$endpoint,
			Crypto::encode($point),
			Crypto::encode($secret),
			$device,
			$this->tokenId(),
			$previews,
			$calls,
		);
		$sent = false;
		if (!$active) {
			$token = bin2hex(random_bytes(16));
			$this->store->setActivation($id, $token);
			$result = $this->delivery->sendNow(new Push(
				['id' => $id, 'endpoint' => $endpoint, 'p256dh' => Crypto::encode($point), 'auth' => Crypto::encode($secret)],
				['v' => 1, 't' => 'activation', 'token' => $token],
				self::ACTIVATION_TTL,
				true,
			));
			if ($result === Sender::GONE) {
				return self::error('gone', Http::STATUS_GONE);
			}
			$sent = $result === Sender::SENT;
		}
		$response = new DataResponse(['active' => $active, 'sent' => $sent]);
		$response->addCookie(self::COOKIE, $device, new DateTime('+1 year'));
		return $response;
	}

	/** Proves that a push reached this browser: only the encrypted message held the token. */
	#[NoAdminRequired]
	#[UserRateLimit(limit: 30, period: 600)]
	#[ApiRoute(verb: 'POST', url: '/api/v1/push/activate')]
	public function activate(string $token): DataResponse {
		if (!$this->store->activate((string)$this->userId, $token)) {
			return self::error('token', Http::STATUS_NOT_FOUND);
		}
		return new DataResponse(['active' => true]);
	}

	#[NoAdminRequired]
	#[UserRateLimit(limit: 10, period: 300)]
	#[ApiRoute(verb: 'POST', url: '/api/v1/push/test')]
	public function test(string $endpoint): DataResponse {
		$subscription = $this->store->find((string)$this->userId, $endpoint);
		if ($subscription === null || !$this->config->enabled()) {
			return self::error('unknown', Http::STATUS_NOT_FOUND);
		}
		if (!$subscription['active']) {
			return self::error('inactive', Http::STATUS_CONFLICT);
		}
		$id = bin2hex(random_bytes(8));
		$result = $this->delivery->sendNow(new Push($subscription, ['v' => 1, 't' => 'test', 'id' => $id], self::TEST_TTL, true));
		return match ($result) {
			Sender::SENT => new DataResponse(['id' => $id]),
			Sender::GONE => self::error('gone', Http::STATUS_GONE),
			default => self::error('push-service', Http::STATUS_BAD_GATEWAY),
		};
	}

	#[NoAdminRequired]
	#[UserRateLimit(limit: 30, period: 600)]
	#[ApiRoute(verb: 'DELETE', url: '/api/v1/push')]
	public function unregister(string $endpoint): DataResponse {
		$subscription = $this->store->find((string)$this->userId, $endpoint);
		if ($subscription !== null) {
			$this->store->deleteSubscription($subscription['id']);
		}
		return new DataResponse([]);
	}

	/** @param Http::STATUS_* $status */
	private static function error(string $code, int $status): DataResponse {
		return new DataResponse(['error' => $code], $status);
	}

	/**
	 * Id of the session, so that "revoke" in the security settings ends the notifications too.
	 * There is no public interface for it; the Notifications app does the same. Without the
	 * id everything else works, and the subscription ends with sign-out or after 60 days.
	 */
	private function tokenId(): int {
		try {
			if ($this->session->get('app_password') !== null) {
				return (int)$this->session->get('token-id');
			}
			return (int)Server::get(\OC\Authentication\Token\IProvider::class)->getToken($this->session->getId())->getId();
		} catch (\Throwable) {
			return 0;
		}
	}
}
