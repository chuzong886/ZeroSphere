import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useAppStore } from '@/app/useAppStore'
import { appStore } from '@/app/AppStore'
import { usePreferences } from '@/app/preferences'
import { useScene, useVessel } from '@/scene/SceneProvider'
import { experimentLimits } from '@/web3d/experiment'
import { ProfileForm } from '@/components/ProfileForm'
import { Button, Field, Sheet } from '@/components/ui'
import { formatNutrient, visualEnergyKcal } from '@/domain/nutrition'
import { waterLevelRatio } from '@/domain/profile'
import { formatChineseDate } from '@/domain/date'
import type { VisualKind, VisualObject } from '@/domain/types'
import styles from './TodayPage.module.css'

const KINDS: Array<{ kind: VisualKind; label: string; color: string; rule: string }> = [
  { kind: 'sugar', label: '方糖', color: 'var(--sugar)', rule: '每块约 5 g 糖' },
  { kind: 'fat', label: '黄油块', color: 'var(--fat)', rule: '每块约 5 g 脂肪' },
  { kind: 'protein', label: '蛋白球', color: 'var(--protein)', rule: '每颗约 5 g 蛋白质' },
  { kind: 'additive', label: '添加剂', color: 'var(--additive)', rule: '每种可验证添加剂一颗' }
]

function DropIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3c3.2 4.1 6 7.3 6 10.5A6 6 0 0 1 6 13.5C6 10.3 8.8 7.1 12 3z" />
    </svg>
  )
}

