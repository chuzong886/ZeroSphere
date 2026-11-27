import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { validateFoodDataset } from '../src/services/foodService'

const file = resolve('public/foods/cn-foods.v1.json')
let parsed: unknown
try {
  parsed = JSON.parse(readFileSync(file, 'utf8'))
} catch (error) {
  console.error(`无法读取或解析 ${file}:`, error)
  process.exit(1)
}

try {
  const foods = validateFoodDataset(parsed)
  if (foods.length < 60) {
    throw new Error(`食物库只有 ${foods.length} 项，首版本至少需要 60 项`)
  }
  let unknownNutrients = 0
  for (const food of foods) {
    for (const value of Object.values(food.nutritionPer100)) {
      if (value === null) unknownNutrients += 1
    }
    if (food.sourceType === 'usda' && !food.sourceUrl.includes('fdc.nal.usda.gov')) {
      throw new Error(`${food.id} 标为 USDA 但来源不是 FoodData Central`)
    }
  }
  const categories = foods.reduce<Record<string, number>>((acc, food) => {
    acc[food.category] = (acc[food.category] ?? 0) + 1
    return acc
  }, {})
  console.log(`食物库校验通过：${foods.length} 项，${unknownNutrients} 个未知营养字段。`)
  console.log(categories)
} catch (error) {
  console.error('食物库校验失败：', error instanceof Error ? error.message : error)
  process.exit(1)
}