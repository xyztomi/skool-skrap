import assert from 'node:assert/strict'
import test from 'node:test'
import { connection } from '../src/browser/connection'
import { openLibrary } from '../src/library/library'
import { downloadSelection } from '../src/terminal/download'
import { recoverySnapshot } from '../src/terminal/menu'
import { temporaryHome } from './support/testTerminal'

test('a delayed Resume cannot retry a lesson another terminal marked failed', async t => {
  const home = temporaryHome(t)
  const library = openLibrary(home)
  const peer = openLibrary(home)
  t.after(() => {
    peer.close()
    library.close()
  })
  const profile = 'personal'
  library.select(profile)
  const selection = library.confirmDownload(
    profile,
    { community: 'demo', course: 'abc', title: 'Course' },
    [{ id: 'first', number: 1, title: 'First' }],
    { destination: home }
  )
  const release = peer.lockDownloads(profile)
  assert.ok(release)
  try {
    peer.record(selection.items[0].download, 'active')
    assert.equal(recoverySnapshot(library, profile, selection), 'busy')
    peer.record(selection.items[0].download, 'failed')
  } finally {
    release()
  }
  const snapshot = recoverySnapshot(library, profile, selection)
  assert.ok(snapshot && snapshot !== 'busy')
  assert.equal(snapshot.selection.items[0].status, 'failed')
  assert.equal(snapshot.counts.failed, 1)
  assert.equal(snapshot.counts.pending, 0)
  const session = connection(profile, undefined, undefined, undefined, library.activation(profile), home)
  await downloadSelection(session, library, profile, selection, () => assert.fail('Unexpected transfer'), 'pending')
  assert.equal(selection.items[0].status, 'failed')
  assert.equal(library.totals(profile, selection.run)?.failed, 1)
})
