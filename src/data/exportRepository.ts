import type { AppDatabase } from '@/data/db'
import { getDb } from '@/data/db'

export interface ExportBundle {
  schemaVersion: 1
  exportedAt: string
  profile: unknown
  days: unknown[]
  events: unknown[]
  snapshots: unknown[]
}

export async function buildExportBundle(db?: AppDatabase): Promise<ExportBundle> {
  const database = db ?? (await getDb())
  const [profile, days, events, snapshots] = await Promise.all([
    database.get('profiles', 'self'),
    database.getAll('days'),
    database.getAll('events'),
    database.getAll('snapshots')
  ])
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    profile: profile ?? null,
    days,
    events,
    snapshots
  }
}

export function downloadJson(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}