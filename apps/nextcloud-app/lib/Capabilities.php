<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk;

use OCA\NemuxTalk\Push\PushConfig;
use OCP\Capabilities\ICapability;

class Capabilities implements ICapability {
	public function __construct(
		private PushConfig $config,
	) {
	}

	/** @return array{nemux_talk: array{push: int}} version of the push API, 0 when it is switched off */
	#[\Override]
	public function getCapabilities(): array {
		return ['nemux_talk' => ['push' => $this->config->enabled() ? 1 : 0]];
	}
}
