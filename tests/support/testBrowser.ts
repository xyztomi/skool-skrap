import { classroomLayout, classroomTile } from './browserFixtures'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
// Only the fixture replaces the visible login window with an isolated
// Chromium instance. The server sets a persistent, synthetic sign-in cookie.
import { run } from '../../src/cli/tui'
import { verificationMenu } from '../../scripts/verifyLive'
import { withProfile } from '../../src/browser/session'

const hydration = '<script>history.replaceState({}, "", location.href)</script>'

const launch: typeof withProfile = (directory, visible, action, options) =>
  withProfile(
    directory,
    visible,
    async page => {
      let reload = false
      await page.route('**/*', async route => {
        const url = route.request().url()
        if (url === 'https://www.skool.com/login' && visible) {
          const value = (await route.request().headerValue('cookie')) ? 'renewed' : 'yes'
          return route.fulfill({
            headers: { 'Set-Cookie': `fixture=${value}; Max-Age=600; Secure; HttpOnly; Path=/` },
            body: 'Signed in'
          })
        }
        if (url.endsWith('/classroom/accordion'))
          return route.fulfill({
            contentType: 'text/html',
            body: `<aside><div data-section-id="a"><button aria-expanded="true">Start</button><a href="?md=first">First</a></div>
          <div data-section-id="b"><button aria-expanded="false">End</button><a href="?md=last">Last</a></div></aside>
          <script>
            const buttons = document.querySelectorAll('button')
            buttons.forEach(button => button.onclick = () => {
              buttons.forEach(item => item.ariaExpanded = String(item === button))
            })
          </script>`
          })
        if (url.endsWith('/classroom/shell')) {
          if (reload) return route.fulfill({ status: 401, contentType: 'text/html', body: 'Expired' })
          reload = true
          return route.fulfill({
            contentType: 'text/html',
            body: '<script>setTimeout(()=>location.reload(),200)</script>'
          })
        }
        if (url.endsWith('/classroom/reload')) {
          if (reload)
            return route.fulfill({
              status: 403,
              contentType: 'text/html',
              body: '<aside><a href="?md=stale">Stale</a></aside>'
            })
          reload = true
          return route.fulfill({
            contentType: 'text/html',
            body: '<aside><a href="?md=stale">Stale</a></aside><script>setTimeout(()=>location.reload(),200)</script>'
          })
        }
        if (url.startsWith('https://www.skool.com/partial/classroom')) {
          const body = url.endsWith('classroom')
            ? '<div class="CourseCard" style="width:200px;height:80px"></div>'
            : existsSync(join(homedir(), 'release'))
              ? '<aside><a href="?md=late">Found</a></aside>'
              : '<div data-section-id="empty"><h3>Empty</h3></div>'
          return route.fulfill({ contentType: 'text/html', body })
        }
        const tiles = 'https://www.skool.com/tiles/classroom'
        if (url === tiles || url === tiles + '/abcd1234') {
          if (!(await route.request().headerValue('cookie'))) return route.fulfill({ status: 401 })
          const currentGroup = { id: 'a'.repeat(32), name: 'tiles' }
          const id = 'b'.repeat(32)
          const metadata = { hasAccess: 1, title: 'Synthetic basics', coverImage: 'https://assets.invalid/cover.png' }
          const allCourses = [
            { id, rootId: id, name: 'abcd1234', groupId: currentGroup.id, unitType: 'course', metadata }
          ]
          const data = JSON.stringify({ props: { pageProps: { currentGroup, allCourses } } })
          const body =
            url === tiles
              ? `${classroomTile({ metadata })}<script id="__NEXT_DATA__" type="application/json">${data}</script>`
              : `<script>history.replaceState({}, "", "?md=first")</script>
                <aside><a href="?md=first">Introduction</a><a href="?md=last">Conclusion</a></aside>`
          return route.fulfill({ contentType: 'text/html', body })
        }
        const lesson = 'https://www.skool.com/demo/classroom/abc?md='
        const classroom = 'https://www.skool.com/demo/classroom'
        if (url === classroom + '/long') {
          const links = ['first', 'broken', 'unknown', 'reading'].map(
            id => `<a href="?md=${id}">${'Long title '.repeat(14)}${id}</a>`
          )
          return route.fulfill({
            contentType: 'text/html',
            body:
              '<h1 class="CourseMenuTopTitleText">Sample course</h1><aside>' + links.join('') + '</aside>' + hydration
          })
        }
        if (url === classroom + '/batch' || url.startsWith(classroom + '/batch?md=')) {
          const cookie = await route.request().headerValue('cookie')
          if (!cookie || (existsSync(join(homedir(), 'expire-batch')) && cookie !== 'fixture=renewed'))
            return route.fulfill({ status: 401 })
          const id = new URL(url).searchParams.get('md')
          if (id === 'last' && existsSync(join(homedir(), 'expire-last'))) return route.fulfill({ status: 401 })
          if (id === 'broken' && existsSync(join(homedir(), 'deny-broken'))) return route.fulfill({ status: 403 })
          const outline = `<h1 class="CourseMenuTopTitleText">Sample course</h1>
            <aside><div data-section-id="start"><h3>Basics</h3>
              <a href="?md=first">Intro/One</a>
              <a href="?md=broken">Broken</a>
              <a href="?md=unknown">Unknown</a>
              <a href="?md=reading">Reading</a>
              <a href="?md=last">Intro:One</a>
            </div>
              <div data-rbd-draggable-id="setModule-99">Not discovered</div>
            </aside>`
          let player = ''
          if (id === 'reading') player = '<article data-lesson-id="reading" data-video-status="none">Text</article>'
          else if (id === 'unknown' && !existsSync(join(homedir(), 'release')))
            player = '<article data-lesson-id="unknown"><video src="/movie.webm"></video></article>'
          else if (id)
            player = `<article data-lesson-id="${id}">
              <mux-player playback-id="${id}" custom-domain="fixture.invalid">Video</mux-player></article>
              <script>fetch('https://stream.fixture.invalid/${id}.m3u8?token=signedSecret', {mode:'no-cors'})</script>`
          return route.fulfill({ contentType: 'text/html', body: outline + hydration + player })
        }
        if (url === classroom || url === classroom + '/abc') {
          if (!(await route.request().headerValue('cookie'))) return route.fulfill({ status: 401 })
          const final = '<div data-lesson-id="end">Finale</div>'
          const body =
            url === classroom
              ? '<a href="/demo/classroom/abc">Course</a><div class="CourseCard" style="width:200px;height:80px"></div>'
              : existsSync(join(homedir(), 'missing'))
                ? '<aside><a href="?md=new">New</a></aside>'
                : existsSync(join(homedir(), 'changed'))
                  ? '<aside><a href="?md=end">Updated</a><a href="?md=example">Welcome</a></aside>'
                  : classroomLayout('sections.html').replace(
                      '<div data-rbd-draggable-id="module-7">',
                      final + '<div data-rbd-draggable-id="module-7">'
                    )
          const resume = url === classroom ? '' : '<script>history.replaceState({}, "", "?md=example")</script>'
          return route.fulfill({ contentType: 'text/html', body: body + resume + hydration })
        }
        if (url === classroom + '/collapsed?md=second' || url === classroom + '/collapsed')
          return route.fulfill({
            contentType: 'text/html',
            body: `<aside><div data-section-id="start"><button aria-expanded="false"
            onclick="this.ariaExpanded='true'; this.nextElementSibling.hidden=false">Basics</button>
            <div hidden><a href="?md=first">Welcome</a><a href="?md=second">Welcome</a></div>
          </div></aside>`
          })
        if (url === lesson + 'held') {
          console.log('Fixture waiting')
          while (!existsSync(join(homedir(), 'release'))) await delay(50)
          return route.fulfill({ contentType: 'text/html', body: '<h1 class="CourseMenuTopTitleText">Course</h1>' })
        }
        if (url === lesson + 'moved')
          return route.fulfill({
            contentType: 'text/html',
            body: '<script>history.replaceState(null, "", "?md=other")</script><h1 class="CourseMenuTopTitleText">Course</h1>'
          })
        if (url.includes('privatePlayback') && process.env.FIXTURE_LESSON === 'lookup-reset')
          return route.abort('connectionreset')
        if (url.startsWith('https://stream.fixture.invalid/'))
          return route.fulfill({
            status: url.includes('privatePlayback')
              ? process.env.FIXTURE_LESSON === 'lookup-failed'
                ? 500
                : process.env.FIXTURE_LESSON === 'lookup-missing'
                  ? 404
                  : 200
              : 200,
            contentType: 'application/vnd.apple.mpegurl',
            body: '#EXTM3U'
          })
        if (url === lesson + 'privateVideo') {
          if ((await route.request().headerValue('cookie')) !== 'fixture=yes') return route.fulfill({ status: 401 })
          const outline = classroomLayout('sortable-flat.html').replace('?md=example', '?md=privateVideo')
          // Change the page only on the fresh request after confirmation.
          const scenario = process.env.FIXTURE_LESSON
          if (existsSync(join(homedir(), 'confirmed'))) {
            if (scenario === 'access-denied') return route.fulfill({ status: 403 })
            const alternate: Record<string, string> = {
              'wrong-id': '<script>history.replaceState({}, "", "?md=other")</script>',
              'missing-source': '<article data-lesson-id="other"><video src="/unrelated.mp4"></video></article>',
              'no-video': '<article data-lesson-id="privateVideo" data-video-status="none">Text</article>',
              unsupported: '<article data-lesson-id="privateVideo"><video src="/movie.webm"></video></article>'
            }
            if (scenario && Object.hasOwn(alternate, scenario))
              return route.fulfill({
                contentType: 'text/html',
                body: outline + hydration + alternate[scenario]
              })
          }
          return route.fulfill({
            contentType: 'text/html',
            body:
              outline +
              hydration +
              `
              <article><button class="skool-mux-attachment" onclick="initialize(this)">Video</button></article>
              <script>
                function initialize(button) {
                  button.outerHTML = '<mux-player playback-id="privatePlayback" custom-domain="fixture.invalid">Video</mux-player>'
                  fetch('https://stream.fixture.invalid/preview.m3u8', {mode:'no-cors'})
                  setTimeout(() => fetch('https://stream.fixture.invalid/privatePlayback.m3u8?token=signedSecret',
                    {mode:'no-cors'}), 200)
                }
              </script>`
          })
        }
        if (![lesson + 'privateLesson', lesson + 'expired'].includes(url)) return route.abort()
        const session = url.endsWith('expired') ? 'renewed' : 'yes'
        const signed = (await route.request().headerValue('cookie')) === 'fixture=' + session
        if (!signed) return route.fulfill({ status: 401 })
        return route.fulfill({
          contentType: 'text/html',
          body:
            classroomLayout('sortable-flat.html').replace(
              '?md=example',
              url.endsWith('expired') ? '?md=expired' : '?md=privateLesson'
            ) + hydration
        })
      })
      const result = await action(page)
      const stall = join(homedir(), 'stall')
      if (existsSync(stall)) {
        console.log('Fixture closing')
        while (existsSync(stall)) await delay(50)
      }
      return result
    },
    { ...options, headless: true, executablePath: process.env.FIXTURE_CHROMIUM }
  )

if (process.argv[2] === '--verify') verificationMenu(process.argv[3], launch)
else run(launch)
