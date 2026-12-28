import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { DownloadSettings } from './settings'
import { readOutline, type OutlineLesson } from './draft'

export type DownloadStatus = 'pending' | 'active' | 'completed' | 'failed' | 'unresolved' | 'no-video'

export type Course = { community: string; course: string; title: string }
export type DownloadRun = {
  run: string
  course: Course
  settings: DownloadSettings
  items: {
    download: number
    lesson: OutlineLesson
    status: DownloadStatus
    file: string | null
    digest: string | null
  }[]
}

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

export function openLibrary() {
  const directory = join(homedir(), '.skool-skrap')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(directory, 'library.sqlite'))
  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (name TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE IF NOT EXISTS downloadSettings (
      profile TEXT PRIMARY KEY NOT NULL REFERENCES profiles(name),
      maxHeight INTEGER,
      destination TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS confirmedDownloads (
      id INTEGER PRIMARY KEY,
      profile TEXT NOT NULL REFERENCES profiles(name),
      community TEXT NOT NULL,
      course TEXT NOT NULL,
      lesson TEXT NOT NULL,
      maxHeight INTEGER,
      destination TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS downloadProgress (
      download INTEGER PRIMARY KEY REFERENCES confirmedDownloads(id),
      run TEXT NOT NULL,
      status TEXT NOT NULL,
      file TEXT
    );
    CREATE INDEX IF NOT EXISTS progressByRun ON downloadProgress(run);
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
    CREATE TABLE IF NOT EXISTS savedLessons (
      profile TEXT NOT NULL REFERENCES profiles(name),
      community TEXT NOT NULL,
      course TEXT NOT NULL,
      lesson TEXT NOT NULL,
      lessonTitle TEXT,
      PRIMARY KEY (profile, community, course, lesson)
    );
    INSERT OR IGNORE INTO savedLessons
      SELECT profile, community, course, lesson, lessonTitle FROM pages
      WHERE lesson IS NOT NULL AND course IS NOT NULL;
    CREATE TRIGGER IF NOT EXISTS rememberLesson AFTER INSERT ON pages
    WHEN NEW.lesson IS NOT NULL AND NEW.course IS NOT NULL
    BEGIN
      INSERT OR REPLACE INTO savedLessons VALUES (
        NEW.profile, NEW.community, NEW.course, NEW.lesson, NEW.lessonTitle
      );
    END;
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
  for (const column of ['snapshot', 'digest']) {
    if (!db.prepare("SELECT 1 FROM pragma_table_info('downloadProgress') WHERE name = ?").get(column))
      db.exec(`ALTER TABLE downloadProgress ADD COLUMN ${column} TEXT`)
  }
  if (!db.prepare("SELECT 1 FROM pragma_table_info('selection') WHERE name = 'revision'").get())
    db.exec('ALTER TABLE selection ADD COLUMN revision INTEGER NOT NULL DEFAULT 0')
  const active = db.prepare('SELECT revision FROM selection WHERE profile = ?')
  return {
    profiles: () =>
      db
        .prepare('SELECT name FROM profiles ORDER BY name')
        .all()
        .map(row => String(row.name)),
    activation(name: string) {
      const revision = active.get(name)?.revision
      return () => revision !== undefined && active.get(name)?.revision === revision
    },
    selected: () => db.prepare('SELECT profile FROM selection').get()?.profile as string | undefined,
    select(name: string) {
      db.prepare('INSERT OR IGNORE INTO profiles VALUES (?)').run(name)
      db.prepare(`
        INSERT INTO selection (id, profile) VALUES (1, ?)
        ON CONFLICT(id) DO UPDATE SET profile = excluded.profile, revision = revision + 1
        WHERE profile <> excluded.profile
      `).run(name)
    },
    settings(profile: string): DownloadSettings {
      const row = db.prepare('SELECT maxHeight, destination FROM downloadSettings WHERE profile = ?').get(profile)
      return {
        maxHeight: row?.maxHeight == null ? undefined : Number(row.maxHeight),
        destination: row ? String(row.destination) : join(homedir(), 'Downloads')
      }
    },
    saveSettings(profile: string, settings: DownloadSettings) {
      db.prepare('INSERT OR REPLACE INTO downloadSettings VALUES (?, ?, ?)').run(
        profile,
        settings.maxHeight ?? null,
        settings.destination
      )
    },
    downloads(profile: string, scope?: Course) {
      const rows = db
        .prepare(`
        SELECT run, download, community, course, lesson, maxHeight, destination, status, file, digest, snapshot
        FROM confirmedDownloads JOIN downloadProgress ON id = download
        WHERE profile = ? ${scope ? 'AND community = ? AND course = ?' : ''}
        ORDER BY download
      `)
        .all(profile, ...(scope ? [scope.community, scope.course] : []))
      const runs = new Map<string, DownloadRun>()
      const pages = rows.some(row => !row.snapshot) ? this.pages(profile) : []
      for (const row of rows) {
        const run = String(row.run)
        const community = String(row.community)
        const course = String(row.course)
        const id = String(row.lesson)
        const snapshot = row.snapshot ? JSON.parse(String(row.snapshot)) : undefined
        // Before snapshots, only the ordered IDs and the latest outline were saved.
        const page = pages.find(page => page.community === community && page.course === course)
        const lesson = snapshot?.lesson ?? (page && readOutline(page).ordered.find(item => item.id === id))
        let selection = runs.get(run)
        if (!selection) {
          selection = {
            run,
            course: { community, course, title: snapshot?.title || page?.courseTitle || course },
            settings: {
              destination: String(row.destination),
              maxHeight: row.maxHeight == null ? undefined : Number(row.maxHeight)
            },
            items: []
          }
          runs.set(run, selection)
        }
        const { items } = selection
        items.push({
          download: Number(row.download),
          lesson: lesson ?? { id, title: id, number: items.length + 1 },
          status: row.status as DownloadStatus,
          file: row.file as string | null,
          digest: row.digest as string | null
        })
      }
      return [...runs.values()].reverse()
    },
    confirmDownload(profile: string, scope: Course, lessons: OutlineLesson[], settings: DownloadSettings): DownloadRun {
      const run = crypto.randomUUID()
      const confirm = db.prepare(`
        INSERT INTO confirmedDownloads (profile, community, course, lesson, maxHeight, destination)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      const pending = db.prepare(
        "INSERT INTO downloadProgress (download, run, status, snapshot) VALUES (?, ?, 'pending', ?)"
      )
      db.exec('BEGIN')
      try {
        const items = lessons.map(lesson => {
          const { lastInsertRowid } = confirm.run(
            profile,
            scope.community,
            scope.course,
            lesson.id,
            settings.maxHeight ?? null,
            settings.destination
          )
          pending.run(lastInsertRowid, run, JSON.stringify({ title: scope.title, lesson }))
          return { download: Number(lastInsertRowid), lesson, status: 'pending' as const, file: null, digest: null }
        })
        db.exec('COMMIT')
        return { run, course: scope, settings, items }
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    record(download: number, status: DownloadStatus, file?: string, digest?: string) {
      db.prepare('UPDATE downloadProgress SET status = ?, file = ?, digest = ? WHERE download = ?').run(
        status,
        file ?? null,
        digest ?? null,
        download
      )
    },
    totals(profile: string, run?: string) {
      const id =
        run ??
        db
          .prepare(`
        SELECT run FROM downloadProgress JOIN confirmedDownloads ON download = id
        WHERE profile = ? ORDER BY download DESC LIMIT 1
      `)
          .get(profile)?.run
      if (!id) return
      const counts: Record<DownloadStatus, number> = {
        pending: 0,
        active: 0,
        completed: 0,
        failed: 0,
        unresolved: 0,
        'no-video': 0
      }
      for (const row of db
        .prepare(`
        SELECT status, count(*) AS total FROM downloadProgress JOIN confirmedDownloads ON download = id
        WHERE run = ? AND profile = ? GROUP BY status
      `)
        .all(id, profile))
        counts[row.status as DownloadStatus] = Number(row.total)
      return counts
    },
    save(profile: string, page: DiscoveredPage) {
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
            }) as DiscoveredPage
        )
    },
    savedLessons(profile: string, community: string, course: string) {
      return db
        .prepare(`
        SELECT lesson, lessonTitle FROM savedLessons
        WHERE profile = ? AND community = ? AND course = ? ORDER BY lesson
      `)
        .all(profile, community, course) as { lesson: string; lessonTitle: string | null }[]
    },
    // The saved outline defines classroom order. Drafts store only membership,
    // so a refreshed outline immediately reorders the selection.
    draft(profile: string, page: DiscoveredPage): Set<string> {
      const row = db
        .prepare('SELECT lessons FROM drafts WHERE profile = ? AND community = ? AND course = ?')
        .get(profile, page.community, page.course)
      return new Set(JSON.parse(String(row?.lessons ?? '[]')))
    },
    saveDraft(profile: string, page: DiscoveredPage, ids: Set<string>) {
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
