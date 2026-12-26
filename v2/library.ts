import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type SharedPage = {
  origin: string
  community: string
  course: string | null
  lesson: string | null
  courseTitle: string | null
  lessonTitle: string | null
  estimated: boolean
}

export function openLibrary() {
  const directory = join(homedir(), '.skool-skrap')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(directory, 'library.sqlite'))
  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (name TEXT PRIMARY KEY NOT NULL);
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
    CREATE TABLE IF NOT EXISTS selection (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      profile TEXT NOT NULL REFERENCES profiles(name)
    );
  `)
  return {
    selected: () => db.prepare('SELECT profile FROM selection').get()?.profile as string | undefined,
    names: () => db.prepare('SELECT name FROM profiles ORDER BY name').all().map(row => row.name as string),
    select(name: string) {
      db.prepare('INSERT OR IGNORE INTO profiles VALUES (?)').run(name)
      db.prepare('INSERT OR REPLACE INTO selection VALUES (1, ?)').run(name)
    },
    save(profile: string, page: SharedPage) {
      db.prepare(`
        INSERT INTO pages (profile, origin, community, course, lesson, courseTitle, lessonTitle, estimated)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(profile, page.origin, page.community, page.course, page.lesson,
        page.courseTitle, page.lessonTitle, Number(page.estimated))
    },
    pages(profile: string) {
      return db.prepare(`
        SELECT origin, community, course, lesson, courseTitle, lessonTitle, estimated
        FROM pages WHERE profile = ? ORDER BY id
      `).all(profile).map(row => ({ ...row, estimated: Boolean(row.estimated) }) as SharedPage)
    },
    close: () => db.close()
  }
}
