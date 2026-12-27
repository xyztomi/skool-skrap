// Match the original input so URL normalization cannot hide extra path segments.
export function parseTarget(input: string) {
  const match = /^https:\/\/www\.skool\.com\/([\w-]{1,128})\/classroom(?:\/([\w-]{1,128})\/?(?:\?md=([\w-]{1,128}))?|\/?)$/.exec(input)
  if (!match) return
  const [, community, course, lesson] = match
  return { community, course, lesson }
}

export type Target = NonNullable<ReturnType<typeof parseTarget>>
