import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { appStore } from '@/app/AppStore'
import { useAppStore } from '@/app/useAppStore'
import { usePreferences } from '@/app/preferences'
import { Button, Field, Sheet, TextareaField } from '@/components/ui'
import { currentMonth, formatChineseDate, formatChineseMonth, shiftMonth } from '@/domain/date'
import { formatNutrient } from '@/domain/nutrition'
import { optionalNonNegative } from '@/domain/food'
import type { DomainEvent, NutrientValues, VisualKind } from '@/domain/types'
import { loadArchiveDetail, loadArchiveMonth, type ArchiveDay, type ArchiveDetail } from '@/services/archiveService'
import styles from './ArchivePage.module.css'

const PAGE_SIZE = 7
const EVENT_LABEL: Record<DomainEvent['type'], string> = {
  intake: '进食',
  water: '饮水',
  exercise: '运动',
  correction: '补记'
}
const KIND_COLOR: Record<VisualKind, string> = {
  sugar: 'var(--sugar)',
  fat: 'var(--fat)',
  protein: 'var(--protein)',
  additive: 'var(--additive)'
}
const ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [20, 30], [48, 16], [76, 32], [28, 66], [58, 58], [84, 72], [42, 86]
]

function timeLabel(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '--:--'
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
}

function eventTitle(event: DomainEvent): string {
  if (event.type === 'intake') return event.payload.foodName
  if (event.type === 'water') {
    const amount = event.payload.deltaMl
    return amount >= 0 ? `饮水 +${amount} ml` : `饮水修正 ${amount} ml`
  }
  if (event.type === 'exercise') {
    const label =
      event.payload.exerciseType === 'seated-raise'
        ? '坐姿上举'
        : event.payload.exerciseType === 'squat'
          ? '原地深蹲'
          : '开合跳'
    return `${label} · ${event.payload.cameraReps + event.payload.auxiliaryReps} 次`
  }
  return event.payload.note || '补充记录'
}

function eventDetail(event: DomainEvent): string {
  if (event.type === 'intake') {
    const calories =
      event.payload.caloriesKcal === null ? '热量未知' : `${Math.round(event.payload.caloriesKcal)} kcal`
    const unit =
      event.payload.unit === 'portion' || event.payload.unit === 'serving'
        ? '份'
        : event.payload.unit
    return `${event.payload.amount} ${unit} · ${calories} · ${event.payload.sourceLabel}`
  }
  if (event.type === 'water') return event.payload.note || '计入当日饮水'
  if (event.type === 'exercise') {
    const kcal = event.payload.estimatedKcal === null ? '消耗未估算' : `约 ${event.payload.estimatedKcal} kcal`
    return `摄像头 ${event.payload.cameraReps} · 辅助 ${event.payload.auxiliaryReps} · ${kcal}`
  }
  const parts: string[] = []
  if (event.payload.nutrient?.caloriesKcal != null) parts.push(`+${Math.round(event.payload.nutrient.caloriesKcal)} kcal`)
  if (event.payload.waterMl > 0) parts.push(`+${event.payload.waterMl} ml 水`)
  return parts.length > 0 ? parts.join(' · ') : '仅文字说明'
}

function seedHash(seed: string): number {
  let hash = 0
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  return hash
}

function dominantKind(day: ArchiveDay): VisualKind | null {
  let best: VisualKind | null = null
  let max = 0
  for (const aggregate of day.summary.visualAggregates) {
    if (aggregate.count > max) {
      max = aggregate.count
      best = aggregate.kind
    }
  }
  return best
}

interface SpecimenSpot {
  day: ArchiveDay
  x: number
  y: number
  size: number
  color: string | null
}

function buildSpots(days: ArchiveDay[]): SpecimenSpot[] {
  return days.map((day, index) => {
    const anchor = ANCHORS[index % ANCHORS.length]
    const hash = seedHash(day.seed || day.date)
    const x = anchor[0] + ((hash % 9) - 4)
    const y = anchor[1] + (((hash >> 3) % 9) - 4)
    const size = 42 + Math.min(day.summary.visualObjects.length, 7) * 5
    const kind = dominantKind(day)
    return { day, x, y, size, color: kind ? KIND_COLOR[kind] : null }
  })
}

