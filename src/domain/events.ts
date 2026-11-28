import type {
  CorrectionEvent,
  DomainEvent,
  ExerciseEvent,
  IntakeEvent,
  NutrientValues,
  Profile,
  VisualGroup,
  WaterEvent
} from './types'
import { createId } from './seed'
import { buildVisualGroups } from './nutrition'

export interface EventContext {
  now?: Date
  id?: string
  source?: 'local' | 'cloud'
}

function timestamps(now: Date) {
  const iso = now.toISOString()
  return { occurredAt: iso, createdAt: iso }
}

export function createWaterEvent(
  localDate: string,
  deltaMl: number,
  note: string | undefined,
  context: EventContext = {}
): WaterEvent {
  if (!Number.isFinite(deltaMl) || deltaMl === 0 || Math.abs(deltaMl) > 10000) {
    throw new Error('invalid_water_amount')
  }
  const now = context.now ?? new Date()
  return {
    id: context.id ?? createId(),
    localDate,
    type: 'water',
    ...timestamps(now),
    source: context.source ?? 'local',
    payload: { deltaMl: Math.round(deltaMl), note }
  }
}

export interface IntakeDraft {
  foodName: string
  amount: number
  unit: 'g' | 'ml' | 'serving' | 'portion'
  servingLabel: string
  values: NutrientValues
  ingredients: string[]
  additives: string[]
  source: 'open-food-facts' | 'local' | 'manual' | 'correction'
  sourceLabel: string
  sourceUrl?: string
  visualGroups?: VisualGroup[]
}

export function createIntakeEvent(
  localDate: string,
  draft: IntakeDraft,
  context: EventContext = {}
): IntakeEvent {
  const now = context.now ?? new Date()
  const id = context.id ?? createId()
  const cleanName = draft.foodName.trim()
  if (!cleanName) throw new Error('food_name_required')
  if (!Number.isFinite(draft.amount) || draft.amount <= 0) throw new Error('invalid_amount')
  const visualGroups =
    draft.visualGroups ?? buildVisualGroups(draft.values, draft.additives)
  return {
    id,
    localDate,
    type: 'intake',
    ...timestamps(now),
    source: context.source ?? 'local',
    payload: {
      foodName: cleanName.slice(0, 120),
      amount: draft.amount,
      unit: draft.unit,
      servingLabel: draft.servingLabel,
      caloriesKcal: draft.values.caloriesKcal,
      sugarG: draft.values.sugarG,
      fatG: draft.values.fatG,
      proteinG: draft.values.proteinG,
      ingredients: draft.ingredients.slice(0, 60),
      additives: draft.additives.slice(0, 20),
      source: draft.source,
      sourceLabel: draft.sourceLabel,
      sourceUrl: draft.sourceUrl,
      visualGroups
    }
  }
}

export function createExerciseEvent(
  localDate: string,
  exercise: ExerciseEvent['payload'],
  context: EventContext = {}
): ExerciseEvent {
  const now = context.now ?? new Date()
  return {
    id: context.id ?? createId(),
    localDate,
    type: 'exercise',
    ...timestamps(now),
    source: context.source ?? 'local',
    payload: exercise
  }
}

export function createCorrectionEvent(
  localDate: string,
  note: string,
  nutrient: NutrientValues | null,
  waterMl: number,
  additives: string[],
  context: EventContext = {}
): CorrectionEvent {
  const now = context.now ?? new Date()
  return {
    id: context.id ?? createId(),
    localDate,
    type: 'correction',
    ...timestamps(now),
    source: context.source ?? 'local',
    payload: {
      note: note.trim().slice(0, 240),
      nutrient,
      waterMl: Math.max(0, Math.round(waterMl)),
      visualGroups: nutrient ? buildVisualGroups(nutrient, additives) : []
    }
  }
}

export function profileOutboxPayload(profile: Profile): Record<string, unknown> {
  return {
    sex: profile.sex,
    age: profile.age,
    heightCm: profile.heightCm,
    weightKg: profile.weightKg,
    bmrKcal: profile.bmrKcal,
    dailyEnergyKcal: profile.dailyEnergyKcal,
    waterGoalMl: profile.waterGoalMl,
    sugarRefG: profile.sugarRefG,
    fatRefG: profile.fatRefG
  }
}

export function eventPayloadForCloud(event: DomainEvent): Record<string, unknown> {
  return {
    localDate: event.localDate,
    type: event.type,
    occurredAt: event.occurredAt,
    payload: event.payload
  }
}