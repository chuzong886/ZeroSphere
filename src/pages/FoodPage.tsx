import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { appStore } from '@/app/AppStore'
import { useAppStore } from '@/app/useAppStore'
import { usePreferences } from '@/app/preferences'
import type { IntakeDraft } from '@/domain/events'
import type { LocalFood, NutrientValues, VisualGroup } from '@/domain/types'
import { createId } from '@/domain/seed'
import {
  foodToNutrients,
  optionalNonNegative,
  requirePositive,
  scaleNutrients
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
import { AnatomyCup, ReceiptPreview } from '@/components/FoodVisuals'
import { Button, Field, SelectField, Sheet, TextareaField } from '@/components/ui'
import shared from '@/styles/shared.module.css'
import styles from './FoodPage.module.css'

type Method = 'barcode' | 'local' | 'manual'
type Step = 'entry' | 'portion' | 'anatomy' | 'receipt' | 'done'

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

function isKnown(values: NutrientValues): boolean {
  return (
    values.caloriesKcal !== null ||
    values.sugarG !== null ||
    values.fatG !== null ||
    values.proteinG !== null
  )
}

export function FoodPage() {
  const today = useAppStore((state) => state.today)
  const preferences = usePreferences()
  const [method, setMethod] = useState<Method>('barcode')
  const [step, setStep] = useState<Step>('entry')
  const [foods, setFoods] = useState<LocalFood[]>([])
  const [foodLibraryError, setFoodLibraryError] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [searchAttempted, setSearchAttempted] = useState(false)
  const [searchResults, setSearchResults] = useState<ReturnType<typeof searchLocalFoods>>([])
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
  const [receiptReady, setReceiptReady] = useState(false)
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

  const finalGroups = useMemo(
    () => (review ? buildVisualGroups(review.values, review.additives) : []),
    [review]
  )

  const slip = useMemo(() => {
    if (!review) return null
    return {
      kicker: 'ZeroSphere / INTAKE',
      title: review.foodName,
      subtitle: `${review.amount} ${review.unit} · ${today.replaceAll('-', '.')}`,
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
        review.additives.length > 0 ? `可验证添加剂: ${review.additives.join('、')}` : '未发现可验证的添加剂。',
        review.ingredients.length > 0 ? `配料: ${review.ingredients.slice(0, 8).join('、')}` : '没有可靠配料表。',
        '营养未知字段保持未知，不以估算值冒充。'
      ],
      footer: '已写入今天的玻璃球'
    }
  }, [review, finalGroups, today])

  useEffect(() => {
    if (step !== 'receipt') return
    setReceiptReady(false)
    const timer = setTimeout(() => setReceiptReady(true), preferences.reduceMotion ? 50 : 820)
    return () => clearTimeout(timer)
  }, [step, preferences.reduceMotion])

  const resetFlow = (nextMethod = method) => {
    setStep('entry')
    setMethod(nextMethod)
    setSearchQuery('')
    setSearchAttempted(false)
    setSearchResults([])
    setLocalFood(null)
    setBarcode('')
    setBarcodeProduct(null)
    setBarcodeError('')
    setAmountInput('100')
    setPortionError('')
    setReview(null)
    setCommitError('')
    setReceiptReady(false)
    pendingEventId.current = null
  }

  const search = (event: FormEvent) => {
    event.preventDefault()
    setSearchAttempted(true)
    setSearchResults(searchLocalFoods(foods, searchQuery))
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
        servingLabel: `${amount} ${localFood.servingUnit}`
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
        servingLabel: `${amount} ${localFood.servingUnit} · ${localFood.servingLabel}`,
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
      setManualError(
        message.includes('_invalid') ? '请检查数字字段的范围' : message
      )
    }
  }

  const goReceipt = () => {
    if (!review) return
    setCommitError('')
    setStep('receipt')
  }

  const commit = async () => {
    if (!review || committing || !receiptReady) return
    setCommitting(true)
    setCommitError('')
    if (!pendingEventId.current) pendingEventId.current = createId()
    try {
      const id = await appStore.addIntake(
        { ...review, visualGroups: finalGroups },
        pendingEventId.current
      )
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

  return (
    <section className={shared.page}>
      <header className={shared.pageHeader}>
        <div>
          <p className={shared.eyebrow}>FOOD / INTAKE</p>
          <h1>吃东西，先把账算清。</h1>
          <p>条码查包装食品，菜名查本地库，查不到就手动。每一条数据都要能指回来源。</p>
        </div>
        {step === 'entry' ? (
          <div className={styles.headerNote}>
            <span>今日已记录</span>
            <strong>{today.replaceAll('-', ' / ')}</strong>
          </div>
        ) : (
          <button
            type="button"
            className={styles.startOver}
            onClick={() => {
              if (step === 'receipt' || step === 'done') resetFlow()
              else setStep(step === 'anatomy' ? 'portion' : 'entry')
            }}
          >
            {step === 'done' ? '再记一份' : '返回上一步'}
          </button>
        )}
      </header>

      <ol className={styles.steps} aria-label="记录进度">
        {['选择食物', '确认份量', '查看解剖', '小票入球'].map((label, index) => (
          <li key={label} className={stepIndex > index ? styles.stepDone : stepIndex === index + 1 ? styles.stepCurrent : ''}>
            <span>{index + 1}</span>
            {label}
          </li>
        ))}
      </ol>

      {step === 'entry' ? (
        <>
          <div className={styles.methods} role="tablist" aria-label="食物录入方式">
            {(
              [
                ['barcode', '01', '包装条码', '扫描或输入 EAN / UPC', 'Open Food Facts'],
                ['local', '02', '名称查询', '饮品和常见菜名', '本地中文食物库'],
                ['manual', '03', '手动录入', '没有可靠数据时', '未知字段保持未知']
              ] as Array<[Method, string, string, string, string]>
            ).map(([value, index, label, hint, tag]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={method === value}
                className={`${styles.methodCard} ${method === value ? styles.methodActive : ''}`}
                onClick={() => setMethod(value)}
              >
                <span className={styles.methodIndex}>{index}</span>
                <strong>{label}</strong>
                <small>{hint}</small>
                <em>{tag}</em>
              </button>
            ))}
          </div>

          {foodLibraryError ? <p className={styles.notice}>{foodLibraryError}</p> : null}

          {method === 'barcode' ? (
            <div className={shared.grid2}>
              <form className={`${styles.panel} ${styles.primaryPanel}`} onSubmit={barcodeForm}>
                <div className={styles.panelHead}>
                  <span className={styles.panelKicker}>PACKAGED FOOD</span>
                  <h2>扫描包装条码</h2>
                  <p>摄像头识别在本机完成。查询只发送条码，不发送视频或照片。</p>
                </div>
                <Field
                  label="条码数字"
                  inputMode="numeric"
                  placeholder="例如 6901234567890"
                  value={barcode}
                  onChange={(event) => setBarcode(event.target.value.replace(/\D/g, '').slice(0, 14))}
                  error={barcodeError || undefined}
                  hint="8–14 位数字。条码未命中不会自动编造营养。"
                />
                <div className={styles.actionRow}>
                  <Button type="submit" loading={barcodeLoading}>
                    查询条码
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => setScannerOpen(true)}>
                    打开摄像头扫描
                  </Button>
                </div>
                {barcodeError ? (
                  <div className={styles.recovery}>
                    <button type="button" onClick={() => void runBarcodeLookup(barcode)}>
                      重试
                    </button>
                    <button type="button" onClick={() => setMethod('manual')}>
                      手动录入
                    </button>
                  </div>
                ) : null}
              </form>
              <aside className={`${styles.panel} ${styles.sourcePanel}`}>
                <span className={styles.panelKicker}>数据边界</span>
                <h3>条码只查真实包装数据</h3>
                <ul className={styles.checks}>
                  <li>数据源：Open Food Facts</li>
                  <li>展示产品名称、配料与每 100 克/毫升营养</li>
                  <li>缺失字段明确标为未知</li>
                  <li>查询失败时保留条码，可直接重试</li>
                </ul>
                <p className={styles.sourceNote}>Open Food Facts 使用 ODbL / DbCL 许可，页面会保留来源链接。</p>
              </aside>
            </div>
          ) : null}

          {method === 'local' ? (
            <div className={shared.grid2}>
              <div className={`${styles.panel} ${styles.primaryPanel}`}>
                <div className={styles.panelHead}>
                  <span className={styles.panelKicker}>LOCAL LIBRARY</span>
                  <h2>按饮品或菜名查</h2>
                  <p>本地中文库做精确与近似匹配，不会把模糊候选自动当成准确结果。</p>
                </div>
                <form onSubmit={search} className={styles.searchForm}>
                  <Field
                    label="食物或饮品名称"
                    placeholder="例如：草莓酸奶 / 宫保鸡丁"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    hint={`本地库当前载入 ${foods.length} 项，每项都保留来源。`}
                  />
                  <Button type="submit" disabled={!foods.length}>
                    查找
                  </Button>
                </form>
                {searchAttempted && searchResults.length === 0 ? (
                  <div className={styles.noResult}>
                    <strong>没有找到可接受候选</strong>
                    <p>这不是让你猜营养的理由。可以换成手动录入，未知字段会保持未知。</p>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setManualName(searchQuery)
                        setMethod('manual')
                      }}
                    >
                      用这个名字手动录入
                    </Button>
                  </div>
                ) : null}
                <ul className={styles.candidateList}>
                  {searchResults.map(({ food, match }) => (
                    <li key={food.id}>
                      <button type="button" onClick={() => chooseLocal(food)}>
                        <span className={styles.candidateMain}>
                          <strong>{food.name}</strong>
                          <small>
                            {food.servingLabel} · {food.servingAmount} {food.servingUnit} ·{' '}
                            {formatValue(foodToNutrients(food).caloriesKcal, ' kcal')}
                          </small>
                          <em>
                            {match === 'exact' ? '精确匹配' : match === 'alias' ? '别名匹配' : '近似候选 · 需确认'}
                          </em>
                        </span>
                        <span className={styles.candidateSource}>{food.source}</span>
                        <span className={styles.candidateArrow}>→</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              <aside className={`${styles.panel} ${styles.sourcePanel}`}>
                <span className={styles.panelKicker}>为什么是本地库</span>
                <h3>不调用大模型编菜</h3>
                <p>
                  《中国食物成分表》等资料受版权限制，不能整库抓取分发。这里只收录可追溯来源的常见条目，
                  食堂菜会明确标注“参考估算”。
                </p>
                <div className={styles.legendList}>
                  <span><i className={styles.sourceDot} /> Open Food Facts</span>
                  <span><i className={styles.usdaDot} /> USDA FoodData Central</span>
                  <span><i className={styles.referenceDot} /> 透明参考估算</span>
                </div>
                <p className={styles.sourceNote}>
                  没有可靠项时，按钮会把你带到手动录入，而不是生成一个看起来很像真的数字。
                  <Link to="/settings#sources">查看全部来源与许可</Link>
                </p>
              </aside>
            </div>
          ) : null}

          {method === 'manual' ? (
            <form className={`${styles.panel} ${styles.manualPanel}`} onSubmit={submitManual}>
              <div className={styles.panelHead}>
                <span className={styles.panelKicker}>MANUAL / LAST RESORT</span>
                <h2>手动录入真实摄入</h2>
                <p>名称和份量必填；营养字段至少填一项，没填的字段会保持未知。</p>
              </div>
              <div className={styles.manualGrid}>
                <Field
                  label="食物或饮品名称"
                  value={manualName}
                  onChange={(event) => setManualName(event.target.value)}
                  placeholder="例如：食堂番茄炒蛋"
                />
                <Field
                  label="这一份的份量"
                  type="number"
                  inputMode="decimal"
                  suffix={manualUnit}
                  value={manualAmount}
                  onChange={(event) => setManualAmount(event.target.value)}
                  placeholder="例如 250"
                />
                <SelectField
                  label="计量单位"
                  value={manualUnit}
                  onChange={(value) => setManualUnit(value as 'g' | 'ml')}
                >
                  <option value="g">克（g）</option>
                  <option value="ml">毫升（ml）</option>
                </SelectField>
              </div>
              <div className={styles.nutrientsGrid}>
                <Field label="热量" type="number" inputMode="decimal" suffix="kcal" value={manualCalories} onChange={(event) => setManualCalories(event.target.value)} placeholder="未知可留空" />
                <Field label="糖" type="number" inputMode="decimal" suffix="g" value={manualSugar} onChange={(event) => setManualSugar(event.target.value)} placeholder="未知可留空" />
                <Field label="脂肪" type="number" inputMode="decimal" suffix="g" value={manualFat} onChange={(event) => setManualFat(event.target.value)} placeholder="未知可留空" />
                <Field label="蛋白质" type="number" inputMode="decimal" suffix="g" value={manualProtein} onChange={(event) => setManualProtein(event.target.value)} placeholder="未知可留空" />
              </div>
              <div className={shared.grid2}>
                <TextareaField
                  label="配料（可选）"
                  value={manualIngredients}
                  onChange={(event) => setManualIngredients(event.target.value)}
                  placeholder="例如：鸡蛋、番茄、食用油、盐"
                  hint="只写你确认的配料；不要为了生成物体而猜。"
                />
                <TextareaField
                  label="添加剂（可选）"
                  value={manualAdditives}
                  onChange={(event) => setManualAdditives(event.target.value)}
                  placeholder="例如：柠檬酸、山梨酸钾"
                  hint="只有配料表中明确写出的添加剂才会生成胶囊。"
                />
              </div>
              {manualError ? <p className={styles.formError} role="alert">{manualError}</p> : null}
              <div className={styles.actionRow}>
                <Button type="submit">生成解剖预览</Button>
                <span className={styles.manualHint}>数据只保存在本机；可随时在历史中补充。</span>
              </div>
            </form>
          ) : null}
        </>
      ) : null}

      {step === 'portion' && (localFood || barcodeProduct) ? (
        <div className={shared.grid2}>
          <div className={`${styles.panel} ${styles.primaryPanel}`}>
            <button type="button" className={styles.backInline} onClick={() => setStep('entry')}>
              ← 换一种食物
            </button>
            <div className={styles.panelHead}>
              <span className={styles.panelKicker}>SERVING</span>
              <h2>{localFood?.name ?? barcodeProduct?.name}</h2>
              <p>{localFood ? localFood.source : `${barcodeProduct?.brand ?? '包装食品'} · Open Food Facts`}</p>
            </div>
            <Field
              label="这次吃了多少"
              type="number"
              inputMode="decimal"
              suffix={localFood ? localFood.servingUnit : barcodeUnit}
              value={amountInput}
              onChange={(event) => {
                setAmountInput(event.target.value)
                setPortionError('')
              }}
              error={portionError || undefined}
              autoFocus
            />
            {localFood ? (
              <div className={styles.quickAmounts}>
                {[1, 1.5, 2].map((factor) => (
                  <button
                    key={factor}
                    type="button"
                    onClick={() => setAmountInput(String(Math.round(localFood.servingAmount * factor)))}
                  >
                    {factor} 份 · {Math.round(localFood.servingAmount * factor)} {localFood.servingUnit}
                  </button>
                ))}
              </div>
            ) : (
              <div className={styles.quickAmounts}>
                {[100, 250, 330, 500].map((amount) => (
                  <button key={amount} type="button" onClick={() => setAmountInput(String(amount))}>
                    {amount} {barcodeUnit}
                  </button>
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
            <p className={styles.formNote}>
              份量换算基于原始数据，按比例缩放。未知字段不会因为换算而变成已知。
            </p>
            <div className={styles.actionRow}>
              <Button onClick={confirmPortion}>查看成分解剖</Button>
              <Button variant="ghost" onClick={() => setStep('entry')}>取消</Button>
            </div>
          </div>
          <aside className={`${styles.panel} ${styles.sourcePanel}`}>
            <span className={styles.panelKicker}>ORIGINAL DATA</span>
            <h3>来源卡片</h3>
            {localFood ? (
              <dl className={styles.sourceDl}>
                <div><dt>来源</dt><dd>{localFood.source}</dd></div>
                <div><dt>类型</dt><dd>{localFood.sourceType}</dd></div>
                <div><dt>默认份量</dt><dd>{localFood.servingLabel} · {localFood.servingAmount} {localFood.servingUnit}</dd></div>
                <div><dt>每 100 {localFood.servingUnit}</dt><dd>{formatValue(localFood.nutritionPer100.caloriesKcal, ' kcal')} · 糖 {formatValue(localFood.nutritionPer100.sugarG, ' g')}</dd></div>
              </dl>
            ) : barcodeProduct ? (
              <dl className={styles.sourceDl}>
                <div><dt>品牌</dt><dd>{barcodeProduct.brand || '未知'}</dd></div>
                <div><dt>条码</dt><dd>{barcodeProduct.barcode}</dd></div>
                <div><dt>许可</dt><dd>{barcodeProduct.license}</dd></div>
                <div><dt>缓存</dt><dd>{barcodeProduct.cached ? '来自服务端缓存' : '本次实时查询'}</dd></div>
              </dl>
            ) : null}
            <a href={localFood?.sourceUrl ?? barcodeProduct?.sourceUrl} target="_blank" rel="noreferrer" className={styles.externalLink}>
              查看数据来源 ↗
            </a>
          </aside>
        </div>
      ) : null}

      {step === 'anatomy' && review ? (
        <div className={shared.grid2}>
          <div className={`${styles.panel} ${styles.anatomyPanel}`}>
            <div className={styles.panelHead}>
              <span className={styles.panelKicker}>ANATOMY</span>
              <h2>{review.foodName} 的成分解剖</h2>
              <p>每 5 g 糖、脂肪或蛋白质生成一个物体；添加剂只来自可验证配料表。</p>
            </div>
            <AnatomyCup groups={finalGroups} onSelectGroup={setSelectedGroup} />
            <div className={styles.groupSummary}>
              {finalGroups.length === 0 ? (
                <p>这份数据没有足够的糖、脂肪、蛋白质或配料信息，因此不会生成虚构物体。</p>
              ) : (
                finalGroups.map((group) => (
                  <button key={`${group.kind}-${group.label}`} type="button" onClick={() => setSelectedGroup(group)}>
                    <span className={`${styles.kindDot} ${styles[`dot_${group.kind}`]}`} />
                    {group.label} × {group.count}
                    <small>{group.gramsEach > 0 ? `按 ${group.gramsEach} g / 个` : '来自配料表'}</small>
                  </button>
                ))
              )}
            </div>
          </div>
          <aside className={`${styles.panel} ${styles.summaryPanel}`}>
            <span className={styles.panelKicker}>BEFORE COMMIT</span>
            <h3>{review.servingLabel}</h3>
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
              ) : (
                <small>手动录入，没有外部链接</small>
              )}
            </div>
            <p className={styles.formNote}>
              确认后会先播放小票，再把食物、营养、成分物体和事件时间作为同一次事务写入。
            </p>
            <div className={styles.actionRow}>
              <Button onClick={goReceipt}>确认进食，生成小票</Button>
              <Button variant="ghost" onClick={() => setStep(localFood || barcodeProduct ? 'portion' : 'entry')}>
                返回修改
              </Button>
            </div>
          </aside>
        </div>
      ) : null}

      {step === 'receipt' && review && slip ? (
        <div className={styles.receiptLayout}>
          <div className={styles.receiptStage}>
            <ReceiptPreview {...slip} />
            <div className={styles.printProgress} aria-hidden="true">
              <span className={receiptReady ? styles.printReady : ''} />
            </div>
            <p className={styles.printHint} role="status" aria-live="polite">
              {receiptReady ? '小票已打印完成，可以入球。中断操作不会写入半条记录。' : '正在打印小票…'}
            </p>
          </div>
          <aside className={`${styles.panel} ${styles.commitPanel}`}>
            <span className={styles.panelKicker}>ATOMIC COMMIT</span>
            <h3>最后一步</h3>
            <p>
              点击入球后，这条进食记录才真正写入本机。如果这里关闭页面或中断，当前记录不会保存。
            </p>
            {commitError ? <p className={styles.formError} role="alert">{commitError}</p> : null}
            <div className={styles.actionRow}>
              <Button onClick={() => void commit()} loading={committing} disabled={!receiptReady || committing}>
                完成小票并放入玻璃球
              </Button>
              <Button variant="secondary" onClick={saveReceipt}>
                保存图片
              </Button>
            </div>
            <button type="button" className={styles.backInline} onClick={() => setStep('anatomy')}>
              ← 返回解剖
            </button>
          </aside>
        </div>
      ) : null}

      {step === 'done' && review ? (
        <div className={styles.doneLayout}>
          <div className={styles.doneMark} aria-hidden="true">✓</div>
          <div className={styles.doneCopy}>
            <p className={shared.eyebrow}>COMMITTED</p>
            <h2>已经落入今天的玻璃球。</h2>
            <p>
              {review.foodName} · {review.servingLabel}。食物、营养、成分物体和事件时间已作为一条记录保存。
              {savedEventId ? <span className={styles.eventId}>记录 ID：{savedEventId.slice(0, 8)}</span> : null}
            </p>
            <div className={styles.actionRow}>
              <Link className={styles.solidLink} to="/">去看玻璃球</Link>
              <Button variant="secondary" onClick={saveReceipt}>保存小票</Button>
              <Button variant="ghost" onClick={() => resetFlow()}>再记一份</Button>
            </div>
          </div>
        </div>
      ) : null}

      <BarcodeScanner
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(code) => {
          setScannerOpen(false)
          void runBarcodeLookup(code)
        }}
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