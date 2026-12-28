import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { checkCourse, courseUrl, profilePath, withProfile } from '../browser/session'

const root = join(homedir(), '.skool-skrap', 'profiles')
const usage = `npm run session -- list
npm run session -- login <profile> <course-url>
npm run session -- check <profile> <course-url>`

async function main(args: string[]) {
  const [action, name, input] = args
  if (action === 'list' && args.length === 1) {
    const entries = await readdir(root, { withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') return []
      throw error
    })
    const names = entries.filter(entry => entry.isDirectory()).map(entry => entry.name)
    console.log(names.sort().join('\n') || 'No local profiles.')
    return
  }
  if (args.length !== 3 || !['login', 'check'].includes(action)) {
    console.log(usage)
    process.exitCode = 2
    return
  }

  let directory: string
  let target: string
  try {
    directory = profilePath(root, name)
    target = courseUrl(input)
  } catch {
    console.error('Use a lowercase profile name and https://www.skool.com/<community>/classroom[/<course>]')
    process.exitCode = 2
    return
  }

  if (action === 'login') {
    if (!process.stdin.isTTY) throw new Error('Interactive terminal required')
    await withProfile(directory, true, async page => {
      await page.goto(target, { waitUntil: 'domcontentloaded' })
      const terminal = createInterface({ input: process.stdin, output: process.stdout })
      try {
        await terminal.question(
          'Sign in and open the classroom or course. Leave Chromium open and press Enter here to verify. '
        )
      } finally {
        terminal.close()
      }
    })
  }

  const result = await withProfile(directory, false, page => checkCourse(page, target))
  console.log(result)
  if (result !== 'course-visible' && result !== 'classroom-visible') process.exitCode = 1
}

main(process.argv.slice(2)).catch((error: NodeJS.ErrnoException) => {
  console.error(
    error.code === 'ENOENT'
      ? 'Missing profile or browser. Run login after installing Chromium.'
      : 'Could not complete the check. Use an interactive terminal for login, close other profile windows and check Chromium installation and network access.'
  )
  process.exitCode = 1
})
