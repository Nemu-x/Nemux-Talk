<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: Round Table contributors
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * The key handling and the message encryption are adapted from
 * lib/Service/PushService.php of https://github.com/Mikweb2025-design/roundtable
 * at commit 430b4fd5b2c2dad9e68e273f0f682f10329592fe.
 */

namespace OCA\NemuxTalk\Push;

use OpenSSLAsymmetricKey;
use RuntimeException;

/** Message encryption (RFC 8291, RFC 8188) and sender identification (RFC 8292) for Web Push. */
final class Crypto {
	/** DER header of an uncompressed P-256 public key. */
	private const SPKI = '3059301306072a8648ce3d020106082a8648ce3d030107034200';
	private const RECORD_SIZE = 4096;
	/** What push services have to accept, less header, tag and padding mark. */
	public const MAX_PLAINTEXT = 3993;

	public static function encode(string $binary): string {
		return rtrim(strtr(base64_encode($binary), '+/', '-_'), '=');
	}

	public static function decode(string $text): string {
		return (string)base64_decode(strtr($text, '-_', '+/'), true);
	}

	public static function newKey(): OpenSSLAsymmetricKey {
		return openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC])
			?: throw new RuntimeException('OpenSSL cannot create P-256 keys');
	}

	/** The 65 bytes that browsers use as public key. */
	public static function publicKey(OpenSSLAsymmetricKey $key): string {
		$ec = openssl_pkey_get_details($key)['ec'] ?? throw new RuntimeException('Not an EC key');
		return "\x04" . str_pad($ec['x'], 32, "\0", STR_PAD_LEFT) . str_pad($ec['y'], 32, "\0", STR_PAD_LEFT);
	}

	/** Checks that the bytes are a point on the curve, which OpenSSL does when it loads them. */
	public static function peerKey(string $point): ?OpenSSLAsymmetricKey {
		if (strlen($point) !== 65 || $point[0] !== "\x04") {
			return null;
		}
		$pem = "-----BEGIN PUBLIC KEY-----\n"
			. chunk_split(base64_encode(hex2bin(self::SPKI) . $point), 64, "\n")
			. "-----END PUBLIC KEY-----\n";
		$key = openssl_pkey_get_public($pem);
		while (openssl_error_string() !== false) {
			// An invalid key of a client must not show up as the error of a later call.
		}
		return $key ?: null;
	}

	/** Encrypts for the one browser that holds the private key. Returns an aes128gcm body. */
	public static function encrypt(string $plaintext, string $peerPoint, string $authSecret): string {
		$peer = self::peerKey($peerPoint) ?? throw new RuntimeException('Invalid public key of the browser');
		if (strlen($plaintext) > self::MAX_PLAINTEXT) {
			throw new RuntimeException('The push payload is too long');
		}
		$own = self::newKey();
		$ownPoint = self::publicKey($own);
		$shared = openssl_pkey_derive($peer, $own) ?: throw new RuntimeException('Key agreement failed');
		// PHP returns the shared secret without leading zeros on some OpenSSL versions.
		$shared = str_pad($shared, 32, "\0", STR_PAD_LEFT);
		$input = hash_hkdf('sha256', $shared, 32, "WebPush: info\0" . $peerPoint . $ownPoint, $authSecret);
		$salt = random_bytes(16);
		$cipher = openssl_encrypt(
			$plaintext . "\x02",
			'aes-128-gcm',
			hash_hkdf('sha256', $input, 16, "Content-Encoding: aes128gcm\0", $salt),
			OPENSSL_RAW_DATA,
			hash_hkdf('sha256', $input, 12, "Content-Encoding: nonce\0", $salt),
			$tag,
		);
		if ($cipher === false) {
			throw new RuntimeException('Encryption failed');
		}
		return $salt . pack('N', self::RECORD_SIZE) . chr(65) . $ownPoint . $cipher . $tag;
	}

	/** Authorization header. The token is only valid for one push service. */
	public static function authorization(OpenSSLAsymmetricKey $key, string $audience, string $subject, int $expires): string {
		$token = self::encode('{"typ":"JWT","alg":"ES256"}') . '.' . self::encode(json_encode(
			['aud' => $audience, 'exp' => $expires, 'sub' => $subject],
			JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES,
		));
		if (!openssl_sign($token, $der, $key, OPENSSL_ALGO_SHA256)) {
			throw new RuntimeException('Signing failed');
		}
		return 'vapid t=' . $token . '.' . self::encode(self::rawSignature($der)) . ', k=' . self::encode(self::publicKey($key));
	}

	/** OpenSSL writes two DER integers, a JWT needs two times 32 bytes. */
	public static function rawSignature(string $der): string {
		$raw = '';
		$offset = 2;
		for ($i = 0; $i < 2; $i++) {
			$length = ord($der[$offset + 1]);
			$raw .= str_pad(ltrim(substr($der, $offset + 2, $length), "\0"), 32, "\0", STR_PAD_LEFT);
			$offset += 2 + $length;
		}
		return $raw;
	}
}
