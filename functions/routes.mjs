const APP_VERSION = '1.0.0'
const MAX_BODY_BYTES = 256 * 1024
const MAX_OPERATIONS = 50
const MAX_OP_BYTES = 100 * 1024
const PULL_WINDOW_DAYS = 14
const PULL_EVENT_LIMIT = 2000
const PULL_SNAPSHOT_LIMIT = 400
const BARCODE_CACHE_FOUND_MS = 7 * 24 * 60 * 60 * 1000
const BARCODE_CACHE_MISS_MS = 60 * 60 * 1000
const OFF_ENDPOINT = 'https://world.openfoodfacts.org/api/v2/product/'
const OFF_FIELDS = [
  'product_name',
  'product_name_zh',
  'generic_name',
  'generic_name_zh',
  'brands',
  'nutriments',
  'ingredients_text',
  'ingredients_text_zh'
].join(',')
const OFF_LICENSE = 'ODbL 1.0 / DbCL 1.0'
const EVENT_TYPES = new Set(['intake', 'water', 'exercise', 'correction'])
const EXERCISE_TYPES = new Set(['seated-raise', 'squat', 'jumping-jack'])
const VISUAL_KINDS = new Set(['sugar', 'fat', 'protein', 'additive'])
const FOOD_SOURCES = new Set(['open-food-facts', 'local', 'manual', 'correction'])
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const HASH_RE = /^[0-9a-f]{16}$/
const FUNCTION_PREFIX_RE = /^\/(?:functions\/v1\/)?app(?:-d[0-9a-f]{32})?(?=\/|$)/

const ERROR_MESSAGES = {
  login_required: '需要先登录 Qoder 账号',
  forbidden: '当前账号没有访问权限',
  invalid_input: '请求内容不完整或格式不正确',
  invalid_barcode: '请输入 8–14 位数字条码',
  barcode_not_found: '没有找到该条码',
  stale_write: '本地档案比云端旧，已拒绝覆盖',
  confirmation_required: '需要显式确认后才能删除',
  upstream_rate_limited: '条码服务请求过于频繁，请稍后重试',
  upstream_unavailable: '条码服务暂时不可用，请稍后重试',
  upstream_invalid: '条码服务返回了无法识别的数据',
  database_unavailable: '云端数据暂时不可用，请稍后重试',
  not_found: '请求的接口不存在',
  method_not_allowed: '请求方法不被允许',
  payload_too_large: '请求内容过大',
  invalid_content_hash: '内容校验失败，请重新提交',
  internal_error: '服务暂时不可用，请稍后重试'
}

export class AppError extends Error {
  constructor(code, status, message) {
    super(message ?? ERROR_MESSAGES[code] ?? ERROR_MESSAGES.internal_error)
    this.name = 'AppError'
    this.code = code
    this.status = status
  }
}

function fail(code, status) {
  throw new AppError(code, status)
}

function safeCode(value) {
  return typeof value === 'string' && /^[a-z_]{2,40}$/.test(value) ? value : null
}

function classify(error) {
  if (error instanceof AppError) return { status: error.status, code: error.code }
  const status = Number.isInteger(error?.status) ? error.status : 500
  const known = safeCode(error?.code)
  if (known) return { status, code: known }
  if (status === 401) return { status, code: 'login_required' }
  if (status === 403) return { status, code: 'forbidden' }
  if (status === 404) return { status, code: 'not_found' }
  if (status === 405) return { status, code: 'method_not_allowed' }
  if (status === 413) return { status, code: 'payload_too_large' }
  if (status === 429) return { status, code: 'upstream_rate_limited' }
  if (status === 502 || status === 504) return { status, code: 'upstream_invalid' }
  if (status >= 500) return { status: 500, code: 'internal_error' }
  return { status: 400, code: 'invalid_input' }
}

export function errorResponse(error, requestId) {
  const { status, code } = classify(error)
  return Response.json(
    {
      ok: false,
      error: {
        code,
        message: ERROR_MESSAGES[code] ?? ERROR_MESSAGES.internal_error,
        requestId
      }
    },
    { status }
  )
}

