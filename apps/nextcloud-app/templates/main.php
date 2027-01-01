<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/** @var array $_ */
/** @var \OCP\IL10N $l */
?>
<!DOCTYPE html>
<html lang="<?php p($l->getLanguageCode()); ?>">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
	<meta name="color-scheme" content="light dark">
	<meta name="theme-color" content="<?php p($_['brand']['primaryColor']); ?>">
<?php // For up to a minute after an update, PHP can still have the old controller in its cache. ?>
<?php if (isset($_['boot'], $_['themes'])): ?>
	<meta name="nemux-themes" content="<?php p($_['themes']); ?>">
	<?php emit_script_tag('', $_['boot']); ?>
<?php endif; ?>
	<meta name="apple-mobile-web-app-capable" content="yes">
	<meta name="apple-mobile-web-app-title" content="<?php p($_['brand']['name']); ?>">
	<title><?php p($_['brand']['name']); ?></title>
	<link rel="manifest" href="<?php p($_['manifest']); ?>" crossorigin="use-credentials">
	<link rel="icon" href="<?php p($_['icon']); ?>">
	<link rel="apple-touch-icon" href="<?php p($_['touchIcon']); ?>">
<?php foreach ($_['styles'] as $style): ?>
	<link rel="stylesheet" href="<?php p($style); ?>">
<?php endforeach; ?>
</head>
<body>
	<div id="nemux-talk" data-config="<?php p($_['config']); ?>"></div>
	<noscript>Nemux Talk needs JavaScript.</noscript>
	<?php emit_script_tag($_['script'], '', 'module'); ?>
</body>
</html>
