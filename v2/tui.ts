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
    const diagnostic = process.argv.slice(2).includes('--diagnostic')
    await runMenu(
      profile,
      library,
      connection(profile, launch, diagnostic ? line => console.log('Diagnostic · ' + line) : undefined, console.error),
      diagnostic
    )
  } finally {
    library.close()
  }
  // Exit normally once handles drain. A cancelled Chromium check may still
  // be waiting for a transport that never closes after the learner exits.
  setTimeout(() => process.exit(), 1000).unref()
}

if (require.main === module)
  run().catch(() => {
    console.error('Unable to run the terminal menu.')
    process.exitCode = 1
  })
