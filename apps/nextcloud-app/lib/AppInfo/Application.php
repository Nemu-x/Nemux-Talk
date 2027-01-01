<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\AppInfo;

use OCA\NemuxTalk\Capabilities;
use OCA\NemuxTalk\Listener\PushListener;
use OCA\NemuxTalk\Push\NotificationApp;
use OCP\AppFramework\App;
use OCP\AppFramework\Bootstrap\IBootContext;
use OCP\AppFramework\Bootstrap\IBootstrap;
use OCP\AppFramework\Bootstrap\IRegistrationContext;
use OCP\Authentication\Events\TokenInvalidatedEvent;
use OCP\Notification\IManager;
use OCP\User\Events\BeforeUserLoggedOutEvent;
use OCP\User\Events\PasswordUpdatedEvent;
use OCP\User\Events\UserDeletedEvent;

class Application extends App implements IBootstrap {
	public const APP_ID = 'nemux_talk';

	public function __construct(array $urlParams = []) {
		parent::__construct(self::APP_ID, $urlParams);
	}

	#[\Override]
	public function register(IRegistrationContext $context): void {
		$context->registerCapability(Capabilities::class);
		foreach ([
			BeforeUserLoggedOutEvent::class,
			PasswordUpdatedEvent::class,
			UserDeletedEvent::class,
			TokenInvalidatedEvent::class,
			// Documented events of Talk. Only names, so nothing breaks while Talk is missing.
			\OCA\Talk\Events\CallEndedEvent::class,
			\OCA\Talk\Events\CallEndedForEveryoneEvent::class,
		] as $event) {
			$context->registerEventListener($event, PushListener::class);
		}
	}

	#[\Override]
	public function boot(IBootContext $context): void {
		// One more receiver next to the Notifications app. Nothing is replaced: that app
		// keeps its own list, its own subscriptions and its own delivery.
		$context->injectFn(static function (IManager $notifications): void {
			$notifications->registerApp(NotificationApp::class);
		});
	}
}