function ok(data, status = 200) {
  return Response.json({ ok: true, data }, { status })
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value)
}

function isLocalDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  )
}

function addDays(value, delta) {
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + delta))
  return date.toISOString().slice(0, 10)
}

function isTimestamp(value) {
  if (typeof value !== 'string' || value.length < 10 || value.length > 40) return false
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) && parsed > Date.UTC(2000, 0, 1) && parsed < Date.UTC(2100, 0, 1)
}

function stableStringify(value) {
  if (value === undefined) return 'null'
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const record = value
  return `{${Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(',')}}`
}

export function contentHash(value) {
  const input = stableStringify(value)
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`
}

function bytesOf(value) {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length
  } catch {
    return Number.POSITIVE_INFINITY
  }
}

async function readJson(request, limit = MAX_BODY_BYTES) {
  const type = (request.headers.get('content-type') ?? '').toLowerCase()
  if (!type.startsWith('application/json')) fail('invalid_input', 400)
  if (!request.body) fail('invalid_input', 400)
  const reader = request.body.getReader()
  const chunks = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        await reader.cancel().catch(() => {})
        fail('payload_too_large', 413)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  if (size === 0) fail('invalid_input', 400)
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    fail('invalid_input', 400)
  }
}

function boundedText(value, max) {
  return typeof value === 'string' && value.length > 0 && value.length <= max
}

function optionalText(value, max) {
  return value === undefined || (typeof value === 'string' && value.length <= max)
}

function finiteNumber(value, min, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

function integer(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max
}

function nullableNumber(value, min, max) {
  return value === null || finiteNumber(value, min, max)
}

function stringList(value, maxItems, maxLength) {
  return (
    Array.isArray(value) &&
    value.length <= maxItems &&
    value.every((item) => typeof item === 'string' && item.length <= maxLength)
  )
}

function nutrients(value) {
  if (!isPlainObject(value)) return false
  return ['caloriesKcal', 'sugarG', 'fatG', 'proteinG'].every((key) =>
    nullableNumber(value[key], 0, 100000)
  )
}

function visualGroups(value) {
  if (!Array.isArray(value) || value.length > 40) return false
  return value.every(
    (group) =>
      isPlainObject(group) &&
      VISUAL_KINDS.has(group.kind) &&
      boundedText(group.label, 60) &&
      boundedText(group.detail, 160) &&
      integer(group.count, 0, 80) &&
      finiteNumber(group.gramsEach, 0, 1000)
  )
}

function validEventPayload(type, payload) {
  if (!isPlainObject(payload)) return false
  if (type === 'intake') {
    return (
      boundedText(payload.foodName, 120) &&
      finiteNumber(payload.amount, 0.0001, 100000) &&
      ['g', 'ml', 'serving', 'portion'].includes(payload.unit) &&
      boundedText(payload.servingLabel, 80) &&
      nutrients(payload) &&
      stringList(payload.ingredients, 60, 160) &&
      stringList(payload.additives, 20, 80) &&
      FOOD_SOURCES.has(payload.source) &&
      boundedText(payload.sourceLabel, 160) &&
      optionalText(payload.sourceUrl, 500) &&
      visualGroups(payload.visualGroups)
    )
  }
  if (type === 'water') {
    return (
      integer(payload.deltaMl, -10000, 10000) &&
      payload.deltaMl !== 0 &&
      optionalText(payload.note, 200)
    )
  }
  if (type === 'exercise') {
    return (
      EXERCISE_TYPES.has(payload.exerciseType) &&
      integer(payload.cameraReps, 0, 100000) &&
      integer(payload.auxiliaryReps, 0, 100000) &&
      finiteNumber(payload.durationSec, 0, 86400) &&
      finiteNumber(payload.met, 0, 30) &&
      nullableNumber(payload.weightKg, 0, 400) &&
      nullableNumber(payload.estimatedKcal, 0, 100000) &&
      stringList(payload.burnedComponentIds, 200, 120)
    )
  }
  if (type === 'correction') {
    return (
      boundedText(payload.note, 240) &&
      (payload.nutrient === null || nutrients(payload.nutrient)) &&
      finiteNumber(payload.waterMl, 0, 10000) &&
      visualGroups(payload.visualGroups)
    )
  }
  return false
}

function validateProfilePayload(payload) {
  return (
    isPlainObject(payload) &&
    (payload.sex === 'male' || payload.sex === 'female') &&
    integer(payload.age, 13, 99) &&
    finiteNumber(payload.heightCm, 120, 230) &&
    finiteNumber(payload.weightKg, 30, 250)
  )
}

function validateEventWrapper(payload, entityId) {
  if (!isPlainObject(payload)) return null
  if (!isLocalDate(payload.localDate)) return null
  if (!EVENT_TYPES.has(payload.type)) return null
  if (!isTimestamp(payload.occurredAt)) return null
  if (!validEventPayload(payload.type, payload.payload)) return null
  if (!isUuid(entityId)) return null
  return {
    id: entityId,
    localDate: payload.localDate,
    eventType: payload.type,
    occurredAt: payload.occurredAt
  }
}

function validateSnapshotPayload(payload, entityId) {
  if (!isPlainObject(payload)) return null
  if (!isLocalDate(payload.localDate) || payload.localDate !== entityId) return null
  if (!boundedText(payload.seed, 100)) return null
  if (!isTimestamp(payload.archivedAt)) return null
  if (!isPlainObject(payload.payload)) return null
  if (!isPlainObject(payload.payload.baseSummary)) return null
  if (!stringList(payload.payload.baseEventIds, 2000, 64)) return null
  return {
    localDate: payload.localDate,
    seed: payload.seed,
    archivedAt: payload.archivedAt,
    inner: payload.payload
  }
}

function normalizeBarcode(value) {
  return typeof value === 'string' && /^\d{8,14}$/.test(value) ? value : null
}

function splitIngredients(value) {
  if (typeof value !== 'string') return []
  return value
    .split(/[,，、;；\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 60)
    .map((item) => item.slice(0, 160))
}

function offNumber(nutriments, key) {
  const raw = nutriments?.[key]
  const value = typeof raw === 'string' ? Number(raw) : raw
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100000) {
    return null
  }
  return Math.round(value * 10) / 10
}

function mapOpenFoodFacts(code, product) {
  const name =
    product.product_name_zh ||
    product.product_name ||
    product.generic_name_zh ||
    product.generic_name ||
    ''
  if (!name.trim()) return null
  const brand = typeof product.brands === 'string' ? product.brands.split(',')[0].trim() : ''
  const nutriments = isPlainObject(product.nutriments) ? product.nutriments : {}
  const ingredientsText = product.ingredients_text_zh || product.ingredients_text || ''
  return {
    barcode: code,
    name: String(name).trim().slice(0, 160),
    brand: brand.slice(0, 120),
    nutritionPer100: {
      caloriesKcal: offNumber(nutriments, 'energy-kcal_100g'),
      sugarG: offNumber(nutriments, 'sugars_100g'),
      fatG: offNumber(nutriments, 'fat_100g'),
      proteinG: offNumber(nutriments, 'proteins_100g')
    },
    ingredients: splitIngredients(ingredientsText),
    additives: [],
    sourceUrl: `https://world.openfoodfacts.org/product/${code}`,
    license: OFF_LICENSE
  }
}

