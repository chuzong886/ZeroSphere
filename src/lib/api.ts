export class ApiError extends Error {
  status: number
  code: string
  requestId?: string
  retryable: boolean

  constructor(
    status: number,
    code: string,
    message: string,
    requestId?: string,
    retryable = false
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.requestId = requestId
    this.retryable = retryable
  }
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = 15_000
): Promise<T> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`/functions/v1/app${path}`, {
      ...init,
      credentials: 'same-origin',
      headers: {
        accept: 'application/json',
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...init.headers
      },
      signal: controller.signal
    })
    const raw = await response.text()
    let envelope: unknown = null
    try {
      envelope = raw ? JSON.parse(raw) : null
    } catch {
      throw new ApiError(response.status, 'invalid_response', '服务返回了无法识别的数据')
    }
    const record = (envelope ?? {}) as Record<string, unknown>
    if (!response.ok || record.ok !== true) {
      const error = (record.error ?? {}) as Record<string, unknown>
      const code = typeof error.code === 'string' ? error.code : `http_${response.status}`
      const message =
        typeof error.message === 'string' ? error.message : '服务暂时不可用，请稍后重试'
      throw new ApiError(
        response.status,
        code,
        message,
        typeof error.requestId === 'string' ? error.requestId : undefined,
        response.status >= 500 || response.status === 429
      )
    }
    return record.data as T
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiError(0, 'timeout', '请求超时，请检查网络后重试', undefined, true)
    }
    throw new ApiError(0, 'network_error', '网络连接不可用', undefined, true)
  } finally {
    clearTimeout(timeout)
  }
}