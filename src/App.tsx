import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Route, Routes } from 'react-router-dom'
import { useAppStore } from './app/useAppStore'
import { appStore } from './app/AppStore'
import { setPreferences, usePreferences } from './app/preferences'
import { SceneProvider, useScene } from './scene/SceneProvider'
import { PWAUpdateBanner } from './components/PWAUpdateBanner'
import { Toast } from './components/Toast'
import { TodayPage } from './pages/TodayPage'
import styles from './App.module.css'

const FoodPage = lazy(() => import('./pages/FoodPage').then((m) => ({ default: m.FoodPage })))
const ExercisePage = lazy(() => import('./pages/ExercisePage').then((m) => ({ default: m.ExercisePage })))
const ArchivePage = lazy(() => import('./pages/ArchivePage').then((m) => ({ default: m.ArchivePage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const NotFoundPage = lazy(() => import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })))

const chapters = [
  { to: '/', num: '01', label: '今日', exact: true },
  { to: '/food', num: '02', label: '进食' },
  { to: '/exercise', num: '03', label: '运动' },
  { to: '/archive', num: '04', label: '历史' },
  { to: '/settings', num: '05', label: '设置' }
]

function ZeroMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <circle cx="16" cy="16" r="11.5" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1.1" />
      <path
        d="M3.6 19.2c3.2-3.4 6-4.9 9.4-4.9 4.1 0 7 2 9.4 5.6 1.3 2 3.3 3.4 6 4.1"
        stroke="currentColor"
        strokeOpacity="0.4"
        strokeWidth="1"
      />
      <circle cx="16" cy="16" r="4" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.1" />
      <circle cx="3.6" cy="19.2" r="1.4" fill="currentColor" />
    </svg>
  )
}

type RailIcon = 'shake' | 'pour' | 'reset' | 'bloom' | 'spin' | 'sound' | 'motion' | 'list' | 'cube' | 'sliders' | 'close'

function Icon({ name }: { name: RailIcon }) {
  const p = {
    width: 20,
    height: 20,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true
  }
  switch (name) {
    case 'shake':
      return (
        <svg {...p}>
          <path d="M3 12h3l2-5 3 10 2.5-7 1.5 2h6" />
        </svg>
      )
    case 'pour':
      return (
        <svg {...p}>
          <path d="M7 3h7l1 5-4 3v6a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-6L5 6z" />
          <path d="M16 13c1.5 1.5 2 3 2 4a2 2 0 0 1-4 0c0-1 .5-2.5 2-4z" />
        </svg>
      )
    case 'reset':
      return (
        <svg {...p}>
          <path d="M3 12a9 9 0 1 0 3-6.7" />
          <path d="M3 4v4h4" />
        </svg>
      )
    case 'bloom':
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="3.4" />
          <path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" />
        </svg>
      )
    case 'spin':
      return (
        <svg {...p}>
          <ellipse cx="12" cy="12" rx="9" ry="3.6" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      )
    case 'sound':
      return (
        <svg {...p}>
          <path d="M4 9v6h4l5 4V5L8 9z" />
          <path d="M16.5 8.5a5 5 0 0 1 0 7" />
        </svg>
      )
    case 'motion':
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      )
    case 'list':
      return (
        <svg {...p}>
          <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
        </svg>
      )
    case 'cube':
      return (
        <svg {...p}>
          <path d="M12 3 4 7v10l8 4 8-4V7z" />
          <path d="M4 7l8 4 8-4M12 11v10" />
        </svg>
      )
    case 'sliders':
      return (
        <svg {...p}>
          <path d="M4 7h7M16 7h4M4 17h4M13 17h7" />
          <circle cx="13.5" cy="7" r="2.2" />
          <circle cx="10.5" cy="17" r="2.2" />
        </svg>
      )
    case 'close':
      return (
        <svg {...p}>
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      )
  }
}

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

