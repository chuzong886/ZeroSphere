export interface QoderUser {
  id: string
  displayName: string
  avatarUrl?: string
}

function normalizeUser(data: unknown): QoderUser | null {
  if (!data || typeof data !== 'object') return null
  const record = data as Record<string, unknown>
  const nested =
    record.user && typeof record.user === 'object'
      ? (record.user as Record<string, unknown>)
      : record
  const id =
    (typeof nested.id === 'string' && nested.id) ||
    (typeof nested.user_id === 'string' && nested.user_id) ||
    (typeof nested.sub === 'string' && nested.sub) ||
    ''
  if (!id) return null
  const displayName =
    (typeof nested.name === 'string' && nested.name) ||
    (typeof nested.display_name === 'string' && nested.display_name) ||
    (typeof nested.nickname === 'string' && nested.nickname) ||
    'Qoder 用户'
  const avatarUrl =
    (typeof nested.avatar_url === 'string' && nested.avatar_url) ||
    (typeof nested.picture === 'string' && nested.picture) ||
    undefined
  return { id, displayName, avatarUrl }
}

export async function getCurrentQoderUser(): Promise<QoderUser | null> {
  try {
    const response = await fetch('/__qoder_auth/me', {
      credentials: 'same-origin',
      headers: { accept: 'application/json' }
    })
    if (!response.ok) return null
    return normalizeUser(await response.json())
  } catch {
    return null
  }
}

export function startQoderSignIn(returnPath = '/settings'): void {
  const path = `/__qoder_auth/start?return_path=${encodeURIComponent(returnPath)}`
  window.location.assign(path)
}