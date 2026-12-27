import { spawnSync } from 'node:child_process'
import { existsSync, linkSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

function run(tool: string, args: string[], cwd: string, input?: string) {
  const result = spawnSync(tool, args, { cwd, input, stdio: ['pipe', 'ignore', 'ignore'] })
  return result.status === 0
}

function prepareVideo(stage: string) {
  const files = readdirSync(stage)
  if (files.length < 1 || files.length > 2) return false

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
  if (
    !run('ffmpeg', [...options, '-c', 'copy', 'ready.mp4'], stage) &&
    !run('ffmpeg', [...options, '-y', '-c:v', 'libx264', '-crf', '17', '-c:a', 'aac', 'ready.mp4'], stage)
  ) {
    return false
  }
  return run(
    'ffmpeg',
    ['-xerror', '-i', 'ready.mp4', ...tracks, '-abort_on', 'empty_output_stream', '-f', 'null', '-'],
    stage
  )
}

async function main() {
  const directory = process.argv[2]
  if (!directory || process.argv.length !== 3) return 'Usage: npm run media -- <folder>'
  if (!run('yt-dlp', ['--ignore-config', '--version'], process.cwd())) return 'Install yt-dlp and check PATH.'
  if (!run('ffmpeg', ['-version'], process.cwd())) return 'Install FFmpeg and check PATH.'
  const target = join(directory, 'video.mp4')
  if (existsSync(target)) return 'video.mp4 already exists. Choose another folder.'

  if (process.stdin.isTTY) console.error('Enter one permitted video URL (hidden) and press Enter.')
  const lines = createInterface({ input: process.stdin, terminal: !!process.stdin.isTTY })
  const { value: source } = await lines[Symbol.asyncIterator]().next()
  lines.close()
  const url = source ? URL.parse(source) : null
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    return 'Provide an HTTP or HTTPS video URL without credentials.'
  }

  let stage: string
  try {
    stage = mkdtempSync(join(directory, '.media-'))
  } catch {
    return 'Choose an existing writable folder.'
  }
  try {
    const probe = join(stage, 'probe')
    const linked = join(stage, 'linked')
    try {
      writeFileSync(probe, '')
      linkSync(probe, linked)
      rmSync(linked)
      rmSync(probe)
    } catch {
      return 'Choose a writable folder that supports hard links.'
    }

    // Only this process may invoke FFmpeg, with local files. Disable URL handoffs
    // by pointing yt-dlp at the empty staging directory for its media tools.
    if (
      !run(
        'yt-dlp',
        [
          '--ignore-config',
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
        ],
        stage,
        url.href + '\n'
      )
    )
      return 'Transfer failed. Check the source and try again.'

    if (!prepareVideo(stage)) return 'FFmpeg could not process or decode the video.'
    // Publish atomically even if another process created the target during transfer.
    linkSync(join(stage, 'ready.mp4'), target)
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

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
