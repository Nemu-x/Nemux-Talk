<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Service;

use OCA\NemuxTalk\AppInfo\Application;
use OCA\NemuxTalk\Push\PushConfig;
use OCA\NemuxTalk\Push\Stats;
use OCA\NemuxTalk\Push\Store;
use OCP\App\IAppManager;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\IAppConfig;
use OCP\IDBConnection;
use OCP\ServerVersion;

/**
 * What an administrator needs to find a problem: versions, numbers and times. Never
 * secrets, addresses, names or push endpoints, as this gets pasted into bug reports.
 */
class Diagnostics {
	private const EXTENSIONS = ['curl', 'gd', 'openssl', 'mbstring', 'json'];
	private const TABLES = ['nemux_push_subs', 'nemux_push_queue', 'nemux_push_calls', 'nemux_push_stats'];

	public function __construct(
		private ServerVersion $version,
		private IAppManager $apps,
		private IAppConfig $config,
		private IDBConnection $db,
		private PushConfig $push,
		private Store $store,
		private Stats $stats,
		private ITimeFactory $time,
	) {
	}

	/** @return array<string, array<string, mixed>> */
	public function report(): array {
		$talk = $this->apps->isEnabledForAnyone('spreed');
		$missing = array_filter(self::TABLES, fn (string $table): bool => !$this->db->tableExists($table));
		return [
			'versions' => [
				'nemux' => $this->apps->getAppVersion(Application::APP_ID),
				'nextcloud' => $this->version->getVersionString(),
				'talk' => $talk ? $this->apps->getAppVersion('spreed') : null,
				'php' => PHP_MAJOR_VERSION . '.' . PHP_MINOR_VERSION . '.' . PHP_RELEASE_VERSION,
				'sapi' => PHP_SAPI,
				'database' => $this->db->getDatabaseProvider(true),
			],
			'checks' => [
				'talk' => $talk,
				'extensions' => array_values(array_filter(self::EXTENSIONS, static fn (string $name): bool => !extension_loaded($name))) === [],
				'migrations' => $missing === [],
				'cron' => $this->config->getValueString('core', 'backgroundjobs_mode', 'ajax') === 'cron',
			],
			'push' => $missing === [] ? $this->pushReport() : [],
		];
	}

	/** @return array<string, mixed> */
	private function pushReport(): array {
		return [
			'enabled' => $this->push->enabled(),
			'delivery' => $this->push->delivery(),
			// PHP-FPM answers first and sends afterwards.
			'afterResponse' => function_exists('fastcgi_finish_request'),
			'now' => $this->time->getTime(),
		] + $this->store->counts() + $this->stats->summary();
	}
}
