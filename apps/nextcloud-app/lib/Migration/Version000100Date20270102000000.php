<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** Counters for the page of the administrator. One row a day, without people or devices. */
class Version000100Date20270102000000 extends SimpleMigrationStep {
	#[\Override]
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		if ($schema->hasTable('nemux_push_stats')) {
			return null;
		}
		$table = $schema->createTable('nemux_push_stats');
		$table->addColumn('day', Types::INTEGER, ['notnull' => true]);
		foreach (['sent', 'repeated', 'expired', 'refused', 'sent_at', 'problem_at', 'job_at'] as $column) {
			$table->addColumn($column, Types::BIGINT, ['notnull' => true, 'default' => 0]);
		}
		$table->setPrimaryKey(['day']);
		return $schema;
	}
}
