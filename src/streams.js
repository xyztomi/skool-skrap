const { delay } = require('./utils/delay')
const { ensurePlayback } = require('./playback')

const collectStreamUrls = async (page, url, options = {}) => {
  const {
    waitSeconds = 0.5,
    playbackSelector = 'video',
    playbackTriggerSelector = '[class*="ThumbnailImage"]',
    playbackDurationSeconds = 1
  } = options

  const found = new Set()
  const handler = response => {
    try {
      const responseUrl = response.url()
      if (/stream/i.test(responseUrl) && /\.m3u8/i.test(responseUrl)) {
        found.add(responseUrl)
      }
    } catch (err) {
      // ignore parsing issues and continue listening
    }
  }

  page.on('response', handler)

  try {
    await page.goto(url, { waitUntil: 'networkidle2' })
    const played = await ensurePlayback(page, {
      videoSelector: playbackSelector,
      playTriggerSelector: playbackTriggerSelector,
      durationSeconds: playbackDurationSeconds
    })

    if (!played) {
      console.warn(`Playback could not be started automatically for ${url}`)
    }

    if (waitSeconds > 0) {
      await delay(waitSeconds)
    }
  } finally {
    page.off('response', handler)
  }

  return Array.from(found)
}

module.exports = {
  collectStreamUrls
}
