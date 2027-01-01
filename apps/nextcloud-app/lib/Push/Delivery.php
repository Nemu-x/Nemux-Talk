<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Push;

use OCA\NemuxTalk\AppInfo\Application;
use OCA\NemuxTalk\Service\Features;
use OCP\App\IAppManager;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\IDBConnection;
use OCP\IUser;
use OCP\IUserManager;
use OCP\L10N\IFactory;
use OCP\Notification\IManager;
use OCP\Notification\INotification;
use OCP\UserStatus\IManager as IStatusManager;
use OCP\UserStatus\IUserStatus;
use Psr\Log\LoggerInterface;

/**
 * From a notification of Talk to the browsers of a person.
 *
 * While a request runs this class only takes notes. Everything that costs time happens
 * after the answer has gone out, so a slow push service never delays a message.
 */
class Delivery {
	/** Seconds for sending after the response, when PHP can finish it first (PHP-FPM). */
	private const BUDGET = 20;
	/** The same when the connection stays open until the end, as with mod_php. */
	private const SHORT_BUDGET = 3;
	private const BATCH = 100;
	private const MAX_ATTEMPTS = 5;
	/** Seconds to wait after the first, second, ... failure. */
	private const BACKOFF = [60, 300, 900, 3600];

	/** @var array<string, Event> */
	private array $events = [];
	/** @var array<string, array{string, string}> room and user, the user is empty for everybody */
	private array $stopped = [];
	/** @var array<string, true> */
	private array $ended = [];
	private bool $scheduled = false;

	public function __construct(
		private Store $store,
		private Sender $sender,
		private PushConfig $config,
		private IManager $notifications,
		private IUserManager $users,
		private IStatusManager $statuses,
		private IAppManager $apps,
		private IFactory $languages,
		private IDBConnection $db,
		private ITimeFactory $time,
		private LoggerInterface $logger,
		private Stats $stats,
		private Features $features,
	) {
	}

	// --- during the request

	public function add(INotification $notification): bool {
		$event = Event::fromNotification($notification);
		if ($event === null || !$this->config->enabled()) {
			return false;
		}
		$this->events[$event->key()] ??= $event;
		$this->schedule();
		return true;
	}

	public function stopRinging(string $room, string $uid): void {
		$this->stopped[$room . ' ' . $uid] = [$room, $uid];
		$this->schedule();
	}

	public function callEnded(string $room): void {
		$this->ended[$room] = true;
		$this->schedule();
	}

	/** A background job can run for many minutes, there the end of the process is too late. */
	public function settle(): void {
		if (PHP_SAPI === 'cli' && !$this->db->inTransaction()) {
			$this->run(microtime(true) + self::BUDGET);
		}
	}

	private function schedule(): void {
		if ($this->scheduled) {
			return;
		}
		$this->scheduled = true;
		register_shutdown_function(function (): void {
			$this->scheduled = false;
			if (!$this->events && !$this->stopped && !$this->ended) {
				return;
			}
			$this->run(microtime(true) + (self::finishResponse() ? self::BUDGET : self::SHORT_BUDGET));
		});
	}

	/** @return bool whether the client has its answer and the connection is free */
	private static function finishResponse(): bool {
		ignore_user_abort(true);
		if (session_status() === PHP_SESSION_ACTIVE) {
			session_write_close();
		}
		if (function_exists('fastcgi_finish_request')) {
			return fastcgi_finish_request();
		}
		if (PHP_SAPI !== 'cli') {
			while (ob_get_level() > 0 && @ob_end_flush()) {
			}
			flush();
		}
		return PHP_SAPI === 'cli';
	}

	// --- after the request

	private function run(float $deadline): void {
		[$events, $stopped, $ended] = [$this->events, $this->stopped, $this->ended];
		$this->events = $this->stopped = $this->ended = [];
		try {
			$this->process($events, $stopped, $ended, $deadline);
		} catch (\Throwable $e) {
			$this->logger->error('Push delivery failed: {type} in {place}', [
				'type' => $e::class,
				'place' => basename($e->getFile()) . ':' . $e->getLine(),
			]);
		}
	}

