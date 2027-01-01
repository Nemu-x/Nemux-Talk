<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Push;

use OCP\AppFramework\Utility\ITimeFactory;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/**
 * The tables of this app: subscriptions, deliveries to repeat, and calls that still ring.
 *
 * @psalm-type Subscription = array{id: int, uid: string, endpoint: string, p256dh: string, auth: string, device: string, active: bool, previews: bool, calls: bool}
 */
class Store {
	private const SUBSCRIPTIONS = 'nemux_push_subs';
	private const QUEUE = 'nemux_push_queue';
	private const CALLS = 'nemux_push_calls';
	private const MAX_DEVICES = 20;
	/** A browser confirms its subscription at every start of the app. */
	private const MAX_AGE = 60 * 86400;
	/** How long a claimed delivery is invisible to other processes. */
	private const CLAIM = 120;
	private const IN_LIMIT = 900;

	public function __construct(
		private IDBConnection $db,
		private ITimeFactory $time,
	) {
	}

	// --- subscriptions

	/**
	 * Creates or confirms a subscription. An endpoint belongs to one browser profile, so
	 * whoever registers it last owns it.
	 *
	 * @return array{id: int, active: bool}
	 */
	public function save(string $uid, string $endpoint, string $p256dh, string $auth, string $device, int $tokenId, bool $previews, bool $calls): array {
		$hash = self::hash($endpoint);
		$known = $this->select(self::SUBSCRIPTIONS, ['endpoint_hash' => $hash])[0] ?? null;
		$values = [
			'device' => self::hash($device),
			'token_id' => $tokenId,
			'previews' => (int)$previews,
			'calls' => (int)$calls,
			'seen' => $this->time->getTime(),
		];
		if ($known !== null && $known['uid'] === $uid && $known['p256dh'] === $p256dh && $known['auth'] === $auth) {
			$this->update(self::SUBSCRIPTIONS, (int)$known['id'], $values);
			return ['id' => (int)$known['id'], 'active' => (bool)$known['active']];
		}
		if ($known !== null) {
			$this->deleteSubscription((int)$known['id']);
		}
		$id = $this->insert(self::SUBSCRIPTIONS, $values + [
			'uid' => $uid,
			'endpoint' => $endpoint,
			'endpoint_hash' => $hash,
			'p256dh' => $p256dh,
			'auth' => $auth,
			'active' => 0,
		]);
		$this->limitDevices($uid);
		return ['id' => $id, 'active' => false];
	}

	public function setActivation(int $id, string $secret): void {
		$this->update(self::SUBSCRIPTIONS, $id, ['activation' => self::hash($secret), 'active' => 0]);
	}

	public function activate(string $uid, string $secret): bool {
		$query = $this->db->getQueryBuilder();
		$query->update(self::SUBSCRIPTIONS)
			->set('active', $query->createNamedParameter(1, IQueryBuilder::PARAM_INT))
			->set('activation', $query->createNamedParameter(null, IQueryBuilder::PARAM_NULL))
			->where($query->expr()->eq('uid', $query->createNamedParameter($uid)))
			->andWhere($query->expr()->eq('activation', $query->createNamedParameter(self::hash($secret))));
		return $query->executeStatement() > 0;
	}

	/** @return Subscription|null only when it belongs to this user */
	public function find(string $uid, string $endpoint): ?array {
		$row = $this->select(self::SUBSCRIPTIONS, ['endpoint_hash' => self::hash($endpoint), 'uid' => $uid])[0] ?? null;
		return $row === null ? null : self::subscription($row);
	}

	/**
	 * @param list<string> $uids
	 * @return array<string, list<Subscription>> active subscriptions by user
	 */
	public function forUsers(array $uids): array {
		$result = [];
		foreach (array_chunk($uids, self::IN_LIMIT) as $chunk) {
			$query = $this->db->getQueryBuilder();
			$query->select('*')
				->from(self::SUBSCRIPTIONS)
				->where($query->expr()->in('uid', $query->createNamedParameter($chunk, IQueryBuilder::PARAM_STR_ARRAY)))
				->andWhere($query->expr()->eq('active', $query->createNamedParameter(1, IQueryBuilder::PARAM_INT)))
				->andWhere($query->expr()->gt('seen', $query->createNamedParameter($this->time->getTime() - self::MAX_AGE, IQueryBuilder::PARAM_INT)));
			$rows = $query->executeQuery();
			while ($row = $rows->fetch()) {
				$result[(string)$row['uid']][] = self::subscription($row);
			}
			$rows->closeCursor();
		}
		return $result;
	}

	/**
	 * @param list<int> $ids
	 * @return array<int, Subscription> active subscriptions by id
	 */
	public function byIds(array $ids): array {
		$result = [];
		foreach (array_chunk($ids, self::IN_LIMIT) as $chunk) {
			$query = $this->db->getQueryBuilder();
			$query->select('*')
				->from(self::SUBSCRIPTIONS)
				->where($query->expr()->in('id', $query->createNamedParameter($chunk, IQueryBuilder::PARAM_INT_ARRAY)))
				->andWhere($query->expr()->eq('active', $query->createNamedParameter(1, IQueryBuilder::PARAM_INT)));
			$rows = $query->executeQuery();
			while ($row = $rows->fetch()) {
				$result[(int)$row['id']] = self::subscription($row);
			}
			$rows->closeCursor();
		}
		return $result;
	}

