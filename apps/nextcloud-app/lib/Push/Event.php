<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Push;

use DateTime;
use OCP\Notification\IManager;
use OCP\Notification\INotification;

/**
 * Reference to a notification of Talk: ids and types, but no text. The text is made by
 * Talk at the moment of sending, and with it the check that the person may still see it.
 */
final class Event {
	public const APP = 'spreed';
	/** Nobody wants to be called an hour later. */
	public const CALL_SECONDS = 45;
	public const MESSAGE_SECONDS = 86400;

	private const ROOM_OBJECTS = ['chat', 'call', 'room', 'reminder', 'recording', 'recording_information'];

	/**
	 * @param array<string, mixed> $data
	 */
	private function __construct(
		public readonly string $uid,
		public readonly string $kind,
		private readonly array $data,
	) {
	}

	public static function fromNotification(INotification $notification): ?self {
		$type = $notification->getObjectType();
		if (!in_array($type, self::ROOM_OBJECTS, true) && $type !== 'remote_talk_share') {
			return null;
		}
		$subject = $notification->getSubject();
		return new self($notification->getUser(), match (true) {
			$subject === 'chat' => 'message',
			str_starts_with($subject, 'mention') => 'mention',
			in_array($subject, ['call', 'reply', 'reaction', 'reminder', 'invitation'], true) => $subject,
			default => 'other',
		}, [
			'id' => bin2hex(random_bytes(8)),
			'type' => $type,
			'object' => $notification->getObjectId(),
			'subject' => $subject,
			'subjectParameters' => $notification->getSubjectParameters(),
			'message' => $notification->getMessage(),
			'messageParameters' => $notification->getMessageParameters(),
			'time' => $notification->getDateTime()->getTimestamp(),
			'priority' => $notification->isPriorityNotification(),
		]);
	}

	public static function decode(string $json): self {
		$all = json_decode($json, true, 16, JSON_THROW_ON_ERROR);
		return new self($all['uid'], $all['kind'], $all['data']);
	}

	public function encode(): string {
		return json_encode(['uid' => $this->uid, 'kind' => $this->kind, 'data' => $this->data], JSON_THROW_ON_ERROR);
	}

	/** The same call, after it has ended without this person. */
	public function missed(): self {
		return new self($this->uid, 'missed', ['id' => bin2hex(random_bytes(8)), 'time' => time()] + $this->data);
	}

	public function id(): string {
		return $this->data['id'];
	}

	/** Equal for two reports of the same thing within one request. */
	public function key(): string {
		return hash('sha256', serialize([$this->uid, $this->kind, array_diff_key($this->data, ['id' => 1, 'time' => 1])]));
	}

	public function room(): ?string {
		return in_array($this->data['type'], self::ROOM_OBJECTS, true) ? explode('/', $this->data['object'])[0] : null;
	}

	public function isCall(): bool {
		return $this->kind === 'call';
	}

	/** About a call, no matter whether it still rings. */
	public function concernsCall(): bool {
		return $this->isCall() || $this->kind === 'missed';
	}

	public function isPriority(): bool {
		return $this->data['priority'];
	}

	public function time(): int {
		return $this->data['time'];
	}

	public function expires(): int {
		return $this->time() + ($this->isCall() ? self::CALL_SECONDS : self::MESSAGE_SECONDS);
	}

	public function toNotification(IManager $manager): INotification {
		$notification = $manager->createNotification();
		$notification->setApp(self::APP)
			->setUser($this->uid)
			->setDateTime((new DateTime())->setTimestamp($this->time()))
			->setObject($this->data['type'], $this->data['object'])
			->setSubject($this->data['subject'], $this->data['subjectParameters'])
			->setPriorityNotification($this->data['priority']);
		if ($this->data['message'] !== '') {
			$notification->setMessage($this->data['message'], $this->data['messageParameters']);
		}
		return $notification;
	}
}
