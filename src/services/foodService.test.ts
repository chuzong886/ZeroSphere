import { describe, expect, it } from 'vitest'
import {
  barcodeToNutrients,
  detectAdditives,
  isValidBarcode,
  searchLocalFoods,
  splitIngredients,
  validateFoodDataset,
  type BarcodeProduct
} from './foodService'
import type { LocalFood } from '@/domain/types'

function food(overrides: Partial<LocalFood> & Pick<LocalFood, 'id' | 'name'>): LocalFood {
  return {
    aliases: [],
    category: 'drink',
    servingLabel: '1 份',
    servingAmount: 250,
    servingUnit: 'ml',
    nutritionPer100: { caloriesKcal: 40, sugarG: 8, fatG: 0, proteinG: 0 },
    ingredients: [],
    additives: [],
    keywords: [],
    source: '测试来源',
    sourceType: 'reference',
    sourceUrl: 'https://example.com/food',
    ...overrides
  }
}

const rawFood = {
  id: 'test-cola',
  name: '可乐',
  aliases: ['汽水'],
  category: 'drink',
  servingLabel: '1 罐',
  servingAmount: 330,
  servingUnit: 'ml',
  nutritionPer100: { caloriesKcal: 42, sugarG: 10.6, fatG: 0, proteinG: 0 },
  ingredients: ['水'],
  additives: ['焦糖色'],
  source: '测试来源',
  sourceType: 'reference',
  sourceUrl: 'https://example.com/cola'
}

describe('barcode validation', () => {
  it('accepts only 8 to 14 digits', () => {
    expect(isValidBarcode('6901234567892')).toBe(true)
    expect(isValidBarcode(' 12345678 ')).toBe(true)
    expect(isValidBarcode('1234567')).toBe(false)
    expect(isValidBarcode('123456789012345')).toBe(false)
    expect(isValidBarcode('6901234a67892')).toBe(false)
  })

  it('converts per-100 barcode nutrition with null preservation', () => {
    const product: BarcodeProduct = {
      barcode: '6901234567892',
      name: '测试可乐',
      brand: '清零实验室',
      nutritionPer100: { caloriesKcal: 42, sugarG: 10.6, fatG: null, proteinG: 0 },
      ingredients: [],
      additives: [],
      sourceUrl: 'https://world.openfoodfacts.org/product/6901234567892',
      license: 'ODbL 1.0 / DbCL 1.0',
      cached: false
    }
    expect(barcodeToNutrients(product, 330)).toEqual({
      caloriesKcal: 138.6,
      sugarG: 35,
      fatG: null,
      proteinG: 0
    })
  })
})

describe('dataset validation', () => {
  it('normalizes a valid dataset', () => {
    const [parsed] = validateFoodDataset([rawFood])
    expect(parsed.name).toBe('可乐')
    expect(parsed.nutritionPer100.sugarG).toBe(10.6)
    expect(parsed.aliases).toEqual(['汽水'])
  })

  it('rejects unknown fields, duplicate ids and unsafe sources', () => {
    expect(() => validateFoodDataset({})).toThrow('食物库必须是数组')
    expect(() => validateFoodDataset([{ ...rawFood, extra: true }])).toThrow('未知字段 extra')
    expect(() => validateFoodDataset([rawFood, rawFood])).toThrow('重复食物 id')
    expect(() => validateFoodDataset([{ ...rawFood, sourceUrl: 'http://example.com' }])).toThrow(
      '缺少 https 来源'
    )
    expect(() => validateFoodDataset([{ ...rawFood, sourceType: 'random' }])).toThrow('sourceType 非法')
    expect(() => validateFoodDataset([{ ...rawFood, nutritionPer100: { bad: 1 } }])).toThrow(
      '未知营养字段 bad'
    )
    expect(() =>
      validateFoodDataset([{ ...rawFood, nutritionPer100: { caloriesKcal: -1 } }])
    ).toThrow('caloriesKcal 非法')
  })
})

describe('local search ranking', () => {
  const foods = [
    food({ id: 'cola', name: '可乐' }),
    food({ id: 'diet-cola', name: '无糖可乐' }),
    food({ id: 'milk', name: '牛奶', aliases: ['全脂牛奶'] }),
    food({ id: 'tea', name: '绿茶' })
  ]

  it('ranks exact, alias and fuzzy matches in order', () => {
    const results = searchLocalFoods(foods, '可乐')
    expect(results[0].food.id).toBe('cola')
    expect(results[0].match).toBe('exact')
    expect(results.some((item) => item.food.id === 'diet-cola')).toBe(true)

    const alias = searchLocalFoods(foods, '全脂牛奶')
    expect(alias[0]).toMatchObject({ match: 'alias' })

    expect(searchLocalFoods(foods, '')).toEqual([])
    expect(searchLocalFoods(foods, '   ')).toEqual([])
    expect(searchLocalFoods(foods, '咖啡')).toEqual([])
  })

  it('finds dishes through aliases, keywords, pinyin initials and multiple tokens', () => {
    const dish = food({
      id: 'sc-001',
      name: '麻婆豆腐',
      aliases: ['Mapo Tofu'],
      category: 'dish',
      servingLabel: '1 人份',
      servingAmount: 1,
      servingUnit: 'portion',
      keywords: ['川菜', '豆腐', 'mapodoufu', 'mpdf'],
      nutritionPer100: { caloriesKcal: 252.3, sugarG: null, fatG: 13.5, proteinG: 15.5 }
    })
    const library = [...foods, dish]

    expect(searchLocalFoods(library, 'Mapo Tofu')[0]).toMatchObject({
      food: { id: 'sc-001' },
      match: 'alias'
    })
    expect(searchLocalFoods(library, 'mpdf')[0]).toMatchObject({
      food: { id: 'sc-001' },
      match: 'keyword'
    })
    expect(searchLocalFoods(library, '豆腐')[0]).toMatchObject({
      food: { id: 'sc-001' },
      match: 'keyword'
    })
    expect(searchLocalFoods(library, '川菜 豆腐')[0]).toMatchObject({
      food: { id: 'sc-001' },
      match: 'keyword'
    })
    expect(searchLocalFoods(library, '麻婆豆腐饭')[0]).toMatchObject({
      food: { id: 'sc-001' },
      match: 'fuzzy'
    })
    expect(searchLocalFoods(library, '豆腐 咖啡')).toEqual([])
  })

  it('limits candidates to 12', () => {
    const many = Array.from({ length: 20 }, (_, index) => food({ id: `drink-${index}`, name: `饮料${index}` }))
    expect(searchLocalFoods(many, '饮料')).toHaveLength(12)
  })
})

describe('ingredient parsing', () => {
  it('splits common separators and detects only known additives', () => {
    expect(splitIngredients('水，白砂糖、焦糖色;磷酸\n食用香精')).toEqual([
      '水',
      '白砂糖',
      '焦糖色',
      '磷酸',
      '食用香精'
    ])
    expect(detectAdditives('水、果葡糖浆、焦糖色、磷酸、食用香精')).toEqual([
      '食用香精',
      '磷酸',
      '焦糖色'
    ])
    expect(detectAdditives('面粉、鸡蛋、盐')).toEqual([])
    expect(detectAdditives('')).toEqual([])
  })
})