import { describe, expect, it } from 'vitest'
import { createExerciseEvent, createIntakeEvent, createWaterEvent } from './events'
import {
  buildVisualGroups,
  buildVisuals,
  formatNutrient,
  groupsFromEvent,
  hasAnyIntake,
  summarizeDay,
  visualEnergyKcal
} from './nutrition'

import type { NutrientValues } from './types'

const now = new Date('2026-11-27T08:00:00.000Z')

function intake(id: string, values: NutrientValues = { caloriesKcal: 300, sugarG: 12.4, fatG: 4.9, proteinG: null }) {
  return createIntakeEvent(
    '2026-11-27',
    {
      foodName: '测试食物',
      amount: 200,
      unit: 'g',
      servingLabel: '1 份',
      values,
      ingredients: [],
      additives: [],
      source: 'manual',
      sourceLabel: '手动录入'
    },
    { id, now }
  )
}

describe('visual groups', () => {
  it('maps nutrient pieces to energy and leaves additives unburnable', () => {
    expect(visualEnergyKcal('sugar', 5)).toBe(20)
    expect(visualEnergyKcal('fat', 5)).toBe(45)
    expect(visualEnergyKcal('protein', 5)).toBe(20)
    expect(visualEnergyKcal('additive', 5)).toBe(0)
    expect(visualEnergyKcal('sugar', 0)).toBe(0)
  })

  it('creates one object per 5 grams and deduplicates additives', () => {
    expect(buildVisualGroups({ caloriesKcal: 100, sugarG: 12.4, fatG: 4.9, proteinG: null }, ['磷酸', '磷酸', ' '])).toEqual([
      { kind: 'sugar', label: '方糖', detail: '每块代表约 5 g 糖', count: 2, gramsEach: 5 },
      { kind: 'additive', label: '磷酸', detail: '来自该食物可验证的配料表', count: 1, gramsEach: 0 }
    ])
  })

  it('does not invent objects for unknown nutrients', () => {
    expect(buildVisualGroups({ caloriesKcal: null, sugarG: null, fatG: null, proteinG: null })).toEqual([])
  })

  it('caps per-category and total objects while aggregating the rest', () => {
    const additives = Array.from({ length: 60 }, (_, index) => `添加剂${index}`)
    const event = createIntakeEvent(
      '2026-11-27',
      {
        foodName: '超大份',
        amount: 100,
        unit: 'g',
        servingLabel: '1 份',
        values: { caloriesKcal: 100, sugarG: 500, fatG: 500, proteinG: 500 },
        ingredients: [],
        additives,
        source: 'manual',
        sourceLabel: '手动录入'
      },
      { id: 'big', now }
    )
    const visuals = buildVisuals([event])
    expect(visuals.objects.length).toBe(80)
    expect(visuals.objects.filter((object) => object.kind === 'sugar').length).toBe(40)
    expect(visuals.objects.filter((object) => object.kind === 'fat').length).toBe(40)
    const sugared = visuals.aggregates.find((item) => item.kind === 'sugar')
    expect(sugared?.count).toBe(60)
    expect(sugared?.grams).toBe(300)
    expect(groupsFromEvent(createWaterEvent('2026-11-27', 250, undefined, { now }))).toEqual([])
  })
})

describe('daily summary', () => {
  it('sums known nutrients and tracks unknown fields', () => {
    const summary = summarizeDay('2026-11-27', [
      intake('a'),
      intake('b', { caloriesKcal: null, sugarG: 3, fatG: null, proteinG: 10 })
    ])
    expect(summary.calories).toEqual({ known: 300, unknown: true })
    expect(summary.sugar.known).toBeCloseTo(15.4, 5)
    expect(summary.sugar.unknown).toBe(false)
    expect(summary.fat).toEqual({ known: 4.9, unknown: true })
    expect(summary.protein).toEqual({ known: 10, unknown: true })
    expect(summary.eventCount).toBe(2)
    expect(hasAnyIntake(summary)).toBe(true)
  })

  it('clamps negative water, counts exercise and ignores other dates', () => {
    const summary = summarizeDay('2026-11-27', [
      createWaterEvent('2026-11-27', 250, undefined, { now }),
      createWaterEvent('2026-11-27', -500, '修正', { now: new Date('2026-11-27T09:00:00.000Z') }),
      createWaterEvent('2026-11-26', 1000, undefined, { now }),
      createExerciseEvent(
        '2026-11-27',
        {
          exerciseType: 'squat',
          cameraReps: 3,
          auxiliaryReps: 2,
          durationSec: 60,
          met: 5,
          weightKg: 65,
          estimatedKcal: 6.8,
          burnedComponentIds: []
        },
        { id: 'ex', now }
      )
    ])
    expect(summary.waterMl).toBe(0)
    expect(summary.exerciseReps).toBe(5)
    expect(summary.exerciseCaloriesKcal).toBe(7)
    expect(summary.eventCount).toBe(3)
    expect(hasAnyIntake(summary)).toBe(false)
  })

  it('keeps partially burned objects with their remaining grams across sessions', () => {
    const food = intake('a')
    const sugarObject = buildVisuals([food]).objects.find((object) => object.kind === 'sugar')!
    const exercise = (id: string, grams: number) => createExerciseEvent(
      '2026-11-27',
      {
        exerciseType: 'squat',
        cameraReps: 1,
        auxiliaryReps: 0,
        durationSec: 30,
        met: 5,
        weightKg: 65,
        estimatedKcal: 0.3,
        burnedComponentIds: [],
        burnedComponentGrams: { [sugarObject.id]: grams }
      },
      { id, now }
    )

    const partial = summarizeDay('2026-11-27', [food, exercise('first', 1.25), exercise('second', 0.75)])
    expect(partial.visualObjects.find((object) => object.id === sugarObject.id)?.grams).toBe(3)
    expect(summarizeDay('2026-11-27', [food, exercise('first', 1.25), exercise('second', 3.75)]).visualObjects)
      .toHaveLength(1)
  })

  it('removes burned visual objects from the day', () => {
    const food = intake('a')
    const sugarObject = buildVisuals([food]).objects.find((object) => object.kind === 'sugar')!
    const summary = summarizeDay('2026-11-27', [
      food,
      createExerciseEvent(
        '2026-11-27',
        {
          exerciseType: 'squat',
          cameraReps: 1,
          auxiliaryReps: 0,
          durationSec: 30,
          met: 5,
          weightKg: 65,
          estimatedKcal: 3.4,
          burnedComponentIds: [sugarObject.id]
        },
        { id: 'ex', now }
      )
    ])
    expect(summary.visualObjects.some((object) => object.id === sugarObject.id)).toBe(false)
    expect(summary.visualObjects.filter((object) => object.kind === 'sugar')).toHaveLength(1)
    expect(summary.visualAggregates.find((item) => item.kind === 'sugar')).toBeUndefined()
  })
})

describe('nutrient formatting', () => {
  it('marks unknown and partial totals explicitly', () => {
    expect(formatNutrient({ known: 0, unknown: true }, ' g')).toBe('未知')
    expect(formatNutrient({ known: 12.34, unknown: false }, ' g', 1)).toBe('12.3 g')
    expect(formatNutrient({ known: 320, unknown: true }, ' kcal')).toBe('320 kcal+')
    expect(formatNutrient({ known: 0, unknown: false }, ' kcal')).toBe('0 kcal')
  })
})