const { delay } = require('./utils/delay')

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
        // scrolling can fail if element is detached; ignore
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
        // ignore scrolling failures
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

module.exports = {
  expandAllCourseSets
}
