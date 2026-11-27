import type { Profile, Sex } from './types'

export interface ProfileInput {
  sex: Sex
  age: number
  heightCm: number
  weightKg: number
}

export type ProfileField = keyof ProfileInput

export class ProfileValidationError extends Error {
  fields: Partial<Record<ProfileField, string>>

  constructor(fields: Partial<Record<ProfileField, string>>) {
    super('invalid_profile')
    this.name = 'ProfileValidationError'
    this.fields = fields
  }
}

export function validateProfileInput(input: Partial<ProfileInput>): ProfileInput {
  const fields: Partial<Record<ProfileField, string>> = {}
  if (input.sex !== 'male' && input.sex !== 'female') {
    fields.sex = '请选择生理性别，仅用于基础代谢估算'
  }
  if (!Number.isInteger(input.age) || (input.age ?? 0) < 13 || (input.age ?? 0) > 99) {
    fields.age = '年龄需为 13–99 岁的整数'
  }
  if (!Number.isFinite(input.heightCm) || (input.heightCm ?? 0) < 120 || (input.heightCm ?? 0) > 230) {
    fields.heightCm = '身高需在 120–230 cm 之间'
  }
  if (!Number.isFinite(input.weightKg) || (input.weightKg ?? 0) < 30 || (input.weightKg ?? 0) > 250) {
    fields.weightKg = '体重需在 30–250 kg 之间'
  }
  if (Object.keys(fields).length > 0) throw new ProfileValidationError(fields)
  return {
    sex: input.sex as Sex,
    age: input.age as number,
    heightCm: input.heightCm as number,
    weightKg: input.weightKg as number
  }
}

export function calculateProfile(input: ProfileInput, updatedAt = new Date().toISOString()): Profile {
  const valid = validateProfileInput(input)
  const sexOffset = valid.sex === 'male' ? 5 : -161
  const bmrKcal = Math.round(
    10 * valid.weightKg + 6.25 * valid.heightCm - 5 * valid.age + sexOffset
  )
  const dailyEnergyKcal = Math.round(bmrKcal * 1.4)
  const waterGoalMl = clamp(roundTo(valid.weightKg * 35, 50), 1500, 3500)
  const sugarRefG = roundTo((dailyEnergyKcal * 0.1) / 4, 5)
  const fatRefG = roundTo((dailyEnergyKcal * 0.3) / 9, 5)
  return {
    id: 'self',
    ...valid,
    bmrKcal,
    dailyEnergyKcal,
    waterGoalMl,
    sugarRefG,
    fatRefG,
    updatedAt
  }
}

function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function waterLevelRatio(waterMl: number, goalMl: number): number {
  if (!Number.isFinite(goalMl) || goalMl <= 0) return 0
  return Math.max(0, Math.min(1, waterMl / goalMl))
}