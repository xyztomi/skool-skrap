const ensurePlayback = async (page, options = {}) => {
  const {
    videoSelector = 'video',
    playTriggerSelector = '[class*="ThumbnailImage"]',
    durationSeconds = 1,
    timeout = 15000
  } = options

  const triggerHandle = await page.waitForSelector(playTriggerSelector, { timeout }).catch(() => null)
  if (!triggerHandle) {
    return false
  }

  try {
    await triggerHandle.click({ delay: 50 })
  } catch (err) {
    // ignore click issues; playback attempt below will handle failures
  } finally {
    await triggerHandle.dispose()
  }

  const videoHandle = await page.waitForSelector(videoSelector, { timeout }).catch(() => null)
  if (!videoHandle) {
    return false
  }

  try {
    const played = await page.evaluate(async ({ videoSelector, durationSeconds }) => {
      const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

      const video = document.querySelector(videoSelector)
      if (!video) {
        return false
      }

      video.muted = true
      video.playsInline = true
      video.scrollIntoView({ block: 'center', inline: 'center', behavior: 'auto' })

      const tryPlay = async () => {
        try {
          const playPromise = video.play()
          if (playPromise && playPromise.then) {
            await playPromise.catch(() => null)
          }
        } catch (err) {
          return false
        }
        return !video.paused
      }

      let played = await tryPlay()

      if (!played) {
        video.click()
        await sleep(100)
        played = await tryPlay()
      }

      await sleep(durationSeconds * 1000)

      if (typeof video.pause === 'function') {
        video.pause()
      }

      return played
    }, { videoSelector, durationSeconds })

    return Boolean(played)
  } catch (err) {
    return false
  } finally {
    await videoHandle.dispose()
  }
}

module.exports = {
  ensurePlayback
}
