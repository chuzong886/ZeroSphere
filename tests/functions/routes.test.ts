// @vitest-environment node
import { describe, expect, it } from 'vitest'
// @ts-expect-error -- the deployed Function is plain JS without type declarations
import { application, contentHash } from '../../functions/routes.mjs'
import { createMemoryRuntime } from '../../dev/memory-runtime'
import { createFakeOpenFoodFacts } from '../../dev/fake-off'

function setup() {
  const runtime = createMemoryRuntime()
  const off = createFakeOpenFoodFacts()
  const handle = application({
    db: runtime.db,
    requireUser: runtime.requireUser,
    fetchImpl: off.fetchImpl,
    logger: { warn() {} }
  })

  async function call(
    path: string,
    options: {
      method?: string
      user?: string | null
      body?: unknown
      headers?: Record<string, string>
      raw?: string
    } = {}
  ) {
    const { method = 'GET', user = 'local-a', body, headers = {}, raw } = options
    const request = new Request(`http://127.0.0.1:8000${path}`, {
      method,
      headers: {
        ...(body !== undefined || raw !== undefined ? { 'content-type': 'application/json' } : {}),
        ...headers
      },
      ...(body !== undefined || raw !== undefined
        ? { body: raw ?? JSON.stringify(body) }
        : {})
    })
    const response = await handle({
      request,
      user: user === null ? null : { id: user, name: `用户 ${user}` },
      requestId: 'test-request-id'
    })
    const json = await response.json()
    return { status: response.status, json }
  }

  return { runtime, off, call }
}

const OPERATION_ID_A = '11111111-1111-4111-8111-111111111111'
const OPERATION_ID_B = '22222222-2222-4222-8222-222222222222'
const OPERATION_ID_C = '33333333-3333-4333-8333-333333333333'
const OPERATION_ID_D = '44444444-4444-4444-8444-444444444444'

function intakePayload(date = '2026-11-20', foodName = '测试食物') {
  return {
    localDate: date,
    type: 'intake',
    occurredAt: `${date}T10:00:00.000Z`,
    payload: {
      foodName,
      amount: 100,
      unit: 'g',
      servingLabel: '100 g',
      caloriesKcal: 100,
      sugarG: 5,
      fatG: 2,
      proteinG: 3,
      ingredients: ['水'],
      additives: [],
      source: 'manual',
      sourceLabel: '手动录入',
      visualGroups: [{ kind: 'sugar', label: '方糖', detail: '5 g 糖', count: 1, gramsEach: 5 }]
    }
  }
}

function eventOperation(operationId: string, entityId: string, payload: unknown, updatedAt = '2026-11-20T10:00:00.000Z') {
  return { operationId, kind: 'event', entityId, updatedAt, contentHash: contentHash(payload), payload }
}

function profileOperation(operationId: string, updatedAt: string, extra: Record<string, unknown> = {}) {
  const payload = { sex: 'male', age: 20, heightCm: 175, weightKg: 65, ...extra }
  return { operationId, kind: 'profile', entityId: 'self', updatedAt, contentHash: contentHash(payload), payload }
}

function snapshotOperation(operationId: string, date: string, extra: Record<string, unknown> = {}) {
  const payload = {
    localDate: date,
    seed: `seed-${date}`,
    archivedAt: `${date}T23:59:59.000Z`,
    payload: { baseSummary: { date }, baseEventIds: [] },
    ...extra
  }
  return { operationId, kind: 'snapshot', entityId: date, updatedAt: `${date}T23:59:59.000Z`, contentHash: contentHash(payload), payload }
}

describe('function routing and envelopes', () => {
  it('serves health through logical and physical function paths', async () => {
    const { call } = setup()
    const logical = await call('/functions/v1/app/api/health')
    const physical = await call(`/app-d${'a'.repeat(32)}/api/health`)
    const prefixed = await call(`/functions/v1/app-d${'b'.repeat(32)}/api/health`)
    for (const result of [logical, physical, prefixed]) {
      expect(result.status).toBe(200)
      expect(result.json.ok).toBe(true)
      expect(result.json.data.version).toBe('1.0.0')
      expect(result.json.data.database).toBe('ok')
    }
  })

  it('rejects unknown paths and wrong methods', async () => {
    const { call } = setup()
    expect((await call('/api/nope')).status).toBe(404)
    expect((await call('/api/health', { method: 'POST', body: {} })).status).toBe(405)
    expect((await call('/api/sync/apply')).status).toBe(405)
    const missing = await call('/api/nope')
    expect(missing.json.error.code).toBe('not_found')
    expect(missing.json.error.requestId).toBe('test-request-id')
  })

  it('requires login for private routes and returns the trusted identity', async () => {
    const { call } = setup()
    const anonymous = await call('/api/me', { user: null })
    expect(anonymous.status).toBe(401)
    expect(anonymous.json.error.code).toBe('login_required')
    const me = await call('/api/me')
    expect(me.status).toBe(200)
    expect(me.json.data).toEqual({ id: 'local-a', name: '用户 local-a', picture: null })
  })
})

