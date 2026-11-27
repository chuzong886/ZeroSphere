import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { appStore } from '@/app/AppStore'
import { useAppStore } from '@/app/useAppStore'
import { usePreferences } from '@/app/preferences'
import { OrbStage } from '@/components/OrbStage'
import { ProfileForm } from '@/components/ProfileForm'
import { Button, Field, Sheet } from '@/components/ui'
import { formatChineseDate } from '@/domain/date'
import { formatNutrient, hasAnyIntake } from '@/domain/nutrition'
import type { VisualKind, VisualObject } from '@/domain/types'
import shared from '@/styles/shared.module.css'
import styles from './TodayPage.module.css'

const KIND_LABEL: Record<VisualKind, string> = {
  sugar: '方糖',
  fat: '黄油块',
  protein: '蛋白球',
  additive: '添加剂'
}

export function TodayPage() {
  const today = useAppStore((state) => state.today)
  const profile = useAppStore((state) => state.profile)
  const summary = useAppStore((state) => state.summary)
  const daySeed = useAppStore((state) => state.daySeed)
  const syncStatus = useAppStore((state) => state.sync.status)
  const preferences = usePreferences()
  const [selected, setSelected] = useState<VisualObject | null>(null)
  const [waterSheet, setWaterSheet] = useState(false)
  const [customWater, setCustomWater] = useState('300')
  const [waterError, setWaterError] = useState('')
  const [waterBusy, setWaterBusy] = useState(false)
  const [showList, setShowList] = useState(preferences.listView)

  const goal = profile?.waterGoalMl ?? 2000
  const waterRatio = goal > 0 ? summary.waterMl / goal : 0
  const waterPercent = Math.min(100, Math.round(waterRatio * 100))
  const overGoal = summary.waterMl > goal

  useEffect(() => {
    setShowList(preferences.listView)
  }, [preferences.listView])

  const grouped = useMemo(() => {
    const map: Record<VisualKind, number> = { sugar: 0, fat: 0, protein: 0, additive: 0 }
    for (const object of summary.visualObjects) map[object.kind] += 1
    return map
  }, [summary.visualObjects])

  const addWater = async (delta: number) => {
    if (waterBusy) return
    setWaterBusy(true)
    try {
      await appStore.addWater(delta)
    } catch (error) {
      appStore.notify('error', error instanceof Error ? error.message : '饮水记录失败')
    } finally {
      setWaterBusy(false)
    }
  }

  const submitCustomWater = async (event: FormEvent) => {
    event.preventDefault()
    const amount = Number(customWater)
    if (!Number.isFinite(amount) || amount <= 0 || amount > 5000) {
      setWaterError('请输入 1–5000 ml 的饮水量')
      return
    }
    setWaterError('')
    setWaterSheet(false)
    await addWater(amount)
  }

  if (!profile) {
    return (
      <section className={shared.page}>
        <div className={styles.intro}>
          <div className={styles.introCopy}>
            <p className={shared.eyebrow}>ZeroSphere · 清零球</p>
            <h1>
              把今天吃进去的，
              <br />
              变成一颗看得见的球。
            </h1>
            <p>
              一杯水、一份饭、一次运动，都会改变球里的世界。这里没有登录墙，记录只保存在这台设备上。
              先给身体一个基准，玻璃球才知道今天该装多少。
            </p>
            <div className={styles.introChips}>
              <span>本机优先</span>
              <span>不吃数据饭</span>
              <span>3D 可交互</span>
            </div>
          </div>
          <div className={styles.introOrb} aria-hidden="true">
            <span className={styles.introOrbCore} />
            <span className={styles.sugarChip} />
            <span className={styles.fatChip} />
            <span className={styles.proteinChip} />
          </div>
        </div>

        <div className={styles.setupCard}>
          <div className={styles.setupHead}>
            <div>
              <p className={shared.eyebrow}>第一步 · 只用 10 秒</p>
              <h2>建立身体基准</h2>
              <p>四项数据只用于计算基础代谢、饮水目标与营养参考线，随时可以改。</p>
            </div>
            <span className={styles.stepBadge}>01</span>
          </div>
          <ProfileForm profile={profile} />
        </div>

        <div className={styles.previewRow}>
          <article>
            <span>之后你会看到</span>
            <strong>每日一颗玻璃球</strong>
            <p>成分配料按规则落入球中，拖动、点击都能查看来源。</p>
          </article>
          <article>
            <span>不会发生</span>
            <strong>没有依据的营养数字</strong>
            <p>查不到就标未知，不用大模型猜一份宫保鸡丁。</p>
          </article>
          <article>
            <span>到 24 点</span>
            <strong>自动封存历史</strong>
            <p>今天变成可回看的标本，明天重新从空球开始。</p>
          </article>
        </div>
      </section>
    )
  }

  return (
    <section className={shared.page}>
      <header className={shared.pageHeader}>
        <div>
          <p className={shared.eyebrow}>{today.replaceAll('-', ' · ')}</p>
          <h1>今天的玻璃球</h1>
          <p>{formatChineseDate(today)}，先把身体照顾好，再谈清零。</p>
        </div>
        <div className={styles.headerActions}>
          {syncStatus === 'needs_review' ? (
            <Link className={styles.syncLink} to="/settings">
              有云端记录待确认
            </Link>
          ) : null}
          <Link to="/food" className={styles.logFood}>
            + 记录进食
          </Link>
        </div>
      </header>

      <div className={styles.dashboard}>
        <div className={styles.orbPanel}>
          <div className={styles.orbTop}>
            <span className={styles.orbLabel}>TODAY / ORB</span>
            <button type="button" className={styles.listToggle} onClick={() => setShowList((value) => !value)}>
              {showList ? '收起列表' : '文本列表'}
            </button>
          </div>
          <OrbStage
            summary={summary}
            seed={daySeed || today}
            waterGoalMl={goal}
            reducedMotion={preferences.reduceMotion}
            onSelectObject={setSelected}
          />
          <div className={styles.orbLegend}>
            <span>
              <i className={styles.sugarDot} /> {grouped.sugar} 糖
            </span>
            <span>
              <i className={styles.fatDot} /> {grouped.fat} 脂
            </span>
            <span>
              <i className={styles.proteinDot} /> {grouped.protein} 蛋白
            </span>
            <span>
              <i className={styles.additiveDot} /> {grouped.additive} 添加
            </span>
          </div>
        </div>

        <div className={styles.side}>
          <article className={styles.waterCard}>
            <div className={styles.waterHead}>
              <div>
                <span className={styles.cardLabel}>饮水</span>
                <strong>
                  {summary.waterMl}
                  <small> / {goal} ml</small>
                </strong>
              </div>
              <span className={styles.waterPercent}>{waterPercent}%</span>
            </div>
            <div
              className={styles.waterTrack}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={goal}
              aria-valuenow={summary.waterMl}
              aria-label="今日饮水进度"
            >
              <span style={{ width: `${waterPercent}%` }} />
            </div>
            <p className={styles.waterHint}>
              {overGoal ? '已达到目标，液面保持满杯，真实饮水量仍会继续记录。' : `还差 ${Math.max(0, goal - summary.waterMl)} ml 到今天的参考目标。`}
            </p>
            <div className={styles.waterActions}>
              <Button variant="secondary" onClick={() => void addWater(250)} loading={waterBusy} disabled={waterBusy}>
                +250 ml
              </Button>
              <Button variant="amber" onClick={() => setWaterSheet(true)} disabled={waterBusy}>
                自定义
              </Button>
              <Button variant="ghost" onClick={() => void addWater(-250)} disabled={waterBusy || summary.waterMl <= 0}>
                −250
              </Button>
            </div>
          </article>

          <div className={styles.statGrid}>
            <article className={styles.statCard}>
              <span>摄入</span>
              <strong>{formatNutrient(summary.calories, ' kcal')}</strong>
              <small>{hasAnyIntake(summary) ? '由已记录食物汇总' : '还没有食物记录'}</small>
            </article>
            <article className={styles.statCard}>
              <span>糖</span>
              <strong>{formatNutrient(summary.sugar, ' g')}</strong>
              <small>参考线 {profile.sugarRefG} g</small>
            </article>
            <article className={styles.statCard}>
              <span>脂肪</span>
              <strong>{formatNutrient(summary.fat, ' g')}</strong>
              <small>参考线 {profile.fatRefG} g</small>
            </article>
            <article className={styles.statCard}>
              <span>运动</span>
              <strong>{summary.exerciseReps} 次</strong>
              <small>
                {summary.exerciseReps > 0
                  ? summary.exerciseCaloriesKcal > 0
                    ? `约 ${summary.exerciseCaloriesKcal} kcal`
                    : '消耗不足 1 kcal'
                  : '等待第一次运动'}
              </small>
            </article>
          </div>

          <article className={styles.quickCard}>
            <span className={styles.cardLabel}>今天还能做什么</span>
            <Link to="/food" className={styles.quickLink}>
              <span className={styles.quickIcon}>01</span>
              <span>
                <strong>记录一份食物</strong>
                <small>条码 / 菜名 / 手动，先看成分再入球</small>
              </span>
              <span className={styles.arrow}>→</span>
            </Link>
            <Link to="/exercise" className={styles.quickLink}>
              <span className={styles.quickIcon}>02</span>
              <span>
                <strong>开始一次体感运动</strong>
                <small>摄像头真实计数，空格只算辅助</small>
              </span>
              <span className={styles.arrow}>→</span>
            </Link>
            <Link to="/archive" className={styles.quickLink}>
              <span className={styles.quickIcon}>03</span>
              <span>
                <strong>翻看历史标本</strong>
                <small>已封存的日期不可直接改，可补记录</small>
              </span>
              <span className={styles.arrow}>→</span>
            </Link>
          </article>
        </div>
      </div>

      {showList ? (
        <section className={styles.listSection} aria-label="玻璃球成分文本列表">
          <div className={shared.sectionTitle}>
            <h2>球里的全部成分</h2>
            <span className={styles.listMeta}>文字等价视图</span>
          </div>
          {summary.visualObjects.length === 0 && summary.visualAggregates.length === 0 ? (
            <div className={shared.empty}>还没有成分物体。记录食物后，这里会按真实营养数据列出。</div>
          ) : (
            <div className={styles.objectList}>
              {summary.visualObjects.map((object) => (
                <button key={object.id} type="button" className={styles.objectRow} onClick={() => setSelected(object)}>
                  <span className={`${styles.kindDot} ${styles[`dot_${object.kind}`]}`} />
                  <span>{object.label}</span>
                  <small>
                    {object.grams > 0 ? `约 ${object.grams} g` : '来自配料表'} · {KIND_LABEL[object.kind]}
                  </small>
                  <span>查看 →</span>
                </button>
              ))}
              {summary.visualAggregates.map((aggregate) => (
                <div key={`${aggregate.kind}-${aggregate.label}`} className={styles.objectRow}>
                  <span className={`${styles.kindDot} ${styles[`dot_${aggregate.kind}`]}`} />
                  <span>{aggregate.label} × {aggregate.count}</span>
                  <small>超出单球展示上限，合并显示</small>
                  <span>汇总</span>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      <Sheet
        open={Boolean(selected)}
        title={selected?.label ?? '成分详情'}
        description={selected ? KIND_LABEL[selected.kind] : undefined}
        onClose={() => setSelected(null)}
        footer={<Button onClick={() => setSelected(null)}>知道了</Button>}
      >
        {selected ? (
          <div className={styles.objectDetail}>
            <span className={`${styles.detailOrb} ${styles[`dot_${selected.kind}`]}`} />
            <dl>
              <div>
                <dt>代表什么</dt>
                <dd>{selected.detail}</dd>
              </div>
              <div>
                <dt>约合</dt>
                <dd>{selected.grams > 0 ? `${selected.grams} 克` : '来自可验证配料表的一项'}</dd>
              </div>
              <div>
                <dt>来源记录</dt>
                <dd>{selected.sourceEventId}</dd>
              </div>
            </dl>
            <p>物体只表达营养或配料事实，不代表医学结论。来源食物可在历史时间线中回看。</p>
          </div>
        ) : null}
      </Sheet>

      <Sheet
        open={waterSheet}
        title="记录一次饮水"
        description="按真实喝下的量记录，液面是视觉反馈，不会替代记录。"
        onClose={() => setWaterSheet(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setWaterSheet(false)}>
              取消
            </Button>
            <Button type="submit" form="custom-water-form" loading={waterBusy}>
              记录饮水
            </Button>
          </>
        }
      >
        <form id="custom-water-form" onSubmit={submitCustomWater} className={styles.waterForm}>
          <Field
            label="饮水量"
            type="number"
            inputMode="numeric"
            min={1}
            max={5000}
            suffix="ml"
            value={customWater}
            onChange={(event) => setCustomWater(event.target.value)}
            error={waterError}
            autoFocus
          />
          <div className={styles.quickAmounts}>
            {[150, 250, 350, 500].map((amount) => (
              <button key={amount} type="button" onClick={() => setCustomWater(String(amount))}>
                {amount} ml
              </button>
            ))}
          </div>
          <p className={styles.formNote}>杯量不确定时可以估一个值，之后可用负量修正。</p>
        </form>
      </Sheet>
    </section>
  )
}