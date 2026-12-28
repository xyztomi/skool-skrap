import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { chromium } from 'patchright'
import { connection } from '../src/browser/connection'
import { generateDash, generateHls, generateVideo, serveMedia, verifyOffline } from './support/mediaFixture'
import type { withProfile } from '../src/browser/session'

const target = { community: 'demo', course: 'abc', lesson: 'example' }

async function fixture(t: TestContext, content: () => string) {
  const original = process.env.HOME
  const home = mkdtempSync(join(tmpdir(), 'lesson-'))
  process.env.HOME = home
  t.after(() => {
    if (original === undefined) delete process.env.HOME
    else process.env.HOME = original
    rmSync(home, { recursive: true, force: true })
  })
  assert.equal(homedir(), home)
  mkdirSync(join(home, '.skool-skrap'))
  writeFileSync(join(home, '.skool-skrap', 'chromium-demo'), 'grant')
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const launch: typeof withProfile = async (directory, visible, run) => {
    assert.equal(directory, join(home, '.skool-skrap', 'chromium', 'demo'))
    assert.equal(visible, false)
    const page = await browser.newPage()
    let count = 0
    let release: () => void = () => {}
    const denied = new Promise<void>(resolve => {
      release = resolve
    })
    await page.route('**/*', async route => {
      if (route.request().url().endsWith('/overlap.m3u8')) {
        if (++count === 1) {
          await denied
          return route.fulfill({ status: 200, body: '#EXTM3U' })
        }
        await route.fulfill({ status: 403 })
        release()
        return
      }
      return route.request().isNavigationRequest()
        ? route.fulfill({
            contentType: 'text/html',
            body: '<aside><a data-lesson-id="example" href="?md=example">Lesson</a></aside>' + content()
          })
        : route.fulfill({
            status: route.request().url().includes('expired.mp4')
              ? 410
              : route.request().url().includes('unauthorized')
                ? 401
                : route.request().url().includes('denied')
                  ? 403
                  : 200,
            contentType: 'application/vnd.apple.mpegurl',
            body: '#EXTM3U'
          })
    })
    try {
      return await run(page)
    } finally {
      await page.close()
    }
  }
  const diagnostics: string[] = []
  const profile = connection('demo', launch, line => diagnostics.push(line))
  return {
    diagnostics,
    home,
    profile,
    save: (signal = new AbortController().signal) => profile.downloadConfirmed(target, home, signal)
  }
}

test('pass only the lesson player’s delayed master playlist to yt-dlp', async t => {
  const assets = generateHls()
  assets.set(
    'lesson123.m3u8',
    Buffer.from(
      '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100000\nmissing.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nstream.m3u8\n'
    )
  )
  const { server, url } = await serveMedia(assets, 'lesson123.m3u8')
  t.after(() => server.close())
  const { home, save } = await fixture(
    t,
    () => `
    <script>fetch('/preview.mp4')</script>
    <main data-lesson-id="example"><video preload="none" src="${url}?token=private"></video></main>
    <script>
      fetch('/ad.m3u8')
      setTimeout(()=>fetch('${url}?token=private',{mode:'no-cors'}),900)
    </script>`
  )
  assert.equal(await save(), 'saved')
  await verifyOffline(server, join(home, 'video.mp4'))
})

test('rediscover an expired direct MP4 once with a fresh authorized page', async t => {
  const { server, url } = await serveMedia(new Map([['fresh.mp4', generateVideo()]]), 'fresh.mp4')
  t.after(() => server.close())
  let visits = 0
  const { save } = await fixture(
    t,
    () =>
      `<main data-lesson-id="example"><video src="${++visits === 1 ? '/expired.mp4' : url}?sig=secret"></video></main>`
  )
  assert.equal(await save(), 'saved')
  assert.equal(visits, 2)
})

