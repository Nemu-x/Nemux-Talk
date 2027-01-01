<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Settings;

use OCA\NemuxTalk\AppInfo\Application;
use OCA\NemuxTalk\Service\Branding;
use OCA\NemuxTalk\Service\Features;
use OCA\NemuxTalk\Service\Themes;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\Settings\ISettings;
use OCP\Util;

class Admin implements ISettings {
	public function __construct(
		private Branding $branding,
		private Features $features,
	) {
	}

	#[\Override]
	public function getForm(): TemplateResponse {
		Util::addScript(Application::APP_ID, 'admin');
		Util::addStyle(Application::APP_ID, 'admin');
		return new TemplateResponse(Application::APP_ID, 'admin', [
			'values' => $this->branding->values(),
			'images' => ['icon' => $this->branding->iconUrl('icon-192.png'), 'logo' => $this->branding->iconUrl('logo.png')],
			'features' => $this->features->values(),
			'themes' => Themes::all(),
		]);
	}

	#[\Override]
	public function getSection(): string {
		return Application::APP_ID;
	}

	#[\Override]
	public function getPriority(): int {
		return 50;
	}
}
