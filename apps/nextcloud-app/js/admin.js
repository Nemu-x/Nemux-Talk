/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
document.addEventListener('DOMContentLoaded', () => {
  const root = document.getElementById('nemux-talk-admin')
  if (!root) return
  const texts = JSON.parse(root.dataset.texts)
  const status = root.querySelector('[role=status]')
  const form = root.querySelector('form')
  const report = {}
  const say = (text) => (status.textContent = text)

  async function request(method, path, body) {
    const json = body && !(body instanceof FormData)
    const response = await fetch(OC.generateUrl(`/apps/nemux_talk/admin/${path}`), {
      method,
      headers: { requesttoken: OC.requestToken, ...(json ? { 'Content-Type': 'application/json' } : {}) },
      body: json ? JSON.stringify(body) : body,
    })
    const result = await response.json().catch(() => ({}))
    if (response.ok) return result
    throw new Error(result.field ? `${texts.invalid} ${result.field}` : `${texts.failed} (${response.status})`)
  }
  /** Runs an action, and tells when it fails. */
  const run = (action) => () => action().catch((error) => say(error.message || texts.failed))

  // --- overview and notifications

  function show(name, values) {
    report[name] = values
    const list = root.querySelector(`[data-report=${name}]`)
    list.replaceChildren(
      ...Object.entries(values).flatMap(([key, value]) => {
        const [term, text] = [document.createElement('dt'), document.createElement('dd')]
        term.textContent = texts[key] ?? key
        if (typeof value === 'boolean') {
          const ok = name === 'checks' || name === 'connections'
          text.textContent = ok ? (value ? texts.ok : texts.problem) : value ? texts.yes : texts.no
          if (ok) text.dataset.state = value ? 'ok' : 'problem'
        } else if (key.endsWith('_at')) {
          text.textContent = value ? new Date(value * 1000).toLocaleString() : texts.never
        } else {
          text.textContent = value === null ? texts.none : (texts[value] ?? String(value))
          if (key === 'overdue' && value > 0) text.dataset.state = 'problem'
        }
        return [term, text]
      }),
    )
  }
  async function refresh() {
    const { versions, checks, push } = await request('GET', 'status')
    delete push.now
    show('versions', versions)
    show('checks', checks)
    show('push', push)
  }

  // --- connections, with the public API of Talk and this browser

  async function talk(path) {
    const url = `${OC.getRootPath()}/ocs/v2.php/apps/spreed/api/v3/signaling/${path}`
    const response = await fetch(url, {
      headers: { 'OCS-APIRequest': 'true', Accept: 'application/json', requesttoken: OC.requestToken },
    })
    return response.ok ? (await response.json()).ocs.data : null
  }
  /** Whether the server gives this browser an address of the wanted type. */
  function reaches(iceServers, type) {
    return new Promise((resolve) => {
      const connection = new RTCPeerConnection({
        iceServers,
        iceTransportPolicy: type === 'relay' ? 'relay' : 'all',
      })
      const finish = (result) => {
        clearTimeout(timer)
        connection.close()
        resolve(result)
      }
      const timer = setTimeout(() => finish(false), 10_000)
      connection.onicecandidate = ({ candidate }) => {
        if (candidate?.type === type) finish(true)
      }
      connection.createDataChannel('check')
      connection
        .createOffer()
        .then((offer) => connection.setLocalDescription(offer))
        .catch(() => finish(false))
    })
  }
  async function checkConnections() {
    say(texts.running)
    const settings = await talk('settings')
    if (!settings) throw new Error(`Talk: ${texts.noAnswer}`)
    const external = settings.signalingMode !== 'internal'
    const welcome = external ? await talk('welcome/0') : null
    const [stun, turn] = await Promise.all([
      settings.stunservers?.length ? reaches(settings.stunservers, 'srflx') : null,
      settings.turnservers?.length ? reaches(settings.turnservers, 'relay') : null,
    ])
    show('connections', {
      signaling: external ? 'external' : 'internal',
      ...(external ? { hpb: Boolean(welcome?.version) } : {}),
      stun,
      turn,
    })
    say('')
  }

  // --- branding

  /** The same rule as in the app: white as long as its contrast is 4.2:1. */
  function readableOn(color) {
    const [r, g, b] = [1, 3, 5].map((index) => {
      const value = parseInt(color.slice(index, index + 2), 16) / 255
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2 ? '#000000' : '#ffffff'
  }
  function preview() {
    const values = Object.fromEntries(new FormData(form))
    values.shortName ||= values.name
    for (const place of root.querySelectorAll('[data-show]')) place.textContent = values[place.dataset.show]
    root.style.setProperty('--accent', values.primaryColor)
    root.style.setProperty('--on-accent', readableOn(values.primaryColor))
    root.style.setProperty('--splash', values.backgroundColor)
  }
  function fill({ values, images }) {
    for (const [name, value] of Object.entries(values)) form.elements[name].value = value
    for (const image of root.querySelectorAll('[data-image]')) image.src = images[image.dataset.image]
    preview()
    say(texts.saved)
  }
  async function exportBranding() {
    const data = JSON.stringify(await request('GET', 'export'), null, 2)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }))
    link.download = 'nemux-talk-branding.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  const actions = {
    refresh,
    connections: checkConnections,
    export: exportBranding,
    async copy() {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2))
      say(texts.copied)
    },
    async 'push-test'() {
      const { devices, sent } = await request('POST', 'push-test')
      await refresh()
      say(devices ? `${texts.testSent} ${sent}/${devices}` : texts.testNone)
    },
    async reset() {
      if (window.confirm(texts.reset)) fill(await request('DELETE', 'branding'))
    },
  }
  for (const button of root.querySelectorAll('[data-action]'))
    button.addEventListener('click', run(actions[button.dataset.action]))
  for (const box of root.querySelectorAll('[data-feature]'))
    box.addEventListener(
      'change',
      run(async () => {
        await request('POST', 'features', { features: { [box.dataset.feature]: box.checked } })
        say(texts.saved)
      }),
    )
  for (const button of root.querySelectorAll('[data-default]'))
    button.addEventListener(
      'click',
      run(async () => fill(await request('POST', 'branding', { values: { [button.dataset.default]: '' } }))),
    )
  for (const button of root.querySelectorAll('[data-remove]'))
    button.addEventListener(
      'click',
      run(async () => fill(await request('DELETE', `images/${button.dataset.remove}`))),
    )
  for (const input of root.querySelectorAll('[data-upload]'))
    input.addEventListener(
      'change',
      run(async () => {
        if (!input.files[0]) return
        const kind = input.dataset.upload
        const body = new FormData()
        body.append(kind === 'import' ? 'file' : kind, input.files[0])
        input.value = ''
        fill(await request('POST', kind === 'import' ? 'import' : `images/${kind}`, body))
      }),
    )
  form.addEventListener('input', preview)
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    run(async () => fill(await request('POST', 'branding', { values: Object.fromEntries(new FormData(form)) })))()
  })

  preview()
  void run(refresh)()
})