test('reject unsupported formats, ambiguous players and restricted playback without guessing from other requests', async t => {
  let body = '<video src="/movie.webm"></video>'
  const { save } = await fixture(t, () => '<main data-lesson-id="example">' + body + '</main>')
  assert.equal(await save(), 'unsupported')
  body = '<video src="/one.mp4"></video><video src="/two.mp4"></video>'
  assert.equal(await save(), 'ambiguous')
  body = '<video data-drm src="/movie.mpd"></video>'
  assert.equal(await save(), 'restricted')
  body = '<video src="/unauthorized.mp4"></video>'
  assert.equal(await save(), 'player-auth-required')
  body = '<video src="/denied.mpd?secret"></video><script>fetch("/denied.mpd?secret")</script>'
  assert.equal(await save(), 'player-denied')
  body = '<div data-lesson-id="example" data-video-status="none">Text only</div>'
  assert.equal(await save(), 'no-video')
})

test('initialize only the visible attachment and honor the matching player denial', async t => {
  const { save } = await fixture(
    t,
    () => `
    <article><button class="skool-mux-attachment" onclick="initialize()">Video</button></article>
    <script>
      function initialize(){
        document.querySelector('button').outerHTML = '<mux-player playback-id="lesson123" custom-domain="example.org">Lesson</mux-player>'
        fetch('https://stream.other.org/lesson123.m3u8',{mode:'no-cors'})
        setTimeout(()=>fetch('https://stream.example.org/lesson123.m3u8?denied',{mode:'no-cors'}),250)
      }
    </script>`
  )
  assert.equal(await save(), 'player-denied')
})

test('ignore stale preloads from before player initialization and never play the lesson', async t => {
  const { save } = await fixture(
    t,
    () => `
    <article><button class="skool-mux-attachment" onclick="initialize()">Video</button></article>
    <script>
      fetch('https://stream.mux.com/lesson123.m3u8?old',{mode:'no-cors'})
      function initialize(){
        document.querySelector('button').outerHTML = '<mux-player playback-id="lesson123">Lesson</mux-player>'
        const video=document.createElement('video')
        video.play().then(()=>{if(video.paused) fetch('https://stream.mux.com/lesson123.m3u8?denied',{mode:'no-cors'})})
      }
    </script>`
  )
  assert.equal(await save(), 'player-denied')
})

test('missing requests remain unresolved and cancellation or disconnect ends the task', async t => {
  let loaded = () => {}
  const { save, profile } = await fixture(t, () => {
    loaded()
    return '<main data-lesson-id="other"><video src="/other.mp4"></video></main><script>fetch("/part.mp4")</script>'
  })
  assert.equal(await save(), 'lookup-timeout')
  const controller = new AbortController()
  loaded = () => setTimeout(() => controller.abort(), 750)
  assert.equal(await save(controller.signal), 'cancelled')
  loaded = () => setTimeout(() => profile.disconnect(), 750)
  assert.equal(await save(), 'cancelled')
  assert.equal(await save(), 'login-required')
})

test('a temporary lesson redirect during lookup invalidates the whole task', async t => {
  const { save } = await fixture(
    t,
    () => `
    <main data-lesson-id="example"><video src="/movie.mp4"></video></main>
    <script>setTimeout(()=>{history.pushState({},'', '?md=other');history.back()},700)</script>`
  )
  assert.equal(await save(), 'redirected')
})

test('an expired source cannot retry again or transfer under a changed lesson', async t => {
  let visits = 0
  const { save } = await fixture(t, () => {
    visits++
    if (visits === 4) return "<script>history.replaceState({},'', '?md=other')</script>"
    return '<main data-lesson-id="example"><video src="/expired.mp4"></video></main>'
  })
  assert.equal(await save(), 'expired')
  assert.equal(visits, 2)
  assert.equal(await save(), 'redirected')
  assert.equal(visits, 4)
})

test('download the DASH manifest and ignore individual MP4 fragments', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'dash-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const { server, url } = await serveMedia(generateDash(directory), 'private.mpd')
  t.after(() => server.close())
  const { home, save } = await fixture(
    t,
    () => `
    <main data-lesson-id="example"><video preload="none" src="${url}?token=private"></video></main>
    <script>
      fetch('/init.mp4')
      fetch('${url}?token=private',{mode:'no-cors'})
    </script>`
  )
  assert.equal(await save(), 'saved')
  await verifyOffline(server, join(home, 'video.mp4'))
})

test('a late response cannot overwrite a newer refusal for the same playlist', async t => {
  const { save } = await fixture(
    t,
    () => `
    <main data-lesson-id="example"><video preload="none" src="/overlap.m3u8"></video></main>
    <script>fetch('/overlap.m3u8',{cache:'no-store'});fetch('/overlap.m3u8',{cache:'no-store'})</script>`
  )
  assert.equal(await save(), 'player-denied')
})

