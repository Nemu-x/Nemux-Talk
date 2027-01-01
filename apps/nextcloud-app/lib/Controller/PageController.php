<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Controller;

use OCA\NemuxTalk\AppInfo\Application;
use OCA\NemuxTalk\Service\Branding;
use OCA\NemuxTalk\Service\Features;
use OCA\NemuxTalk\Service\Themes;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\FrontpageRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\OpenAPI;
use OCP\AppFramework\Http\ContentSecurityPolicy;
use OCP\AppFramework\Http\FeaturePolicy;
use OCP\AppFramework\Http\RedirectResponse;
use OCP\AppFramework\Http\Response;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\Defaults;
use OCP\IConfig;
use OCP\IRequest;
use OCP\IURLGenerator;

#[OpenAPI(scope: OpenAPI::SCOPE_IGNORE)]
class PageController extends Controller {
	public function __construct(
		IRequest $request,
		private IURLGenerator $urlGenerator,
		private IConfig $config,
		private Branding $branding,
		private Features $features,
		private Defaults $defaults,
	) {
		parent::__construct(Application::APP_ID, $request);
	}

	#[NoAdminRequired]
	#[NoCSRFRequired]
	#[FrontpageRoute(verb: 'GET', url: '/')]
	public function index(): RedirectResponse {
		return new RedirectResponse($this->base() . 'app/chats');
	}

	/** Every page of the client is the same document; the client reads the path itself. */
	#[NoAdminRequired]
	#[NoCSRFRequired]
	#[FrontpageRoute(verb: 'GET', url: '/app/{path}', requirements: ['path' => '.+'])]
	public function app(string $path): Response {
		$base = $this->base();
		$uri = $this->request->getRequestUri();
		// With pretty URLs the page is also reachable below /index.php, where the
		// service worker does not apply. One canonical address avoids that.
		if (!str_starts_with($uri, $base)) {
			$position = strpos($uri, '/app/' . explode('/', $path)[0]);
			$rest = $position === false ? 'app/chats' : substr($uri, $position + 1);
			return new RedirectResponse($base . $rest);
		}

		$entry = self::entry(__DIR__ . '/../../web/vite-manifest.json');
		$asset = fn (string $file): string => $this->urlGenerator->linkTo(Application::APP_ID, 'web/' . $file);
		$brand = $this->branding->values();
		$features = $this->features->values();
		$themes = Themes::all();
		$response = new TemplateResponse(Application::APP_ID, 'main', [
			'script' => $asset($entry['file']),
			'styles' => array_map($asset, $entry['css']),
			'manifest' => $this->urlGenerator->linkToRoute('nemux_talk.pwa.manifest'),
			'icon' => $this->branding->iconUrl('icon-192.png'),
			'touchIcon' => $this->branding->iconUrl('apple-touch-icon.png'),
			'brand' => $brand,
			'boot' => (string)file_get_contents(__DIR__ . '/../../js/boot.js'),
			'themes' => json_encode([
				'palettes' => $themes['palettes'],
				'adaptive' => $themes['adaptive'],
				'theme' => $brand['theme'],
				'choice' => $features['userThemes'],
			], JSON_THROW_ON_ERROR),
			'config' => json_encode([
				'mode' => 'app',
				'nextcloudRoot' => $this->urlGenerator->getWebroot(),
				'appBase' => $base,
				'frontController' => $this->frontController(),
				'branding' => $brand + ['logoUrl' => $this->branding->iconUrl('logo.png')],
				'nextcloudColor' => $this->defaults->getColorPrimary(),
				'features' => $features,
			], JSON_THROW_ON_ERROR),
		], TemplateResponse::RENDER_AS_BLANK);

		$policy = new ContentSecurityPolicy();
		$policy->addAllowedWorkerSrcDomain("'self'");
		$policy->addAllowedMediaDomain('blob:');
		$response->setContentSecurityPolicy($policy);
		$devices = new FeaturePolicy();
		$devices->addAllowedCameraDomain("'self'");
		$devices->addAllowedMicrophoneDomain("'self'");
		$response->setFeaturePolicy($devices);
		return $response;
	}

	/**
	 * @return array{file: string, css: list<string>}
	 */
	public static function entry(string $manifestFile): array {
		$manifest = json_decode((string)file_get_contents($manifestFile), true, 32, JSON_THROW_ON_ERROR);
		foreach ($manifest as $chunk) {
			if ($chunk['isEntry'] ?? false) {
				return ['file' => $chunk['file'], 'css' => $chunk['css'] ?? []];
			}
		}
		throw new \RuntimeException('The frontend build has no entry', Http::STATUS_INTERNAL_SERVER_ERROR);
	}

	private function base(): string {
		return rtrim($this->urlGenerator->linkToRoute('nemux_talk.page.index'), '/') . '/';
	}

	private function frontController(): bool {
		return $this->config->getSystemValueBool('htaccess.IgnoreFrontController', false)
			|| getenv('front_controller_active') === 'true';
	}
}