	public function deleteSubscription(int $id): void {
		$this->delete(self::QUEUE, ['sub_id' => $id]);
		$this->delete(self::SUBSCRIPTIONS, ['id' => $id]);
	}

	/** @param array<string, string|int> $where */
	private function deleteSubscriptions(array $where): int {
		$rows = $this->select(self::SUBSCRIPTIONS, $where);
		foreach ($rows as $row) {
			$this->deleteSubscription((int)$row['id']);
		}
		return count($rows);
	}

	public function forgetUser(string $uid): void {
		$this->deleteSubscriptions(['uid' => $uid]);
		$this->delete(self::CALLS, ['uid' => $uid]);
	}

	public function forgetDevice(string $uid, string $device): void {
		$this->deleteSubscriptions(['uid' => $uid, 'device' => self::hash($device)]);
	}

	public function forgetToken(string $uid, int $tokenId): void {
		if ($tokenId > 0) {
			$this->deleteSubscriptions(['uid' => $uid, 'token_id' => $tokenId]);
		}
	}

	public function countDevices(string $uid): int {
		return count($this->select(self::SUBSCRIPTIONS, ['uid' => $uid]));
	}

	/** @return array{devices: int, unconfirmed: int, users: int, queued: int, overdue: int} */
	public function counts(): array {
		$query = $this->db->getQueryBuilder();
		$query->select('active')
			->selectAlias($query->func()->count('id'), 'devices')
			->from(self::SUBSCRIPTIONS)
			->groupBy('active');
		$result = $query->executeQuery();
		$devices = [0, 0];
		while ($row = $result->fetch()) {
			$devices[(int)$row['active']] = (int)$row['devices'];
		}
		$result->closeCursor();
		$query = $this->db->getQueryBuilder();
		$query->selectAlias($query->createFunction('COUNT(DISTINCT ' . $query->getColumnName('uid') . ')'), 'users')
			->from(self::SUBSCRIPTIONS)
			->where($query->expr()->eq('active', $query->createNamedParameter(1, IQueryBuilder::PARAM_INT)));
		$result = $query->executeQuery();
		$users = (int)$result->fetchOne();
		$result->closeCursor();
		return [
			'devices' => $devices[1],
			'unconfirmed' => $devices[0],
			'users' => $users,
			'queued' => $this->countQueue(PHP_INT_MAX),
			// A working background job leaves nothing waiting for this long.
			'overdue' => $this->countQueue($this->time->getTime() - 900),
		];
	}

	private function countQueue(int $due): int {
		$query = $this->db->getQueryBuilder();
		$query->select($query->func()->count('id'))
			->from(self::QUEUE)
			->where($query->expr()->lt('next_at', $query->createNamedParameter($due, IQueryBuilder::PARAM_INT)));
		$result = $query->executeQuery();
		$count = (int)$result->fetchOne();
		$result->closeCursor();
		return $count;
	}

	/** @return list<Subscription> active subscriptions of one person */
	public function devicesOf(string $uid): array {
		return $this->forUsers([$uid])[$uid] ?? [];
	}

	private function limitDevices(string $uid): void {
		$rows = $this->select(self::SUBSCRIPTIONS, ['uid' => $uid]);
		usort($rows, static fn (array $a, array $b): int => [(int)$b['seen'], (int)$b['id']] <=> [(int)$a['seen'], (int)$a['id']]);
		foreach (array_slice($rows, self::MAX_DEVICES) as $row) {
			$this->deleteSubscription((int)$row['id']);
		}
	}

	// --- deliveries to repeat

	public function enqueue(int $subscription, string $notification, int $attempts, int $nextAt, int $expires): void {
		if ($nextAt < $expires) {
			$this->insert(self::QUEUE, [
				'sub_id' => $subscription,
				'notification' => $notification,
				'attempts' => $attempts,
				'next_at' => $nextAt,
				'expires' => $expires,
			]);
		}
	}

	/**
	 * Takes deliveries that are due. Several jobs may run at once; the condition on the old
	 * time lets only one of them have a row, so nothing is sent twice.
	 *
	 * @return list<array{id: int, sub: int, notification: string, attempts: int, expires: int}>
	 */
	public function claimDue(int $limit): array {
		$now = $this->time->getTime();
		$query = $this->db->getQueryBuilder();
		$query->select('*')
			->from(self::QUEUE)
			->where($query->expr()->lte('next_at', $query->createNamedParameter($now, IQueryBuilder::PARAM_INT)))
			->andWhere($query->expr()->gt('expires', $query->createNamedParameter($now, IQueryBuilder::PARAM_INT)))
			->orderBy('next_at')
			->setMaxResults($limit);
		$result = $query->executeQuery();
		$rows = $result->fetchAll();
		$result->closeCursor();

		$claimed = [];
		foreach ($rows as $row) {
			$update = $this->db->getQueryBuilder();
			$update->update(self::QUEUE)
				->set('next_at', $update->createNamedParameter($now + self::CLAIM, IQueryBuilder::PARAM_INT))
				->where($update->expr()->eq('id', $update->createNamedParameter((int)$row['id'], IQueryBuilder::PARAM_INT)))
				->andWhere($update->expr()->eq('next_at', $update->createNamedParameter((int)$row['next_at'], IQueryBuilder::PARAM_INT)));
			if ($update->executeStatement() === 1) {
				$claimed[] = [
					'id' => (int)$row['id'],
					'sub' => (int)$row['sub_id'],
					'notification' => (string)$row['notification'],
					'attempts' => (int)$row['attempts'],
					'expires' => (int)$row['expires'],
				];
			}
		}
		return $claimed;
	}

