import type { AppDatabase } from '@/data/db'
import {
  countConflicts,
  countPendingOutbox,
  getAllEvents,
  getProfile,
  getSyncLink,
  listOutbox,
  removeSyncedOperations,
  setMeta,
  setSyncLink,
  updateOutbox
} from '@/data/repository'
import type {
  DailySnapshot,
  DaySummary,
  DomainEvent,
  IntakeEvent,
  NutrientValues,
  OutboxOperation,
  Profile,
  SyncLink,
  SyncStateView,
  VisualGroup
} from '@/domain/types'
import { calculateProfile, validateProfileInput } from '@/domain/profile'
import { assertLocalDate } from '@/domain/date'
import { contentHash } from '@/domain/seed'
import { getCurrentQoderUser, startQoderSignIn, type QoderUser } from './authService'
import { ApiError, apiRequest } from '@/lib/api'

const META_LAST_CONFLICT = 'syncLastConflict'

interface CloudProfileRow {
  payload: Record<string, unknown>
  updatedAt: string
  lastOperationId?: string
}

interface CloudEventRow {
  id: string
  localDate: string
  eventType: string
  occurredAt: string
  payload: Record<string, unknown>
}

interface CloudSnapshotRow {
  localDate: string
  seed: string
  archivedAt: string
  payload: Record<string, unknown>
}

export interface CloudPullPage {
  profile: CloudProfileRow | null
  range: { minDate: string; maxDate: string } | null
  events: CloudEventRow[]
  snapshots: CloudSnapshotRow[]
  nextBefore: string | null
}

export interface CloudDataSet {
  profile: CloudProfileRow | null
  events: CloudEventRow[]
  snapshots: CloudSnapshotRow[]
}

export class SyncAuthError extends Error {
  constructor(message = '需要先登录 Qoder 账号') {
    super(message)
    this.name = 'SyncAuthError'
  }
}

function payloadObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

function asNutrient(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function asNutrients(value: unknown): NutrientValues {
  const record = payloadObject(value)
  return {
    caloriesKcal: asNutrient(record.caloriesKcal),
    sugarG: asNutrient(record.sugarG),
    fatG: asNutrient(record.fatG),
    proteinG: asNutrient(record.proteinG)
  }
}

function parseCloudProfile(row: CloudProfileRow): Profile {
  const payload = payloadObject(row.payload)
  const input = validateProfileInput({
    sex: payload.sex as Profile['sex'],
    age: Number(payload.age),
    heightCm: Number(payload.heightCm),
    weightKg: Number(payload.weightKg)
  })
  return calculateProfile(input, row.updatedAt)
}

function parseCloudEvent(row: CloudEventRow): DomainEvent {
  const payload = payloadObject(row.payload)
  const localDate = assertLocalDate(row.localDate)
  const base = {
    id: row.id,
    localDate,
    occurredAt: row.occurredAt,
    createdAt: row.occurredAt,
    source: 'cloud' as const
  }
  if (row.eventType === 'intake') {
    return {
      ...base,
      type: 'intake',
      payload: {
        foodName: String(payload.foodName ?? '未命名食物').slice(0, 120),
        amount: Number(payload.amount) || 0,
        unit:
          payload.unit === 'ml' || payload.unit === 'serving' || payload.unit === 'portion'
            ? payload.unit
            : 'g',
        servingLabel: String(payload.servingLabel ?? ''),
        ...asNutrients(payload),
        ingredients: Array.isArray(payload.ingredients)
          ? payload.ingredients.map(String).slice(0, 60)
          : [],
        additives: Array.isArray(payload.additives) ? payload.additives.map(String).slice(0, 20) : [],
        source:
          payload.source === 'open-food-facts' || payload.source === 'correction'
            ? payload.source
            : payload.source === 'local'
              ? 'local'
              : 'manual',
        sourceLabel: String(payload.sourceLabel ?? '云端记录'),
        sourceUrl: typeof payload.sourceUrl === 'string' ? payload.sourceUrl : undefined,
        visualGroups: Array.isArray(payload.visualGroups)
          ? (payload.visualGroups as VisualGroup[])
          : []
      }
    } satisfies IntakeEvent
  }
  if (row.eventType === 'water') {
    return {
      ...base,
      type: 'water',
      payload: {
        deltaMl: Number(payload.deltaMl) || 0,
        note: typeof payload.note === 'string' ? payload.note : undefined
      }
    }
  }
  if (row.eventType === 'exercise') {
    return {
      ...base,
      type: 'exercise',
      payload: {
        exerciseType:
          payload.exerciseType === 'squat' || payload.exerciseType === 'jumping-jack'
            ? payload.exerciseType
            : 'seated-raise',
        cameraReps: Number(payload.cameraReps) || 0,
        auxiliaryReps: Number(payload.auxiliaryReps) || 0,
        durationSec: Number(payload.durationSec) || 0,
        met: Number(payload.met) || 0,
        weightKg: asNutrient(payload.weightKg),
        estimatedKcal: asNutrient(payload.estimatedKcal),
        burnedComponentIds: Array.isArray(payload.burnedComponentIds)
          ? payload.burnedComponentIds.map(String)
          : [],
        burnedComponentGrams: Object.fromEntries(
          Object.entries(payloadObject(payload.burnedComponentGrams))
            .filter((entry): entry is [string, number] => (
              typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] > 0
            ))
            .slice(0, 80)
        )
      }
    }
  }
  if (row.eventType === 'correction') {
    return {
      ...base,
      type: 'correction',
      payload: {
        note: String(payload.note ?? '云端补充记录').slice(0, 240),
        nutrient: payload.nutrient ? asNutrients(payload.nutrient) : null,
        waterMl: Number(payload.waterMl) || 0,
        visualGroups: []
      }
    }
  }
  throw new Error('unsupported_cloud_event')
}

