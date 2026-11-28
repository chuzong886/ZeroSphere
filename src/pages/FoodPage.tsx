import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { appStore } from '@/app/AppStore'
import { useAppStore } from '@/app/useAppStore'
import { useScene, useVessel } from '@/scene/SceneProvider'
import { experimentLimits } from '@/web3d/experiment'
import type { IntakeDraft } from '@/domain/events'
import type { LocalFood, NutrientValues, VisualGroup } from '@/domain/types'
import { createId } from '@/domain/seed'
import {
  foodToNutrients,
  optionalNonNegative,
  requirePositive,
  scaleNutrients,
  servingUnitLabel
} from '@/domain/food'
import { buildVisualGroups } from '@/domain/nutrition'
import {
  detectAdditives,
  isValidBarcode,
  loadLocalFoods,
  lookupBarcode,
  searchLocalFoods,
  splitIngredients,
  type BarcodeProduct
} from '@/services/foodService'
import { ApiError } from '@/lib/api'
import { downloadSlip } from '@/lib/slipImage'
import { BarcodeScanner } from '@/components/BarcodeScanner'
import { ReceiptPreview } from '@/components/Receipt'
import { Button, Field, SelectField, Sheet, TextareaField } from '@/components/ui'
import styles from './FoodPage.module.css'

type Method = 'barcode' | 'local' | 'manual'
type Step = 'entry' | 'results' | 'nutrition' | 'portion' | 'anatomy' | 'receipt' | 'done'
type PendingFood = Omit<IntakeDraft, 'visualGroups'>

const MACROS: Array<{ key: keyof NutrientValues; label: string; unit: string }> = [
  { key: 'caloriesKcal', label: '热量', unit: 'kcal' },
  { key: 'sugarG', label: '糖', unit: 'g' },
  { key: 'fatG', label: '脂肪', unit: 'g' },
  { key: 'proteinG', label: '蛋白质', unit: 'g' }
]

function formatValue(value: number | null, unit: string): string {
  if (value === null) return '未知'
  const rounded = value >= 100 ? Math.round(value) : Math.round(value * 10) / 10
  return `${rounded}${unit}`
}

function guessUnit(name: string): 'g' | 'ml' {
  return /饮|水|汁|奶|茶|咖啡|汽水|可乐|酸奶|乳/.test(name) ? 'ml' : 'g'
}


function intakeUnitLabel(unit: 'g' | 'ml' | 'serving' | 'portion'): string {
  return unit === 'portion' || unit === 'serving' ? '份' : unit
}

function isKnown(values: NutrientValues): boolean {
  return values.caloriesKcal !== null || values.sugarG !== null || values.fatG !== null || values.proteinG !== null
}

