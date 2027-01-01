import { ApiError, NetworkError } from '@nemux/talk-api'
import { t } from '../i18n'

export function errorText(error: unknown): string {
  if (error instanceof NetworkError) return t('error.network')
  if (error instanceof ApiError) {
    if (error.status === 401) return t('error.session')
    if (error.status === 403) return t('error.forbidden')
    if (error.status === 404) return t('error.notFound')
    return t('error.http', { message: error.message })
  }
  return t('error.generic')
}
