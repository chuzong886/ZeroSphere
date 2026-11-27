import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { appStore } from '@/app/AppStore'
import { useAppStore } from '@/app/useAppStore'
import { setPreferences, usePreferences } from '@/app/preferences'
import { ProfileForm } from '@/components/ProfileForm'
import { Button, Sheet, StatusPill } from '@/components/ui'
import { getDb } from '@/data/db'
import { buildExportBundle, downloadJson } from '@/data/exportRepository'
import { formatChineseDate } from '@/domain/date'
import type { QoderUser } from '@/services/authService'
import {
  SyncAuthError,
  acknowledgeConflicts,
  completeMerge,
  currentQoderUser,
  deleteCloudData,
  disableSync,
  exportCloudData,
  prepareMerge,
  requireSignIn,
  type MergePreview
} from '@/services/syncService'
import shared from '@/styles/shared.module.css'
import styles from './SettingsPage.module.css'

type Busy =
  | 'prepare'
  | 'merge'
  | 'sync'
  | 'export-local'
  | 'export-cloud'
  | 'clear'
  | 'disable'
  | 'delete'
  | 'conflict'
  | null

type ConfirmKind = 'clear' | 'disable' | 'delete'

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '操作没有完成，请稍后再试'
}

function syncTone(status: string): 'neutral' | 'mint' | 'amber' | 'danger' {
  if (status === 'ready') return 'mint'
  if (status === 'needs_review' || status === 'error') return 'danger'
  if (status === 'pending' || status === 'syncing' || status === 'offline') return 'amber'
  return 'neutral'
}

function syncLabel(status: string): string {
  switch (status) {
    case 'ready':
      return '已同步'
    case 'pending':
      return '等待上传'
    case 'syncing':
      return '同步中'
    case 'offline':
      return '离线'
    case 'needs_review':
      return '需要确认'
    case 'error':
      return '同步异常'
    default:
      return '未启用'
  }
}

