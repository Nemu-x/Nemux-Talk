<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Push;

/** One encrypted message for one browser. */
final class Push {
	/**
	 * @param array{id: int, endpoint: string, p256dh: string, auth: string} $subscription
	 * @param array<string, mixed> $payload
	 * @param string $topic a newer message with the same topic replaces one that is not delivered yet
	 */
	public function __construct(
		public readonly array $subscription,
		public readonly array $payload,
		public readonly int $ttl,
		public readonly bool $urgent = false,
		public readonly string $topic = '',
		public readonly ?Event $event = null,
		public readonly int $attempts = 0,
		public readonly ?int $queueId = null,
	) {
	}
}
