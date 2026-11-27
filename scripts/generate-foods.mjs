import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const datasetPath = process.argv[2]
if (!datasetPath) {
  console.error('用法: node scripts/generate-foods.mjs <FoodData_Central_sr_legacy_food_json_2018-04.json>')
  process.exit(1)
}

const data = JSON.parse(readFileSync(datasetPath, 'utf8'))
const byId = new Map(data.SRLegacyFoods.map((food) => [food.fdcId, food]))

const entries = [
  ['cola', '可乐', ['汽水', '肥宅快乐水'], 'drink', '1 罐 330 ml', 330, 'ml', 174852],
  ['diet-cola', '无糖可乐', ['零度可乐', '无糖汽水'], 'drink', '1 罐 330 ml', 330, 'ml', 171876],
  ['orange-juice', '橙汁', ['鲜橙汁'], 'drink', '1 杯 250 ml', 250, 'ml', 169098],
  ['apple-juice', '苹果汁', ['果汁'], 'drink', '1 杯 250 ml', 250, 'ml', 173933],
  ['whole-milk', '全脂牛奶', ['纯牛奶', '牛奶'], 'drink', '1 盒 250 ml', 250, 'ml', 171265],
  ['skim-milk', '脱脂牛奶', ['低脂牛奶', '脱脂奶'], 'drink', '1 盒 250 ml', 250, 'ml', 171269],
  ['soy-milk', '豆浆', ['豆奶', '原味豆浆'], 'drink', '1 杯 250 ml', 250, 'ml', 172446],
  ['coconut-water', '椰子水', ['椰青水', '椰水'], 'drink', '1 个约 300 ml', 300, 'ml', 170174],
  ['green-tea', '绿茶', ['茶水', '清茶'], 'drink', '1 杯 500 ml', 500, 'ml', 171917],
  ['black-tea', '红茶', ['茶水', '热红茶'], 'drink', '1 杯 500 ml', 500, 'ml', 173227],
  ['coffee', '黑咖啡', ['美式咖啡', '咖啡'], 'drink', '1 杯 240 ml', 240, 'ml', 171890],
  ['drinking-water', '饮用水', ['水', '白水', '矿泉水'], 'drink', '1 瓶 500 ml', 500, 'ml', 173647],
  ['steamed-rice', '白米饭', ['米饭', '白饭', '大米饭'], 'staple', '1 碗 200 g', 200, 'g', 169712],
  ['brown-rice', '糙米饭', ['糙米', '杂粮饭'], 'staple', '1 碗 200 g', 200, 'g', 169704],
  ['fried-rice', '炒饭（无肉）', ['素炒饭', '蛋炒饭'], 'staple', '1 盘 250 g', 250, 'g', 167668],
  ['egg-noodles', '鸡蛋面（煮）', ['面条', '挂面', '煮面'], 'staple', '1 碗 200 g', 200, 'g', 168919],
  ['rice-noodles', '米粉（煮）', ['米线', '河粉'], 'staple', '1 碗 200 g', 200, 'g', 168914],
  ['oats-dry', '燕麦片（干）', ['燕麦', '即食燕麦'], 'staple', '1 份 40 g', 40, 'g', 173904],
  ['baked-sweet-potato', '烤红薯', ['红薯', '地瓜', '番薯'], 'staple', '1 个 150 g', 150, 'g', 168483],
  ['boiled-corn', '煮玉米', ['玉米', '甜玉米'], 'staple', '1 根 150 g', 150, 'g', 169999],
  ['baked-potato', '烤土豆', ['土豆', '马铃薯'], 'staple', '1 个 150 g', 150, 'g', 170093],
  ['whole-wheat-bread', '全麦面包', ['吐司', '面包'], 'staple', '2 片 60 g', 60, 'g', 172688],
  ['instant-noodles', '方便面（干面块）', ['泡面', '公仔面'], 'staple', '1 包 100 g', 100, 'g', 171177],
  ['kung-pao-chicken', '宫保鸡丁', ['宫爆鸡丁'], 'dish', '1 份 200 g', 200, 'g', 167676],
  ['general-tso-chicken', '左宗棠鸡', ['左宗棠鸡块'], 'dish', '1 份 200 g', 200, 'g', 167675],
  ['sweet-sour-chicken', '甜酸鸡', ['糖醋鸡', '咕噜鸡'], 'dish', '1 份 200 g', 200, 'g', 168081],
  ['sweet-sour-pork', '甜酸猪肉', ['糖醋里脊', '咕噜肉'], 'dish', '1 份 200 g', 200, 'g', 168082],
  ['sesame-chicken', '芝麻鸡', ['芝麻鸡块'], 'dish', '1 份 200 g', 200, 'g', 168087],
  ['orange-chicken', '陈皮鸡', ['橙汁鸡', '香橙鸡'], 'dish', '1 份 200 g', 200, 'g', 167679],
  ['beef-broccoli', '西兰花炒牛肉', ['牛肉西兰花', '芥蓝牛肉'], 'dish', '1 份 200 g', 200, 'g', 168072],
  ['shrimp-vegetables', '虾仁炒蔬菜', ['虾仁时蔬'], 'dish', '1 份 200 g', 200, 'g', 168080],
  ['chicken-vegetables', '鸡肉炒蔬菜', ['鸡肉时蔬'], 'dish', '1 份 200 g', 200, 'g', 167678],
  ['chicken-chow-mein', '鸡肉炒面', ['鸡丝炒面'], 'dish', '1 盘 250 g', 250, 'g', 168083],
  ['vegetable-chow-mein', '素炒面', ['蔬菜炒面'], 'dish', '1 盘 250 g', 250, 'g', 168084],
  ['wonton-soup', '馄饨汤', ['云吞汤', '抄手汤'], 'dish', '1 碗 300 g', 300, 'g', 171821],
  ['egg-drop-soup', '蛋花汤', ['鸡蛋汤'], 'dish', '1 碗 300 g', 300, 'g', 174807],
  ['hot-sour-soup', '酸辣汤', ['酸辣羹'], 'dish', '1 碗 300 g', 300, 'g', 174808],
  ['spring-roll', '素春卷', ['春卷', '炸春卷'], 'dish', '1 份 100 g', 100, 'g', 172105],
  ['frozen-potsticker', '冷冻猪肉锅贴（未熟）', ['锅贴', '煎饺', '猪肉饺子'], 'dish', '1 份 100 g', 100, 'g', 169773],
  ['boiled-egg', '水煮蛋', ['鸡蛋', '白煮蛋'], 'dish', '1 个 50 g', 50, 'g', 173424],
  ['chicken-breast', '鸡胸肉（熟）', ['鸡胸', '鸡胸肉'], 'dish', '1 份 100 g', 100, 'g', 171477],
  ['chicken-thigh', '鸡腿肉（熟）', ['鸡腿', '去骨鸡腿'], 'dish', '1 份 100 g', 100, 'g', 172388],
  ['pork-tenderloin', '猪里脊（熟）', ['里脊肉', '瘦猪肉'], 'dish', '1 份 100 g', 100, 'g', 168250],
  ['beef-sirloin', '牛排（瘦，熟）', ['牛肉', '西冷牛排'], 'dish', '1 份 100 g', 100, 'g', 168635],
  ['salmon', '三文鱼（熟）', ['鲑鱼', '烤三文鱼'], 'dish', '1 份 100 g', 100, 'g', 175168],
  ['shrimp', '虾（熟）', ['大虾', '白灼虾'], 'dish', '1 份 100 g', 100, 'g', 175180],
  ['firm-tofu', '北豆腐', ['老豆腐', '硬豆腐'], 'dish', '1 份 100 g', 100, 'g', 172448],
  ['soft-tofu', '嫩豆腐', ['南豆腐', '软豆腐'], 'dish', '1 份 100 g', 100, 'g', 172449],
  ['edamame', '毛豆（熟）', ['青豆', '毛豆'], 'dish', '1 份 100 g', 100, 'g', 169283],
  ['chickpeas', '鹰嘴豆（熟）', ['鸡豆', '雪莲子'], 'dish', '1 份 100 g', 100, 'g', 173757],
  ['banana', '香蕉', ['蕉'], 'fruit', '1 根 120 g', 120, 'g', 173944],
  ['apple', '苹果', ['红苹果', '青苹果'], 'fruit', '1 个 180 g', 180, 'g', 171688],
  ['orange', '橙子', ['橙', '甜橙'], 'fruit', '1 个 180 g', 180, 'g', 169097],
  ['broccoli', '西兰花（熟）', ['西蓝花', '绿花菜'], 'vegetable', '1 份 100 g', 100, 'g', 169967],
  ['tomato', '番茄', ['西红柿'], 'vegetable', '1 个 150 g', 150, 'g', 170457],
  ['cucumber', '黄瓜', ['青瓜'], 'vegetable', '1 根 150 g', 150, 'g', 168409],
  ['carrot', '胡萝卜', ['红萝卜'], 'vegetable', '1 份 100 g', 100, 'g', 170393],
  ['chinese-cabbage', '大白菜', ['白菜', '结球白菜'], 'vegetable', '1 份 150 g', 150, 'g', 169979],
  ['shiitake', '香菇（熟）', ['冬菇', '花菇'], 'vegetable', '1 份 100 g', 100, 'g', 168437],
  ['peanuts', '花生（干烤）', ['花生米', '烤花生'], 'snack', '1 小把 30 g', 30, 'g', 173806],
  ['almonds', '杏仁', ['巴旦木', '扁桃仁'], 'snack', '1 小把 30 g', 30, 'g', 170567],
  ['walnuts', '核桃', ['核桃仁'], 'snack', '1 小把 30 g', 30, 'g', 170187],
  ['dark-chocolate', '黑巧克力', ['黑巧', '70%巧克力'], 'snack', '2 块 20 g', 20, 'g', 170273],
  ['potato-chips', '薯片', ['薯条', '洋芋片'], 'snack', '1 小包 30 g', 30, 'g', 169677],
  ['popcorn', '爆米花（无油）', ['爆米花'], 'snack', '1 份 30 g', 30, 'g', 167959],
  ['vanilla-ice-cream', '香草冰淇淋', ['冰淇淋', '雪糕'], 'snack', '1 球 100 g', 100, 'g', 167575],
  ['saltine-crackers', '苏打饼干', ['梳打饼', '咸饼干'], 'snack', '1 份 30 g', 30, 'g', 172746]
]

