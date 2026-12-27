const SKOOL_ORIGINS = ['https://www.skool.com/*']
let port
let active
const seen = new Set()

// Runs only in the task's top frame. Never return the document or credentials.
function accessState(url) {
  if (location.href !== url) return 'failed'
  const fields = Array.from(document.querySelectorAll('input[type=password]'))
  const visible = field =>
    field.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && field.getClientRects().length > 0
  return fields.some(visible) ? 'signin' : 'ready'
}

function finish(task) {
  if (active !== task) return
  active = undefined
  if (task.tab !== undefined) browser.tabs.remove(task.tab).catch(() => {})
}

function reply(task, type) {
  if (active !== task) return
  const { profile, request, tab } = task
  port.postMessage({ profile, request, tab, type })
  if (type === 'ready' || type === 'failed') finish(task)
}

async function inspect(task) {
  if (active !== task) return
  try {
    const tab = await browser.tabs.get(task.tab)
    if (active !== task) return
    if (tab.status === 'complete' && tab.url !== 'about:blank') {
      const current = new URL(tab.url)
      if (current.origin !== 'https://www.skool.com') return reply(task, 'failed')
      const login = /^\/(login|signup)\/?$/.test(current.pathname)
      if (task.signingIn && !login && tab.url !== task.url) {
        task.signingIn = false
        await browser.tabs.update(task.tab, { url: task.url })
      } else {
        const state = login
          ? 'signin'
          : (
              await browser.scripting.executeScript({
                target: { tabId: task.tab },
                func: accessState,
                args: [task.url]
              })
            )[0]?.result
        if (active !== task) return
        if (state !== 'signin') return reply(task, state === 'ready' ? 'ready' : 'failed')
        if (!task.signingIn) {
          task.signingIn = true
          reply(task, 'signin')
          await browser.tabs.update(task.tab, { active: true })
        }
      }
    }
    if (!task.signingIn && ++task.waits > 60) return reply(task, 'failed')
    setTimeout(() => inspect(task), 500)
  } catch {
    reply(task, 'failed')
  }
}

async function command(source, message) {
  if (port !== source || !message) return
  const { type, request, profile, url } = message
  if (type === 'cancel' && active && request === active.request) return finish(active)
  if (
    active ||
    type !== 'check' ||
    typeof request !== 'string' ||
    !/^[a-f0-9-]{36}$/.test(request) ||
    seen.has(request) ||
    typeof profile !== 'string' ||
    !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(profile) ||
    typeof url !== 'string' ||
    !/^https:\/\/www\.skool\.com\/[\w-]{1,128}\/classroom(?:\/[\w-]{1,128}(?:\?md=[\w-]{1,128})?)?$/.test(url)
  )
    return
  seen.add(request)
  const task = { profile, request, url, waits: 0 }
  active = task
  await openTarget(task)
}

async function openTarget(task) {
  if (active !== task) return
  try {
    const allowed = await browser.permissions.contains({ origins: SKOOL_ORIGINS })
    if (active !== task) return
    if (!allowed) {
      if (!task.waiting) reply(task, 'permission')
      task.waiting = true
      setTimeout(() => openTarget(task), 1000)
      return
    }
    const tab = await browser.tabs.create({ url: task.url, active: false })
    if (active !== task) return browser.tabs.remove(tab.id).catch(() => {})
    task.tab = tab.id
    reply(task, 'opened')
    await inspect(task)
  } catch {
    reply(task, 'failed')
  }
}

async function connect() {
  if (port) return
  const source = browser.runtime.connectNative('skool_skrap')
  port = source
  source.onDisconnect.addListener(() => {
    if (source !== port) return
    if (active) finish(active)
    port = undefined
  })
  source.onMessage.addListener(message => command(source, message))
  const stored = await browser.storage.local.get('installation')
  const installation =
    stored.installation ??
    Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('')
  if (!stored.installation) await browser.storage.local.set({ installation })
  if (port === source) source.postMessage({ installation })
}

browser.runtime.onStartup.addListener(connect)
browser.alarms.onAlarm.addListener(connect)
browser.alarms.create('reconnect', { periodInMinutes: 1 })
connect()
