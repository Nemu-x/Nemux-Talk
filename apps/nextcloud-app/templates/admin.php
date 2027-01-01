<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/** @var array $_ */
/** @var \OCP\IL10N $l */
$features = [
	'audioCalls' => $l->t('Calls'),
	'videoCalls' => $l->t('Video in calls'),
	'screenShare' => $l->t('Screen sharing'),
	'voiceMessages' => $l->t('Voice messages'),
	'push' => $l->t('Notifications on a closed app (Web Push)'),
	'previews' => $l->t('Text of messages in notifications'),
	'sounds' => $l->t('Ringtones and other sounds'),
	'userThemes' => $l->t('People may choose their own theme and accent colour'),
];
$groups = [
	$l->t('Name') => [
		'name' => [$l->t('Name of the app'), 'text', 64],
		'shortName' => [$l->t('Short name for home screens'), 'text', 12],
		'organisation' => [$l->t('Organisation'), 'text', 64],
	],
	$l->t('Colours') => [
		'primaryColor' => [$l->t('Accent colour'), 'color', 7],
		'backgroundColor' => [$l->t('Background while the app starts'), 'color', 7],
		'theme' => [$l->t('Default theme'), 'theme', 0],
	],
	$l->t('Texts') => [
		'welcomeTitle' => [$l->t('Welcome heading'), 'text', 64],
		'welcomeText' => [$l->t('Welcome text'), 'area', 500],
		'footer' => [$l->t('Line at the end of the settings'), 'text', 200],
	],
	$l->t('Links') => [
		'supportUrl' => [$l->t('Support address (https)'), 'url', 512],
		'privacyUrl' => [$l->t('Privacy policy address (https)'), 'url', 512],
		'legalUrl' => [$l->t('Legal notice address (https)'), 'url', 512],
	],
];
$themes = ['system' => $l->t('Like the system'), 'light' => $l->t('Light'), 'dark' => $l->t('Dark'), 'amoled' => $l->t('Black')];
// The script shows results, and it has no translations of its own.
$texts = [
	'saved' => $l->t('Saved'),
	'invalid' => $l->t('This value is not valid:'),
	'failed' => $l->t('That did not work.'),
	'yes' => $l->t('Yes'),
	'no' => $l->t('No'),
	'ok' => $l->t('OK'),
	'problem' => $l->t('Problem'),
	'running' => $l->t('Checking …'),
	'never' => $l->t('Never'),
	'copied' => $l->t('Copied'),
	'none' => $l->t('Not set up'),
	'noAnswer' => $l->t('No answer'),
	'reset' => $l->t('Reset the whole branding?'),
	'testNone' => $l->t('You have no device with notifications. Turn them on in the settings of Nemux Talk first.'),
	'testSent' => $l->t('Accepted by the push service, devices:'),
	'nemux' => 'Nemux Talk',
	'nextcloud' => 'Nextcloud',
	'talk' => 'Talk',
	'php' => 'PHP',
	'sapi' => $l->t('PHP runs as'),
	'database' => $l->t('Database'),
	'extensions' => $l->t('PHP extensions'),
	'migrations' => $l->t('Tables of Nemux Talk'),
	'cron' => $l->t('Background jobs run through cron'),
	'enabled' => $l->t('Web Push is on'),
	'delivery' => $l->t('Delivery'),
	'afterResponse' => $l->t('Sends after the answer (PHP-FPM)'),
	'devices' => $l->t('Active devices'),
	'unconfirmed' => $l->t('Devices without confirmation'),
	'users' => $l->t('People with notifications'),
	'queued' => $l->t('Waiting for another attempt'),
	'overdue' => $l->t('Waiting for too long'),
	'sent' => $l->t('Accepted in the last 7 days'),
	'repeated' => $l->t('Failed, to be repeated'),
	'refused' => $l->t('Refused'),
	'expired' => $l->t('Ended subscriptions'),
	'sent_at' => $l->t('Last accepted push'),
	'problem_at' => $l->t('Last problem'),
	'job_at' => $l->t('Last run of the background job'),
	'signaling' => $l->t('Signaling'),
	'internal' => $l->t('Internal, without High Performance Backend'),
	'external' => $l->t('High Performance Backend'),
	'hpb' => $l->t('Answer of the High Performance Backend'),
	'stun' => $l->t('STUN server'),
	'turn' => $l->t('TURN server'),
];
?>
<div id="nemux-talk-admin" data-texts="<?php p(json_encode($texts, JSON_THROW_ON_ERROR)); ?>">
	<nav class="section" aria-label="Nemux Talk">
		<h2>Nemux Talk</h2>
		<a href="#nemux-overview"><?php p($l->t('Overview')); ?></a>
		<a href="#nemux-connections"><?php p($l->t('Connections')); ?></a>
		<a href="#nemux-notifications"><?php p($l->t('Notifications')); ?></a>
		<a href="#nemux-features"><?php p($l->t('Features')); ?></a>
		<a href="#nemux-branding"><?php p($l->t('Branding')); ?></a>
		<p role="status" aria-live="polite"></p>
	</nav>

	<section id="nemux-overview" class="section">
		<h2><?php p($l->t('Overview')); ?></h2>
		<div class="columns">
			<dl data-report="versions"></dl>
			<dl data-report="checks"></dl>
		</div>
		<button type="button" data-action="copy"><?php p($l->t('Copy the report')); ?></button>
		<p class="settings-hint"><?php p($l->t('The report holds versions, numbers and times. It has no names, addresses or secrets.')); ?></p>
	</section>

	<section id="nemux-connections" class="section">
		<h2><?php p($l->t('Connections')); ?></h2>
		<p class="settings-hint"><?php p($l->t('Nemux Talk uses the servers that are set up in Talk and never changes them. The check runs in this browser, so it shows what this network can reach.')); ?></p>
		<dl data-report="connections"></dl>
		<button type="button" data-action="connections"><?php p($l->t('Check the connections')); ?></button>
	</section>

	<section id="nemux-notifications" class="section">
		<h2><?php p($l->t('Notifications')); ?></h2>
		<dl data-report="push"></dl>
		<button type="button" data-action="push-test"><?php p($l->t('Send a test to my devices')); ?></button>
		<button type="button" data-action="refresh"><?php p($l->t('Refresh')); ?></button>
	</section>

	<section id="nemux-features" class="section">
		<h2><?php p($l->t('Features')); ?></h2>
		<p class="settings-hint"><?php p($l->t('These switches are for Nemux Talk only. Permissions and other clients of Talk stay as they are.')); ?></p>
