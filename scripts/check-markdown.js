const { lstatSync, readFileSync } = require('node:fs')
const { dirname, join } = require('node:path').posix

function addHeading(headings, title) {
  const slug = title
    .replace(/\s+#+\s*$/, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}_ -]/gu, '')
    .replaceAll(' ', '-')
  let id = slug
  for (let index = 1; headings.has(id); index++) id = `${slug}-${index}`
  headings.add(id)
}

function parse(file) {
  const headings = new Set()
  const links = []
  let fence
  const lines = readFileSync(file, 'utf8').split(/\r?\n/)
  const listColumns = [0]
  for (const [index, raw] of lines.entries()) {
    if (!raw.trim()) continue
    // Measure code indentation relative to the containing list item.
    const indent = raw.search(/\S/)
    while (listColumns.at(-1) > indent) listColumns.pop()
    let line = raw.slice(listColumns.at(-1))
    if (fence) {
      if (fence.test(line)) fence = undefined
      continue
    }
    const item = line.match(/^ {0,3}(?:[-+*]|\d+[.)]) {1,4}/)?.[0]
    if (item) {
      listColumns.push(listColumns.at(-1) + item.length)
      line = line.slice(item.length)
    }
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1]
    if (marker) {
      fence = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`)
      continue
    }
    if (/^( {4}|\t)/.test(line)) continue
    const title = line.match(/^ {0,3}#{1,6}\s+(.+)/)?.[1]
    if (title) addHeading(headings, title)
    const prose = line.replace(/(`+).*?\1/g, '').replace(/<!--.*?-->/g, '')
    // Inline links, images and reference definitions in the repository's single-line style.
    const destinations = /(?:^ {0,3}\[[^\]]+\]:\s*|(?<!\\)\[[^\]]*\]\(\s*)(?:<([^>]+)>|((?:[^\s()]|\([^()\s]*\))+))/g
    for (const match of prose.matchAll(destinations)) {
      const href = match[1] || match[2]
      if (!/^(?:[a-z][\w+.-]*:|\/)/i.test(href)) links.push({ line: index + 1, href })
    }
  }
  return { headings, links }
}

function checkMarkdown(files) {
  const targets = new Set(['.'])
  const docs = new Map()
  for (const file of files) {
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (!stat) continue
    targets.add(file)
    for (let dir = dirname(file); dir !== '.'; dir = dirname(dir)) targets.add(dir)
    if (stat.isFile() && /\.md$/i.test(file)) docs.set(file, parse(file))
  }
  const errors = []
  for (const [file, { links }] of docs) {
    for (const { line, href } of links) {
      const [path, fragment] = href.split('#')
      try {
        const name = decodeURIComponent(path.split('?')[0])
        const target = name ? join(dirname(file), name).replace(/\/$/, '') : file
        if (!targets.has(target)) errors.push(`${file}:${line}: missing target ${href}`)
        else if (fragment && docs.has(target) && !docs.get(target).headings.has(decodeURIComponent(fragment)))
          errors.push(`${file}:${line}: missing heading ${href}`)
      } catch {
        errors.push(`${file}:${line}: invalid encoding in ${href}`)
      }
    }
  }
  return errors
}

module.exports = { checkMarkdown }
