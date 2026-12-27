import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const directory = join(homedir(), '.skool-skrap')
export const addon = 'classroom@skool-skrap.local'
const registry = join(
  homedir(),
  process.platform === 'darwin'
    ? 'Library/Application Support/Mozilla/NativeMessagingHosts'
    : '.mozilla/native-messaging-hosts'
)
export const manifest = join(registry, 'skool_skrap.json')

export function registerHost() {
  if (!['darwin', 'linux'].includes(process.platform)) throw new Error('Unsupported platform')
  const host = join(directory, 'native')
  mkdirSync(host, { recursive: true, mode: 0o700 })
  chmodSync(directory, 0o700)
  for (const file of ['native', 'library', 'firefoxHost', 'target', 'profile']) {
    copyFileSync(join(__dirname, file + '.js'), join(host, file + '.js'))
  }
  const path = join(host, 'launch')
  const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'"
  writeFileSync(path, '#!/bin/sh\nexec ' + quote(process.execPath) + ' ' + quote(join(host, 'native.js')) + ' "$@"\n', {
    mode: 0o700
  })
  mkdirSync(registry, { recursive: true })
  writeFileSync(
    manifest,
    JSON.stringify({
      name: 'skool_skrap',
      description: 'Skool Skrap local connection',
      path,
      type: 'stdio',
      allowed_extensions: [addon]
    }),
    { mode: 0o600 }
  )
}
