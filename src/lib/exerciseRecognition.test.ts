import { describe, expect, it } from 'vitest'
import {
  estimateExerciseKcal,
  estimateExerciseRepKcal,
  exerciseById,
  recognitionHint,
  RepCounter,
  type PosePoint
} from './exerciseRecognition'

function landmarks(): PosePoint[] {
  return Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }))
}

function set(points: PosePoint[], index: number, x: number, y: number, visibility = 0.9) {
  points[index] = { x, y, visibility }
}

function seatedRaise(up: boolean): PosePoint[] {
  const points = landmarks()
  set(points, 11, 0.42, 0.4)
  set(points, 12, 0.58, 0.4)
  set(points, 15, 0.4, up ? 0.25 : 0.6)
  set(points, 16, 0.6, up ? 0.25 : 0.6)
  return points
}

function squat(deep: boolean): PosePoint[] {
  const points = landmarks()
  for (const side of [0, 1]) {
    const kneeX = side === 0 ? 0.42 : 0.58
    const offset = side === 0 ? -0.14 : 0.14
    const hipX = deep ? kneeX + offset : kneeX + (side === 0 ? -0.04 : 0.04)
    const ankleX = deep ? kneeX + offset : kneeX + (side === 0 ? -0.04 : 0.04)
    set(points, 23 + side, hipX, 0.34)
    set(points, 25 + side, kneeX, 0.5)
    set(points, 27 + side, ankleX, 0.66)
  }
  return points
}

function jumpingJack(open: boolean): PosePoint[] {
  const points = landmarks()
  set(points, 11, 0.42, 0.38)
  set(points, 12, 0.58, 0.38)
  set(points, 15, open ? 0.32 : 0.45, open ? 0.22 : 0.55)
  set(points, 16, open ? 0.68 : 0.55, open ? 0.22 : 0.55)
  set(points, 27, open ? 0.28 : 0.46, 0.7)
  set(points, 28, open ? 0.72 : 0.54, 0.7)
  return points
}

function completeRep(counter: RepCounter, active: PosePoint[], rest: PosePoint[], startMs = 0) {
  let counted = false
  let time = startMs
  for (let frame = 0; frame < 2; frame += 1) {
    counted = counter.push(active, time) || counted
    time += 33
  }
  for (let frame = 0; frame < 2; frame += 1) {
    counted = counter.push(rest, time) || counted
    time += 33
  }
  return { counted, nextMs: time }
}

describe('rep counting state machines', () => {
  it('counts a full seated raise and ignores half raises', () => {
    const counter = new RepCounter('seated-raise')
    expect(completeRep(counter, seatedRaise(true), seatedRaise(false), 1000).counted).toBe(true)
    expect(counter.reps).toBe(1)

    for (let frame = 0; frame < 6; frame += 1) counter.push(seatedRaise(false), 2000 + frame * 33)
    expect(counter.reps).toBe(1)
  })

  it('requires two active and two rest frames plus a 320 ms gap', () => {
    const counter = new RepCounter('seated-raise')
    counter.push(seatedRaise(true), 0)
    counter.push(seatedRaise(false), 33)
    expect(counter.reps).toBe(0)

    const fast = new RepCounter('seated-raise')
    expect(completeRep(fast, seatedRaise(true), seatedRaise(false), 1000).counted).toBe(true)
    expect(completeRep(fast, seatedRaise(true), seatedRaise(false), 1100).counted).toBe(false)
    expect(fast.reps).toBe(1)
    expect(completeRep(fast, seatedRaise(true), seatedRaise(false), 1500).counted).toBe(true)
    expect(fast.reps).toBe(2)
  })

  it('counts a deep squat but rejects a half squat and missing ankles', () => {
    const counter = new RepCounter('squat')
    expect(completeRep(counter, squat(true), squat(false), 1000).counted).toBe(true)
    expect(counter.reps).toBe(1)
    for (let frame = 0; frame < 6; frame += 1) counter.push(squat(false), 2000 + frame * 33)
    expect(counter.reps).toBe(1)

    const hidden = squat(true)
    hidden[27] = { x: 0.42, y: 0.66, visibility: 0.05 }
    const blind = new RepCounter('squat')
    expect(completeRep(blind, hidden, squat(false), 1000).counted).toBe(false)
    expect(blind.reps).toBe(0)
  })

  it('counts a jumping jack only when wrists are up and ankles are wide', () => {
    const counter = new RepCounter('jumping-jack')
    expect(completeRep(counter, jumpingJack(true), jumpingJack(false), 1000).counted).toBe(true)
    expect(counter.reps).toBe(1)

    const narrow = jumpingJack(true)
    set(narrow, 27, 0.45, 0.7)
    set(narrow, 28, 0.55, 0.7)
    const noWidth = new RepCounter('jumping-jack')
    expect(completeRep(noWidth, narrow, jumpingJack(false), 1000).counted).toBe(false)
    expect(noWidth.reps).toBe(0)

    const lowWrist = jumpingJack(true)
    set(lowWrist, 15, 0.32, 0.55)
    const noLift = new RepCounter('jumping-jack')
    expect(completeRep(noLift, lowWrist, jumpingJack(false), 1000).counted).toBe(false)
    expect(noLift.reps).toBe(0)
  })

  it('resets when landmarks are missing and supports explicit reset', () => {
    const counter = new RepCounter('seated-raise')
    counter.push(seatedRaise(true), 0)
    counter.push(seatedRaise(true), 33)
    expect(counter.push([], 66)).toBe(false)
    counter.push(seatedRaise(false), 99)
    expect(counter.reps).toBe(0)
    counter.push(seatedRaise(true), 200)
    counter.push(seatedRaise(false), 400)
    counter.reset()
    expect(counter.reps).toBe(0)
  })
})

describe('exercise estimates and hints', () => {
  it('estimates MET calories and refuses missing weight or duration', () => {
    expect(estimateExerciseKcal(5, 65, 60)).toBe(5.7)
    expect(estimateExerciseKcal(8, 65, 30)).toBe(4.6)
    expect(estimateExerciseKcal(5, null, 60)).toBeNull()
    expect(estimateExerciseKcal(5, 65, 0)).toBeNull()
  })

  it('estimates energy per rep from MET, weight, height and tempo', () => {
    const squat = exerciseById('squat')
    expect(estimateExerciseRepKcal(squat, 65, 170)).toBe(0.284)
    expect(estimateExerciseRepKcal(squat, 130, 170)).toBe(0.569)
    expect(estimateExerciseRepKcal(squat, 65, 187)).toBe(0.313)
    expect(estimateExerciseRepKcal(squat, null, 170)).toBeNull()
    expect(estimateExerciseRepKcal(squat, 65, null)).toBeNull()
  })

  it('explains what is missing from the frame', () => {
    expect(recognitionHint('squat', null)).toBe('把全身放进取景框')
    const hiddenShoulder = landmarks()
    hiddenShoulder[11].visibility = 0.1
    expect(recognitionHint('squat', hiddenShoulder)).toBe('再退后一点，让肩膀进入画面')
    expect(recognitionHint('squat', landmarks())).toBe('识别中，完成一个完整动作')
  })
})