<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Controller;

use InvalidArgumentException;
use OCA\NemuxTalk\AppInfo\Application;
use OCA\NemuxTalk\Push\Delivery;
use OCA\NemuxTalk\Push\Push;
use OCA\NemuxTalk\Push\Sender;
use OCA\NemuxTalk\Push\Store;
use OCA\NemuxTalk\Service\Branding;
use OCA\NemuxTalk\Service\Diagnostics;
use OCA\NemuxTalk\Service\Features;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\FrontpageRoute;
use OCP\AppFramework\Http\Attribute\OpenAPI;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IRequest;

/** Without further attributes every route needs an administrator and a CSRF token. */
#[OpenAPI(scope: OpenAPI::SCOPE_IGNORE)]
class AdminController extends Controller {
	public function __construct(
		IRequest $request,
		private Branding $branding,
		private Features $features,
		private Diagnostics $diagnostics,
		private Store $store,
		private Delivery $delivery,
		private ?string $userId,
	) {
		parent::__construct(Application::APP_ID, $request);
	}

	#[FrontpageRoute(verb: 'GET', url: '/admin/status')]
	public function status(): JSONResponse {
		return new JSONResponse($this->diagnostics->report());
	}

	/** To the own devices of the administrator, and to nobody else. */
	#[FrontpageRoute(verb: 'POST', url: '/admin/push-test')]
	public function testPush(): JSONResponse {
		$results = [];
		foreach ($this->store->devicesOf((string)$this->userId) as $device) {
			$payload = ['v' => 1, 't' => 'test', 'id' => bin2hex(random_bytes(8))];
			$results[] = $this->delivery->sendNow(new Push($device, $payload, 60, true));
		}
		return new JSONResponse(['devices' => count($results), 'sent' => count(array_keys($results, Sender::SENT, true))]);
	}

	#[FrontpageRoute(verb: 'POST', url: '/admin/features')]
	public function saveFeatures(): JSONResponse {
		return $this->answer(function (): array {
			$features = $this->request->getParam('features');
			if (!is_array($features)) {
				throw new InvalidArgumentException('features');
			}
			$this->features->save($features);
			return $this->features->values();
		});
	}

	#[FrontpageRoute(verb: 'POST', url: '/admin/branding')]
	public function save(): JSONResponse {
		return $this->answer(function (): array {
			$values = $this->request->getParam('values');
			if (!is_array($values)) {
				throw new InvalidArgumentException('values');
			}
			$this->branding->save($values);
			return $this->brand();
		});
	}

	#[FrontpageRoute(verb: 'DELETE', url: '/admin/branding')]
	public function reset(): JSONResponse {
		$this->branding->reset();
		return new JSONResponse($this->brand());
	}

	#[FrontpageRoute(verb: 'POST', url: '/admin/images/{kind}', requirements: ['kind' => 'icon|logo'])]
	public function saveImage(string $kind): JSONResponse {
		return $this->answer(function () use ($kind): array {
			$this->branding->saveImage($kind, $this->upload($kind));
			return $this->brand();
		});
	}

	#[FrontpageRoute(verb: 'DELETE', url: '/admin/images/{kind}', requirements: ['kind' => 'icon|logo'])]
	public function deleteImage(string $kind): JSONResponse {
		$this->branding->deleteImage($kind);
		return new JSONResponse($this->brand());
	}

	#[FrontpageRoute(verb: 'GET', url: '/admin/export')]
	public function export(): JSONResponse {
		return new JSONResponse($this->branding->export());
	}

	#[FrontpageRoute(verb: 'POST', url: '/admin/import')]
	public function import(): JSONResponse {
		return $this->answer(function (): array {
			$this->branding->import($this->upload('file'));
			return $this->brand();
		});
	}

	/** @return array{values: array<string, string>, images: array<string, string>, custom: array<string, bool>} */
	private function brand(): array {
		return [
			'values' => $this->branding->values(),
			'images' => ['icon' => $this->branding->iconUrl('icon-192.png'), 'logo' => $this->branding->iconUrl('logo.png')],
			'custom' => ['icon' => $this->branding->has('icon'), 'logo' => $this->branding->has('logo')],
		];
	}

	/** @throws InvalidArgumentException */
	private function upload(string $name): string {
		$upload = $this->request->getUploadedFile($name);
		$file = is_array($upload) && ($upload['error'] ?? 1) === UPLOAD_ERR_OK ? $upload['tmp_name'] : null;
		if (!is_string($file) || !is_uploaded_file($file)) {
			throw new InvalidArgumentException($name);
		}
		return (string)file_get_contents($file);
	}

	/** @param callable(): array<string, mixed> $action */
	private function answer(callable $action): JSONResponse {
		try {
			return new JSONResponse($action());
		} catch (InvalidArgumentException $e) {
			return new JSONResponse(['field' => $e->getMessage()], Http::STATUS_BAD_REQUEST);
		}
	}
}
