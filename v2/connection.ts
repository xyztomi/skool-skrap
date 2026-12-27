import { readdirSync, unlinkSync } from 'node:fs'
import { connect } from 'node:net'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { directory } from './firefoxHost'
import type { openLibrary } from './library'
import type { Target } from './target'

async function probe(name: string) {
  const socket = connect(join(directory, name))
  socket.on('error', (error: NodeJS.ErrnoException) => {
    socket.destroy()
    if (error.code === 'ECONNREFUSED') {
      // A killed host leaves its unique socket behind.
      try {
        unlinkSync(join(directory, name))
      } catch {}
    }
  })
  socket.setTimeout(1000, () => socket.destroy())
  const lines = createInterface({ input: socket })
  socket.once('close', () => lines.close())
  const replies = lines[Symbol.asyncIterator]()
  try {
    const { value } = await replies.next()
    if (typeof value === 'string' && /^[a-f0-9]{64}:[a-f0-9-]{36}$/.test(value)) {
      socket.setTimeout(0)
      const [installation, nonce] = value.split(':')
      return { socket, installation, nonce, replies }
    }
  } catch {
    // Firefox can exit during the handshake.
  }
  socket.destroy()
}

async function peers() {
  const names = readdirSync(directory).filter(name => /^fx-[a-f0-9]{12}$/.test(name))
  const results = await Promise.all(names.map(probe))
  return results.filter(peer => peer !== undefined)
}

export type Status = 'checking' | 'signin' | 'disconnected' | 'permission' | 'failed'

export function firefox(library: ReturnType<typeof openLibrary>, profile: string) {
  const binding = () => library.connection(profile)
  async function installations() {
    const available = await peers()
    for (const peer of available) peer.socket.destroy()
    return available.map(peer => peer.installation)
  }

  async function check(target: Target, signal: AbortSignal, report: (s: Status) => void) {
    const grant = binding()
    if (!grant) return false
    let url = 'https://www.skool.com/' + target.community + '/classroom'
    if (target.course) url += '/' + target.course
    if (target.lesson) url += '?md=' + target.lesson
    while (!signal.aborted && binding()?.grantId === grant.grantId) {
      const available = await peers()
      const matches = available.filter(peer => peer.installation === grant.installation)
      const peer = matches.length === 1 ? matches[0] : undefined
      for (const other of available) if (other !== peer) other.socket.destroy()
      if (!peer) report('disconnected')
      else {
        const close = () => peer.socket.destroy()
        if (signal.aborted) {
          close()
          return false
        }
        signal.addEventListener('abort', close)
        try {
          report('checking')
          peer.socket.write(JSON.stringify({ profile, grantId: grant.grantId, url, nonce: peer.nonce }) + '\n')
          for await (const reply of peer.replies) {
            if (signal.aborted || binding()?.grantId !== grant.grantId) return false
            if (reply === 'ready') return true
            if (reply === 'signin' || reply === 'permission') report(reply)
            else if (reply === 'failed') {
              report(reply)
              return false
            }
          }
        } catch {
          report('disconnected')
        } finally {
          signal.removeEventListener('abort', close)
          close()
        }
      }
      await delay(750, undefined, { signal }).catch(() => {})
    }
    return false
  }
  return {
    bound: () => !!binding(),
    async connected() {
      const grant = binding()
      return !!grant && (await installations()).filter(id => id === grant.installation).length === 1
    },
    installations,
    authorize: (id: string) => library.authorize(profile, id),
    disconnect: () => library.disconnect(profile),
    check
  }
}
export type Connection = ReturnType<typeof firefox>
