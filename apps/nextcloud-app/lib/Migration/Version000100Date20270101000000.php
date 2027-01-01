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

class Version000100Date20270101000000 extends SimpleMigrationStep {
	#[\Override]
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();

		if (!$schema->hasTable('nemux_push_subs')) {
			$table = $schema->createTable('nemux_push_subs');
			$table->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true]);
			$table->addColumn('uid', Types::STRING, ['notnull' => true, 'length' => 64]);
			$table->addColumn('endpoint', Types::TEXT, ['notnull' => true]);
			$table->addColumn('endpoint_hash', Types::STRING, ['notnull' => true, 'length' => 64]);
			$table->addColumn('p256dh', Types::STRING, ['notnull' => true, 'length' => 100]);
			$table->addColumn('auth', Types::STRING, ['notnull' => true, 'length' => 40]);
			// Which browser this is, so that signing out anywhere in it ends its notifications.
			$table->addColumn('device', Types::STRING, ['notnull' => true, 'length' => 64]);
			$table->addColumn('token_id', Types::BIGINT, ['notnull' => true, 'default' => 0]);
			// Hash of the secret that has to come back through the push service.
			$table->addColumn('activation', Types::STRING, ['notnull' => false, 'length' => 64]);
			$table->addColumn('active', Types::SMALLINT, ['notnull' => true, 'default' => 0]);
			$table->addColumn('previews', Types::SMALLINT, ['notnull' => true, 'default' => 1]);
			$table->addColumn('calls', Types::SMALLINT, ['notnull' => true, 'default' => 1]);
			$table->addColumn('seen', Types::BIGINT, ['notnull' => true, 'default' => 0]);
			$table->setPrimaryKey(['id']);
			$table->addUniqueIndex(['endpoint_hash'], 'nemux_ps_endpoint');
			$table->addIndex(['uid', 'active'], 'nemux_ps_uid');
			$table->addIndex(['device'], 'nemux_ps_device');
			$table->addIndex(['token_id'], 'nemux_ps_token');
			$table->addIndex(['seen'], 'nemux_ps_seen');
		}

		if (!$schema->hasTable('nemux_push_queue')) {
			$table = $schema->createTable('nemux_push_queue');
			$table->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true]);
			$table->addColumn('sub_id', Types::BIGINT, ['notnull' => true]);
			// Reference to a notification. The text is made by Talk again when it is sent.
			$table->addColumn('notification', Types::TEXT, ['notnull' => true]);
			$table->addColumn('attempts', Types::INTEGER, ['notnull' => true, 'default' => 0]);
			$table->addColumn('next_at', Types::BIGINT, ['notnull' => true, 'default' => 0]);
			$table->addColumn('expires', Types::BIGINT, ['notnull' => true, 'default' => 0]);
			$table->setPrimaryKey(['id']);
			$table->addIndex(['next_at'], 'nemux_pq_next');
			$table->addIndex(['sub_id'], 'nemux_pq_sub');
			$table->addIndex(['expires'], 'nemux_pq_expires');
		}

		if (!$schema->hasTable('nemux_push_calls')) {
			$table = $schema->createTable('nemux_push_calls');
			$table->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true]);
			$table->addColumn('room', Types::STRING, ['notnull' => true, 'length' => 64]);
			$table->addColumn('uid', Types::STRING, ['notnull' => true, 'length' => 64]);
			$table->addColumn('notification', Types::TEXT, ['notnull' => true]);
			$table->addColumn('started', Types::BIGINT, ['notnull' => true, 'default' => 0]);
			$table->setPrimaryKey(['id']);
			$table->addIndex(['room', 'uid'], 'nemux_pc_room');
			$table->addIndex(['started'], 'nemux_pc_started');
		}
		return $schema;
	}
}