export function ArchivePage() {
  const today = useAppStore((state) => state.today)
  const preferences = usePreferences()
  const [month, setMonth] = useState(() => currentMonth())
  const [days, setDays] = useState<ArchiveDay[]>([])
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [detail, setDetail] = useState<ArchiveDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [detailLoading, setDetailLoading] = useState(false)
  const [error, setError] = useState('')
  const [page, setPage] = useState(0)
  const [supplementOpen, setSupplementOpen] = useState(false)
  const [supplementNote, setSupplementNote] = useState('')
  const [supplementCalories, setSupplementCalories] = useState('')
  const [supplementSugar, setSupplementSugar] = useState('')
  const [supplementFat, setSupplementFat] = useState('')
  const [supplementProtein, setSupplementProtein] = useState('')
  const [supplementWater, setSupplementWater] = useState('')
  const [supplementError, setSupplementError] = useState('')
  const [saving, setSaving] = useState(false)

  const maxMonth = currentMonth()
  const pageCount = Math.max(1, Math.ceil(days.length / PAGE_SIZE))
  const pageDays = useMemo(
    () => days.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE).reverse(),
    [days, page]
  )
  const spots = useMemo(() => buildSpots(pageDays), [pageDays])

  const loadMonth = useCallback(async (targetMonth: string, preserveSelection = false) => {
    setLoading(true)
    setError('')
    try {
      const result = await loadArchiveMonth(targetMonth)
      setDays(result)
      setSelectedDate((current) => {
        if (preserveSelection && current && result.some((day) => day.date === current)) return current
        return result[0]?.date ?? null
      })
      setPage(0)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '历史月份加载失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadMonth(month)
  }, [month, loadMonth])

  useEffect(() => {
    if (!selectedDate) {
      setDetail(null)
      return
    }
    let cancelled = false
    setDetailLoading(true)
    void loadArchiveDetail(selectedDate)
      .then((result) => {
        if (!cancelled) setDetail(result)
      })
      .catch(() => {
        if (!cancelled) setDetail(null)
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedDate])

  const selectDate = useCallback((date: string) => {
    setSelectedDate(date)
    const index = days.findIndex((day) => day.date === date)
    if (index >= 0) setPage(Math.floor(index / PAGE_SIZE))
  }, [days])

  const selectedDay = days.find((day) => day.date === selectedDate) ?? null
  const isToday = selectedDate === today
  const monthStats = useMemo(() => {
    return {
      recorded: days.filter((day) => day.eventCount > 0).length,
      snapshots: days.filter((day) => day.hasSnapshot).length,
      events: days.reduce((sum, day) => sum + day.eventCount, 0)
    }
  }, [days])

  const openSupplement = () => {
    setSupplementNote('')
    setSupplementCalories('')
    setSupplementSugar('')
    setSupplementFat('')
    setSupplementProtein('')
    setSupplementWater('')
    setSupplementError('')
    setSupplementOpen(true)
  }

  const submitSupplement = async (event: FormEvent) => {
    event.preventDefault()
    if (!selectedDate) return
    if (!supplementNote.trim() && !supplementCalories && !supplementSugar && !supplementFat && !supplementProtein && !supplementWater) {
      setSupplementError('至少写一句说明或补一个数据。')
      return
    }
    setSaving(true)
    setSupplementError('')
    try {
      const nutrient: NutrientValues | null =
        supplementCalories || supplementSugar || supplementFat || supplementProtein
          ? {
              caloriesKcal: optionalNonNegative(supplementCalories, '热量'),
              sugarG: optionalNonNegative(supplementSugar, '糖'),
              fatG: optionalNonNegative(supplementFat, '脂肪'),
              proteinG: optionalNonNegative(supplementProtein, '蛋白质')
            }
          : null
      const water = supplementWater ? Number(supplementWater) : 0
      await appStore.addCorrection(
        selectedDate,
        supplementNote.trim() || '补充记录',
        nutrient,
        Number.isFinite(water) && water > 0 ? water : 0
      )
      setSupplementOpen(false)
      const [freshDetail] = await Promise.all([loadArchiveDetail(selectedDate), loadMonth(month, true)])
      setDetail(freshDetail)
    } catch (caught) {
      setSupplementError(caught instanceof Error ? caught.message : '补充记录失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className={styles.panel} aria-label="历史标本">
      <header className={styles.head}>
        <div className={styles.monthNav}>
          <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="上一个月">←</button>
          <strong>{formatChineseMonth(month)}</strong>
          <button
            type="button"
            onClick={() => setMonth(shiftMonth(month, 1))}
            aria-label="下一个月"
            disabled={month >= maxMonth}
          >→</button>
        </div>
        <div className={styles.monthStats}>
          <span><strong>{monthStats.recorded}</strong> 天记录</span>
          <span><strong>{monthStats.snapshots}</strong> 天封存</span>
          <span><strong>{monthStats.events}</strong> 条事件</span>
        </div>
      </header>

      {error ? (
        <div className={styles.errorPanel} role="alert">
          <p>{error}</p>
          <Button variant="secondary" onClick={() => void loadMonth(month)}>重试</Button>
        </div>
      ) : loading ? (
        <div className={styles.loading}>加载中…</div>
      ) : days.length === 0 ? (
        <div className={styles.emptyArchive}>
          <span className={styles.emptyOrb} aria-hidden="true" />
          <h2>这个月还没有标本</h2>
          <p>回今天记录一杯水，第一颗球就有了。</p>
          <Link to="/">回今天</Link>
        </div>
      ) : (
        <>
          <div className={`${styles.constellation} ${preferences.reduceMotion ? styles.still : ''}`}>
            <svg className={styles.lines} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <polyline points={spots.map((spot) => `${spot.x},${spot.y}`).join(' ')} />
            </svg>
            {spots.map((spot) => {
              const selected = spot.day.date === selectedDate
              const empty = spot.day.eventCount === 0
              const sealed = spot.day.hasSnapshot
              return (
                <button
                  key={spot.day.date}
                  type="button"
                  className={[
                    styles.specimen,
                    sealed ? styles.specimenSealed : styles.specimenOpen,
                    selected ? styles.specimenSelected : '',
                    empty ? styles.specimenEmpty : ''
                  ].join(' ')}
                  style={{
                    left: `${spot.x}%`,
                    top: `${spot.y}%`,
                    width: spot.size,
                    height: spot.size,
                    ['--core' as string]: spot.color ?? 'var(--ink-faint)'
                  }}
                  onClick={() => selectDate(spot.day.date)}
                  aria-label={`${formatChineseDate(spot.day.date)}，${spot.day.eventCount} 条事件${sealed ? '，已封存' : ''}`}
                  aria-pressed={selected}
                >
                  <span className={styles.specimenCore} aria-hidden="true" />
                  <span className={styles.specimenLabel}>{Number(spot.day.date.slice(8, 10))}</span>
                </button>
              )
            })}
          </div>

          <div className={styles.pager}>
            <button
              type="button"
              onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}
              disabled={page >= pageCount - 1}
            >← 更早</button>
            <span>{page + 1} / {pageCount}</span>
            <button
              type="button"
              onClick={() => setPage((value) => Math.max(0, value - 1))}
              disabled={page <= 0}
            >更新 →</button>
          </div>

          <div className={styles.dayRail} aria-label="本月日期列表">
            {days.map((day) => (
              <button
                key={day.date}
                type="button"
                className={`${styles.dayChip} ${day.date === selectedDate ? styles.dayChipActive : ''}`}
                onClick={() => selectDate(day.date)}
              >
                <strong>{Number(day.date.slice(8, 10))}</strong>
                <span>{day.eventCount > 0 ? `${day.eventCount} 条` : '空'}</span>
              </button>
            ))}
          </div>

          <hr className={styles.divider} />

          {selectedDay ? (
            <div className={styles.summary}>
              <div className={styles.summaryHead}>
                <div>
                  <h2>{formatChineseDate(selectedDay.date)}</h2>
                  <span className={styles.summaryCode}>{selectedDay.date.replaceAll('-', ' / ')}</span>
                </div>
                <span className={selectedDay.hasSnapshot ? styles.sealedBadge : styles.openBadge}>
                  {selectedDay.hasSnapshot ? '已封存' : isToday ? '今天' : '未封存'}
                </span>
              </div>
              <dl className={styles.summaryStats}>
                <div><dt>摄入</dt><dd>{formatNutrient(selectedDay.summary.calories, ' kcal')}</dd></div>
                <div><dt>饮水</dt><dd>{selectedDay.summary.waterMl} ml</dd></div>
                <div><dt>糖</dt><dd>{formatNutrient(selectedDay.summary.sugar, ' g')}</dd></div>
                <div><dt>运动</dt><dd>{selectedDay.summary.exerciseReps} 次</dd></div>
                <div><dt>成分</dt><dd>{selectedDay.summary.visualObjects.length} 个</dd></div>
                <div><dt>事件</dt><dd>{selectedDay.eventCount} 条</dd></div>
              </dl>
              {selectedDay.hasSnapshot && selectedDay.archivedAt ? (
                <p className={styles.sealedAt}>封存于 {selectedDay.archivedAt.slice(0, 16).replace('T', ' ')}</p>
              ) : null}
              <button type="button" className={styles.supplementLink} onClick={openSupplement}>＋ 补充记录</button>
            </div>
          ) : (
            <p className={styles.hint}>选择一颗标本查看汇总。</p>
          )}

          <div className={styles.timelineCard}>
            <div className={styles.timelineHead}>
              <h3>时间线</h3>
              {detailLoading ? <span className={styles.loadingTag}>加载中…</span> : null}
            </div>
            {!detailLoading && detail && detail.events.length > 0 ? (
              <ol className={styles.timeline}>
                {detail.events.map((event) => (
                  <li key={event.id}>
                    <time>{timeLabel(event.occurredAt)}</time>
                    <span className={`${styles.eventDot} ${styles[`event_${event.type}`]}`} />
                    <div className={styles.eventBody}>
                      <div>
                        <strong>{eventTitle(event)}</strong>
                        <span className={styles.eventType}>{EVENT_LABEL[event.type]}</span>
                        {event.source === 'cloud' ? <span className={styles.cloudTag}>云端</span> : null}
                      </div>
                      <small>{eventDetail(event)}</small>
                    </div>
                  </li>
                ))}
              </ol>
            ) : !detailLoading ? (
              <p className={styles.emptyTimeline}>这一天没有事件。</p>
            ) : null}
          </div>
        </>
      )}

      <Sheet
        open={supplementOpen}
        title={selectedDate ? `${formatChineseDate(selectedDate)} · 补充记录` : '补充记录'}
        description="原记录不会被覆盖，补充值作为新事件叠加。"
        onClose={() => setSupplementOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setSupplementOpen(false)}>取消</Button>
            <Button type="submit" form="supplement-form" loading={saving}>保存补充</Button>
          </>
        }
      >
        <form id="supplement-form" className={styles.supplementForm} onSubmit={submitSupplement}>
          <TextareaField
            label="说明"
            value={supplementNote}
            onChange={(event) => setSupplementNote(event.target.value)}
            placeholder="例如：忘记记录午饭的米饭。"
          />
          <div className={styles.supplementGrid}>
            <Field label="热量" type="number" inputMode="decimal" suffix="kcal" value={supplementCalories} onChange={(event) => setSupplementCalories(event.target.value)} placeholder="可留空" />
            <Field label="糖" type="number" inputMode="decimal" suffix="g" value={supplementSugar} onChange={(event) => setSupplementSugar(event.target.value)} placeholder="可留空" />
            <Field label="脂肪" type="number" inputMode="decimal" suffix="g" value={supplementFat} onChange={(event) => setSupplementFat(event.target.value)} placeholder="可留空" />
            <Field label="蛋白质" type="number" inputMode="decimal" suffix="g" value={supplementProtein} onChange={(event) => setSupplementProtein(event.target.value)} placeholder="可留空" />
            <Field label="饮水" type="number" inputMode="numeric" suffix="ml" value={supplementWater} onChange={(event) => setSupplementWater(event.target.value)} placeholder="可留空" />
          </div>
          {supplementError ? <p className={styles.supplementError} role="alert">{supplementError}</p> : null}
        </form>
      </Sheet>
    </section>
  )
}