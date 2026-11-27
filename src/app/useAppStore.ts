import { useSyncExternalStore } from 'react'
import { appStore, type AppSnapshot } from './AppStore'

export function useAppStore<T>(selector: (snapshot: AppSnapshot) => T): T {
  const snapshot = useSyncExternalStore(appStore.subscribe, appStore.getSnapshot, appStore.getSnapshot)
  return selector(snapshot)
}