	public function reschedule(int $id, int $attempts, int $nextAt): void {
		$this->update(self::QUEUE, $id, ['attempts' => $attempts, 'next_at' => $nextAt]);
	}

	public function dequeue(int $id): void {
		$this->delete(self::QUEUE, ['id' => $id]);
	}

	// --- calls that ring

	public function addCall(string $room, string $uid, string $notification): void {
		$this->insert(self::CALLS, [
			'room' => $room,
			'uid' => $uid,
			'notification' => $notification,
			'started' => $this->time->getTime(),
		]);
	}

	/** @return array<string, string> the calls that were still ringing, notification by user */
	public function takeCalls(string $room, ?string $uid = null): array {
		$where = ['room' => $room] + ($uid === null ? [] : ['uid' => $uid]);
		$taken = [];
		foreach ($this->select(self::CALLS, $where) as $row) {
			if ($this->delete(self::CALLS, ['id' => (int)$row['id']]) === 1) {
				$taken[(string)$row['uid']] = (string)$row['notification'];
			}
		}
		return $taken;
	}

	public function isRinging(string $room, string $uid): bool {
		return $this->select(self::CALLS, ['room' => $room, 'uid' => $uid]) !== [];
	}

	// --- maintenance

	public function cleanUp(): void {
		$now = $this->time->getTime();
		$this->deleteOlder(self::QUEUE, 'expires', $now);
		$this->deleteOlder(self::CALLS, 'started', $now - 12 * 3600);
		$this->deleteOlder(self::SUBSCRIPTIONS, 'seen', $now - self::MAX_AGE);
	}

	public function clear(): void {
		foreach ([self::QUEUE, self::CALLS, self::SUBSCRIPTIONS] as $table) {
			$this->delete($table, []);
		}
	}

	// --- helpers

	private static function hash(string $value): string {
		return hash('sha256', $value);
	}

	/** @return Subscription */
	private static function subscription(array $row): array {
		return [
			'id' => (int)$row['id'],
			'uid' => (string)$row['uid'],
			'endpoint' => (string)$row['endpoint'],
			'p256dh' => (string)$row['p256dh'],
			'auth' => (string)$row['auth'],
			'device' => (string)$row['device'],
			'active' => (bool)$row['active'],
			'previews' => (bool)$row['previews'],
			'calls' => (bool)$row['calls'],
		];
	}

	/** @param array<string, string|int> $where */
	private function select(string $table, array $where): array {
		$query = $this->db->getQueryBuilder();
		$query->select('*')->from($table);
		$this->conditions($query, $where);
		$result = $query->executeQuery();
		$rows = $result->fetchAll();
		$result->closeCursor();
		return $rows;
	}

	/** @param array<string, string|int> $where */
	private function delete(string $table, array $where): int {
		$query = $this->db->getQueryBuilder();
		$query->delete($table);
		$this->conditions($query, $where);
		return $query->executeStatement();
	}

	private function deleteOlder(string $table, string $column, int $time): void {
		$query = $this->db->getQueryBuilder();
		$query->delete($table)
			->where($query->expr()->lt($column, $query->createNamedParameter($time, IQueryBuilder::PARAM_INT)));
		$query->executeStatement();
	}

	/** @param array<string, string|int> $values */
	private function insert(string $table, array $values): int {
		$query = $this->db->getQueryBuilder();
		$query->insert($table);
		foreach ($values as $column => $value) {
			$query->setValue($column, $this->parameter($query, $value));
		}
		$query->executeStatement();
		return $query->getLastInsertId();
	}

	/** @param array<string, string|int> $values */
	private function update(string $table, int $id, array $values): void {
		$query = $this->db->getQueryBuilder();
		$query->update($table);
		foreach ($values as $column => $value) {
			$query->set($column, $this->parameter($query, $value));
		}
		$this->conditions($query, ['id' => $id]);
		$query->executeStatement();
	}

	/** @param array<string, string|int> $where */
	private function conditions(IQueryBuilder $query, array $where): void {
		foreach ($where as $column => $value) {
			$query->andWhere($query->expr()->eq($column, $this->parameter($query, $value)));
		}
	}

	private function parameter(IQueryBuilder $query, string|int $value): \OCP\DB\QueryBuilder\IParameter {
		return $query->createNamedParameter($value, is_int($value) ? IQueryBuilder::PARAM_INT : IQueryBuilder::PARAM_STR);
	}
}
