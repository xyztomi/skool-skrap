import assert from 'node:assert/strict'
import test from 'node:test'
import { openLibrary } from '../src/library/library'
import { temporaryHome } from './support/testTerminal'

test('switching away and back in another terminal invalidates the old activation', t => {
  const home = temporaryHome(t)
  const app = openLibrary(home)
  const peer = openLibrary(home)
  try {
    app.select('personal')
    const current = app.activation('personal')
    peer.select('personal')
    assert.ok(current())
    peer.select('work')
    peer.select('personal')
    assert.equal(current(), false)
    assert.ok(app.activation('personal')())
  } finally {
    peer.close()
    app.close()
  }
})

test('a busy download lock leaves other profiles accessible and can be reacquired', t => {
  const home = temporaryHome(t)
  const app = openLibrary(home)
  const peer = openLibrary(home)
  try {
    const release = app.lockDownloads('personal')
    assert.ok(release)
    try {
      assert.equal(peer.lockDownloads('personal'), undefined)
      const other = peer.lockDownloads('work')
      assert.ok(other)
      other()
    } finally {
      release()
    }
    const resume = peer.lockDownloads('personal')
    assert.ok(resume)
    resume()
  } finally {
    peer.close()
    app.close()
  }
})
