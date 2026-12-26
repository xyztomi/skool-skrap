import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export function generateVideo(name = 'fixture.mp4', options: string[] = []) {
  const directory = mkdtempSync(join(tmpdir(), 'media-fixture-'))
  try {
    const file = join(directory, name)
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=3', ...options, file])
    return readFileSync(file)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

export async function serveMedia(assets: Map<string, Buffer>, name: string) {
  const server = createServer((request, response) => {
    const path = request.url?.split('?')[0].slice(1) ?? ''
    const data = assets.get(path)
    const type = path.endsWith('.mpd') ? 'application/dash+xml' : 'video/mp4'
    response.writeHead(data ? 200 : 404, { 'Content-Type': type, 'Content-Length': data?.length ?? 0 })
    response.end(data)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing loopback port')
  return { server, url: `http://127.0.0.1:${address.port}/${name}` }
}
