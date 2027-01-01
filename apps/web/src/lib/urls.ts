import { type ChatMessage, type RichObject, type Room, RoomType } from '@nemux/shared'
import { services } from './services'

export const userAvatar = (userId: string, size: number): string =>
  services().session.url(`/avatar/${encodeURIComponent(userId)}/${size <= 64 ? 64 : 512}`)

export const roomAvatar = (room: Room, dark: boolean): string =>
  `${services().config.nextcloudRoot}/ocs/v2.php/apps/spreed/api/v1/room/${encodeURIComponent(room.token)}/avatar${dark ? '/dark' : ''}?v=${encodeURIComponent(room.avatarVersion)}`

export const filePreview = (file: RichObject, size = 480): string =>
  services().session.url(`/core/preview?fileId=${encodeURIComponent(file.id)}&x=${size}&y=${size}&a=1`)

export function fileUrl(file: RichObject): string | null {
  if (!file.path) return null
  const { config, user } = services()
  const path = file.path.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/')
  return `${config.nextcloudRoot}/remote.php/dav/files/${encodeURIComponent(user.id)}/${path}`
}

export const attachments = (message: ChatMessage): RichObject[] =>
  Object.values(message.messageParameters).filter((object) => object.type === 'file')

export const isGroup = (room: Room): boolean => room.type === RoomType.Group || room.type === RoomType.Public
