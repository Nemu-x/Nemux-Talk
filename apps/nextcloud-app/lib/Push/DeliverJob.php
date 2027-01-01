<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Push;

use OCP\AppFramework\Utility\ITimeFactory;
use OCP\BackgroundJob\TimedJob;

class DeliverJob extends TimedJob {
	private const SECONDS = 50;

	public function __construct(
		ITimeFactory $time,
		private Delivery $delivery,
		private Store $store,
		private PushConfig $config,
		private Stats $stats,
	) {
		parent::__construct($time);
		$this->setInterval(30);
	}

	#[\Override]
	protected function run($argument): void {
		$this->store->cleanUp();
		$this->stats->jobRan();
		if ($this->config->enabled()) {
			$this->delivery->sendQueued(microtime(true) + self::SECONDS);
		}
	}
}
