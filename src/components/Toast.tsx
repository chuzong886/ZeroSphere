import { useAppStore } from '@/app/useAppStore'
import { appStore } from '@/app/AppStore'
import styles from './Toast.module.css'

export function Toast() {
  const toast = useAppStore((state) => state.toast)
  if (!toast) return null
  return (
    <div className={`${styles.toast} ${styles[toast.tone]}`} role="status" aria-live="polite">
      <span className={styles.mark} aria-hidden="true">
        {toast.tone === 'success' ? '✓' : toast.tone === 'error' ? '!' : 'i'}
      </span>
      <span>{toast.text}</span>
      <button type="button" onClick={() => appStore.clearToast()} aria-label="关闭提示">
        ×
      </button>
    </div>
  )
}