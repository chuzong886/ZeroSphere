// 从 Scientific Data 论文数据集导入川菜/粤菜 1,000 道菜。
// 数据集按整道菜给出总能量/蛋白质/脂肪/碳水，按原表人份数折算为 1 人份营养。
// 数据记录：https://doi.org/10.6084/m9.figshare.28457018 (CC BY 4.0)
// 用法：node scripts/import-sci-dishes.mjs [xlsx目录，默认 .research/1000]

import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { pinyin } from 'pinyin-pro'
import { ZH_NAMES, buildChineseKeywords } from './sci-dish-meta.mjs'

const SOURCE_URL = 'https://doi.org/10.6084/m9.figshare.28457018'
const SOURCE =
  'Scientific Data · 川菜/粤菜 1,000 道 · 每份=整菜总营养÷原表人份 · CC BY 4.0'
const datasetPath = resolve('public/foods/cn-foods.v1.json')
const xlsxDir = resolve(process.argv[2] ?? '.research/1000')

function parseSharedStrings(xml) {
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((match) =>
    [...match[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((part) => part[1]).join('')
  )
}

function parseSheet(xml, shared) {
  const rows = []
  for (const rowMatch of xml.matchAll(/<row[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = {}
    for (const cellMatch of rowMatch[2].matchAll(/<c r="([A-Z]+)\d+"([^>]*)>([\s\S]*?)<\/c>/g)) {
      const [, column, attrs, inner] = cellMatch
      const value = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1]
      const inline = inner.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/)?.[1]
      if (/t="s"/.test(attrs)) cells[column] = shared[Number(value)] ?? ''
      else if (inline !== undefined) cells[column] = inline
      else cells[column] = value ?? ''
    }
    rows.push({ index: Number(rowMatch[1]), cells })
  }
  return rows
}

function readCuisine(file, cuisine, idPrefix, startIndex) {
  const zip = unzipSync(new Uint8Array(readFileSync(resolve(xlsxDir, file))))
  const sheet = strFromU8(zip['xl/worksheets/sheet1.xml'])
  const shared = parseSharedStrings(strFromU8(zip['xl/sharedStrings.xml']))
  const rows = parseSheet(sheet, shared).filter((row) => row.index > 1)
  if (rows.length !== 500) throw new Error(`${file} 期望 500 行，实际 ${rows.length} 行`)
  return rows.map((row, offset) => {
    const { cells } = row
    const name = String(cells.B ?? '').trim().replace(/\s+/g, ' ')
    const servings = Number(cells.D)
    const calories = Number(cells.V)
    const protein = Number(cells.W)
    const fat = Number(cells.X)
    if (!name) throw new Error(`${file} 第 ${row.index} 行缺少菜名`)
    if (!Number.isFinite(servings) || servings <= 0) {
      throw new Error(`${file} 第 ${row.index} 行人份数非法`)
    }
    for (const [label, value] of [
      ['热量', calories],
      ['蛋白质', protein],
      ['脂肪', fat]
    ]) {
      if (!Number.isFinite(value) || value < 0) {
        throw new Error(`${file} 第 ${row.index} 行${label}非法`)
      }
    }
    const round = (value) => Math.round((value / servings) * 10) / 10
    const sequence = String(startIndex + offset + 1).padStart(4, '0')
    const zhName = ZH_NAMES[sequence]
    const tags = buildChineseKeywords(name, cuisine)
    const keywords = [...tags]
    if (zhName) {
      const syllables = pinyin(zhName, { toneType: 'none', type: 'array' }).map((s) => s.trim())
      const full = syllables.join('')
      const initials = syllables.map((s) => s[0] ?? '').join('')
      if (full.length > 1) keywords.push(full)
      if (initials.length > 1) keywords.push(initials)
    }
    return {
      id: `${idPrefix}-${String(offset + 1).padStart(3, '0')}`,
      name: zhName ?? name,
      aliases: zhName ? [name] : [],
      category: 'dish',
      servingLabel: '1 人份',
      servingAmount: 1,
      servingUnit: 'portion',
      nutritionPer100: {
        caloriesKcal: round(calories),
        sugarG: null,
        fatG: round(fat),
        proteinG: round(protein)
      },
      ingredients: [],
      additives: [],
      keywords: [...new Set(keywords)].slice(0, 24),
      source: SOURCE,
      sourceType: 'scientific-data',
      sourceUrl: SOURCE_URL
    }
  })
}

const existing = JSON.parse(readFileSync(datasetPath, 'utf8'))
if (!Array.isArray(existing)) throw new Error('食物库必须是数组')
const kept = existing.filter((food) => food.sourceType !== 'scientific-data')
const ids = new Set(kept.map((food) => food.id))
const dishes = [
  ...readCuisine('Sichuan cuisines.xlsx', '川菜', 'sc', 0),
  ...readCuisine('Cantonese cuisines.xlsx', '粤菜', 'ct', 500)
]
for (const dish of dishes) {
  if (ids.has(dish.id)) throw new Error(`重复 id: ${dish.id}`)
  ids.add(dish.id)
}
const merged = [...kept, ...dishes]
writeFileSync(datasetPath, `${JSON.stringify(merged, null, 2)}\n`)
const named = dishes.filter((dish) => dish.aliases.length > 0).length
console.log(
  `导入完成：保留 ${kept.length} 项，新增 ${dishes.length} 道菜（中文名 ${named} 道，英文原名 ${dishes.length - named} 道），共 ${merged.length} 项。`
)