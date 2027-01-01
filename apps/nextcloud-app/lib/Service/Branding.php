<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Service;

use InvalidArgumentException;
use OCA\NemuxTalk\AppInfo\Application;
use OCP\AppFramework\Services\IAppConfig;
use OCP\Files\IAppData;
use OCP\Files\NotFoundException;
use OCP\Files\SimpleFS\ISimpleFile;
use OCP\IURLGenerator;

/**
 * Branding is plain, validated configuration. It never contains markup or code.
 */
class Branding {
	public const DEFAULTS = [
		'name' => 'Nemux Talk',
		'organisation' => '',
		'primaryColor' => '#2f6bff',
		'supportUrl' => '',
		'privacyUrl' => '',
	];
	/** File name => edge length in pixels; the same names exist as bundled defaults. */
	public const ICONS = [
		'icon-192.png' => 192,
		'icon-512.png' => 512,
		'maskable-512.png' => 512,
		'apple-touch-icon.png' => 180,
	];
	private const MAX_BYTES = 2 * 1024 * 1024;
	private const MAX_PIXELS = 4096;

	public function __construct(
		private IAppConfig $config,
		private IAppData $appData,
		private IURLGenerator $urlGenerator,
	) {
	}

	/** @return array<string, string> */
	public function values(): array {
		$values = [];
		foreach (self::DEFAULTS as $key => $default) {
			$values[$key] = $this->config->getAppValueString($key, $default) ?: $default;
		}
		return $values;
	}

	/**
	 * @param array<string, mixed> $input
	 * @throws InvalidArgumentException with the name of the invalid field
	 */
	public function save(array $input): void {
		$clean = [];
		foreach (array_keys(self::DEFAULTS) as $key) {
			$value = $input[$key] ?? '';
			if (!is_string($value)) {
				throw new InvalidArgumentException($key);
			}
			$value = trim($value);
			$valid = match ($key) {
				'primaryColor' => $value === '' || preg_match('/^#[0-9a-f]{6}$/i', $value) === 1,
				'supportUrl', 'privacyUrl' => $value === '' || self::isHttpsUrl($value),
				default => mb_strlen($value) <= 64 && preg_match('/[\x00-\x1f\x7f]/', $value) === 0,
			};
			if (!$valid) {
				throw new InvalidArgumentException($key);
			}
			$clean[$key] = $value;
		}
		foreach ($clean as $key => $value) {
			$this->config->setAppValueString($key, $value);
		}
	}

	public static function isHttpsUrl(string $url): bool {
		return strlen($url) <= 512
			&& filter_var($url, FILTER_VALIDATE_URL) !== false
			&& strtolower((string)parse_url($url, PHP_URL_SCHEME)) === 'https'
			&& parse_url($url, PHP_URL_USER) === null;
	}

	/**
	 * The upload is decoded and drawn anew in every size, so nothing but pixels survives.
	 *
	 * @throws InvalidArgumentException
	 */
	public function saveLogo(string $data): void {
		$size = strlen($data) <= self::MAX_BYTES ? @getimagesizefromstring($data) : false;
		if ($size === false || $size[2] !== IMAGETYPE_PNG
			|| $size[0] > self::MAX_PIXELS || $size[1] > self::MAX_PIXELS || $size[0] < 64 || $size[1] < 64) {
			throw new InvalidArgumentException('logo');
		}
		$source = @imagecreatefromstring($data);
		if ($source === false) {
			throw new InvalidArgumentException('logo');
		}
		try {
			$folder = $this->appData->getFolder('branding');
		} catch (NotFoundException) {
			$folder = $this->appData->newFolder('branding');
		}
		foreach (self::ICONS as $name => $edge) {
			$png = $this->render($source, $edge, !str_starts_with($name, 'icon-'));
			if ($folder->fileExists($name)) {
				$folder->getFile($name)->putContent($png);
			} else {
				$folder->newFile($name, $png);
			}
		}
		$this->config->setAppValueString('logoVersion', (string)time());
	}

	public function deleteLogo(): void {
		try {
			$this->appData->getFolder('branding')->delete();
		} catch (NotFoundException) {
			// There was none.
		}
		$this->config->deleteAppValue('logoVersion');
	}

	public function reset(): void {
		$this->deleteLogo();
		foreach (array_keys(self::DEFAULTS) as $key) {
			$this->config->deleteAppValue($key);
		}
	}

	public function logo(string $name): ?ISimpleFile {
		if (!isset(self::ICONS[$name]) || !$this->hasLogo()) {
			return null;
		}
		try {
			return $this->appData->getFolder('branding')->getFile($name);
		} catch (NotFoundException) {
			return null;
		}
	}

	public function hasLogo(): bool {
		return $this->config->getAppValueString('logoVersion') !== '';
	}

	public function iconUrl(string $name): string {
		if (!$this->hasLogo()) {
			return $this->urlGenerator->linkTo(Application::APP_ID, 'web/icons/' . $name);
		}
		return $this->urlGenerator->linkToRoute('nemux_talk.pwa.icon', [
			'name' => $name,
			'v' => $this->config->getAppValueString('logoVersion'),
		]);
	}

	/** @param bool $padded opaque and with a safe zone, for icons the system crops */
	private function render(\GdImage $source, int $edge, bool $padded): string {
		$target = imagecreatetruecolor($edge, $edge);
		imagealphablending($target, false);
		imagesavealpha($target, true);
		[$red, $green, $blue] = sscanf($this->values()['primaryColor'], '#%02x%02x%02x');
		$background = imagecolorallocatealpha($target, $red, $green, $blue, $padded ? 0 : 127);
		imagefill($target, 0, 0, $background);
		imagealphablending($target, true);

		$box = $padded ? (int)round($edge * 0.7) : $edge;
		$scale = min($box / imagesx($source), $box / imagesy($source));
		$width = max(1, (int)round(imagesx($source) * $scale));
		$height = max(1, (int)round(imagesy($source) * $scale));
		imagecopyresampled($target, $source, intdiv($edge - $width, 2), intdiv($edge - $height, 2), 0, 0,
			$width, $height, imagesx($source), imagesy($source));
		ob_start();
		imagepng($target);
		return (string)ob_get_clean();
	}
}
