<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Push;

use OCP\AppFramework\Utility\ITimeFactory;
use OCP\DB\Exception;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/** How the delivery is doing, in numbers only. */
class Stats {
	private const TABLE = 'nemux_push_stats';
	private const KEEP_DAYS = 30;
	private const COUNTERS = [
		Sender::SENT => 'sent',
		Sender::RETRY => 'repeated',
		Sender::GONE => 'expired',
		Sender::REFUSED => 'refused',
	];

	public function __construct(
		private IDBConnection $db,
		private ITimeFactory $time,
	) {
	}

	/** @param list<array{string, int}> $results what Sender::send() has returned */
	public function count(array $results): void {
		$counts = array_count_values(array_column($results, 0));
		if ($counts === []) {
			return;
		}
		$times = [];
		if (isset($counts[Sender::SENT])) {
			$times['sent_at'] = $this->time->getTime();
		}
		if (isset($counts[Sender::RETRY]) || isset($counts[Sender::REFUSED])) {
			$times['problem_at'] = $this->time->getTime();
		}
		$this->add($counts, $times);
	}

	public function jobRan(): void {
		$this->add([], ['job_at' => $this->time->getTime()]);
		$query = $this->db->getQueryBuilder();
		$query->delete(self::TABLE)
			->where($query->expr()->lt('day', $query->createNamedParameter($this->today() - self::KEEP_DAYS, IQueryBuilder::PARAM_INT)));
		$query->executeStatement();
	}

	/** @return array<string, int> sums of the last days, and the latest times */
	public function summary(int $days = 7): array {
		$query = $this->db->getQueryBuilder();
		$query->select('*')
			->from(self::TABLE)
			->where($query->expr()->gt('day', $query->createNamedParameter($this->today() - self::KEEP_DAYS, IQueryBuilder::PARAM_INT)));
		$result = $query->executeQuery();
		$summary = ['sent' => 0, 'repeated' => 0, 'expired' => 0, 'refused' => 0, 'sent_at' => 0, 'problem_at' => 0, 'job_at' => 0];
		while ($row = $result->fetch()) {
			foreach (['sent_at', 'problem_at', 'job_at'] as $column) {
				$summary[$column] = max($summary[$column], (int)$row[$column]);
			}
			if ((int)$row['day'] > $this->today() - $days) {
				foreach (self::COUNTERS as $column) {
					$summary[$column] += (int)$row[$column];
				}
			}
		}
		$result->closeCursor();
		return $summary;
	}

	public function clear(): void {
		// Missing while the files are newer than the database.
		if ($this->db->tableExists(self::TABLE)) {
			$this->db->getQueryBuilder()->delete(self::TABLE)->executeStatement();
		}
	}

	/**
	 * @param array<string, int> $counts by result of the sender
	 * @param array<string, int> $times
	 */
	private function add(array $counts, array $times): void {
		if ($this->change($counts, $times) > 0) {
			return;
		}
		$query = $this->db->getQueryBuilder();
		$query->insert(self::TABLE)->setValue('day', $query->createNamedParameter($this->today(), IQueryBuilder::PARAM_INT));
		try {
			$query->executeStatement();
		} catch (Exception $e) {
			// Another process was faster with the first push of the day.
			if ($e->getReason() !== Exception::REASON_UNIQUE_CONSTRAINT_VIOLATION) {
				throw $e;
			}
		}
		$this->change($counts, $times);
	}

	/**
	 * @param array<string, int> $counts
	 * @param array<string, int> $times
	 */
	private function change(array $counts, array $times): int {
		$query = $this->db->getQueryBuilder();
		$query->update(self::TABLE);
		foreach ($counts as $result => $count) {
			$column = self::COUNTERS[$result];
			$query->set($column, $query->func()->add($column, $query->createNamedParameter($count, IQueryBuilder::PARAM_INT)));
		}
		foreach ($times as $column => $time) {
			$query->set($column, $query->createNamedParameter($time, IQueryBuilder::PARAM_INT));
		}
		$query->where($query->expr()->eq('day', $query->createNamedParameter($this->today(), IQueryBuilder::PARAM_INT)));
		return $query->executeStatement();
	}

	private function today(): int {
		return intdiv($this->time->getTime(), 86400);
	}
}
