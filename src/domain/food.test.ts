import { describe, expect, it } from 'vitest'
import {
  foodToNutrients,
  fuzzyScore,
  normalizeSearchText,
  optionalNonNegative,
  requirePositive,
  scaleNutrients,
  servingUnitLabel
} from './food'
import type { LocalFood } from './types'

const food: LocalFood = {
  id: 'test-milk',
  name: '全脂牛奶',
  aliases: ['牛奶'],
  category: 'drink',
  servingLabel: '1 杯',
  servingAmount: 250,
  servingUnit: 'ml',
  nutritionPer100: { caloriesKcal: 61, sugarG: 4.8, fatG: 3.3, proteinG: 3.2 },
  ingredients: [],
  additives: [],
  keywords: [],
  source: '测试数据',
  sourceType: 'reference',
  sourceUrl: 'https://example.com/milk'
}

describe('food input parsing', () => {
  it('treats blank optional nutrients as unknown', () => {
    expect(optionalNonNegative('', 'calories')).toBeNull()
    expect(optionalNonNegative('  ', 'calories')).toBeNull()
    expect(optionalNonNegative('0', 'calories')).toBe(0)
    expect(optionalNonNegative('12,5', 'sugar')).toBe(12.5)
  })

  it('rejects negative, NaN and out-of-range values', () => {
    expect(() => optionalNonNegative('-1', 'sugar')).toThrow('sugar_invalid')
    expect(() => optionalNonNegative('abc', 'sugar')).toThrow('sugar_invalid')
    expect(() => optionalNonNegative('100001', 'sugar')).toThrow('sugar_invalid')
    expect(() => requirePositive('0', 'amount')).toThrow('amount_invalid')
    expect(() => requirePositive('', 'amount')).toThrow('amount_invalid')
    expect(requirePositive('250', 'amount')).toBe(250)
  })
})

describe('nutrient scaling', () => {
  it('scales per-100 values and preserves unknown fields', () => {
    expect(scaleNutrients(food.nutritionPer100, 330, 'ml')).toEqual({
      caloriesKcal: 201.3,
      sugarG: 15.8,
      fatG: 10.9,
      proteinG: 10.6
    })
    expect(
      scaleNutrients({ caloriesKcal: 100, sugarG: null, fatG: 2, proteinG: null }, 50, 'g')
    ).toEqual({ caloriesKcal: 50, sugarG: null, fatG: 1, proteinG: null })
  })

  it('treats serving amounts as the per-100 base amount', () => {
    expect(scaleNutrients(food.nutritionPer100, 1, 'serving', 200).caloriesKcal).toBe(122)
    expect(() => scaleNutrients(food.nutritionPer100, 0, 'g')).toThrow('invalid_amount')
  })

  it('converts a local food serving', () => {
    expect(foodToNutrients(food).sugarG).toBe(12)
    expect(foodToNutrients(food, 2).caloriesKcal).toBe(305)
  })

  it('treats portion nutrition as already per serving', () => {
    const perServing = { caloriesKcal: 252.3, sugarG: null, fatG: 13.5, proteinG: 15.5 }
    expect(scaleNutrients(perServing, 1, 'portion')).toEqual(perServing)
    expect(scaleNutrients(perServing, 2, 'portion').caloriesKcal).toBe(504.6)
    expect(servingUnitLabel('portion')).toBe('份')
    expect(servingUnitLabel('ml')).toBe('ml')
  })
})

describe('search text helpers', () => {
  it('normalizes punctuation and spacing', () => {
    expect(normalizeSearchText(' 全脂·牛奶（冷） ')).toBe('全脂牛奶冷')
    expect(normalizeSearchText('Coca-Cola')).toBe('cocacola')
  })

  it('scores exact, substring and ordered matches', () => {
    expect(fuzzyScore('牛奶', '牛奶')).toBe(100)
    expect(fuzzyScore('牛奶', '全脂牛奶')).toBeGreaterThan(70)
    expect(fuzzyScore('全牛', '全脂牛奶')).toBeGreaterThanOrEqual(20)
    expect(fuzzyScore('可乐', '牛奶')).toBe(0)
  })
})