function parseCloudSnapshot(row: CloudSnapshotRow): DailySnapshot {
  const payload = payloadObject(row.payload)
  const baseSummary = payload.baseSummary as DaySummary | undefined
  if (!baseSummary || typeof baseSummary !== 'object') throw new Error('invalid_cloud_snapshot')
  return {
    date: assertLocalDate(row.localDate),
    seed: row.seed,
    archivedAt: row.archivedAt,
    schemaVersion: 1,
    baseSummary,
    baseEventIds: Array.isArray(payload.baseEventIds) ? payload.baseEventIds.map(String) : []
  }
}

export async function pullAllCloudData(before?: string): Promise<CloudDataSet> {
  const data: CloudDataSet = { profile: null, events: [], snapshots: [] }
  let cursor = before
  let first = true
  for (let page = 0; page < 200; page += 1) {
    const query = cursor ? `?before=${encodeURIComponent(cursor)}` : ''
    const result = await apiRequest<CloudPullPage>(`/api/sync/pull${query}`, { method: 'GET' })
    if (first) {
      data.profile = result.profile
      first = false
    }
    data.events.push(...(result.events ?? []))
    data.snapshots.push(...(result.snapshots ?? []))
    if (!result.nextBefore) break
    cursor = result.nextBefore
    if (page === 199) throw new Error('sync_pull_too_many_pages')
  }
  return data
}

async function mergeCloudData(
  db: AppDatabase,
  cloud: CloudDataSet
): Promise<{ conflicts: number; mergedEvents: number; mergedSnapshots: number }> {
  const tx = db.transaction(['profiles', 'events', 'snapshots'], 'readwrite')
  let conflicts = 0
  let mergedEvents = 0
  let mergedSnapshots = 0
  if (cloud.profile) {
    const local = await tx.objectStore('profiles').get('self')
    const remote = parseCloudProfile(cloud.profile)
    if (!local) {
      await tx.objectStore('profiles').put(remote, 'self')
    } else if (remote.updatedAt > local.updatedAt) {
      await tx.objectStore('profiles').put(remote, 'self')
    } else if (remote.updatedAt === local.updatedAt) {
      const same =
        contentHash({
          sex: local.sex,
          age: local.age,
          heightCm: local.heightCm,
          weightKg: local.weightKg
        }) ===
        contentHash({
          sex: remote.sex,
          age: remote.age,
          heightCm: remote.heightCm,
          weightKg: remote.weightKg
        })
      if (!same) conflicts += 1
    }
  }
  for (const row of cloud.events) {
    const remote = parseCloudEvent(row)
    const local = await tx.objectStore('events').get(remote.id)
    if (!local) {
      await tx.objectStore('events').put(remote)
      mergedEvents += 1
    } else if (contentHash(local.payload) !== contentHash(remote.payload)) {
      conflicts += 1
    }
  }
  for (const row of cloud.snapshots) {
    const remote = parseCloudSnapshot(row)
    const local = await tx.objectStore('snapshots').get(remote.date)
    if (!local) {
      await tx.objectStore('snapshots').put(remote)
      mergedSnapshots += 1
    } else if (contentHash(local.baseSummary) !== contentHash(remote.baseSummary)) {
      conflicts += 1
    }
  }
  await tx.done
  return { conflicts, mergedEvents, mergedSnapshots }
}

