import { useSyncExternalStore } from 'react'

export interface Preferences {
  reduceMotion: boolean
  sound: boolean
  listView: boolean
}

const STORAGE_KEY = 'zerosphere.preferences.v1'
const defaults: Preferences = {
  reduceMotion:
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  sound: true,
  listView: false
}

let current: Preferences = readPreferences()
const listeners = new Set<() => void>()

function readPreferences(): Preferences {
  if (typeof localStorage === 'undefined') return { ...defaults }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...defaults }
    const parsed = JSON.parse(raw) as Partial<Preferences>
    return {
      reduceMotion: typeof parsed.reduceMotion === 'boolean' ? parsed.reduceMotion : defaults.reduceMotion,
      sound: typeof parsed.sound === 'boolean' ? parsed.sound : defaults.sound,
      listView: typeof parsed.listView === 'boolean' ? parsed.listView : defaults.listView
    }
  } catch {
    return { ...defaults }
  }
}

export function getPreferences(): Preferences {
  return current
}

export function setPreferences(patch: Partial<Preferences>): void {
  current = { ...current, ...patch }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current))
  } catch {
    // 隐私模式下 localStorage 可能不可写，偏好只在本次会话生效。
  }
  for (const listener of listeners) listener()
}

export function subscribePreferences(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function resetPreferences(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // 存储不可写时没有可清除的持久偏好。
  }
  current = { ...defaults }
  for (const listener of listeners) listener()
}

export function usePreferences(): Preferences {
  return useSyncExternalStore(subscribePreferences, getPreferences, getPreferences)
}