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
  unit: 'g' | 'ml' | 'serving' | 'portion',
  servingAmount?: number
): NutrientValues {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('invalid_amount')
  let factor: number
  if (unit === 'portion') {
    factor = amount
  } else if (unit === 'serving') {
    const baseAmount = servingAmount ?? amount
    if (!Number.isFinite(baseAmount) || baseAmount <= 0) throw new Error('invalid_serving')
    factor = baseAmount / 100
  } else {
    factor = amount / 100
  }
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

export function servingUnitLabel(unit: LocalFood['servingUnit']): string {
  if (unit === 'portion') return '份'
  return unit
}

export function normalizeSearchText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[·•\-—_（）()【】[\]]/g, '')
}

function splitSearchTokens(value: string): string[] {
  return value
    .split(/[\s,，、;；/|]+/)
    .map((token) => normalizeSearchText(token))
    .filter(Boolean)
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

type MatchLevel = 0 | 1 | 2 | 3

interface TokenMatch {
  level: MatchLevel
  score: number
}

function tokenMatch(token: string, target: string): TokenMatch {
  const t = normalizeSearchText(target)
  if (!t) return { level: 0, score: 0 }
  if (t === token) return { level: 3, score: 1000 }
  if (t.startsWith(token)) return { level: 2, score: 780 - Math.min(240, t.length - token.length) }
  if (t.includes(token)) return { level: 1, score: 660 - Math.min(240, t.length - token.length) }
  if (token.includes(t) && t.length >= 2 && token.length - t.length <= 3) {
    return { level: 0, score: 480 - (token.length - t.length) * 20 }
  }
  const fuzzy = fuzzyScore(token, t)
  return fuzzy > 0 ? { level: 0, score: fuzzy * 3 } : { level: 0, score: 0 }
}

export interface FoodSearchHit {
  food: LocalFood
  match: 'exact' | 'alias' | 'keyword' | 'fuzzy'
  score: number
}

const searchIndexCache = new WeakMap<
  LocalFood,
  { name: string; aliases: string[]; keywords: string[] }
>()

function searchIndex(food: LocalFood) {
  let cached = searchIndexCache.get(food)
  if (!cached) {
    cached = {
      name: normalizeSearchText(food.name),
      aliases: food.aliases.map(normalizeSearchText).filter(Boolean),
      keywords: food.keywords.map(normalizeSearchText).filter(Boolean)
    }
    searchIndexCache.set(food, cached)
  }
  return cached
}

export function searchFoods(foods: LocalFood[], query: string): FoodSearchHit[] {
  const normalized = normalizeSearchText(query)
  const tokens = splitSearchTokens(query)
  if (!normalized || tokens.length === 0) return []
  const hits: FoodSearchHit[] = []

  for (const food of foods) {
    const { name, aliases, keywords } = searchIndex(food)
    const fields: Array<{ text: string; kind: 'name' | 'alias' | 'keyword' }> = [
      { text: name, kind: 'name' },
      ...aliases.map((text) => ({ text, kind: 'alias' as const })),
      ...keywords.map((text) => ({ text, kind: 'keyword' as const }))
    ]

    let total = 0
    let matchedAll = true
    let keywordLevel: MatchLevel = 0
    let nameLevel: MatchLevel = 0
    let aliasLevel: MatchLevel = 0

    for (const token of tokens) {
      let best: TokenMatch = { level: 0, score: 0 }
      let bestKind: 'name' | 'alias' | 'keyword' | null = null
      for (const field of fields) {
        const result = tokenMatch(token, field.text)
        if (result.score > best.score) {
          best = result
          bestKind = field.kind
        }
      }
      if (best.score <= 0) {
        matchedAll = false
        break
      }
      total += best.score
      if (bestKind === 'keyword') keywordLevel = Math.max(keywordLevel, best.level) as MatchLevel
      if (bestKind === 'name') nameLevel = Math.max(nameLevel, best.level) as MatchLevel
      if (bestKind === 'alias') aliasLevel = Math.max(aliasLevel, best.level) as MatchLevel
    }
    if (!matchedAll) continue

    let match: FoodSearchHit['match'] = 'fuzzy'
    if (name === normalized) match = 'exact'
    else if (aliases.includes(normalized)) match = 'alias'
    else if (keywordLevel >= 1) match = 'keyword'
    else if (nameLevel >= 1 || aliasLevel >= 1) match = 'fuzzy'
    hits.push({ food, match, score: total })
  }

  const rank = { exact: 0, alias: 1, keyword: 2, fuzzy: 3 }
  return hits
    .sort(
      (a, b) =>
        rank[a.match] - rank[b.match] ||
        b.score - a.score ||
        a.food.name.length - b.food.name.length ||
        a.food.name.localeCompare(b.food.name)
    )
    .slice(0, 12)
}