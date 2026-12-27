import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const HOST_DIRECTORY = join(homedir(), '.skool-skrap')
export const ADDON_ID = 'classroom@skool-skrap.local'
const REGISTRY = join(
  homedir(),
  process.platform === 'darwin'
    ? 'Library/Application Support/Mozilla/NativeMessagingHosts'
    : '.mozilla/native-messaging-hosts'
)
export const HOST_MANIFEST = join(REGISTRY, 'skool_skrap.json')

export function registerHost() {
  if (!['darwin', 'linux'].includes(process.platform)) throw new Error('Unsupported platform')
  const host = join(HOST_DIRECTORY, 'native')
  mkdirSync(host, { recursive: true, mode: 0o700 })
  chmodSync(HOST_DIRECTORY, 0o700)
  for (const file of ['native', 'library', 'firefoxHost', 'target', 'profile']) {
    copyFileSync(join(__dirname, file + '.js'), join(host, file + '.js'))
  }
  const path = join(host, 'launch')
  const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'"
  writeFileSync(path, '#!/bin/sh\nexec ' + quote(process.execPath) + ' ' + quote(join(host, 'native.js')) + ' "$@"\n', {
    mode: 0o700
  })
  mkdirSync(REGISTRY, { recursive: true })
  writeFileSync(
    HOST_MANIFEST,
    JSON.stringify({
      name: 'skool_skrap',
      description: 'Skool Skrap local connection',
      path,
      type: 'stdio',
      allowed_extensions: [ADDON_ID]
    }),
    { mode: 0o600 }
  )
}