<?php foreach ($features as $name => $label): ?>
		<p>
			<input type="checkbox" class="checkbox" id="nemux-feature-<?php p($name); ?>" data-feature="<?php p($name); ?>" <?php if ($_['features'][$name]): ?>checked<?php endif; ?>>
			<label for="nemux-feature-<?php p($name); ?>"><?php p($label); ?></label>
		</p>
<?php endforeach; ?>
	</section>

	<section id="nemux-branding" class="section">
		<h2><?php p($l->t('Branding')); ?></h2>
		<p class="settings-hint"><?php p($l->t('Installed apps take over a new name or icon when the browser checks for it, which can take days.')); ?></p>
		<div class="columns">
			<form>
<?php foreach ($groups as $title => $fields): ?>
				<fieldset>
					<legend><?php p($title); ?></legend>
<?php foreach ($fields as $name => [$label, $type, $length]): ?>
					<label for="nemux-<?php p($name); ?>"><?php p($label); ?></label>
					<div class="field">
<?php if ($type === 'theme'): ?>
						<select id="nemux-<?php p($name); ?>" name="<?php p($name); ?>">
<?php foreach ($themes as $theme => $text): ?>
							<option value="<?php p($theme); ?>" <?php if ($_['values'][$name] === $theme): ?>selected<?php endif; ?>><?php p($text); ?></option>
<?php endforeach; ?>
						</select>
<?php elseif ($type === 'area'): ?>
						<textarea id="nemux-<?php p($name); ?>" name="<?php p($name); ?>" rows="3" maxlength="<?php p((string)$length); ?>"><?php p($_['values'][$name]); ?></textarea>
<?php else: ?>
						<input id="nemux-<?php p($name); ?>" type="<?php p($type); ?>" name="<?php p($name); ?>" value="<?php p($_['values'][$name]); ?>" maxlength="<?php p((string)$length); ?>">
<?php endif; ?>
						<button type="button" data-default="<?php p($name); ?>" aria-label="<?php p($l->t('Default: %s', [$label])); ?>"><?php p($l->t('Default')); ?></button>
					</div>
<?php endforeach; ?>
				</fieldset>
<?php endforeach; ?>
				<button type="submit" class="primary"><?php p($l->t('Save')); ?></button>
			</form>

			<div>
				<h3><?php p($l->t('Preview')); ?></h3>
				<div class="previews">
<?php foreach (['light' => $l->t('Light'), 'dark' => $l->t('Dark')] as $theme => $label): ?>
					<figure class="preview" data-theme="<?php p($theme); ?>">
						<div class="bar"><img src="<?php p($_['images']['logo']); ?>" alt="" data-image="logo"><b data-show="name"></b></div>
						<p class="bubble"><?php p($l->t('Hello!')); ?></p>
						<p class="bubble own"><?php p($l->t('Hello! Shall we talk?')); ?></p>
						<p class="welcome"><b data-show="welcomeTitle"></b><span data-show="welcomeText"></span></p>
						<span class="button"><?php p($l->t('Call')); ?></span>
						<figcaption><?php p($label); ?></figcaption>
					</figure>
<?php endforeach; ?>
					<figure class="home">
						<img src="<?php p($_['images']['icon']); ?>" alt="" data-image="icon">
						<figcaption data-show="shortName"></figcaption>
					</figure>
				</div>
<?php foreach (['icon' => $l->t('App icon'), 'logo' => $l->t('Logo inside of the app')] as $kind => $label): ?>
				<h3><?php p($label); ?></h3>
				<p>
					<input type="file" accept="image/png" data-upload="<?php p($kind); ?>" aria-label="<?php p($label); ?>">
					<button type="button" data-remove="<?php p($kind); ?>"><?php p($l->t('Default')); ?></button>
				</p>
<?php endforeach; ?>
				<p class="settings-hint"><?php p($l->t('PNG with at least 64 pixels on each side and at most 2 MB. The app icon should be square.')); ?></p>
				<h3><?php p($l->t('Export and import')); ?></h3>
				<p>
					<button type="button" data-action="export"><?php p($l->t('Export')); ?></button>
					<input type="file" accept="application/json" data-upload="import" aria-label="<?php p($l->t('Import')); ?>">
				</p>
				<p class="settings-hint"><?php p($l->t('An import replaces the whole branding.')); ?></p>
				<button type="button" class="error" data-action="reset"><?php p($l->t('Reset the branding')); ?></button>
			</div>
		</div>
	</section>
</div>
