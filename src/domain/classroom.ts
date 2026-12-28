export type Entry = { id: string | null; title: string | null } & (
  | { selected: boolean }
  | { collapsed: boolean; children: Entry[] }
)

export type DiscoveredPage = {
  origin: string
  community: string
  course: string | null
  lesson: string | null
  courseTitle: string | null
  lessonTitle: string | null
  outline?: { loading: boolean; incompleteSection?: boolean; entries: Entry[] }
  cards?: number
  links?: string[]
  courseTitles?: Record<string, string>
  estimated: boolean
}
