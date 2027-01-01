export * from './external'
export * from './internal'
export * from './types'

import type { TalkApi } from '@nemux/talk-api'
import type { SignalingSettings } from '@nemux/shared'
import { ExternalSignaling } from './external'
import { InternalSignaling } from './internal'
import type { Signaling } from './types'

export function createSignaling(api: TalkApi, settings: SignalingSettings): Signaling {
  return settings.signalingMode === 'internal'
    ? new InternalSignaling(api, settings)
    : new ExternalSignaling(api, settings)
}
