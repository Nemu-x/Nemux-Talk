<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Controller;

use OCA\NemuxTalk\AppInfo\Application;
use OCA\NemuxTalk\Service\Branding;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\FrontpageRoute;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\OpenAPI;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\ContentSecurityPolicy;
use OCP\AppFramework\Http\DataDisplayResponse;
use OCP\AppFramework\Http\FileDisplayResponse;
use OCP\AppFramework\Http\NotFoundResponse;
use OCP\AppFramework\Http\Response;
use OCP\IRequest;
use OCP\IURLGenerator;

/**
 * Files the browser fetches without the page: public, free of user data, and with
 * names that other PWA apps do not claim for the whole server.
 */
#[OpenAPI(scope: OpenAPI::SCOPE_IGNORE)]
class PwaController extends Controller {
	public function __construct(
		IRequest $request,
		private IURLGenerator $urlGenerator,
		private Branding $branding,
	) {
		parent::__construct(Application::APP_ID, $request);
	}

	#[PublicPage]
	#[NoCSRFRequired]
	#[FrontpageRoute(verb: 'GET', url: '/app.webmanifest')]
	public function manifest(): DataDisplayResponse {
		$this->startNoSession();
		$brand = $this->branding->values();
		$base = $this->base();
		$icon = fn (string $name, int $size, string $purpose): array => [
			'src' => $this->branding->iconUrl($name),
			'sizes' => $size . 'x' . $size,
			'type' => 'image/png',
			'purpose' => $purpose,
		];
		$manifest = [
			'id' => $base,
			'name' => $brand['name'],
			'short_name' => $brand['shortName'] !== '' ? $brand['shortName'] : $brand['name'],
			'start_url' => $base . 'app/chats',
			'scope' => $base,
			'display' => 'standalone',
			'background_color' => $brand['backgroundColor'],
			'theme_color' => $brand['primaryColor'],
			'icons' => [
				$icon('icon-192.png', 192, 'any'),
				$icon('icon-512.png', 512, 'any'),
				$icon('maskable-512.png', 512, 'maskable'),
			],
			'shortcuts' => [
				['name' => 'Chats', 'url' => $base . 'app/chats'],
				['name' => 'Calls', 'url' => $base . 'app/calls'],
				['name' => 'Contacts', 'url' => $base . 'app/contacts'],
			],
			'share_target' => [
				'action' => $base . 'app/share',
				'method' => 'GET',
				'params' => ['title' => 'title', 'text' => 'text', 'url' => 'url'],
			],
		];
		return new DataDisplayResponse(
			json_encode($manifest, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
			Http::STATUS_OK,
			['Content-Type' => 'application/manifest+json; charset=utf-8', 'Cache-Control' => 'no-cache'],
		);
	}

	#[PublicPage]
	#[NoCSRFRequired]
	#[FrontpageRoute(verb: 'GET', url: '/worker.js')]
	public function worker(): DataDisplayResponse {
		$this->startNoSession();
		$response = new DataDisplayResponse(
			(string)file_get_contents(__DIR__ . '/../../web/worker.js'),
			Http::STATUS_OK,
			[
				'Content-Type' => 'text/javascript; charset=utf-8',
				'Cache-Control' => 'no-cache',
				'Service-Worker-Allowed' => $this->base(),
			],
		);
		// A worker is bound by the policy of its own response. The default one forbids
		// every request, and with it the offline page and the push activation.
		$response->setContentSecurityPolicy(new ContentSecurityPolicy());
		return $response;
	}

	#[PublicPage]
	#[NoCSRFRequired]
	#[FrontpageRoute(verb: 'GET', url: '/icons/{name}', requirements: ['name' => '[a-z0-9-]+\.png'])]
	public function icon(string $name): Response {
		$this->startNoSession();
		$file = $this->branding->file($name);
		if ($file === null) {
			return new NotFoundResponse();
		}
		$response = new FileDisplayResponse($file, Http::STATUS_OK, ['Content-Type' => 'image/png']);
		$response->cacheFor(7 * 24 * 3600, true);
		return $response;
	}

	/**
	 * Browsers load these files without cookies at times; Safari does it when it looks for a
	 * new worker. Nextcloud then answers with a new session, and Safari puts it in the place
	 * of the one the person is signed in with.
	 */
	private function startNoSession(): void {
		if ($this->request->getCookie((string)session_name()) === null && $this->request->getCookie('nc_token') === null) {
			header_remove('Set-Cookie');
		}
	}

	private function base(): string {
		return rtrim($this->urlGenerator->linkToRoute('nemux_talk.page.index'), '/') . '/';
	}
}
