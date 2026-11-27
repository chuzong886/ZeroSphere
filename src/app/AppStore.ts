import type { AppDatabase } from '@/data/db'
import { clearAllData, getDb } from '@/data/db'
import {
  commitEvent,
  countConflicts,
  countPendingOutbox,
  ensureDay,
  getDay,
  getProfile,
  listEventsByDate,
  saveProfile
} from '@/data/repository'
import type {
  DaySummary,
  ExercisePayload,
  NutrientValues,
  Profile,
  SyncStateView,
  ToastMessage
} from '@/domain/types'
import type { IntakeDraft } from '@/domain/events'
import type { ProfileInput } from '@/domain/profile'
import { calculateProfile } from '@/domain/profile'
import { todayLocal } from '@/domain/date'
import { summarizeDay } from '@/domain/nutrition'
import {
  createCorrectionEvent,
  createExerciseEvent,
  createIntakeEvent,
  createWaterEvent
} from '@/domain/events'
import { reconcileLocalDate, startDayLifecycle } from '@/services/dailyService'
import { getSyncState, syncNow as runSyncNow } from '@/services/syncService'
import { SyncAuthError } from '@/services/syncService'
import { resetPreferences } from '@/app/preferences'

export interface AppSnapshot {
  status: 'loading' | 'ready' | 'fatal'
  error?: string
  today: string
  profile: Profile | null
  daySeed: string
  summary: DaySummary
  sync: SyncStateView
  toast: ToastMessage | null
}

function emptySync(): SyncStateView {
  return {
    status: 'disabled',
    pendingCount: 0,
    conflictCount: 0,
    message: '云同步未启用',
    linkedUser: null
  }
}

export class AppStore {
  private snapshot: AppSnapshot
  private listeners = new Set<() => void>()
  private initPromise: Promise<void> | null = null
  private lifecycleStarted = false
  private toastTimer: ReturnType<typeof setTimeout> | null = null

  constructor() {
    const today = todayLocal()
    this.snapshot = {
      status: 'loading',
      today,
      profile: null,
      daySeed: '',
      summary: summarizeDay(today, []),
      sync: emptySync(),
      toast: null
    }
  }

