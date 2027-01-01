import { t } from '../i18n'
import { useCall } from '../stores/call'
import { services } from './services'

/** Built from the root the server reports, so they also work in a folder and without rewriting. */
export function outsideLinks(): { name: 'nextcloud' | 'officialTalk'; href: string }[] {
  const { config, session } = services()
  return [
    { name: 'nextcloud', href: `${config.nextcloudRoot}/` },
    { name: 'officialTalk', href: session.url('/apps/spreed/') },
  ]
}

/** Leaving the page ends a call, so it asks first. */
export async function openOutside(event: MouseEvent, href: string): Promise<void> {
  const call = useCall()
  // A new tab leaves the call alone.
  if (!call.active || event.ctrlKey || event.metaKey || event.shiftKey) return
  event.preventDefault()
  if (!confirm(t('nav.leaveCall'))) return
  await call.leave()
  location.assign(href)
}
