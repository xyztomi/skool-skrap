// Only synthetic PTY tests invoke this helper. Keep the transcript on stdin.
import { Terminal } from '@xterm/headless'
import { readFileSync } from 'node:fs'

const terminal = new Terminal({
  cols: Number(process.argv[2]),
  rows: Number(process.argv[3]),
  allowProposedApi: true
})
terminal.write(readFileSync(0), () => {
  const buffer = terminal.buffer.active
  const lines = Array.from({ length: terminal.rows }, (_, row) =>
    buffer.getLine(buffer.viewportY + row)?.translateToString(true)
  )
  process.stdout.write(JSON.stringify(lines))
  terminal.dispose()
})
