import { generateVideo, serveMedia } from '../tests/support/mediaFixture'

async function demo() {
  const name = 'demo.mp4'
  const { url } = await serveMedia(new Map([[name, generateVideo()]]), name)
  console.log('Paste this URL into the media prompt in another terminal. Press Ctrl+C here to stop.')
  console.log(url)
}

demo().catch(() => {
  console.error('Could not start the demo. Check FFmpeg on PATH and local loopback access.')
  process.exitCode = 1
})
