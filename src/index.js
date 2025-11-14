const puppeteer = require('./puppeteer')
const { writeFile } = require('fs/promises')

const { loadCookiesFromFile } = require('./cookies')
const { scrapeCourseStructure } = require('./scrapeCourse')
const { collectStreamUrls } = require('./streams')
const { TARGET_URL, COOKIE_FILE, OUTPUT_FILE } = require('./config')

const launchBrowser = async () => {
  const browser = await puppeteer.launch({ headless: false })
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 720 })
  return { browser, page }
}

const applyCookies = async (page, cookieFile = COOKIE_FILE) => {
  const cookies = await loadCookiesFromFile(cookieFile)
  await page.setCookie(...cookies)
}

const scrapeCourse = async page => {
  await page.goto(TARGET_URL, { waitUntil: 'networkidle2' })
  await page.waitForSelector('[class*="CourseMenuTopTitleText"]')

  const courseData = await scrapeCourseStructure(page)

  if (!courseData.items.length) {
    throw new Error('No course items detected; verify selectors or cookie validity')
  }

  return courseData
}

const collectStreamsForCourse = async (page, courseData) => {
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

  return {
    course: courseData.title,
    collectedAt: new Date().toISOString(),
    items: collected
  }
}

const saveResults = async (data, outputFile = OUTPUT_FILE) => {
  await writeFile(outputFile, JSON.stringify(data, null, 2))
  console.log(`Saved stream URLs to ${outputFile}`)
}

const run = async () => {
  const { browser, page } = await launchBrowser()

  try {
    await applyCookies(page)
    const courseData = await scrapeCourse(page)
    const collected = await collectStreamsForCourse(page, courseData)
    await saveResults(collected)
  } finally {
    await browser.close()
  }
}

module.exports = {
  run,
  launchBrowser,
  applyCookies,
  scrapeCourse,
  collectStreamsForCourse,
  saveResults
}
