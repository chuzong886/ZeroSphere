import { describe, expect, it } from 'vitest'
import {
  createCorrectionEvent,
  createIntakeEvent,
  createWaterEvent,
  eventPayloadForCloud,
  profileOutboxPayload
} from './events'
import { calculateProfile } from './profile'

const now = new Date('2026-11-27T08:30:00.000Z')

describe('event creation', () => {
  it('creates water events with rounded amounts and stable timestamps', () => {
    const event = createWaterEvent('2026-11-27', 249.6, '一杯', { id: 'water-1', now })
    expect(event).toMatchObject({
      id: 'water-1',
      type: 'water',
      localDate: '2026-11-27',
      occurredAt: now.toISOString(),
      createdAt: now.toISOString(),
      source: 'local',
      payload: { deltaMl: 250, note: '一杯' }
    })
    expect(eventPayloadForCloud(event)).toEqual({
      localDate: '2026-11-27',
      type: 'water',
      occurredAt: now.toISOString(),
      payload: { deltaMl: 250, note: '一杯' }
    })
    expect(() => createWaterEvent('2026-11-27', 0, undefined, { now })).toThrow('invalid_water_amount')
    expect(() => createWaterEvent('2026-11-27', 10001, undefined, { now })).toThrow('invalid_water_amount')
  })

  it('validates intake names and derives visual groups', () => {
    const event = createIntakeEvent(
      '2026-11-27',
      {
        foodName: '  番茄炒蛋  ',
        amount: 250,
        unit: 'g',
        servingLabel: '1 盘',
        values: { caloriesKcal: 320, sugarG: 10, fatG: 18, proteinG: 12 },
        ingredients: ['鸡蛋', '番茄'],
        additives: ['磷酸'],
        source: 'manual',
        sourceLabel: '手动录入'
      },
      { id: 'intake-1', now }
    )
    expect(event.payload.foodName).toBe('番茄炒蛋')
    expect(event.payload.visualGroups).toEqual([
      { kind: 'sugar', label: '方糖', detail: '每块代表约 5 g 糖', count: 2, gramsEach: 5 },
      { kind: 'fat', label: '黄油块', detail: '每块代表约 5 g 脂肪', count: 3, gramsEach: 5 },
      { kind: 'protein', label: '蛋白球', detail: '每颗代表约 5 g 蛋白质', count: 2, gramsEach: 5 },
      { kind: 'additive', label: '磷酸', detail: '来自该食物可验证的配料表', count: 1, gramsEach: 0 }
    ])
    expect(() =>
      createIntakeEvent(
        '2026-11-27',
        {
          foodName: ' ',
          amount: 100,
          unit: 'g',
          servingLabel: '1 份',
          values: { caloriesKcal: null, sugarG: null, fatG: null, proteinG: null },
          ingredients: [],
          additives: [],
          source: 'manual',
          sourceLabel: '手动录入'
        },
        { now }
      )
    ).toThrow('food_name_required')
  })

  it('builds correction events with clamped water and additive groups', () => {
    const event = createCorrectionEvent(
      '2026-11-27',
      '补记一杯水并修正糖',
      { caloriesKcal: null, sugarG: 10, fatG: null, proteinG: null },
      250.4,
      ['磷酸'],
      { id: 'correction-1', now }
    )
    expect(event.payload.waterMl).toBe(250)
    expect(event.payload.note).toBe('补记一杯水并修正糖')
    expect(event.payload.visualGroups.map((group) => group.label)).toEqual(['方糖', '磷酸'])
    expect(event.type).toBe('correction')
  })
})

describe('cloud payloads', () => {
  it('sends the profile without device-specific fields', () => {
    const profile = calculateProfile(
      { sex: 'female', age: 20, heightCm: 163, weightKg: 52 },
      '2026-11-27T00:00:00.000Z'
    )
    const payload = profileOutboxPayload(profile)
    expect(payload).not.toHaveProperty('id')
    expect(payload).not.toHaveProperty('updatedAt')
    expect(payload).toMatchObject({ sex: 'female', age: 20, heightCm: 163, weightKg: 52 })
  })
})