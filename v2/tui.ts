import { firefox } from './connection'
import { openLibrary } from './library'
import { validProfile } from './profile'
import { runMenu } from './menu'

async function run() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error('Run npm run tui in an interactive terminal.')
    process.exitCode = 1
    return
  }
  const library = openLibrary()
  try {
    const profile = library.selected() ?? 'personal'
    if (!validProfile(profile)) throw new Error('Invalid profile')
    library.select(profile)
    await runMenu(profile, library.pages(profile).length, firefox(library, profile))
  } finally {
    library.close()
  }
}

run().catch(() => {
  console.error('Unable to run the terminal menu.')
  process.exitCode = 1
})