const allowedCategories = new Set(['drink', 'dish', 'snack', 'staple', 'fruit', 'vegetable'])
const ids = new Set()

const output = entries.map(
  ([id, name, aliases, category, servingLabel, servingAmount, servingUnit, fdcId]) => {
    if (ids.has(id)) throw new Error(`duplicate id ${id}`)
    ids.add(id)
    if (!allowedCategories.has(category)) throw new Error(`invalid category ${id}`)
    const food = byId.get(fdcId)
    if (!food) throw new Error(`missing FDC ${fdcId} for ${id}`)
    const nutrient = (nutrientId) => {
      const item = food.foodNutrients.find((entry) => entry.nutrient.id === nutrientId)
      if (!item || typeof item.amount !== 'number') return null
      return Math.round(item.amount * 1000) / 1000
    }
    const isDrink = category === 'drink'
    const chineseRestaurant = food.description.startsWith('Restaurant, Chinese,')
    const source = [
      'USDA FoodData Central',
      chineseRestaurant ? '美式中餐馆菜品样本' : 'SR Legacy 2018-04',
      food.description,
      `FDC ${fdcId}`,
      isDrink ? '每100g原始值，按1g≈1ml换算' : null
    ]
      .filter(Boolean)
      .join(' · ')
    return {
      id,
      name,
      aliases,
      category,
      servingLabel,
      servingAmount,
      servingUnit,
      nutritionPer100: {
        caloriesKcal: nutrient(1008),
        sugarG: nutrient(2000),
        fatG: nutrient(1004),
        proteinG: nutrient(1003)
      },
      ingredients: [],
      additives: [],
      source,
      sourceType: 'usda',
      sourceUrl: `https://fdc.nal.usda.gov/fdc-app.html#/food-details/${fdcId}/nutrients`
    }
  }
)

const target = resolve('public/foods/cn-foods.v1.json')
writeFileSync(target, `${JSON.stringify(output, null, 2)}\n`, 'utf8')
const counts = {}
for (const food of output) counts[food.category] = (counts[food.category] ?? 0) + 1
console.log(`wrote ${output.length} entries to ${target}`)
console.log(counts)