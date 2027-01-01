<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Push;

use OCP\Notification\IDeferrableApp;
use OCP\Notification\INotification;

/**
 * Receives what Talk reports to the notification manager. Talk has decided by then who
 * gets a notification: muted conversations, "mentions only", and people who are reading
 * the conversation right now never arrive here.
 */
class NotificationApp implements IDeferrableApp {
	private bool $deferred = false;

	public function __construct(
		private Delivery $delivery,
	) {
	}

	#[\Override]
	public function defer(): void {
		$this->deferred = true;
	}

	#[\Override]
	public function flush(): void {
		$this->deferred = false;
		$this->delivery->settle();
	}

	#[\Override]
	public function notify(INotification $notification): void {
		if ($notification->getApp() === Event::APP && $this->delivery->add($notification) && !$this->deferred) {
			$this->delivery->settle();
		}
	}

	#[\Override]
	public function markProcessed(INotification $notification): void {
		if ($notification->getApp() === Event::APP && $notification->getObjectType() === 'call' && $notification->getObjectId() !== '') {
			// With a user: the call was answered on one of the devices. Without: a new call starts.
			$this->delivery->stopRinging($notification->getObjectId(), $notification->getUser());
		}
	}

	/** The notifications are counted by the Notifications app. */
	#[\Override]
	public function getCount(INotification $notification): int {
		return 0;
	}
}
