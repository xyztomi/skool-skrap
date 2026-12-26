import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { openLibrary, type SharedPage } from './library'
import { validProfile } from './profile'

function identifier(value: unknown) {
  return typeof value === 'string' && /^[\w-]{1,128}$/.test(value)
}

function title(value: unknown, limit: number) {
  return value === null || (typeof value === 'string' && value.trim() &&
    value.length <= limit && !/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(value))
}

function selection(body: string, profile: string): SharedPage | null {
  const data = JSON.parse(body)
  const { origin, community, course, lesson, courseTitle, lessonTitle, estimated } = data
  if (Object.keys(data).length !== 8 || data.profile !== profile ||
      origin !== 'https://www.skool.com' || !identifier(community) ||
      !(course === null || identifier(course)) || !(lesson === null || identifier(lesson)) ||
      !title(courseTitle, 140) || !title(lessonTitle, 180) || typeof estimated !== 'boolean' ||
      (!course && (courseTitle || lesson)) || (!lesson && lessonTitle)) return null

  return { origin, community, course, lesson, courseTitle, lessonTitle, estimated }
}

function summary(profile: string, page: SharedPage) {
  const { community, course, lesson, courseTitle, lessonTitle, estimated } = page
  const describe = (name: string | null, id: string | null) =>
    id ? (name || 'title unconfirmed') + ' [' + id + ']' : 'none selected'
  return [
    'Profile ' + profile, 'Community ' + community,
    'Course ' + describe(courseTitle, course), 'Lesson ' + describe(lessonTitle, lesson),
    estimated ? 'estimated — check in Firefox' : 'visible page only'
  ].join(' · ')
}

function listen(requested?: string) {
  const library = openLibrary()
  let profile = requested ?? library.selected() ?? 'personal'
  library.select(profile)
  const help = 'Enter create NAME, list, switch NAME, d to disconnect, r to reconnect or q to quit.'
  let key = ''
  const server = createServer({ requestTimeout: 5000 }, async (request, response) => {
    const { origin, host, authorization } = request.headers
    const reject = () => response.writeHead(403).end()
    const address = server.address()
    if (!address || typeof address === 'string' || host !== '127.0.0.1:' + address.port ||
        request.url !== '/share' || !origin ||
        !/^moz-extension:\/\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(origin)) return reject()
    response.setHeader('Access-Control-Allow-Origin', origin)
    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'authorization, content-type'
      }).end()
      return
    }
    const length = Number(request.headers['content-length'])
    if (request.method !== 'POST' || request.headers['content-type'] !== 'application/json' ||
        !(length > 0 && length <= 4096) || !key || authorization !== 'Bearer ' + key) return reject()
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
      console.log(summary(profile, page))
      response.writeHead(204).end()
    } catch {
      reject()
    }
  })

  function showPages() {
    for (const page of library.pages(profile)) console.log(summary(profile, page))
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
      const names = library.names()
      if (command === 'list') {
        console.log('Profiles: ' + names.map(n => n === profile ? '*' + n : n).join(', '))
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