async function readBounded(response, limit) {
  if (!response.body) fail('upstream_invalid', 502)
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        await reader.cancel().catch(() => {})
        fail('upstream_invalid', 502)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder('utf-8').decode(bytes)
}

async function fetchOpenFoodFacts(fetchImpl, code) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 6000)
  try {
    let response
    try {
      response = await fetchImpl(`${OFF_ENDPOINT}${code}.json?fields=${OFF_FIELDS}`, {
        method: 'GET',
        headers: {
          accept: 'application/json',
          'user-agent': 'ZeroSphere/1.0 (Qoder Sites)'
        },
        signal: controller.signal
      })
    } catch {
      fail('upstream_unavailable', 503)
    }
    if (response.status === 429) fail('upstream_rate_limited', 429)
    if (response.status >= 500) fail('upstream_unavailable', 503)
    if (response.status === 404) {
      await response.body?.cancel().catch(() => {})
      return null
    }
    if (!response.ok) fail('upstream_invalid', 502)
    let body
    try {
      body = JSON.parse(await readBounded(response, 512 * 1024))
    } catch (error) {
      if (error instanceof AppError) throw error
      fail('upstream_invalid', 502)
    }
    if (!isPlainObject(body)) fail('upstream_invalid', 502)
    if (body.status === 0 || !isPlainObject(body.product)) return null
    return mapOpenFoodFacts(code, body.product)
  } finally {
    clearTimeout(timer)
  }
}