test('reject a Mux player outside the initialized lesson container', async t => {
  const { save } = await fixture(
    t,
    () => `
    <article><button class="skool-mux-attachment" onclick="initialize()">Video</button></article>
    <script>
      function initialize(){
        document.querySelector('button').remove()
        document.body.insertAdjacentHTML('beforeend','<mux-player playback-id="other">Other</mux-player>')
        fetch('https://stream.mux.com/other.m3u8?denied',{mode:'no-cors'})
      }
    </script>`
  )
  assert.equal(await save(), 'ambiguous')
})

test('suppress native autoplay inside a closed player shadow root', async t => {
  const { save } = await fixture(
    t,
    () => `
    <main data-lesson-id="example"><mux-player playback-id="lesson123">Lesson</mux-player></main>
    <script>
      const root=document.querySelector("mux-player").attachShadow({mode:"closed"})
      const video=document.createElement('video')
      video.autoplay=true
      root.append(video)
      setTimeout(()=>{
        if(!video.autoplay && video.paused) fetch('https://stream.mux.com/lesson123.m3u8?denied',{mode:'no-cors'})
      },100)
    </script>`
  )
  assert.equal(await save(), 'player-denied')
})

test('a permitted browser playlist can still refuse a separate download without invalidating the profile', async t => {
  const { server, url } = await serveMedia(new Map(), 'master.m3u8')
  t.after(() => server.close())
  server.removeAllListeners('request')
  let status = 403
  let credentials = false
  server.on('request', (request, response) => {
    credentials ||= Boolean(request.headers.authorization || request.headers.cookie || request.headers.referer)
    response.writeHead(status).end()
  })
  let visits = 0
  const { home, profile, save, diagnostics } = await fixture(t, () => {
    visits++
    const policy = visits === 1 ? 'no-referrer' : 'unsafe-url'
    return `<main data-lesson-id="example">
      <video preload="none" src="${url}?token=private"></video>
      <script>fetch('${url}?token=private',{mode:'no-cors',referrerPolicy:'${policy}'})</script>
    </main>`
  })
  assert.equal(await save(), 'download-denied')
  assert.ok(diagnostics.includes('Media discovery'))
  assert.ok(diagnostics.includes('Media transfer'))
  assert.ok(!diagnostics.includes('Video verification'))
  assert.doesNotMatch(diagnostics.join(' '), /private|master\.m3u8|127\.0\.0\.1|example|https?:/i)
  status = 401
  assert.equal(await save(), 'download-auth-required')
  assert.equal(visits, 2)
  assert.equal(credentials, false)
  assert.equal(profile.state(), 'connected')
  assert.equal(existsSync(join(home, 'video.mp4')), false)
})

test('preserve the public Skool referrer only when present on the matched lesson request', async t => {
  const { server, url } = await serveMedia(generateHls(), 'stream.m3u8')
  t.after(() => server.close())
  const observed: boolean[] = []
  let privateHeaders = false
  server.on('request', request => {
    observed.push(request.headers.referer === 'https://www.skool.com/')
    privateHeaders ||= Boolean(request.headers.authorization || request.headers.cookie)
  })
  const { save } = await fixture(
    t,
    () => `
    <main data-lesson-id="example"><video preload="none" src="${url}?token=private"></video></main>
    <script>
      fetch('${url}?token=private',{mode:'no-cors',referrerPolicy:'origin'})
      fetch('/other.m3u8',{referrerPolicy:'no-referrer'})
    </script>`
  )
  assert.equal(await save(), 'saved')
  assert.ok(observed.length > 1)
  assert.ok(observed.every(Boolean))
  assert.equal(privateHeaders, false)
})

test('keep autoplay disabled while reviewing a lesson before confirmation', async t => {
  const { profile } = await fixture(t, () => '<video muted autoplay></video>')
  let autoplay: boolean | undefined
  const result = await profile.inspect(target, new AbortController().signal, async page => {
    autoplay = await page.evaluate(() => document.querySelector('video')?.autoplay)
  })
  assert.equal(typeof result, 'object')
  assert.equal(autoplay, false)
})
