import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type {
  DailySnapshot,
  DayMeta,
  DomainEvent,
  OutboxOperation,
  Profile
} from '@/domain/types'

export interface ZeroSphereDB extends DBSchema {
  meta: {
    key: string
    value: unknown
  }
  profiles: {
    key: string
    value: Profile
  }
  events: {
    key: string
    value: DomainEvent
    indexes: {
      'by-date': string
      'by-occurred': string
    }
  }
  days: {
    key: string
    value: DayMeta
  }
  snapshots: {
    key: string
    value: DailySnapshot
  }
  outbox: {
    key: string
    value: OutboxOperation
    indexes: {
      'by-status': string
      'by-kind': string
    }
  }
}

export type AppDatabase = IDBPDatabase<ZeroSphereDB>

let dbPromise: Promise<AppDatabase> | null = null
let currentName = 'zerosphere'

export function openAppDb(name = 'zerosphere'): Promise<AppDatabase> {
  return openDB<ZeroSphereDB>(name, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta')
      if (!db.objectStoreNames.contains('profiles')) db.createObjectStore('profiles')
      if (!db.objectStoreNames.contains('events')) {
        const events = db.createObjectStore('events', { keyPath: 'id' })
        events.createIndex('by-date', 'localDate')
        events.createIndex('by-occurred', 'occurredAt')
      }
      if (!db.objectStoreNames.contains('days')) {
        db.createObjectStore('days', { keyPath: 'date' })
      }
      if (!db.objectStoreNames.contains('snapshots')) {
        db.createObjectStore('snapshots', { keyPath: 'date' })
      }
      if (!db.objectStoreNames.contains('outbox')) {
        const outbox = db.createObjectStore('outbox', { keyPath: 'operationId' })
        outbox.createIndex('by-status', 'status')
        outbox.createIndex('by-kind', 'kind')
      }
    }
  })
}

export function getDb(): Promise<AppDatabase> {
  if (!dbPromise) dbPromise = openAppDb(currentName)
  return dbPromise
}

export async function resetDbForTests(name = 'zerosphere-test'): Promise<AppDatabase> {
  if (dbPromise) {
    const previous = await dbPromise
    previous.close()
  }
  currentName = name
  dbPromise = openAppDb(name)
  return dbPromise
}

export async function destroyDb(name = currentName): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise
    db.close()
    dbPromise = null
  }
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => resolve()
  })
}

export async function clearAllData(db: AppDatabase): Promise<void> {
  const tx = db.transaction(
    ['meta', 'profiles', 'events', 'days', 'snapshots', 'outbox'],
    'readwrite'
  )
  await Promise.all([
    tx.objectStore('meta').clear(),
    tx.objectStore('profiles').clear(),
    tx.objectStore('events').clear(),
    tx.objectStore('days').clear(),
    tx.objectStore('snapshots').clear(),
    tx.objectStore('outbox').clear(),
    tx.done
  ])
}