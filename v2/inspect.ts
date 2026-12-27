import type { Entry, DiscoveredPage } from './library'

// Patchright serializes this function. Keep all page checks inside it.
export function inspectClassroom(): { page: DiscoveredPage } | { status: 'login-required' } | null {
  const match = /^\/([\w-]+)\/classroom(?:\/([\w-]+))?\/?$/.exec(location.pathname)
  if (location.origin !== 'https://www.skool.com' || !match) return null

  const community = match[1]
  const course = match[2] || null
  const url = new URL(location.href)
  const ids = url.searchParams.getAll('md')
  const lessonId = ids[0] ?? null
  const validId = (value: string | undefined | null) => (value && /^[\w-]{1,128}$/.test(value) ? value : null)
  if (
    url.username ||
    url.password ||
    ids.length > 1 ||
    (!course && ids.length) ||
    [community, course, lessonId].some(id => id !== null && !validId(id))
  )
    return null
  const page: DiscoveredPage = {
    origin: location.origin,
    community,
    course,
    lesson: lessonId,
    courseTitle: null,
    lessonTitle: null,
    estimated: false
  }
  const visible = (element: Element) =>
    element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && element.getClientRects().length > 0
  if (Array.from(document.querySelectorAll('input[type=password]')).some(visible)) {
    return { status: 'login-required' }
  }
  if (course) return inspectCourse()
  function inspectCourse() {
    const heading = Array.from(document.querySelectorAll<HTMLElement>('[class*="CourseMenuTopTitleText" i]')).find(
      element => visible(element) && element.innerText.trim()
    )
    const lines = document.body.innerText
      .split(/\n+/)
      .map(line => line.trim().replace(/\s+/g, ' '))
      .filter(Boolean)
    // Sortable sections wrap a titled button and its sibling lesson list.
    // Flat sortable rows put the title inside a link instead.
    const sortableHeader = '[role="button"][aria-roledescription="sortable"]:first-child > div > [title]'
    const sectionSelector = '[data-rbd-draggable-id^="set-"], [data-section-id], div:has(> ' + sortableHeader + ')'
    const rowSelector =
      '[data-rbd-draggable-id^="module-"], [data-rbd-draggable-id^="setModule-"], [data-lesson-id]' +
      ', [aria-roledescription="sortable"]:has(> a)'
    const inView = (node: Element) => visible(node) && !node.closest('[aria-hidden="true"]')
    const candidates = (root: ParentNode, selector: string) =>
      Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(inView)
    const coursePath = '/' + community + '/classroom/' + course
    function lessonLink(link: Element): link is HTMLAnchorElement {
      if (!(link instanceof HTMLAnchorElement)) return false
      return (
        !link.username &&
        !link.password &&
        link.origin === location.origin &&
        link.pathname.replace(/\/$/, '') === coursePath &&
        new URLSearchParams(link.search).has('md')
      )
    }

    function linkLessonId(link: HTMLAnchorElement) {
      const values = new URLSearchParams(link.search).getAll('md')
      return values.length === 1 ? values[0] : null
    }

    // Prefer the sidebar over next/previous links in the lesson body.
    const menuSelector =
      'aside, [class*="CourseMenuWrapper"], :is(nav, [role="navigation"]):is([aria-label="Course lessons" i], [aria-label="Course outline" i])'
    const entrySelector = sectionSelector + ', ' + rowSelector
    const explicit = candidates(document, entrySelector)
    function findMenu() {
      if (!explicit.length) {
        return (
          candidates(document, menuSelector).find(node => candidates(node, 'a[href]').some(lessonLink)) || document.body
        )
      }
      let root = explicit[0].parentElement ?? document.body
      while (root.parentElement && !root.contains(explicit[explicit.length - 1])) root = root.parentElement
      return root.closest(menuSelector) || root
    }
    const menu = findMenu()
    const menuNodes = candidates(menu, entrySelector + ', a[href]')
    const busy = '[aria-busy="true"], [role="progressbar"]:not([aria-valuenow])'
    const outline: NonNullable<DiscoveredPage['outline']> = {
      entries: [],
      loading: Boolean(menu.matches(busy) || candidates(menu, busy).length)
    }
    const sections = new Map<Element | null, ReturnType<typeof readSection>>()
    const lessons = new Map<string, Entry>()

    function readSection(node: HTMLElement) {
      const id = validId(node.dataset.sectionId ?? node.dataset.rbdDraggableId?.slice(4))
      const own = (selector: string) =>
        candidates(node, selector).find(child => child.closest(sectionSelector) === node && !child.closest(rowSelector))
      const label =
        own(':scope > ' + sortableHeader) || own('[class*="SetTitle"], h2, h3') || own('button, [aria-expanded]')
      const title = displayTitle(label?.innerText || node.innerText.split('\n')[0], 180)
      const collapsed = node.matches('[aria-expanded="false"]') || Boolean(own('[aria-expanded="false"]'))
      return { id, title, collapsed, children: [] as Entry[] }
    }

    function readLesson(node: HTMLElement) {
      const anchors =
        node instanceof HTMLAnchorElement
          ? [node]
          : Array.from(node.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(inView)
      const links = anchors.filter(lessonLink)
      if (!node.matches(rowSelector) && !links.length) return
      // Drag handles identify menu rows. Only lesson IDs identify the selected lesson.
      const ids = new Set<string | null>()
      if (node.dataset.lessonId) ids.add(node.dataset.lessonId)
      if (anchors.some(link => new URLSearchParams(link.search).has('md') && !lessonLink(link))) ids.add(null)
      for (const link of links) ids.add(linkLessonId(link))
      const id = ids.size === 1 ? validId([...ids][0]) : null
      const label = candidates(node, '[class*="MenuItemTitle"]')[0] || links[0] || node
      return { id, title: displayTitle(label.innerText, 180), selected: Boolean(id && id === lessonId) }
    }

    // A flat menu without a sidebar landmark can mix marked rows and
    // plain sibling links. Keep only links bracketed by visible rows.
    const mixedLinks = new Set<Element>()
    const lastRow = new Map<Element, Element>()
    for (const row of explicit) {
      const parent = row.parentElement
      if (!parent || !row.matches(rowSelector)) continue
      const previous = lastRow.get(parent)
      lastRow.set(parent, row)
      if (!previous) continue
      for (
        let sibling = previous.nextElementSibling;
        sibling && sibling !== row;
        sibling = sibling.nextElementSibling
      ) {
        if (sibling.matches('a[href]')) mixedLinks.add(sibling)
      }
    }

    for (const node of menuNodes) {
      if (node.parentElement?.closest(rowSelector)) continue
      if (
        node.matches('a') &&
        !mixedLinks.has(node) &&
        !node.closest(entrySelector + ', ' + menuSelector + ', [aria-roledescription="sortable"]')
      )
        continue
      const container = node.parentElement?.closest(sectionSelector)
      if (
        explicit.length &&
        !container &&
        node.matches('a') &&
        !node.matches(rowSelector) &&
        node.closest(menuSelector) !== menu.closest(menuSelector)
      )
        continue
      const parent = container && sections.get(container)
      if (container && (!parent || parent.collapsed)) continue
      const entries = parent ? parent.children : outline.entries
      if (node.matches(sectionSelector)) {
        const section = readSection(node)
        sections.set(node, section)
        entries.push(section)
      } else {
        const entry = readLesson(node)
        if (!entry || (entry.id && lessons.has(entry.id))) continue
        entries.push(entry)
        if (entry.id) lessons.set(entry.id, entry)
      }
    }

    // The sidebar title can precede a percentage.
    const progress = lines.findIndex((line, i) => i > 0 && /^(100|\d{1,2})\s*%$/.test(line))
    const lesson = lessonId && lessons.get(lessonId)?.title
    let title = heading?.innerText.trim()
    if (!title && progress > 0 && (lesson || outline.entries.length)) {
      const candidate = lines[progress - 1]
      if (
        !/^(Classroom|About|Community|Members|Calendar|Map|Leaderboards)$/i.test(candidate) &&
        candidate !== lesson &&
        candidate.length <= 140
      )
        title = candidate
    }
    function displayTitle(value: string | null | undefined, limit: number) {
      if (!value) return null
      const text = value.trim().replace(/\s+/g, ' ')
      // A line near the progress indicator can be a URL or credential label.
      if (/https?:|[?&#]\w+=|(?:token|password|cookie|session|authorization)\s*[:=]|bearer\s|[\w-]{40,}/i.test(text))
        return null
      if (/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(text)) return null
      return text.slice(0, limit) || null
    }
    page.courseTitle = displayTitle(title, 140)
    page.lessonTitle = displayTitle(lesson, 180)
    page.estimated = Boolean(page.courseTitle && !heading)
    return { page: { ...page, outline } }
  }

  const links = new Set<string>()
  const linkedNodes: Element[] = []
  const cardSelector = '[data-course-id], [class*="CourseCard" i], [data-testid*="course-card" i]'
  for (const link of document.links) {
    if (
      !link.username &&
      !link.password &&
      link.origin === location.origin &&
      link.pathname.startsWith('/' + community + '/classroom/') &&
      /^\/[\w-]+\/classroom\/[\w-]+\/?$/.test(link.pathname) &&
      visible(link) &&
      !link.closest('[aria-hidden=true]')
    ) {
      const id = validId(link.pathname.split('/')[3])
      if (id) {
        links.add(id)
        // A CourseCardTitle can sit beside the cover inside the same card.
        const card = link.closest(
          '[data-course-id], [data-testid="course-card" i], .CourseCard, [class*="CourseCardWrapper" i]'
        )
        linkedNodes.push(card || link.closest(cardSelector) || link)
      }
    }
  }
  // Some classrooms navigate from clickable tiles without exposing a course URL.
  // Keep these separate from confirmed links and never click a tile to test it.
  const labels = new Set(document.body.innerText.split(/\s+/))
  for (const node of document.querySelectorAll('a, button, [role="tab"], span, div')) {
    if (node.childElementCount === 0 && node.textContent && node.textContent.length < 30 && visible(node)) {
      labels.add(node.textContent.trim())
    }
  }
  const classroomNav =
    labels.has('Classroom') && ['Community', 'Calendar', 'Members', 'Leaderboards'].some(label => labels.has(label))
  const cards = new Set<Element>()
  for (const item of document.querySelectorAll(cardSelector + ', img, picture, div, span')) {
    if (item.closest('nav, header, aside, footer, [role="navigation"]')) continue
    const explicit = item.matches(cardSelector)
    if (!explicit && !classroomNav) continue
    const { width, height } = item.getBoundingClientRect()
    if (width < 140 || height < 70 || !visible(item)) continue
    if (!explicit && !item.matches('img, picture') && !getComputedStyle(item).backgroundImage.includes('url(')) continue
    if (linkedNodes.some(node => node.contains(item) || item.contains(node))) continue
    cards.add(item)
  }
  // Nested card wrappers and their cover images represent one tile.
  for (const card of cards) {
    for (let parent = card.parentElement; parent; parent = parent.parentElement) {
      cards.delete(parent)
    }
  }
  if (links.size) page.links = [...links]
  if (cards.size) {
    page.cards = cards.size
    page.estimated = true
  }
  return links.size || cards.size ? { page } : null
}
