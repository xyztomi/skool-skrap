import { field, highlight, heading } from './terminal'
import { homedir } from 'node:os'
import { resolve } from 'node:path'

export type DownloadSettings = { maxHeight?: number; destination: string }

export function settingsSummary({ maxHeight, destination }: DownloadSettings) {
  const quality = maxHeight ? `${maxHeight}p max` : 'Best available'
  return field('Quality', highlight(quality)) + '\n' + field('Save to', destination)
}

export async function editSettings(settings: DownloadSettings, mode: 'defaults' | 'once', current: () => boolean) {
  const { select, text, isCancel } = await import('@clack/prompts')
  const draft = { ...settings }
  while (current()) {
    const action = await select({
      message: heading(mode === 'defaults' ? 'Settings' : 'This download') + '\n' + settingsSummary(draft),
      options: [
        { value: 'quality', label: 'Quality' },
        { value: 'destination', label: 'Destination' },
        { value: 'save', label: mode === 'defaults' ? 'Save defaults' : 'Apply once' },
        { value: 'cancel', label: 'Cancel' }
      ]
    })
    if (!current() || isCancel(action) || action === 'cancel') return
    if (action === 'save') return draft
    if (action === 'quality') {
      const height = await select({
        message: heading('Maximum quality'),
        initialValue: draft.maxHeight ?? 0,
        options: [
          { value: 0, label: 'Best available' },
          ...[1080, 720, 480].map(value => ({ value, label: `${value}p` }))
        ]
      })
      if (!isCancel(height)) draft.maxHeight = height || undefined
    } else {
      const folder = await text({
        message: heading('Destination folder'),
        placeholder: draft.destination,
        validate(value) {
          if (!value?.trim() || /\p{Cc}|:\/\//u.test(value)) return 'Enter a local folder path.'
        }
      })
      if (isCancel(folder)) continue
      const path = folder.trim()
      draft.destination = /^~(?:\/|$)/.test(path) ? resolve(homedir() + path.slice(1)) : resolve(path)
    }
  }
}
