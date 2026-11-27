import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { application } from '../functions/routes.mjs'
import { createMemoryRuntime, type MemoryUser } from './memory-runtime'
import { createFakeOpenFoodFacts } from './fake-off'

const PORT = Number(process.env.PORT ?? 8000)
const runtime = createMemoryRuntime()
const off = createFakeOpenFoodFacts()
const handle = application({ db: runtime.db, requireUser: runtime.requireUser, fetchImpl: off.fetchImpl })

const controlPage = `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>清零球 · 本地后端</title>
<style>
body{font:16px/1.7 system-ui;max-width:720px;margin:40px auto;padding:20px;color:#17352d;background:#f4fbf7}
h1{font-size:24px}button{font:inherit;padding:10px 14px;margin:6px;border:1px solid #abc5ba;background:#fff;border-radius:8px;cursor:pointer}
p{color:#5b6e66}code{background:#e8f4ee;padding:2px 6px;border-radius:4px}
</style>
<h1>清零球 · 本地后端</h1>
<p>这里只影响本机内存数据，不连接 Qoder 云端。条码为固定样例：<code>6901234567892</code>、<code>6900000000001</code> 命中，其余未命中。</p>
<div id="controls"></div>
<p id="status" role="status"></p>
<script>
const actions = {
  'user-a': '切换为账号 A',
  'user-b': '切换为账号 B',
  'guest': '退出本地身份',
  'reset': '清空内存数据'
}
for (const [action, label] of Object.entries(actions)) {
  const button = document.createElement('button')
  button.textContent = label
  button.onclick = async () => {
    const response = await fetch('/__local/control', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action })
    })
    document.querySelector('#status').textContent = response.ok ? '已执行：' + label : '操作失败'
  }
  document.querySelector('#controls').append(button)
}
</script>
</html>`

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

function applyUser(action: string): void {
  if (action === 'reset') {
    runtime.reset()
    return
  }
  const users: Record<string, MemoryUser | null> = {
    'user-a': { id: 'local-a', name: '本地用户 A' },
    'user-b': { id: 'local-b', name: '本地用户 B' },
    guest: null
  }
  if (!(action in users)) throw new Error('invalid_control')
  runtime.state.user = users[action]
}

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > 1024 * 1024) throw new Error('payload_too_large')
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

function allowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true
  try {
    const { hostname, protocol } = new URL(origin)
    return protocol === 'http:' && (hostname === '127.0.0.1' || hostname === 'localhost')
  } catch {
    return false
  }
}

function authUser(): unknown {
  const user = runtime.state.user
  if (!user) return null
  return { user_id: user.id, name: user.name, picture: user.picture ?? null }
}

const server = createServer(async (incoming, outgoing) => {
  try {
    const url = new URL(incoming.url ?? '/', `http://${incoming.headers.host ?? `127.0.0.1:${PORT}`}`)
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) {
      json(outgoing, 403, { error: 'invalid_host' })
      return
    }
    if (!['GET', 'HEAD'].includes(incoming.method ?? 'GET') && !allowedOrigin(incoming.headers.origin)) {
      json(outgoing, 403, { error: 'invalid_origin' })
      return
    }

    if (url.pathname === '/__local/' && incoming.method === 'GET') {
      outgoing.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      outgoing.end(controlPage)
      return
    }

    if (url.pathname === '/__local/control' && incoming.method === 'POST') {
      const body = JSON.parse((await readBody(incoming)).toString('utf8')) as { action?: string }
      applyUser(String(body.action ?? ''))
      json(outgoing, 200, { ok: true })
      return
    }

    if (url.pathname === '/__qoder_auth/me' && incoming.method === 'GET') {
      const user = authUser()
      if (!user) {
        json(outgoing, 401, { error: 'login_required' })
        return
      }
      json(outgoing, 200, user)
      return
    }

    if (url.pathname === '/__qoder_auth/start' && incoming.method === 'GET') {
      runtime.state.user = { id: 'local-a', name: '本地用户 A' }
      const target = url.searchParams.get('return_path') ?? '/settings'
      outgoing.writeHead(302, {
        location: target.startsWith('/') ? target : '/settings',
        'cache-control': 'no-store'
      })
      outgoing.end()
      return
    }

    const method = incoming.method ?? 'GET'
    const body = ['GET', 'HEAD'].includes(method) ? undefined : await readBody(incoming)
    const headers = new Headers()
    for (const [key, value] of Object.entries(incoming.headers)) {
      if (typeof value === 'string') headers.set(key, value)
      else if (Array.isArray(value)) headers.set(key, value.join(', '))
    }
    const request = new Request(url, {
      method,
      headers,
      ...(body ? { body } : {}),
      ...(['GET', 'HEAD'].includes(method) ? {} : { duplex: 'half' })
    } as RequestInit & { duplex: 'half' })
    const response = await handle({
      request,
      user: runtime.state.user,
      requestId: crypto.randomUUID()
    })
    outgoing.writeHead(response.status, {
      ...Object.fromEntries(response.headers),
      'cache-control': 'no-store'
    })
    outgoing.end(Buffer.from(await response.arrayBuffer()))
  } catch (error) {
    const message = error instanceof Error ? error.message : 'local_failure'
    const status = message === 'payload_too_large' ? 413 : 500
    if (status === 500) console.warn('local_backend_error', message.slice(0, 80))
    if (!outgoing.headersSent) json(outgoing, status, { error: status === 413 ? message : 'local_failure' })
    else outgoing.end()
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Local ZeroSphere backend: http://127.0.0.1:${PORT}`)
  console.log('Open /__local/ to switch local accounts. Data lives in memory only.')
})

const stop = () => server.close(() => process.exit(0))
process.once('SIGINT', stop)
process.once('SIGTERM', stop)