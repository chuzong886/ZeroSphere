import type {
  DailySnapshot,
  DayMeta,
  DomainEvent,
  OutboxOperation,
  OutboxStatus,
  Profile,
  SyncLink
} from '@/domain/types'
import { createId, createSeed } from '@/domain/seed'
import { eventPayloadForCloud, profileOutboxPayload } from '@/domain/events'
import type { AppDatabase } from './db'

export const META_LAST_DATE = 'lastSeenLocalDate'
export const META_SYNC_LINK = 'syncLink'

export async function getMeta<T>(db: AppDatabase, key: string): Promise<T | undefined> {
  return (await db.get('meta', key)) as T | undefined
}

export async function setMeta(db: AppDatabase, key: string, value: unknown): Promise<void> {
  await db.put('meta', value, key)
}

export async function getSyncLink(db: AppDatabase): Promise<SyncLink | null> {
  return (await getMeta<SyncLink>(db, META_SYNC_LINK)) ?? null
}

export async function setSyncLink(db: AppDatabase, link: SyncLink | null): Promise<void> {
  if (link) await setMeta(db, META_SYNC_LINK, link)
  else await db.delete('meta', META_SYNC_LINK)
}

export async function getProfile(db: AppDatabase): Promise<Profile | null> {
  return (await db.get('profiles', 'self')) ?? null
}

export async function saveProfile(db: AppDatabase, profile: Profile): Promise<void> {
  const tx = db.transaction(['profiles', 'outbox'], 'readwrite')
  await tx.objectStore('profiles').put(profile, 'self')
  const outbox = tx.objectStore('outbox')
  const priorProfileOps = await outbox.index('by-kind').getAll('profile')
  await Promise.all(
    priorProfileOps
      .filter((item) => item.status === 'pending' || item.status === 'unknown')
      .map((item) => outbox.delete(item.operationId))
  )
  await outbox.put({
    operationId: createId(),
    kind: 'profile',
    entityId: 'self',
    entityUpdatedAt: profile.updatedAt,
    payload: profileOutboxPayload(profile),
    createdAt: new Date().toISOString(),
    status: 'pending',
    attempts: 0
  })
  await tx.done
}

export async function getDay(db: AppDatabase, date: string): Promise<DayMeta | null> {
  return (await db.get('days', date)) ?? null
}

export function newDay(date: string, now = new Date()): DayMeta {
  const iso = now.toISOString()
  return { date, seed: createSeed(), createdAt: iso, updatedAt: iso }
}

export async function ensureDay(db: AppDatabase, date: string, now = new Date()): Promise<DayMeta> {
  const existing = await getDay(db, date)
  if (existing) return existing
  const created = newDay(date, now)
  await db.put('days', created)
  return created
}

export async function listEventsByDate(db: AppDatabase, date: string): Promise<DomainEvent[]> {
  return db.getAllFromIndex('events', 'by-date', date)
}

export async function listEventsBetween(
  db: AppDatabase,
  start: string,
  end: string
): Promise<DomainEvent[]> {
  const range = IDBKeyRange.bound(start, end)
  return db.getAllFromIndex('events', 'by-date', range)
}

export async function getAllEvents(db: AppDatabase): Promise<DomainEvent[]> {
  return db.getAll('events')
}

export async function saveEventFromCloud(db: AppDatabase, event: DomainEvent): Promise<void> {
  await db.put('events', { ...event, source: 'cloud' })
}

export async function commitEvent(
  db: AppDatabase,
  event: DomainEvent,
  now = new Date()
): Promise<{ inserted: boolean }> {
  const tx = db.transaction(['events', 'days', 'outbox'], 'readwrite')
  const events = tx.objectStore('events')
  const existing = await events.get(event.id)
  if (existing) {
    await tx.done
    return { inserted: false }
  }
  const days = tx.objectStore('days')
  const day = (await days.get(event.localDate)) ?? newDay(event.localDate, now)
  days.put({ ...day, updatedAt: now.toISOString() })
  events.put(event)
  tx.objectStore('outbox').put({
    operationId: event.id,
    kind: 'event',
    entityId: event.id,
    entityUpdatedAt: event.createdAt,
    payload: eventPayloadForCloud(event),
    createdAt: now.toISOString(),
    status: 'pending',
    attempts: 0
  })
  await tx.done
  return { inserted: true }
}

export async function getSnapshot(
  db: AppDatabase,
  date: string
): Promise<DailySnapshot | null> {
  return (await db.get('snapshots', date)) ?? null
}

export async function saveSnapshotFromCloud(
  db: AppDatabase,
  snapshot: DailySnapshot
): Promise<void> {
  await db.put('snapshots', snapshot)
}

export async function listSnapshotsBetween(
  db: AppDatabase,
  start: string,
  end: string
): Promise<DailySnapshot[]> {
  const range = IDBKeyRange.bound(start, end)
  return db.getAll('snapshots', range)
}

export async function listOutbox(
  db: AppDatabase,
  status?: OutboxStatus
): Promise<OutboxOperation[]> {
  if (status) return db.getAllFromIndex('outbox', 'by-status', status)
  return db.getAll('outbox')
}

export async function countPendingOutbox(db: AppDatabase): Promise<number> {
  const pending = await listOutbox(db, 'pending')
  const unknown = await listOutbox(db, 'unknown')
  return pending.length + unknown.length
}

export async function countConflicts(db: AppDatabase): Promise<number> {
  return (await listOutbox(db, 'rejected')).length
}

export async function updateOutbox(
  db: AppDatabase,
  operationId: string,
  patch: Partial<OutboxOperation>
): Promise<void> {
  const existing = await db.get('outbox', operationId)
  if (!existing) return
  await db.put('outbox', { ...existing, ...patch })
}

export async function removeSyncedOperations(db: AppDatabase): Promise<void> {
  const tx = db.transaction('outbox', 'readwrite')
  const all = await tx.store.getAll()
  await Promise.all(
    all
      .filter((item) => item.status === 'synced')
      .map((item) => tx.store.delete(item.operationId))
  )
  await tx.done
}

export async function getDayMetaOrNull(db: AppDatabase, date: string): Promise<DayMeta | null> {
  return (await db.get('days', date)) ?? null
}