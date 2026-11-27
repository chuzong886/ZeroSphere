import type { FoodSearchCandidate, LocalFood, NutrientValues } from '@/domain/types'
import { fuzzyScore, normalizeSearchText } from '@/domain/food'
import { ApiError, apiRequest } from '@/lib/api'

let foodCache: LocalFood[] | null = null

export function isValidBarcode(value: string): boolean {
  return /^\d{8,14}$/.test(value.trim())
}

export function validateFoodDataset(data: unknown): LocalFood[] {
  if (!Array.isArray(data)) throw new Error('食物库必须是数组')
  const ids = new Set<string>()
  return data.map((raw, index) => {
    if (!raw || typeof raw !== 'object') throw new Error(`第 ${index + 1} 项不是对象`)
    const item = raw as Record<string, unknown>
    const allowedFields = new Set([
      'id',
      'name',
      'aliases',
      'category',
      'servingLabel',
      'servingAmount',
      'servingUnit',
      'nutritionPer100',
      'ingredients',
      'additives',
      'source',
      'sourceType',
      'sourceUrl'
    ])
    for (const key of Object.keys(item)) {
      if (!allowedFields.has(key)) throw new Error(`第 ${index + 1} 项存在未知字段 ${key}`)
    }
    const id = String(item.id ?? '')
    if (!/^[a-z0-9-]{2,80}$/.test(id)) throw new Error(`第 ${index + 1} 项 id 非法`)
    if (ids.has(id)) throw new Error(`重复食物 id: ${id}`)
    ids.add(id)
    const name = String(item.name ?? '').trim()
    if (!name) throw new Error(`${id} 缺少名称`)
    const category = item.category
    if (!['drink', 'dish', 'snack', 'staple', 'fruit', 'vegetable'].includes(String(category))) {
      throw new Error(`${id} category 非法`)
    }
    const sourceType = item.sourceType
    if (!['open-food-facts', 'usda', 'reference', 'packaged'].includes(String(sourceType))) {
      throw new Error(`${id} sourceType 非法`)
    }
    const sourceUrl = String(item.sourceUrl ?? '')
    if (!/^https:\/\//.test(sourceUrl)) throw new Error(`${id} 缺少 https 来源`)
    const source = String(item.source ?? '').trim()
    if (!source) throw new Error(`${id} 缺少来源说明`)
    const servingAmount = Number(item.servingAmount)
    if (!Number.isFinite(servingAmount) || servingAmount <= 0) {
      throw new Error(`${id} servingAmount 非法`)
    }
    const servingUnit = item.servingUnit
    if (servingUnit !== 'g' && servingUnit !== 'ml') throw new Error(`${id} servingUnit 非法`)
    const nutritionRaw = (item.nutritionPer100 ?? {}) as Record<string, unknown>
    const allowedNutrients = new Set(['caloriesKcal', 'sugarG', 'fatG', 'proteinG'])
    for (const key of Object.keys(nutritionRaw)) {
      if (!allowedNutrients.has(key)) throw new Error(`${id} 存在未知营养字段 ${key}`)
    }
    const nutrient = (key: string): number | null => {
      const value = nutritionRaw[key]
      if (value === null || value === undefined) return null
      const parsed = Number(value)
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100000) {
        throw new Error(`${id} ${key} 非法`)
      }
      return parsed
    }
    const nutritionPer100: NutrientValues = {
      caloriesKcal: nutrient('caloriesKcal'),
      sugarG: nutrient('sugarG'),
      fatG: nutrient('fatG'),
      proteinG: nutrient('proteinG')
    }
    const aliases = Array.isArray(item.aliases) ? item.aliases.map(String) : []
    return {
      id,
      name,
      aliases,
      category: category as LocalFood['category'],
      servingLabel: String(item.servingLabel ?? '1 份'),
      servingAmount,
      servingUnit,
      nutritionPer100,
      ingredients: Array.isArray(item.ingredients) ? item.ingredients.map(String) : [],
      additives: Array.isArray(item.additives) ? item.additives.map(String) : [],
      source,
      sourceType: sourceType as LocalFood['sourceType'],
      sourceUrl
    }
  })
}

export async function loadLocalFoods(): Promise<LocalFood[]> {
  if (foodCache) return foodCache
  const response = await fetch(`${import.meta.env.BASE_URL}foods/cn-foods.v1.json`)
  if (!response.ok) throw new Error('food_library_unavailable')
  foodCache = validateFoodDataset(await response.json())
  return foodCache
}

export function searchLocalFoods(foods: LocalFood[], query: string): FoodSearchCandidate[] {
  const normalized = normalizeSearchText(query)
  if (!normalized) return []
  const candidates: FoodSearchCandidate[] = []
  for (const food of foods) {
    if (normalizeSearchText(food.name) === normalized) {
      candidates.push({ food, match: 'exact' })
      continue
    }
    if (food.aliases.some((alias) => normalizeSearchText(alias) === normalized)) {
      candidates.push({ food, match: 'alias' })
      continue
    }
    const scores = [
      fuzzyScore(normalized, food.name),
      ...food.aliases.map((alias) => fuzzyScore(normalized, alias))
    ]
    const best = Math.max(...scores)
    if (best >= 35) candidates.push({ food, match: 'fuzzy' })
  }
  return candidates
    .sort((a, b) => {
      const rank = { exact: 0, alias: 1, fuzzy: 2 }
      return rank[a.match] - rank[b.match] || a.food.name.localeCompare(b.food.name)
    })
    .slice(0, 12)
}

export interface BarcodeProduct {
  barcode: string
  name: string
  brand: string
  nutritionPer100: NutrientValues
  ingredients: string[]
  additives: string[]
  sourceUrl: string
  license: string
  cached: boolean
}

interface BarcodeResponse {
  found: boolean
  product: BarcodeProduct
}

export async function lookupBarcode(code: string): Promise<BarcodeProduct> {
  if (!isValidBarcode(code)) throw new ApiError(400, 'invalid_barcode', '请输入 8–14 位数字条码')
  try {
    const result = await apiRequest<BarcodeResponse>(`/api/food/barcode/${code}`, {
      method: 'GET'
    })
    if (!result.found) throw new ApiError(404, 'barcode_not_found', '没有找到该条码')
    return result.product
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      throw new ApiError(404, 'barcode_not_found', '没有找到该条码，可改用手动录入')
    }
    throw error
  }
}

const KNOWN_ADDITIVES = [
  '柠檬酸',
  '山梨酸钾',
  '苯甲酸钠',
  '亚硝酸钠',
  '阿斯巴甜',
  '三氯蔗糖',
  '安赛蜜',
  '甜蜜素',
  '食用香精',
  '卡拉胶',
  '黄原胶',
  '磷酸',
  '焦糖色',
  '胭脂红',
  '日落黄'
]

export function detectAdditives(ingredientsText: string): string[] {
  const text = ingredientsText.trim()
  if (!text) return []
  return KNOWN_ADDITIVES.filter((additive) => text.includes(additive))
}

export function splitIngredients(ingredientsText: string): string[] {
  return ingredientsText
    .split(/[,，、;；\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 60)
}

export function barcodeToNutrients(product: BarcodeProduct, amount: number): NutrientValues {
  const factor = amount / 100
  const scale = (value: number | null): number | null =>
    value === null ? null : Math.round(value * factor * 10) / 10
  return {
    caloriesKcal: scale(product.nutritionPer100.caloriesKcal),
    sugarG: scale(product.nutritionPer100.sugarG),
    fatG: scale(product.nutritionPer100.fatG),
    proteinG: scale(product.nutritionPer100.proteinG)
  }
}