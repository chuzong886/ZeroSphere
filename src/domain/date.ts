export function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function toLocalDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function todayLocal(now = new Date()): string {
  return toLocalDate(now)
}

export function isLocalDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(year, month - 1, day)
  return (
    parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
  )
}

export function assertLocalDate(value: string): string {
  if (!isLocalDate(value)) throw new Error('invalid_local_date')
  return value
}

export function parseLocalDate(value: string): Date {
  assertLocalDate(value)
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export function addDays(value: string, days: number): string {
  const date = parseLocalDate(value)
  date.setDate(date.getDate() + days)
  return toLocalDate(date)
}

export function compareLocalDates(a: string, b: string): number {
  return a.localeCompare(b)
}

export function enumerateDates(startExclusive: string, endInclusive: string): string[] {
  if (compareLocalDates(startExclusive, endInclusive) >= 0) return []
  const result: string[] = []
  let cursor = addDays(startExclusive, 1)
  while (compareLocalDates(cursor, endInclusive) <= 0) {
    result.push(cursor)
    cursor = addDays(cursor, 1)
  }
  return result
}

export function msUntilNextLocalMidnight(now = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 100)
  return Math.max(0, next.getTime() - now.getTime())
}

export function monthRange(month: string): { start: string; end: string } {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('invalid_month')
  const [year, monthNumber] = month.split('-').map(Number)
  if (monthNumber < 1 || monthNumber > 12) throw new Error('invalid_month')
  const endDate = new Date(year, monthNumber, 0)
  return {
    start: `${year}-${pad2(monthNumber)}-01`,
    end: toLocalDate(endDate)
  }
}

export function currentMonth(now = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`
}

export function shiftMonth(month: string, delta: number): string {
  const { start } = monthRange(month)
  const date = parseLocalDate(start)
  date.setMonth(date.getMonth() + delta)
  return currentMonth(date)
}

export function formatChineseDate(value: string): string {
  const date = parseLocalDate(value)
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

export function formatChineseMonth(month: string): string {
  if (!/^\d{4}-\d{2}$/.test(month)) return month
  const [year, monthNumber] = month.split('-')
  return `${year} 年 ${Number(monthNumber)} 月`
}