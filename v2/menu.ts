import { heading, highlight, success, warning, muted, failure, row } from './terminal'
import { browse, recoveryOptions, preview, type Library } from './selection'
import { targetUrl, type Target } from './target'
import { promptTarget } from './promptTarget'
import { editSettings } from './settings'

import { downloadSelection } from './download'
import type { Connection } from './connection'

async function verify(connection: Connection, target: Target, mode: 'automatic' | 'saved' | 'login') {
  const { select } = await import('@clack/prompts')
  const controller = new AbortController()
  const { stdin } = process
  const raw = stdin.isRaw
  const cancel = () => controller.abort()
  function listen() {
    console.log(row(heading('Checking Chromium'), muted('Any key to cancel')))
    stdin.setRawMode(true)
    stdin.once('data', cancel)
    stdin.resume()
  }
  function stop() {
    stdin.off('data', cancel)
    stdin.pause()
    stdin.setRawMode(raw)
  }
  async function signIn() {
    stop()
    const result = await select({
      message: 'Finish signing in to Skool in Chromium. Leave the window open.',
      options: [
        { value: 'continue', label: 'Continue' },
        { value: 'back', label: 'Back' }
      ]
    })
    if (result !== 'continue') return false
    listen()
    return true
  }
  listen()
  try {
    return await connection.check(
      target,
      controller.signal,
      mode === 'login' ? signIn : mode === 'saved' ? 'saved' : undefined
    )
  } finally {
    stop()
  }
}

const recovery = {
  'grant-error': 'Restore access to the Chromium authorization file in ~/.skool-skrap/ and retry.',
  network: 'Check your network connection and retry.',
  permissions: 'Restore owner-only write access to ~/.skool-skrap/chromium/ and your profile, then retry.',
  missing: 'Run npx patchright install chromium, then retry.',
  unavailable: 'Close other windows for this Chromium profile and retry.',
  'access-denied': 'Check your course access in Skool.',
  'lesson-missing': 'Lesson ID missing from the visible outline. Retry or check the link.',
  unverified: 'Unknown layout. Retry with --diagnostic.',
  redirected: 'Skool opened a different page. Check the target link.',
  'http-error': 'Skool returned an error. Try again later.',
  saved: 'Chromium has a saved profile. Check it to reconnect.',
  cancelled: 'Check cancelled.',
  'login-required': 'Chromium needs sign-in.'
}

const downloadRecovery = {
  ...recovery,
  'player-auth-required': 'The browser player received HTTP 401. Check whether this video plays in Skool.',
  'player-denied': 'The browser player received HTTP 403. Check video access with the course owner.',
  cancelled: 'Download cancelled.',
  'no-video': 'This lesson has no video.',
  'lookup-failed': 'Media lookup failed. The video provider returned an error. Try again later.',
  'lookup-timeout': 'No matching media request was confirmed. Refresh the lesson.',
  ambiguous: 'Multiple players or sources matched. Check the lesson.',
  unsupported: 'The player uses an unsupported format. Ask the owner for an MP4 copy.',
  restricted: 'This video is restricted. Ask the owner for a downloadable copy.',
  'download-denied': 'The provider denied the download (HTTP 403). Ask the owner for a downloadable copy.',
  'download-auth-required': 'The download requires separate authorization (HTTP 401). Check with the owner.',
  'missing-tool': 'Check yt-dlp and FFmpeg on PATH.',
  'destination-error': 'Check available space and write access or choose another destination.',
  'no-format': 'No format fits this limit. Choose another quality or go back.',
  'transfer-failed': 'Transfer failed. Check the connection and try again.',
  'processing-failed': 'FFmpeg could not process or decode this video. Check FFmpeg and free disk space.',
  expired: 'The source expired again. Refresh the lesson.'
}

