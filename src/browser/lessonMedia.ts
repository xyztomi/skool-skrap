import { transientStatus } from '../domain/network'
import { setTimeout as delay } from 'node:timers/promises'
import type { Page, Request, Response, ElementHandle } from 'patchright'

// The task owns this page. Allow the player to load metadata without
// playing the lesson, including media inside the player's shadow tree.
export function preventPlayback(staticOnly = false) {
  if (staticOnly && document.scripts.length) return
  HTMLMediaElement.prototype.play = function () {
    this.pause()
    return Promise.resolve()
  }
  // Native autoplay does not call play(), and its events stay inside the shadow root.
  function guard(root: Document | ShadowRoot) {
    root.addEventListener(
      'play',
      event => {
        if (event.target instanceof HTMLMediaElement) event.target.pause()
      },
      true
    )
    function disableAutoplay() {
      for (const video of root.querySelectorAll<HTMLMediaElement>('video[autoplay],audio[autoplay]')) {
        video.autoplay = false
        video.pause()
      }
    }
    disableAutoplay()
    new MutationObserver(disableAutoplay).observe(root, {
      childList: true,
      subtree: true,
      attributeFilter: ['autoplay']
    })
  }
  guard(document)
  const attach = Element.prototype.attachShadow
  Element.prototype.attachShadow = function (options) {
    const root = attach.call(this, options)
    guard(root)
    return root
  }
}

type Failure =
  | 'ambiguous'
  | 'unsupported'
  | 'restricted'
  | 'no-video'
  | 'lookup-timeout'
  | 'lookup-failed'
  | 'lookup-transient'
  | 'expired'
  | 'player-auth-required'
  | 'player-denied'
export type MediaLookup = { lesson: string; result?: Failure | { source: string; publicSkoolReferrer: boolean } }

// Serialized into Chromium. Require an explicit lesson owner for generic
// players. Skool replaces the thumbnail within its existing parent.
function inspectPlayer({
  lesson,
  url,
  container,
  click
}: {
  lesson: string
  url: string
  container?: Element
  click?: boolean
}) {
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
  if (container && !container.contains(player)) return 'ambiguous'
  if (player.hasAttribute('drm-token') || player.hasAttribute('data-drm')) return 'restricted'
  if (player.matches('.skool-mux-attachment')) {
    if (!click) return 'initialize'
    const parent = player.parentElement
    if (!parent || parent === document.body) return 'ambiguous'
    player.click()
    return parent
  }
  if (player instanceof HTMLVideoElement) {
    if (player.mediaKeys) return 'restricted'
    const sources = player.src ? [player.src] : Array.from(player.querySelectorAll('source'), node => node.src)
    if (sources.length && sources.every(source => !/\.(m3u8|mpd|mp4)$/i.test(new URL(source).pathname)))
      return 'unsupported'
    return { sources }
  }
  const playback = player.getAttribute('playback-id')?.split('?')[0]
  if (!container && !player.closest('[data-lesson-id]')) return
  const domain = player.getAttribute('custom-domain') || 'mux.com'
  if (playback && /^[\w-]+$/.test(playback) && /^[\w.-]+$/.test(domain))
    return { master: 'https://stream.' + domain + '/' + playback + '.m3u8' }
}

export function observeLesson(page: Page, lesson: string) {
  const responses = new Map<string, number | 'network'>()
  const requests = new Map<string, Request>()
  function started(request: Request) {
    if (request.redirectedFrom() || request.method() !== 'GET' || request.isNavigationRequest()) return
    const url = new URL(request.url())
    if (!/\.(m3u8|mpd|mp4)$/i.test(url.pathname) || request.frame() !== page.mainFrame()) return
    responses.delete(url.href)
    requests.set(url.href, request)
  }
  function record(response: Response) {
    if (response.frame() !== page.mainFrame() || (response.status() >= 300 && response.status() < 400)) return
    let request = response.request()
    for (let parent = request.redirectedFrom(); parent; parent = parent.redirectedFrom()) request = parent
    if (requests.get(request.url()) === request) responses.set(request.url(), response.status())
  }
  function failed(request: Request) {
    const error = request.failure()?.errorText ?? ''
    if (
      !/ERR_(CONNECTION_(RESET|CLOSED|REFUSED|ABORTED|TIMED_OUT)|TIMED_OUT|INTERNET_DISCONNECTED|NETWORK_CHANGED|NAME_NOT_RESOLVED)\b/.test(
        error
      )
    )
      return
    for (let parent = request.redirectedFrom(); parent; parent = parent.redirectedFrom()) request = parent
    const url = request.url()
    if (requests.get(url) === request && !responses.has(url)) responses.set(url, 'network')
  }
  page.on('requestfailed', failed)
  page.on('request', started)
  page.on('response', record)
  return {
    stop() {
      page.off('requestfailed', failed)
      page.off('request', started)
      page.off('response', record)
    },
    async resolve(stale: () => boolean): Promise<NonNullable<MediaLookup['result']>> {
      const deadline = Date.now() + 5000
      const url = page.url()
      let container: ElementHandle<Element> | undefined
      let previous: string | undefined
      let since = 0
      while (!stale() && Date.now() < deadline) {
        const player = await page.evaluate(inspectPlayer, { lesson, url, container })
        if (player === 'initialize') {
          if (!container && !stale()) {
            // Discard both completed and in-flight preloads from before the click.
            requests.clear()
            responses.clear()
            const result = await page.evaluateHandle(inspectPlayer, { lesson, url, click: true })
            const parent = result.asElement()
            if (!parent) return 'ambiguous'
            container = parent
          }
          await delay(100)
          continue
        }
        if (typeof player === 'string') return player
        const matches = [...responses].filter(
          ([url]) =>
            player &&
            (('sources' in player && player.sources?.includes(url)) ||
              ('master' in player && url.split('?')[0] === player.master))
        )
        if (matches.length > 1) return 'ambiguous'
        const [source, status] = matches[0] ?? []
        if (source !== previous) {
          previous = source
          since = Date.now()
        }
        if (source && Date.now() - since >= 450) {
          if (status === 401) return 'player-auth-required'
          if (status === 403) return 'player-denied'
          if (status === 410) return 'expired'
          if (status === 'network' || transientStatus(status)) return 'lookup-transient'
          if (status < 200 || status >= 300) return 'lookup-failed'
          // Only preserve the public origin. Never copy a lesson path or session headers.
          const publicSkoolReferrer = requests.get(source)?.headers().referer === 'https://www.skool.com/'
          return { source, publicSkoolReferrer }
        }
        await delay(100)
      }
      return 'lookup-timeout'
    }
  }
}
