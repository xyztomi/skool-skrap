import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type Entry = { id: string | null; title: string | null } & (
  | { selected: boolean }
  | { collapsed: boolean; children: Entry[] }
)

export type SharedPage = {
  origin: string
  community: string
  course: string | null
  lesson: string | null
  courseTitle: string | null
  lessonTitle: string | null
  outline?: { loading: boolean; entries: Entry[] }
  cards?: number
  links?: string[]
  estimated: boolean
}

export function openLibrary() {
  const directory = join(homedir(), '.skool-skrap')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(directory, 'library.sqlite'))
  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (name TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE IF NOT EXISTS firefox (
      profile TEXT PRIMARY KEY NOT NULL REFERENCES profiles(name),
      installation TEXT UNIQUE NOT NULL,
      grantId TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pages (
      id INTEGER PRIMARY KEY,
      profile TEXT NOT NULL REFERENCES profiles(name),
      origin TEXT NOT NULL,
      community TEXT NOT NULL,
      course TEXT,
      lesson TEXT,
      courseTitle TEXT,
      lessonTitle TEXT,
      estimated INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS drafts (
      profile TEXT NOT NULL REFERENCES profiles(name),
      community TEXT NOT NULL,
      course TEXT NOT NULL,
      lessons TEXT NOT NULL,
      PRIMARY KEY (profile, community, course)
    );
    CREATE TABLE IF NOT EXISTS selection (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      profile TEXT NOT NULL REFERENCES profiles(name)
    );
  `)
  if (!db.prepare(`SELECT 1 FROM pragma_table_info('pages') WHERE name = 'discovery'`).get()) {
    db.exec('ALTER TABLE pages ADD COLUMN discovery TEXT')
  }
  return {
    connection(profile: string) {
      return db.prepare('SELECT installation, grantId FROM firefox WHERE profile = ?').get(profile) as
        | { installation: string; grantId: string }
        | undefined
    },
    authorize(profile: string, installation: string) {
      db.prepare('INSERT OR IGNORE INTO firefox VALUES (?, ?, ?)').run(profile, installation, crypto.randomUUID())
    },
    disconnect(profile: string) {
      db.prepare('DELETE FROM firefox WHERE profile = ?').run(profile)
    },
    selected: () => db.prepare('SELECT profile FROM selection').get()?.profile as string | undefined,
    names: () =>
      db
        .prepare('SELECT name FROM profiles ORDER BY name')
        .all()
        .map(row => row.name as string),
    select(name: string) {
      db.prepare('INSERT OR IGNORE INTO profiles VALUES (?)').run(name)
      db.prepare('INSERT OR REPLACE INTO selection VALUES (1, ?)').run(name)
    },
    save(profile: string, page: SharedPage) {
      db.prepare(`
        INSERT OR REPLACE INTO pages
          (id, profile, origin, community, course, lesson, courseTitle, lessonTitle, estimated, discovery)
        VALUES (
          (SELECT max(id) FROM pages WHERE profile = ? AND community = ? AND course IS ?),
          ?, ?, ?, ?, ?, ?, ?, ?, ?
        )
      `).run(
        profile,
        page.community,
        page.course,
        profile,
        page.origin,
        page.community,
        page.course,
        page.lesson,
        page.courseTitle,
        page.lessonTitle,
        Number(page.estimated),
        JSON.stringify({ links: page.links, cards: page.cards, outline: page.outline })
      )
    },
    pages(profile: string) {
      return db
        .prepare(`
        SELECT origin, community, course, lesson, courseTitle, lessonTitle, estimated, discovery
        FROM pages WHERE id IN (
          SELECT max(id) FROM pages WHERE profile = ? GROUP BY community, course
        ) ORDER BY community, course
      `)
        .all(profile)
        .map(
          ({ discovery, ...row }) =>
            ({
              ...row,
              ...JSON.parse(String(discovery ?? '{}')),
              estimated: Boolean(row.estimated)
            }) as SharedPage
        )
    },
    // The saved outline defines classroom order. Drafts store only membership,
    // so a refreshed outline immediately reorders the selection.
    draft(profile: string, page: SharedPage): Set<string> {
      const row = db
        .prepare('SELECT lessons FROM drafts WHERE profile = ? AND community = ? AND course = ?')
        .get(profile, page.community, page.course)
      return new Set(JSON.parse(String(row?.lessons ?? '[]')))
    },
    saveDraft(profile: string, page: SharedPage, ids: Set<string>) {
      db.prepare('INSERT OR REPLACE INTO drafts VALUES (?, ?, ?, ?)').run(
        profile,
        page.community,
        page.course,
        JSON.stringify([...ids])
      )
    },
    close: () => db.close()
  }
}