describe('sync apply and pull', () => {
  it('writes owner-scoped events and keeps users isolated', async () => {
    const { call } = setup()
    const payload = intakePayload()
    const applied = await call('/api/sync/apply', {
      method: 'POST',
      body: { operations: [eventOperation(OPERATION_ID_A, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', payload)] }
    })
    expect(applied.status).toBe(200)
    expect(applied.json.data.results[0]).toMatchObject({ status: 'applied' })

    const mine = await call('/api/sync/pull')
    expect(mine.json.data.events).toHaveLength(1)
    expect(mine.json.data.events[0].eventType).toBe('intake')

    const other = await call('/api/sync/pull', { user: 'local-b' })
    expect(other.status).toBe(200)
    expect(other.json.data.events).toHaveLength(0)
    expect(other.json.data.range).toBeNull()
  })

  it('treats identical content as idempotent and changed content as a conflict', async () => {
    const { call } = setup()
    const entityId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const payload = intakePayload()
    await call('/api/sync/apply', { method: 'POST', body: { operations: [eventOperation(OPERATION_ID_A, entityId, payload)] } })
    const retry = await call('/api/sync/apply', {
      method: 'POST',
      body: { operations: [eventOperation(OPERATION_ID_A, entityId, payload)] }
    })
    expect(retry.json.data.results[0].status).toBe('already_applied')

    const changed = intakePayload('2026-11-20', '另一个食物')
    const conflict = await call('/api/sync/apply', {
      method: 'POST',
      body: { operations: [eventOperation(OPERATION_ID_B, entityId, changed)] }
    })
    expect(conflict.json.data.results[0].status).toBe('conflict')
  })

  it('rejects stale profile writes and detects profile conflicts', async () => {
    const { call } = setup()
    const newer = profileOperation(OPERATION_ID_A, '2026-11-20T12:00:00.000Z')
    expect((await call('/api/sync/apply', { method: 'POST', body: { operations: [newer] } })).json.data.results[0].status).toBe('applied')
    const older = profileOperation(OPERATION_ID_B, '2026-11-20T11:00:00.000Z', { weightKg: 64 })
    expect((await call('/api/sync/apply', { method: 'POST', body: { operations: [older] } })).json.data.results[0]).toMatchObject({
      status: 'rejected',
      code: 'stale_write'
    })
    expect((await call('/api/sync/apply', { method: 'POST', body: { operations: [newer] } })).json.data.results[0].status).toBe('already_applied')
    const sameTimeDifferent = profileOperation(OPERATION_ID_C, '2026-11-20T12:00:00.000Z', { weightKg: 70 })
    expect((await call('/api/sync/apply', { method: 'POST', body: { operations: [sameTimeDifferent] } })).json.data.results[0].status).toBe('conflict')
  })

  it('keeps snapshots immutable per date', async () => {
    const { call } = setup()
    const snapshot = snapshotOperation(OPERATION_ID_A, '2026-11-19')
    expect((await call('/api/sync/apply', { method: 'POST', body: { operations: [snapshot] } })).json.data.results[0].status).toBe('applied')
    expect((await call('/api/sync/apply', { method: 'POST', body: { operations: [snapshot] } })).json.data.results[0].status).toBe('already_applied')
    const changed = snapshotOperation(OPERATION_ID_B, '2026-11-19', {
      payload: { baseSummary: { date: '2026-11-19', waterMl: 999 }, baseEventIds: [] }
    })
    expect((await call('/api/sync/apply', { method: 'POST', body: { operations: [changed] } })).json.data.results[0].status).toBe('conflict')
    const pulled = await call('/api/sync/pull')
    expect(pulled.json.data.snapshots).toHaveLength(1)
  })

  it('pages through 14-day windows without dropping dates', async () => {
    const { call } = setup()
    const dates = Array.from({ length: 20 }, (_, index) => {
      const date = new Date(Date.UTC(2026, 9, 1 + index))
      return date.toISOString().slice(0, 10)
    })
    const operations = dates.map((date, index) =>
      eventOperation(
        `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
        `aaaaaaaa-aaaa-4aaa-8aaa-${String(index).padStart(12, '0')}`,
        intakePayload(date, `食物 ${index}`),
        `${date}T10:00:00.000Z`
      )
    )
    const applied = await call('/api/sync/apply', { method: 'POST', body: { operations } })
    expect(applied.status).toBe(200)
    expect(applied.json.data.results.every((result: { status: string }) => result.status === 'applied')).toBe(true)

    const first = await call('/api/sync/pull')
    expect(first.json.data.events).toHaveLength(14)
    expect(first.json.data.range).toEqual({ minDate: dates[0], maxDate: dates[19] })
    expect(typeof first.json.data.nextBefore).toBe('string')

    const second = await call(`/api/sync/pull?before=${first.json.data.nextBefore}`)
    expect(second.json.data.events).toHaveLength(6)
    expect(second.json.data.nextBefore).toBeNull()
    const seen = new Set([...first.json.data.events, ...second.json.data.events].map((event: { id: string }) => event.id))
    expect(seen.size).toBe(20)
  })

  it('validates batches, dates and content hashes per item', async () => {
    const { call } = setup()
    const tooMany = Array.from({ length: 51 }, () => eventOperation(OPERATION_ID_A, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', intakePayload()))
    expect((await call('/api/sync/apply', { method: 'POST', body: { operations: tooMany } })).status).toBe(400)

    const badDate = intakePayload('2026-02-30')
    const invalidDate = await call('/api/sync/apply', {
      method: 'POST',
      body: { operations: [eventOperation(OPERATION_ID_A, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', badDate)] }
    })
    expect(invalidDate.json.data.results[0]).toMatchObject({ status: 'rejected', code: 'invalid_input' })

    const operation = eventOperation(OPERATION_ID_A, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', intakePayload())
    operation.contentHash = '0000000000000000'
    const badHash = await call('/api/sync/apply', { method: 'POST', body: { operations: [operation] } })
    expect(badHash.json.data.results[0]).toMatchObject({ status: 'rejected', code: 'invalid_content_hash' })
  })
})

describe('barcode proxy and cache', () => {
  it('rejects malformed codes and reports misses', async () => {
    const { call, off } = setup()
    expect((await call('/api/food/barcode/123')).status).toBe(400)
    const miss = await call('/api/food/barcode/6909999999999')
    expect(miss.status).toBe(200)
    expect(miss.json.data.found).toBe(false)
    expect(off.calls).toHaveLength(1)
    await call('/api/food/barcode/6909999999999')
    expect(off.calls).toHaveLength(1)
  })

  it('maps a found product and serves a cached copy', async () => {
    const { call, off } = setup()
    const first = await call('/api/food/barcode/6901234567892')
    expect(first.json.data.found).toBe(true)
    expect(first.json.data.product).toMatchObject({
      barcode: '6901234567892',
      name: '测试可乐',
      brand: '清零实验室',
      cached: false,
      license: 'ODbL 1.0 / DbCL 1.0'
    })
    expect(first.json.data.product.nutritionPer100).toEqual({
      caloriesKcal: 42,
      sugarG: 10.6,
      fatG: 0,
      proteinG: 0
    })
    const second = await call('/api/food/barcode/6901234567892')
    expect(second.json.data.product.cached).toBe(true)
    expect(off.calls).toHaveLength(1)
  })

  it('refetches after the cache expires', async () => {
    const { call, off, runtime } = setup()
    await call('/api/food/barcode/6901234567892')
    const row = runtime.tables.food_barcode_cache[0]
    row.expires_at = '2020-01-01T00:00:00.000Z'
    await call('/api/food/barcode/6901234567892')
    expect(off.calls).toHaveLength(2)
  })

  it('maps upstream failures to safe codes', async () => {
    const { call, off } = setup()
    off.setMode('rate_limited')
    const limited = await call('/api/food/barcode/6901234567892')
    expect(limited.status).toBe(429)
    expect(limited.json.error.code).toBe('upstream_rate_limited')

    off.setMode('unavailable')
    const unavailable = await call('/api/food/barcode/6901234567892')
    expect(unavailable.status).toBe(503)
    expect(unavailable.json.error.code).toBe('upstream_unavailable')

    off.setMode('invalid_json')
    const invalid = await call('/api/food/barcode/6901234567892')
    expect(invalid.status).toBe(502)
    expect(invalid.json.error.code).toBe('upstream_invalid')
  })
})

describe('account deletion', () => {
  it('requires explicit confirmation and deletes only the current owner data', async () => {
    const { call, runtime } = setup()
    await call('/api/sync/apply', {
      method: 'POST',
      body: {
        operations: [
          profileOperation(OPERATION_ID_A, '2026-11-20T12:00:00.000Z'),
          eventOperation(OPERATION_ID_B, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', intakePayload()),
          snapshotOperation(OPERATION_ID_C, '2026-11-19')
        ]
      }
    })
    await call('/api/sync/apply', {
      method: 'POST',
      user: 'local-b',
      body: { operations: [eventOperation(OPERATION_ID_D, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', intakePayload('2026-11-18'))] }
    })
    await call('/api/food/barcode/6901234567892')

    const wrong = await call('/api/account/delete-data', { method: 'POST', body: { confirm: 'delete' } })
    expect(wrong.status).toBe(400)
    expect(wrong.json.error.code).toBe('confirmation_required')

    const deleted = await call('/api/account/delete-data', { method: 'POST', body: { confirm: 'DELETE_MY_DATA' } })
    expect(deleted.json.data).toEqual({ deleted: true, partial: false, completed: ['profiles', 'events', 'snapshots'] })

    const mine = await call('/api/sync/pull')
    expect(mine.json.data.events).toHaveLength(0)
    expect(mine.json.data.profile).toBeNull()
    expect(mine.json.data.range).toBeNull()

    const other = await call('/api/sync/pull', { user: 'local-b' })
    expect(other.json.data.events).toHaveLength(1)
    expect(runtime.tables.food_barcode_cache).toHaveLength(1)
  })
})