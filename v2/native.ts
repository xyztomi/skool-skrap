import { createServer, type Socket } from 'node:net'
import { join } from 'node:path'
import { endianness } from 'node:os'
import { randomBytes } from 'node:crypto'
import { openLibrary } from './library'
import { ADDON_ID, HOST_DIRECTORY, HOST_MANIFEST } from './firefoxHost'
import { validProfile } from './profile'
import { parseTarget } from './target'

if (process.argv[2] !== HOST_MANIFEST || process.argv[3] !== ADDON_ID) process.exit(1)
const library = openLibrary()
const little = endianness() === 'LE'
function send(message: object) {
  const data = Buffer.from(JSON.stringify(message))
  const header = Buffer.alloc(4)
  if (little) header.writeUInt32LE(data.length)
  else header.writeUInt32BE(data.length)
  process.stdout.write(Buffer.concat([header, data]))
}

let installation = ''
type Task = { socket: Socket; request: string; profile: string; grantId: string; tab?: number }
let active: Task | undefined

function authorized(task: Task) {
  const binding = library.connection(task.profile)
  return binding?.installation === installation && binding.grantId === task.grantId
}

function cancel(task: Task) {
  if (active !== task) return
  active = undefined
  send({ type: 'cancel', request: task.request })
  task.socket.destroy()
}

// Only the local user can traverse the private socket directory. Each
// connection carries at most one task. Closing it withdraws that task.
const server = createServer(socket => {
  socket.on('error', () => socket.destroy())
  const challenge = crypto.randomUUID()
  socket.write(installation + ':' + challenge + '\n')
  socket.setTimeout(5000, () => socket.destroy())
  let input = ''
  socket.on('data', chunk => {
    input += chunk
    if (input.length > 1024 || active) return socket.destroy()
    if (!input.endsWith('\n')) return
    try {
      const { profile, grantId, url, nonce } = JSON.parse(input)
      if (nonce !== challenge) return socket.destroy()
      const task = { socket, request: crypto.randomUUID(), profile, grantId }
      if (
        typeof profile !== 'string' ||
        !validProfile(profile) ||
        !authorized(task) ||
        typeof url !== 'string' ||
        !parseTarget(url)
      )
        return socket.destroy()
      active = task
      socket.setTimeout(0)
      socket.once('close', () => cancel(task))
      send({ type: 'check', profile, request: task.request, url })
    } catch {
      socket.destroy()
    }
  })
})

setInterval(() => {
  if (active && !authorized(active)) cancel(active)
}, 500)

function message(value: Record<string, unknown>) {
  if (!installation) {
    if (typeof value.installation !== 'string' || !/^[a-f0-9]{64}$/.test(value.installation)) process.exit(1)
    installation = value.installation
    server.listen(join(HOST_DIRECTORY, 'fx-' + randomBytes(6).toString('hex')), () => send({ type: 'listening' }))
    return
  }
  const task = active
  if (
    !task ||
    task.socket.destroyed ||
    !authorized(task) ||
    task.request !== value.request ||
    task.profile !== value.profile
  )
    return
  const { type, tab } = value
  if (type === 'opened' && task.tab === undefined && typeof tab === 'number' && Number.isSafeInteger(tab) && tab >= 0) {
    task.tab = tab
    return
  }
  if (tab !== task.tab) return
  if (type === 'permission' && tab !== undefined) return
  if (type !== 'permission' && type !== 'failed' && (task.tab === undefined || (type !== 'ready' && type !== 'signin')))
    return
  if (type === 'ready' || type === 'failed') active = undefined
  task.socket.write(type + '\n')
}

// Firefox frames each UTF-8 JSON message with a native-endian uint32.
let buffer = Buffer.alloc(0)
process.stdin.on('data', chunk => {
  buffer = Buffer.concat([buffer, chunk])
  while (buffer.length >= 4) {
    const size = little ? buffer.readUInt32LE() : buffer.readUInt32BE()
    if (size > 2048) process.exit(1)
    if (buffer.length < size + 4) break
    try {
      message(JSON.parse(buffer.toString('utf8', 4, size + 4)))
    } catch {
      process.exit(1)
    }
    buffer = buffer.subarray(size + 4)
  }
})
process.stdin.on('end', () => {
  server.close()
  process.exit()
})
