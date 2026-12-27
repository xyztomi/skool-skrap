// Firefox serializes this function. Keep all page checks inside it.
function inspectClassroom() {
  const match = /^\/([\w-]+)\/classroom(?:\/([\w-]+))?\/?$/.exec(location.pathname)
  if (location.origin !== 'https://www.skool.com' || !match) return null

  const community = match[1]
  const course = match[2] || null
  const ids = new URLSearchParams(location.search).getAll('md')
  const lessonId = ids[0] ?? null
  const validId = value => value && /^[\w-]{1,128}$/.test(value) ? value : null
  if (location.username || location.password || ids.length > 1 || (!course && ids.length) ||
      [community, course, lessonId].some(id => id !== null && !validId(id))) return null
  const page = {
    origin: location.origin, community, course, lesson: lessonId,
    courseTitle: null, lessonTitle: null, estimated: false
  }
  function detected(heading, detail, outline) {
    return { heading, detail, page: { ...page, outline } }
  }
  const visible = element => element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    element.getClientRects().length > 0
  if (Array.from(document.querySelectorAll('input[type=password]')).some(visible)) {
    return { heading: 'Sign-in required', detail: 'Sign in through Firefox, then reopen the classroom.' }
  }
  if (match[2]) {
    const heading = Array.from(document.querySelectorAll('[class*="CourseMenuTopTitleText" i]'))
      .find(element => visible(element) && element.innerText.trim())
    const lines = document.body.innerText.split(/\n+/)
      .map(line => line.trim().replace(/\s+/g, ' ')).filter(Boolean)
    const hasLesson = Boolean(lessonId)
    // Sortable sections wrap a titled button and its sibling lesson list.
    // Flat sortable rows put the title inside a link instead.
    const sortableHeader = '[role="button"][aria-roledescription="sortable"]:first-child > div > [title]'
    const sectionSelector = '[data-rbd-draggable-id^="set-"], [data-section-id], div:has(> ' + sortableHeader + ')'
    const rowSelector = '[data-rbd-draggable-id^="module-"], [data-rbd-draggable-id^="setModule-"], [data-lesson-id]'
    const inView = node => visible(node) && !node.closest('[aria-hidden="true"]')
    const candidates = (root, selector) => Array.from(root.querySelectorAll(selector)).filter(inView)
    const coursePath = '/' + community + '/classroom/' + course
    function lessonLink(link) {
      return link.origin === location.origin && link.pathname.replace(/\/$/, '') === coursePath &&
        new URLSearchParams(link.search).has('md')
    }

    // Prefer the sidebar over next/previous links in the lesson body.
    const menuSelector = 'aside, nav, [role="navigation"], [class*="CourseMenuWrapper"]'
    const explicit = candidates(document, sectionSelector + ', ' + rowSelector)
    function findMenu() {
      if (!explicit.length) {
        return candidates(document, menuSelector).find(node => candidates(node, 'a[href]').some(lessonLink)) ||
          document.body
      }
      let root = explicit[0].parentElement
      while (!root.contains(explicit.at(-1))) root = root.parentElement
      return root.closest(menuSelector) || root
    }
    const menu = findMenu()
    const busy = '[aria-busy="true"], [role="progressbar"]:not([aria-valuenow])'
    const outline = {
      entries: [],
      loading: Boolean(menu.matches(busy) || candidates(menu, busy).length)
    }
    const sections = new Map()
    const lessons = new Map()

    function readSection(node) {
      const id = validId(node.dataset.sectionId ?? node.dataset.rbdDraggableId?.slice(4))
      const own = selector => candidates(node, selector).find(child =>
        child.closest(sectionSelector) === node && !child.closest(rowSelector))
      const label = own(':scope > ' + sortableHeader) || own('[class*="SetTitle"], h2, h3') || own('button, [aria-expanded]')
      const title = displayTitle(label?.innerText || node.innerText.split('\n')[0], 180)
      const collapsed = node.matches('[aria-expanded="false"]') || Boolean(own('[aria-expanded="false"]'))
      return { id, title, collapsed, children: [] }
    }

    function readLesson(node) {
      const links = (node.matches('a') ? [node] : candidates(node, 'a[href]')).filter(lessonLink)
      if (!node.matches(rowSelector) && !links.length) return
      // Drag handles identify menu rows. Only lesson IDs identify the selected lesson.
      const ids = new Set()
      if (node.dataset.lessonId) ids.add(node.dataset.lessonId)
      for (const link of links) {
        const values = new URLSearchParams(link.search).getAll('md')
        ids.add(values.length === 1 ? values[0] : null)
      }
      const id = ids.size === 1 ? validId([...ids][0]) : null
      const label = candidates(node, '[class*="MenuItemTitle"]')[0] || links[0] || node
      return { id, title: displayTitle(label.innerText, 180), selected: Boolean(id && id === lessonId) }
    }

    for (const node of candidates(menu, sectionSelector + ', ' + rowSelector + ', a[href]')) {
      if (node.parentElement.closest(rowSelector)) continue
      const container = node.parentElement.closest(sectionSelector)
      if (explicit.length && !container && node.matches('a') && !node.matches(rowSelector) &&
          node.closest(menuSelector) !== menu.closest(menuSelector)) continue
      const parent = sections.get(container)
      if (container && (!parent || parent.collapsed)) continue
      const entries = parent ? parent.children : outline.entries
      if (node.matches(sectionSelector)) {
        const section = readSection(node)
        sections.set(node, section)
        entries.push(section)
      } else {
        const entry = readLesson(node)
        if (!entry || lessons.has(entry.id)) continue
        entries.push(entry)
        if (entry.id) lessons.set(entry.id, entry)
      }
    }

    // The sidebar title precedes a percentage. The selected lesson often
    // appears twice, once in the sidebar and once above the player.
    const progress = lines.findIndex((line, i) => i > 0 && /^(100|\d{1,2})\s*%$/.test(line))
    const afterProgress = progress >= 0 ? lines.slice(progress + 1) : []
    const seen = new Set()
    const repeated = hasLesson && afterProgress.find(line => {
      if (line.length < 4 || line.length > 180 || !/\p{L}/u.test(line)) return false
      if (seen.has(line)) return true
      seen.add(line)
      return false
    })
    const selected = lessons.get(lessonId)
    const lesson = selected?.title || repeated
    let title = heading?.innerText.trim()
    if (!title && progress > 0 && (lesson || outline.entries.length || (hasLesson && afterProgress.length >= 2))) {
      const candidate = lines[progress - 1]
      if (!/^(Classroom|About|Community|Members|Calendar|Map|Leaderboards)$/i.test(candidate) &&
          candidate !== lesson && candidate.length <= 140) title = candidate
    }
    function displayTitle(value, limit) {
      if (!value) return null
      const text = value.trim().replace(/\s+/g, ' ')
      // A line near the progress indicator can be a URL or credential label.
      if (/https?:|[?&#]\w+=|(?:token|password|cookie|session|authorization)\s*[:=]|bearer\s|[\w-]{40,}/i.test(text)) return null
      if (/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(text)) return null
      return text.slice(0, limit) || null
    }
    page.courseTitle = displayTitle(title, 140)
    page.lessonTitle = displayTitle(lesson, 180)
    if (page.courseTitle || outline.entries.length || page.lessonTitle) {
      const detail = [community, page.courseTitle]
      if (page.lessonTitle) detail.push('Lesson · ' + page.lessonTitle)
      page.estimated = Boolean((page.courseTitle && !heading) || (page.lessonTitle && !selected?.title))
      if (page.estimated) detail.push('Estimated titles')
      return detected('Course detected', detail.filter(Boolean).join('\n'), outline)
    }
    if (hasLesson) return detected('Lesson URL detected', 'Could not confirm the course title. Check again after the lesson loads.', outline)
    if (outline.loading) return { heading: 'Course loading', detail: community, outline }
  } else {
    const links = new Set()
    const linkedNodes = []
    const cardSelector = '[data-course-id], [class*="CourseCard" i], [data-testid*="course-card" i]'
    for (const link of document.links) {
      if (!link.username && !link.password && link.origin === location.origin &&
          link.pathname.startsWith('/' + community + '/classroom/') &&
          /^\/[\w-]+\/classroom\/[\w-]+\/?$/.test(link.pathname) && visible(link)) {
        const id = validId(link.pathname.split('/')[3])
        if (id) {
          links.add(id)
          // A CourseCardTitle can sit beside the cover inside the same card.
          const card = link.closest('[data-course-id], [data-testid="course-card" i], .CourseCard, [class*="CourseCardWrapper" i]')
          linkedNodes.push(card || link.closest(cardSelector) || link)
        }
      }
    }
    // Some classrooms navigate from clickable tiles without exposing a course URL.
    // Keep these separate from confirmed links and never click a tile to test it.
    const labels = new Set(document.body.innerText.split(/\s+/))
    for (const node of document.querySelectorAll('a, button, [role="tab"], span, div')) {
      if (node.childElementCount === 0 && node.textContent.length < 30 && visible(node)) {
        labels.add(node.textContent.trim())
      }
    }
    const classroomNav = labels.has('Classroom') &&
      ['Community', 'Calendar', 'Members', 'Leaderboards'].some(label => labels.has(label))
    const cards = new Set()
    for (const item of document.querySelectorAll(cardSelector + ', img, picture, div, span')) {
      if (item.closest('nav, header, aside, footer, [role="navigation"]')) continue
      const explicit = item.matches(cardSelector)
      if (!explicit && !classroomNav) continue
      const { width, height } = item.getBoundingClientRect()
      if (width < 140 || height < 70 || !visible(item)) continue
      if (!explicit && !item.matches('img, picture') &&
          !getComputedStyle(item).backgroundImage.includes('url(')) continue
      if (linkedNodes.some(node => node.contains(item) || item.contains(node))) continue
      cards.add(item)
    }
    // Nested card wrappers and their cover images represent one tile.
    for (const card of cards) {
      for (let parent = card.parentElement; parent; parent = parent.parentElement) {
        cards.delete(parent)
      }
    }
    const detail = [community]
    if (links.size) {
      page.links = [...links]
      detail.push(links.size + (links.size === 1 ? ' visible course link' : ' visible course links'))
    }
    if (cards.size) {
      page.cards = cards.size
      page.estimated = true
      detail.push(cards.size + (cards.size === 1 ? ' possible course card' : ' possible course cards') +
        '. Open a course to check its title.')
    }
    if (links.size || cards.size) return detected('Classroom detected', detail.join(' · '))
    if (classroomNav) return detected('Classroom detected',
      community + ' · Course count unavailable. Open a course to check its title.')
  }
  return { heading: 'Page unverified', detail: 'No course title or course links found. Wait for the page to load or open a course.' }
}

const button = document.querySelector('button')
const panel = document.querySelector('fieldset')
const input = document.querySelector('input')
const send = document.querySelector('#send')
const statusText = document.querySelector('#status')
let preview

function pairing() {
  const match = /^([a-z0-9][a-z0-9_-]{0,39}):(\d{4,5}):([a-f0-9]{32})$/.exec(input.value.trim())
  if (match && Number(match[2]) >= 1024 && Number(match[2]) <= 65535) {
    return { profile: match[1], port: match[2], key: match[3] }
  }
}

function updatePairingControls() {
  const pair = pairing()
  send.disabled = !pair
  send.textContent = pair ? 'Send to ' + pair.profile : 'Send'
  statusText.textContent = input.value && !pair ? 'Paste the full code from the terminal.' : ''
}

async function inspect() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
  if (!tab?.url?.startsWith('https://www.skool.com/')) return
  const [frame] = await browser.scripting.executeScript({
    target: { tabId: tab.id }, func: inspectClassroom
  })
  if (frame.error) throw frame.error
  return frame.result
}

function renderOutline(outline) {
  const region = document.querySelector('#outline')
  region.hidden = !outline
  const list = region.querySelector('ol')
  list.replaceChildren()
  if (!outline) return
  function renderEntry(entry) {
    const item = document.createElement('li')
    if (entry.children) {
      const heading = document.createElement('strong')
      heading.textContent = entry.title || 'Untitled section'
      if (entry.collapsed) heading.textContent += ' · Collapsed'
      else if (!entry.children.length) heading.textContent += ' · No visible lessons'
      item.append(heading)
    } else {
      item.textContent = entry.title || 'Untitled lesson'
    }
    const source = document.createElement('code')
    source.textContent = entry.id || 'Unresolved'
    item.append(source)
    if (entry.selected) item.setAttribute('aria-current', 'page')
    if (entry.children?.length) {
      const nested = document.createElement('ol')
      nested.append(...entry.children.map(renderEntry))
      item.append(nested)
    }
    return item
  }
  list.append(...outline.entries.map(renderEntry))
  list.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  region.querySelector('#notice').textContent = outline.loading ?
    'Loading… Choose Check again when the course finishes loading.' :
    'Outline may be incomplete. Expand sections, then choose Check again.'
}

async function check() {
  button.disabled = true
  panel.hidden = true
  input.value = ''
  updatePairingControls()
  let message
  try {
    message = await inspect() || {
      heading: 'Open a Skool classroom',
      detail: 'Go to a classroom or course on www.skool.com, then click the extension.'
    }
  } catch {
    message = {
      heading: 'Unable to check this tab',
      detail: 'Reopen the extension on the classroom tab and allow access if Firefox asks.'
    }
  }
  document.querySelector('h1').textContent = message.heading
  document.querySelector('p').textContent = message.detail
  preview = message.page
  renderOutline(preview?.outline ?? message.outline)
  document.querySelector('#source').textContent = preview ?
    [preview.community, 'classroom', preview.course].filter(Boolean).join('/') +
      (preview.lesson ? '?md=' + preview.lesson : '') : ''
  panel.hidden = !preview
  button.disabled = false
}

send.addEventListener('click', async () => {
  const pair = pairing()
  if (!pair || !preview) return
  panel.disabled = button.disabled = true
  try {
    const current = await inspect()
    if (JSON.stringify(current?.page) !== JSON.stringify(preview)) {
      await check()
      statusText.textContent = 'Page changed. Review the new page before sending.'
      return
    }
    const response = await fetch('http://127.0.0.1:' + pair.port + '/share', {
      method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(5000),
      headers: { authorization: 'Bearer ' + pair.key, 'content-type': 'application/json' },
      body: JSON.stringify({ profile: pair.profile, ...preview })
    })
    if (response.status === 413) {
      statusText.textContent = 'Outline exceeds 4 MiB. Collapse some sections and share a partial outline.'
      return
    }
    if (response.status !== 204) throw Error()
    statusText.textContent = 'Sent to ' + pair.profile
  } catch {
    statusText.textContent = 'Could not confirm delivery. Check the terminal. Enter r to reconnect or restart npm run share and paste a new code.'
  } finally {
    input.value = ''
    send.disabled = true
    send.textContent = 'Send'
    panel.disabled = button.disabled = false
  }
})

input.addEventListener('input', updatePairingControls)
document.querySelector('#cancel').addEventListener('click', () => {
  input.value = ''
  updatePairingControls()
  statusText.textContent = 'Cancelled. Nothing sent.'
})
button.addEventListener('click', check)
check()
