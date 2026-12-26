import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { validProfile } from './profile'

function identifier(value: unknown) {
  return typeof value === 'string' && /^[\w-]{1,128}$/.test(value)
}

function title(value: unknown, limit: number) {
  return value === null || (typeof value === 'string' && value.trim() &&
    value.length <= limit && !/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(value))
}

function selection(body: string, profile: string) {
  const data = JSON.parse(body)
  const { origin, community, course, lesson, courseTitle, lessonTitle, estimated } = data
  if (Object.keys(data).length !== 8 || data.profile !== profile ||
      origin !== 'https://www.skool.com' || !identifier(community) ||
      !(course === null || identifier(course)) || !(lesson === null || identifier(lesson)) ||
      !title(courseTitle, 140) || !title(lessonTitle, 180) || typeof estimated !== 'boolean' ||
      (!course && (courseTitle || lesson)) || (!lesson && lessonTitle)) return null

  const describe = (name: string | null, id: string | null) =>
    id ? (name || 'title unconfirmed') + ' [' + id + ']' : 'none selected'
  return [
    'Profile ' + profile, 'Community ' + community,
    'Course ' + describe(courseTitle, course), 'Lesson ' + describe(lessonTitle, lesson),
    estimated ? 'estimated — check in Firefox' : 'visible page only'
  ].join(' · ')
}

function listen(profile: string) {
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
      const summary = selection(body, profile)
      if (!summary || !key || authorization !== 'Bearer ' + key) return reject()
      key = ''
      console.log(summary)
      response.writeHead(204).end()
    } catch {
      reject()
    }
  })

  function pair() {
    const address = server.address()
    if (!address || typeof address === 'string') return
    key = randomBytes(16).toString('hex')
    console.log([profile, address.port, key].join(':'))
    console.log('Paste the code into the Firefox companion. Reopen or reload the add-on if unavailable.')
    console.log('Enter r to reconnect or q to cancel and quit.')
  }

  server.on('error', () => {
    console.error('Cannot start local pairing. Check loopback access and restart the terminal.')
    process.exitCode = 1
  })
  server.listen(0, '127.0.0.1', () => {
    const input = createInterface({ input: process.stdin, output: process.stdout })
    input.on('line', line => {
      if (line.trim() === 'r') pair()
      if (line.trim() === 'q') input.close()
    })
    input.on('close', () => {
      key = ''
      server.close()
      server.closeAllConnections()
      process.stdin.destroy()
    })
    pair()
  })
}

const [profile, ...extra] = process.argv.slice(2)
if (!profile || !validProfile(profile) || extra.length) {
  console.error('Use npm run share -- <lowercase-profile>')
  process.exitCode = 2
} else listen(profile)
