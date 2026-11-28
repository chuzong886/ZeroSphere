export type Sex = 'male' | 'female'
export type FoodSource = 'open-food-facts' | 'local' | 'manual' | 'correction'
export type VisualKind = 'sugar' | 'fat' | 'protein' | 'additive'
export type ExerciseKind = 'seated-raise' | 'squat' | 'jumping-jack'
export type OutboxStatus = 'pending' | 'sending' | 'unknown' | 'synced' | 'rejected'

export interface Profile {
  id: 'self'
  sex: Sex
  age: number
  heightCm: number
  weightKg: number
  bmrKcal: number
  dailyEnergyKcal: number
  waterGoalMl: number
  sugarRefG: number
  fatRefG: number
  updatedAt: string
}

export interface NutrientValues {
  caloriesKcal: number | null
  sugarG: number | null
  fatG: number | null
  proteinG: number | null
}

export interface VisualGroup {
  kind: VisualKind
  label: string
  detail: string
  count: number
  gramsEach: number
}

export interface VisualObject {
  id: string
  kind: VisualKind
  label: string
  detail: string
  grams: number
  sourceEventId: string
}

export interface VisualAggregate {
  kind: VisualKind
  label: string
  count: number
  grams: number
}

export interface IntakePayload extends NutrientValues {
  foodName: string
  amount: number
  unit: 'g' | 'ml' | 'serving' | 'portion'
  servingLabel: string
  ingredients: string[]
  additives: string[]
  source: FoodSource
  sourceLabel: string
  sourceUrl?: string
  visualGroups: VisualGroup[]
}

interface EventBase {
  id: string
  localDate: string
  occurredAt: string
  createdAt: string
  source: 'local' | 'cloud'
}

export interface IntakeEvent extends EventBase {
  type: 'intake'
  payload: IntakePayload
}

export interface WaterEvent extends EventBase {
  type: 'water'
  payload: {
    deltaMl: number
    note?: string
  }
}

export interface ExercisePayload {
  exerciseType: ExerciseKind
  cameraReps: number
  auxiliaryReps: number
  durationSec: number
  met: number
  weightKg: number | null
  estimatedKcal: number | null
  burnedComponentIds: string[]
  burnedComponentGrams?: Record<string, number>
}

export interface ExerciseEvent extends EventBase {
  type: 'exercise'
  payload: ExercisePayload
}

export interface CorrectionPayload {
  note: string
  nutrient: NutrientValues | null
  waterMl: number
  visualGroups: VisualGroup[]
}

export interface CorrectionEvent extends EventBase {
  type: 'correction'
  payload: CorrectionPayload
}

export type DomainEvent = IntakeEvent | WaterEvent | ExerciseEvent | CorrectionEvent
export type EventType = DomainEvent['type']

export interface DayMeta {
  date: string
  seed: string
  createdAt: string
  updatedAt: string
  archivedAt?: string
}

export interface NutrientTotal {
  known: number
  unknown: boolean
}

export interface DaySummary {
  date: string
  calories: NutrientTotal
  sugar: NutrientTotal
  fat: NutrientTotal
  protein: NutrientTotal
  waterMl: number
  exerciseReps: number
  exerciseCaloriesKcal: number
  visualObjects: VisualObject[]
  visualAggregates: VisualAggregate[]
  eventCount: number
}

export interface DailySnapshot {
  date: string
  seed: string
  archivedAt: string
  schemaVersion: 1
  baseSummary: DaySummary
  baseEventIds: string[]
}

export interface OutboxOperation {
  operationId: string
  kind: 'profile' | 'event' | 'snapshot'
  entityId: string
  entityUpdatedAt: string
  payload: unknown
  createdAt: string
  status: OutboxStatus
  attempts: number
  lastErrorCode?: string
}

export interface SyncLink {
  userId: string
  displayName: string
  avatarUrl?: string
  linkedAt: string
}

export interface LocalFood {
  id: string
  name: string
  aliases: string[]
  category: 'drink' | 'dish' | 'snack' | 'staple' | 'fruit' | 'vegetable' | 'ingredient'
  servingLabel: string
  servingAmount: number
  servingUnit: 'g' | 'ml' | 'portion'
  nutritionPer100: NutrientValues
  ingredients: string[]
  additives: string[]
  keywords: string[]
  source: string
  sourceType:
    | 'open-food-facts'
    | 'usda'
    | 'taiwan-fda'
    | 'scientific-data'
    | 'reference'
    | 'packaged'
  sourceUrl: string
}

export interface FoodSearchCandidate {
  food: LocalFood
  match: 'exact' | 'alias' | 'keyword' | 'fuzzy'
}

export interface SyncStateView {
  status:
    | 'disabled'
    | 'checking'
    | 'ready'
    | 'needs_login'
    | 'offline'
    | 'pending'
    | 'syncing'
    | 'needs_review'
    | 'error'
  pendingCount: number
  conflictCount: number
  message: string
  linkedUser: SyncLink | null
}

export interface ToastMessage {
  id: string
  tone: 'info' | 'success' | 'error'
  text: string
}