function operationsForUpload(ops: OutboxOperation[]): OutboxOperation[] {
  const latestProfile = ops
    .filter((op) => op.kind === 'profile')
    .sort((a, b) => b.entityUpdatedAt.localeCompare(a.entityUpdatedAt))[0]
  return ops.filter((op) => op.kind !== 'profile' || op.operationId === latestProfile?.operationId)
}

function chunkOperations(ops: OutboxOperation[]): OutboxOperation[][] {
  const batches: OutboxOperation[][] = []
  let current: OutboxOperation[] = []
  let bytes = 0
  for (const op of ops) {
    const size = JSON.stringify(op).length
    if (current.length >= 50 || (current.length > 0 && bytes + size > 200_000)) {
      batches.push(current)
      current = []
      bytes = 0
    }
    current.push(op)
    bytes += size
  }
  if (current.length > 0) batches.push(current)
  return batches
}

async function uploadBatch(db: AppDatabase, ops: OutboxOperation[]): Promise<void> {
  await Promise.all(
    ops.map((op) =>
      updateOutbox(db, op.operationId, { status: 'sending', attempts: op.attempts + 1 })
    )
  )
  try {
    const response = await apiRequest<{
      results: Array<{ operationId: string; status: string; code?: string }>
    }>('/api/sync/apply', {
      method: 'POST',
      body: JSON.stringify({
        operations: ops.map((op) => ({
          operationId: op.operationId,
          kind: op.kind,
          entityId: op.entityId,
          updatedAt: op.entityUpdatedAt,
          contentHash: contentHash(op.payload),
          payload: op.payload
        }))
      })
    })
    const byId = new Map(response.results.map((result) => [result.operationId, result]))
    for (const op of ops) {
      const result = byId.get(op.operationId)
      if (!result) {
        await updateOutbox(db, op.operationId, { status: 'unknown', lastErrorCode: 'missing_result' })
      } else if (result.status === 'applied' || result.status === 'already_applied') {
        await updateOutbox(db, op.operationId, { status: 'synced', lastErrorCode: undefined })
      } else {
        await updateOutbox(db, op.operationId, {
          status: 'rejected',
          lastErrorCode: result.code ?? result.status
        })
      }
    }
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      await Promise.all(
        ops.map((op) => updateOutbox(db, op.operationId, { status: 'pending' }))
      )
      throw new SyncAuthError(error.message)
    }
    const status = error instanceof ApiError && error.status === 400 ? 'rejected' : 'unknown'
    const code = error instanceof ApiError ? error.code : 'unknown'
    await Promise.all(
      ops.map((op) =>
        updateOutbox(db, op.operationId, { status, lastErrorCode: code })
      )
    )
    throw error
  }
}

export async function uploadLocalOutbox(
  db: AppDatabase,
  options: { includeUnknown: boolean }
): Promise<void> {
  const all = await listOutbox(db)
  const candidates = all.filter(
    (op) =>
      op.status === 'pending' ||
      op.status === 'sending' ||
      (options.includeUnknown && op.status === 'unknown')
  )
  const batches = chunkOperations(operationsForUpload(candidates))
  for (const batch of batches) await uploadBatch(db, batch)
}

