// puppeteer-extra is a drop-in replacement for puppeteer,
// it augments the installed puppeteer with plugin functionality.
// Any number of plugins can be added through `puppeteer.use()`
const puppeteer = require('puppeteer-extra')
const fs = require('fs/promises')

// Add stealth plugin and use defaults (all tricks to hide puppeteer usage)
const StealthPlugin = require('puppeteer-extra-plugin-stealth')
puppeteer.use(StealthPlugin())

// Add adblocker plugin to block all ads and trackers (saves bandwidth)
const AdblockerPlugin = require('puppeteer-extra-plugin-adblocker')
puppeteer.use(AdblockerPlugin({ blockTrackers: true }))

// That's it, the rest is puppeteer usage as normal 😊
const delay = seconds => new Promise(resolve => setTimeout(resolve, seconds * 1000))

const TARGET_URL = 'https://www.skool.com/rapid-tax-software-5822/classroom/5b03e5f7'

const normalizeChromeCookie = rawCookie => {
  if (!rawCookie.name || !rawCookie.value) {
    return null
  }

  const sameSiteMap = {
    strict: 'Strict',
    lax: 'Lax',
    none: 'None',
    'no_restriction': 'None'
  }

  const normalized = {
    name: rawCookie.name,
    value: rawCookie.value,
    path: rawCookie.path || '/',
    httpOnly: Boolean(rawCookie.httpOnly),
    secure: Boolean(rawCookie.secure)
  }

  if (rawCookie.domain) {
    normalized.domain = rawCookie.domain
  } else if (rawCookie.url) {
    try {
      normalized.url = new URL(rawCookie.url).toString()
    } catch (err) {
      return null
    }
  }

  const expires = rawCookie.expires ?? rawCookie.expirationDate
  const numericExpires = typeof expires === 'string' ? Number.parseFloat(expires) : expires
  if (typeof numericExpires === 'number' && Number.isFinite(numericExpires)) {
    normalized.expires = Math.trunc(numericExpires)
  }

  if (rawCookie.sameSite) {
    const mapped = sameSiteMap[String(rawCookie.sameSite).toLowerCase()]
    if (mapped) {
      normalized.sameSite = mapped
    }
  }

  return normalized
}

const mapFirefoxCookieToPuppeteer = rawCookie => {
  const rawHost = rawCookie['Host raw'] || ''

  // Firefox export keeps protocol and trailing slash; Puppeteer wants bare domains.
  const strippedHost = rawHost
    .replace(/^https?:\/\//i, '')
    .replace(/\/$/, '')
    .replace(/^\./, '')
    .trim()

  if (!rawCookie['Name raw'] || !rawCookie['Content raw'] || !strippedHost) {
    return null
  }

  const sameSiteMap = {
    lax: 'Lax',
    strict: 'Strict',
    no_restriction: 'None'
  }

  const expires = Number.parseFloat(rawCookie['Expires raw'])

  return {
    name: rawCookie['Name raw'],
    value: rawCookie['Content raw'],
    domain: strippedHost,
    path: rawCookie['Path raw'] || '/',
    httpOnly: rawCookie['HTTP only raw'] === 'true',
    secure: rawCookie['Send for raw'] === 'true' || /encrypted/i.test(rawCookie['Send for'] || ''),
    sameSite: sameSiteMap[rawCookie['SameSite raw']] || undefined,
    expires: Number.isFinite(expires) ? Math.trunc(expires) : undefined
  }
}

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
    // ignore click issues, we'll try to play directly below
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

const expandAllCourseSets = async (page, options = {}) => {
  const {
    wrapperSelector = '[data-rbd-draggable-id^="set-"]',
    toggleSelector = '[class*="SetIcon"]',
    waitTimeout = 2000,
    postClickDelaySeconds = 0.15
  } = options

  const wrappers = await page.$$(wrapperSelector)

  for (const wrapper of wrappers) {
    const hasLinkHandle = await wrapper.$('a[href]')
    const isAlreadyOpen = Boolean(hasLinkHandle)
    if (hasLinkHandle) {
      await hasLinkHandle.dispose()
    }

    if (isAlreadyOpen) {
      await wrapper.dispose()
      continue
    }

    const toggleHandle = await wrapper.$(toggleSelector)

    if (toggleHandle) {
      try {
        await toggleHandle.evaluate(el => {
          el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' })
        })
      } catch (err) {
        // ignore scrolling errors
      }

      try {
        await toggleHandle.click({ delay: 40 })
      } catch (err) {
        await toggleHandle.evaluate(el => el.click())
      }
    } else {
      try {
        await wrapper.evaluate(el => {
          el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' })
        })
      } catch (err) {
        // ignore scrolling errors
      }

      try {
        await wrapper.click({ delay: 40 })
      } catch (err) {
        await wrapper.evaluate(el => el.click())
      }
    }

    await delay(postClickDelaySeconds)

    await page
      .waitForFunction(
        el => {
          const container = el.querySelector('[class*="SetMenuItem"]')
          if (!container) {
            return false
          }
          return Boolean(container.querySelector('a[href]'))
        },
        { timeout: waitTimeout },
        wrapper
      )
      .catch(() => null)

    if (toggleHandle) {
      await toggleHandle.dispose()
    }

    await wrapper.dispose()
  }
}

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

// That's it, the rest is puppeteer usage as normal 😊
(async () => {
  const browser = await puppeteer.launch({ headless: false })
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 720 })

  const raw = await fs.readFile('cookie.json', 'utf-8')
  const parsed = JSON.parse(raw)
  const cookies = parsed
    .map(entry => normalizeChromeCookie(entry) || mapFirefoxCookieToPuppeteer(entry))
    .filter(Boolean)

  if (cookies.length === 0) {
    throw new Error('cookie.json did not contain any usable cookies')
  }

  await page.setCookie(...cookies)

  await page.goto(TARGET_URL, { waitUntil: 'networkidle2' })
  await page.waitForSelector('[class*="CourseMenuTopTitleText"]')

  await expandAllCourseSets(page)

  const courseData = await page.evaluate(() => {
    const titleEl = document.querySelector('[class*="CourseMenuTopTitleText"]')
    const title = titleEl ? titleEl.textContent.trim() : null

    const itemAnchors = Array.from(
      document.querySelectorAll(
        '[data-rbd-draggable-id^="setModule-"] a[href], [data-rbd-draggable-id^="module-"] a[href]'
      )
    )

    const seen = new Set()

    const items = itemAnchors
      .map(link => {
        const href = link.href
        if (!href || seen.has(href)) {
          return null
        }
        seen.add(href)

        const titleNode = link.querySelector('[class*="MenuItemTitle"]') || link

        return {
          title: titleNode.textContent.trim(),
          href
        }
      })
      .filter(Boolean)

    return { title, items }
  })

  console.log(courseData)

  const collected = []

  for (const item of courseData.items) {
    console.log(`Collecting streams for: ${item.title}`)
    const streams = await collectStreamUrls(page, item.href)
    collected.push({
      title: item.title,
      href: item.href,
      streams
    })
    console.log(`Found ${streams.length} stream URL(s) for ${item.title}`)
  }

  const output = {
    course: courseData.title,
    collectedAt: new Date().toISOString(),
    items: collected
  }

  await fs.writeFile('stream-links.json', JSON.stringify(output, null, 2))
  console.log('Saved stream URLs to stream-links.json')

  await browser.close()
})().catch(err => {
  console.error(err)
  process.exitCode = 1
})