export function FoodPage() {
  const today = useAppStore((state) => state.today)
  const host = useScene()
  const status = useVessel('glass-bottle')
  const [method, setMethod] = useState<Method>('local')
  const [step, setStep] = useState<Step>('entry')
  const [foods, setFoods] = useState<LocalFood[]>([])
  const [foodLibraryError, setFoodLibraryError] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<ReturnType<typeof searchLocalFoods>>([])
  const [resultPage, setResultPage] = useState(0)
  const [localFood, setLocalFood] = useState<LocalFood | null>(null)
  const [barcode, setBarcode] = useState('')
  const [barcodeProduct, setBarcodeProduct] = useState<BarcodeProduct | null>(null)
  const [barcodeLoading, setBarcodeLoading] = useState(false)
  const [barcodeError, setBarcodeError] = useState('')
  const [scannerOpen, setScannerOpen] = useState(false)
  const [amountInput, setAmountInput] = useState('100')
  const [barcodeUnit, setBarcodeUnit] = useState<'g' | 'ml'>('g')
  const [portionError, setPortionError] = useState('')
  const [review, setReview] = useState<PendingFood | null>(null)
  const [selectedGroup, setSelectedGroup] = useState<VisualGroup | null>(null)
  const [committing, setCommitting] = useState(false)
  const [commitError, setCommitError] = useState('')
  const [savedEventId, setSavedEventId] = useState<string | null>(null)
  const [manualName, setManualName] = useState('')
  const [manualAmount, setManualAmount] = useState('')
  const [manualUnit, setManualUnit] = useState<'g' | 'ml'>('g')
  const [manualCalories, setManualCalories] = useState('')
  const [manualSugar, setManualSugar] = useState('')
  const [manualFat, setManualFat] = useState('')
  const [manualProtein, setManualProtein] = useState('')
  const [manualIngredients, setManualIngredients] = useState('')
  const [manualAdditives, setManualAdditives] = useState('')
  const [manualError, setManualError] = useState('')
  const pendingEventId = useRef<string | null>(null)
  const bottleSig = useRef('')

  const ready = Boolean(host) && status.state === 'ready' && status.vessel === 'glass-bottle'

  useEffect(() => {
    let cancelled = false
    void loadLocalFoods()
      .then((data) => {
        if (!cancelled) setFoods(data)
      })
      .catch(() => {
        if (!cancelled) setFoodLibraryError('本地食物库暂时无法加载，仍可手动录入。')
      })
    return () => {
      cancelled = true
    }
  }, [])

  const finalGroups = useMemo(() => (review ? buildVisualGroups(review.values, review.additives) : []), [review])

  useEffect(() => {
    if (!host || !ready) return
    const show = step === 'anatomy' || step === 'receipt'
    const signature = show ? finalGroups.map((g) => `${g.kind}:${g.count}`).join('|') : 'empty'
    if (signature === bottleSig.current) return
    let cancelled = false
    void (async () => {
      host.clear()
      if (!show) {
        host.setLevel(0)
        if (!cancelled) bottleSig.current = signature
        return
      }
      host.setLevel(62)
      let total = 0
      for (const group of finalGroups) {
        const definition = host.ingredientByKind(group.kind)
        if (!definition) continue
        const amount = Math.min(group.count, experimentLimits.maxPieces - total)
        for (let i = 0; i < amount; i += 1) {
          if (cancelled || total >= experimentLimits.maxPieces) return
          await host.addPiece(definition)
          if (cancelled) return
          total += 1
        }
      }
      // 同步完整成功才写签名：被取消的半成品不得挡住下一遍重同步
      if (!cancelled) bottleSig.current = signature
    })()
    return () => {
      cancelled = true
    }
  }, [host, ready, step, finalGroups])

  const slip = useMemo(() => {
    if (!review) return null
    return {
      kicker: 'ZeroSphere / INTAKE',
      title: review.foodName,
      subtitle: `${review.amount} ${intakeUnitLabel(review.unit)} · ${today.replaceAll('-', '.')}`,
      timestamp: new Date().toISOString(),
      rows: [
        ['份量', review.servingLabel],
        ['热量', formatValue(review.values.caloriesKcal, ' kcal')],
        ['糖', formatValue(review.values.sugarG, ' g')],
        ['脂肪', formatValue(review.values.fatG, ' g')],
        ['蛋白质', formatValue(review.values.proteinG, ' g')],
        ['来源', review.sourceLabel],
        ['成分物体', `${finalGroups.reduce((sum, group) => sum + group.count, 0)} 个`]
      ] as Array<[string, string]>,
      notes: [
        ...(review.additives.length > 0 ? [`添加剂: ${review.additives.join('、')}`] : []),
        ...(review.ingredients.length > 0 ? [`配料: ${review.ingredients.slice(0, 8).join('、')}`] : [])
      ],
      footer: '今日进食'
    }
  }, [review, finalGroups, today])

  const resetFlow = (nextMethod = method) => {
    setStep('entry')
    setMethod(nextMethod)
    setSearchQuery('')
    setSearchResults([])
    setResultPage(0)
    setLocalFood(null)
    setBarcode('')
    setBarcodeProduct(null)
    setBarcodeError('')
    setAmountInput('100')
    setPortionError('')
    setReview(null)
    setCommitError('')
    pendingEventId.current = null
  }

  const search = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = searchQuery.trim()
    if (!trimmed) return
    setSearchResults(searchLocalFoods(foods, trimmed))
    setResultPage(0)
    setStep('results')
  }

  const nextManual = () => {
    setManualError('')
    try {
      if (!manualName.trim()) throw new Error('请填写食物或饮品名称')
      requirePositive(manualAmount, '份量')
      setStep('nutrition')
    } catch (error) {
      const message = error instanceof Error ? error.message : '手动录入数据不完整'
      setManualError(message.includes('_invalid') ? '请检查数字字段的范围' : message)
    }
  }

  const chooseLocal = (food: LocalFood) => {
    setLocalFood(food)
    setAmountInput(String(food.servingAmount))
    setPortionError('')
    setStep('portion')
  }

  const runBarcodeLookup = async (code: string) => {
    const clean = code.trim()
    setBarcode(clean)
    setBarcodeError('')
    setBarcodeProduct(null)
    if (!isValidBarcode(clean)) {
      setBarcodeError('条码应为 8–14 位数字。')
      return
    }
    setBarcodeLoading(true)
    try {
      const product = await lookupBarcode(clean)
      setBarcodeProduct(product)
      setBarcodeUnit(guessUnit(product.name))
      setAmountInput('100')
      setStep('portion')
    } catch (error) {
      if (error instanceof ApiError && error.code === 'barcode_not_found') {
        setBarcodeError('没有找到该条码。可以重试，或改用手动录入。')
      } else if (error instanceof ApiError && error.code === 'timeout') {
        setBarcodeError('查询超时，条码已保留。可以重试或手动录入。')
      } else if (error instanceof ApiError && (error.code === 'network_error' || error.code === 'invalid_response')) {
        setBarcodeError('当前站点未启用条码查询。条码已保留，可改用本地菜库或手动录入。')
      } else {
        setBarcodeError(error instanceof Error ? error.message : '条码查询失败，请稍后重试。')
      }
    } finally {
      setBarcodeLoading(false)
    }
  }

  const barcodeForm = (event: FormEvent) => {
    event.preventDefault()
    void runBarcodeLookup(barcode)
  }

  const portionPreview = useMemo(() => {
    const amount = Number(amountInput)
    if (!Number.isFinite(amount) || amount <= 0) return null
    if (localFood) {
      return {
        name: localFood.name,
        amount,
        unit: localFood.servingUnit,
        values: scaleNutrients(localFood.nutritionPer100, amount, localFood.servingUnit),
        servingLabel: `${amount} ${servingUnitLabel(localFood.servingUnit)}`
      }
    }
    if (barcodeProduct) {
      const factor = amount / 100
      const scale = (value: number | null) => (value === null ? null : Math.round(value * factor * 10) / 10)
      return {
        name: barcodeProduct.name,
        amount,
        unit: barcodeUnit,
        values: {
          caloriesKcal: scale(barcodeProduct.nutritionPer100.caloriesKcal),
          sugarG: scale(barcodeProduct.nutritionPer100.sugarG),
          fatG: scale(barcodeProduct.nutritionPer100.fatG),
          proteinG: scale(barcodeProduct.nutritionPer100.proteinG)
        },
        servingLabel: `${amount} ${barcodeUnit}`
      }
    }
    return null
  }, [amountInput, localFood, barcodeProduct, barcodeUnit])

  const confirmPortion = () => {
    const amount = Number(amountInput)
    if (!portionPreview || !Number.isFinite(amount) || amount <= 0 || amount > 10000) {
      setPortionError('请输入 1–10000 之间的份量。')
      return
    }
    setPortionError('')
    if (localFood) {
      setReview({
        foodName: localFood.name,
        amount,
        unit: localFood.servingUnit,
        servingLabel: `${amount} ${servingUnitLabel(localFood.servingUnit)} · ${localFood.servingLabel}`,
        values: portionPreview.values,
        ingredients: localFood.ingredients,
        additives: localFood.additives,
        source: 'local',
        sourceLabel: localFood.source,
        sourceUrl: localFood.sourceUrl
      })
    } else if (barcodeProduct) {
      setReview({
        foodName: barcodeProduct.name,
        amount,
        unit: barcodeUnit,
        servingLabel: `${amount} ${barcodeUnit} · 按每 100 ${barcodeUnit} 换算`,
        values: portionPreview.values,
        ingredients: barcodeProduct.ingredients,
        additives: barcodeProduct.additives,
        source: 'open-food-facts',
        sourceLabel: `${barcodeProduct.brand ? `${barcodeProduct.brand} · ` : ''}Open Food Facts`,
        sourceUrl: barcodeProduct.sourceUrl
      })
    }
    setStep('anatomy')
  }

  const submitManual = (event: FormEvent) => {
    event.preventDefault()
    setManualError('')
    try {
      const name = manualName.trim()
      if (!name) throw new Error('请填写食物或饮品名称')
      const amount = requirePositive(manualAmount, '份量')
      const values: NutrientValues = {
        caloriesKcal: optionalNonNegative(manualCalories, '热量'),
        sugarG: optionalNonNegative(manualSugar, '糖'),
        fatG: optionalNonNegative(manualFat, '脂肪'),
        proteinG: optionalNonNegative(manualProtein, '蛋白质')
      }
      if (!isKnown(values)) throw new Error('至少填写一项营养数据，未知字段会保持未知')
      const ingredients = splitIngredients(manualIngredients)
      const explicitAdditives = splitIngredients(manualAdditives)
      const additives = Array.from(new Set([...detectAdditives(manualIngredients), ...explicitAdditives]))
      setReview({
        foodName: name,
        amount,
        unit: manualUnit,
        servingLabel: `${amount} ${manualUnit} · 手动录入`,
        values,
        ingredients,
        additives,
        source: 'manual',
        sourceLabel: '本机手动录入'
      })
      setStep('anatomy')
    } catch (error) {
      const message = error instanceof Error ? error.message : '手动录入数据不完整'
      setManualError(message.includes('_invalid') ? '请检查数字字段的范围' : message)
    }
  }

  const goReceipt = () => {
    if (!review) return
    setCommitError('')
    setStep('receipt')
  }

  const commit = async () => {
    if (!review || committing) return
    setCommitting(true)
    setCommitError('')
    if (!pendingEventId.current) pendingEventId.current = createId()
    try {
      const id = await appStore.addIntake({ ...review, visualGroups: finalGroups }, pendingEventId.current)
      setSavedEventId(id)
      setStep('done')
      appStore.notify('success', `${review.foodName} 已落入今天的玻璃球`)
    } catch (error) {
      setCommitError(error instanceof Error ? error.message : '写入本机失败，请重试')
    } finally {
      setCommitting(false)
    }
  }

  const saveReceipt = () => {
    if (!slip || !review) return
    try {
      downloadSlip(slip, `清零球-进食-${today}-${review.foodName}.png`)
    } catch {
      appStore.notify('error', '小票图片生成失败')
    }
  }

  const stepIndex = step === 'portion' ? 2 : step === 'anatomy' ? 3 : step === 'receipt' || step === 'done' ? 4 : 1

  const resultPageCount = Math.max(1, Math.ceil(searchResults.length / 5))
  const safeResultPage = Math.min(resultPage, resultPageCount - 1)
  const pageResults = searchResults.slice(safeResultPage * 5, safeResultPage * 5 + 5)

  const goBack = () => {
    if (step === 'done') resetFlow()
    else if (step === 'receipt') setStep('anatomy')
    else if (step === 'anatomy') setStep(localFood || barcodeProduct ? 'portion' : 'nutrition')
    else if (step === 'portion') setStep(localFood ? 'results' : 'entry')
    else setStep('entry')
  }

  return (
    <section className={`${styles.workflow} ${step === 'receipt' ? styles.workflowReceipt : ''}`} aria-label="进食记录">
      {step !== 'receipt' ? (
        <header className={styles.head}>
          <div>
            <span className={styles.headKicker}>进食</span>
            <h1>记一份</h1>
          </div>
          {step !== 'entry' ? (
            <button type="button" className={styles.startOver} onClick={goBack}>
              {step === 'done' ? '再记一份' : '返回上一步'}
            </button>
          ) : (
            <span className={styles.stepTag}>{stepIndex} / 4</span>
          )}
        </header>
      ) : null}

      {step !== 'entry' && step !== 'receipt' ? (
        <span className={styles.stepTag}>{stepIndex} / 4</span>
      ) : null}

      {step === 'entry' ? (
        <div className={styles.section}>
          <div className={styles.methods} role="tablist" aria-label="食物录入方式">
            {(
              [
                ['local', '名称查询'],
                ['barcode', '包装条码'],
                ['manual', '手动录入']
              ] as Array<[Method, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={method === value}
                className={`${styles.methodCard} ${method === value ? styles.methodActive : ''}`}
                onClick={() => { setMethod(value); setManualError('') }}
              >
                {label}
              </button>
            ))}
          </div>

          {foodLibraryError ? <p className={styles.notice}>{foodLibraryError}</p> : null}

          {method === 'barcode' ? (
            <form className={styles.section} onSubmit={barcodeForm}>
              <Field
                label="条码数字"
                inputMode="numeric"
                placeholder="例如 6901234567890"
                value={barcode}
                onChange={(event) => setBarcode(event.target.value.replace(/\D/g, '').slice(0, 14))}
                error={barcodeError || undefined}
                hint="8–14 位数字"
              />
              <div className={styles.actionRow}>
                <Button type="submit" loading={barcodeLoading}>查询条码</Button>
                <Button type="button" variant="secondary" onClick={() => setScannerOpen(true)}>摄像头扫描</Button>
              </div>
              {barcodeError ? (
                <div className={styles.actionRow}>
                  <Button variant="ghost" onClick={() => void runBarcodeLookup(barcode)}>重试</Button>
                  <Button variant="ghost" onClick={() => setMethod('manual')}>手动录入</Button>
                </div>
              ) : null}
            </form>
          ) : null}

          {method === 'local' ? (
            <form onSubmit={search} className={styles.searchForm}>
              <Field
                label="食物或饮品名称"
                placeholder="麻婆豆腐 / mpdf / 豆腐 汤"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
              />
              <Button type="submit" disabled={!foods.length || !searchQuery.trim()}>查找</Button>
            </form>
          ) : null}

          {method === 'manual' ? (
            <div className={styles.section}>
              <div className={styles.manualGrid}>
                <Field label="食物或饮品名称" value={manualName} onChange={(e) => setManualName(e.target.value)} placeholder="食堂番茄炒蛋" />
                <Field label="份量" type="number" inputMode="decimal" suffix={manualUnit} value={manualAmount} onChange={(e) => setManualAmount(e.target.value)} placeholder="250" />
                <SelectField label="单位" value={manualUnit} onChange={(v) => setManualUnit(v as 'g' | 'ml')}>
                  <option value="g">克（g）</option>
                  <option value="ml">毫升（ml）</option>
                </SelectField>
              </div>
              {manualError ? <p className={styles.formError} role="alert">{manualError}</p> : null}
              <div className={styles.actionRow}>
                <Button onClick={nextManual}>下一步</Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {step === 'results' ? (
        <div className={styles.section}>
          <h2 className={styles.sectionTitle}>候选 · {searchQuery.trim()}</h2>
          {searchResults.length === 0 ? (
            <div className={styles.noResult}>
              <strong>没有找到候选</strong>
              <Button variant="secondary" onClick={() => { setManualName(searchQuery); setMethod('manual'); setStep('entry') }}>
                用这个名字手动录入
              </Button>
            </div>
          ) : (
            <>
              <ul className={styles.candidateList}>
                {pageResults.map(({ food, match }) => (
                  <li key={food.id}>
                    <button type="button" onClick={() => chooseLocal(food)}>
                      <span className={styles.candidateMain}>
                        <strong>{food.name}</strong>
                        <small>
                          {food.servingLabel} · {formatValue(foodToNutrients(food).caloriesKcal, ' kcal')}
                        </small>
                      </span>
                      <em>
                        {match === 'exact' ? '精确' : match === 'alias' ? '别名' : match === 'keyword' ? '关键词' : '近似'}
                      </em>
                    </button>
                  </li>
                ))}
              </ul>
              {resultPageCount > 1 ? (
                <div className={styles.pager}>
                  <button type="button" onClick={() => setResultPage(safeResultPage - 1)}
                    disabled={safeResultPage === 0} aria-label="上一页">‹</button>
                  <span className={styles.pagerCount}>{safeResultPage + 1} / {resultPageCount}</span>
                  <button type="button" onClick={() => setResultPage(safeResultPage + 1)}
                    disabled={safeResultPage >= resultPageCount - 1} aria-label="下一页">›</button>
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {step === 'nutrition' ? (
        <form className={styles.section} onSubmit={submitManual}>
          <div className={styles.nutrientsGrid}>
            <Field label="热量" type="number" inputMode="decimal" suffix="kcal" value={manualCalories} onChange={(e) => setManualCalories(e.target.value)} placeholder="未知留空" />
            <Field label="糖" type="number" inputMode="decimal" suffix="g" value={manualSugar} onChange={(e) => setManualSugar(e.target.value)} placeholder="未知留空" />
            <Field label="脂肪" type="number" inputMode="decimal" suffix="g" value={manualFat} onChange={(e) => setManualFat(e.target.value)} placeholder="未知留空" />
            <Field label="蛋白质" type="number" inputMode="decimal" suffix="g" value={manualProtein} onChange={(e) => setManualProtein(e.target.value)} placeholder="未知留空" />
          </div>
          <div className={styles.grid2}>
            <TextareaField label="配料（可选）" value={manualIngredients} onChange={(e) => setManualIngredients(e.target.value)} placeholder="鸡蛋、番茄、食用油、盐" />
            <TextareaField label="添加剂（可选）" value={manualAdditives} onChange={(e) => setManualAdditives(e.target.value)} placeholder="柠檬酸、山梨酸钾" />
          </div>
          {manualError ? <p className={styles.formError} role="alert">{manualError}</p> : null}
          <div className={styles.actionRow}>
            <Button type="submit">生成解剖预览</Button>
          </div>
        </form>
      ) : null}

      {step === 'portion' && (localFood || barcodeProduct) ? (
        <div className={styles.section}>
          <h2 className={styles.sectionTitle}>{localFood?.name ?? barcodeProduct?.name}</h2>
          <Field
            label="这次吃了多少"
            type="number"
            inputMode="decimal"
            suffix={localFood ? servingUnitLabel(localFood.servingUnit) : barcodeUnit}
            value={amountInput}
            onChange={(event) => { setAmountInput(event.target.value); setPortionError('') }}
            error={portionError || undefined}
            autoFocus
          />
          {localFood ? (
            <div className={styles.quickAmounts}>
              {[1, 1.5, 2].map((factor) => {
                const portion = localFood.servingUnit === 'portion'
                const amount = portion ? factor : Math.round(localFood.servingAmount * factor)
                return (
                  <button key={factor} type="button" onClick={() => setAmountInput(String(amount))}>
                    {factor} 份{portion ? '' : ` · ${amount}${servingUnitLabel(localFood.servingUnit)}`}
                  </button>
                )
              })}
            </div>
          ) : (
            <div className={styles.quickAmounts}>
              {[100, 250, 330, 500].map((amount) => (
                <button key={amount} type="button" onClick={() => setAmountInput(String(amount))}>{amount} {barcodeUnit}</button>
              ))}
              <button type="button" onClick={() => setBarcodeUnit(barcodeUnit === 'g' ? 'ml' : 'g')}>
                切换为 {barcodeUnit === 'g' ? '毫升' : '克'}
              </button>
            </div>
          )}
          <div className={styles.nutrientPreview}>
            {MACROS.map((macro) => (
              <div key={macro.key}>
                <span>{macro.label}</span>
                <strong>{formatValue(portionPreview?.values[macro.key] ?? null, macro.unit)}</strong>
              </div>
            ))}
          </div>
          <div className={styles.sourceLine}>
            <span>{localFood ? localFood.source : barcodeProduct?.brand || 'Open Food Facts'}</span>
            <a href={localFood?.sourceUrl ?? barcodeProduct?.sourceUrl} target="_blank" rel="noreferrer">
              来源 ↗
            </a>
          </div>
          <div className={styles.actionRow}>
            <Button onClick={confirmPortion}>查看成分解剖</Button>
          </div>
        </div>
      ) : null}

      {step === 'anatomy' && review ? (
        <div className={styles.section}>
          <h2 className={styles.sectionTitle}>{review.foodName} · 成分解剖</h2>
          <div className={styles.groupSummary}>
            {finalGroups.length === 0 ? (
              <p className={styles.formNote}>字段不足</p>
            ) : (
              finalGroups.map((group) => (
                <button key={`${group.kind}-${group.label}`} type="button" onClick={() => setSelectedGroup(group)}>
                  <span className={`${styles.kindDot} ${styles[`dot_${group.kind}`]}`} />
                  {group.label} × {group.count}
                  <small>{group.gramsEach > 0 ? `${group.gramsEach} g / 个` : '来自配料表'}</small>
                </button>
              ))
            )}
          </div>
          <dl className={styles.reviewStats}>
            {MACROS.map((macro) => (
              <div key={macro.key}>
                <dt>{macro.label}</dt>
                <dd>{formatValue(review.values[macro.key], macro.unit)}</dd>
              </div>
            ))}
          </dl>
          <div className={styles.sourceBox}>
            <span>数据来源</span>
            <strong>{review.sourceLabel}</strong>
            {review.sourceUrl ? (
              <a href={review.sourceUrl} target="_blank" rel="noreferrer">打开来源 ↗</a>
            ) : null}
          </div>
          <div className={styles.actionRow}>
            <Button onClick={goReceipt}>确认</Button>
          </div>
        </div>
      ) : null}

      {step === 'receipt' && review && slip ? (
        <div className={styles.section}>
          <div className={styles.receiptStage}>
            <ReceiptPreview {...slip} />
          </div>
          {commitError ? <p className={styles.formError} role="alert">{commitError}</p> : null}
          <div className={styles.actionRow}>
            <Button onClick={() => void commit()} loading={committing}>放入玻璃球</Button>
            <Button variant="secondary" onClick={saveReceipt}>保存图片</Button>
            <Button variant="ghost" onClick={() => setStep('anatomy')}>返回</Button>
          </div>
        </div>
      ) : null}

      {step === 'done' && review ? (
        <div className={styles.doneLayout}>
          <div className={styles.doneMark} aria-hidden="true">✓</div>
          <h2>已落入今天的玻璃球</h2>
          <p>
            {review.foodName} · {review.servingLabel}
            {savedEventId ? <span className={styles.eventId}>记录 ID：{savedEventId.slice(0, 8)}</span> : null}
          </p>
          <div className={styles.actionRow} style={{ justifyContent: 'center' }}>
            <Link className={styles.solidLink} to="/">去看玻璃球</Link>
            <Button variant="secondary" onClick={saveReceipt}>保存小票</Button>
            <Button variant="ghost" onClick={() => resetFlow()}>再记一份</Button>
          </div>
        </div>
      ) : null}

      <BarcodeScanner
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(code) => { setScannerOpen(false); void runBarcodeLookup(code) }}
      />

      <Sheet
        open={Boolean(selectedGroup)}
        title={selectedGroup?.label ?? '成分说明'}
        onClose={() => setSelectedGroup(null)}
        footer={<Button onClick={() => setSelectedGroup(null)}>知道了</Button>}
      >
        {selectedGroup ? (
          <div className={styles.groupDetail}>
            <p>{selectedGroup.detail}</p>
            <dl>
              <div><dt>数量</dt><dd>{selectedGroup.count} 个</dd></div>
              <div><dt>每个代表</dt><dd>{selectedGroup.gramsEach > 0 ? `${selectedGroup.gramsEach} 克` : '配料表中的一项'}</dd></div>
              <div><dt>来源食物</dt><dd>{review?.foodName}</dd></div>
              <div><dt>数据来源</dt><dd>{review?.sourceLabel}</dd></div>
            </dl>
          </div>
        ) : null}
      </Sheet>
    </section>
  )
}