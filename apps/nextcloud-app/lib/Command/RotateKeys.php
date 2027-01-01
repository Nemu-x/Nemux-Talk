<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Command;

use OCA\NemuxTalk\Push\Store;
use OCA\NemuxTalk\Push\Vapid;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\OutputInterface;

class RotateKeys extends Command {
	public function __construct(
		private Vapid $vapid,
		private Store $store,
	) {
		parent::__construct();
	}

	#[\Override]
	protected function configure(): void {
		$this->setName('nemux_talk:push:rotate-keys')
			->setDescription('Replace the key for push notifications. Every device registers again when Nemux Talk is opened there.');
	}

	#[\Override]
	protected function execute(InputInterface $input, OutputInterface $output): int {
		$this->store->clear();
		$this->vapid->rotate();
		$output->writeln('New public key: ' . $this->vapid->publicKey());
		return self::SUCCESS;
	}
}