	/**
	 * @param array<string, Event> $events
	 * @param array<string, array{string, string}> $stopped
	 * @param array<string, true> $ended
	 */
	private function process(array $events, array $stopped, array $ended, float $deadline): void {
		$answered = [];
		foreach ($stopped as [$room, $uid]) {
			$calls = $this->store->takeCalls($room, $uid === '' ? null : $uid);
			if ($uid !== '' && $calls !== []) {
				$answered[$uid][] = $room;
			}
		}
		foreach (array_keys($ended) as $room) {
			foreach ($this->store->takeCalls((string)$room) as $call) {
				$events[] = Event::decode($call)->missed();
			}
		}
		if ($events === [] && $answered === []) {
			return;
		}

		$uids = array_map('strval', array_keys($answered));
		foreach ($events as $event) {
			$uids[] = $event->uid;
		}
		$devices = $this->store->forUsers(array_values(array_unique($uids)));
		if ($devices === []) {
			return;
		}

		$pushes = [];
		foreach ($answered as $uid => $rooms) {
			foreach ($devices[$uid] ?? [] as $device) {
				// Safari ends a subscription after a few pushes that do not show anything.
				if (!str_contains((string)parse_url($device['endpoint'], PHP_URL_HOST), 'push.apple.com')) {
					foreach ($rooms as $room) {
						$pushes[] = new Push($device, ['v' => 1, 't' => 'close', 'room' => $room], Event::CALL_SECONDS, true, self::topic($room));
					}
				}
			}
		}
		$this->send($pushes, $deadline);

		$later = $this->config->delivery() === PushConfig::DELIVERY_JOB;
		$events = array_filter($events, static fn (Event $event): bool => isset($devices[$event->uid]));
		// Calls first, they are worthless a minute later.
		usort($events, static fn (Event $a, Event $b): int => $b->isCall() <=> $a->isCall());
		foreach (array_chunk($events, self::BATCH) as $batch) {
			$quiet = $this->quiet($batch);
			$pushes = [];
			foreach ($batch as $event) {
				$targets = array_filter($devices[$event->uid], static fn (array $device): bool => $device['calls'] || !$event->concernsCall());
				$silenced = isset($quiet[$event->uid]);
				if ($targets === [] || ($silenced && $event->concernsCall() && !$event->isPriority())) {
					continue;
				}
				if ($event->isCall()) {
					$this->store->addCall((string)$event->room(), $event->uid, $event->encode());
				}
				if ($later || microtime(true) >= $deadline) {
					foreach ($targets as $device) {
						$this->store->enqueue($device['id'], $event->encode(), 0, $this->time->getTime(), $event->expires());
					}
					continue;
				}
				$content = $this->compose($event, $silenced, $event->kind !== 'missed');
				foreach ($content === null ? [] : $targets as $device) {
					$pushes[] = $this->push($device, $event, $content);
				}
			}
			$this->send($pushes, $deadline);
		}
	}

	/** Sends again what failed or what there was no time for. Called by the background job. */
	public function sendQueued(float $deadline): void {
		while (microtime(true) < $deadline && ($rows = $this->store->claimDue(self::BATCH)) !== []) {
			$devices = $this->store->byIds(array_values(array_unique(array_column($rows, 'sub'))));
			$events = array_map(static fn (array $row): Event => Event::decode($row['notification']), $rows);
			$quiet = $this->quiet($events);
			$contents = [];
			$pushes = [];
			foreach ($rows as $index => $row) {
				$event = $events[$index];
				$device = $devices[$row['sub']] ?? null;
				$content = null;
				if ($device !== null && $device['uid'] === $event->uid) {
					$contents[$event->id()] ??= [$this->compose($event, isset($quiet[$event->uid]), !$event->concernsCall())];
					[$content] = $contents[$event->id()];
				}
				if ($content === null || ($event->isCall() && !$this->store->isRinging((string)$event->room(), $event->uid))) {
					$this->store->dequeue($row['id']);
					continue;
				}
				$pushes[] = $this->push($device, $event, $content, $row['attempts'], $row['id']);
			}
			$this->send($pushes, $deadline);
		}
	}

