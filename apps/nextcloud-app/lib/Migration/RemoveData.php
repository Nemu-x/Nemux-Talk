<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Migration;

use OCA\NemuxTalk\Push\Stats;
use OCA\NemuxTalk\Push\Store;
use OCA\NemuxTalk\Push\Vapid;
use OCP\Migration\IOutput;
use OCP\Migration\IRepairStep;

/**
 * Nextcloud runs this when the app is disabled, which also happens before it is removed.
 * Everything that belongs to people and devices goes. The branding stays, because updates
 * of Nextcloud can disable apps for a while; "occ nemux_talk:purge" deletes it as well.
 */
class RemoveData implements IRepairStep {
	public function __construct(
		private Store $store,
		private Vapid $vapid,
		private Stats $stats,
	) {
	}

	#[\Override]
	public function getName(): string {
		return 'Delete the push subscriptions of Nemux Talk';
	}

	#[\Override]
	public function run(IOutput $output): void {
		$this->store->clear();
		$this->vapid->delete();
		$this->stats->clear();
	}
}
