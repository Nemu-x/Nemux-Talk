<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Service;

/**
 * The file is shared with the client, so both know the same themes and colours. A class of its own,
 * because PHP can have older versions of the other classes in its cache right after an update.
 */
class Themes {
	/** @return array{presets: list<string>, adaptive: array<string, array<string, string>>, palettes: array<string, array<string, string>>} */
	public static function all(): array {
		return json_decode((string)file_get_contents(__DIR__ . '/../../themes.json'), true, 8, JSON_THROW_ON_ERROR);
	}
}
