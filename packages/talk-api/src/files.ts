import { SHARE_TYPE_ROOM } from '@nemux/shared'
import type { Capabilities } from './capabilities'
import { ApiError, NetworkError, type OcsClient, path } from './http'

export interface UploadOptions {
  token: string
  referenceId: string
  caption?: string
  voiceMessage?: boolean
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

export interface FileEntry {
  path: string
  name: string
  directory: boolean
  size: number
  mime: string
}

const encodePath = (value: string) => value.split('/').map(encodeURIComponent).join('/')

/** Strips characters that Nextcloud rejects or that would change the target folder. */
export function safeFileName(name: string): string {
  const clean = name
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, '_')
    .replace(/^\.+/, '_')
    .trim()
  return clean.slice(0, 200) || 'file'
}

export class FilesApi {
  constructor(
    private readonly http: OcsClient,
    private readonly userId: string,
    private readonly capabilities: Capabilities,
  ) {}

  private dav(file: string): string {
    return `${this.http.root}/remote.php/dav/files/${encodeURIComponent(this.userId)}/${encodePath(file.replace(/^\/+/, ''))}`
  }

  get allowed(): boolean {
    return this.capabilities.config('attachments', 'allowed', false)
  }

  /**
   * Uploads into the user's own files and posts the file to the conversation. Only members
   * of the conversation get access; no public link is created.
   */
  async upload(file: Blob, name: string, options: UploadOptions): Promise<void> {
    const fileName = safeFileName(name)
    const meta: Record<string, unknown> = {}
    if (options.caption) meta.caption = options.caption
    if (options.voiceMessage) meta.messageType = 'voice-message'
    const talkMetaData = JSON.stringify(meta)
    const { referenceId, token } = options

    if (this.capabilities.config('attachments', 'conversation-subfolders', false)) {
      // Talk 24: stage in the Draft folder, then let the server move it into the shared one.
      const { data } = await this.http.ocs<{ folder?: string }>(
        'POST',
        '/apps/spreed/api/v1' + path`/chat/${token}/attachment/folder`,
        { body: { fileNames: [fileName] } },
      )
      if (!data.folder) throw new ApiError(200, 'Server returned no attachment folder')
      const filePath = `${data.folder}/${crypto.randomUUID()}-${fileName}`
      await this.put(filePath, file, options)
      await this.http.ocs('POST', '/apps/spreed/api/v1' + path`/chat/${token}/attachment`, {
        body: { filePath, fileName, referenceId, talkMetaData },
      })
      return
    }

    const folder = this.capabilities.config('attachments', 'folder', '/Talk').replace(/\/+$/, '')
    if (folder) await this.ensureFolder(folder)
    let target = `${folder}/${fileName}`
    try {
      await this.put(target, file, options)
    } catch (error) {
      // 412: there is a file with this name already, which stays as it is.
      if ((error as { status?: number }).status !== 412) throw error
      target = `${folder}/${uniqueName(fileName)}`
      await this.put(target, file, options)
    }
    await this.shareExisting(target, token, referenceId, talkMetaData)
  }

  async shareExisting(file: string, token: string, referenceId: string, talkMetaData = '{}'): Promise<void> {
    await this.http.ocs('POST', '/apps/files_sharing/api/v1/shares', {
      body: { shareType: SHARE_TYPE_ROOM, path: file, shareWith: token, referenceId, talkMetaData },
    })
  }

  private async ensureFolder(folder: string): Promise<void> {
    const response = await this.http.raw('MKCOL', this.dav(folder))
    // 405: the folder exists already.
    if (!response.ok && response.status !== 405) {
      throw new ApiError(response.status, 'Could not create the attachment folder')
    }
  }

  private async put(target: string, file: Blob, options: UploadOptions): Promise<void> {
    if (!this.http.session.requestToken) await this.http.session.refreshToken()
    // fetch() has no upload progress, hence XMLHttpRequest.
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      const abort = () => xhr.abort()
      options.signal?.addEventListener('abort', abort, { once: true })
      xhr.open('PUT', this.dav(target))
      xhr.setRequestHeader('requesttoken', this.http.session.requestToken)
      xhr.setRequestHeader('If-None-Match', '*')
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) options.onProgress?.(event.loaded / event.total)
      }
      xhr.onload = () =>
        xhr.status >= 200 && xhr.status < 300
          ? resolve()
          : reject(new ApiError(xhr.status, uploadErrorCode(xhr.status)))
      xhr.onerror = () => reject(new NetworkError(null))
      xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'))
      xhr.onloadend = () => options.signal?.removeEventListener('abort', abort)
      xhr.send(file)
    })
  }

  async list(folder: string): Promise<FileEntry[]> {
    const response = await this.http.raw('PROPFIND', this.dav(folder))
    if (!response.ok) throw new ApiError(response.status, 'Could not list files')
    return parseDavListing(await response.text(), this.dav('')).filter(
      (entry) => entry.path !== folder.replace(/^\/|\/$/g, ''),
    )
  }
}

export function uploadErrorCode(status: number): string {
  if (status === 507) return 'quota'
  if (status === 413) return 'too-large'
  return status === 403 ? 'forbidden' : 'failed'
}

function uniqueName(name: string): string {
  const dot = name.lastIndexOf('.')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  return dot > 0 ? `${name.slice(0, dot)} ${stamp}${name.slice(dot)}` : `${name} ${stamp}`
}

export function parseDavListing(xml: string, base: string): FileEntry[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const root = decodeURIComponent(base).replace(/\/+$/, '')
  return [...doc.getElementsByTagNameNS('DAV:', 'response')].flatMap((node) => {
    const text = (tag: string) => node.getElementsByTagNameNS('DAV:', tag)[0]?.textContent ?? ''
    const href = decodeURIComponent(text('href'))
    if (!href.startsWith(root)) return []
    const file = href.slice(root.length).replace(/^\/|\/$/g, '')
    return [
      {
        path: file,
        name: file.split('/').pop() ?? '',
        directory: node.getElementsByTagNameNS('DAV:', 'collection').length > 0,
        size: Number(text('getcontentlength')) || 0,
        mime: text('getcontenttype'),
      },
    ]
  })
}