function requestIdOf(ctx) {
  return typeof ctx?.requestId === 'string' && ctx.requestId.length > 0
    ? ctx.requestId
    : crypto.randomUUID()
}

function routeOf(ctx) {
  try {
    return new URL(ctx.request.url).pathname.replace(FUNCTION_PREFIX_RE, '') || '/'
  } catch {
    return '/'
  }
}

export function application({ db, requireUser, fetchImpl = globalThis.fetch, now = () => new Date(), logger = console } = {}) {
  if (!db) throw new Error('db_required')
  if (typeof requireUser !== 'function') throw new Error('require_user_required')

  function expect(result) {
    if (result?.error) {
      throw new AppError('database_unavailable', 503, ERROR_MESSAGES.database_unavailable)
    }
    return result?.data ?? []
  }

  async function readProfile(ownerId) {
    return (
      expect(
        await db
          .from('profiles')
          .select('owner_id,payload,payload_hash,updated_at,last_operation_id')
          .eq('owner_id', ownerId)
          .limit(1)
      )[0] ?? null
    )
  }

  async function readEvent(ownerId, id) {
    return (
      expect(
        await db
          .from('events')
          .select('owner_id,id,local_date,event_type,occurred_at,payload,payload_hash,updated_at')
          .eq('owner_id', ownerId)
          .eq('id', id)
          .limit(1)
      )[0] ?? null
    )
  }

  async function readSnapshot(ownerId, date) {
    return (
      expect(
        await db
          .from('snapshots')
          .select('owner_id,local_date,seed,archived_at,payload,payload_hash,updated_at')
          .eq('owner_id', ownerId)
          .eq('local_date', date)
          .limit(1)
      )[0] ?? null
    )
  }

  function compareExisting(existing, hash) {
    return existing.payload_hash === hash ? 'already_applied' : 'conflict'
  }

  async function applyProfile(ownerId, operationId, updatedAt, hash, payload) {
    const existing = await readProfile(ownerId)
    if (!existing) {
      const inserted = await db
        .from('profiles')
        .insert({
          owner_id: ownerId,
          payload,
          payload_hash: hash,
          updated_at: updatedAt,
          last_operation_id: operationId
        })
        .select('owner_id')
      if (!inserted.error && inserted.data?.length) return { status: 'applied' }
      const raced = await readProfile(ownerId)
      if (!raced) fail('database_unavailable', 503)
      return { status: compareExisting(raced, hash) }
    }
    if (existing.last_operation_id === operationId && existing.payload_hash === hash) {
      return { status: 'already_applied' }
    }
    const existingTime = Date.parse(existing.updated_at)
    const incomingTime = Date.parse(updatedAt)
    if (!Number.isFinite(existingTime) || !Number.isFinite(incomingTime)) {
      return { status: 'rejected', code: 'invalid_input' }
    }
    if (incomingTime < existingTime) return { status: 'rejected', code: 'stale_write' }
    if (incomingTime === existingTime) return { status: compareExisting(existing, hash) }
    const updated = await db
      .from('profiles')
      .update({ payload, payload_hash: hash, updated_at: updatedAt, last_operation_id: operationId })
      .eq('owner_id', ownerId)
      .eq('updated_at', existing.updated_at)
      .select('owner_id')
    if (!updated.error && updated.data?.length) return { status: 'applied' }
    const raced = await readProfile(ownerId)
    if (!raced) fail('database_unavailable', 503)
    if (Date.parse(raced.updated_at) >= incomingTime) {
      return { status: compareExisting(raced, hash) }
    }
    return { status: 'rejected', code: 'stale_write' }
  }

  async function applyEvent(ownerId, operationId, updatedAt, hash, payload, entityId) {
    const event = validateEventWrapper(payload, entityId)
    if (!event) return { status: 'rejected', code: 'invalid_input' }
    if (bytesOf(payload) > MAX_OP_BYTES) return { status: 'rejected', code: 'payload_too_large' }
    const existing = await readEvent(ownerId, entityId)
    if (existing) return { status: compareExisting(existing, hash) }
    const inserted = await db
      .from('events')
      .insert({
        owner_id: ownerId,
        id: entityId,
        local_date: event.localDate,
        event_type: event.eventType,
        occurred_at: event.occurredAt,
        payload: payload.payload,
        payload_hash: hash,
        updated_at: updatedAt
      })
      .select('id')
    if (!inserted.error && inserted.data?.length) return { status: 'applied' }
    const raced = await readEvent(ownerId, entityId)
    if (!raced) fail('database_unavailable', 503)
    return { status: compareExisting(raced, hash) }
  }

  async function applySnapshot(ownerId, operationId, updatedAt, hash, payload, entityId) {
    const snapshot = validateSnapshotPayload(payload, entityId)
    if (!snapshot) return { status: 'rejected', code: 'invalid_input' }
    if (bytesOf(payload) > MAX_OP_BYTES) return { status: 'rejected', code: 'payload_too_large' }
    const existing = await readSnapshot(ownerId, entityId)
    if (existing) return { status: compareExisting(existing, hash) }
    const inserted = await db
      .from('snapshots')
      .insert({
        owner_id: ownerId,
        local_date: snapshot.localDate,
        seed: snapshot.seed,
        archived_at: snapshot.archivedAt,
        payload: snapshot.inner,
        payload_hash: hash,
        updated_at: updatedAt
      })
      .select('local_date')
    if (!inserted.error && inserted.data?.length) return { status: 'applied' }
    const raced = await readSnapshot(ownerId, entityId)
    if (!raced) fail('database_unavailable', 503)
    return { status: compareExisting(raced, hash) }
  }

  async function applyOperations(ownerId, operations) {
    if (!Array.isArray(operations) || operations.length === 0 || operations.length > MAX_OPERATIONS) {
      fail('invalid_input', 400)
    }
    const normalized = operations.map((operation) => {
      if (!isPlainObject(operation)) fail('invalid_input', 400)
      if (!isUuid(operation.operationId)) fail('invalid_input', 400)
      if (!['profile', 'event', 'snapshot'].includes(operation.kind)) fail('invalid_input', 400)
      if (!isTimestamp(operation.updatedAt)) fail('invalid_input', 400)
      if (!HASH_RE.test(operation.contentHash ?? '')) fail('invalid_input', 400)
      if (!isPlainObject(operation.payload)) fail('invalid_input', 400)
      return operation
    })
    const results = []
    for (const operation of normalized) {
      const hash = contentHash(operation.payload)
      let result
      if (hash !== operation.contentHash) {
        result = { status: 'rejected', code: 'invalid_content_hash' }
      } else if (operation.kind === 'profile') {
        if (operation.entityId !== 'self' || !validateProfilePayload(operation.payload)) {
          result = { status: 'rejected', code: 'invalid_input' }
        } else if (bytesOf(operation.payload) > MAX_OP_BYTES) {
          result = { status: 'rejected', code: 'payload_too_large' }
        } else {
          result = await applyProfile(
            ownerId,
            operation.operationId,
            operation.updatedAt,
            hash,
            operation.payload
          )
        }
      } else if (operation.kind === 'event') {
        result = await applyEvent(
          ownerId,
          operation.operationId,
          operation.updatedAt,
          hash,
          operation.payload,
          operation.entityId
        )
      } else if (operation.kind === 'snapshot') {
        result = await applySnapshot(
          ownerId,
          operation.operationId,
          operation.updatedAt,
          hash,
          operation.payload,
          operation.entityId
        )
      }
      results.push({ operationId: operation.operationId, ...result })
    }
    return { results }
  }

  async function pull(ownerId, before) {
    const [latestEvent, earliestEvent, latestSnapshot, earliestSnapshot] = await Promise.all([
      db.from('events').select('local_date').eq('owner_id', ownerId).order('local_date', { ascending: false }).limit(1),
      db.from('events').select('local_date').eq('owner_id', ownerId).order('local_date', { ascending: true }).limit(1),
      db.from('snapshots').select('local_date').eq('owner_id', ownerId).order('local_date', { ascending: false }).limit(1),
      db.from('snapshots').select('local_date').eq('owner_id', ownerId).order('local_date', { ascending: true }).limit(1)
    ])
    const dates = [
      expect(latestEvent)[0]?.local_date,
      expect(earliestEvent)[0]?.local_date,
      expect(latestSnapshot)[0]?.local_date,
      expect(earliestSnapshot)[0]?.local_date
    ].filter(isLocalDate)
    const profile = before ? null : await readProfile(ownerId)
    if (dates.length === 0) {
      return {
        profile: profile
          ? {
              payload: profile.payload,
              updatedAt: profile.updated_at,
              lastOperationId: profile.last_operation_id
            }
          : null,
        range: null,
        events: [],
        snapshots: [],
        nextBefore: null
      }
    }
    const maxDate = dates.reduce((a, b) => (a > b ? a : b))
    const minDate = dates.reduce((a, b) => (a < b ? a : b))
    const end = before ? addDays(before, -1) : maxDate
    const start = addDays(end, -(PULL_WINDOW_DAYS - 1))
    const [eventRows, snapshotRows] = await Promise.all([
      db
        .from('events')
        .select('id,local_date,event_type,occurred_at,payload')
        .eq('owner_id', ownerId)
        .gte('local_date', start)
        .lte('local_date', end)
        .limit(PULL_EVENT_LIMIT),
      db
        .from('snapshots')
        .select('local_date,seed,archived_at,payload')
        .eq('owner_id', ownerId)
        .gte('local_date', start)
        .lte('local_date', end)
        .limit(PULL_SNAPSHOT_LIMIT)
    ])
    const events = expect(eventRows)
      .map((row) => ({
        id: row.id,
        localDate: row.local_date,
        eventType: row.event_type,
        occurredAt: row.occurred_at,
        payload: row.payload
      }))
      .sort((a, b) => a.localDate.localeCompare(b.localDate) || a.occurredAt.localeCompare(b.occurredAt))
    const snapshots = expect(snapshotRows)
      .map((row) => ({
        localDate: row.local_date,
        seed: row.seed,
        archivedAt: row.archived_at,
        payload: row.payload
      }))
      .sort((a, b) => a.localDate.localeCompare(b.localDate))
    const nextBefore = minDate < start ? start : null
    return {
      profile: profile
        ? {
            payload: profile.payload,
            updatedAt: profile.updated_at,
            lastOperationId: profile.last_operation_id
          }
        : null,
      range: { minDate, maxDate },
      events,
      snapshots,
      nextBefore
    }
  }

  async function readBarcodeCache(code) {
    try {
      const rows = expect(
        await db
          .from('food_barcode_cache')
          .select('barcode,status,payload,fetched_at,expires_at')
          .eq('barcode', code)
          .limit(1)
      )
      return rows[0] ?? null
    } catch {
      return null
    }
  }

  async function writeBarcodeCache(code, status, payload, ttlMs, at) {
    const expiresAt = new Date(at.getTime() + ttlMs).toISOString()
    try {
      await db.from('food_barcode_cache').upsert(
        {
          barcode: code,
          status,
          payload,
          fetched_at: at.toISOString(),
          expires_at: expiresAt
        },
        { onConflict: 'barcode' }
      )
    } catch {
      return
    }
  }

  async function barcode(code) {
    const normalized = normalizeBarcode(code)
    if (!normalized) fail('invalid_barcode', 400)
    const at = now()
    const cached = await readBarcodeCache(normalized)
    if (cached && Date.parse(cached.expires_at) > at.getTime()) {
      if (cached.status === 'found' && isPlainObject(cached.payload)) {
        return { found: true, product: { ...cached.payload, cached: true } }
      }
      return { found: false }
    }
    const product = await fetchOpenFoodFacts(fetchImpl, normalized)
    if (!product) {
      await writeBarcodeCache(normalized, 'not_found', null, BARCODE_CACHE_MISS_MS, at)
      return { found: false }
    }
    await writeBarcodeCache(normalized, 'found', product, BARCODE_CACHE_FOUND_MS, at)
    return { found: true, product: { ...product, cached: false } }
  }

  async function deleteData(ownerId) {
    const completed = []
    for (const table of ['profiles', 'events', 'snapshots']) {
      const result = await db.from(table).delete().eq('owner_id', ownerId).select('owner_id')
      if (result.error) {
        return { deleted: false, partial: completed.length > 0, completed }
      }
      completed.push(table)
    }
    return { deleted: true, partial: false, completed }
  }

  async function health() {
    let database = 'ok'
    try {
      const result = await db.from('profiles').select('owner_id').limit(1)
      if (result.error) database = 'unavailable'
    } catch {
      database = 'unavailable'
    }
    return {
      status: database === 'ok' ? 'ok' : 'degraded',
      version: APP_VERSION,
      database,
      now: now().toISOString()
    }
  }

  async function route(ctx) {
    const request = ctx.request
    const method = request.method
    const path = routeOf(ctx)
    const url = new URL(request.url)

    if (path === '/api/health') {
      if (method !== 'GET') fail('method_not_allowed', 405)
      return ok(await health())
    }

    const barcodeMatch = path.match(/^\/api\/food\/barcode\/([^/]+)$/)
    if (barcodeMatch) {
      if (method !== 'GET') fail('method_not_allowed', 405)
      return ok(await barcode(barcodeMatch[1]))
    }

    if (path === '/api/me') {
      if (method !== 'GET') fail('method_not_allowed', 405)
      const user = requireUser(ctx)
      return ok({ id: user.id, name: user.name ?? '', picture: user.picture ?? null })
    }

    if (path === '/api/sync/pull') {
      if (method !== 'GET') fail('method_not_allowed', 405)
      const user = requireUser(ctx)
      const before = url.searchParams.get('before')
      if (before !== null && !isLocalDate(before)) fail('invalid_input', 400)
      return ok(await pull(user.id, before))
    }

    if (path === '/api/sync/apply') {
      if (method !== 'POST') fail('method_not_allowed', 405)
      const user = requireUser(ctx)
      const body = await readJson(request)
      return ok(await applyOperations(user.id, body?.operations))
    }

    if (path === '/api/account/delete-data') {
      if (method !== 'POST') fail('method_not_allowed', 405)
      const user = requireUser(ctx)
      const body = await readJson(request, 8192)
      if (body?.confirm !== 'DELETE_MY_DATA') fail('confirmation_required', 400)
      return ok(await deleteData(user.id))
    }

    fail('not_found', 404)
  }

  return async function handle(ctx) {
    const requestId = requestIdOf(ctx)
    try {
      return await route(ctx)
    } catch (error) {
      const { status, code } = classify(error)
      if (status >= 500 && logger && typeof logger.warn === 'function') {
        logger.warn(JSON.stringify({ requestId, code, route: routeOf(ctx) }))
      }
      const response = errorResponse(error, requestId)
      response.headers.set('x-request-id', requestId)
      return response
    }
  }
}