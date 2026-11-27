import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Route, Routes } from 'react-router-dom'
import { useAppStore } from './app/useAppStore'
import { appStore } from './app/AppStore'
import styles from './App.module.css'
import { PWAUpdateBanner } from './components/PWAUpdateBanner'
import { Toast } from './components/Toast'
import { TodayPage } from './pages/TodayPage'

const FoodPage = lazy(() => import('./pages/FoodPage').then((module) => ({ default: module.FoodPage })))
const ExercisePage = lazy(() =>
  import('./pages/ExercisePage').then((module) => ({ default: module.ExercisePage }))
)
const ArchivePage = lazy(() =>
  import('./pages/ArchivePage').then((module) => ({ default: module.ArchivePage }))
)
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((module) => ({ default: module.SettingsPage }))
)
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((module) => ({ default: module.NotFoundPage }))
)

type IconName = 'today' | 'food' | 'exercise' | 'archive' | 'settings'

function NavIcon({ name }: { name: IconName }) {
  const common = {
    width: 22,
    height: 22,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true
  }
  switch (name) {
    case 'today':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.2" />
          <path d="M6.6 15.8c1.7-2.6 3.2-3.7 5.4-3.7 2.1 0 3.8 1 5.3 3.3" />
          <path d="M8.4 6.5c1.1 1 2.3 1.4 3.6 1.4 1.4 0 2.7-.5 3.8-1.5" />
        </svg>
      )
    case 'food':
      return (
        <svg {...common}>
          <path d="M5 3v7a3 3 0 0 0 6 0V3" />
          <path d="M8 10v11" />
          <path d="M17 3c-1.8 1.4-2.7 3.5-2.7 6.2 0 1.7.9 2.8 2.7 2.8s2.7-1.1 2.7-2.8C19.7 6.5 18.8 4.4 17 3Z" />
          <path d="M17 12v9" />
        </svg>
      )
    case 'exercise':
      return (
        <svg {...common}>
          <path d="M8.5 4.5c0 1.2 1.6 2.4 3.5 2.4s3.5-1.2 3.5-2.4" />
          <path d="M12 7v4" />
          <path d="m12 11-3.4 4.2L7 21" />
          <path d="m12 11 3.4 4.2L17 21" />
          <path d="M8.3 13.5 5 16" />
          <path d="m15.7 13.5 3.3 2.5" />
        </svg>
      )
    case 'archive':
      return (
        <svg {...common}>
          <path d="M4 8.5 12 4l8 4.5-8 4.5-8-4.5Z" />
          <path d="M4 12.2 12 16.7l8-4.5" />
          <path d="M4 15.8 12 20.3l8-4.5" />
        </svg>
      )
    case 'settings':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3.2" />
          <path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1-2.9 2.9-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21h-4v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1-2.9-2.9.1-.1A1.6 1.6 0 0 0 4.6 15a1.6 1.6 0 0 0-1.5-1H3v-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1 2.9-2.9.1.1A1.6 1.6 0 0 0 9 4.6a1.6 1.6 0 0 0 1-1.5V3h4v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1 2.9 2.9-.1.1a1.6 1.6 0 0 0-.3 1.8 1.6 1.6 0 0 0 1.5 1h.1v4h-.1a1.6 1.6 0 0 0-1.5 1Z" />
        </svg>
      )
  }
}

const navItems: Array<{ to: string; label: string; icon: IconName; exact?: boolean }> = [
  { to: '/', label: '今日', icon: 'today', exact: true },
  { to: '/food', label: '进食', icon: 'food' },
  { to: '/exercise', label: '运动', icon: 'exercise' },
  { to: '/archive', label: '历史', icon: 'archive' },
  { to: '/settings', label: '设置', icon: 'settings' }
]

function Splash() {
  return (
    <div className={styles.splash}>
      <div className={styles.splashOrb} aria-hidden="true">
        <span />
      </div>
      <p>清零球</p>
      <span>正在恢复今天的玻璃球…</span>
    </div>
  )
}

export function App() {
  const status = useAppStore((state) => state.status)
  const fatalError = useAppStore((state) => state.error)
  const profile = useAppStore((state) => state.profile)
  const today = useAppStore((state) => state.today)
  const pendingSync = useAppStore((state) => state.sync.pendingCount)
  const [online, setOnline] = useState(() => navigator.onLine)

  useEffect(() => {
    void appStore.initialize()
  }, [])

  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  if (status === 'loading') return <Splash />

  if (status === 'fatal') {
    return (
      <main className={styles.fatal}>
        <span className={styles.fatalMark}>!</span>
        <h1>今天的玻璃球没有打开</h1>
        <p>{fatalError ?? '本地数据暂时不可用。'}</p>
        <button type="button" onClick={() => void appStore.retryInitialize()}>
          重新尝试
        </button>
      </main>
    )
  }

  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#main">
        跳到主要内容
      </a>
      <aside className={styles.rail} aria-label="主导航">
        <Link to="/" className={styles.brand} aria-label="清零球首页">
          <span className={styles.brandOrb} aria-hidden="true" />
          <span className={styles.brandText}>清零球</span>
        </Link>
        <nav className={styles.railNav}>
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.exact}
              className={({ isActive }) => `${styles.railLink} ${isActive ? styles.active : ''}`}
            >
              <NavIcon name={item.icon} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className={styles.railStatus} title={online ? '设备在线' : '设备离线，记录仍会保存在本机'}>
          <span className={`${styles.dot} ${online ? styles.dotOnline : styles.dotOffline}`} />
          <span>{online ? '本机在线' : '离线保存'}</span>
          {pendingSync > 0 ? <span className={styles.syncCount}>{pendingSync}</span> : null}
        </div>
      </aside>

      <div className={styles.content}>
        <header className={styles.topbar}>
          <div className={styles.greeting}>
            <span>{profile ? '今天' : '第一次见面'}</span>
            <strong>{today ? today.replaceAll('-', ' / ') : '正在加载'}</strong>
          </div>
          <div className={styles.topActions}>
            {!online ? <span className={styles.offlineBadge}>离线</span> : null}
            <Link to="/settings" className={styles.avatar} aria-label="打开身体档案与设置">
              {profile ? Math.round(profile.weightKg) : '?'}
            </Link>
          </div>
        </header>

        <main id="main" className={styles.main} tabIndex={-1}>
          <Suspense
            fallback={
              <div className={styles.routeLoading} role="status">
                正在打开这一页…
              </div>
            }
          >
            <Routes>
              <Route path="/" element={<TodayPage />} />
              <Route path="/food" element={<FoodPage />} />
              <Route path="/exercise" element={<ExercisePage />} />
              <Route path="/archive" element={<ArchivePage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </main>

        <nav className={styles.mobileNav} aria-label="移动导航">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.exact}
              className={({ isActive }) => `${styles.mobileLink} ${isActive ? styles.active : ''}`}
            >
              <NavIcon name={item.icon} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <Toast />
        <PWAUpdateBanner />
      </div>
    </div>
  )
}