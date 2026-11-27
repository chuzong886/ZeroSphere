import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const file = join(here, '..', 'db', 'migrations', '0001_init.sql')
const sql = readFileSync(file, 'utf8')

const statements = sql
  .split(';')
  .map((statement) => statement.trim())
  .filter(Boolean)

const errors = []
if (statements.length > 20) errors.push(`语句数 ${statements.length} 超过 20 条上限`)

const allowedTypes = new Set(['text', 'uuid', 'timestamptz', 'jsonb', 'integer', 'bigint', 'boolean'])
for (const [index, statement] of statements.entries()) {
  const label = `第 ${index + 1} 条语句`
  const compact = statement.replace(/\s+/g, ' ')
  if (/^CREATE TABLE app\.[a-z_]+ \(/i.test(compact)) {
    if (!/^CREATE TABLE app\.[a-z_]+ \(.*\)$/i.test(compact)) {
      errors.push(`${label}：CREATE TABLE 形式不受支持`)
    }
    for (const match of compact.matchAll(/\b([a-z_]+)\s+([a-z]+(?:\([^)]*\))?)/gi)) {
      const [, column, type] = match
      if (['primary', 'unique', 'key', 'not', 'null', 'default', 'table', 'create'].includes(column.toLowerCase())) continue
      const base = type.toLowerCase().replace(/\(.*\)/, '')
      if (!allowedTypes.has(base)) errors.push(`${label}：列 ${column} 使用了不受支持的类型 ${type}`)
    }
  } else if (/^CREATE INDEX [a-z_]+ ON app\.[a-z_]+ \([a-z_, ]+\)$/i.test(compact)) {
    continue
  } else {
    errors.push(`${label}：不受支持或未通过审阅的语句`)
  }
  if (/\b(CHECK|TRIGGER|FUNCTION|POLICY|GRANT|REVOKE|ARRAY|REFERENCES|GENERATED|IDENTITY)\b/i.test(compact)) {
    errors.push(`${label}：包含不支持的关键字`)
  }
  if (/\b(numeric|varchar|date|timestamp|serial)\b/i.test(compact.replace(/timestamptz/gi, ''))) {
    errors.push(`${label}：包含不支持的类型`)
  }
}

const tables = statements.filter((statement) => /^CREATE TABLE/i.test(statement)).length
const indexes = statements.filter((statement) => /^CREATE INDEX/i.test(statement)).length

if (errors.length > 0) {
  for (const error of errors) console.error(`迁移校验失败：${error}`)
  process.exit(1)
}
console.log(`迁移校验通过：${statements.length} 条语句（${tables} 张表，${indexes} 个索引）。`)