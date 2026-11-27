import type { AppDatabase } from '@/data/db'
import { getDb } from '@/data/db'
import { listEventsByDate } from '@/data/repository'
import type { DailySnapshot, DayMeta, DaySummary, DomainEvent } from '@/domain/types'
import { monthRange } from '@/domain/date'
import { summarizeDay } from '@/domain/nutrition'

export interface ArchiveDay {
  date: string
  seed: string
  archivedAt: string | null
  hasSnapshot: boolean
  eventCount: number
  summary: DaySummary
  day: DayMeta
}

export interface ArchiveDetail {
  date: string
  seed: string
  archivedAt: string | null
  hasSnapshot: boolean
  summary: DaySummary
  events: DomainEvent[]
  snapshot: DailySnapshot | null
}

export async function loadArchiveMonth(
  month: string,
  db?: AppDatabase
): Promise<ArchiveDay[]> {
  const database = db ?? (await getDb())
  const { start, end } = monthRange(month)
  const days = await database.getAll('days', IDBKeyRange.bound(start, end))
  if (days.length === 0) return []
  const snapshots = await database.getAll('snapshots', IDBKeyRange.bound(start, end))
  const snapshotMap = new Map(snapshots.map((snapshot) => [snapshot.date, snapshot]))
  const eventRefs = await database.getAllFromIndex(
    'events',
    'by-date',
    IDBKeyRange.bound(start, end)
  )
  const eventsByDate = new Map<string, DomainEvent[]>()
  for (const event of eventRefs) {
    const list = eventsByDate.get(event.localDate)
    if (list) list.push(event)
    else eventsByDate.set(event.localDate, [event])
  }

  return days
    .map((day) => {
      const events = eventsByDate.get(day.date) ?? []
      const snapshot = snapshotMap.get(day.date) ?? null
      const summary = summarizeDay(day.date, events)
      return {
        date: day.date,
        seed: day.seed,
        archivedAt: snapshot?.archivedAt ?? day.archivedAt ?? null,
        hasSnapshot: Boolean(snapshot),
        eventCount: events.length,
        summary,
        day
      }
    })
    .sort((a, b) => b.date.localeCompare(a.date))
}

export async function loadArchiveDetail(
  date: string,
  db?: AppDatabase
): Promise<ArchiveDetail | null> {
  const database = db ?? (await getDb())
  const [day, events, snapshot] = await Promise.all([
    database.get('days', date),
    listEventsByDate(database, date),
    database.get('snapshots', date)
  ])
  if (!day && events.length === 0 && !snapshot) return null
  return {
    date,
    seed: snapshot?.seed ?? day?.seed ?? date,
    archivedAt: snapshot?.archivedAt ?? day?.archivedAt ?? null,
    hasSnapshot: Boolean(snapshot),
    summary: summarizeDay(date, events),
    events: events.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt)),
    snapshot: snapshot ?? null
  }
}