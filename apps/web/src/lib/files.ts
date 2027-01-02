import type { RichObject } from '@nemux/shared'

export const kindOfFile = (file: RichObject): string => (file.mimetype ?? '').split('/')[0] ?? ''

export function fileSize(file: RichObject): string {
  const bytes = Number(file.size)
  if (!bytes) return ''
  const unit = Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${(bytes / 1024 ** unit).toFixed(unit ? 1 : 0)} ${['B', 'KB', 'MB', 'GB'][unit]}`
}

const LINK = /https?:\/\/[^\s<>()[\]"'`]+[^\s<>()[\]"'`.,;:!?]/gi
/** Addresses in a text, for the list of links. They are only shown, never opened from here. */
export const linksIn = (text: string): string[] => [...new Set(text.match(LINK) ?? [])]
