const { expandAllCourseSets } = require('./menu')

const scrapeCourseStructure = async page => {
  await expandAllCourseSets(page)

  return page.evaluate(() => {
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
}

module.exports = {
  scrapeCourseStructure
}
