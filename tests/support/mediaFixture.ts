import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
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

export async function serveMedia(
  assets: Map<string, Buffer>,
  name: string,
  allow?: (request: IncomingMessage) => boolean
) {
  const server = createServer((request, response) => {
    if (allow && !allow(request)) {
      response.writeHead(403).end()
      return
    }
    const path = request.url?.split('?')[0].slice(1) ?? ''
    const data = assets.get(path)
    const types: Record<string, string> = {
      mpd: 'application/dash+xml',
      m3u8: 'application/vnd.apple.mpegurl',
      ts: 'video/mp2t'
    }
    const type = types[path.split('.').pop() ?? ''] ?? 'video/mp4'
    response.writeHead(data ? 200 : 404, { 'Content-Type': type, 'Content-Length': data?.length ?? 0 })
    response.end(data)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing loopback port')
  return { server, url: `http://127.0.0.1:${address.port}/${name}` }
}

export function generateDash(dash: string) {
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=s=160x90:d=1',
    '-f',
    'lavfi',
    '-i',
    'anullsrc=d=1',
    '-f',
    'dash',
    join(dash, 'private.mpd')
  ])
  return new Map(readdirSync(dash).map(file => [file, readFileSync(join(dash, file))]))
}

export function generateHls(name = 'stream', size = '320x180') {
  const directory = mkdtempSync(join(tmpdir(), 'hls-fixture-'))
  try {
    execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        `testsrc2=s=${size}:d=3`,
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=3',
        '-c:a',
        'aac',
        '-c:v',
        'libx264',
        '-g',
        '25',
        '-f',
        'hls',
        '-hls_time',
        '1',
        `${name}.m3u8`
      ],
      { cwd: directory }
    )
    return new Map(readdirSync(directory).map(file => [file, readFileSync(join(directory, file))]))
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

export function generateHlsMaster(heights = [540, 720, 1080]) {
  const assets = new Map<string, Buffer>()
  const master = ['#EXTM3U']
  for (const height of heights) {
    const size = `${(height * 16) / 9}x${height}`
    const name = `${height}p`
    master.push(`#EXT-X-STREAM-INF:BANDWIDTH=${height * 2000},RESOLUTION=${size}`, `${name}.m3u8`)
    for (const [file, data] of generateHls(name, size)) assets.set(file, data)
  }
  assets.set('stream.m3u8', Buffer.from(`${master.join('\n')}\n`))
  return assets
}

export async function verifyOffline(server: Server, file: string) {
  await new Promise<void>(resolve => server.close(() => resolve()))
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-xerror',
    '-protocol_whitelist',
    'file',
    '-f',
    'mp4',
    '-i',
    file,
    '-map',
    '0:v:0',
    '-map',
    '0:a:0',
    '-abort_on',
    'empty_output_stream',
    '-f',
    'null',
    '-'
  ])
}