export function SettingsPage() {
  const profile = useAppStore((state) => state.profile)
  const today = useAppStore((state) => state.today)
  const sync = useAppStore((state) => state.sync)
  const preferences = usePreferences()
  const location = useLocation()
  const [user, setUser] = useState<QoderUser | null>(null)
  const [checkingUser, setCheckingUser] = useState(true)
  const [preview, setPreview] = useState<MergePreview | null>(null)
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null)
  const [confirmPhrase, setConfirmPhrase] = useState('')

  useEffect(() => {
    if (!location.hash) return
    const target = document.getElementById(location.hash.slice(1))
    if (!target) return
    const timer = window.setTimeout(() => {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
    return () => window.clearTimeout(timer)
  }, [location.hash])

  useEffect(() => {
    let cancelled = false
    setCheckingUser(true)
    void currentQoderUser()
      .then((next) => {
        if (!cancelled) setUser(next)
      })
      .finally(() => {
        if (!cancelled) setCheckingUser(false)
      })
    return () => {
      cancelled = true
    }
  }, [sync.status])

  const startMerge = async () => {
    setError(null)
    setNotice(null)
    setBusy('prepare')
    try {
      const next = await prepareMerge(await getDb())
      setPreview(next)
      setUser(next.user)
    } catch (caught) {
      setError(
        caught instanceof SyncAuthError
          ? '需要先登录 Qoder 账号，才能把本机记录合并到云端。'
          : messageOf(caught)
      )
    } finally {
      setBusy(null)
    }
  }

  const finishMerge = async () => {
    if (!preview) return
    setBusy('merge')
    setError(null)
    try {
      const result = await completeMerge(await getDb(), preview)
      setPreview(null)
      await appStore.refreshSync()
      await appStore.reloadAll()
      if (result.uploadError) {
        setNotice(`云端记录已合并，但本机待同步项暂未上传：${result.uploadError}`)
      } else if (result.conflicts > 0) {
        setNotice(`已合并两端记录，保留本机版本，发现 ${result.conflicts} 项内容不同。`)
      } else {
        setNotice('已启用 Qoder 云同步，两端记录已合并。')
      }
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setBusy(null)
    }
  }

  const handleSync = async () => {
    setBusy('sync')
    setError(null)
    setNotice(null)
    try {
      await appStore.syncNow()
    } catch (caught) {
      setError(messageOf(caught))
      if (caught instanceof SyncAuthError) setUser(null)
    } finally {
      setBusy(null)
    }
  }

  const handleAcknowledge = async () => {
    setBusy('conflict')
    setError(null)
    try {
      await acknowledgeConflicts(await getDb())
      await appStore.refreshSync()
      setNotice('已清除冲突提示。本机版本仍然保留。')
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setBusy(null)
    }
  }

  const exportLocal = async () => {
    setBusy('export-local')
    setError(null)
    try {
      const bundle = await buildExportBundle()
      downloadJson(bundle, `zerosphere-local-${today}.json`)
      appStore.notify('success', '本机数据已导出为 JSON')
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setBusy(null)
    }
  }

  const exportCloud = async () => {
    setBusy('export-cloud')
    setError(null)
    try {
      const data = await exportCloudData()
      downloadJson(data, `zerosphere-cloud-${today}.json`)
      setNotice('云端记录已导出。文件包含本账号的档案、事件与每日快照。')
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setBusy(null)
    }
  }

  const openConfirm = (kind: ConfirmKind) => {
    setConfirmPhrase('')
    setError(null)
    setConfirm(kind)
  }

  const closeConfirm = () => {
    if (busy) return
    setConfirm(null)
    setConfirmPhrase('')
  }

  const runConfirmed = async () => {
    if (!confirm) return
    if (confirm !== 'disable' && confirmPhrase.trim() !== (confirm === 'clear' ? '清空' : '删除')) {
      return
    }
    setBusy(confirm)
    setError(null)
    try {
      if (confirm === 'clear') {
        await appStore.clearLocalData()
        setConfirm(null)
      } else if (confirm === 'disable') {
        await disableSync(await getDb())
        await appStore.refreshSync()
        setNotice('已停用云同步。本机记录仍在，之后可以重新登录并合并。')
        setConfirm(null)
      } else {
        const result = await deleteCloudData()
        setConfirm(null)
        setNotice(
          result.partial
            ? `云端数据只完成了部分删除：${result.completed.join('、') || '无'}。请稍后重试。`
            : '云端数据已删除。本机记录不受影响。'
        )
      }
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setBusy(null)
      setConfirmPhrase('')
    }
  }

  const linked = sync.linkedUser
  const showLogin = !linked && !checkingUser
  const confirmTitle =
    confirm === 'clear' ? '清空这台设备的数据' : confirm === 'disable' ? '停用云同步' : '删除云端数据'
  const confirmPhraseRequired = confirm === 'clear' ? '清空' : '删除'

  return (
    <div className={`${shared.page} ${styles.page}`}>
      <header className={shared.pageHeader}>
        <div>
          <p className={shared.eyebrow}>偏好与账号</p>
          <h1>设置</h1>
          <p>
            身体档案只在本机计算。云同步是可选功能，不登录也能完整记录今天和查看历史。
          </p>
        </div>
        <StatusPill tone={syncTone(sync.status)}>{syncLabel(sync.status)}</StatusPill>
      </header>

      {error ? (
        <div className={styles.bannerError} role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
            关闭
          </button>
        </div>
      ) : null}
      {notice ? (
        <div className={styles.bannerNotice} role="status">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)}>
            知道了
          </button>
        </div>
      ) : null}

      <section className={`${shared.card} ${styles.profileCard}`}>
        <div className={shared.sectionTitle}>
          <div>
            <p className={shared.eyebrow}>Body profile</p>
            <h2>身体档案</h2>
          </div>
          {profile ? (
            <span className={shared.pill}>更新于 {formatChineseDate(profile.updatedAt.slice(0, 10))}</span>
          ) : null}
        </div>
        <ProfileForm profile={profile} />
      </section>

      <div className={styles.columns}>
        <section className={`${shared.card} ${styles.prefCard}`}>
          <div className={shared.sectionTitle}>
            <div>
              <p className={shared.eyebrow}>Experience</p>
              <h2>使用偏好</h2>
            </div>
          </div>
          <div className={styles.prefList}>
            <div className={styles.prefRow}>
              <div>
                <strong>减少动效</strong>
                <p>关闭玻璃球漂浮、小票打印和 3D 自动过渡，适合容易眩晕或低性能设备。</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={preferences.reduceMotion}
                aria-label="减少动效"
                className={`${styles.switch} ${preferences.reduceMotion ? styles.switchOn : ''}`}
                onClick={() => setPreferences({ reduceMotion: !preferences.reduceMotion })}
              >
                <span />
              </button>
            </div>
            <div className={styles.prefRow}>
              <div>
                <strong>声音反馈</strong>
                <p>运动计数和完成时有轻微提示音。浏览器禁止自动播放时会保持静音。</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={preferences.sound}
                aria-label="声音反馈"
                className={`${styles.switch} ${preferences.sound ? styles.switchOn : ''}`}
                onClick={() => setPreferences({ sound: !preferences.sound })}
              >
                <span />
              </button>
            </div>
            <div className={styles.prefRow}>
              <div>
                <strong>默认用列表看球内成分</strong>
                <p>今日页优先展示文字列表，不依赖 3D 玻璃球，也更省电。</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={preferences.listView}
                aria-label="默认用列表看球内成分"
                className={`${styles.switch} ${preferences.listView ? styles.switchOn : ''}`}
                onClick={() => setPreferences({ listView: !preferences.listView })}
              >
                <span />
              </button>
            </div>
          </div>
        </section>

        <section className={`${shared.card} ${styles.accountCard}`}>
          <div className={shared.sectionTitle}>
            <div>
              <p className={shared.eyebrow}>Qoder account</p>
              <h2>云同步</h2>
            </div>
            <StatusPill tone={syncTone(sync.status)}>{syncLabel(sync.status)}</StatusPill>
          </div>

          {linked ? (
            <>
              <div className={styles.identity}>
                {linked.avatarUrl ? (
                  <img src={linked.avatarUrl} alt="" width={38} height={38} />
                ) : (
                  <span className={styles.avatarFallback} aria-hidden="true">
                    {linked.displayName.slice(0, 1)}
                  </span>
                )}
                <div>
                  <strong>{linked.displayName}</strong>
                  <p>
                    已关联 · {new Date(linked.linkedAt).toLocaleDateString('zh-CN')}
                  </p>
                </div>
              </div>
              <p className={styles.syncMessage}>{sync.message}</p>
              <dl className={styles.syncStats}>
                <div>
                  <dt>待上传</dt>
                  <dd>{sync.pendingCount}</dd>
                </div>
                <div>
                  <dt>内容不同</dt>
                  <dd>{sync.conflictCount}</dd>
                </div>
              </dl>
              {sync.status === 'needs_review' ? (
                <div className={styles.conflictBox}>
                  <p>云端和本机存在不同版本。为了避免覆盖，本机版本被保留。</p>
                  <Button
                    variant="secondary"
                    onClick={() => void handleAcknowledge()}
                    loading={busy === 'conflict'}
                    disabled={Boolean(busy) && busy !== 'conflict'}
                  >
                    已查看，清除提示
                  </Button>
                </div>
              ) : null}
              <div className={shared.buttonRow}>
                <Button
                  onClick={() => void handleSync()}
                  loading={busy === 'sync'}
                  disabled={Boolean(busy) && busy !== 'sync'}
                >
                  立即同步
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => void exportCloud()}
                  loading={busy === 'export-cloud'}
                  disabled={Boolean(busy) && busy !== 'export-cloud'}
                >
                  导出云端记录
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => openConfirm('disable')}
                  disabled={Boolean(busy)}
                >
                  停用同步
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className={styles.lead}>
                登录 Qoder 账号后，可以把本机饮食与运动记录合并到云端，并在另一台设备继续使用。
                未登录时所有数据只保存在当前浏览器。
              </p>
              {user ? (
                <div className={styles.identity}>
                  <span className={styles.avatarFallback} aria-hidden="true">
                    {user.displayName.slice(0, 1)}
                  </span>
                  <div>
                    <strong>{user.displayName}</strong>
                    <p>已登录，尚未关联云同步</p>
                  </div>
                </div>
              ) : (
                <p className={styles.loginHint}>
                  {checkingUser
                    ? '正在检查 Qoder 登录状态…'
                    : '未检测到 Qoder 登录。登录入口只在部署到 Qoder Sites 后可用。'}
                </p>
              )}
              <div className={shared.buttonRow}>
                <Button
                  onClick={() => void startMerge()}
                  loading={busy === 'prepare'}
                  disabled={Boolean(busy) && busy !== 'prepare'}
                >
                  合并本机记录并启用
                </Button>
                {showLogin && !user ? (
                  <Button variant="secondary" onClick={() => requireSignIn()}>
                    使用 Qoder 账号登录
                  </Button>
                ) : null}
              </div>
              <ul className={styles.factList}>
                <li>同步使用稳定事件 ID 和内容哈希，重复上传不会产生重复记录。</li>
                <li>上传失败时记录留在本机，可稍后重试。</li>
                <li>云端只保存档案、事件和每日快照，不保存摄像头画面。</li>
              </ul>
            </>
          )}
        </section>
      </div>

      <section className={`${shared.card} ${styles.dataCard}`}>
        <div className={shared.sectionTitle}>
          <div>
            <p className={shared.eyebrow}>Local data</p>
            <h2>本机数据</h2>
          </div>
          <span className={shared.pill}>IndexedDB · 当前设备</span>
        </div>
        <div className={styles.dataGrid}>
          <div>
            <strong>可以随时带走</strong>
            <p>
              导出文件包含身体档案、原始事件和每日封存快照。JSON 不加密，请只保存到自己信任的位置。
            </p>
            <Button
              variant="secondary"
              onClick={() => void exportLocal()}
              loading={busy === 'export-local'}
              disabled={Boolean(busy) && busy !== 'export-local'}
            >
              导出本机 JSON
            </Button>
          </div>
          <div>
            <strong>本机是事实来源</strong>
            <p>
              关闭页面或离线不会丢记录。清空本机不会自动删除云端副本；如需彻底删除，请在云同步启用后使用云端删除。
            </p>
            <Button
              variant="danger"
              onClick={() => openConfirm('clear')}
              disabled={Boolean(busy)}
            >
              清空本机数据
            </Button>
          </div>
        </div>
        {linked ? (
          <div className={styles.dangerRow}>
            <div>
              <strong>删除云端副本</strong>
              <p>只删除当前 Qoder 账号下的清零球数据，本机记录仍会保留。</p>
            </div>
            <Button variant="ghost" onClick={() => openConfirm('delete')} disabled={Boolean(busy)}>
              删除云端数据
            </Button>
          </div>
        ) : null}
      </section>

      <div className={styles.columns}>
        <section className={`${shared.card} ${styles.infoCard}`}>
          <p className={shared.eyebrow}>Offline</p>
          <h2>离线与更新</h2>
          <p>
            应用壳会缓存到本机，断网时仍能打开并记录；云端函数和条码查询不会被离线缓存。
            新版本准备好时会出现刷新提示，不会在你录入到一半时自动重启。
          </p>
          <p className={styles.small}>
            若 3D 或摄像头不可用，今日页会退回文字列表，运动页可改用明确标记的辅助计数。
          </p>
        </section>

        <section id="sources" className={`${shared.card} ${styles.infoCard}`}>
          <p className={shared.eyebrow}>Sources</p>
          <h2>数据来源</h2>
          <ul className={styles.sourceList}>
            <li>
              包装食品条码与营养：
              <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">
                Open Food Facts
              </a>
              （ODbL，用户可编辑，可能缺字段）。
            </li>
            <li>
              常见食物参考值：
              <a href="https://fdc.nal.usda.gov" target="_blank" rel="noreferrer">
                USDA FoodData Central
              </a>
              （美国农业部，公有领域）与公开食物参考；未收录的菜名请手动录入。
            </li>
            <li>本地姿势识别：MediaPipe Pose Landmarker Lite，模型和 WASM 随应用提供，画面不上传。</li>
            <li>未知的营养、配料和添加剂保持未知，不用估算或语言模型补全。</li>
          </ul>
          <p className={styles.small}>
            热量与运动消耗只是习惯反馈，不是医学测量，也不代表可以精确抵消摄入。
            如有饮食或运动健康问题，请咨询专业人士。
          </p>
          <p className={styles.small}>
            <Link to="/archive">查看已封存的历史记录</Link>
          </p>
        </section>
      </div>

      <section id="privacy" className={`${shared.card} ${styles.infoCard}`}>
        <p className={shared.eyebrow}>Privacy</p>
        <h2>隐私与你的数据</h2>
        <ul className={styles.sourceList}>
          <li>摄像头画面只在设备内由 MediaPipe 处理，视频和关键点不上传；离开运动页立即停止摄像头轨道。</li>
          <li>条码查询只把 8–14 位数字发送到本站同源函数，再查询 Open Food Facts；不发送账号或饮食记录。</li>
          <li>云同步默认关闭。只有你登录、确认合并并启用后，档案、事件和快照才会写入云端；可随时导出或删除。</li>
          <li>本机导出包含档案、日期、事件和快照，不含传输队列与界面状态；本机清空不影响云端，云端删除也不影响其他本机数据。</li>
          <li>服务日志不记录饮食内容、摄像头数据、凭据或完整第三方响应；应用不使用广告追踪。</li>
        </ul>
        <p className={styles.small}>
          未登录仍可使用全部本机功能。停用同步只解除本机与账号的关联，不会注销 Qoder 会话。
        </p>
      </section>

      <Sheet
        open={preview !== null}
        title="合并本机与云端记录"
        description="不会删除任何一边的数据；相同 ID 只保留一份，内容不同时保留本机版本。"
        onClose={() => {
          if (busy !== 'merge') setPreview(null)
        }}
        footer={
          <div className={styles.sheetFooter}>
            <Button
              variant="ghost"
              onClick={() => setPreview(null)}
              disabled={busy === 'merge'}
            >
              取消
            </Button>
            <Button
              onClick={() => void finishMerge()}
              loading={busy === 'merge'}
              disabled={busy === 'merge'}
            >
              合并并启用同步
            </Button>
          </div>
        }
      >
        {preview ? (
          <div className={styles.previewBody}>
            <p>
              将以 <strong>{preview.user.displayName}</strong> 的 Qoder 账号关联本机数据。
            </p>
            <div className={styles.previewGrid}>
              <div>
                <span>本机</span>
                <strong>{preview.local.events} 条事件</strong>
                <small>
                  {preview.local.snapshots} 份快照 · {preview.local.pending} 项待上传
                </small>
              </div>
              <div>
                <span>云端</span>
                <strong>{preview.cloud.events.length} 条事件</strong>
                <small>
                  {preview.cloud.snapshots.length} 份快照 ·{' '}
                  {preview.cloud.profile ? '有身体档案' : '无身体档案'}
                </small>
              </div>
            </div>
            <p className={styles.small}>
              合并过程中会先上传本机待同步项，再拉取云端记录。网络中断时不会清空本机数据。
            </p>
          </div>
        ) : null}
      </Sheet>

      <Sheet
        open={confirm !== null}
        title={confirmTitle}
        description={
          confirm === 'clear'
            ? '会清空当前浏览器中的档案、事件和每日快照，无法撤销。云端副本不会自动删除。'
            : confirm === 'disable'
              ? '停用后不再上传或下载。本机记录保留，之后可重新登录并合并。'
              : '会删除当前账号的云端档案、事件与快照，无法撤销。本机记录保留。'
        }
        onClose={closeConfirm}
        footer={
          <div className={styles.sheetFooter}>
            <Button variant="ghost" onClick={closeConfirm} disabled={Boolean(busy)}>
              取消
            </Button>
            <Button
              variant={confirm === 'disable' ? 'secondary' : 'danger'}
              onClick={() => void runConfirmed()}
              loading={busy === confirm}
              disabled={
                Boolean(busy) ||
                (confirm !== 'disable' && confirmPhrase.trim() !== confirmPhraseRequired)
              }
            >
              {confirm === 'disable' ? '确认停用' : '确认删除'}
            </Button>
          </div>
        }
      >
        {confirm && confirm !== 'disable' ? (
          <label className={styles.confirmField}>
            <span>
              请输入 <strong>{confirmPhraseRequired}</strong> 继续
            </span>
            <input
              value={confirmPhrase}
              onChange={(event) => setConfirmPhrase(event.target.value)}
              autoComplete="off"
              placeholder={confirmPhraseRequired}
            />
          </label>
        ) : (
          <p className={styles.small}>停用同步不会删除任何本机或云端数据。</p>
        )}
      </Sheet>
    </div>
  )
}