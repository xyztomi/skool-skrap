import { connection } from '../browser/connection'
import { withProfile } from '../browser/session'
import { openLibrary } from '../library/library'
import { runMenu } from '../terminal/menu'

export async function run(launch = withProfile) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error('Run npm run tui in an interactive terminal.')
    process.exitCode = 1
    return
  }
  const library = openLibrary()
  try {
    if (!library.selected()) library.select('personal')
    const diagnostic = process.argv.slice(2).includes('--diagnostic')
    const report = diagnostic ? (line: string) => console.log('Diagnostic · ' + line) : undefined
    await runMenu(
      library,
      profile => connection(profile, launch, report, console.error, library.activation(profile)),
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
