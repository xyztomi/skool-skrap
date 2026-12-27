import type { Target } from './target'
import { promptTarget } from './promptTarget'
import { registerHost } from './firefoxHost'
import type { Connection, Status } from './connection'

async function profiles(profile: string, connection: Connection) {
  const { select, isCancel } = await import('@clack/prompts')
  const action = await select({
    message: `Active profile: ${profile}`,
    options: ['Back', connection.bound() ? 'Disconnect Firefox' : 'Set up Firefox'].map(value => ({
      value,
      label: value
    }))
  })
  if (action === 'Disconnect Firefox') return connection.disconnect()
  if (action !== 'Set up Firefox') return
  try {
    registerHost()
  } catch {
    console.log('Firefox setup failed. Check native host installation instructions in README.md.')
    return
  }
  while (true) {
    const ids = await connection.installations()
    const id = await select({
      message: `Install the signed XPI via about:addons → Install Add-on From File. Refresh and match its popup ID to authorize ${profile}.`,
      options: [
        { label: 'Refresh', value: 'refresh' },
        ...ids.map(value => ({ label: 'Authorize ' + value.slice(0, 12), value })),
        { label: 'Back', value: 'back' }
      ]
    })
    if (isCancel(id) || id === 'back') return
    if (id === 'refresh') continue
    connection.authorize(id)
    if (!connection.bound()) console.log('Disconnect this Firefox installation from its other profile first.')
    return
  }
}

const messages = {
  checking: 'Checking Firefox…',
  signin: 'Firefox needs sign-in. Complete sign-in in the Firefox tab.',
  disconnected: 'Firefox disconnected. Open the authorized Firefox profile.',
  permission: 'Allow the companion to access www.skool.com in Firefox.',
  failed: 'Check classroom access in Firefox, then retry.'
}

async function check(connection: Connection, target: Target) {
  const controller = new AbortController()
  const { stdin } = process
  const raw = stdin.isRaw
  const cancel = () => controller.abort()
  stdin.setRawMode(true)
  stdin.once('data', cancel)
  stdin.resume()
  let last: Status | undefined
  try {
    console.log('Press any key to go back and keep the link.')
    return await connection.check(target, controller.signal, status => {
      if (last !== status) console.log(messages[status])
      last = status
    })
  } finally {
    stdin.off('data', cancel)
    stdin.pause()
    stdin.setRawMode(raw)
  }
}

async function downloadFromUrl(connection: Connection, pending?: Target) {
  const { select } = await import('@clack/prompts')
  while (true) {
    if (pending) {
      const scope = pending.lesson ? 'Lesson' : pending.course ? 'Course' : 'Classroom'
      const authorized = connection.bound()
      const paused = authorized && !(await check(connection, pending))
      const hint = authorized ? 'Firefox connected.' : 'Set up Firefox in Profiles.'
      const next = await select({
        message: paused
          ? 'Link kept. Choose Download from URL to retry.'
          : `${scope} ready for discovery. ${hint} Link kept until exit.`,
        options: [
          { label: 'Back', value: 'back' },
          { label: 'Replace URL', value: 'replace' },
          { label: 'Discard URL', value: 'discard' }
        ]
      })
      if (next === 'discard') return
      if (next !== 'replace') return pending
    }
    const target = await promptTarget()
    if (target) pending = target
    else if (!pending) return
  }
}

export async function runMenu(profile: string, pages: number, connection: Connection) {
  const { select, isCancel, outro } = await import('@clack/prompts')
  const screens = {
    'My Library': pages
      ? `Saved pages: ${pages}. Browsing is coming soon.`
      : 'Library is empty. Start with Download from URL.',
    'Resume Downloads': 'No downloads to resume.',
    Profiles: '',
    Settings: 'Best available quality. Custom settings are coming soon.'
  }
  let pending: Target | undefined
  while (true) {
    const action = await select({
      message: `Skool Skrap · ${profile} · Firefox ${(await connection.connected()) ? 'connected' : 'disconnected'}`,
      options: ['Download from URL', ...Object.keys(screens), 'Exit'].map(label => ({ label, value: label }))
    })
    if (isCancel(action) || action === 'Exit') break
    if (action === 'Download from URL') {
      pending = await downloadFromUrl(connection, pending)
    } else if (action === 'Profiles') {
      await profiles(profile, connection)
    } else {
      await select({
        message: screens[action as keyof typeof screens],
        options: [{ label: 'Back', value: 'back' }]
      })
    }
  }
  outro('Goodbye')
}
