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
  const visible = element => element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    element.getClientRects().length > 0
  if (Array.from(document.querySelectorAll('input[type=password]')).some(visible)) {
    return ['Sign-in required', 'Sign in through Firefox, then reopen the classroom.']
  }
  if (match[2]) {
    const heading = Array.from(document.querySelectorAll('[class*="CourseMenuTopTitleText" i]'))
      .find(element => visible(element) && element.innerText.trim())
    const lines = document.body.innerText.split(/\n+/)
      .map(line => line.trim().replace(/\s+/g, ' ')).filter(Boolean)
    const hasLesson = Boolean(lessonId)
    const lessonLinks = Array.from(document.links).filter(link =>
      link.origin === location.origin && link.pathname === location.pathname &&
      new URLSearchParams(link.search).get('md') && visible(link))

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
    const selected = lessonLinks.find(link =>
      new URL(link.href).searchParams.get('md') === lessonId)
    const lesson = selected?.innerText?.trim() || repeated
    let title = heading?.innerText.trim()
    if (!title && progress > 0 && (lesson || lessonLinks.length || (hasLesson && afterProgress.length >= 2))) {
      const candidate = lines[progress - 1]
      if (!/^(Classroom|About|Community|Members|Calendar|Map|Leaderboards)$/i.test(candidate) &&
          candidate !== lesson && candidate.length <= 140) title = candidate
    }
    if (title || lessonLinks.length || lesson) {
      const detail = [community, title?.slice(0, 140)]
      if (lesson) detail.push('Lesson · ' + lesson.slice(0, 180))
      page.courseTitle = title?.slice(0, 140) || null
      page.lessonTitle = lesson ? lesson.slice(0, 180) : null
      page.estimated = Boolean((title && !heading) || (lesson && !selected?.innerText.trim()))
      if (page.estimated) detail.push('Estimated titles')
      return ['Course detected', detail.filter(Boolean).join('\n'), page]
    }
    if (hasLesson) return ['Lesson URL detected', 'Could not confirm the course title. Check again after the lesson loads.', page]
  } else {
    const paths = new Set()
    for (const link of document.links) {
      if (link.origin === location.origin && link.pathname.startsWith('/' + community + '/classroom/') &&
          /^\/[\w-]+\/classroom\/[\w-]+\/?$/.test(link.pathname) && visible(link)) {
        paths.add(link.pathname.replace(/\/$/, ''))
      }
    }
    if (paths.size) return ['Classroom detected', community + ' · ' + paths.size +
      (paths.size === 1 ? ' visible course link' : ' visible course links'), page]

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
    if (cards.size) return ['Classroom detected', community + ' · ' + cards.size +
      (cards.size === 1 ? ' possible course card' : ' possible course cards') +
      '. Open a course to check its title.', page]
    if (classroomNav) return ['Classroom detected',
      community + ' · Course count unavailable. Open a course to check its title.', page]
  }
  return ['Page unverified', 'No course title or course links found. Wait for the page to load or open a course.']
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

function destination() {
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

async function check() {
  button.disabled = true
  panel.hidden = true
  input.value = ''
  destination()
  let message
  try {
    message = await inspect() || ['Open a Skool classroom', 'Go to a classroom or course on www.skool.com, then click the extension.']
  } catch {
    message = ['Unable to check this tab', 'Reopen the extension on the classroom tab and allow access if Firefox asks.']
  }
  document.querySelector('h1').textContent = message[0]
  document.querySelector('p').textContent = message[1]
  preview = message[2]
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
    if (JSON.stringify(current?.[2]) !== JSON.stringify(preview)) {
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

input.addEventListener('input', destination)
document.querySelector('#cancel').addEventListener('click', () => {
  input.value = ''
  destination()
  statusText.textContent = 'Cancelled. Nothing sent.'
})
button.addEventListener('click', check)
check()
