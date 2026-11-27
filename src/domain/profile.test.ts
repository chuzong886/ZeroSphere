import { describe, expect, it } from 'vitest'
import { calculateProfile, ProfileValidationError, validateProfileInput, waterLevelRatio } from './profile'

describe('profile validation', () => {
  it('accepts the supported range and rejects impossible values', () => {
    expect(validateProfileInput({ sex: 'male', age: 21, heightCm: 175, weightKg: 65 })).toEqual({
      sex: 'male',
      age: 21,
      heightCm: 175,
      weightKg: 65
    })

    try {
      validateProfileInput({ sex: 'other' as never, age: 12, heightCm: 100, weightKg: 300 })
      throw new Error('expected validation error')
    } catch (error) {
      expect(error).toBeInstanceOf(ProfileValidationError)
      const fields = (error as ProfileValidationError).fields
      expect(fields.sex).toBeTruthy()
      expect(fields.age).toBeTruthy()
      expect(fields.heightCm).toBeTruthy()
      expect(fields.weightKg).toBeTruthy()
    }

    expect(() => validateProfileInput({ sex: 'female', age: 21.5, heightCm: 165, weightKg: 55 })).toThrow(
      ProfileValidationError
    )
  })
})

describe('profile calculation', () => {
  it('derives reversible energy, water and macro references', () => {
    const profile = calculateProfile(
      { sex: 'male', age: 21, heightCm: 175, weightKg: 65 },
      '2026-11-27T00:00:00.000Z'
    )
    expect(profile.id).toBe('self')
    expect(profile.bmrKcal).toBe(1644)
    expect(profile.dailyEnergyKcal).toBe(2302)
    expect(profile.waterGoalMl).toBe(2300)
    expect(profile.sugarRefG).toBe(60)
    expect(profile.fatRefG).toBe(75)
    expect(profile.updatedAt).toBe('2026-11-27T00:00:00.000Z')
  })

  it('clamps water goals and handles extremes', () => {
    expect(calculateProfile({ sex: 'female', age: 99, heightCm: 120, weightKg: 30 }).waterGoalMl).toBe(1500)
    expect(calculateProfile({ sex: 'male', age: 13, heightCm: 230, weightKg: 250 }).waterGoalMl).toBe(3500)
    expect(waterLevelRatio(1150, 2300)).toBe(0.5)
    expect(waterLevelRatio(3000, 2300)).toBe(1)
    expect(waterLevelRatio(-100, 2300)).toBe(0)
    expect(waterLevelRatio(100, 0)).toBe(0)
  })
})