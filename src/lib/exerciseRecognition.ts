import type { ExerciseKind } from '@/domain/types'

export interface ExerciseDefinition {
  id: ExerciseKind
  name: string
  short: string
  met: number
  secondsPerRep: number
  goalReps: number
  cues: string[]
  caution: string
}

export const EXERCISES: ExerciseDefinition[] = [
  {
    id: 'seated-raise',
    name: '坐姿双手上举',
    short: '坐在椅子上，双臂举过头顶再放下',
    met: 2.5,
    secondsPerRep: 4,
    goalReps: 15,
    cues: ['坐稳，脚掌贴地', '双臂同时向上举过头顶', '回到肩膀以下才算一次'],
    caution: '肩部不适时改为单臂，或退出运动。'
  },
  {
    id: 'squat',
    name: '原地深蹲',
    short: '屈膝下蹲，再站直',
    met: 5,
    secondsPerRep: 3,
    goalReps: 12,
    cues: ['双脚与肩同宽', '膝盖朝脚尖方向，蹲到大约 100°', '完全站直才算一次'],
    caution: '膝盖或腰部疼痛时不要继续。'
  },
  {
    id: 'jumping-jack',
    name: '开合跳',
    short: '双臂上举、双脚分开，再收拢',
    met: 8,
    secondsPerRep: 1.6,
    goalReps: 20,
    cues: ['双脚同时分开', '双手举过头顶', '回到并拢姿势才算一次'],
    caution: '膝踝不适或楼下需要安静时改选坐姿上举。'
  }
]

export function exerciseById(id: ExerciseKind): ExerciseDefinition {
  return EXERCISES.find((item) => item.id === id) ?? EXERCISES[0]
}

export function estimateExerciseKcal(met: number, weightKg: number | null, durationSec: number): number | null {
  if (!weightKg || weightKg <= 0 || durationSec <= 0) return null
  return Math.round(((met * 3.5 * weightKg) / 200) * (durationSec / 60) * 10) / 10
}

export function estimateExerciseRepKcal(
  exercise: ExerciseDefinition,
  weightKg: number | null,
  heightCm: number | null
): number | null {
  if (!weightKg || weightKg <= 0 || !heightCm || heightCm <= 0) return null
  const heightFactor = heightCm / 170
  const kcal = ((exercise.met * 3.5 * weightKg) / 200)
    * (exercise.secondsPerRep / 60)
    * heightFactor
  return Math.round(kcal * 1000) / 1000
}

export interface PosePoint {
  x: number
  y: number
  visibility?: number
}

function visible(point: PosePoint | undefined, threshold = 0.35): point is PosePoint {
  return Boolean(point && (point.visibility ?? 1) >= threshold)
}

function angle(a: PosePoint, b: PosePoint, c: PosePoint): number {
  const abx = a.x - b.x
  const aby = a.y - b.y
  const cbx = c.x - b.x
  const cby = c.y - b.y
  const dot = abx * cbx + aby * cby
  const mag = Math.hypot(abx, aby) * Math.hypot(cbx, cby)
  if (mag === 0) return 0
  return (Math.acos(Math.max(-1, Math.min(1, dot / mag))) * 180) / Math.PI
}

export class RepCounter {
  readonly exercise: ExerciseKind
  private repState = false
  private activeFrames = 0
  private restFrames = 0
  private lastRepAt = -Infinity
  private count = 0

  constructor(exercise: ExerciseKind) {
    this.exercise = exercise
  }

  get reps(): number {
    return this.count
  }

  reset(): void {
    this.repState = false
    this.activeFrames = 0
    this.restFrames = 0
    this.lastRepAt = -Infinity
    this.count = 0
  }

  push(landmarks: PosePoint[], nowMs = performance.now()): boolean {
    const active = this.isActive(landmarks)
    if (active === null) {
      this.activeFrames = 0
      this.restFrames = 0
      return false
    }
    if (active) {
      this.restFrames = 0
      this.activeFrames += 1
      if (!this.repState && this.activeFrames >= 2) this.repState = true
      return false
    }
    this.activeFrames = 0
    if (this.repState) {
      this.restFrames += 1
      if (this.restFrames >= 2 && nowMs - this.lastRepAt >= 320) {
        this.repState = false
        this.restFrames = 0
        this.lastRepAt = nowMs
        this.count += 1
        return true
      }
    }
    return false
  }

  private isActive(landmarks: PosePoint[]): boolean | null {
    if (landmarks.length < 29) return null
    const leftShoulder = landmarks[11]
    const rightShoulder = landmarks[12]
    const leftWrist = landmarks[15]
    const rightWrist = landmarks[16]
    if (!visible(leftShoulder) || !visible(rightShoulder)) return null

    if (this.exercise === 'seated-raise') {
      if (!visible(leftWrist, 0.3) || !visible(rightWrist, 0.3)) return null
      return leftWrist.y < leftShoulder.y - 0.035 && rightWrist.y < rightShoulder.y - 0.035
    }

    if (this.exercise === 'squat') {
      const leftHip = landmarks[23]
      const rightHip = landmarks[24]
      const leftKnee = landmarks[25]
      const rightKnee = landmarks[26]
      const leftAnkle = landmarks[27]
      const rightAnkle = landmarks[28]
      if (
        !visible(leftHip, 0.3) ||
        !visible(rightHip, 0.3) ||
        !visible(leftKnee, 0.3) ||
        !visible(rightKnee, 0.3) ||
        !visible(leftAnkle, 0.3) ||
        !visible(rightAnkle, 0.3)
      ) {
        return null
      }
      const leftAngle = angle(leftHip, leftKnee, leftAnkle)
      const rightAngle = angle(rightHip, rightKnee, rightAnkle)
      const average = (leftAngle + rightAngle) / 2
      return average < 118
    }

    if (!visible(leftWrist, 0.3) || !visible(rightWrist, 0.3)) return null
    const leftAnkle = landmarks[27]
    const rightAnkle = landmarks[28]
    if (!visible(leftAnkle, 0.3) || !visible(rightAnkle, 0.3)) return null
    const shoulderWidth = Math.max(0.05, Math.abs(rightShoulder.x - leftShoulder.x))
    const ankleWidth = Math.abs(rightAnkle.x - leftAnkle.x)
    const wristsUp = leftWrist.y < leftShoulder.y && rightWrist.y < rightShoulder.y
    return wristsUp && ankleWidth > shoulderWidth * 1.55
  }
}

export function recognitionHint(exercise: ExerciseKind, landmarks: PosePoint[] | null): string {
  if (!landmarks || landmarks.length < 29) return '把全身放进取景框'
  const counterVisible = visible(landmarks[11]) && visible(landmarks[12])
  if (!counterVisible) return '再退后一点，让肩膀进入画面'
  if (exercise === 'squat' && (!visible(landmarks[27]) || !visible(landmarks[28]))) {
    return '把双脚也放进画面'
  }
  if (exercise === 'seated-raise' && (!visible(landmarks[15], 0.2) || !visible(landmarks[16], 0.2))) {
    return '双手保持在画面内'
  }
  return '识别中，完成一个完整动作'
}