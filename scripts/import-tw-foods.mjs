import { readFileSync, writeFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import * as OpenCC from 'opencc-js'

const input = process.argv[2]
if (!input) {
  console.error('用法: node scripts/import-tw-foods.mjs <解压后的 20_5.json>')
  process.exit(1)
}

const TW_DATASET_URL = 'https://data.gov.tw/dataset/8543'
const target = resolve('public/foods/cn-foods.v1.json')
const converter = OpenCC.Converter({ from: 'tw', to: 'cn' })

const existing = JSON.parse(readFileSync(target, 'utf8'))
if (!Array.isArray(existing)) throw new Error('现有食物库不是数组')
const rows = JSON.parse(readFileSync(resolve(input), 'utf8'))
if (!Array.isArray(rows)) throw new Error('台湾数据不是数组')

const stripQualifier = (name) => {
  let base = String(name ?? '').trim()
  let previous = ''
  while (base && base !== previous) {
    previous = base
    base = base.replace(/\s*[（(][^（）()]*[）)]\s*$/, '').trim()
  }
  return base || String(name ?? '').trim()
}

const simplify = (text) =>
  converter(String(text ?? ''))
    .replace(/\s+/g, ' ')
    .trim()

const matchKey = (text) =>
  simplify(stripQualifier(text))
    .replace(/[\s·,，、;；/\\()（）\-—_]/g, '')
    .toLowerCase()

const byId = new Map()
for (const row of rows) {
  const id = String(row['整合編號'] ?? '').trim()
  const name = String(row['樣品名稱'] ?? '').trim()
  if (!id || !name) continue
  if (!byId.has(id)) {
    byId.set(id, {
      id,
      name,
      category: String(row['食品分類'] ?? '').trim(),
      commonName: String(row['俗名'] ?? '').trim(),
      values: new Map()
    })
  }
  const item = byId.get(id)
  const nutrient = String(row['分析項'] ?? '').trim()
  if (nutrient) item.values.set(nutrient, row['每100克含量'])
}

const groups = new Map()
for (const item of byId.values()) {
  const name = simplify(stripQualifier(item.name))
  const key = matchKey(name)
  if (!name || !key) continue
  if (!groups.has(key)) groups.set(key, { name, items: [] })
  groups.get(key).items.push(item)
}

const categoryMap = new Map([
  ['飲料類', 'drink'],
  ['乳品類', 'drink'],
  ['水果類', 'fruit'],
  ['蔬菜類', 'vegetable'],
  ['菇類', 'vegetable'],
  ['藻類', 'vegetable'],
  ['穀物類', 'staple'],
  ['澱粉類', 'staple'],
  ['糕餅點心類', 'snack'],
  ['堅果及種子類', 'snack'],
  ['糖類', 'snack'],
  ['加工調理食品及其他類', 'dish'],
  ['肉類', 'ingredient'],
  ['蛋類', 'ingredient'],
  ['豆類', 'ingredient'],
  ['魚貝類', 'ingredient'],
  ['油脂類', 'ingredient'],
  ['調味料及香辛料類', 'ingredient']
])

const nutrientKeys = new Map([
  ['caloriesKcal', '熱量'],
  ['sugarG', '糖質總量'],
  ['fatG', '粗脂肪'],
  ['proteinG', '粗蛋白']
])

const parseNutrient = (value) => {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  if (!text) return null
  const number = Number(text)
  if (!Number.isFinite(number) || number < 0) return null
  return Math.round(number * 100) / 100
}

const scoreOf = (item) => {
  let score = 0
  for (const sourceKey of nutrientKeys.values()) {
    if (parseNutrient(item.values.get(sourceKey)) !== null) score += 1
  }
  return score
}

const curated = existing.filter((food) => food.sourceUrl !== TW_DATASET_URL)
const taken = new Set(curated.map((food) => matchKey(food.name)))

const usedIds = new Set(curated.map((food) => food.id))
const added = []
const skipped = []

for (const group of [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))) {
  if (taken.has(matchKey(group.name))) {
    skipped.push(group.name)
    continue
  }

  const best = [...group.items].sort((a, b) => scoreOf(b) - scoreOf(a))[0]
  const category = categoryMap.get(best.category)
  if (!category) throw new Error(`未知食品分类 ${best.category}: ${best.name}`)

  const nutritionPer100 = {}
  for (const [targetKey, sourceKey] of nutrientKeys) {
    nutritionPer100[targetKey] = parseNutrient(best.values.get(sourceKey))
  }

  const aliases = []
  const aliasKeys = new Set([matchKey(group.name)])
  const pushAlias = (value) => {
    const text = simplify(value)
    const key = matchKey(text)
    if (!text || !key || aliasKeys.has(key) || text.length > 40) return
    aliasKeys.add(key)
    aliases.push(text)
  }

  for (const item of group.items) pushAlias(item.name)
  for (const item of group.items) pushAlias(stripQualifier(item.name))
  for (const item of group.items) {
    for (const common of item.commonName.split(/[,，、;；/]/)) pushAlias(common)
  }

  const slug = best.id
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  if (!slug) throw new Error(`无法生成 id: ${best.name}`)
  let id = `tw-${slug}`
  let suffix = 2
  while (usedIds.has(id)) id = `tw-${slug}-${suffix++}`
  usedIds.add(id)

  added.push({
    id,
    name: group.name,
    aliases: aliases.slice(0, 10),
    category,
    servingLabel: '1 份 100 g',
    servingAmount: 100,
    servingUnit: 'g',
    nutritionPer100,
    ingredients: [],
    additives: [],
    source: `台湾卫福部食药署 · 食品营养成分资料集 · ${best.name} · ${best.category}`,
    sourceType: 'taiwan-fda',
    sourceUrl: TW_DATASET_URL
  })
}

const output = [...curated, ...added]
writeFileSync(target, `${JSON.stringify(output, null, 2)}\n`)

const categories = output.reduce((acc, food) => {
  acc[food.category] = (acc[food.category] ?? 0) + 1
  return acc
}, {})
const unknownSugar = added.filter((food) => food.nutritionPer100.sugarG === null).length

console.log(`已保留原有条目 ${curated.length} 项`)
console.log(`已加入台湾官方条目 ${added.length} 项，跳过重名 ${skipped.length} 项`)
console.log(`食物库合计 ${output.length} 项`)
console.log(categories)
console.log(`新增条目中糖未知 ${unknownSugar} 项`)
console.log(`文件大小 ${(statSync(target).size / 1024 / 1024).toFixed(2)} MB`)