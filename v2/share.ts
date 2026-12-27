import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { openLibrary, type SharedPage } from './library'
import { editDraft } from './draft'
import { validProfile } from './profile'
import { identifier, parseTarget } from './target'

function title(value: unknown, limit: number) {
  return (
    value === null ||
    (typeof value === 'string' &&
      value.trim() &&
      value.length <= limit &&
      !/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(value))
  )
}

function validEntries(entries: unknown, lesson: unknown, depth = 0): boolean {
  return (
    depth <= 32 &&
    Array.isArray(entries) &&
    entries.every(entry => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false
      const { id, title: label, selected, collapsed, children } = entry
      if (!(id === null || identifier(id)) || !title(label, 180)) return false
      if ('children' in entry) {
        return (
          Object.keys(entry).length === 4 &&
          typeof collapsed === 'boolean' &&
          validEntries(children, lesson, depth + 1) &&
          (!collapsed || !children.length)
        )
      }
      return Object.keys(entry).length === 3 && selected === (id !== null && id === lesson)
    })
  )
}

function selection(body: string, profile: string): SharedPage | null {
  const data = JSON.parse(body)
  const { origin, community, course, lesson, courseTitle, lessonTitle, estimated } = data
  const { links, cards, outline } = data
  if (
    outline !== undefined &&
    (!course ||
      !outline ||
      Object.keys(outline).length !== 2 ||
      typeof outline.loading !== 'boolean' ||
      !validEntries(outline.entries, lesson))
  )
    return null
  if (cards !== undefined && (course || !estimated || !Number.isSafeInteger(cards) || cards < 1)) return null
  if (
    links !== undefined &&
    (course ||
      estimated !== Boolean(cards) ||
      !Array.isArray(links) ||
      !links.length ||
      !links.every(identifier) ||
      new Set(links).size !== links.length)
  )
    return null
  if (
    Object.keys(data).length !== 8 + Number(Boolean(outline)) + Number(Boolean(links)) + Number(Boolean(cards)) ||
    data.profile !== profile ||
    origin !== 'https://www.skool.com' ||
    !identifier(community) ||
    !(course === null || identifier(course)) ||
    !(lesson === null || identifier(lesson)) ||
    !title(courseTitle, 140) ||
    !title(lessonTitle, 180) ||
    typeof estimated !== 'boolean' ||
    (!course && (courseTitle || lesson)) ||
    (!lesson && lessonTitle)
  )
    return null

  return { origin, community, course, lesson, courseTitle, lessonTitle, estimated, links, cards, outline }
}

function summary(profile: string, page: SharedPage, { linked = false, listing = false } = {}) {
  const { community, course, lesson, courseTitle, lessonTitle, estimated } = page
  const location = 'Profile ' + profile + ' · Community ' + community
  if (!course) {
    const details = [location]
    if (page.links) details.push('Confirmed links: ' + page.links.join(', '))
    if (page.cards) details.push(page.cards + (page.cards === 1 ? ' estimated card' : ' estimated cards'))
    if (!page.links && !page.cards) details.push('Course count unavailable')
    details.push('Access unverified')
    if (!page.links || page.cards) details.push('Open or refresh a course in Firefox and share it.')
    return details.join(' · ')
  }
  const describe = (name: string | null, id: string | null) =>
    id ? (name || 'title unconfirmed') + ' [' + id + ']' : 'none selected'
  return [
    location,
    'Course ' + describe(courseTitle, course),
    'Lesson ' + describe(lessonTitle, lesson),
    page.outline && listing ? 'Open with browse ' + community + ' ' + course : '',
    page.outline && !listing ? 'Enter review for the download selection' : '',
    linked ? 'Confirmed link' : '',
    estimated ? 'estimated — check in Firefox' : '',
    'Access unverified',
    !courseTitle || (lesson && !lessonTitle) ? 'Unresolved · Open or refresh the page in Firefox and share it.' : ''
  ]
    .filter(Boolean)
    .join(' · ')
}

