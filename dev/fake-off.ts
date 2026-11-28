export type FakeOpenFoodFactsMode = 'normal' | 'rate_limited' | 'unavailable' | 'invalid_json'

const FIXTURES: Record<string, Record<string, unknown>> = {
  '6901234567892': {
    product_name: '测试可乐',
    brands: '清零实验室',
    nutriments: {
      'energy-kcal_100g': 42,
      sugars_100g: 10.6,
      fat_100g: 0,
      proteins_100g: 0
    },
    ingredients_text_zh: '水、果葡糖浆、白砂糖、二氧化碳、焦糖色、磷酸、食用香精'
  },
  '6900000000001': {
    product_name: '海盐苏打饼干',
    brands: '本地样例品牌',
    nutriments: {
      'energy-kcal_100g': 408,
      sugars_100g: 6.2,
      fat_100g: 12.5,
      proteins_100g: 8.1
    },
    ingredients_text_zh: '小麦粉、植物油、食用盐、碳酸氢钠、酵母'
  }
}

export interface FakeOpenFoodFacts {
  calls: string[]
  setMode(mode: FakeOpenFoodFactsMode): void
  fetchImpl: (input: string | URL | Request, init?: RequestInit) => Promise<Response>
}

export function createFakeOpenFoodFacts(): FakeOpenFoodFacts {
  const calls: string[] = []
  let mode: FakeOpenFoodFactsMode = 'normal'

  const fetchImpl = async (input: string | URL | Request, _init?: RequestInit) => {
    const url = new URL(String(input))
    calls.push(url.toString())
    if (mode === 'rate_limited') {
      return new Response('{}', { status: 429, headers: { 'content-type': 'application/json' } })
    }
    if (mode === 'unavailable') {
      throw new DOMException('fake upstream unavailable', 'AbortError')
    }
    if (mode === 'invalid_json') {
      return new Response('<html>not json</html>', {
        status: 200,
        headers: { 'content-type': 'text/html' }
      })
    }
    const match = url.pathname.match(/^\/api\/v2\/product\/(\d+)\.json$/)
    const product = match ? FIXTURES[match[1]] : undefined
    if (!match || !product) {
      return new Response(JSON.stringify({ status: 0, status_verbose: 'product not found' }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    }
    return new Response(JSON.stringify({ status: 1, product }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    })
  }

  return {
    calls,
    setMode(next) {
      mode = next
    },
    fetchImpl
  }
}