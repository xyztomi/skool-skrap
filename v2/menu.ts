import { parseTarget, type Target } from './target'

async function downloadFromUrl(pending?: Target) {
  const { select, password, isCancel } = await import('@clack/prompts')
  while (true) {
    if (pending) {
      const scope = pending.lesson ? 'Lesson' : pending.course ? 'Course' : 'Classroom'
      const next = await select({
        message: `${scope} ready for discovery. Firefox is unavailable. Link kept until exit.`,
        options: [
          { label: 'Back', value: 'back' },
          { label: 'Replace URL', value: 'replace' },
          { label: 'Discard URL', value: 'discard' }
        ]
      })
      if (next === 'discard') return
      if (next !== 'replace') return pending
    }
    const input = await password({
      message: 'Paste Skool URL (Esc to go back)',
      clearOnError: true,
      validate: value => parseTarget(value ?? '') ? undefined : 'Invalid link. Paste one HTTPS Skool classroom, course or lesson URL.'
    })
    if (isCancel(input)) {
      if (pending) continue
      return
    }
    pending = parseTarget(input)
  }
}

export async function runMenu(profile: string, pages: number) {
  const { select, isCancel, outro } = await import('@clack/prompts')
  const screens = {
    'My Library': pages ? `Saved pages: ${pages}. Browsing is coming soon.` : 'Library is empty. Start with Download from URL.',
    'Resume Downloads': 'No downloads to resume.',
    Profiles: `Active profile: ${profile}. Firefox connection setup is coming soon.`,
    Settings: 'Best available quality. Custom settings are coming soon.'
  }
  let pending: Target | undefined
  while (true) {
    const action = await select({
      message: `Skool Skrap · ${profile} · Firefox disconnected`,
      options: ['Download from URL', ...Object.keys(screens), 'Exit'].map(label => ({ label, value: label }))
    })
    if (isCancel(action) || action === 'Exit') break
    if (action === 'Download from URL') {
      pending = await downloadFromUrl(pending)
    } else {
      await select({
        message: screens[action as keyof typeof screens],
        options: [{ label: 'Back', value: 'back' }]
      })
    }
  }
  outro('Goodbye')
}
