import { createHash } from 'node:crypto'
import { MYSQL, ORIGIN, occ, shell, sql, STOCK_PUSH } from './nextcloud'

const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex').slice(0, 16)

/** Files that browsers load for the whole server or for other apps. */
const ROUTES = [
  '/index.php/apps/notifications/service-worker.js',
  '/index.php/apps/files/preview-service-worker.js',
  '/index.php/apps/theming/manifest/core',
  '/index.php/apps/theming/manifest/files',
  '/index.php/apps/theming/manifest/spreed',
  '/index.php/manifest.json',
  '/manifest.json',
  '/manifest.webmanifest',
  '/service-worker.js',
  '/sw.js',
  '/index.php/apps/spreed/',
  '/index.php/apps/files/',
  '/index.php/login',
  '/status.php',
]

/** Nextcloud writes config.php again for every update, so the values are compared and not the file. */
function systemConfig(): unknown {
  const { system } = JSON.parse(occ('config:list', 'system')) as { system: Record<string, unknown> }
  delete system.maintenance
  return system
}

/** Everything around Nemux Talk that has to be the same before and after. */
export async function snapshot(): Promise<Record<string, unknown>> {
  const routes: Record<string, string> = {}
  for (const route of ROUTES) {
    const response = await fetch(ORIGIN + route, {
      redirect: 'manual',
      // Apache may end an idle connection in the moment it is used again.
      headers: { connection: 'close' },
    })
    const type = response.headers.get('content-type') ?? ''
    // Pages hold random values; scripts and manifests have to be equal in every byte.
    const body = type.includes('html') ? 'page' : hash(Buffer.from(await response.arrayBuffer()))
    const scope = response.headers.get('service-worker-allowed')
    routes[route] = [response.status, type, scope, response.headers.get('location'), body].join(' | ')
  }
  return {
    routes,
    subscriptions: STOCK_PUSH ? sql('SELECT * FROM oc_notifications_webpush ORDER BY id') : '',
    tables: sql(
      `SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = ${MYSQL ? 'DATABASE()' : "'public'"} AND table_name NOT LIKE 'oc_nemux%' ORDER BY 1, 2`,
    ),
    settings: sql(
      "SELECT appid, configkey, configvalue FROM oc_appconfig WHERE appid IN ('notifications', 'spreed', 'theming', 'files') AND configkey NOT LIKE '%last%' ORDER BY 1, 2",
    ),
    // Nextcloud adds AppUpdatedNotifications by itself whenever any app has a new version.
    jobs: sql(
      "SELECT DISTINCT class FROM oc_jobs WHERE class NOT LIKE '%NemuxTalk%' AND class LIKE 'OCA%' AND class NOT LIKE '%AppUpdatedNotifications' ORDER BY 1",
    ),
    files: shell(
      'find . -path ./data -prune -o -path ./custom_apps/nemux_talk -prune -o -path ./config/config.php -prune -o -type f -exec md5sum {} + | sort -k2 | md5sum',
    ),
    config: systemConfig(),
    core: occ('integrity:check-core'),
  }
}
