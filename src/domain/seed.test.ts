import { describe, expect, it } from 'vitest'
import { contentHash, createId, createRandom, createSeed, hashString, stableStringify } from './seed'

describe('stable hashing', () => {
  it('stringifies objects independent of key order', () => {
    expect(stableStringify({ b: 2, a: 1 })).toBe('{"a":1,"b":2}')
    expect(stableStringify({ a: [1, { d: 4, c: 3 }] })).toBe('{"a":[1,{"c":3,"d":4}]}')
    expect(stableStringify(null)).toBe('null')
    expect(stableStringify('x')).toBe('"x"')
  })

  it('produces a deterministic 16 character content hash', () => {
    const first = contentHash({ sugar: 10, calories: 200 })
    const second = contentHash({ calories: 200, sugar: 10 })
    expect(first).toBe(second)
    expect(first).toMatch(/^[0-9a-f]{16}$/)
    expect(contentHash({ sugar: 10, calories: 201 })).not.toBe(first)
    expect(contentHash(null)).not.toBe(contentHash('null'))
  })

  it('matches JSON transport semantics for undefined values', () => {
    const local = { note: undefined, deltaMl: 250 }
    const transported = JSON.parse(JSON.stringify(local))
    expect(stableStringify(local)).toBe(stableStringify(transported))
    expect(contentHash(local)).toBe(contentHash(transported))
    expect(stableStringify([undefined, 1])).toBe('[null,1]')
  })

  it('hashes strings with the FNV loop', () => {
    expect(hashString('')).toBe(2166136261)
    expect(hashString('a')).toBe(hashString('a'))
    expect(hashString('a')).not.toBe(hashString('b'))
  })
})

describe('seeded randomness', () => {
  it('is deterministic for a seed and differs across seeds', () => {
    const a = createRandom('seed-a')
    const b = createRandom('seed-a')
    const c = createRandom('seed-b')
    const firstA = [a(), a(), a()]
    const firstB = [b(), b(), b()]
    expect(firstA).toEqual(firstB)
    expect(firstA.every((value) => value >= 0 && value < 1)).toBe(true)
    expect(firstA).not.toEqual([c(), c(), c()])
  })

  it('creates unique seeds and ids', () => {
    expect(new Set(Array.from({ length: 20 }, createSeed)).size).toBe(20)
    expect(new Set(Array.from({ length: 20 }, createId)).size).toBe(20)
    expect(createId()).not.toBe(createId())
  })
})