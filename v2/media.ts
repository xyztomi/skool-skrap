import { spawnSync } from 'node:child_process'
import { existsSync, linkSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

function run(tool: string, args: string[], cwd: string, input?: string) {
  const result = spawnSync(tool, args, { cwd, input, stdio: ['pipe', 'ignore', 'ignore'] })
  return result.status === 0
}

function prepareVideo(stage: string) {
  const files = readdirSync(stage)
  if (files.length !== 1) return false

  const tracks = ['-map', '0:V:0', '-map', '0:a:0?']
  const input = ['-xerror', '-protocol_whitelist', 'file', '-i', files[0], ...tracks]
  // Preserve the original streams when the MP4 container supports them.
  if (!run('ffmpeg', [...input, '-c', 'copy', 'ready.mp4'], stage)
    && !run('ffmpeg', [...input, '-y', '-c:v', 'libx264', '-crf', '17', '-c:a', 'aac', 'ready.mp4'], stage)) {
    return false
  }
  return run('ffmpeg', ['-xerror', '-i', 'ready.mp4', ...tracks,
    '-abort_on', 'empty_output_stream', '-f', 'null', '-'], stage)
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

  let stage
  try {
    stage = mkdtempSync(join(directory, '.media-'))
  } catch {
    return 'Choose an existing writable folder.'
  }
  try {
    if (!run('yt-dlp', [
      '--ignore-config', '--no-playlist', '--playlist-items', '1',
      '--downloader', 'native', '--abort-on-unavailable-fragments',
      '-f', 'bv*+ba/b', '--merge-output-format', 'mkv',
      '-o', 'source.%(ext)s', '--batch-file', '-'
    ], stage, url.href + '\n')) return 'Transfer failed. Check the source and try again.'

    if (!prepareVideo(stage)) return 'FFmpeg could not process or decode the video.'
    // Publish atomically even if another process created the target during transfer.
    linkSync(join(stage, 'ready.mp4'), target)
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

main().catch(() => 'Could not save video.mp4.').then(error => {
  if (error) {
    console.error(error)
    process.exitCode = 1
  } else {
    console.log('Saved video.mp4')
  }
})
