import { ApiError, NetworkError } from '@nemux/talk-api'
import { t } from '../i18n'

/** Reasons of Talk that a person can do something about. */
const REASONS = new Set([
  'last-moderator',
  'password',
  'invite',
  'forced',
  'name',
  'description',
  'owner',
  'calendar',
  'email',
  'start',
])

export function errorText(error: unknown): string {
  if (error instanceof ApiError && REASONS.has(error.message)) return t(`error.reason.${error.message}`)
  if (error instanceof NetworkError) return t('error.network')
  if (error instanceof ApiError) {
    if (error.status === 401) return t('error.session')
    if (error.status === 403) return t('error.forbidden')
    if (error.status === 404) return t('error.notFound')
    return t('error.http', { message: error.message })
  }
  return t('error.generic')
}