	/** For the activation and the test, where a person waits for the result. */
	public function sendNow(Push $push): string {
		$results = $this->sender->send([$push], microtime(true) + 1);
		[[$result]] = $results;
		if ($result === Sender::GONE) {
			$this->store->deleteSubscription($push->subscription['id']);
		}
		$this->stats->count($results);
		return $result;
	}

	/** @param list<Push> $pushes */
	private function send(array $pushes, float $deadline): void {
		if ($pushes === []) {
			return;
		}
		$now = $this->time->getTime();
		$results = $this->sender->send($pushes, $deadline);
		foreach ($results as $index => [$result, $wait]) {
			$push = $pushes[$index];
			if ($result === Sender::GONE) {
				$this->store->deleteSubscription($push->subscription['id']);
				continue;
			}
			$attempts = $push->attempts + 1;
			if ($result !== Sender::RETRY || $push->event === null || $attempts >= self::MAX_ATTEMPTS) {
				if ($push->queueId !== null) {
					$this->store->dequeue($push->queueId);
				}
				continue;
			}
			// Spread out, so that not everything comes back in the same second.
			$next = $now + max($wait, self::BACKOFF[$attempts - 1]) + random_int(0, 30);
			if ($push->queueId !== null) {
				$this->store->reschedule($push->queueId, $attempts, $next);
			} else {
				$this->store->enqueue($push->subscription['id'], $push->event->encode(), $attempts, $next, $push->event->expires());
			}
		}
		$this->stats->count($results);
	}

	/**
	 * @param array{string, string} $content
	 */
	private function push(array $device, Event $event, array $content, int $attempts = 0, ?int $queueId = null): Push {
		$ttl = $event->expires() - $this->time->getTime();
		$payload = [
			'v' => 1,
			't' => $event->kind,
			'id' => $event->id(),
			'room' => $event->room(),
			'at' => $event->time(),
			'exp' => $event->expires(),
		];
		if ($device['previews'] && $this->features->enabled('previews')) {
			$payload += ['title' => $content[0], 'body' => $content[1]];
		}
		$topic = $event->concernsCall() ? self::topic((string)$event->room()) : '';
		return new Push($device, $payload, $ttl, $event->kind !== 'reaction', $topic, $event, $attempts, $queueId);
	}

	/**
	 * Lets Talk write the text in the language of the person. Talk also refuses here when the
	 * message is read or deleted, or when the person is not in the conversation any more.
	 *
	 * @param bool $asPush Talk's short form for push. It skips the check of the participants
	 *                     for calls, so it is only used for calls that started just now.
	 * @return array{string, string}|null title and text
	 */
	private function compose(Event $event, bool $quiet, bool $asPush): ?array {
		$user = $this->users->get($event->uid);
		if (!$user instanceof IUser || !$user->isEnabled() || !$this->apps->isEnabledForUser(Application::APP_ID, $user)) {
			return null;
		}
		try {
			$this->notifications->setPreparingPushNotification($asPush);
			$prepared = $this->notifications->prepare(
				$event->toNotification($this->notifications),
				$this->languages->getUserLanguage($user),
			);
		} catch (\Exception) {
			// Already processed, or no app knows it.
			return null;
		} finally {
			$this->notifications->setPreparingPushNotification(false);
		}
		if ($quiet && !$event->isPriority() && !$prepared->isPriorityNotification()) {
			return null;
		}
		[$title, $body] = explode("\n", $prepared->getParsedSubject(), 2) + ['', ''];
		return [mb_strcut($title, 0, 300), mb_strcut($body !== '' ? $body : $prepared->getParsedMessage(), 0, 1000)];
	}

	/**
	 * @param list<Event> $events
	 * @return array<string, true> people who do not want to be disturbed
	 */
	private function quiet(array $events): array {
		$uids = array_values(array_unique(array_map(static fn (Event $event): string => $event->uid, $events)));
		$quiet = [];
		foreach ($this->statuses->getUserStatuses($uids) as $uid => $status) {
			if ($status->getStatus() === IUserStatus::DND) {
				$quiet[(string)$uid] = true;
			}
		}
		return $quiet;
	}

	/** The push service sees this value, so it does not show the conversation. */
	private static function topic(string $room): string {
		return substr(Crypto::encode(hash('sha256', 'nemux-talk call ' . $room, true)), 0, 32);
	}
}
