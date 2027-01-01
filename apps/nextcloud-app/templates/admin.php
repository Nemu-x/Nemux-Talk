<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/** @var array $_ */
/** @var \OCP\IL10N $l */
$fields = [
	'name' => [$l->t('Name of the app'), 'text'],
	'organisation' => [$l->t('Organisation'), 'text'],
	'primaryColor' => [$l->t('Accent colour'), 'color'],
	'supportUrl' => [$l->t('Support address (https)'), 'url'],
	'privacyUrl' => [$l->t('Privacy policy address (https)'), 'url'],
];
?>
<div id="nemux-talk-admin" class="section" data-saved="<?php p($l->t('Saved')); ?>" data-failed="<?php p($l->t('This value is not valid:')); ?>">
	<h2>Nemux Talk</h2>
	<p class="settings-hint"><?php p($l->t('Installed apps take over a new name or icon when the browser checks for it, which can take days.')); ?></p>
	<form>
<?php foreach ($fields as $name => [$label, $type]): ?>
		<label>
			<span><?php p($label); ?></span>
			<input type="<?php p($type); ?>" name="<?php p($name); ?>" value="<?php p($_['values'][$name]); ?>" <?php if ($type !== 'color'): ?>maxlength="<?php p($type === 'url' ? '512' : '64'); ?>"<?php endif; ?>>
		</label>
<?php endforeach; ?>
		<button type="submit" class="primary"><?php p($l->t('Save')); ?></button>
	</form>
	<h3><?php p($l->t('Logo')); ?></h3>
	<p class="settings-hint"><?php p($l->t('A square PNG of at least 64 pixels and at most 2 MB.')); ?></p>
	<img src="<?php p($_['logo']); ?>" alt="" width="96" height="96">
	<p>
		<input type="file" accept="image/png" aria-label="<?php p($l->t('Logo')); ?>">
		<button type="button" data-reset><?php p($l->t('Use the default logo')); ?></button>
	</p>
	<p role="status"></p>
</div>
