<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Push;

use OCP\Http\Client\IClientService;
use OCP\Http\Client\IPromise;
use OCP\ICache;
use OCP\ICacheFactory;
use Psr\Http\Message\ResponseInterface;
use Psr\Log\LoggerInterface;

/** Hands encrypted messages to the push services. Logs the host and the status, never an endpoint. */
class Sender {
	public const SENT = 'sent';
	/** The subscription does not exist any more or belongs to another key. */
	public const GONE = 'gone';
	public const RETRY = 'retry';
	public const REFUSED = 'refused';

	private const PARALLEL = 20;
	private const TIMEOUT = 5;
	private const CONNECT_TIMEOUT = 3;
	/** Failed connections to one host after which it is left alone for a while. */
	private const HOST_FAILURES = 3;
	private const HOST_PAUSE = 60;
	private const MAX_WAIT = 6 * 3600;

	private ICache $cache;

	public function __construct(
		private IClientService $clients,
		private Vapid $vapid,
		private PushConfig $config,
		private LoggerInterface $logger,
		ICacheFactory $caches,
	) {
		$this->cache = $caches->createDistributed('nemux_talk_push');
	}

	/**
	 * @param list<Push> $pushes
	 * @param float $deadline what has not been started by then comes back as RETRY
	 * @return list<array{string, int}> for every push the result and the seconds to wait
	 */
	public function send(array $pushes, float $deadline): array {
		$results = [];
		foreach (array_chunk($pushes, self::PARALLEL) as $chunk) {
			if (microtime(true) >= $deadline) {
				foreach ($chunk as $_) {
					$results[] = [self::RETRY, 0];
				}
				continue;
			}
			$promises = array_map($this->start(...), $chunk);
			foreach ($promises as $index => $promise) {
				$host = self::host($chunk[$index]);
				$results[] = is_array($promise) ? $promise : $this->finish($promise, $host);
			}
		}
		return $results;
	}

	/** @return IPromise|array{string, int} */
	private function start(Push $push): IPromise|array {
		$endpoint = $push->subscription['endpoint'];
		$host = self::host($push);
		// The setting can have changed since the subscription was made.
		if (!$this->config->allowsEndpoint($endpoint)) {
			return [self::GONE, 0];
		}
		if ((int)$this->cache->get('failures.' . $host) >= self::HOST_FAILURES) {
			return [self::RETRY, self::HOST_PAUSE];
		}
		try {
			$body = Crypto::encrypt(
				json_encode($push->payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE),
				Crypto::decode($push->subscription['p256dh']),
				Crypto::decode($push->subscription['auth']),
			);
			$headers = [
				'Content-Type' => 'application/octet-stream',
				'Content-Encoding' => 'aes128gcm',
				'TTL' => (string)max(0, $push->ttl),
				'Urgency' => $push->urgent ? 'high' : 'normal',
				'Authorization' => $this->vapid->authorization($endpoint),
				'User-Agent' => 'Nemux-Talk',
			];
			if ($push->topic !== '') {
				$headers['Topic'] = $push->topic;
			}
			return $this->clients->newClient()->postAsync($endpoint, [
				'body' => $body,
				'headers' => $headers,
				'timeout' => self::TIMEOUT,
				'connect_timeout' => self::CONNECT_TIMEOUT,
				'http_errors' => false,
				'allow_redirects' => false,
			]);
		} catch (\Throwable $e) {
			$this->logger->warning('A push could not be prepared for {host}: {type}', ['host' => $host, 'type' => $e::class]);
			return [self::REFUSED, 0];
		}
	}

	/** @return array{string, int} */
	private function finish(IPromise $promise, string $host): array {
		try {
			$response = $promise->wait();
		} catch (\Throwable $e) {
			// The message of the exception holds the endpoint, so only its type is logged.
			$this->logger->info('The push service {host} cannot be reached: {type}', ['host' => $host, 'type' => $e::class]);
			$key = 'failures.' . $host;
			$this->cache->set($key, (int)$this->cache->get($key) + 1, self::HOST_PAUSE);
			return [self::RETRY, 0];
		}
		$status = $response instanceof ResponseInterface ? $response->getStatusCode() : 0;
		if ($status >= 200 && $status < 300) {
			return [self::SENT, 0];
		}
		if (in_array($status, [401, 403, 404, 410], true)) {
			return [self::GONE, 0];
		}
		$this->logger->info('The push service {host} answered with {status}', ['host' => $host, 'status' => $status]);
		if ($status === 429 || $status >= 500) {
			return [self::RETRY, self::wait($response->getHeaderLine('Retry-After'))];
		}
		return [self::REFUSED, 0];
	}

	public static function wait(string $retryAfter): int {
		if ($retryAfter === '') {
			return 0;
		}
		$seconds = ctype_digit($retryAfter) ? (int)$retryAfter : (int)strtotime($retryAfter) - time();
		return min(max($seconds, 0), self::MAX_WAIT);
	}

	private static function host(Push $push): string {
		return (string)parse_url($push->subscription['endpoint'], PHP_URL_HOST);
	}
}
