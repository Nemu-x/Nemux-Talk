<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Push;

use OCP\AppFramework\Services\IAppConfig;
use OCP\IConfig;

/** Settings of the administrator, see docs/admin/notifications.md. */
class PushConfig {
	/** Delivery: after the response when PHP can do that, otherwise within a short time limit. */
	public const DELIVERY_AUTO = 'auto';
	/** Delivery: never in a web request, only in background jobs. */
	public const DELIVERY_JOB = 'job';

	/** The push services of Chromium, Firefox, Safari and Edge. */
	private const HOSTS = '/^(fcm\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)+push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)$/D';

	public function __construct(
		private IAppConfig $app,
		private IConfig $system,
	) {
	}

	public function enabled(): bool {
		return $this->app->getAppValueBool('push_enabled', true)
			&& $this->system->getSystemValueBool('has_internet_connection', true);
	}

	public function delivery(): string {
		return $this->app->getAppValueString('push_delivery', self::DELIVERY_AUTO) === self::DELIVERY_JOB
			? self::DELIVERY_JOB
			: self::DELIVERY_AUTO;
	}

	/**
	 * The server sends requests to this address, and a browser chose it. That is why only
	 * known push services are accepted, and why a redirect is never followed.
	 */
	public function allowsEndpoint(string $endpoint): bool {
		if (strlen($endpoint) > 2000 || preg_match('/[^\x21-\x7e]|[\\\\#]/', $endpoint) === 1) {
			return false;
		}
		$parts = parse_url($endpoint);
		if ($parts === false || ($parts['scheme'] ?? '') !== 'https' || isset($parts['user']) || isset($parts['pass'])
			|| ($parts['path'] ?? '/') === '/') {
			return false;
		}
		$host = $parts['host'] ?? '';
		if (!isset($parts['port']) && preg_match(self::HOSTS, $host) === 1) {
			return true;
		}
		$own = array_filter(array_map('trim', explode(',', $this->app->getAppValueString('push_hosts'))));
		return in_array($host . (isset($parts['port']) ? ':' . $parts['port'] : ''), $own, true);
	}
}
