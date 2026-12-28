export type Target = { community: string; course?: string; lesson?: string }

export function identifier(value: unknown) {
  return typeof value === 'string' && /^[\w-]{1,128}$/.test(value)
}

// Check the original path before URL normalization can hide extra segments.
export function parseTarget(input: string): Target | undefined {
  const match = /^https:\/\/www\.skool\.com\/([^/?]+)\/classroom(?:\/([^/?]+)\/?(?:\?md=([^/?]+))?|\/?)$/.exec(input)
  if (!match?.slice(1).every(id => id === undefined || identifier(id))) return
  const [, community, course, lesson] = match
  return { community, course, lesson }
}

export function targetUrl(target: Target) {
  let url = 'https://www.skool.com/' + target.community + '/classroom'
  if (target.course) url += '/' + target.course
  if (target.lesson) url += '?md=' + target.lesson
  return url
}
