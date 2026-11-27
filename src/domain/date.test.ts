import { describe, expect, it } from 'vitest'
import {
  addDays,
  assertLocalDate,
  compareLocalDates,
  currentMonth,
  enumerateDates,
  formatChineseDate,
  formatChineseMonth,
  isLocalDate,
  monthRange,
  msUntilNextLocalMidnight,
  parseLocalDate,
  shiftMonth,
  todayLocal,
  toLocalDate
} from './date'

describe('local date helpers', () => {
  it('formats local dates without UTC drift', () => {
    expect(toLocalDate(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05')
    expect(todayLocal(new Date(2026, 10, 27, 0, 1))).toBe('2026-11-27')
    expect(formatChineseDate('2026-11-27')).toBe('11 月 27 日')
    expect(formatChineseMonth('2026-11')).toBe('2026 年 11 月')
  })

  it('rejects impossible calendar dates', () => {
    expect(isLocalDate('2026-02-30')).toBe(false)
    expect(isLocalDate('2026-13-01')).toBe(false)
    expect(isLocalDate('2026-2-3')).toBe(false)
    expect(() => assertLocalDate('2026-02-30')).toThrow('invalid_local_date')
    expect(assertLocalDate('2024-02-29')).toBe('2024-02-29')
  })

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(compareLocalDates('2026-02-01', '2026-01-31')).toBe(1)
    expect(compareLocalDates('2026-01-31', '2026-01-31')).toBe(0)
  })

  it('enumerates exclusive start and inclusive end', () => {
    expect(enumerateDates('2026-01-29', '2026-02-02')).toEqual([
      '2026-01-30',
      '2026-01-31',
      '2026-02-01',
      '2026-02-02'
    ])
    expect(enumerateDates('2026-02-02', '2026-02-02')).toEqual([])
  })

  it('computes month ranges and shifts', () => {
    expect(monthRange('2024-02')).toEqual({ start: '2024-02-01', end: '2024-02-29' })
    expect(monthRange('2026-02')).toEqual({ start: '2026-02-01', end: '2026-02-28' })
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(currentMonth(new Date(2026, 10, 27))).toBe('2026-11')
    expect(parseLocalDate('2026-11-27').getDate()).toBe(27)
  })

  it('returns a positive duration until midnight', () => {
    const remaining = msUntilNextLocalMidnight(new Date(2026, 10, 27, 23, 59, 30))
    expect(remaining).toBeGreaterThan(30_000)
    expect(remaining).toBeLessThanOrEqual(30_100)
  })
})