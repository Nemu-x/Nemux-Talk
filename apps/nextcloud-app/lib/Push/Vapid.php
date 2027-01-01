<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Push;

use OCA\NemuxTalk\AppInfo\Application;
use OCP\AppFramework\Services\IAppConfig;
use OCP\IURLGenerator;
use OpenSSLAsymmetricKey;
use RuntimeException;

/** The key pair that identifies this server to the push services. The private half never leaves it. */
class Vapid {
	private const KEY = 'push_private_key';
	private const LIFETIME = 12 * 3600;

	private ?OpenSSLAsymmetricKey $key = null;
	/** @var array<string, string> */
	private array $headers = [];

	public function __construct(
		private IAppConfig $config,
		private IURLGenerator $urls,
	) {
	}

	public function publicKey(): string {
		return Crypto::encode(Crypto::publicKey($this->key()));
	}

	public function authorization(string $endpoint): string {
		$parts = parse_url($endpoint);
		$audience = 'https://' . $parts['host'] . (isset($parts['port']) ? ':' . $parts['port'] : '');
		return $this->headers[$audience] ??= Crypto::authorization(
			$this->key(),
			$audience,
			$this->contact(),
			time() + self::LIFETIME,
		);
	}

	/** Every subscription is bound to the old key, so the caller has to delete them as well. */
	public function rotate(): void {
		$this->config->deleteAppValue(self::KEY);
		$this->key = null;
		$this->headers = [];
		$this->key();
	}

	public function delete(): void {
		$this->config->deleteAppValue(self::KEY);
		$this->key = null;
		$this->headers = [];
	}

	private function key(): OpenSSLAsymmetricKey {
		if ($this->key !== null) {
			return $this->key;
		}
		$pem = $this->config->getAppValueString(self::KEY, '', true);
		if ($pem === '') {
			if (!openssl_pkey_export(Crypto::newKey(), $pem)) {
				throw new RuntimeException('OpenSSL cannot export the key of ' . Application::APP_ID);
			}
			$this->config->setAppValueString(self::KEY, $pem, lazy: true, sensitive: true);
		}
		return $this->key = openssl_pkey_get_private($pem) ?: throw new RuntimeException('The push key cannot be read');
	}

	/** Push services want to know whom to contact about a sender. */
	private function contact(): string {
		$contact = $this->config->getAppValueString('push_contact');
		if ($contact !== '') {
			return $contact;
		}
		$server = $this->urls->getAbsoluteURL('/');
		// Apple refuses tokens without a valid address.
		return str_starts_with($server, 'https://') ? $server : 'https://github.com/Nemu-x/Nemux-Talk';
	}
}
