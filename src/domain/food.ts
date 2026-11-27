import type { LocalFood, NutrientValues } from './types'

export function optionalNonNegative(value: string, label: string): number | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const parsed = Number(trimmed.replace(',', '.'))
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100000) {
    throw new Error(`${label}_invalid`)
  }
  return parsed
}

export function requirePositive(value: string, label: string): number {
  const parsed = Number(value.trim().replace(',', '.'))
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100000) {
    throw new Error(`${label}_invalid`)
  }
  return parsed
}

export function scaleNutrients(
  per100: NutrientValues,
  amount: number,
  unit: 'g' | 'ml' | 'serving',
  servingAmount?: number
): NutrientValues {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('invalid_amount')
  const baseAmount = unit === 'serving' ? (servingAmount ?? amount) : amount
  if (!Number.isFinite(baseAmount) || baseAmount <= 0) throw new Error('invalid_serving')
  const factor = baseAmount / 100
  const scale = (value: number | null): number | null =>
    value === null ? null : Math.round(value * factor * 10) / 10
  return {
    caloriesKcal: scale(per100.caloriesKcal),
    sugarG: scale(per100.sugarG),
    fatG: scale(per100.fatG),
    proteinG: scale(per100.proteinG)
  }
}

export function foodToNutrients(food: LocalFood, servings = 1): NutrientValues {
  const amount = food.servingAmount * servings
  return scaleNutrients(food.nutritionPer100, amount, food.servingUnit)
}

export function normalizeSearchText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[·•\-—_（）()【】[\]]/g, '')
}

export function fuzzyScore(query: string, target: string): number {
  const q = normalizeSearchText(query)
  const t = normalizeSearchText(target)
  if (!q || !t) return 0
  if (t === q) return 100
  if (t.includes(q)) return 80 - (t.length - q.length)
  let queryIndex = 0
  let score = 0
  for (const character of t) {
    if (character === q[queryIndex]) {
      queryIndex += 1
      score += 1
      if (queryIndex === q.length) break
    }
  }
  return queryIndex === q.length ? Math.max(20, score) : 0
}