import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
// Only the fixture replaces the visible login window with an isolated
// Chromium instance. The server sets a persistent, synthetic sign-in cookie.
import { run } from './tui'
import { withProfile } from './session'

run((directory, visible, action, options) =>
  withProfile(
    directory,
    visible,
    async page => {
      await page.route('**/*', async route => {
        const url = route.request().url()
        if (url === 'https://www.skool.com/login' && visible) {
          const value = (await route.request().headerValue('cookie')) ? 'renewed' : 'yes'
          return route.fulfill({
            headers: { 'Set-Cookie': `fixture=${value}; Max-Age=600; Secure; HttpOnly; Path=/` },
            body: 'Signed in'
          })
        }
        const lesson = 'https://www.skool.com/demo/classroom/course?md='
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
        if (![lesson + 'privateLesson', lesson + 'expired'].includes(url)) return route.abort()
        const session = url.endsWith('expired') ? 'renewed' : 'yes'
        const signed = (await route.request().headerValue('cookie')) === 'fixture=' + session
        if (!signed) return route.fulfill({ status: 401 })
        return route.fulfill({
          contentType: 'text/html',
          body:
            '<div aria-roledescription="sortable"><a href="?md=' +
            new URL(url).searchParams.get('md') +
            '">Lesson</a></div>'
        })
      })
      return action(page)
    },
    { ...options, headless: true, executablePath: process.env.FIXTURE_CHROMIUM }
  )
)
