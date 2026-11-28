import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { appStore } from '@/app/AppStore'
import { useAppStore } from '@/app/useAppStore'
import { setPreferences, usePreferences } from '@/app/preferences'
import { ProfileForm } from '@/components/ProfileForm'
import { Button, Sheet, StatusPill } from '@/components/ui'
import { getDb } from '@/data/db'
import { buildExportBundle, downloadJson } from '@/data/exportRepository'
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
type Tab = 'profile' | 'prefs' | 'sync' | 'data' | 'about'
type InfoKind = 'offline' | 'sources' | 'privacy'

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
  const [tab, setTab] = useState<Tab>('profile')
  const [info, setInfo] = useState<InfoKind | null>(null)

  useEffect(() => {
    if (location.hash === '#privacy') {
      setTab('about')
      setInfo('privacy')
    } else if (location.hash === '#sources') {
      setTab('about')
      setInfo('sources')
    }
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
    <div className={styles.page}>
      <section className={styles.panel} aria-label="设置">
        <header className={styles.header}>
          <h1>设置</h1>
          <StatusPill tone={syncTone(sync.status)}>{syncLabel(sync.status)}</StatusPill>
        </header>

        {error ? (
          <div className={styles.bannerError} role="alert">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)}>关闭</button>
          </div>
        ) : null}
        {notice ? (
          <div className={styles.bannerNotice} role="status">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)}>知道了</button>
          </div>
        ) : null}

        <div className={styles.tabs} role="tablist" aria-label="设置分区">
          {(
            [
              ['profile', '档案'],
              ['prefs', '偏好'],
              ['sync', '同步'],
              ['data', '数据'],
              ['about', '说明']
            ] as Array<[Tab, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className={`${styles.tab} ${tab === value ? styles.tabActive : ''}`}
              onClick={() => setTab(value)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className={styles.body}>
          {tab === 'profile' ? <ProfileForm profile={profile} /> : null}

          {tab === 'prefs' ? (
            <div className={styles.prefList}>
              <div className={styles.prefRow}>
                <div>
                  <strong>减少动效</strong>
                  <p>关闭漂浮与自动过渡。</p>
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
                  <p>计数与完成的提示音。</p>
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
                  <strong>列表视图</strong>
                  <p>今日页用文字列表看成分。</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={preferences.listView}
                  aria-label="列表视图"
                  className={`${styles.switch} ${preferences.listView ? styles.switchOn : ''}`}
                  onClick={() => setPreferences({ listView: !preferences.listView })}
                >
                  <span />
                </button>
              </div>
            </div>
          ) : null}

          {tab === 'sync' ? (
            linked ? (
              <div className={styles.syncBody}>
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
                    <p>已关联 · {new Date(linked.linkedAt).toLocaleDateString('zh-CN')}</p>
                  </div>
                </div>
                <dl className={styles.syncStats}>
                  <div><dt>待上传</dt><dd>{sync.pendingCount}</dd></div>
                  <div><dt>内容不同</dt><dd>{sync.conflictCount}</dd></div>
                </dl>
                {sync.status === 'needs_review' ? (
                  <div className={styles.conflictBox}>
                    <p>云端和本机存在不同版本，本机版本被保留。</p>
                    <Button
                      variant="secondary"
                      onClick={() => void handleAcknowledge()}
                      loading={busy === 'conflict'}
                      disabled={Boolean(busy) && busy !== 'conflict'}
                    >
                      清除提示
                    </Button>
                  </div>
                ) : null}
                <div className={styles.buttonRow}>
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
                  <Button variant="ghost" onClick={() => openConfirm('disable')} disabled={Boolean(busy)}>
                    停用同步
                  </Button>
                </div>
              </div>
            ) : (
              <div className={styles.syncBody}>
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
                    {checkingUser ? '正在检查 Qoder 登录状态…' : '未检测到 Qoder 登录。'}
                  </p>
                )}
                <div className={styles.buttonRow}>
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
              </div>
            )
          ) : null}

          {tab === 'data' ? (
            <div className={styles.dataList}>
              <div className={styles.dataRow}>
                <div>
                  <strong>导出本机 JSON</strong>
                  <small>含档案、事件与快照</small>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => void exportLocal()}
                  loading={busy === 'export-local'}
                  disabled={Boolean(busy) && busy !== 'export-local'}
                >
                  导出
                </Button>
              </div>
              <div className={styles.dataRow}>
                <div>
                  <strong>清空本机数据</strong>
                  <small>云端副本不受影响</small>
                </div>
                <Button variant="danger" onClick={() => openConfirm('clear')} disabled={Boolean(busy)}>
                  清空
                </Button>
              </div>
              {linked ? (
                <div className={styles.dataRow}>
                  <div>
                    <strong>删除云端数据</strong>
                    <small>本机记录保留</small>
                  </div>
                  <Button variant="ghost" onClick={() => openConfirm('delete')} disabled={Boolean(busy)}>
                    删除
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === 'about' ? (
            <div className={styles.infoList}>
              <button type="button" className={styles.infoRow} onClick={() => setInfo('offline')}>
                <span>离线与更新</span>
                <span className={styles.infoArrow} aria-hidden="true">›</span>
              </button>
              <button type="button" className={styles.infoRow} onClick={() => setInfo('sources')}>
                <span>数据来源</span>
                <span className={styles.infoArrow} aria-hidden="true">›</span>
              </button>
              <button type="button" className={styles.infoRow} onClick={() => setInfo('privacy')}>
                <span>隐私与数据</span>
                <span className={styles.infoArrow} aria-hidden="true">›</span>
              </button>
            </div>
          ) : null}
        </div>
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
            <Button variant="ghost" onClick={() => setPreview(null)} disabled={busy === 'merge'}>取消</Button>
            <Button onClick={() => void finishMerge()} loading={busy === 'merge'} disabled={busy === 'merge'}>
              合并并启用同步
            </Button>
          </div>
        }
      >
        {preview ? (
          <div className={styles.previewBody}>
            <p>将以 <strong>{preview.user.displayName}</strong> 的 Qoder 账号关联本机数据。</p>
            <div className={styles.previewGrid}>
              <div>
                <span>本机</span>
                <strong>{preview.local.events} 条事件</strong>
                <small>{preview.local.snapshots} 份快照 · {preview.local.pending} 项待上传</small>
              </div>
              <div>
                <span>云端</span>
                <strong>{preview.cloud.events.length} 条事件</strong>
                <small>
                  {preview.cloud.snapshots.length} 份快照 · {preview.cloud.profile ? '有身体档案' : '无身体档案'}
                </small>
              </div>
            </div>
            <p className={styles.small}>合并过程中会先上传本机待同步项，再拉取云端记录。网络中断时不会清空本机数据。</p>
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
            <Button variant="ghost" onClick={closeConfirm} disabled={Boolean(busy)}>取消</Button>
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
            <span>请输入 <strong>{confirmPhraseRequired}</strong> 继续</span>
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

      <Sheet
        open={info !== null}
        title={info === 'offline' ? '离线与更新' : info === 'sources' ? '数据来源' : '隐私与数据'}
        onClose={() => setInfo(null)}
        footer={<Button onClick={() => setInfo(null)}>关闭</Button>}
      >
        {info === 'offline' ? (
          <div className={styles.infoBody}>
            <p>
              应用壳会缓存到本机，断网时仍能打开并记录；云端函数和条码查询不会被离线缓存。
              新版本准备好时会出现刷新提示，不会在你录入到一半时自动重启。
            </p>
            <p className={styles.small}>
              若 3D 或摄像头不可用，今日页会退回文字列表，运动页可改用明确标记的辅助计数。
            </p>
          </div>
        ) : null}
        {info === 'sources' ? (
          <ul className={styles.sourceList}>
            <li>
              包装食品条码与营养：
              <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">Open Food Facts</a>
              （ODbL，用户可编辑，可能缺字段）。
            </li>
            <li>
              常见食物与菜品：
              <a href="https://fdc.nal.usda.gov" target="_blank" rel="noreferrer">USDA FoodData Central</a>
              （公有领域）与
              <a href="https://data.gov.tw/dataset/8543" target="_blank" rel="noreferrer">台湾卫福部食药署食品营养成分资料集</a>
              （政府资料开放授权条款第 1 版）；未收录的菜名请手动录入。
            </li>
            <li>
              川菜/粤菜 1,000 道：
              <a href="https://doi.org/10.6084/m9.figshare.28457018" target="_blank" rel="noreferrer">Scientific Data 论文配套数据集</a>
              （CC BY 4.0，Figshare 28457018）。折算为 1 人份；原表无糖数据，糖保持未知。
            </li>
            <li>本地姿势识别：MediaPipe Pose Landmarker Lite，模型和 WASM 随应用提供，画面不上传。</li>
            <li>未知的营养、配料和添加剂保持未知，不用估算或语言模型补全。</li>
          </ul>
        ) : null}
        {info === 'privacy' ? (
          <ul className={styles.sourceList}>
            <li>摄像头画面只在设备内由 MediaPipe 处理，视频和关键点不上传；离开运动页立即停止摄像头轨道。</li>
            <li>条码查询只把 8–14 位数字发送到本站同源函数，再查询 Open Food Facts；不发送账号或饮食记录。</li>
            <li>云同步默认关闭。只有你登录、确认合并并启用后，档案、事件和快照才会写入云端；可随时导出或删除。</li>
            <li>本机导出包含档案、日期、事件和快照，不含传输队列与界面状态；本机清空不影响云端，云端删除也不影响其他本机数据。</li>
            <li>服务日志不记录饮食内容、摄像头数据、凭据或完整第三方响应；应用不使用广告追踪。</li>
          </ul>
        ) : null}
      </Sheet>
    </div>
  )
}