export function TodayPage() {
  const profile = useAppStore((s) => s.profile)
  const summary = useAppStore((s) => s.summary)
  const today = useAppStore((s) => s.today)
  const prefs = usePreferences()
  const host = useScene()
  const status = useVessel('planet-ring')

  const [selectedObject, setSelectedObject] = useState<VisualObject | null>(null)
  const [selectedKind, setSelectedKind] = useState<VisualKind | null>(null)
  const [waterSheet, setWaterSheet] = useState(false)
  const [customWater, setCustomWater] = useState('300')
  const [waterError, setWaterError] = useState('')
  const [listPage, setListPage] = useState(0)
  const sigRef = useRef('')

  const goal = profile?.waterGoalMl ?? 2000
  const ready = Boolean(host) && status.state === 'ready' && status.vessel === 'planet-ring'

  const counts = useMemo(() => {
    const map: Record<VisualKind, number> = { sugar: 0, fat: 0, protein: 0, additive: 0 }
    for (const object of summary.visualObjects) map[object.kind] += 1
    return map
  }, [summary.visualObjects])

  useEffect(() => {
    if (!host || !ready) return
    const signature = summary.visualObjects.map((object) => `${object.id}:${object.grams}`).join('|')
    if (signature === sigRef.current) return
    let cancelled = false
    void (async () => {
      host.clear()
      let total = 0
      for (const object of summary.visualObjects) {
        if (cancelled || total >= experimentLimits.maxPieces) return
        const definition = host.ingredientByKind(object.kind)
        if (!definition) continue
        await host.addPiece(definition, visualEnergyKcal(object.kind, object.grams), object.grams)
        if (cancelled) return
        total += 1
      }
      // 同步完整成功才写签名：被 StrictMode/换页取消的半成品不得挡住下一遍重同步
      if (!cancelled) sigRef.current = signature
    })()
    return () => {
      cancelled = true
    }
  }, [host, ready, summary.visualObjects])

  // 必须排在成分同步之后：experiment.clear() 会把 level/fill 归零，
  // 依赖 counts 保证换页返回或成分变化后水位重新刷上。
  useEffect(() => {
    if (!host || !ready) return
    host.setLevel(Math.round(waterLevelRatio(summary.waterMl, goal) * 100))
  }, [host, ready, summary.waterMl, goal, counts])

  const addWater = (delta: number) => {
    void appStore.addWater(delta)
  }

  const submitCustomWater = (event: FormEvent) => {
    event.preventDefault()
    const value = Number(customWater)
    if (!Number.isFinite(value) || value < 1 || value > 5000) {
      setWaterError('请输入 1–5000 ml')
      return
    }
    setWaterError('')
    void appStore.addWater(Math.round(value))
    setWaterSheet(false)
  }

  if (!profile) {
    return (
      <section className={styles.onboard} aria-label="建立身体档案">
        <h1>先建立身体档案</h1>
        <ProfileForm profile={null} />
      </section>
    )
  }

  const kindInfo = selectedKind ? KINDS.find((k) => k.kind === selectedKind) : null
  const listPageCount = Math.max(1, Math.ceil(summary.visualObjects.length / 5))
  const safeListPage = Math.min(listPage, listPageCount - 1)
  const pageObjects = summary.visualObjects.slice(safeListPage * 5, safeListPage * 5 + 5)

  return (
    <>
      <header className={styles.hero}>
        <p className={styles.heroDay}>今日</p>
        <p className={styles.heroDate}>{formatChineseDate(today)}</p>
        <span className={styles.heroState}>进行中</span>
      </header>

      {prefs.listView ? (
        <section className={styles.listPanel} aria-label="今日成分列表">
          <h2 className={styles.panelTitle}>成分列表</h2>
          <div className={styles.waterActions}>
            <button type="button" className={styles.waterBtn} onClick={() => addWater(250)}><DropIcon />+250</button>
            <button type="button" className={styles.waterBtn} onClick={() => addWater(-250)} disabled={summary.waterMl <= 0}><DropIcon />−250</button>
            <button type="button" className={`${styles.waterBtn} ${styles.waterCustom}`} onClick={() => setWaterSheet(true)}><DropIcon />自定义</button>
          </div>
          {summary.visualObjects.length === 0 ? (
            <p className={styles.empty}>还没有进食记录。</p>
          ) : (
            <>
              <ul className={styles.objectList}>
                {pageObjects.map((object) => (
                  <li key={object.id}>
                    <button type="button" className={styles.objectRow} onClick={() => setSelectedObject(object)}>
                      <span className={styles.dot} style={{ background: `var(--${object.kind})` }} aria-hidden="true" />
                      {object.label}
                      <span className={styles.objectGrams}>{object.grams} g</span>
                    </button>
                  </li>
                ))}
              </ul>
              {listPageCount > 1 ? (
                <div className={styles.pager}>
                  <button type="button" onClick={() => setListPage(safeListPage - 1)}
                    disabled={safeListPage === 0} aria-label="上一页">‹</button>
                  <span className={styles.pagerCount}>{safeListPage + 1} / {listPageCount}</span>
                  <button type="button" onClick={() => setListPage(safeListPage + 1)}
                    disabled={safeListPage >= listPageCount - 1} aria-label="下一页">›</button>
                </div>
              ) : null}
            </>
          )}
        </section>
      ) : (
        <section className={styles.panel} aria-label="今日读数">
          <h2 className={styles.panelTitle}>今日读数</h2>
          <div className={styles.waterActions}>
            <button type="button" className={styles.waterBtn} onClick={() => addWater(250)} aria-label="加 250 毫升水"><DropIcon />+250</button>
            <button type="button" className={styles.waterBtn} onClick={() => addWater(-250)} disabled={summary.waterMl <= 0} aria-label="减 250 毫升水"><DropIcon />−250</button>
            <button type="button" className={`${styles.waterBtn} ${styles.waterCustom}`} onClick={() => setWaterSheet(true)}><DropIcon />自定义</button>
          </div>

          <div className={styles.metrics}>
            <div className={styles.metric}>
              <span className={styles.metricValue}>{formatNutrient(summary.calories, 'kcal')}</span>
              <span className={styles.metricLabel}>热量</span>
            </div>
            <div className={styles.metric}>
              <span className={styles.metricValue}>{formatNutrient(summary.sugar, 'g')}</span>
              <span className={styles.metricLabel}>
                <span className={styles.dot} style={{ background: 'var(--sugar)' }} aria-hidden="true" />糖
              </span>
            </div>
            <div className={styles.metric}>
              <span className={styles.metricValue}>{formatNutrient(summary.fat, 'g')}</span>
              <span className={styles.metricLabel}>
                <span className={styles.dot} style={{ background: 'var(--fat)' }} aria-hidden="true" />脂肪
              </span>
            </div>
            <div className={styles.metric}>
              <span className={styles.metricValue}>{formatNutrient(summary.protein, 'g')}</span>
              <span className={styles.metricLabel}>
                <span className={styles.dot} style={{ background: 'var(--protein)' }} aria-hidden="true" />蛋白质
              </span>
            </div>
          </div>

          <hr className={styles.divider} />

          <div className={styles.legend}>
            {KINDS.map(({ kind, label, color }) => (
              <button key={kind} type="button" className={styles.legendRow} onClick={() => setSelectedKind(kind)}>
                <span className={styles.dot} style={{ background: color }} aria-hidden="true" />
                <span className={styles.legendName}>{label}</span>
                <span className={styles.legendCount}>{counts[kind]}</span>
              </button>
            ))}
          </div>
          {summary.visualObjects.length === 0 ? <p className={styles.empty}>球里还是空的，去进食页放入第一颗。</p> : null}
        </section>
      )}

      <Sheet open={waterSheet} title="自定义饮水" onClose={() => setWaterSheet(false)}
        footer={<Button type="submit" form="water-form">记录</Button>}>
        <form id="water-form" onSubmit={submitCustomWater} noValidate>
          <div className={styles.quickAmounts}>
            {[150, 250, 350, 500].map((amount) => (
              <button key={amount} type="button" onClick={() => setCustomWater(String(amount))}>{amount}</button>
            ))}
          </div>
          <Field label="饮水量" type="number" inputMode="numeric" min={1} max={5000} suffix="ml"
            value={customWater} onChange={(e) => setCustomWater(e.target.value)} error={waterError} />
        </form>
      </Sheet>

      <Sheet open={Boolean(selectedObject)} title={selectedObject?.label ?? ''} onClose={() => setSelectedObject(null)}>
        {selectedObject ? (
          <div>
            <span className={styles.detailKind}>
              <span className={styles.dot} style={{ background: `var(--${selectedObject.kind})` }} aria-hidden="true" />
              {KINDS.find((k) => k.kind === selectedObject.kind)?.label}
            </span>
            <div className={styles.detailGrams}>{selectedObject.grams} g</div>
            <p className={styles.detailNote}>{selectedObject.detail}</p>
          </div>
        ) : null}
      </Sheet>

      <Sheet open={Boolean(kindInfo)} title={kindInfo?.label ?? ''} onClose={() => setSelectedKind(null)}>
        {kindInfo ? (
          <div>
            <span className={styles.detailKind}>
              <span className={styles.dot} style={{ background: kindInfo.color }} aria-hidden="true" />
              换算规则
            </span>
            <div className={styles.detailGrams}>{counts[kindInfo.kind]} 个</div>
            <p className={styles.detailNote}>{kindInfo.rule}。只统计可验证字段，未知营养不计入。</p>
          </div>
        ) : null}
      </Sheet>
    </>
  )
}