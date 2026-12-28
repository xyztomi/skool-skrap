import type { Entry, DiscoveredPage } from '../domain/classroom'

// Patchright serializes this function. Keep all page checks inside it.
export function inspectClassroom(courseOnly = false): { page: DiscoveredPage } | { status: 'login-required' } | null {
  const match = /^\/([\w-]+)\/classroom(?:\/([\w-]+))?\/?$/.exec(location.pathname)
  if (location.origin !== 'https://www.skool.com' || !match) return null

  const community = match[1]
  const course = match[2] || null
  const url = new URL(location.href)
  const ids = url.searchParams.getAll('md')
  const requestedLesson = ids[0] ?? null
  const validId = (value: string | undefined | null) => (value && /^[\w-]{1,128}$/.test(value) ? value : null)
  if (
    url.username ||
    url.password ||
    ids.length > 1 ||
    (!course && ids.length) ||
    [community, course, requestedLesson].some(id => id !== null && !validId(id))
  )
    return null
  const lessonId = courseOnly ? null : requestedLesson
  const page: DiscoveredPage = {
    origin: location.origin,
    community,
    course,
    lesson: lessonId,
    courseTitle: null,
    lessonTitle: null,
    estimated: false
  }
  function renderedText(node?: HTMLElement) {
    // biome-ignore lint/performance/useDomNodeTextContent: Match visible lines and exclude hidden labels and embedded page data.
    return node?.innerText ?? ''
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

  const visible = (element: Element) =>
    element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && element.getClientRects().length > 0
  if (Array.from(document.querySelectorAll('input[type=password]')).some(visible)) {
    return { status: 'login-required' }
  }
  type Unit = {
    name: string
    id: string
    rootId: string
    groupId: string
    unitType: string
    metadata?: { title: string; coverImage: string; hasAccess: number }
  }
  type Tree = { course: Unit; children?: Tree[] }
  type PageData = { currentGroup: { name: string; id: string }; allCourses?: Unit[]; course?: Tree }
  function pageData() {
    const script = document.querySelector('script#__NEXT_DATA__[type="application/json"]')
    if (!script?.textContent) return
    try {
      const data: PageData = JSON.parse(script.textContent)?.props?.pageProps
      const group = data?.currentGroup
      if (group?.name === community && typeof group.id === 'string' && validId(group.id)) return data
    } catch {
      // A partial render still permits ordinary links and card estimates.
    }
  }
  const props = pageData()
  function accessible(unit: Unit | undefined, type: string, root: string | undefined): unit is Unit {
    return Boolean(
      unit &&
        unit.groupId === props?.currentGroup.id &&
        unit.unitType === type &&
        unit.metadata?.hasAccess === 1 &&
        typeof unit.id === 'string' &&
        validId(unit.id) &&
        unit.rootId === root
    )
  }
  if (course) return inspectCourse()
  function inspectCourse() {
    const heading = Array.from(document.querySelectorAll<HTMLElement>('[class*="CourseMenuTopTitleText" i]')).find(
      element => visible(element) && renderedText(element).trim()
    )
    const lines = renderedText(document.body)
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
      const title = displayTitle(renderedText(label) || renderedText(node).split('\n')[0], 180)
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
      return { id, title: displayTitle(renderedText(label), 180), selected: Boolean(id && id === lessonId) }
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

    // Expanding a sortable section on the site persists the user's UI
    // preference. Read its already delivered, accessible rows instead.
    // Never confirm an explicitly pasted lesson from hidden metadata.
    const root = props?.course?.course
    const sets = props?.course?.children
    if (
      courseOnly &&
      root?.name === course &&
      accessible(root, 'course', root.id) &&
      Array.isArray(sets) &&
      (sections.size || sets.some(set => accessible(set?.course, 'set', root.id)))
    ) {
      if (sets.length !== sections.size) outline.incompleteSection = true
      let index = 0
      for (const [node, entry] of sections) {
        const set = sets[index++]
        if (
          sets.length !== sections.size ||
          !node?.querySelector(':scope > ' + sortableHeader) ||
          !entry.title ||
          !accessible(set?.course, 'set', root.id) ||
          set.course.metadata?.title !== entry.title ||
          !Array.isArray(set.children)
        ) {
          outline.incompleteSection = true
          continue
        }
        // Preserve rendered order when a section is partially populated.
        // A missing row in either source means we cannot claim completeness.
        if (entry.children.length) {
          if (
            entry.children.length !== set.children.length ||
            set.children.some((child, i) => child?.course?.id !== entry.children[i].id)
          )
            outline.incompleteSection = true
          continue
        }
        entry.id = set.course.id
        for (const child of set.children) {
          const unit = child?.course
          if (!accessible(unit, 'module', root.id) || typeof unit.metadata?.title !== 'string') {
            outline.incompleteSection = true
            continue
          }
          entry.children.push({ id: unit.id, title: displayTitle(unit.metadata.title, 180), selected: false })
        }
      }
    }
    // The sidebar title can precede a percentage.
    const progress = lines.findIndex((line, i) => i > 0 && /^(100|\d{1,2})\s*%$/.test(line))
    const lesson = lessonId && lessons.get(lessonId)?.title
    let title = renderedText(heading).trim()
    if (!title && progress > 0 && (lesson || outline.entries.length)) {
      const candidate = lines[progress - 1]
      if (
        !/^(Classroom|About|Community|Members|Calendar|Map|Leaderboards)$/i.test(candidate) &&
        candidate !== lesson &&
        candidate.length <= 140
      )
        title = candidate
    }
    page.courseTitle = displayTitle(title, 140)
    page.lessonTitle = displayTitle(lesson, 180)
    page.estimated = Boolean(page.courseTitle && !heading)
    return { page: { ...page, outline } }
  }

  const routes = new Map<Element, string>()
  const titles = new Map<string, string>()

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
        routes.set(link, id)
        // A CourseCardTitle can sit beside the cover inside the same card.
        const card = link.closest(
          '[data-course-id], [data-testid="course-card" i], .CourseCard, [class*="CourseCardWrapper" i]'
        )
        linkedNodes.push(card || link.closest(cardSelector) || link)
      }
    }
  }
  // Sortable tiles have no href. Match a visible title and cover to one
  // accessible course in the current group's server-rendered page data.
  // Keep cover paths and internal group IDs inside the browser.
  const tiles = new Set<Element>()
  if (Array.isArray(props?.allCourses)) {
    const courses = props.allCourses.filter(item => item && typeof item === 'object')
    for (const tile of document.querySelectorAll<HTMLElement>('[role=button][aria-roledescription=sortable]')) {
      if (!visible(tile) || tile.closest('[aria-hidden=true],nav,header,footer,aside') || tile.querySelector('a[href]'))
        continue
      const images = Array.from(tile.querySelectorAll('img')).filter(
        image => visible(image) && !image.closest('[aria-hidden=true]')
      )
      const cover = images.length === 1 ? images[0].getAttribute('src') : null
      const title = renderedText(tile).trim().split('\n')[0].trim()
      if (!cover || !title) continue
      tiles.add(tile)
      const matches = courses.filter(
        course =>
          course.groupId === props.currentGroup.id &&
          course.unitType === 'course' &&
          course.metadata?.title === title &&
          course.metadata.coverImage === cover
      )
      if (matches.length !== 1) continue
      const [course] = matches
      if (
        !accessible(course, 'course', course.id) ||
        typeof course.name !== 'string' ||
        !/^[a-f0-9]{8}$/.test(course.name) ||
        courses.some(other => other !== course && other.name === course.name)
      )
        continue
      routes.set(tile, course.name)
      linkedNodes.push(tile)
      const safeTitle = displayTitle(title, 140)
      if (safeTitle) titles.set(course.name, safeTitle)
    }
  }
  // Keep unconfirmed tiles separate. Never click them to guess a route.
  const labels = new Set(renderedText(document.body).split(/\s+/))
  for (const node of document.querySelectorAll('a, button, [role="tab"], span, div')) {
    if (node.childElementCount === 0 && node.textContent && node.textContent.length < 30 && visible(node)) {
      labels.add(node.textContent.trim())
    }
  }
  const classroomNav =
    labels.has('Classroom') && ['Community', 'Calendar', 'Members', 'Leaderboards'].some(label => labels.has(label))
  const cards = new Set([...tiles].filter(tile => !routes.has(tile)))
  for (const item of document.querySelectorAll(cardSelector + ', img, picture, div, span')) {
    if (item.closest('nav, header, aside, footer, [role="navigation"], [aria-hidden=true]')) continue
    const tile = item.closest('[role=button][aria-roledescription=sortable]')
    if (tile && tiles.has(tile)) continue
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
  const ordered = [...routes.keys()].sort((a, b) =>
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
  )
  const links = new Set(ordered.map(node => routes.get(node)).filter((id): id is string => !!id))
  if (links.size) page.links = [...links]
  if (titles.size) page.courseTitles = Object.fromEntries(titles)
  if (cards.size) {
    page.cards = cards.size
    page.estimated = true
  }
  return links.size || cards.size ? { page } : null
}
