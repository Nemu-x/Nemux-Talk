/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
document.addEventListener('DOMContentLoaded', () => {
  const root = document.getElementById('nemux-talk-admin')
  if (!root) return
  const form = root.querySelector('form')
  const status = root.querySelector('[role=status]')
  const image = root.querySelector('img')
  const file = root.querySelector('input[type=file]')

  async function request(method, path, body) {
    const response = await fetch(OC.generateUrl(`/apps/nemux_talk/admin/${path}`), {
      method,
      headers: { requesttoken: OC.requestToken },
      body,
    })
    const result = await response.json().catch(() => ({}))
    status.textContent = response.ok ? root.dataset.saved : `${root.dataset.failed} ${result.field ?? response.status}`
    if (response.ok && result.url) image.src = result.url
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    void request('POST', 'branding', new FormData(form))
  })
  file.addEventListener('change', async () => {
    if (!file.files[0]) return
    const body = new FormData()
    body.append('logo', file.files[0])
    await request('POST', 'logo', body)
    file.value = ''
  })
  root.querySelector('[data-reset]').addEventListener('click', () => request('DELETE', 'logo'))
})
