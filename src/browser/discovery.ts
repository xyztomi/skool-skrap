import { setTimeout as delay } from 'node:timers/promises'
import type { Page } from 'patchright'
import type { Entry } from '../domain/classroom'
import { readOutline } from '../domain/draft'
import { destination, type trackDocument } from './session'
import { targetUrl, type Target } from '../domain/target'

import { inspectClassroom } from './inspect'

// Run in the task page. Only expand explicit section disclosures, never
// follow links, submit forms, start playback or change completion controls.
function reveal({ url, classroom, waiting }: { url: string; classroom: boolean; waiting: boolean }) {
  if (location.href !== url) return false
  const visible = (node: Element) =>
    !node.closest('[aria-hidden=true]') &&
    node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    node.getClientRects().length > 0
  if (Array.from(document.querySelectorAll('input[type=password]')).some(visible)) return false
  const sections =
    '[data-section-id], [data-rbd-draggable-id^="set-"], div:has(> [role=button][aria-roledescription=sortable]:first-child > div > [title])'
  const rows = '[data-lesson-id], [data-rbd-draggable-id^="module-"], [data-rbd-draggable-id^="setModule-"]'
  // A layout can scroll the whole document or a nested, unlabelled menu.
  const anchors = classroom
    ? 'a[href*="/classroom/"], [data-course-id], [class*="CourseCard" i], [data-testid*="course-card" i], [role=button][aria-roledescription=sortable]'
    : [rows, sections, '[aria-roledescription=sortable]', 'a[href*="md="]'].join(', ')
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
  if (scrolled) return 'scrolled' as const
  // A single-open accordion can hide the current rows on the next click.
  for (const button of document.querySelectorAll<HTMLElement>(
    'button[aria-expanded=false], [role=button][aria-expanded=false]'
  )) {
    if (
      classroom ||
      waiting ||
      button.querySelector('a, input') ||
      !visible(button) ||
      button.closest('a, form, [disabled], [aria-disabled=true], ' + rows)
    )
      continue
    if (!button.parentElement?.matches(sections) && !button.matches(sections)) continue
    if (button.dataset.skoolExpanded) continue
    button.dataset.skoolExpanded = 'true'
    button.click()
    return 'expanded' as const
  }
  return classroom && Array.from(document.querySelectorAll(busy)).some(visible)
}

// A virtual menu can recycle rows. Join only a suffix and prefix with
// matching stable IDs. Without an overlap, a scroll may have skipped rows.
function retainFlatRows(entries: Entry[], previous: Entry[]) {
  if (!previous.length || previous.some(row => 'children' in row)) return true
  if ([...previous, ...entries].some(row => !row.id || 'children' in row)) return false
  const start = previous.findIndex(row => row.id === entries[0]?.id)
  if (start < 0 || !previous.slice(start).every((row, i) => row.id === entries[i]?.id)) return false
  const visible = new Set(entries.map(row => row.id))
  const prefix = previous.slice(0, start)
  if (prefix.some(row => visible.has(row.id))) return false
  entries.unshift(...prefix)
  return true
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
  const observed = new Set<string>()
  let expanded = false
  let scrolled = false
  let incomplete = false
  let changed = Date.now()
  while (true) {
    const initial = failure()
    if (initial) return initial
    let action: ReturnType<typeof reveal> = false
    let matched: boolean
    let result: ReturnType<typeof inspectClassroom>
    try {
      const inspectedUrl = page.url()
      result = await page.evaluate(inspectClassroom, Boolean(target.course && !target.lesson))
      if (result && 'status' in result) return result.status
      const found = result?.page
      if (
        found &&
        (found.origin !== new URL(url).origin ||
          found.community !== target.community ||
          found.course !== (target.course ?? null) ||
          found.lesson !== (target.lesson ?? null))
      )
        return 'redirected'
      const changedTarget = failure()
      if (changedTarget) return changedTarget
      // Opening another accordion section can hide the requested lesson.
      matched = !target.lesson || Boolean(found && readOutline(found).lessons.has(target.lesson))
      // Busy flat menus may need a scroll to start loading. After clicking
      // a section, wait for it to finish before opening another one.
      const waiting = expanded && Boolean(found?.outline?.loading)
      if (found && !(target.lesson && matched)) {
        action = await page.evaluate(reveal, { url: inspectedUrl, classroom: !target.course, waiting })
        if (action === 'expanded') expanded = true
      }
    } catch (error) {
      if (page.isClosed()) throw error
      // A full navigation can destroy the execution context between samples.
      return failure() ?? 'unverified'
    }
    const final = failure()
    if (final) return final
    const found = result?.page
    if (!target.lesson && found?.outline && !found.outline.loading) {
      retainSections(found.outline.entries, sections)
      if (scrolled && !retainFlatRows(found.outline.entries, sections)) incomplete = true
      sections = found.outline.entries
      if (action === 'scrolled') scrolled = true
    }
    const snapshot = JSON.stringify(found)
    if (action || previous !== snapshot) changed = Date.now()
    previous = snapshot
    const expired = Date.now() >= deadline
    if (found && (found.outline?.entries.length || found.links?.length || found.cards)) {
      // Recycled rows may disappear even when the number of rows stays constant.
      const current = found.outline ? readOutline(found).lessons : new Set(found.links)
      for (const id of current) observed.add(id)
      const settled = !found.outline?.loading && Date.now() - changed >= 450
      if (matched && (settled || expired)) {
        if (!settled || incomplete || current.size < observed.size) {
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