  getSnapshot = (): AppSnapshot => this.snapshot

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(patch: Partial<AppSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch }
    for (const listener of this.listeners) listener()
  }

  private async loadToday(db: AppDatabase, today: string): Promise<Partial<AppSnapshot>> {
    const [profile, day, events, sync] = await Promise.all([
      getProfile(db),
      getDay(db, today),
      listEventsByDate(db, today),
      getSyncState(db)
    ])
    return {
      today,
      profile,
      daySeed: day?.seed ?? '',
      summary: summarizeDay(today, events),
      sync
    }
  }

  initialize = async (): Promise<void> => {
    if (this.snapshot.status === 'ready') return
    if (this.initPromise) return this.initPromise
    this.initPromise = (async () => {
      try {
        const db = await getDb()
        const result = await reconcileLocalDate(db)
        const loaded = await this.loadToday(db, result.today)
        this.emit({ status: 'ready', error: undefined, ...loaded })
        if (!this.lifecycleStarted) {
          this.lifecycleStarted = true
          startDayLifecycle(() => {
            void this.handleDateCheck()
          })
          window.addEventListener('online', () => {
            void this.refreshSync()
          })
          window.addEventListener('offline', () => {
            void this.refreshSync()
          })
        }
        if (result.archivedDates.length > 0) {
          this.notify('info', `已封存 ${result.archivedDates.length} 天的记录`)
        }
      } catch (error) {
        this.emit({
          status: 'fatal',
          error: error instanceof Error ? error.message : '本机数据初始化失败'
        })
      } finally {
        this.initPromise = null
      }
    })()
    return this.initPromise
  }

  refreshCurrent = async (): Promise<void> => {
    const db = await getDb()
    await ensureDay(db, this.snapshot.today)
    const loaded = await this.loadToday(db, this.snapshot.today)
    this.emit(loaded)
  }

  handleDateCheck = async (): Promise<void> => {
    if (this.snapshot.status !== 'ready') return
    try {
      const db = await getDb()
      const result = await reconcileLocalDate(db)
      const loaded = await this.loadToday(db, result.today)
      this.emit(loaded)
      if (result.archivedDates.length > 0) {
        this.notify('info', '新的一天，昨天的玻璃球已封存')
      }
    } catch {
      this.notify('error', '跨日封存失败，记录仍保留在本机')
    }
  }

  saveProfileFromInput = async (input: ProfileInput): Promise<Profile> => {
    const db = await getDb()
    const profile = calculateProfile(input)
    await saveProfile(db, profile)
    this.emit({ profile, sync: await getSyncState(db) })
    this.notify('success', '身体档案已保存')
    return profile
  }

  addWater = async (deltaMl: number, note?: string): Promise<void> => {
    const db = await getDb()
    const event = createWaterEvent(this.snapshot.today, deltaMl, note)
    await commitEvent(db, event)
    await this.refreshCurrent()
    await this.refreshSync()
  }

  addIntake = async (draft: IntakeDraft, eventId?: string): Promise<string> => {
    const db = await getDb()
    const event = createIntakeEvent(this.snapshot.today, draft, eventId ? { id: eventId } : {})
    await commitEvent(db, event)
    await this.refreshCurrent()
    await this.refreshSync()
    return event.id
  }

  addExercise = async (payload: ExercisePayload, eventId?: string): Promise<string> => {
    const db = await getDb()
    const event = createExerciseEvent(this.snapshot.today, payload, eventId ? { id: eventId } : {})
    await commitEvent(db, event)
    await this.refreshCurrent()
    await this.refreshSync()
    return event.id
  }

  addCorrection = async (
    date: string,
    note: string,
    nutrient: NutrientValues | null,
    waterMl: number,
    additives: string[] = []
  ): Promise<void> => {
    const db = await getDb()
    const event = createCorrectionEvent(date, note, nutrient, waterMl, additives)
    await commitEvent(db, event)
    if (date === this.snapshot.today) await this.refreshCurrent()
    await this.refreshSync()
  }

  refreshSync = async (): Promise<void> => {
    try {
      const db = await getDb()
      this.emit({ sync: await getSyncState(db) })
    } catch {
      this.emit({
        sync: {
          ...emptySync(),
          status: 'error',
          message: '无法读取同步状态'
        }
      })
    }
  }

  reloadAll = async (): Promise<void> => {
    const db = await getDb()
    const loaded = await this.loadToday(db, this.snapshot.today)
    this.emit(loaded)
  }

  retryInitialize = async (): Promise<void> => {
    this.emit({ status: 'loading', error: undefined })
    this.initPromise = null
    await this.initialize()
  }

  clearLocalData = async (): Promise<void> => {
    const db = await getDb()
    await clearAllData(db)
    resetPreferences()
    this.emit({
      status: 'loading',
      error: undefined,
      today: todayLocal(),
      profile: null,
      daySeed: '',
      summary: summarizeDay(todayLocal(), []),
      sync: emptySync(),
      toast: null
    })
    this.initPromise = null
    await this.initialize()
    this.notify('success', '本机记录已清空')
  }

  syncNow = async (): Promise<void> => {
    try {
      this.emit({
        sync: { ...this.snapshot.sync, status: 'syncing', message: '正在检查并同步…' }
      })
      const db = await getDb()
      const state = await runSyncNow(db)
      const loaded = await this.loadToday(db, this.snapshot.today)
      this.emit({ ...loaded, sync: state })
      this.notify('success', state.message)
    } catch (error) {
      await this.refreshSync()
      if (error instanceof SyncAuthError) {
        this.notify('error', '登录状态已失效，请重新登录')
      } else {
        this.notify('error', error instanceof Error ? error.message : '同步未完成')
      }
      throw error
    }
  }

  notify = (tone: ToastMessage['tone'], text: string): void => {
    if (this.toastTimer) clearTimeout(this.toastTimer)
    const toast = { id: `${Date.now()}-${Math.random()}`, tone, text }
    this.emit({ toast })
    this.toastTimer = setTimeout(() => {
      this.emit({ toast: null })
      this.toastTimer = null
    }, 4200)
  }

  clearToast = (): void => {
    if (this.toastTimer) clearTimeout(this.toastTimer)
    this.toastTimer = null
    this.emit({ toast: null })
  }

  resetForTests = (): void => {
    this.initPromise = null
    this.snapshot = {
      status: 'loading',
      today: todayLocal(),
      profile: null,
      daySeed: '',
      summary: summarizeDay(todayLocal(), []),
      sync: emptySync(),
      toast: null
    }
  }

  pendingCountForTests = async (): Promise<number> => {
    return countPendingOutbox(await getDb())
  }

  conflictCountForTests = async (): Promise<number> => {
    return countConflicts(await getDb())
  }
}

export const appStore = new AppStore()