function listen(requested?: string) {
  const library = openLibrary()
  let profile = requested ?? library.selected() ?? 'personal'
  library.select(profile)
  const help =
    'Paste a Skool link or enter browse [COMMUNITY [COURSE]], create NAME, list, switch NAME, d to disconnect, r to reconnect or q to quit.'
  let active: SharedPage | undefined
  let key = ''
  const server = createServer({ requestTimeout: 5000 }, async (request, response) => {
    const { origin, host, authorization } = request.headers
    const reject = () => response.writeHead(403).end()
    const address = server.address()
    if (
      !address ||
      typeof address === 'string' ||
      host !== '127.0.0.1:' + address.port ||
      request.url !== '/share' ||
      !origin ||
      !/^moz-extension:\/\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(origin)
    )
      return reject()
    response.setHeader('Access-Control-Allow-Origin', origin)
    if (request.method === 'OPTIONS') {
      response
        .writeHead(204, {
          'Access-Control-Allow-Methods': 'POST',
          'Access-Control-Allow-Headers': 'authorization, content-type'
        })
        .end()
      return
    }
    const length = Number(request.headers['content-length'])
    if (
      request.method !== 'POST' ||
      request.headers['content-type'] !== 'application/json' ||
      !(length > 0) ||
      !key ||
      authorization !== 'Bearer ' + key
    )
      return reject()
    if (length > 4 * 1024 * 1024) return response.writeHead(413).end()
    try {
      let body = ''
      for await (const chunk of request.setEncoding('utf8')) body += chunk
      const page = selection(body, profile)
      if (!page || !key || authorization !== 'Bearer ' + key) return reject()
      key = ''
      try {
        library.save(profile, page)
      } catch {
        console.error('Cannot save page. Check local storage and enter r to reconnect.')
        response.writeHead(500).end()
        return
      }
      active = page.course ? page : undefined
      console.log(summary(profile, page))
      response.writeHead(204).end()
    } catch {
      reject()
    }
  })

  function showPages(community?: string, browsing = false) {
    active = undefined
    const pages = library.pages(profile).filter(page => !community || page.community === community)
    if (!pages.length && browsing) console.log('Open or refresh the classroom in Firefox and share it.')
    for (const page of pages) console.log(summary(profile, page, { listing: true }))
  }

  function openCourse(community: string, course: string, lesson: string | null) {
    const pages = library.pages(profile).filter(page => page.community === community)
    const saved = pages.find(page => page.course === course)
    active = saved
    const linked = pages.some(page => page.links?.includes(course))
    const lessonTitle = saved?.lesson === lesson ? saved.lessonTitle : null
    const target = {
      origin: 'https://www.skool.com',
      community,
      course,
      lesson,
      lessonTitle,
      outline: saved?.outline,
      courseTitle: saved?.courseTitle ?? null,
      estimated: saved?.estimated ?? false
    }
    console.log(summary(profile, target, { linked }))
  }

  function pair() {
    const address = server.address()
    if (!address || typeof address === 'string') return
    key = randomBytes(16).toString('hex')
    console.log([profile, address.port, key].join(':'))
    console.log('Paste the code into the Firefox companion. Reopen or reload the add-on if unavailable.')
    console.log(help)
  }

  server.on('error', () => {
    console.error('Cannot start local pairing. Check loopback access and restart the terminal.')
    process.exitCode = 1
  })
  server.listen(0, '127.0.0.1', () => {
    const input = createInterface({ input: process.stdin, output: process.stdout })
    function handleCommand(line: string) {
      const command = line.trim()
      if (command === 'd') {
        key = ''
        console.log('Disconnected ' + profile + '. Enter r to reconnect and paste the new code in Firefox.')
        return
      }
      if (command === 'r') return pair()
      if (command === 'q') return input.close()
      const [action, name, ...rest] = command.split(/\s+/)
      if (action === 'review' || action === 'select' || action === 'deselect') {
        if (!active?.outline) return console.log('Share a course outline in Firefox or enter browse COMMUNITY COURSE.')
        const result = editDraft(active, library.draft(profile, active), action, name, rest)
        if (result.ids) library.saveDraft(profile, active, result.ids)
        console.log(result.message)
        return
      }
      if (action === 'browse' && (!name || identifier(name))) {
        if (!rest.length) return showPages(name, true)
        if (rest.length === 1 && identifier(rest[0])) return openCourse(name, rest[0], null)
      }
      const target = parseTarget(command)
      if (target) {
        const { community, course, lesson } = target
        if (!course) return showPages(community, true)
        return openCourse(community, course, lesson ?? null)
      }
      if (command.includes('/')) return console.log('Invalid Skool link. Paste a classroom, course or lesson URL.')
      const names = library.names()
      if (command === 'list') {
        console.log('Profiles: ' + names.map(n => (n === profile ? '*' + n : n)).join(', '))
        return
      }
      if (!name || !validProfile(name) || rest.length || !['create', 'switch'].includes(action)) {
        console.log(help)
        return
      }
      if (action === 'switch' && !names.includes(name)) return console.log('Unknown profile.')
      if (action === 'create' && names.includes(name)) return console.log('Profile already exists.')
      key = ''
      library.select(name)
      profile = name
      if (process.stdout.isTTY) process.stdout.write('\x1b[2J\x1b[3J\x1b[H')
      console.log('Selected ' + profile + '. ' + help)
      showPages()
    }

    function storageFailure() {
      console.error('Cannot access local library. Check storage and restart.')
      process.exitCode = 1
      input.close()
    }

    input.on('line', line => {
      try {
        handleCommand(line)
      } catch {
        storageFailure()
      }
    })
    input.on('close', () => {
      key = ''
      library.close()
      server.close()
      server.closeAllConnections()
      process.stdin.destroy()
    })
    pair()
    try {
      showPages()
    } catch {
      storageFailure()
    }
  })
}

const [profile, ...extra] = process.argv.slice(2)
if ((profile !== undefined && !validProfile(profile)) || extra.length) {
  console.error('Use npm run share [-- lowercase-profile]')
  process.exitCode = 2
} else {
  try {
    listen(profile)
  } catch {
    console.error('Cannot open local library. Check storage permissions.')
    process.exitCode = 1
  }
}