function Hud() {
  const today = useAppStore((s) => s.today)
  const profile = useAppStore((s) => s.profile)
  const summary = useAppStore((s) => s.summary)
  const pendingSync = useAppStore((s) => s.sync.pendingCount)
  const prefs = usePreferences()
  const host = useScene()
  const [online, setOnline] = useState(() => navigator.onLine)
  const [bloom, setBloom] = useState(true)
  const [spin, setSpin] = useState(true)
  const [railOpen, setRailOpen] = useState(false)

  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  useEffect(() => {
    host?.setBloom(bloom)
  }, [host, bloom])

  useEffect(() => {
    host?.setSpinPaused(!spin || prefs.reduceMotion)
  }, [host, spin, prefs.reduceMotion])

  const goal = profile?.waterGoalMl ?? 2000
  const ratio = Math.max(0, Math.min(1, summary.waterMl / goal))

  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#main">
        跳到主要内容
      </a>

      <Link to="/" className={styles.brand} aria-label="清零球首页">
        <ZeroMark className={styles.brandMark} />
        <span className={styles.brandWord}>清零球</span>
        <span className={styles.brandAlt}>ZeroSphere</span>
      </Link>

      <section className={styles.statusCard} aria-label="今日状态">
        <div className={styles.statusTop}>
          <span className={styles.dateCode}>{today.replaceAll('-', ' · ')}</span>
          <span className={styles.netState} title={online ? '设备在线' : '设备离线'}>
            <span className={`${styles.dot} ${online ? styles.dotOnline : styles.dotOffline}`} />
            {online ? '在线' : '离线'}
            {pendingSync > 0 ? <span className={styles.syncCount}>{pendingSync}</span> : null}
          </span>
        </div>
        <div className={styles.waterRow}>
          <span className={styles.waterValue}>
            {summary.waterMl}
            <span className={styles.waterGoal}> / {goal} ml</span>
          </span>
        </div>
        <div className={styles.waterBar} role="progressbar" aria-valuenow={summary.waterMl} aria-valuemin={0} aria-valuemax={goal} aria-label="饮水进度">
          <div className={styles.waterFill} style={{ width: `${ratio * 100}%` }} />
        </div>
        <div className={styles.statusFoot}>
          <span className={`num ${styles.statusReps}`}>
            {summary.exerciseReps} 次 · {summary.exerciseCaloriesKcal} kcal
          </span>
          <button
            type="button"
            className={styles.viewToggle}
            onClick={() => setPreferences({ listView: !prefs.listView })}
            aria-pressed={prefs.listView}
            aria-label={prefs.listView ? '切换到立体视图' : '切换到列表视图'}
          >
            <Icon name={prefs.listView ? 'cube' : 'list'} />
            {prefs.listView ? '立体' : '列表'}
          </button>
        </div>
      </section>

      {railOpen ? (
        <div id="scene-rail" className={styles.rail} role="toolbar" aria-label="场景控制">
          <button type="button" className={styles.railBtn} onClick={() => host?.shake(0.14, 0.07)} aria-label="摇一摇" title="摇一摇">
            <Icon name="shake" />
          </button>
          <button type="button" className={styles.railBtn} onClick={() => host?.pour()} aria-label="倾倒" title="倾倒">
            <Icon name="pour" />
          </button>
          <button type="button" className={styles.railBtn} onClick={() => host?.resetCamera()} aria-label="重置视角" title="重置视角">
            <Icon name="reset" />
          </button>
          <span className={styles.railSep} aria-hidden="true" />
          <button
            type="button"
            className={`${styles.railBtn} ${bloom ? styles.railOn : ''}`}
            onClick={() => setBloom((v) => !v)}
            aria-pressed={bloom}
            aria-label="星芒辉光"
            title="星芒辉光"
          >
            <Icon name="bloom" />
          </button>
          <button
            type="button"
            className={`${styles.railBtn} ${spin && !prefs.reduceMotion ? styles.railOn : ''}`}
            onClick={() => setSpin((v) => !v)}
            aria-pressed={spin}
            aria-label="环带自转"
            title="环带自转"
          >
            <Icon name="spin" />
          </button>
          <span className={styles.railSep} aria-hidden="true" />
          <button
            type="button"
            className={`${styles.railBtn} ${prefs.sound ? styles.railOn : ''}`}
            onClick={() => setPreferences({ sound: !prefs.sound })}
            aria-pressed={prefs.sound}
            aria-label="音效"
            title="音效"
          >
            <Icon name="sound" />
          </button>
          <button
            type="button"
            className={`${styles.railBtn} ${prefs.reduceMotion ? styles.railOn : ''}`}
            onClick={() => setPreferences({ reduceMotion: !prefs.reduceMotion })}
            aria-pressed={prefs.reduceMotion}
            aria-label="减少动效"
            title="减少动效"
          >
            <Icon name="motion" />
          </button>
        </div>
      ) : null}

      <main id="main" className={styles.main} tabIndex={-1}>
        <Suspense fallback={<div className={styles.routeLoading} role="status">正在打开这一页…</div>}>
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

      <div className={styles.dock}>
        <nav className={styles.chapters} aria-label="主导航">
          {chapters.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.exact}
              className={({ isActive }) => `${styles.chapter} ${isActive ? styles.chapterActive : ''}`}
            >
              <span className={styles.chapterNum}>{item.num}</span>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <button
          type="button"
          className={styles.railToggle}
          onClick={() => setRailOpen((value) => !value)}
          aria-expanded={railOpen}
          aria-controls="scene-rail"
          aria-label={railOpen ? '收起场景控制' : '展开场景控制'}
          title={railOpen ? '收起场景控制' : '展开场景控制'}
        >
          <Icon name={railOpen ? 'close' : 'sliders'} />
        </button>
      </div>

      <Toast />
      <PWAUpdateBanner />
    </div>
  )
}

export function App() {
  const status = useAppStore((s) => s.status)
  const fatalError = useAppStore((s) => s.error)

  useEffect(() => {
    void appStore.initialize()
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
    <SceneProvider>
      <Hud />
    </SceneProvider>
  )
}