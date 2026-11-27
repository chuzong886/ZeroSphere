import type { AppDatabase } from '@/data/db'
import { getDb } from '@/data/db'
import { META_LAST_DATE, getMeta } from '@/data/repository'
import type { DailySnapshot, DayMeta, DomainEvent } from '@/domain/types'
import { compareLocalDates, enumerateDates, isLocalDate, msUntilNextLocalMidnight, todayLocal } from '@/domain/date'
import { createId, createSeed } from '@/domain/seed'
import { summarizeDay } from '@/domain/nutrition'

export interface ReconciliationResult {
  today: string
  archivedDates: string[]
  createdCurrentDay: boolean
}

function snapshotFor(date: string, day: DayMeta, events: DomainEvent[], archivedAt: string): DailySnapshot {
  return {
    date,
    seed: day.seed,
    archivedAt,
    schemaVersion: 1,
    baseSummary: summarizeDay(date, events),
    baseEventIds: events.map((event) => event.id)
  }
}

export async function reconcileLocalDate(
  db: AppDatabase,
  now = new Date()
): Promise<ReconciliationResult> {
  const today = todayLocal(now)
  const lastSeenRaw = await getMeta<string>(db, META_LAST_DATE)
  const lastSeen = lastSeenRaw && isLocalDate(lastSeenRaw) ? lastSeenRaw : null

  if (!lastSeen || compareLocalDates(lastSeen, today) >= 0) {
    const tx = db.transaction(['days', 'meta'], 'readwrite')
    const days = tx.objectStore('days')
    const existing = await days.get(today)
    if (!existing) {
      const iso = now.toISOString()
      days.put({
        date: today,
        seed: createSeed(),
        createdAt: iso,
        updatedAt: iso
      } satisfies DayMeta)
    }
    tx.objectStore('meta').put(today, META_LAST_DATE)
    await tx.done
    return { today, archivedDates: [], createdCurrentDay: !existing }
  }

  const datesToArchive = [lastSeen, ...enumerateDates(lastSeen, today)].filter(
    (date) => compareLocalDates(date, today) < 0
  )
  const iso = now.toISOString()
  const tx = db.transaction(['days', 'events', 'snapshots', 'outbox', 'meta'], 'readwrite')
  const days = tx.objectStore('days')
  const eventsStore = tx.objectStore('events')
  const snapshots = tx.objectStore('snapshots')
  const outbox = tx.objectStore('outbox')
  const archived: string[] = []

  for (const date of datesToArchive) {
    let day = await days.get(date)
    if (!day) {
      day = {
        date,
        seed: createSeed(),
        createdAt: iso,
        updatedAt: iso
      }
      days.put(day)
    }
    const events = await eventsStore.index('by-date').getAll(date)
    const existingSnapshot = await snapshots.get(date)
    let archivedAt = day.archivedAt
    if (events.length > 0 && !existingSnapshot) {
      archivedAt = iso
      const snapshot = snapshotFor(date, day, events, iso)
      snapshots.put(snapshot)
      outbox.put({
        operationId: createId(),
        kind: 'snapshot',
        entityId: date,
        entityUpdatedAt: iso,
        payload: {
          localDate: date,
          seed: snapshot.seed,
          archivedAt: snapshot.archivedAt,
          payload: {
            baseSummary: snapshot.baseSummary,
            baseEventIds: snapshot.baseEventIds
          }
        },
        createdAt: iso,
        status: 'pending',
        attempts: 0
      })
      archived.push(date)
    } else if (!existingSnapshot) {
      archivedAt = iso
    }
    days.put({ ...day, archivedAt, updatedAt: iso })
  }

  const current = await days.get(today)
  if (!current) {
    days.put({
      date: today,
      seed: createSeed(),
      createdAt: iso,
      updatedAt: iso
    } satisfies DayMeta)
  }
  tx.objectStore('meta').put(today, META_LAST_DATE)
  await tx.done
  return { today, archivedDates: archived, createdCurrentDay: !current }
}

export function startDayLifecycle(onRollover: () => void): () => void {
  let timeoutId: ReturnType<typeof setTimeout> | null = null
  let stopped = false

  const arm = () => {
    if (stopped) return
    if (timeoutId) clearTimeout(timeoutId)
    timeoutId = setTimeout(check, msUntilNextLocalMidnight() + 250)
  }

  const check = () => {
    if (stopped) return
    onRollover()
    arm()
  }

  const onVisibility = () => {
    if (document.visibilityState === 'visible') check()
  }
  const onFocus = () => check()

  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('focus', onFocus)
  const interval = setInterval(check, 60_000)
  arm()

  return () => {
    stopped = true
    if (timeoutId) clearTimeout(timeoutId)
    clearInterval(interval)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('focus', onFocus)
  }
}

export async function reconcileDefault(now = new Date()): Promise<ReconciliationResult> {
  return reconcileLocalDate(await getDb(), now)
}