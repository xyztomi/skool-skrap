import { setTimeout as delay } from 'node:timers/promises'
import type { Page } from 'patchright'
import type { Entry } from './library'
import { readOutline } from './draft'
import { destination, type trackDocument } from './session'
import { targetUrl, type Target } from './target'

import { inspectClassroom } from './inspect'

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
  // A layout can scroll the whole document or a nested, unlabelled menu.
  const anchors = classroom
    ? 'a[href*="/classroom/"], [data-course-id], [class*="CourseCard" i]'
    : rows + ', [aria-roledescription=sortable], :is(aside, [class*="CourseMenuWrapper"]) a[href*="md="]'
  const containers = new Set<Element>()
  for (const row of document.querySelectorAll(anchors)) {
    if (!visible(row)) continue
    for (let parent = row.parentElement; parent; parent = parent.parentElement) {
      if (containers.has(parent)) break
      if (parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(getComputedStyle(parent).overflowY)) {
        containers.add(parent)
        break
      }
    }
  }
  if (document.scrollingElement) containers.add(document.scrollingElement)
  let scrolled = false
  for (const container of containers) {
    if (container.scrollHeight <= container.clientHeight + container.scrollTop + 1) continue
    container.scrollTop = Math.min(container.scrollHeight, container.scrollTop + container.clientHeight)
    scrolled = true
  }
  const busy = '[aria-busy=true], [role=progressbar]:not([aria-valuenow])'
  return scrolled || (classroom && Array.from(document.querySelectorAll(busy)).some(visible))
}

// Single-open accordions hide siblings when expanded. Keep only children
// observed in this document under the same section ID and parent.
function retainSections(entries: Entry[], previous: Entry[]) {
  const sections = new Map(previous.filter(entry => 'children' in entry && entry.id).map(entry => [entry.id, entry]))
  for (const entry of entries) {
    if (!('children' in entry) || !entry.id) continue
    const prior = sections.get(entry.id)
    if (!prior || !('children' in prior)) continue
    if (entry.collapsed) entry.children = prior.children
    else retainSections(entry.children, prior.children)
  }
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
  let sections: Entry[] = []
  let changed = Date.now()
  while (true) {
    const initial = failure()
    if (initial) return initial
    let loading: boolean
    let matched: boolean
    let result: ReturnType<typeof inspectClassroom>
    try {
      result = await page.evaluate(inspectClassroom)
      if (result && 'status' in result) return result.status
      // Opening another accordion section can hide the requested lesson.
      matched = !target.lesson || Boolean(result?.page && readOutline(result.page).lessons.has(target.lesson))
      loading = target.lesson && matched ? false : await page.evaluate(reveal, { url, classroom: !target.course })
    } catch (error) {
      if (page.isClosed()) throw error
      // A full navigation can destroy the execution context between samples.
      return failure() ?? 'unverified'
    }
    const final = failure()
    if (final) return final
    const found = result?.page
    if (
      found &&
      (found.community !== target.community ||
        found.course !== (target.course ?? null) ||
        found.lesson !== (target.lesson ?? null))
    )
      return 'redirected'
    if (!target.lesson && found?.outline && !found.outline.loading) {
      retainSections(found.outline.entries, sections)
      sections = found.outline.entries
    }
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
