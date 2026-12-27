import { spawn } from 'node:child_process'
import { existsSync, linkSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

function run(tool: string, args: string[], cwd: string, signal: AbortSignal, input?: string) {
  return new Promise<
    | 'ok'
    | 'missing-tool'
    | 'failed'
    | 'cancelled'
    | 'restricted'
    | 'expired'
    | 'download-auth-required'
    | 'download-denied'
  >(resolve => {
    if (signal.aborted) return resolve('cancelled')
    const child = spawn(tool, args, { cwd, signal, stdio: ['pipe', 'ignore', 'pipe'] })
    let diagnostic = ''
    let failed = false
    child.on('error', () => {
      failed = true
    })
    child.stdin.on('error', () => {
      failed = true
    })
    child.stderr.setEncoding('utf8').on('data', chunk => {
      if (input) diagnostic = (diagnostic + chunk).slice(-4096)
    })
    // Wait for the process to close even on abort, before removing its work directory.
    child.on('close', code => {
      if (signal.aborted) return resolve('cancelled')
      if (!child.pid) return resolve('missing-tool')
      if (!failed && code === 0) return resolve('ok')
      if (/\bDRM\b/i.test(diagnostic)) return resolve('restricted')
      if (/HTTP Error 410\b|\b(?:URL|token|signature|request) (?:has )?expired\b/i.test(diagnostic))
        return resolve('expired')
      if (/HTTP Error 401\b/i.test(diagnostic)) return resolve('download-auth-required')
      if (/HTTP Error 403\b/i.test(diagnostic)) return resolve('download-denied')
      resolve('failed')
    })
    child.stdin.end(input)
  })
}

async function prepareVideo(stage: string, signal: AbortSignal) {
  const ffmpeg = (args: string[]) => run('ffmpeg', args, stage, signal)
  const files = readdirSync(stage)
  if (files.length < 1 || files.length > 2) return 'failed'

  const tracks = ['-map', '0:V:0', '-map', '0:a:0?']
  const inputs = files.flatMap(file => ['-protocol_whitelist', 'file', '-i', file])
  const splitTracks = ['-map', '0:V:0?', '-map', '1:V:0?', '-map', '0:a:0?', '-map', '1:a:0?']
  // Source tags and chapter titles can contain private links.
  const options = [
    '-xerror',
    ...inputs,
    ...(files.length === 1 ? tracks : splitTracks),
    '-map_metadata',
    '-1',
    '-map_metadata:s',
    '-1',
    '-map_chapters',
    '-1'
  ]
  // Preserve the original streams when the MP4 container supports them.
  let result = await ffmpeg([...options, '-c', 'copy', 'ready.mp4'])
  if (result === 'failed')
    result = await ffmpeg([...options, '-y', '-c:v', 'libx264', '-crf', '17', '-c:a', 'aac', 'ready.mp4'])
  if (result !== 'ok') return result
  return ffmpeg(['-xerror', '-i', 'ready.mp4', ...tracks, '-abort_on', 'empty_output_stream', '-f', 'null', '-'])
}

function transfer(stage: string, source: string, signal: AbortSignal, publicSkoolReferrer: boolean) {
  // Disable URL handoffs by pointing yt-dlp at a staging directory without media tools.
  const args = [
    '--ignore-config',
    ...(publicSkoolReferrer ? ['--config-locations', 'referrer.conf'] : []),
    '--no-playlist',
    '--playlist-items',
    '1',
    '--downloader',
    'native',
    '--abort-on-unavailable-fragments',
    '--ffmpeg-location',
    '.',
    '--fixup',
    'never',
    '--match-filters',
    '!is_live',
    '-f',
    '(bv*+ba/b)[protocol~="^(https?|m3u8(_native)?|http_dash_segments)$"]',
    '-o',
    'source.%(ext)s',
    '--batch-file',
    '-'
  ]
  return run('yt-dlp', args, stage, signal, source + '\n')
}

function videoUrl(source: string) {
  const url = URL.parse(source)
  if (url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url
}

async function main() {
  const directory = process.argv[2]
  if (!directory || process.argv.length !== 3) return 'Usage: npm run media -- <folder>'
  const { signal } = new AbortController()
  if ((await run('yt-dlp', ['--ignore-config', '--version'], process.cwd(), signal)) !== 'ok')
    return 'Install yt-dlp and check PATH.'
  if ((await run('ffmpeg', ['-version'], process.cwd(), signal)) !== 'ok') return 'Install FFmpeg and check PATH.'
  const target = join(directory, 'video.mp4')
  if (existsSync(target)) return 'video.mp4 already exists. Choose another folder.'

  if (process.stdin.isTTY) console.error('Enter one permitted video URL (hidden) and press Enter.')
  const lines = createInterface({ input: process.stdin, terminal: !!process.stdin.isTTY })
  const { value: source } = await lines[Symbol.asyncIterator]().next()
  lines.close()
  if (!source || !videoUrl(source)) return 'Provide an HTTP or HTTPS video URL without credentials.'
  const result = await saveVideo(directory, source, signal)
  if (result === 'saved') return
  if (result === 'destination-error') return 'Choose a writable folder that supports hard links.'
  if (result === 'processing-failed') return 'FFmpeg could not process or decode the video.'
  if (result === 'download-denied') return 'The provider denied this download. Ask the owner for a downloadable copy.'
  if (result === 'download-auth-required') return 'This download requires separate authorization from the provider.'
  return 'Transfer failed. Check the source and try again.'
}

export async function saveVideo(
  directory: string,
  source: string,
  signal: AbortSignal,
  { publicSkoolReferrer = false, report }: { publicSkoolReferrer?: boolean; report?: (stage: string) => void } = {}
) {
  const url = videoUrl(source)
  if (!url) return 'restricted'
  const target = join(directory, 'video.mp4')
  if (existsSync(target)) return 'destination-error'
  let stage: string
  try {
    stage = mkdtempSync(join(directory, '.media-'))
  } catch {
    return 'destination-error'
  }
  try {
    const probe = join(stage, 'probe')
    const linked = join(stage, 'linked')
    writeFileSync(probe, '')
    linkSync(probe, linked)
    rmSync(linked)
    rmSync(probe)

    // Keep even the public origin out of argv. The signed source still travels only on stdin.
    const config = join(stage, 'referrer.conf')
    if (publicSkoolReferrer) writeFileSync(config, '--referer https://www.skool.com/\n', { flag: 'wx', mode: 0o600 })
    report?.('Media transfer')
    const result = await transfer(stage, url.href, signal, publicSkoolReferrer)
    if (publicSkoolReferrer) rmSync(config)
    if (result !== 'ok') return result === 'failed' ? 'transfer-failed' : result
    report?.('Video verification')
    const prepared = await prepareVideo(stage, signal)
    if (signal.aborted) return 'cancelled'
    if (prepared !== 'ok') return prepared === 'failed' ? 'processing-failed' : prepared
    // Publish atomically even if another process created the target during transfer.
    linkSync(join(stage, 'ready.mp4'), target)
    return 'saved'
  } catch {
    return 'destination-error'
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

if (require.main === module)
  main()
    .catch(() => 'Could not save video.mp4.')
    .then(error => {
      if (error) {
        console.error(error)
        process.exitCode = 1
      } else {
        console.log('Saved video.mp4')
      }
    })
