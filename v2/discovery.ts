import { setTimeout as delay } from 'node:timers/promises'
import type { Page } from 'patchright'
import type { SharedPage } from './library'
import { readOutline } from './draft'
import { destination, type trackDocument } from './session'
import { targetUrl, type Target } from './target'

const inspect: (mode: string) => { page?: SharedPage; status?: string } | null = require('../firefox/popup.js')

// Run in the task page. Only expand explicit section disclosures, never
// follow links, submit forms, start playback or change completion controls.
function reveal({ url, classroom }: { url: string; classroom: boolean }) {
  if (location.origin + location.pathname.replace(/\/$/, '') + location.search !== url || location.hash) return false
  const visible = (node: Element) =>
    !node.closest('[aria-hidden=true]') &&
    node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    node.getClientRects().length > 0
  if (Array.from(document.querySelectorAll('input[type=password]')).some(visible)) return false
  const sections =
    '[data-section-id], [data-rbd-draggable-id^="set-"], div:has(> [role=button][aria-roledescription=sortable]:first-child > div > [title])'
  const rows = '[data-lesson-id], [data-rbd-draggable-id^="module-"], [data-rbd-draggable-id^="setModule-"]'
  for (const button of document.querySelectorAll<HTMLElement>(
    'button[aria-expanded=false], [role=button][aria-expanded=false]'
  )) {
    if (
      classroom ||
      button.querySelector('a, input') ||
      !visible(button) ||
      button.closest('a, form, [disabled], [aria-disabled=true], ' + rows)
    )
      continue
    if (!button.parentElement?.matches(sections) && !button.matches(sections)) continue
    if (button.dataset.skoolExpanded) continue
    button.dataset.skoolExpanded = 'true'
    button.click()
    return true
  }
  let scrolled = false
  for (const menu of document.querySelectorAll('aside, [class*="CourseMenuWrapper"], [role=navigation]')) {
    if (!visible(menu) || !menu.querySelector(rows + ', a[href*="md="]')) continue
    if (menu.scrollHeight > menu.clientHeight + menu.scrollTop + 1) {
      menu.scrollTop = menu.scrollHeight
      scrolled = true
    }
  }
  const flat = document.querySelector('[aria-roledescription=sortable] a[href*="md="]')
  if ((classroom || flat) && document.scrollingElement) {
    const root = document.scrollingElement
    if (root.scrollHeight > root.clientHeight + root.scrollTop + 1) {
      root.scrollTop = root.scrollHeight
      scrolled = true
    }
  }
  const busy = '[aria-busy=true], [role=progressbar]:not([aria-valuenow])'
  return scrolled || (classroom && Array.from(document.querySelectorAll(busy)).some(visible))
}

export async function discover(
  page: Pick<Page, 'evaluate' | 'url' | 'isClosed'>,
  target: Target,
  {
    timeout = 5000,
    invalidated
  }: { timeout?: number; invalidated?: ReturnType<typeof trackDocument>['invalidated'] } = {}
) {
  const url = targetUrl(target)
  const failure =
    invalidated ??
    (() => {
      const current = destination(page, url)
      if (current !== 'matched') return current
    })
  const deadline = Date.now() + timeout
  let previous = ''
  let changed = Date.now()
  while (true) {
    const initial = failure()
    if (initial) return initial
    let loading: boolean
    let matched: boolean
    let result: ReturnType<typeof inspect>
    try {
      result = await page.evaluate(inspect, 'task')
      // Opening another accordion section can hide the requested lesson.
      matched =
        !target.lesson || Boolean(result?.page && readOutline(result.page, new Set()).lessons.has(target.lesson))
      loading = target.lesson && matched ? false : await page.evaluate(reveal, { url, classroom: !target.course })
    } catch (error) {
      if (page.isClosed()) throw error
      // A full navigation can destroy the execution context between samples.
      return failure() ?? 'unverified'
    }
    const final = failure()
    if (final) return final
    if (result?.status === 'login-required') return 'login-required'
    const found = result?.page
    if (
      found &&
      (found.community !== target.community ||
        found.course !== (target.course ?? null) ||
        found.lesson !== (target.lesson ?? null))
    )
      return 'redirected'
    const snapshot = JSON.stringify(found)
    if (loading || previous !== snapshot) changed = Date.now()
    previous = snapshot
    const expired = Date.now() >= deadline
    if (found && (found.outline?.entries.length || found.links?.length || found.cards)) {
      const settled = !found.outline?.loading && Date.now() - changed >= 450
      if (matched && (settled || expired)) {
        if (!settled) {
          if (found.outline) found.outline.loading = true
          else found.estimated = true
        }
        return found
      }
    }
    if (expired) return target.lesson && found?.outline?.entries.length ? 'lesson-missing' : 'unverified'
    await delay(150)
  }
}
