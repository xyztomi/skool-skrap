import { transientStatus } from '../domain/network'
import { spawn } from 'node:child_process'
import { existsSync, linkSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

export type TransferUpdate = { part: number; percent?: number; speed?: string; eta?: string }

export type TransferProgress = {
  update: (update: TransferUpdate) => void
  end?: () => void
}

function run(
  tool: string,
  args: string[],
  cwd: string,
  signal: AbortSignal,
  input?: string,
  { progress, report }: Pick<SaveOptions, 'progress' | 'report'> = {}
) {
  return new Promise<
    | 'ok'
    | 'missing-tool'
    | 'destination-error'
    | 'no-format'
    | 'network'
    | 'failed'
    | 'cancelled'
    | 'restricted'
    | 'expired'
    | 'download-auth-required'
    | 'download-denied'
  >(resolve => {
    if (signal.aborted) return resolve('cancelled')
    // A profile switch sends no terminal interrupt. Stop yt-dlp's helpers
    // too, or they can keep writing to the stage and hold its pipes open.
    // The standalone command still receives the terminal's foreground signals.
    const group = Boolean(input) && process.platform !== 'win32' && require.main !== module
    const child = spawn(tool, args, { cwd, signal, detached: group, stdio: ['pipe', 'pipe', 'pipe'] })
    let killTimer: NodeJS.Timeout | undefined
    function signalGroup(name: NodeJS.Signals) {
      if (!child.pid) return
      try {
        process.kill(-child.pid, name)
      } catch {
        // The group may already have exited with the direct child.
      }
    }
    function stopGroup() {
      signalGroup('SIGTERM')
      // A helper can outlive the direct child and keep its output pipes open.
      killTimer = setTimeout(() => signalGroup('SIGKILL'), 1500)
    }
    if (group) signal.addEventListener('abort', stopGroup, { once: true })
    if (progress || report) {
      let part = 1
      let position = 0
      let reported = false
      // Never forward raw tool output, which may include signed URLs.
      createInterface({ input: child.stdout }).on('line', line => {
        if (!line.startsWith('transfer|') || signal.aborted) return
        const [, status, percent, speed, eta, index, count] = line.split('|').map(value => value.trim())
        // Without segment sizes yt-dlp can estimate 100% during the first fragment.
        const completed = Number(index)
        const total = Number(count)
        const fragmented = Number.isSafeInteger(completed) && completed >= 0 && Number.isSafeInteger(total) && total > 0
        const measured = /^\d{1,3}(?:\.\d+)?%$/.test(percent)
        const estimate = measured ? Number(percent.slice(0, -1)) : undefined
        if (status === 'finished') position = 100
        else if (fragmented) position = Math.min(99.9, Math.round((completed * 1000) / total) / 10)
        else if (estimate !== undefined) position = Math.max(position, Math.min(99.9, estimate))
        if (report && !reported && status === 'downloading' && (fragmented || measured)) {
          const source = fragmented ? `fragments ${completed}/${total}` : 'bytes'
          const downloader = estimate === undefined ? 'unknown' : estimate + '%'
          // Clear the previous part's in-place row before printing a permanent line.
          progress?.end?.()
          report(`Progress · Part ${part} · ${source} · calculated ${position}% · downloader ${downloader}`)
          reported = true
        }
        const update: TransferUpdate = { part }
        if (position || fragmented || measured) update.percent = position
        if (/^\d+(?:\.\d+)?(?:[KMGT]i)?B\/s$/.test(speed)) update.speed = speed
        if (/^(?:\d+:)?\d\d:\d\d$/.test(eta)) update.eta = eta
        if (update.percent !== undefined || update.speed || update.eta) progress?.update(update)
        if (status === 'finished') {
          part++
          position = 0
          reported = false
        }
      })
    } else child.stdout.resume()
    let diagnostic = ''
    let failed = false
    child.on('error', () => {
      failed = true
    })
    child.stdin.on('error', () => {
      failed = true
    })
    child.stderr.setEncoding('utf8').on('data', chunk => {
      diagnostic = (diagnostic + chunk).slice(-4096)
    })
    // Wait for the process to close even on abort, before removing its work directory.
    child.on('close', (code, killedBy) => {
      if (group) {
        signal.removeEventListener('abort', stopGroup)
        clearTimeout(killTimer)
        if (signal.aborted) {
          // Also stop helpers that closed their pipes before exiting.
          signalGroup('SIGKILL')
          if (killedBy === 'SIGTERM' || killedBy === 'SIGKILL') report?.('Transfer interrupted')
        }
      }
      if (signal.aborted) return resolve('cancelled')
      if (!child.pid) return resolve('missing-tool')
      if (!failed && code === 0) return resolve('ok')
      if (input) {
        if (/\bDRM\b/i.test(diagnostic)) return resolve('restricted')
        if (/HTTP Error 410\b|\b(?:URL|token|signature|request) (?:has )?expired\b/i.test(diagnostic))
          return resolve('expired')
        if (/HTTP Error 401\b/i.test(diagnostic)) return resolve('download-auth-required')
        if (/HTTP Error 403\b/i.test(diagnostic)) return resolve('download-denied')
        if (/Requested format is not available/i.test(diagnostic)) return resolve('no-format')
      }
      if (/No space left on device|Disk quota exceeded|Read-only file system|Permission denied/i.test(diagnostic))
        return resolve('destination-error')
      if (input && transientNetworkError(diagnostic)) return resolve('network')
      resolve('failed')
    })
    child.stdin.end(input)
  })
}

function transientNetworkError(diagnostic: string) {
  const status = /HTTP Error (\d{3})\b/i.exec(diagnostic)?.[1]
  if (status) return transientStatus(Number(status))
  return (
    /\btimed out\b|Connection (?:reset|refused|aborted)|Remote end closed connection/i.test(diagnostic) ||
    /Network is unreachable|Temporary failure in name resolution|IncompleteRead/i.test(diagnostic)
  )
}

async function prepareVideo(stage: string, signal: AbortSignal, maxHeight?: number) {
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
  // A manifest can understate the height. Flag any oversized frame during the offline decode.
  const check =
    maxHeight === undefined
      ? []
      : [
          '-vf',
          `metadata=add:key=oversize:value=1:enable='gt(h,${maxHeight})',metadata=print:key=oversize:file=oversize`
        ]
  result = await ffmpeg([
    '-xerror',
    '-i',
    'ready.mp4',
    ...tracks,
    ...check,
    '-abort_on',
    'empty_output_stream',
    '-f',
    'null',
    '-'
  ])
  if (result === 'ok' && maxHeight !== undefined && statSync(join(stage, 'oversize')).size) return 'no-format'
  return result
}

function transfer(
  stage: string,
  source: string,
  signal: AbortSignal,
  { publicSkoolReferrer, maxHeight, progress, report }: SaveOptions
) {
  // Apply the ceiling to video only. Separate audio has no height.
  const limit = maxHeight === undefined ? '' : `[height<=${maxHeight}]`
  // Disable URL handoffs by pointing yt-dlp at a staging directory without media tools.
  const args = [
    '--ignore-config',
    '--newline',
    '--progress-template',
    'transfer|%(progress.status)s|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s|%(progress.fragment_index)s|%(progress.fragment_count)s',
    ...(publicSkoolReferrer ? ['--config-locations', 'referrer.conf'] : []),
    '--no-playlist',
    '--playlist-items',
    '1',
    '--downloader',
    'native',
    // The batch owns visible retries and refreshes the lesson source each time.
    '--retries',
    '0',
    '--fragment-retries',
    '0',
    '--extractor-retries',
    '0',
    '--file-access-retries',
    '0',
    '--abort-on-unavailable-fragments',
    '--ffmpeg-location',
    '.',
    '--fixup',
    'never',
    '--match-filters',
    '!is_live',
    '--format-sort-force',
    '-S',
    'height',
    '-f',
    `(bv*${limit}+ba/b${limit})[protocol~="^(https?|m3u8(_native)?|http_dash_segments)$"]`,
    '-o',
    'source.%(ext)s',
    '--batch-file',
    '-'
  ]
  return run('yt-dlp', args, stage, signal, source + '\n', { progress, report })
}

function videoUrl(source: string) {
  const url = URL.parse(source)
  if (url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url
}

async function missingTool(signal: AbortSignal) {
  if ((await run('yt-dlp', ['--ignore-config', '--version'], process.cwd(), signal)) !== 'ok')
    return 'Install yt-dlp and check PATH.'
  if ((await run('ffmpeg', ['-version'], process.cwd(), signal)) !== 'ok') return 'Install FFmpeg and check PATH.'
}

export async function preflightTools(signal: AbortSignal): Promise<'missing-tool' | undefined> {
  if (await missingTool(signal)) return 'missing-tool'
}

async function main() {
  const directory = process.argv[2]
  if (!directory || process.argv.length !== 3) return 'Usage: npm run media -- <folder>'
  const { signal } = new AbortController()
  const error = await missingTool(signal)
  if (error) return error
  const target = join(directory, 'video.mp4')
  if (existsSync(target)) return 'video.mp4 already exists. Choose another folder.'

  if (process.stdin.isTTY) console.error('Enter one permitted video URL (hidden) and press Enter.')
  const lines = createInterface({ input: process.stdin, terminal: !!process.stdin.isTTY })
  const { value: source } = await lines[Symbol.asyncIterator]().next()
  lines.close()
  if (!source || !videoUrl(source)) return 'Provide an HTTP or HTTPS video URL without credentials.'
  const result = await saveWithTools(directory, source, signal, { warn: console.error })
  if (result === 'saved') return
  if (result === 'destination-error') return 'Choose a writable folder that supports hard links.'
  if (result === 'processing-failed') return 'FFmpeg could not process or decode the video.'
  if (result === 'download-denied') return 'The provider denied this download. Ask the owner for a downloadable copy.'
  if (result === 'download-auth-required') return 'This download requires separate authorization from the provider.'
  return 'Transfer failed. Check the source and try again.'
}

type SaveOptions = {
  progress?: TransferProgress
  publicSkoolReferrer?: boolean
  report?: (stage: string) => void
  warn?: (message: string) => void
  maxHeight?: number
}

// The caller owns this empty staging directory and cleans it on failure.
export function probePublication(stage: string) {
  const probe = join(stage, 'probe')
  const linked = join(stage, 'linked')
  writeFileSync(probe, '')
  linkSync(probe, linked)
  rmSync(linked)
  rmSync(probe)
}

export async function saveVideo(directory: string, source: string, signal: AbortSignal, options?: SaveOptions) {
  if (await preflightTools(signal)) return signal.aborted ? 'cancelled' : 'missing-tool'
  return saveWithTools(directory, source, signal, options)
}

async function saveWithTools(directory: string, source: string, signal: AbortSignal, options: SaveOptions = {}) {
  const { publicSkoolReferrer, report, warn, maxHeight, progress } = options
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
    probePublication(stage)

    // Keep even the public origin out of argv. The signed source still travels only on stdin.
    const config = join(stage, 'referrer.conf')
    if (publicSkoolReferrer) writeFileSync(config, '--referer https://www.skool.com/\n', { flag: 'wx', mode: 0o600 })
    report?.('Media transfer')
    let result: Awaited<ReturnType<typeof transfer>> | undefined
    try {
      result = await transfer(stage, url.href, signal, options)
    } finally {
      progress?.end?.()
    }
    if (publicSkoolReferrer) rmSync(config)
    if (result !== 'ok') return result === 'failed' ? 'transfer-failed' : result
    report?.('Video verification')
    const prepared = await prepareVideo(stage, signal, maxHeight)
    if (signal.aborted) return 'cancelled'
    if (prepared !== 'ok') return prepared === 'failed' ? 'processing-failed' : prepared
    // Publish atomically even if another process created the target during transfer.
    linkSync(join(stage, 'ready.mp4'), target)
    return 'saved'
  } catch {
    return 'destination-error'
  } finally {
    try {
      rmSync(stage, { recursive: true, force: true })
    } catch {
      // A cleanup failure must not replace the publication or recovery result.
      warn?.('Could not remove temporary files. Check the destination for a hidden .media- folder.')
    }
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
