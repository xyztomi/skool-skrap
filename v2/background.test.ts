import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { setImmediate as tick } from 'node:timers/promises'

test('the companion resumes the same tab after sign-in and reconnects with its installation identity', async () => {
  const sent: Record<string, unknown>[] = []
  const storage: Record<string, string> = {}
  const opened: string[] = []
  const removed: number[] = []
  const checks: (() => void)[] = []
  let receive: (message: object) => void = () => assert.fail()
  let disconnect = () => {}
  let alarm = () => {}
  const url = 'https://www.skool.com/demo/classroom/course?md=lesson'
  let current = 'https://www.skool.com/login'
  let allowed = true
  const browser = {
    alarms: {
      create() {},
      onAlarm: {
        addListener(fn: typeof alarm) {
          alarm = fn
        }
      }
    },
    runtime: {
      onStartup: { addListener() {} },
      connectNative(name: string) {
        assert.equal(name, 'skool_skrap')
        return {
          postMessage(message: object) {
            sent.push({ ...message })
          },
          onMessage: {
            addListener(fn: typeof receive) {
              receive = fn
            }
          },
          onDisconnect: {
            addListener(fn: typeof disconnect) {
              disconnect = fn
            }
          }
        }
      }
    },
    storage: { local: { get: async () => storage, set: async (values: object) => Object.assign(storage, values) } },
    permissions: { contains: async () => allowed },
    tabs: {
      async create(options: { url: string }) {
        opened.push(options.url)
        return { id: 14 }
      },
      async get() {
        return { id: 14, status: 'complete', url: current }
      },
      async update() {},
      async remove(id: number) {
        removed.push(id)
      }
    },
    scripting: {
      async executeScript(options: { target: { tabId: number }; func: (url: string) => string; args: [string] }) {
        assert.equal(options.target.tabId, 14)
        return [{ result: options.func(...options.args) }]
      }
    }
  }
  const fields = [false, true].map(visible => ({
    checkVisibility: () => visible,
    getClientRects: () => (visible ? [{}] : [])
  }))
  const location = {
    get href() {
      return current
    }
  }
  runInNewContext(readFileSync('firefox/background.js', 'utf8'), {
    browser,
    crypto,
    location,
    URL,
    document: { querySelector: () => fields[0], querySelectorAll: () => fields },
    setTimeout: (fn: () => void) => checks.push(fn)
  })
  await tick()
  assert.match(String(sent[0].installation), /^[a-f0-9]{64}$/)
  const task = { type: 'check', request: crypto.randomUUID(), profile: 'personal', url }
  receive({ ...task, url: url + '&other=1' })
  receive({ ...task, url: url.replace('.com', '.com.example') })
  receive(task)
  await tick()
  assert.deepEqual(opened, [url])
  const reply = { request: task.request, profile: 'personal', tab: 14 }
  assert.deepEqual(sent.slice(1), [
    { ...reply, type: 'opened' },
    { ...reply, type: 'signin' }
  ])
  current = url
  checks.shift()?.()
  await tick()
  assert.equal(sent.at(-1)?.type, 'signin')
  fields.pop()
  checks.shift()?.()
  await tick()
  assert.deepEqual(sent.at(-1), { ...reply, type: 'ready' })
  assert.deepEqual(removed, [14])
  receive(task)
  await tick()
  assert.deepEqual(opened, [url])
  disconnect()
  alarm()
  await tick()
  assert.deepEqual(sent.at(-1), sent[0])
  allowed = false
  receive({ ...task, request: crypto.randomUUID() })
  await tick()
  assert.equal(sent.at(-1)?.type, 'permission')
  assert.deepEqual(opened, [url])
  allowed = true
  checks.shift()?.()
  await tick()
  assert.equal(sent.at(-1)?.type, 'ready')
  assert.deepEqual(opened, [url, url])
})
