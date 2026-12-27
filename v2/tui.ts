import { connection } from './connection'
import { withProfile } from './session'
import { openLibrary } from './library'
import { validProfile } from './profile'
import { runMenu } from './menu'

export async function run(launch = withProfile) {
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
    await runMenu(
      profile,
      library.pages(profile).length,
      connection(
        profile,
        launch,
        process.argv.slice(2).includes('--diagnostic') ? line => console.log('Diagnostic · ' + line) : undefined
      )
    )
  } finally {
    library.close()
  }
}

if (require.main === module)
  run().catch(() => {
    console.error('Unable to run the terminal menu.')
    process.exitCode = 1
  })
