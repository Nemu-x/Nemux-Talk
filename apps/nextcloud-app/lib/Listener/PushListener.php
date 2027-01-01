<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Listener;

use OCA\NemuxTalk\Controller\PushController;
use OCA\NemuxTalk\Push\Delivery;
use OCA\NemuxTalk\Push\Store;
use OCP\Authentication\Events\TokenInvalidatedEvent;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\IRequest;
use OCP\User\Events\BeforeUserLoggedOutEvent;
use OCP\User\Events\PasswordUpdatedEvent;
use OCP\User\Events\UserDeletedEvent;

/**
 * @template-implements IEventListener<Event>
 */
class PushListener implements IEventListener {
	public function __construct(
		private Store $store,
		private Delivery $delivery,
		private IRequest $request,
	) {
	}

	#[\Override]
	public function handle(Event $event): void {
		if ($event instanceof BeforeUserLoggedOutEvent) {
			$device = (string)$this->request->getCookie(PushController::COOKIE);
			if ($device !== '' && $event->getUser() !== null) {
				$this->store->forgetDevice($event->getUser()->getUID(), $device);
			}
		} elseif ($event instanceof TokenInvalidatedEvent) {
			$this->store->forgetToken($event->getToken()->getUID(), $event->getToken()->getId());
		} elseif ($event instanceof PasswordUpdatedEvent) {
			// A new password signs out the other devices. Those that stay register again by themselves.
			$this->store->forgetUser($event->getUid());
		} elseif ($event instanceof UserDeletedEvent) {
			$this->store->forgetUser($event->getUser()->getUID());
		} elseif ($event instanceof \OCA\Talk\Events\CallEndedEvent || $event instanceof \OCA\Talk\Events\CallEndedForEveryoneEvent) {
			$this->delivery->callEnded($event->getRoom()->getToken());
		}
	}
}
