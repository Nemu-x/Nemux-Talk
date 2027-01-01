<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Service;

use InvalidArgumentException;
use OCP\AppFramework\Services\IAppConfig;

/**
 * What Nemux Talk offers. The switches change nothing in Talk: whoever may call there can
 * still do so with another client. "previews" is enforced when a push is sent, and "push"
 * is the same switch as in docs/admin/notifications.md.
 */
class Features {
	public const DEFAULTS = [
		'audioCalls' => true,
		'videoCalls' => true,
		'screenShare' => true,
		'push' => true,
		'previews' => true,
		'voiceMessages' => true,
		'sounds' => true,
		'userThemes' => true,
	];

	public function __construct(
		private IAppConfig $config,
	) {
	}

	public function enabled(string $name): bool {
		return $this->config->getAppValueBool(self::key($name), self::DEFAULTS[$name]);
	}

	/** @return array<string, bool> */
	public function values(): array {
		$values = [];
		foreach (array_keys(self::DEFAULTS) as $name) {
			$values[$name] = $this->enabled($name);
		}
		return $values;
	}

	/**
	 * @param array<array-key, mixed> $input only the switches to change
	 * @throws InvalidArgumentException with the name of the invalid switch
	 */
	public function save(array $input): void {
		foreach ($input as $name => $value) {
			if (!isset(self::DEFAULTS[$name]) || !is_bool($value)) {
				throw new InvalidArgumentException((string)$name);
			}
		}
		foreach ($input as $name => $value) {
			$this->config->setAppValueBool(self::key((string)$name), $value);
		}
	}

	public function reset(): void {
		foreach (array_keys(self::DEFAULTS) as $name) {
			$this->config->deleteAppValue(self::key($name));
		}
	}

	private static function key(string $name): string {
		return $name === 'push' ? 'push_enabled' : 'feature_' . $name;
	}
}
