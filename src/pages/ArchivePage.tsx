import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { appStore } from '@/app/AppStore'
import { useAppStore } from '@/app/useAppStore'
import { usePreferences } from '@/app/preferences'
import { ArchiveGallery } from '@/components/ArchiveGallery'
import { Button, Field, Sheet, TextareaField } from '@/components/ui'
import { currentMonth, formatChineseDate, formatChineseMonth, monthRange, shiftMonth } from '@/domain/date'
import { formatNutrient } from '@/domain/nutrition'
import { optionalNonNegative } from '@/domain/food'
import type { DomainEvent, NutrientValues } from '@/domain/types'
import { loadArchiveDetail, loadArchiveMonth, type ArchiveDay, type ArchiveDetail } from '@/services/archiveService'
import shared from '@/styles/shared.module.css'
import styles from './ArchivePage.module.css'

const PAGE_SIZE = 7
const EVENT_LABEL: Record<DomainEvent['type'], string> = {
  intake: '进食',
  water: '饮水',
  exercise: '运动',
  correction: '补记'
}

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
    return `${event.payload.amount} ${event.payload.unit} · ${calories} · ${event.payload.sourceLabel}`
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

  const currentMonthValue = currentMonth()
  const maxMonth = currentMonthValue
  const pageCount = Math.max(1, Math.ceil(days.length / PAGE_SIZE))
  const pageDays = useMemo(
    () => days.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE).reverse(),
    [days, page]
  )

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
  const archived = selectedDay?.hasSnapshot ?? false
  const monthStats = useMemo(() => {
    return {
      days: days.length,
      recorded: days.filter((day) => day.eventCount > 0).length,
      snapshots: days.filter((day) => day.hasSnapshot).length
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
      setSupplementError('至少写一句说明或补一个数据，避免产生空记录。')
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
    <section className={shared.page}>
      <header className={shared.pageHeader}>
        <div>
          <p className={shared.eyebrow}>ARCHIVE / SPECIMEN</p>
          <h1>历史玻璃球库。</h1>
          <p>每天 24 点后封存成不可变标本。记录可以在历史中补记，但不会悄悄改写昨天。</p>
        </div>
        <div className={styles.monthNav}>
          <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="上一个月">
            ←
          </button>
          <strong>{formatChineseMonth(month)}</strong>
          <button
            type="button"
            onClick={() => setMonth(shiftMonth(month, 1))}
            aria-label="下一个月"
            disabled={month >= maxMonth}
          >
            →
          </button>
        </div>
      </header>

      <div className={styles.monthStats}>
        <span><strong>{monthStats.recorded}</strong> 天有记录</span>
        <span><strong>{monthStats.snapshots}</strong> 天已封存</span>
        <span><strong>{days.reduce((sum, day) => sum + day.eventCount, 0)}</strong> 条事件</span>
        <span className={styles.monthRange}>{monthRange(month).start} — {monthRange(month).end}</span>
      </div>

      {error ? (
        <div className={styles.errorPanel} role="alert">
          <p>{error}</p>
          <Button variant="secondary" onClick={() => void loadMonth(month)}>重试</Button>
        </div>
      ) : loading ? (
        <div className={shared.empty}>正在打开 {formatChineseMonth(month)} 的标本柜…</div>
      ) : days.length === 0 ? (
        <div className={styles.emptyArchive}>
          <span className={styles.emptyOrb} aria-hidden="true" />
          <h2>这个月还没有玻璃球</h2>
          <p>当前月份以前的记录会自动封存。先回今天喝一杯水，第一颗球就有了。</p>
          <Link to="/">回今天的玻璃球</Link>
        </div>
      ) : (
        <>
          <div className={styles.galleryLayout}>
            <div className={styles.galleryColumn}>
              <ArchiveGallery
                days={pageDays}
                selectedDate={selectedDate}
                onSelect={selectDate}
                reducedMotion={preferences.reduceMotion}
              />
              <div className={styles.pager}>
                <button
                  type="button"
                  onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}
                  disabled={page >= pageCount - 1}
                >
                  ← 更早
                </button>
                <span>{page + 1} / {pageCount} · 最近在前</span>
                <button
                  type="button"
                  onClick={() => setPage((value) => Math.max(0, value - 1))}
                  disabled={page <= 0}
                >
                  更新 →
                </button>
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
            </div>

            <aside className={styles.summaryCard}>
              {selectedDay ? (
                <>
                  <div className={styles.summaryHead}>
                    <div>
                      <span className={styles.kicker}>{selectedDay.hasSnapshot ? 'SEALED SPECIMEN' : isToday ? 'STILL OPEN' : 'NO SNAPSHOT'}</span>
                      <h2>{formatChineseDate(selectedDay.date)}</h2>
                      <p>{selectedDay.date.replaceAll('-', ' / ')}</p>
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
                  <p className={styles.summaryNote}>
                    {selectedDay.hasSnapshot
                      ? `封存于 ${selectedDay.archivedAt?.slice(0, 16).replace('T', ' ') ?? '当日结束'}。快照不可直接编辑。`
                      : isToday
                        ? '今天还没有封存，仍可继续记录；到 24 点会自动结为标本。'
                        : '这一天没有可封存的快照。空日期不会生成虚假成分。'}
                  </p>
                  <div className={styles.summaryActions}>
                    <Button
                      variant="secondary"
                      onClick={() => document.getElementById('archive-timeline')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                    >
                      查看时间线
                    </Button>
                    <button type="button" className={styles.supplementLink} onClick={openSupplement}>
                      新增补充记录
                    </button>
                  </div>
                </>
              ) : (
                <p className={shared.muted}>选择一颗玻璃球查看汇总。</p>
              )}
            </aside>
          </div>

          <div className={styles.detailGrid}>
            <div className={styles.timelineCard} id="archive-timeline">
              <div className={shared.sectionTitle}>
                <h2>{selectedDate ? formatChineseDate(selectedDate) : '选择日期'}的时间线</h2>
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
                <div className={styles.emptyTimeline}>
                  <strong>这一天没有事件。</strong>
                  <p>空记录也会保留，但不会伪造食物、饮水或运动。</p>
                </div>
              ) : null}
            </div>

            <aside className={styles.immutableCard}>
              <span className={styles.kicker}>IMMUTABLE RECORD</span>
              <h3>{archived ? '已封存，不可直接修改' : '补充记录不会改写原始数据'}</h3>
              <p>
                历史快照保留当天的营养汇总、成分数量、液体比例和重建种子。需要更正时，系统新增一条带时间和说明的补充记录，
                不覆盖旧值。
              </p>
              <dl>
                <div><dt>重建种子</dt><dd>{selectedDay?.seed.slice(0, 12) ?? '—'}</dd></div>
                <div><dt>封存状态</dt><dd>{archived ? '不可变快照' : isToday ? '今日开放' : '无快照'}</dd></div>
                <div><dt>补充方式</dt><dd>新增审计事件</dd></div>
              </dl>
              <Button variant="secondary" onClick={openSupplement} disabled={!selectedDate}>
                新增补充记录
              </Button>
            </aside>
          </div>
        </>
      )}

      <Sheet
        open={supplementOpen}
        title={selectedDate ? `${formatChineseDate(selectedDate)} · 补充记录` : '补充记录'}
        description="原记录不会被覆盖。补充值会作为新事件叠加显示，并保留时间与说明。"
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
            label="为什么补充"
            value={supplementNote}
            onChange={(event) => setSupplementNote(event.target.value)}
            placeholder="例如：忘记记录午饭的米饭，或饮水杯量修正。"
            hint="这会出现在历史时间线中，保留审计说明。"
          />
          <div className={styles.supplementGrid}>
            <Field label="热量" type="number" inputMode="decimal" suffix="kcal" value={supplementCalories} onChange={(event) => setSupplementCalories(event.target.value)} placeholder="可留空" />
            <Field label="糖" type="number" inputMode="decimal" suffix="g" value={supplementSugar} onChange={(event) => setSupplementSugar(event.target.value)} placeholder="可留空" />
            <Field label="脂肪" type="number" inputMode="decimal" suffix="g" value={supplementFat} onChange={(event) => setSupplementFat(event.target.value)} placeholder="可留空" />
            <Field label="蛋白质" type="number" inputMode="decimal" suffix="g" value={supplementProtein} onChange={(event) => setSupplementProtein(event.target.value)} placeholder="可留空" />
            <Field label="饮水补充" type="number" inputMode="numeric" suffix="ml" value={supplementWater} onChange={(event) => setSupplementWater(event.target.value)} placeholder="可留空" />
          </div>
          {supplementError ? <p className={styles.supplementError} role="alert">{supplementError}</p> : null}
          <p className={styles.supplementHint}>
            未填字段保持未知。补充记录不会凭空生成没有依据的添加剂或配料。
          </p>
        </form>
      </Sheet>
    </section>
  )
}