export async function getSyncState(db: AppDatabase): Promise<SyncStateView> {
  const [link, pendingCount, conflictCount, conflictMeta] = await Promise.all([
    getSyncLink(db),
    countPendingOutbox(db),
    countConflicts(db),
    db.get('meta', META_LAST_CONFLICT)
  ])
  if (!link) {
    return {
      status: 'disabled',
      pendingCount,
      conflictCount,
      message: pendingCount > 0 ? '本机已有记录，登录后可选择同步' : '云同步未启用',
      linkedUser: null
    }
  }
  if (!navigator.onLine) {
    return {
      status: 'offline',
      pendingCount,
      conflictCount,
      message: '当前离线，记录会保存在本机',
      linkedUser: link
    }
  }
  if (conflictCount > 0 || Boolean(conflictMeta)) {
    return {
      status: 'needs_review',
      pendingCount,
      conflictCount,
      message: '有同步内容需要确认',
      linkedUser: link
    }
  }
  if (pendingCount > 0) {
    return {
      status: 'pending',
      pendingCount,
      conflictCount,
      message: `${pendingCount} 项等待同步`,
      linkedUser: link
    }
  }
  return {
    status: 'ready',
    pendingCount: 0,
    conflictCount: 0,
    message: '已与 Qoder 账号同步',
    linkedUser: link
  }
}

export interface MergePreview {
  user: QoderUser
  cloud: CloudDataSet
  local: { events: number; snapshots: number; hasProfile: boolean; pending: number }
}

export async function prepareMerge(db: AppDatabase): Promise<MergePreview> {
  const user = await getCurrentQoderUser()
  if (!user) throw new SyncAuthError()
  const cloud = await pullAllCloudData()
  const [events, snapshots, profile, pending] = await Promise.all([
    getAllEvents(db),
    db.getAll('snapshots'),
    getProfile(db),
    countPendingOutbox(db)
  ])
  return {
    user,
    cloud,
    local: {
      events: events.length,
      snapshots: snapshots.length,
      hasProfile: Boolean(profile),
      pending
    }
  }
}

export async function completeMerge(
  db: AppDatabase,
  preview: MergePreview
): Promise<{ conflicts: number; uploadError?: string }> {
  const link: SyncLink = {
    userId: preview.user.id,
    displayName: preview.user.displayName,
    avatarUrl: preview.user.avatarUrl,
    linkedAt: new Date().toISOString()
  }
  await setSyncLink(db, link)
  let uploadError: string | undefined
  try {
    await uploadLocalOutbox(db, { includeUnknown: false })
  } catch (error) {
    uploadError = error instanceof Error ? error.message : '上传失败'
  }
  const merged = await mergeCloudData(db, preview.cloud)
  await removeSyncedOperations(db)
  if (merged.conflicts > 0) {
    await setMeta(db, META_LAST_CONFLICT, `发现 ${merged.conflicts} 项内容冲突`)
  }
  return { conflicts: merged.conflicts, uploadError }
}

export async function syncNow(db: AppDatabase): Promise<SyncStateView> {
  const link = await getSyncLink(db)
  if (!link) throw new SyncAuthError('尚未启用云同步')
  const user = await getCurrentQoderUser()
  if (!user || user.id !== link.userId) throw new SyncAuthError('登录状态已变化，请重新登录')
  await uploadLocalOutbox(db, { includeUnknown: true })
  const cloud = await pullAllCloudData()
  const merged = await mergeCloudData(db, cloud)
  await removeSyncedOperations(db)
  if (merged.conflicts > 0) {
    await setMeta(db, META_LAST_CONFLICT, `发现 ${merged.conflicts} 项内容冲突`)
  }
  return getSyncState(db)
}

export async function disableSync(db: AppDatabase): Promise<void> {
  await setSyncLink(db, null)
}

export async function deleteCloudData(): Promise<{
  deleted: boolean
  partial: boolean
  completed: string[]
}> {
  return apiRequest<{ deleted: boolean; partial: boolean; completed: string[] }>(
    '/api/account/delete-data',
    {
      method: 'POST',
      body: JSON.stringify({ confirm: 'DELETE_MY_DATA' })
    }
  )
}

export async function acknowledgeConflicts(db: AppDatabase): Promise<void> {
  const tx = db.transaction('outbox', 'readwrite')
  const rejected = await tx.store.index('by-status').getAll('rejected')
  await Promise.all(rejected.map((item) => tx.store.delete(item.operationId)))
  await tx.done
  await db.delete('meta', META_LAST_CONFLICT)
}

export async function exportCloudData(): Promise<CloudDataSet> {
  return pullAllCloudData()
}

export function requireSignIn(): void {
  startQoderSignIn('/settings')
}

export async function currentQoderUser(): Promise<QoderUser | null> {
  return getCurrentQoderUser()
}

export function isConflictMeta(value: unknown): boolean {
  return typeof value === 'string' && value.length > 0
}