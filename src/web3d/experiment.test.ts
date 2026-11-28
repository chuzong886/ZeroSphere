import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { createExperiment, type BurnUpdate } from './experiment'
import type { BuildPiece, IngredientDefinition } from './ingredients'

const ingredient: IngredientDefinition = {
  id: 'orb',
  kind: 'protein',
  label: '蛋白球',
  shape: 'orb',
  radius: 0.044,
  floatOffset: -0.014
}

const buildPiece: BuildPiece = async (definition) => {
  const group = new THREE.Group()
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(definition.radius, 8, 6),
    new THREE.MeshPhysicalMaterial({ color: 0x50e8e5 })
  )
  group.add(mesh)
  return group
}

function setup() {
  const subject = new THREE.Mesh(
    new THREE.SphereGeometry(0.5, 16, 12),
    new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 1 })
  )
  subject.position.y = 0.5
  return createExperiment(subject, buildPiece, 'sphere')
}

describe('experiment combustion', () => {
  it('shrinks a nutrient piece gradually instead of consuming it per rep', async () => {
    const experiment = setup()
    await experiment.add(ingredient, 20)
    const order = experiment.lastAddedOrder!
    const updates: Array<BurnUpdate | null> = []
    experiment.onBurnUpdate((update) => updates.push(update))

    expect(experiment.consumeEnergy(4)).toBe(false)
    experiment.setFireMode(true)
    expect(experiment.consumeEnergy(4)).toBe(true)
    expect(experiment.count).toBe(1)
    expect(experiment.burnList()[0].remaining).toBeCloseTo(0.8)
    expect(experiment.hasPendingBurns).toBe(true)

    experiment.tick(3)
    expect(experiment.count).toBe(1)
    expect(experiment.hasPendingBurns).toBe(false)
    expect(updates).toContainEqual({ order, grams: 1, consumed: false })
    expect(updates.some((update) => update?.order === order && update.consumed)).toBe(false)

    expect(experiment.consumeEnergy(16)).toBe(true)
    experiment.tick(11)
    expect(experiment.count).toBe(0)
    expect(updates).toContainEqual({ order, grams: 5, consumed: true })
  })

  it('spends energy across pieces sequentially and keeps the remainder', async () => {
    const experiment = setup()
    await experiment.add(ingredient, 10)
    const first = experiment.lastAddedOrder!
    await experiment.add(ingredient, 10)
    const second = experiment.lastAddedOrder!
    experiment.setFireMode(true)

    expect(experiment.consumeEnergy(15)).toBe(true)
    experiment.tick(7)
    expect(experiment.count).toBe(1)
    expect(experiment.hasPendingBurns).toBe(true)
    experiment.tick(4)
    expect(experiment.count).toBe(1)
    expect(experiment.burnList()[0].order).toBe(second)
    expect(experiment.burnList()[0].remaining).toBeCloseTo(0.5)
    expect(experiment.hasPendingBurns).toBe(false)

    expect(experiment.consumeEnergy(5)).toBe(true)
    experiment.tick(4)
    expect(experiment.count).toBe(0)
    expect(first).not.toBe(second)
  })

  it('ignores non-energy additives and preserves partial pieces when fire stops', async () => {
    const experiment = setup()
    await experiment.add({ ...ingredient, kind: 'additive' }, 0)
    await experiment.add(ingredient, 20)
    const nutrientOrder = experiment.lastAddedOrder!
    experiment.setFireMode(true)

    expect(experiment.consumeEnergy(1)).toBe(true)
    experiment.tick(1)
    expect(experiment.count).toBe(2)
    expect(experiment.burnList().find((item) => item.order === nutrientOrder)?.remaining).toBeCloseTo(0.95)

    experiment.setFireMode(false)
    expect(experiment.isBurning).toBe(false)
    expect(experiment.hasPendingBurns).toBe(false)
    expect(experiment.count).toBe(2)
    expect(experiment.consumeEnergy(1)).toBe(false)
  })
})
