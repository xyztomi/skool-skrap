import { heading, muted, failure, row } from './terminal'
import { emitKeypressEvents, type Key } from 'node:readline'
import { parseTarget, type Target } from '../domain/target'

// Keep bracketed pastes intact. A line-based prompt can submit just one
// line of a multi-link paste before validation sees the rest.
export async function promptTarget() {
  const { stdin, stdout } = process
  const wasRaw = stdin.isRaw
  let input = ''
  let pasting = false
  let invalid = false
  let submitting = false
  let finish: (target?: Target) => void

  function submit() {
    submitting = false
    const target = !invalid && parseTarget(input)
    if (target) return finish(target)
    input = ''
    invalid = false
    console.log(failure('Invalid link. Paste one HTTPS Skool classroom, course or lesson URL.'))
  }

  function keypress(_: unknown, key: Key) {
    if (submitting) {
      invalid = true
    } else if (key.name === 'paste-start') {
      if (pasting) invalid = true
      pasting = true
    } else if (key.name === 'paste-end') {
      pasting = false
    } else if (key.name === 'escape' || key.sequence === '\x03' || key.sequence === '\x04') {
      finish(undefined)
    } else if (!pasting && key.name === 'backspace') {
      input = input.slice(0, -1)
    } else if (!pasting && (key.name === 'return' || key.name === 'enter')) {
      // Unbracketed terminals can send several lines in one input event.
      submitting = true
      queueMicrotask(submit)
    } else if (input.length >= 512 || !key.sequence || /[^!-~]/.test(key.sequence)) {
      invalid = true
    } else {
      input += key.sequence
    }
  }

  emitKeypressEvents(stdin)
  stdin.setRawMode(true)
  stdin.on('keypress', keypress)
  stdin.resume()
  try {
    stdout.write(
      '\x1b[?2004h' + row(heading('Paste Skool URL (hidden)'), muted('Enter to submit · Esc to go back')) + '\n'
    )
    return await new Promise<Target | undefined>(resolve => {
      finish = resolve
    })
  } finally {
    stdin.off('keypress', keypress)
    stdin.pause()
    stdin.setRawMode(wasRaw)
    stdout.write('\x1b[?2004l')
  }
}
