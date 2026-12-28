import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { connection } from '../src/browser/connection'
import { openLibrary } from '../src/library/library'
import { runMenu } from '../src/terminal/menu'
import { validProfile } from '../src/domain/profile'
import { withProfile } from '../src/browser/session'

// Keep these PTY markers independent of lesson titles and completion bars.
// The media engine reports Progress only for measured downloading events.
function transferEvent(line: string) {
  if (line.startsWith('Progress · Part 1 · ')) console.log('\x1edownloading')
  if (line === 'Transfer interrupted') console.log('\x1einterrupted')
}

// The driver starts a new terminal for each restart. Only the selected profile
// may reuse a real grant. All library writes and other profiles stay disposable.
async function run(directory: string, launch: typeof withProfile) {
  const root = join(homedir(), '.skool-skrap')
  const source = new DatabaseSync(join(root, 'library.sqlite'), { readOnly: true })
  try {
    // Older libraries have no revision column. Verification never migrates them.
    const selected = source.prepare('SELECT * FROM selection')
    const { profile, revision } = selected.get() ?? {}
    if (typeof profile !== 'string' || !validProfile(profile)) throw new Error()
    const library = openLibrary(join(directory, 'state'))
    try {
      if (!library.selected()) {
        library.select(profile)
        library.saveSettings(profile, { destination: join(directory, 'videos'), maxHeight: 480 })
      }
      if (library.selected() !== profile) throw new Error()
      await runMenu(library, name => {
        const current = library.activation(name)
        function active() {
          const row = selected.get()
          return current() && row?.profile === profile && row?.revision === revision
        }
        return connection(name, launch, transferEvent, undefined, active, name === profile ? root : directory)
      })
    } finally {
      library.close()
    }
  } finally {
    source.close()
  }
}

export function verificationMenu(directory: string, launch = withProfile) {
  run(directory, launch).catch(() => {
    console.error('Verification profile unavailable.')
    process.exitCode = 1
  })
}

if (require.main === module) verificationMenu(process.argv[2])
