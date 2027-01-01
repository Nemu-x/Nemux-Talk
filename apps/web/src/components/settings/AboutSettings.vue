<script setup lang="ts">
import { t } from '../../i18n'
import { services } from '../../lib/services'

const { capabilities, config } = services()

const version = __APP_VERSION__
const build = __BUILD_COMMIT__
const source = 'https://github.com/Nemu-x/Nemux-Talk'
</script>

<template>
  <dl>
    <dt>{{ t('settings.version') }}</dt>
    <dd>{{ version }}</dd>
    <dt>{{ t('settings.build') }}</dt>
    <dd>{{ build }}</dd>
    <dt>Nextcloud</dt>
    <dd>{{ capabilities.raw.version }}</dd>
    <dt>{{ t('settings.talkVersion') }}</dt>
    <dd>{{ capabilities.raw.talk?.version ?? '–' }}</dd>
  </dl>
  <p class="links">
    <a :href="source" target="_blank" rel="noopener noreferrer">{{ t('settings.source') }}</a>
    <a :href="`${source}/blob/main/LICENSE`" target="_blank" rel="noopener noreferrer"
      >{{ t('settings.license') }}: AGPL-3.0-or-later</a
    >
    <a :href="`${source}/blob/main/THIRD_PARTY_NOTICES.md`" target="_blank" rel="noopener noreferrer">{{
      t('settings.notices')
    }}</a>
    <a
      v-if="config.branding.supportUrl"
      :href="config.branding.supportUrl"
      target="_blank"
      rel="noopener noreferrer"
      >{{ t('settings.support') }}</a
    >
    <a
      v-if="config.branding.privacyUrl"
      :href="config.branding.privacyUrl"
      target="_blank"
      rel="noopener noreferrer"
      >{{ t('settings.privacyPolicy') }}</a
    >
    <a
      v-if="config.branding.legalUrl"
      :href="config.branding.legalUrl"
      target="_blank"
      rel="noopener noreferrer"
      >{{ t('settings.legal') }}</a
    >
  </p>
  <p v-if="config.branding.footer" class="small">{{ config.branding.footer }}</p>
  <p class="small muted">{{ t('settings.independent') }}</p>
</template>
