import type { TransferProgress } from '../media/media'
import { stripVTControlCharacters, styleText } from 'node:util'

export const heading = (text: string) => styleText(['bold', 'cyan'], text)
export const muted = (text: string) => styleText('dim', text)
export const highlight = (text: string) => styleText('magenta', text)
export const success = (text: string) => styleText('green', text)
export const warning = (text: string) => styleText('yellow', text)
export const failure = (text: string) => styleText('red', text)

export function field(label: string, value: string) {
  return '  ' + muted(label.padEnd(10)) + value
}

// Wrap groups between labels so a count stays next to its meaning.
export function row(...items: string[]) {
  const lines: string[] = []
  let line = ''
  for (const item of items) {
    const next = line ? line + muted(' · ') + item : item
    if (line && stripVTControlCharacters(next).length > process.stdout.columns - 4) {
      lines.push(line)
      line = item
    } else line = next
  }
  return [...lines, line].join('\n')
}

// Leave keyboard handling to the run so Ctrl+C can persist the pending lesson.
export function transferLine(): TransferProgress {
  const { stdout } = process
  const erase = '\r\x1b[2K'
  let nextFrame = 0
  let currentPart = 0
  return {
    update({ part, percent, speed, eta }) {
      const now = performance.now()
      if (part === currentPart && now < nextFrame && percent !== 100) return
      currentPart = part
      nextFrame = now + 150
      const width = Math.max(1, stdout.columns - 1)
      const parts = [`Part ${part}`]
      if (percent !== undefined) parts.push(percent + '%')
      if (speed) parts.push(speed)
      if (eta) parts.push('ETA ' + eta)
      while (parts.length > 2 && parts.join(' · ').length > width) parts.pop()
      const label = parts.join(' · ')
      const size = Math.max(0, Math.min(20, width - Math.max(48, label.length + 2)))
      const filled = Math.floor((size * (percent ?? 0)) / 100)
      const bar = size < 6 ? '' : highlight('━'.repeat(filled)) + muted('─'.repeat(size - filled)) + '  '
      stdout.write(erase + bar + label.slice(0, width))
    },
    end() {
      if (currentPart) stdout.write(erase)
      currentPart = 0
    }
  }
}
