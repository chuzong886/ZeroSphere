import { useEffect, useState } from 'react'
import { appStore } from '@/app/AppStore'
import styles from './PWAUpdateBanner.module.css'

type UpdateServiceWorker = (reloadPage?: boolean) => Promise<void>

export function PWAUpdateBanner() {
  const [needRefresh, setNeedRefresh] = useState(false)
  const [offlineReady, setOfflineReady] = useState(false)
  const [updateServiceWorker, setUpdateServiceWorker] = useState<UpdateServiceWorker | null>(null)

  useEffect(() => {
    if (!import.meta.env.PROD) return
    let cancelled = false
    void import('virtual:pwa-register')
      .then(({ registerSW }) => {
        if (cancelled) return
        const update = registerSW({
          immediate: true,
          onNeedRefresh: () => setNeedRefresh(true),
          onOfflineReady: () => setOfflineReady(true)
        })
        setUpdateServiceWorker(() => update)
      })
      .catch(() => {
        // 离线壳注册失败时应用仍可在线使用，不阻断主流程。
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (!needRefresh && !offlineReady) return null

  if (needRefresh) {
    return (
      <div className={styles.banner} role="status" aria-live="polite">
        <span>新版本已准备好。刷新后才会使用新版界面。</span>
        <button type="button" onClick={() => void updateServiceWorker?.(true)}>
          刷新
        </button>
        <button type="button" className={styles.dismiss} onClick={() => setNeedRefresh(false)}>
          稍后
        </button>
      </div>
    )
  }

  return (
    <div className={`${styles.banner} ${styles.quiet}`} role="status" aria-live="polite">
      <span>清零球已可离线打开。记录仍只保存在本机。</span>
      <button type="button" className={styles.dismiss} onClick={() => setOfflineReady(false)}>
        知道了
      </button>
    </div>
  )
}

export function reportOfflineFailure(): void {
  appStore.notify('error', '离线壳未就绪，但今天的记录仍会保存在浏览器中')
}