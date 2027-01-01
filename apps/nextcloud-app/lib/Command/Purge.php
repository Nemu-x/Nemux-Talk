<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Command;

use OCA\NemuxTalk\Push\Stats;
use OCA\NemuxTalk\Push\Store;
use OCA\NemuxTalk\Push\Vapid;
use OCA\NemuxTalk\Service\Branding;
use OCA\NemuxTalk\Service\Features;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\OutputInterface;

class Purge extends Command {
	public function __construct(
		private Vapid $vapid,
		private Store $store,
		private Branding $branding,
		private Stats $stats,
		private Features $features,
	) {
		parent::__construct();
	}

	#[\Override]
	protected function configure(): void {
		$this->setName('nemux_talk:purge')
			->setDescription('Delete all data of Nemux Talk: subscriptions, keys, branding. Talk is not touched.');
	}

	#[\Override]
	protected function execute(InputInterface $input, OutputInterface $output): int {
		$this->store->clear();
		$this->vapid->delete();
		$this->branding->reset();
		$this->stats->clear();
		$this->features->reset();
		$output->writeln('The data of Nemux Talk was deleted.');
		return self::SUCCESS;
	}
}