async function downloadFromUrl(
  connection: Connection,
  library: Library,
  profile: string,
  diagnostic: boolean,
  pending?: Target,
  returnTo?: Target
) {
  const { select } = await import('@clack/prompts')
  const download: Parameters<typeof preview>[3] = (course, lessons, settings) =>
    downloadSelection(connection, library, profile, course, lessons, settings, outcome => {
      if (diagnostic) console.log('Diagnostic · Download outcome · ' + outcome)
      if (outcome !== 'saved')
        console.log((outcome === 'no-video' || outcome === 'cancelled' ? warning : failure)(downloadRecovery[outcome]))
    })

  // A library visit can temporarily cover the URL the learner wants to retry.
  function discard(current: Target) {
    return returnTo && targetUrl(returnTo) !== targetUrl(current) ? returnTo : undefined
  }
  while (true) {
    if (pending) {
      const state = connection.state()
      let result =
        state === 'connected'
          ? await verify(connection, pending, 'automatic')
          : state === 'grant-error'
            ? state
            : connection.saved()
              ? ('saved' as const)
              : ('login-required' as const)
      while (true) {
        if (typeof result === 'object') {
          const action = await preview(library, profile, result, download)
          if (action === 'discard') return discard(pending)
          if (action === 'replace') break
          if (typeof action === 'object') pending = action
          else if (action !== 'refresh') return returnTo ?? pending
          result = connection.state() === 'connected' ? await verify(connection, pending, 'automatic') : 'saved'
          continue
        }
        const scope = pending.lesson ? 'Lesson' : pending.course ? 'Course' : 'Classroom'
        const next = await select({
          message: heading(scope + ' link kept') + '\n' + warning(recovery[result]),
          options: [
            ...(connection.state() === 'disconnected' &&
            connection.saved() &&
            result !== 'login-required' &&
            result !== 'cancelled'
              ? [{ label: 'Check saved profile', value: 'saved' }]
              : []),
            ...(result === 'login-required' || result === 'saved'
              ? [{ label: 'Sign in with Chromium', value: 'login' }]
              : []),
            ...recoveryOptions(connection.state() === 'connected')
          ]
        })
        if (next === 'discard') return discard(pending)
        if (next === 'replace') break
        if (next === 'refresh') {
          result = await verify(connection, pending, 'automatic')
          continue
        }
        if (next !== 'login' && next !== 'saved') return returnTo ?? pending
        result = await verify(connection, pending, next)
      }
    }
    const target = await promptTarget()
    if (target) {
      pending = target
      returnTo = undefined
    } else if (!pending) return
  }
}

export async function runMenu(profile: string, library: Library, connection: Connection, diagnostic = false) {
  const { select, isCancel, outro, updateSettings } = await import('@clack/prompts')
  updateSettings({ withGuide: false })
  const screens = ['Download from URL', 'My Library', 'Resume Downloads', 'Profiles', 'Settings', 'Exit']
  let pending: Target | undefined
  while (true) {
    const state = connection.state()
    const connected = state === 'connected'
    const status = state === 'grant-error' ? recovery[state] : 'Chromium ' + state
    const action = await select({
      message: row(heading('Skool Skrap'), highlight(profile), connected ? success(status) : warning(status)),
      options: screens.map(label => ({ label, value: label }))
    })
    if (isCancel(action) || action === 'Exit') break
    console.log()
    if (action === 'Download from URL') {
      pending = await downloadFromUrl(connection, library, profile, diagnostic, pending)
    } else if (action === 'Settings') {
      const settings = await editSettings(library.settings(profile), 'defaults')
      if (settings) library.saveSettings(profile, settings)
    } else if (action === 'My Library') {
      const target = await browse(library, profile)
      if (target) pending = await downloadFromUrl(connection, library, profile, diagnostic, target, pending)
    } else {
      const next = await select({
        message:
          action === 'Profiles'
            ? `Active profile: ${profile}. ${connected ? 'Chromium connected.' : 'Sign in from Download from URL.'}`
            : 'No downloads to resume.',
        options: [
          { label: 'Back', value: 'back' },
          ...(action === 'Profiles' && connected ? [{ label: 'Disconnect Chromium', value: 'disconnect' }] : [])
        ]
      })
      if (next === 'disconnect' && !connection.disconnect()) console.log(recovery['grant-error'])
    }
    console.log()
  }
  outro('Goodbye')
}
