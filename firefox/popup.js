// Firefox serializes this function. Keep all page checks inside it.
function inspectClassroom() {
  const match = /^\/([\w-]+)\/classroom(?:\/([\w-]+))?\/?$/.exec(location.pathname)
  if (location.origin !== 'https://www.skool.com' || !match) return null

  const community = match[1]
  const course = match[2] || null
  const ids = new URLSearchParams(location.search).getAll('md')
  const lessonId = ids[0] ?? null
  if (location.username || location.password || ids.length > 1 || (!course && ids.length) ||
      [community, course, lessonId].some(id => id !== null && !/^[\w-]{1,128}$/.test(id))) return null
  const page = {
    origin: location.origin, community, course, lesson: lessonId,
    courseTitle: null, lessonTitle: null, estimated: false
  }
  function detected(heading, detail, outline) {
    return { heading, detail, page, outline }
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
    const sectionSelector = '[data-rbd-draggable-id^="set-"], [data-section-id]'
    const rowSelector = '[data-rbd-draggable-id^="module-"], [data-rbd-draggable-id^="setModule-"], [data-lesson-id]'
    const outline = {
      entries: [],
      loading: Array.from(document.querySelectorAll('[aria-busy="true"], [role="progressbar"]:not([aria-valuenow])')).some(visible)
    }
    const sections = new Map()
    const lessons = new Map()
    const validId = value => value && /^[\w-]{1,128}$/.test(value) ? value : null

    for (const node of document.querySelectorAll(sectionSelector + ', ' + rowSelector + ', a[href]')) {
      if (!visible(node) || node.closest('[aria-hidden="true"]')) continue
      const parent = sections.get(node.parentElement.closest(sectionSelector))
      if (parent?.collapsed) continue
      const entries = parent ? parent.children : outline.entries
      if (node.matches(sectionSelector)) {
        const id = validId(node.dataset.sectionId ?? node.dataset.rbdDraggableId.slice(4))
        const label = node.querySelector('[class*="SetTitle"], button, [aria-expanded], h2, h3')
        const title = displayTitle(label?.innerText || node.innerText.split('\n')[0], 180)
        const collapsed = node.matches('[aria-expanded="false"]') || label?.ariaExpanded === 'false'
        const section = { id, title, collapsed, children: [] }
        sections.set(node, section)
        entries.push(section)
        continue
      }
      if (node.parentElement.closest(rowSelector)) continue
      const row = node.matches(rowSelector)
      const link = node.matches('a') ? node : Array.from(node.querySelectorAll('a[href]')).find(visible)
      const sameCourse = link && link.origin === location.origin &&
        link.pathname.replace(/\/$/, '') === location.pathname.replace(/\/$/, '')
      const values = sameCourse ? new URLSearchParams(link.search).getAll('md') : []
      if (!row && !values.length) continue
      const id = validId(values.length > 1 ? null : values[0] ?? node.dataset.lessonId)
      if (id && lessons.has(id)) continue
      const label = node.querySelector('[class*="MenuItemTitle"]') || link || node
      const entry = { id, title: displayTitle(label.innerText, 180), selected: Boolean(id && id === lessonId) }
      entries.push(entry)
      if (id) lessons.set(id, entry)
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
    const paths = new Set()
    for (const link of document.links) {
      if (link.origin === location.origin && link.pathname.startsWith('/' + community + '/classroom/') &&
          /^\/[\w-]+\/classroom\/[\w-]+\/?$/.test(link.pathname) && visible(link)) {
        paths.add(link.pathname.replace(/\/$/, ''))
      }
    }
    if (paths.size) return detected('Classroom detected', community + ' · ' + paths.size +
      (paths.size === 1 ? ' visible course link' : ' visible course links'))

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
    for (const item of document.querySelectorAll(
      '[data-course-id], [class*="CourseCard" i], [data-testid*="course-card" i], img, picture, div, span'
    )) {
      if (item.closest('nav, header, aside, footer, [role="navigation"]')) continue
      const explicit = item.matches('[data-course-id], [class*="CourseCard" i], [data-testid*="course-card" i]')
      if (!explicit && !classroomNav) continue
      const { width, height } = item.getBoundingClientRect()
      if (width < 140 || height < 70 || !visible(item)) continue
      if (!explicit && !item.matches('img, picture') &&
          !getComputedStyle(item).backgroundImage.includes('url(')) continue
      cards.add(item)
    }
    // Nested card wrappers and their cover images represent one tile.
    for (const card of cards) {
      for (let parent = card.parentElement; parent; parent = parent.parentElement) {
        cards.delete(parent)
      }
    }
    if (cards.size) return detected('Classroom detected', community + ' · ' + cards.size +
      (cards.size === 1 ? ' possible course card' : ' possible course cards') +
      '. Open a course to check its title.')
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
  renderOutline(message.outline)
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
