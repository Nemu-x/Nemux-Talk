/**
 * Small key/value store shared by page and service worker. It holds preferences and push
 * diagnostics only: no messages, names, tokens, endpoints or keys.
 */
export interface PushPreferences {
  /** Show the text of a message in system notifications. */
  preview: boolean
  /** Incoming and missed calls. */
  calls: boolean
  sound: boolean
  /** Show one notification per conversation instead of one per message. */
  group: boolean
  /** A button that marks a conversation as read, also on a locked screen. Only for people who want it. */
  markRead: boolean
  locale: string
  appName: string
  /** Path of the app icon on this server. */
  icon: string
  /** Prefix of OCS URLs, because the worker has no page to read it from. */
  nextcloudRoot: string
  /** Who turned notifications on. The worker renews a subscription for nobody else. */
  owner: string
}

export interface PushDiagnostics {
  lastPushAt: number | null
  /** The server has stored the subscription. */
  registeredAt: number | null
  /** The token came back, so pushes reach this browser. */
  activatedAt: number | null
  testedAt: number | null
  testId: string | null
  lastError: string | null
}

export const defaultPreferences: PushPreferences = {
  preview: true,
  calls: true,
  sound: true,
  group: true,
  markRead: false,
  locale: 'en',
  appName: 'Nemux Talk',
  icon: '',
  nextcloudRoot: '',
  owner: '',
}

export const defaultDiagnostics: PushDiagnostics = {
  lastPushAt: null,
  registeredAt: null,
  activatedAt: null,
  testedAt: null,
  testId: null,
  lastError: null,
}

const DB = 'nemux-talk'
const STORE = 'settings'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = action(db.transaction(STORE, mode).objectStore(STORE))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

async function load<T extends object>(name: string, fallback: T): Promise<T> {
  const value = await run('readonly', (store) => store.get(name)).catch(() => null)
  return { ...fallback, ...(value as Partial<T> | null) }
}

export const loadPreferences = () => load('preferences', defaultPreferences)
export const loadDiagnostics = () => load('diagnostics', defaultDiagnostics)

/** Reads and writes in one transaction, because the page and the worker write at the same time. */
async function merge(name: string, patch: object): Promise<void> {
  const db = await open()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite')
      const store = transaction.objectStore(STORE)
      const current = store.get(name)
      current.onsuccess = () => store.put({ ...(current.result as object | undefined), ...patch }, name)
      transaction.oncomplete = () => resolve()
      transaction.onerror = transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    db.close()
  }
}

export const savePreferences = (patch: Partial<PushPreferences>) => merge('preferences', patch)
export const saveDiagnostics = (patch: Partial<PushDiagnostics>) => merge('diagnostics', patch)

const REMEMBERED = 50

/** True for the first push with this id. A repeated delivery must not notify twice. */
export async function isNew(id: string): Promise<boolean> {
  const { ids } = await load<{ ids: string[] }>('received', { ids: [] })
  if (ids.includes(id)) return false
  await run('readwrite', (store) => store.put({ ids: [...ids, id].slice(-REMEMBERED) }, 'received'))
  return true
}

export function clearStorage(): Promise<void> {
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(DB)
    request.onsuccess = request.onerror = request.onblocked = () => resolve()
  })
}
