type Row = Record<string, unknown>
type Mode = 'read' | 'insert' | 'upsert' | 'update' | 'delete'

export class LocalBackendError extends Error {
  code: string
  status: number

  constructor(code: string, status: number) {
    super(code)
    this.name = 'LocalBackendError'
    this.code = code
    this.status = status
  }
}

export interface MemoryUser {
  id: string
  name: string
  picture?: string
}

const PRIMARY_KEYS: Record<string, string[]> = {
  profiles: ['owner_id'],
  events: ['owner_id', 'id'],
  snapshots: ['owner_id', 'local_date'],
  food_barcode_cache: ['barcode']
}

export interface MemoryRuntime {
  db: { from(table: string): unknown }
  state: { user: MemoryUser | null }
  tables: Record<string, Row[]>
  reset(): void
  requireUser(ctx: { user?: MemoryUser | null }): MemoryUser
}

export function createMemoryRuntime(options: { user?: MemoryUser | null } = {}): MemoryRuntime {
  const tables: Record<string, Row[]> = {
    profiles: [],
    events: [],
    snapshots: [],
    food_barcode_cache: []
  }
  const state: { user: MemoryUser | null } = {
    user: options.user === undefined ? { id: 'local-a', name: '本地用户 A' } : options.user
  }

  function from(table: string) {
    if (!(table in tables)) throw new LocalBackendError('invalid_table', 400)
    const filters: Array<(row: Row) => boolean> = []
    const order: Array<[string, boolean]> = []
    let mode: Mode = 'read'
    let values: Row | null = null
    let conflictKeys: string[] = PRIMARY_KEYS[table] ?? []
    let columns: string[] | null = null
    let max = Number.POSITIVE_INFINITY

    function snapshot(row: Row): Row {
      if (!columns) return { ...row }
      return Object.fromEntries(columns.map((key) => [key, row[key]]))
    }

    function matches(row: Row): boolean {
      return filters.every((filter) => filter(row))
    }

    function run(): { data: Row[] | null; error: { code: string; status: number } | null } {
      try {
        let result = tables[table].filter(matches)
        if (mode === 'insert') {
          if (!values) return { data: null, error: { code: 'invalid_input', status: 400 } }
          const keys = PRIMARY_KEYS[table] ?? []
          const duplicate = tables[table].some((row) => keys.every((key) => row[key] === values![key]))
          if (duplicate) return { data: null, error: { code: '23505', status: 409 } }
          const row = { ...values }
          tables[table].push(row)
          result = [row]
        } else if (mode === 'upsert') {
          if (!values) return { data: null, error: { code: 'invalid_input', status: 400 } }
          const existing = tables[table].find((row) =>
            conflictKeys.every((key) => row[key] === values![key])
          )
          if (existing) Object.assign(existing, values)
          else tables[table].push({ ...values })
          result = [existing ?? values]
        } else if (mode === 'update') {
          if (!values) return { data: null, error: { code: 'invalid_input', status: 400 } }
          result.forEach((row) => Object.assign(row, values))
        } else if (mode === 'delete') {
          result.forEach((row) => {
            const index = tables[table].indexOf(row)
            if (index >= 0) tables[table].splice(index, 1)
          })
        }
        for (const [key, ascending] of [...order].reverse()) {
          result = [...result].sort((a, b) => {
            const left = String(a[key] ?? '')
            const right = String(b[key] ?? '')
            if (left === right) return 0
            return (left < right ? -1 : 1) * (ascending ? 1 : -1)
          })
        }
        const rows = result.slice(0, max).map(snapshot)
        return { data: mode === 'read' || columns ? rows : null, error: null }
      } catch (error) {
        if (error instanceof LocalBackendError) {
          return { data: null, error: { code: error.code, status: error.status } }
        }
        return { data: null, error: { code: 'internal_error', status: 500 } }
      }
    }

    const query = {
      select(list?: string) {
        if (list) columns = list.split(',').map((item) => item.trim())
        return query
      },
      eq(key: string, value: unknown) {
        filters.push((row) => row[key] === value)
        return query
      },
      gte(key: string, value: unknown) {
        filters.push((row) => String(row[key] ?? '') >= String(value))
        return query
      },
      lte(key: string, value: unknown) {
        filters.push((row) => String(row[key] ?? '') <= String(value))
        return query
      },
      order(key: string, settings: { ascending?: boolean } = {}) {
        order.push([key, settings.ascending !== false])
        return query
      },
      limit(value: number) {
        max = value
        return query
      },
      insert(value: Row) {
        mode = 'insert'
        values = value
        return query
      },
      upsert(value: Row, settings: { onConflict?: string } = {}) {
        mode = 'upsert'
        values = value
        conflictKeys = (settings.onConflict ?? (PRIMARY_KEYS[table] ?? []).join(',')).split(',')
        return query
      },
      update(value: Row) {
        mode = 'update'
        values = value
        return query
      },
      delete() {
        mode = 'delete'
        return query
      },
      then<TResult1 = unknown, TResult2 = never>(
        onfulfilled?: ((value: ReturnType<typeof run>) => TResult1 | PromiseLike<TResult1>) | null,
        onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
      ) {
        return Promise.resolve().then(() => run()).then(onfulfilled, onrejected)
      }
    }
    return query
  }

  return {
    db: { from },
    state,
    tables,
    reset() {
      for (const table of Object.keys(tables)) tables[table].length = 0
      state.user = { id: 'local-a', name: '本地用户 A' }
    },
    requireUser(ctx) {
      if (!ctx.user) throw new LocalBackendError('login_required', 401)
      return ctx.user
    }
  }
}