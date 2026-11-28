import type {
  CorrectionEvent,
  DaySummary,
  DomainEvent,
  ExerciseEvent,
  IntakeEvent,
  NutrientTotal,
  NutrientValues,
  VisualAggregate,
  VisualGroup,
  VisualKind,
  VisualObject
} from './types'

const CATEGORY_LIMIT = 40
const TOTAL_LIMIT = 80

export function visualEnergyKcal(kind: VisualKind, grams: number): number {
  if (kind === 'additive' || !Number.isFinite(grams) || grams <= 0) return 0
  return grams * (kind === 'fat' ? 9 : 4)
}

function emptyTotal(): NutrientTotal {
  return { known: 0, unknown: false }
}

function addNutrient(total: NutrientTotal, value: number | null): void {
  if (value === null) {
    total.unknown = true
    return
  }
  total.known += value
}

export function buildVisualGroups(values: NutrientValues, additives: string[] = []): VisualGroup[] {
  const groups: VisualGroup[] = []
  const macros: Array<{ kind: VisualKind; value: number | null; label: string; detail: string }> = [
    { kind: 'sugar', value: values.sugarG, label: '方糖', detail: '每块代表约 5 g 糖' },
    { kind: 'fat', value: values.fatG, label: '黄油块', detail: '每块代表约 5 g 脂肪' },
    { kind: 'protein', value: values.proteinG, label: '蛋白球', detail: '每颗代表约 5 g 蛋白质' }
  ]
  for (const macro of macros) {
    if (macro.value === null || !Number.isFinite(macro.value)) continue
    const count = Math.floor(Math.max(0, macro.value) / 5)
    if (count <= 0) continue
    groups.push({
      kind: macro.kind,
      label: macro.label,
      detail: macro.detail,
      count,
      gramsEach: 5
    })
  }
  const uniqueAdditives = Array.from(new Set(additives.map((item) => item.trim()).filter(Boolean)))
  for (const additive of uniqueAdditives) {
    groups.push({
      kind: 'additive',
      label: additive,
      detail: '来自该食物可验证的配料表',
      count: 1,
      gramsEach: 0
    })
  }
  return groups
}

export function groupsFromEvent(event: DomainEvent): VisualGroup[] {
  if (event.type === 'intake' || event.type === 'correction') return event.payload.visualGroups
  return []
}

export function buildVisuals(events: DomainEvent[]): {
  objects: VisualObject[]
  aggregates: VisualAggregate[]
} {
  const objects: VisualObject[] = []
  const aggregates = new Map<string, VisualAggregate>()
  const categoryCounts: Record<VisualKind, number> = {
    sugar: 0,
    fat: 0,
    protein: 0,
    additive: 0
  }

  const aggregate = (group: VisualGroup, count: number) => {
    if (count <= 0) return
    const key = `${group.kind}:${group.label}`
    const existing = aggregates.get(key)
    if (existing) {
      existing.count += count
      existing.grams += count * group.gramsEach
    } else {
      aggregates.set(key, {
        kind: group.kind,
        label: group.label,
        count,
        grams: count * group.gramsEach
      })
    }
  }

  const ordered = [...events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
  for (const event of ordered) {
    for (const group of groupsFromEvent(event)) {
      let made = 0
      for (let index = 0; index < group.count; index += 1) {
        const categoryFull = categoryCounts[group.kind] >= CATEGORY_LIMIT
        const totalFull = objects.length >= TOTAL_LIMIT
        if (categoryFull || totalFull) break
        objects.push({
          id: `${event.id}:${group.kind}:${made}`,
          kind: group.kind,
          label: group.label,
          detail: group.detail,
          grams: group.gramsEach,
          sourceEventId: event.id
        })
        categoryCounts[group.kind] += 1
        made += 1
      }
      aggregate(group, group.count - made)
    }
  }

  return { objects, aggregates: Array.from(aggregates.values()) }
}

function isIntake(event: DomainEvent): event is IntakeEvent {
  return event.type === 'intake'
}

function isCorrection(event: DomainEvent): event is CorrectionEvent {
  return event.type === 'correction'
}

function isExercise(event: DomainEvent): event is ExerciseEvent {
  return event.type === 'exercise'
}

export function summarizeDay(date: string, events: DomainEvent[]): DaySummary {
  const calories = emptyTotal()
  const sugar = emptyTotal()
  const fat = emptyTotal()
  const protein = emptyTotal()
  let waterMl = 0
  let exerciseReps = 0
  let exerciseCaloriesKcal = 0
  let eventCount = 0

  for (const event of events) {
    if (event.localDate !== date) continue
    eventCount += 1
    if (isIntake(event) || isCorrection(event)) {
      const values = isIntake(event) ? event.payload : event.payload.nutrient
      if (values) {
        addNutrient(calories, values.caloriesKcal)
        addNutrient(sugar, values.sugarG)
        addNutrient(fat, values.fatG)
        addNutrient(protein, values.proteinG)
      }
      if (isCorrection(event)) waterMl += event.payload.waterMl
    } else if (event.type === 'water') {
      waterMl += event.payload.deltaMl
    } else if (isExercise(event)) {
      exerciseReps += event.payload.cameraReps + event.payload.auxiliaryReps
      exerciseCaloriesKcal += event.payload.estimatedKcal ?? 0
    }
  }

  const dayEvents = events.filter((event) => event.localDate === date)
  const burned = new Set<string>()
  const burnedGrams = new Map<string, number>()
  for (const event of dayEvents.filter(isExercise)) {
    for (const id of event.payload.burnedComponentIds) burned.add(id)
    for (const [id, grams] of Object.entries(event.payload.burnedComponentGrams ?? {})) {
      if (!Number.isFinite(grams) || grams <= 0) continue
      burnedGrams.set(id, (burnedGrams.get(id) ?? 0) + grams)
    }
  }
  const visuals = buildVisuals(dayEvents)
  const visualObjects = visuals.objects.flatMap((object) => {
    if (burned.has(object.id)) return []
    const grams = Math.max(0, object.grams - (burnedGrams.get(object.id) ?? 0))
    return grams > 0.000001 ? [{ ...object, grams }] : []
  })
  return {
    date,
    calories,
    sugar,
    fat,
    protein,
    waterMl: Math.max(0, Math.round(waterMl)),
    exerciseReps,
    exerciseCaloriesKcal: Math.round(exerciseCaloriesKcal),
    visualObjects,
    visualAggregates: visuals.aggregates,
    eventCount
  }
}

export function formatNutrient(total: NutrientTotal, unit: string, digits = 0): string {
  if (total.known <= 0 && total.unknown) return '未知'
  const rounded = digits > 0 ? total.known.toFixed(digits) : Math.round(total.known).toString()
  return `${rounded}${unit}${total.unknown ? '+' : ''}`
}

export function hasAnyIntake(summary: DaySummary): boolean {
  return summary.calories.known > 0 || summary.sugar.known > 0 || summary.fat.known > 0
}