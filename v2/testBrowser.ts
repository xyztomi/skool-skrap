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
        const lesson = 'https://www.skool.com/demo/classroom/course?md='
        if (![lesson + 'privateLesson', lesson + 'expired'].includes(url)) return route.abort()
        const session = url.endsWith('expired') ? 'renewed' : 'yes'
        const signed = (await route.request().headerValue('cookie')) === 'fixture=' + session
        return route.fulfill({
          contentType: 'text/html',
          headers: visible ? { 'Set-Cookie': `fixture=${session}; Max-Age=600; Secure; HttpOnly; Path=/` } : {},
          body: signed ? '<h1 class="CourseMenuTopTitleText">Course</h1>' : '<input type="password">'
        })
      })
      return action(page)
    },
    { ...options, headless: true, executablePath: process.env.FIXTURE_CHROMIUM }
  )
)
