import { setTimeout as delay } from 'node:timers/promises'
import type { Page, Request, Response } from 'patchright'

// The task owns this page. Allow the player to load metadata without
// playing the lesson, including media inside the player's shadow tree.
function preventPlayback() {
  HTMLMediaElement.prototype.play = function () {
    this.pause()
    return Promise.resolve()
  }
  document.addEventListener(
    'play',
    event => {
      if (event.target instanceof HTMLMediaElement) event.target.pause()
    },
    true
  )
}

type Failure =
  | 'ambiguous'
  | 'unsupported'
  | 'restricted'
  | 'no-video'
  | 'lookup-timeout'
  | 'expired'
  | 'login-required'
  | 'access-denied'
export type MediaLookup = { lesson: string; result?: Failure | { source: string } }

// Serialized into Chromium. Require an explicit lesson owner for generic
// players. Skool opens its own Mux player outside the thumbnail container.
function inspectPlayer({ lesson, url, action }: { lesson: string; url: string; action: 'inspect' | 'click' | 'wait' }) {
  if (location.href !== url) return
  const visible = (node: Element) => {
    const owner = node.closest<HTMLElement>('[data-lesson-id]')
    return (
      (!owner || owner.dataset.lessonId === lesson) &&
      !node.closest('aside,nav,[aria-hidden=true],[hidden],[data-preview],[data-ad]') &&
      node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
      node.getClientRects().length > 0
    )
  }
  const players = Array.from(
    document.querySelectorAll<HTMLElement>('.skool-mux-attachment,mux-player,[data-lesson-id] video')
  ).filter(visible)
  if (players.length > 1) return 'ambiguous'
  const player = players[0]
  if (!player) {
    if (Array.from(document.querySelectorAll('[data-lesson-id][data-video-status="none"]')).some(visible))
      return 'no-video'
    return
  }
  if (player.hasAttribute('drm-token') || player.hasAttribute('data-drm')) return 'restricted'
  if (player.matches('.skool-mux-attachment')) {
    if (action === 'click') player.click()
    return 'initializing'
  }
  if (player instanceof HTMLVideoElement) {
    if (player.mediaKeys) return 'restricted'
    const sources = player.src ? [player.src] : Array.from(player.querySelectorAll('source'), node => node.src)
    if (sources.length && sources.every(source => !/\.(m3u8|mpd|mp4)$/i.test(new URL(source).pathname)))
      return 'unsupported'
    return { sources }
  }
  const playback = player.getAttribute('playback-id')?.split('?')[0]
  if (action !== 'wait' && !player.closest('[data-lesson-id]')) return
  const domain = player.getAttribute('custom-domain') || 'mux.com'
  if (playback && /^[\w-]+$/.test(playback) && /^[\w.-]+$/.test(domain))
    return { master: 'https://stream.' + domain + '/' + playback + '.m3u8' }
}

export async function observeLesson(page: Page, lesson: string) {
  await page.addInitScript(preventPlayback)
  const responses = new Map<string, number>()
  let requests = new WeakSet<Request>()
  function started(request: Request) {
    requests.add(request)
  }
  function record(response: Response) {
    if (response.frame() !== page.mainFrame() || (response.status() >= 300 && response.status() < 400)) return
    let request = response.request()
    for (let parent = request.redirectedFrom(); parent; parent = parent.redirectedFrom()) request = parent
    if (!requests.has(request) || request.method() !== 'GET') return
    const url = new URL(request.url())
    if (/\.(m3u8|mpd|mp4)$/i.test(url.pathname)) responses.set(url.href, response.status())
  }
  page.on('request', started)
  page.on('response', record)
  return {
    stop() {
      page.off('request', started)
      page.off('response', record)
    },
    async resolve(stale: () => boolean): Promise<NonNullable<MediaLookup['result']>> {
      const deadline = Date.now() + 5000
      const url = page.url()
      let initialized = false
      let previous: string | undefined
      let since = 0
      while (!stale() && Date.now() < deadline) {
        const player = await page.evaluate(inspectPlayer, {
          lesson,
          url,
          action: initialized ? 'wait' : 'inspect'
        } as const)
        if (player === 'initializing') {
          if (!initialized && !stale()) {
            // Discard both completed and in-flight preloads from before the click.
            requests = new WeakSet()
            responses.clear()
            await page.evaluate(inspectPlayer, { lesson, url, action: 'click' } as const)
            initialized = true
          }
          await delay(100)
          continue
        }
        if (typeof player === 'string') return player
        const matches = [...responses].filter(
          ([url]) => player && (player.sources?.includes(url) || (player.master && url.split('?')[0] === player.master))
        )
        if (matches.length > 1) return 'ambiguous'
        const [source, status] = matches[0] ?? []
        if (source !== previous) {
          previous = source
          since = Date.now()
        }
        if (source && Date.now() - since >= 450) {
          if (status === 401) return 'login-required'
          if (status === 403) return 'access-denied'
          if (status === 410) return 'expired'
          if (status >= 200 && status < 300) return { source }
        }
        await delay(100)
      }
      return 'lookup-timeout'
    }
  }
}
