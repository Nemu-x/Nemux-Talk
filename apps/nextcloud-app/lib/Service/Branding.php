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
		'shortName' => '',
		'organisation' => '',
		'primaryColor' => '#2f6bff',
		'accents' => '',
		'backgroundColor' => '#0b0f18',
		'theme' => 'system',
		'welcomeTitle' => '',
		'welcomeText' => '',
		'footer' => '',
		'supportUrl' => '',
		'privacyUrl' => '',
		'legalUrl' => '',
	];
	/** As many accent colours as people are offered, see docs/themes.md. */
	private const ACCENTS = '/^#[0-9a-f]{6}(,#[0-9a-f]{6}){0,7}$/iD';
	/** Home screens cut off longer names. */
	private const LENGTHS = ['shortName' => 12, 'welcomeText' => 500, 'footer' => 200];
	private const DEFAULT_LENGTH = 64;
	/** File name => edge length in pixels; the same names exist as bundled defaults. */
	public const ICONS = [
		'icon-192.png' => 192,
		'icon-512.png' => 512,
		'maskable-512.png' => 512,
		'apple-touch-icon.png' => 180,
	];
	/** The app icon is for the system, the logo is shown inside of the app. */
	public const IMAGES = ['icon' => 'icon-512.png', 'logo' => 'logo.png'];
	private const LOGO_EDGE = 256;
	private const VERSIONS = ['icon' => 'logoVersion', 'logo' => 'innerLogoVersion'];
	private const MAX_BYTES = 2 * 1024 * 1024;
	private const MAX_PIXELS = 4096;
	private const FORMAT = 'nemux-talk-branding';
	/** 2 came with the accent colours and more themes. Files of version 1 are still accepted. */
	private const FORMAT_VERSION = 2;

	public function __construct(
		private IAppConfig $config,
		private IAppData $appData,
		private IURLGenerator $urlGenerator,
	) {
	}

	/**
	 * The file is shared with the client, so both know the same themes and colours.
	 *
	 * @return array{presets: list<string>, adaptive: array<string, array<string, string>>, palettes: array<string, array<string, string>>}
	 */
	public static function themes(): array {
		return json_decode((string)file_get_contents(__DIR__ . '/../../themes.json'), true, 8, JSON_THROW_ON_ERROR);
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
	 * @param array<array-key, mixed> $input the fields to change; an empty text restores the default
	 * @throws InvalidArgumentException with the name of the invalid field
	 */
	public function save(array $input): void {
		$clean = self::check($input);
		$before = $this->values()['primaryColor'];
		foreach ($clean as $key => $value) {
			$this->config->setAppValueString($key, $value);
		}
		// Icons that the system crops have the accent colour behind them.
		$icon = $this->image('icon');
		if ($icon !== null && $before !== $this->values()['primaryColor']) {
			$this->saveImage('icon', $icon);
		}
	}

	/**
	 * @param array<array-key, mixed> $input
	 * @return array<string, string>
	 * @throws InvalidArgumentException
	 */
	private static function check(array $input): array {
		$clean = [];
		foreach ($input as $key => $value) {
			if (!isset(self::DEFAULTS[$key]) || !is_string($value)) {
				throw new InvalidArgumentException((string)$key);
			}
			$value = trim($value);
			$valid = $value === '' || match ($key) {
				'primaryColor', 'backgroundColor' => preg_match('/^#[0-9a-f]{6}$/iD', $value) === 1,
				'supportUrl', 'privacyUrl', 'legalUrl' => self::isHttpsUrl($value),
				'accents' => preg_match(self::ACCENTS, $value) === 1,
				'theme' => in_array($value, self::themes()['presets'], true),
				default => mb_check_encoding($value, 'UTF-8')
					&& mb_strlen($value) <= (self::LENGTHS[$key] ?? self::DEFAULT_LENGTH)
					&& preg_match($key === 'welcomeText' ? '/[\x00-\x09\x0b-\x1f\x7f]/' : '/[\x00-\x1f\x7f]/', $value) === 0,
			};
			if (!$valid) {
				throw new InvalidArgumentException((string)$key);
			}
			$clean[(string)$key] = $value;
		}
		return $clean;
	}

	public static function isHttpsUrl(string $url): bool {
		return strlen($url) <= 512
			&& filter_var($url, FILTER_VALIDATE_URL) !== false
			&& strtolower((string)parse_url($url, PHP_URL_SCHEME)) === 'https'
			&& parse_url($url, PHP_URL_USER) === null;
	}

	// --- images

	/**
	 * The upload is decoded and drawn anew in every size, so nothing but pixels survives.
	 *
	 * @throws InvalidArgumentException
	 */
	public function saveImage(string $kind, string $data): void {
		$source = self::decode($kind, $data);
		if ($kind === 'logo') {
			$this->write('logo.png', $this->shrink($source));
		} else {
			foreach (self::ICONS as $name => $edge) {
				$this->write($name, $this->render($source, $edge, !str_starts_with($name, 'icon-')));
			}
		}
		// Browsers keep the files for a week, so every change needs a new address.
		$version = (int)$this->config->getAppValueString(self::VERSIONS[$kind]);
		$this->config->setAppValueString(self::VERSIONS[$kind], (string)max(time(), $version + 1));
	}

	/** @throws InvalidArgumentException */
	private static function decode(string $kind, string $data): \GdImage {
		// The size is read from the header first, so a small file cannot fill the memory.
		$size = isset(self::IMAGES[$kind]) && strlen($data) <= self::MAX_BYTES ? @getimagesizefromstring($data) : false;
		if ($size === false || $size[2] !== IMAGETYPE_PNG
			|| $size[0] > self::MAX_PIXELS || $size[1] > self::MAX_PIXELS || $size[0] < 64 || $size[1] < 64) {
			throw new InvalidArgumentException($kind);
		}
		$source = @imagecreatefromstring($data);
		if ($source === false) {
			throw new InvalidArgumentException($kind);
		}
		return $source;
	}

	private function write(string $name, string $png): void {
		try {
			$folder = $this->appData->getFolder('branding');
		} catch (NotFoundException) {
			$folder = $this->appData->newFolder('branding');
		}
		if ($folder->fileExists($name)) {
			$folder->getFile($name)->putContent($png);
		} else {
			$folder->newFile($name, $png);
		}
	}

	public function deleteImage(string $kind): void {
		foreach ($kind === 'logo' ? ['logo.png'] : array_keys(self::ICONS) as $name) {
			try {
				$this->appData->getFolder('branding')->getFile($name)->delete();
			} catch (NotFoundException) {
				// There was none.
			}
		}
		$this->config->deleteAppValue(self::VERSIONS[$kind]);
	}

	public function reset(): void {
		foreach (array_keys(self::IMAGES) as $kind) {
			$this->deleteImage($kind);
		}
		foreach (array_keys(self::DEFAULTS) as $key) {
			$this->config->deleteAppValue($key);
		}
	}

	public function file(string $name): ?ISimpleFile {
		$kind = $name === 'logo.png' ? 'logo' : 'icon';
		if (($kind === 'icon' && !isset(self::ICONS[$name])) || !$this->has($kind)) {
			return null;
		}
		try {
			return $this->appData->getFolder('branding')->getFile($name);
		} catch (NotFoundException) {
			return null;
		}
	}

	private function image(string $kind): ?string {
		return $this->file(self::IMAGES[$kind])?->getContent();
	}

	public function has(string $kind): bool {
		return $this->config->getAppValueString(self::VERSIONS[$kind]) !== '';
	}

	/** Without an own logo the app shows its icon. */
	public function iconUrl(string $name): string {
		if ($name === 'logo.png' && !$this->has('logo')) {
			$name = 'icon-192.png';
		}
		$kind = $name === 'logo.png' ? 'logo' : 'icon';
		if (!$this->has($kind)) {
			return $this->urlGenerator->linkTo(Application::APP_ID, 'web/icons/' . $name);
		}
		return $this->urlGenerator->linkToRoute('nemux_talk.pwa.icon', [
			'name' => $name,
			'v' => $this->config->getAppValueString(self::VERSIONS[$kind]),
		]);
	}

	// --- export and import, see docs/branding/import-export.md

	/** @return array{format: string, version: int, values: array<string, string>, images: array<string, string>} */
	public function export(): array {
		$images = [];
		foreach (array_keys(self::IMAGES) as $kind) {
			$image = $this->image($kind);
			if ($image !== null) {
				$images[$kind] = base64_encode($image);
			}
		}
		return [
			'format' => self::FORMAT,
			'version' => self::FORMAT_VERSION,
			'values' => $this->values(),
			'images' => $images,
		];
	}

	/**
	 * Replaces the whole branding. Everything is checked before anything is changed.
	 *
	 * @throws InvalidArgumentException with the name of what is not valid
	 */
	public function import(string $json): void {
		$data = strlen($json) <= 3 * self::MAX_BYTES ? json_decode($json, true, 4) : null;
		if (!is_array($data) || ($data['format'] ?? null) !== self::FORMAT || !in_array($data['version'] ?? null, [1, self::FORMAT_VERSION], true)
			|| array_diff(array_keys($data), ['format', 'version', 'values', 'images']) !== []
			|| !is_array($data['values'] ?? null) || !is_array($data['images'] ?? null)) {
			throw new InvalidArgumentException('file');
		}
		$values = self::check($data['values']);
		$images = [];
		foreach ($data['images'] as $kind => $encoded) {
			$image = is_string($encoded) ? base64_decode($encoded, true) : false;
			if ($image === false) {
				throw new InvalidArgumentException((string)$kind);
			}
			self::decode((string)$kind, $image);
			$images[(string)$kind] = $image;
		}
		$this->reset();
		$this->save($values);
		foreach ($images as $kind => $image) {
			$this->saveImage($kind, $image);
		}
	}

	// --- drawing

	private function shrink(\GdImage $source): string {
		$scale = min(1, self::LOGO_EDGE / max(imagesx($source), imagesy($source)));
		$width = max(1, (int)round(imagesx($source) * $scale));
		$height = max(1, (int)round(imagesy($source) * $scale));
		$target = imagecreatetruecolor($width, $height);
		imagealphablending($target, false);
		imagesavealpha($target, true);
		imagecopyresampled($target, $source, 0, 0, 0, 0, $width, $height, imagesx($source), imagesy($source));
		return self::png($target);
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
		return self::png($target);
	}

	private static function png(\GdImage $image): string {
		ob_start();
		imagepng($image);
		return (string)ob_get_clean();
	}
}
