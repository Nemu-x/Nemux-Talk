<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\NemuxTalk\Controller;

use InvalidArgumentException;
use OCA\NemuxTalk\AppInfo\Application;
use OCA\NemuxTalk\Service\Branding;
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
	) {
		parent::__construct(Application::APP_ID, $request);
	}

	#[FrontpageRoute(verb: 'POST', url: '/admin/branding')]
	public function save(): JSONResponse {
		try {
			$this->branding->save(array_intersect_key($this->request->getParams(), Branding::DEFAULTS));
			return new JSONResponse($this->branding->values());
		} catch (InvalidArgumentException $e) {
			return new JSONResponse(['field' => $e->getMessage()], Http::STATUS_BAD_REQUEST);
		}
	}

	#[FrontpageRoute(verb: 'POST', url: '/admin/logo')]
	public function logo(): JSONResponse {
		$upload = $this->request->getUploadedFile('logo');
		$file = is_array($upload) && ($upload['error'] ?? 1) === UPLOAD_ERR_OK ? $upload['tmp_name'] : null;
		try {
			if (!is_string($file) || !is_uploaded_file($file)) {
				throw new InvalidArgumentException('logo');
			}
			$this->branding->saveLogo((string)file_get_contents($file));
			return new JSONResponse(['url' => $this->branding->iconUrl('icon-192.png')]);
		} catch (InvalidArgumentException $e) {
			return new JSONResponse(['field' => $e->getMessage()], Http::STATUS_BAD_REQUEST);
		}
	}

	#[FrontpageRoute(verb: 'DELETE', url: '/admin/logo')]
	public function deleteLogo(): JSONResponse {
		$this->branding->deleteLogo();
		return new JSONResponse(['url' => $this->branding->iconUrl('icon-192.png')]);
	}
}
