import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { appStore } from '@/app/AppStore'
import { useAppStore } from '@/app/useAppStore'
import { usePreferences } from '@/app/preferences'
import type { ExerciseKind, ExercisePayload, VisualObject } from '@/domain/types'
import { createId } from '@/domain/seed'
import {
  EXERCISES,
  RepCounter,
  estimateExerciseKcal,
  exerciseById,
  recognitionHint,
  type PosePoint
} from '@/lib/exerciseRecognition'
import {
  cameraFailureMessage,
  createPoseLandmarker,
  openExerciseCamera,
  stopCamera
} from '@/services/poseService'
import { playBurnTone, playCompleteTone } from '@/lib/sound'
import { downloadSlip } from '@/lib/slipImage'
import type { PoseLandmarker } from '@mediapipe/tasks-vision'
import { ReceiptPreview } from '@/components/FoodVisuals'
import { Button } from '@/components/ui'
import shared from '@/styles/shared.module.css'
import styles from './ExercisePage.module.css'

type SessionStatus = 'idle' | 'starting' | 'active' | 'finished'

interface ProofData {
  exercise: ExerciseKind
  date: string
  cameraReps: number
  auxiliaryReps: number
  durationSec: number
  estimatedKcal: number | null
  burnedComponentIds: string[]
  timestamp: string
  payload: ExercisePayload
}

const CONNECTIONS: Array<[number, number]> = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [23, 24],
  [23, 25],
  [25, 27],
  [24, 26],
  [26, 28],
  [11, 23],
  [12, 24],
  [15, 19],
  [16, 20]
]

function drawPose(canvas: HTMLCanvasElement, video: HTMLVideoElement, landmarks: PosePoint[] | null) {
  const width = video.videoWidth
  const height = video.videoHeight
  if (!width || !height) return
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, width, height)
  if (!landmarks) return
  ctx.lineCap = 'round'
  ctx.lineWidth = Math.max(2, width / 420)
  ctx.strokeStyle = 'rgba(111, 233, 189, 0.8)'
  for (const [from, to] of CONNECTIONS) {
    const a = landmarks[from]
    const b = landmarks[to]
    if (!a || !b || (a.visibility ?? 1) < 0.35 || (b.visibility ?? 1) < 0.35) continue
    ctx.beginPath()
    ctx.moveTo(a.x * width, a.y * height)
    ctx.lineTo(b.x * width, b.y * height)
    ctx.stroke()
  }
  for (const [index, point] of landmarks.entries()) {
    if ((point.visibility ?? 1) < 0.35) continue
    const major = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].includes(index)
    ctx.beginPath()
    ctx.arc(point.x * width, point.y * height, major ? 5.5 : 2.8, 0, Math.PI * 2)
    ctx.fillStyle = major ? '#c7ffe9' : 'rgba(255, 212, 120, 0.85)'
    ctx.fill()
  }
}

export function ExercisePage() {
  const today = useAppStore((state) => state.today)
  const summary = useAppStore((state) => state.summary)
  const profile = useAppStore((state) => state.profile)
  const preferences = usePreferences()
  const [selected, setSelected] = useState<ExerciseKind>('seated-raise')
  const [status, setStatus] = useState<SessionStatus>('idle')
  const [cameraReady, setCameraReady] = useState(false)
  const [setupError, setSetupError] = useState('')
  const [hint, setHint] = useState('准备好后开始，摄像头画面不会上传')
  const [cameraReps, setCameraReps] = useState(0)
  const [auxiliaryReps, setAuxiliaryReps] = useState(0)
  const [burnedIds, setBurnedIds] = useState<string[]>([])
  const [flashKey, setFlashKey] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [proof, setProof] = useState<ProofData | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [saveError, setSaveError] = useState('')

  const videoRef = useRef<HTMLVideoElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const landmarkerRef = useRef<PoseLandmarker | null>(null)
  const rafRef = useRef(0)
  const counterRef = useRef<RepCounter | null>(null)
  const activeRef = useRef(false)
  const startAtRef = useRef(0)
  const lastDetectRef = useRef(0)
  const lastHintRef = useRef(0)
  const cameraRepsRef = useRef(0)
  const auxiliaryRef = useRef(0)
  const burnedRef = useRef<string[]>([])
  const availableRef = useRef<VisualObject[]>(summary.visualObjects)
  const noObjectNotifiedRef = useRef(false)
  const eventIdRef = useRef<string | null>(null)
  const startTokenRef = useRef(0)

  availableRef.current = summary.visualObjects

  const definition = exerciseById(selected)
  const totalReps = cameraReps + auxiliaryReps
  const remainingObjects = summary.visualObjects.filter((object) => !burnedIds.includes(object.id))

  const burnNextObject = useCallback((): boolean => {
    const currentBurned = new Set(burnedRef.current)
    const next = availableRef.current.find((object) => !currentBurned.has(object.id))
    if (!next) {
      if (!noObjectNotifiedRef.current) {
        noObjectNotifiedRef.current = true
        appStore.notify('info', '玻璃球里没有可燃烧的成分，运动仍会正常记录')
      }
      return false
    }
    burnedRef.current = [...burnedRef.current, next.id]
    setBurnedIds(burnedRef.current)
    setFlashKey((value) => value + 1)
    playBurnTone(preferences.sound)
    return true
  }, [preferences.sound])

  const addAuxiliary = useCallback(() => {
    if (!activeRef.current) return
    auxiliaryRef.current += 1
    setAuxiliaryReps(auxiliaryRef.current)
    burnNextObject()
  }, [burnNextObject])

  const clearSession = useCallback(() => {
    activeRef.current = false
    cancelAnimationFrame(rafRef.current)
    rafRef.current = 0
    stopCamera(streamRef.current, videoRef.current)
    streamRef.current = null
    landmarkerRef.current?.close()
    landmarkerRef.current = null
    counterRef.current = null
    setCameraReady(false)
    const canvas = overlayRef.current
    if (canvas) {
      const ctx = canvas.getContext('2d')
      ctx?.clearRect(0, 0, canvas.width, canvas.height)
    }
  }, [])

  const saveExercise = async (data: ProofData) => {
    setSaving(true)
    setSaveError('')
    if (!eventIdRef.current) eventIdRef.current = createId()
    try {
      await appStore.addExercise(data.payload, eventIdRef.current)
      setSaved(true)
      appStore.notify('success', '运动记录已保存')
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : '运动记录保存失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  const finishSession = useCallback(() => {
    if (!activeRef.current && status !== 'active') return
    const durationSec = Math.max(1, Math.round((performance.now() - startAtRef.current) / 1000))
    const camera = cameraRepsRef.current
    const auxiliary = auxiliaryRef.current
    const burned = [...burnedRef.current]
    clearSession()
    setElapsed(durationSec)
    setStatus('idle')
    setCameraReps(camera)
    setAuxiliaryReps(auxiliary)

    if (camera + auxiliary <= 0) {
      setHint('没有有效动作，本次不生成运动记录')
      appStore.notify('info', '没有有效动作，本次未写入记录')
      return
    }

    const current = exerciseById(selected)
    const estimated = estimateExerciseKcal(current.met, profile?.weightKg ?? null, durationSec)
    const data: ProofData = {
      exercise: selected,
      date: today,
      cameraReps: camera,
      auxiliaryReps: auxiliary,
      durationSec,
      estimatedKcal: estimated,
      burnedComponentIds: burned,
      timestamp: new Date().toISOString(),
      payload: {
        exerciseType: selected,
        cameraReps: camera,
        auxiliaryReps: auxiliary,
        durationSec,
        met: current.met,
        weightKg: profile?.weightKg ?? null,
        estimatedKcal: estimated,
        burnedComponentIds: burned
      }
    }
    setProof(data)
    setSaved(false)
    setSaveError('')
    eventIdRef.current = null
    setStatus('finished')
    playCompleteTone(preferences.sound)
    void saveExercise(data)
  }, [clearSession, profile?.weightKg, selected, status, today, preferences.sound])

  useEffect(() => {
    return () => {
      startTokenRef.current += 1
      const hadSession = activeRef.current && cameraRepsRef.current + auxiliaryRef.current > 0
      if (hadSession) {
        const durationSec = Math.max(1, Math.round((performance.now() - startAtRef.current) / 1000))
        const current = exerciseById(selected)
        const estimated = estimateExerciseKcal(current.met, profile?.weightKg ?? null, durationSec)
        const payload: ExercisePayload = {
          exerciseType: selected,
          cameraReps: cameraRepsRef.current,
          auxiliaryReps: auxiliaryRef.current,
          durationSec,
          met: current.met,
          weightKg: profile?.weightKg ?? null,
          estimatedKcal: estimated,
          burnedComponentIds: [...burnedRef.current]
        }
        void appStore.addExercise(payload).catch(() => {
          appStore.notify('error', '离开运动页时保存失败，请重新记录')
        })
      }
      activeRef.current = false
      cancelAnimationFrame(rafRef.current)
      stopCamera(streamRef.current, videoRef.current)
      streamRef.current = null
      landmarkerRef.current?.close()
      landmarkerRef.current = null
    }
  }, [profile?.weightKg, selected])

  useEffect(() => {
    if (status !== 'active') return
    const timer = setInterval(() => {
      setElapsed(Math.floor((performance.now() - startAtRef.current) / 1000))
    }, 1000)
    return () => clearInterval(timer)
  }, [status])

  useEffect(() => {
    if (status !== 'active') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat) return
      const target = event.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(target.tagName)) return
      event.preventDefault()
      addAuxiliary()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [status, addAuxiliary])

  const runLoop = () => {
    if (!activeRef.current) return
    const video = videoRef.current
    const overlay = overlayRef.current
    const landmarker = landmarkerRef.current
    const counter = counterRef.current
    if (video && overlay) {
      const now = performance.now()
      if (video.readyState >= 2 && landmarker && counter && now - lastDetectRef.current > 52) {
        lastDetectRef.current = now
        try {
          const result = landmarker.detectForVideo(video, Math.round(now))
          const landmarks = (result.landmarks[0] ?? null) as PosePoint[] | null
          drawPose(overlay, video, landmarks)
          if (landmarks) {
            const completed = counter.push(landmarks, now)
            if (completed) {
              cameraRepsRef.current += 1
              setCameraReps(cameraRepsRef.current)
              burnNextObject()
            }
          }
          if (now - lastHintRef.current > 260) {
            lastHintRef.current = now
            setHint(recognitionHint(selected, landmarks))
          }
        } catch {
          // 个别帧的姿态检测失败不影响后续帧。
        }
      }
    }
    rafRef.current = requestAnimationFrame(runLoop)
  }

  const startSession = async () => {
    if (status === 'starting' || status === 'active') return
    const token = startTokenRef.current + 1
    startTokenRef.current = token
    setStatus('starting')
    setSetupError('')
    setHint('正在启动摄像头与本地姿态模型…')
    setCameraReps(0)
    setAuxiliaryReps(0)
    setBurnedIds([])
    setElapsed(0)
    setProof(null)
    setSaved(false)
    setSaveError('')
    setFlashKey(0)
    cameraRepsRef.current = 0
    auxiliaryRef.current = 0
    burnedRef.current = []
    noObjectNotifiedRef.current = false
    eventIdRef.current = null
    startAtRef.current = performance.now()
    lastDetectRef.current = 0
    lastHintRef.current = 0

    try {
      const video = videoRef.current
      if (!video) throw new DOMException('missing_video', 'NotSupportedError')
      streamRef.current = await openExerciseCamera(video)
      if (startTokenRef.current !== token) {
        stopCamera(streamRef.current, video)
        streamRef.current = null
        return
      }
      setCameraReady(true)
      setHint('正在加载本地姿态模型…')
      try {
        landmarkerRef.current = await createPoseLandmarker()
      } catch {
        stopCamera(streamRef.current, video)
        streamRef.current = null
        setCameraReady(false)
        if (startTokenRef.current !== token) return
        setStatus('idle')
        setSetupError('本地姿态模型没有加载成功。可以重试，或先用空格做明确标记的辅助计数。')
        setHint('摄像头已释放；仅辅助计数也可保存记录')
        return
      }
      if (startTokenRef.current !== token) {
        landmarkerRef.current?.close()
        landmarkerRef.current = null
        stopCamera(streamRef.current, video)
        streamRef.current = null
        return
      }
      counterRef.current = new RepCounter(selected)
      activeRef.current = true
      startAtRef.current = performance.now()
      setStatus('active')
      setHint('把全身放进取景框，完成第一个动作')
      runLoop()
    } catch (error) {
      stopCamera(streamRef.current, videoRef.current)
      streamRef.current = null
      setCameraReady(false)
      if (startTokenRef.current !== token) return
      setStatus('idle')
      setSetupError(cameraFailureMessage(error))
      setHint('摄像头未启用，可改用辅助计数')
    }
  }

  const startAuxiliaryOnly = () => {
    setStatus('active')
    setCameraReady(false)
    setSetupError('')
    setHint('仅辅助计数模式：每次按空格都会明确标记为“辅助”')
    activeRef.current = true
    startAtRef.current = performance.now()
    cameraRepsRef.current = 0
    auxiliaryRef.current = 0
    setCameraReps(0)
    setAuxiliaryReps(0)
    burnedRef.current = []
    setBurnedIds([])
    setElapsed(0)
    setSaved(false)
  }

  const cancelStart = () => {
    startTokenRef.current += 1
    stopCamera(streamRef.current, videoRef.current)
    streamRef.current = null
    setCameraReady(false)
    setStatus('idle')
    setHint('已取消启动，摄像头已释放')
  }

  const changeExercise = (id: ExerciseKind) => {
    if (status === 'active' || status === 'starting') return
    setSelected(id)
    setProof(null)
    setStatus('idle')
    setSetupError('')
    setHint('准备好后开始，摄像头画面不会上传')
  }

  const proofSlip = useMemo(() => {
    if (!proof) return null
    const def = exerciseById(proof.exercise)
    return {
      kicker: 'ZeroSphere / MOVE',
      title: '运动证明',
      subtitle: `${def.name} · ${proof.date.replaceAll('-', '.')}`,
      timestamp: proof.timestamp,
      rows: [
        ['总动作', `${proof.cameraReps + proof.auxiliaryReps} 次`],
        ['摄像头识别', `${proof.cameraReps} 次`],
        ['辅助标记', `${proof.auxiliaryReps} 次`],
        ['时长', `${proof.durationSec} 秒`],
        ['估算消耗', proof.estimatedKcal === null ? '体重未知，不估算' : `约 ${proof.estimatedKcal} kcal`],
        ['燃烧成分', `${proof.burnedComponentIds.length} 个`]
      ] as Array<[string, string]>,
      notes: [
        `项目: ${def.name} · MET ${def.met}`,
        '消耗是按体重、时长和 MET 的近似游戏反馈，不代表精确抵消摄入。',
        '摄像头识别与辅助计数分开统计，不合并伪装成识别结果。'
      ],
      footer: 'movement is proof of effort'
    }
  }, [proof])

  const saveProof = () => {
    if (!proofSlip || !proof) return
    try {
      downloadSlip(proofSlip, `清零球-运动-${proof.date}.png`)
    } catch {
      appStore.notify('error', '运动证明图片生成失败')
    }
  }

  return (
    <section className={shared.page}>
      <header className={shared.pageHeader}>
        <div>
          <p className={shared.eyebrow}>EXERCISE / CAMERA</p>
          <h1>让球里的东西烧起来。</h1>
          <p>摄像头在你的设备上做姿态识别，画面不上传。空格只作为明确标记的辅助计数。</p>
        </div>
        <span className={styles.privacyPill}>本地推理 · 不上传视频</span>
      </header>

      <div className={styles.exerciseChooser} role="radiogroup" aria-label="选择运动项目">
        {EXERCISES.map((exercise, index) => (
          <button
            key={exercise.id}
            type="button"
            role="radio"
            aria-checked={selected === exercise.id}
            className={`${styles.exerciseCard} ${selected === exercise.id ? styles.exerciseActive : ''}`}
            onClick={() => changeExercise(exercise.id)}
            disabled={status === 'active' || status === 'starting'}
          >
            <span className={styles.exerciseIndex}>0{index + 1}</span>
            <span className={styles.exerciseBody}>
              <strong>{exercise.name}</strong>
              <small>{exercise.short}</small>
              <span className={styles.met}>MET {exercise.met}</span>
            </span>
            <span className={styles.exerciseGoal}>目标 {exercise.goalReps}</span>
          </button>
        ))}
      </div>

      {status === 'finished' && proof && proofSlip ? (
        <div className={styles.finishedLayout}>
          <div className={styles.proofStage}>
            <div className={styles.proofSeal} aria-hidden="true">
              <span>{proof.cameraReps + proof.auxiliaryReps}</span>
              次
            </div>
            <ReceiptPreview {...proofSlip} />
          </div>
          <aside className={styles.proofPanel}>
            <span className={styles.kicker}>SESSION CLOSED</span>
            <h2>这次运动已经有证明。</h2>
            <dl className={styles.proofStats}>
              <div><dt>摄像头识别</dt><dd>{proof.cameraReps} 次</dd></div>
              <div><dt>辅助标记</dt><dd>{proof.auxiliaryReps} 次</dd></div>
              <div><dt>时长</dt><dd>{proof.durationSec} 秒</dd></div>
              <div><dt>估算消耗</dt><dd>{proof.estimatedKcal === null ? '未知' : `约 ${proof.estimatedKcal} kcal`}</dd></div>
              <div><dt>燃烧成分</dt><dd>{proof.burnedComponentIds.length} 个</dd></div>
            </dl>
            {saveError ? <p className={styles.saveError} role="alert">{saveError}</p> : null}
            <p className={styles.proofNote}>
              运动消耗只是近似游戏反馈，不宣称精确抵消摄入。辅助计数会一直和摄像头识别分开展示。
            </p>
            <div className={styles.actionRow}>
              {!saved ? (
                <Button onClick={() => void saveExercise(proof)} loading={saving}>
                  重试保存记录
                </Button>
              ) : (
                <span className={styles.savedTag}>✓ 已保存到本机</span>
              )}
              <Button variant="secondary" onClick={saveProof}>保存证明图片</Button>
              <Link className={styles.outlineLink} to="/">回到玻璃球</Link>
              <Button variant="ghost" onClick={startSession}>再来一次</Button>
            </div>
          </aside>
        </div>
      ) : (
        <div className={styles.sessionLayout}>
          <div className={styles.stagePanel}>
            <div className={styles.videoStage}>
              <video ref={videoRef} className={styles.video} playsInline muted />
              <canvas ref={overlayRef} className={styles.overlay} aria-hidden="true" />
              {status !== 'active' ? (
                <div className={styles.stageOverlay}>
                  <span className={styles.stageOrb} aria-hidden="true" />
                  <h2>{status === 'starting' ? '正在准备运动镜头' : definition.name}</h2>
                  <p>
                    {status === 'starting'
                      ? '一旦启动，摄像头画面只在本地用于姿态识别。'
                      : '把设备放在能看见你全身的位置，确认动作要点后开始。'}
                  </p>
                  {setupError ? <p className={styles.setupError} role="alert">{setupError}</p> : null}
                  <div className={styles.actionRow}>
                    {status === 'starting' ? (
                      <Button variant="secondary" onClick={cancelStart}>取消启动</Button>
                    ) : (
                      <>
                        <Button onClick={() => void startSession()}>开启摄像头并开始</Button>
                        <Button variant="secondary" onClick={startAuxiliaryOnly}>仅辅助计数</Button>
                      </>
                    )}
                  </div>
                </div>
              ) : null}
              {status === 'active' ? (
                <>
                  <div className={styles.liveBadge}>
                    <span className={styles.liveDot} />
                    {cameraReady ? '本地姿态识别中' : '仅辅助计数'}
                  </div>
                  <div className={styles.repCounter}>
                    <strong>{totalReps}</strong>
                    <span>次</span>
                  </div>
                  {flashKey > 0 ? <span key={flashKey} className={styles.flame} aria-hidden="true" /> : null}
                  <p className={styles.hintLine} aria-live="polite">{hint}</p>
                </>
              ) : null}
            </div>
            {status === 'active' ? (
              <div className={styles.sessionControls}>
                <div className={styles.sourceStats}>
                  <span><i className={styles.cameraDot} /> 摄像头 {cameraReps}</span>
                  <span><i className={styles.auxDot} /> 辅助 {auxiliaryReps}</span>
                  <span>{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</span>
                </div>
                <div className={styles.actionRow}>
                  <Button variant="secondary" onClick={addAuxiliary}>
                    空格 / 辅助 +1
                  </Button>
                  <Button variant="danger" onClick={finishSession}>
                    结束运动
                  </Button>
                </div>
              </div>
            ) : (
              <div className={styles.cueStrip}>
                {definition.cues.map((cue) => <span key={cue}>{cue}</span>)}
              </div>
            )}
          </div>

          <aside className={styles.sidePanel}>
            <div className={styles.sideSection}>
              <span className={styles.kicker}>WHAT BURNS</span>
              <h3>球内成分</h3>
              <p className={styles.sideText}>每个有效动作会消除一个可视化成分，但不会改写营养记录。</p>
              <div className={styles.objectCloud}>
                {summary.visualObjects.length === 0 ? (
                  <span className={styles.noObjects}>当前球里没有可燃烧成分</span>
                ) : (
                  summary.visualObjects.map((object) => {
                    const burned = burnedIds.includes(object.id)
                    return (
                      <span
                        key={object.id}
                        className={`${styles.objectChip} ${styles[`object_${object.kind}`]} ${burned ? styles.objectBurned : ''}`}
                        title={burned ? '已被本次运动消除' : object.label}
                      />
                    )
                  })
                )}
              </div>
              <div className={styles.burnMeta}>
                <span>已燃烧 {burnedIds.length}</span>
                <span>剩余 {remainingObjects.length}</span>
              </div>
            </div>

            <div className={styles.sideSection}>
              <span className={styles.kicker}>COUNT SOURCE</span>
              <h3>两种来源，分开算</h3>
              <ul className={styles.rules}>
                <li><i className={styles.cameraDot} /> 摄像头识别：姿态完成一个完整动作才计 1 次</li>
                <li><i className={styles.auxDot} /> 空格辅助：不允许伪装成摄像头结果</li>
                <li>半程动作和抖动会被过滤</li>
                <li>结束或离开页面时释放摄像头</li>
              </ul>
            </div>

            <div className={styles.sideSection}>
              <span className={styles.kicker}>SAFETY</span>
              <h3>动作提醒</h3>
              <p className={styles.sideText}>{definition.caution}</p>
              <p className={styles.smallNote}>
                如果你感到疼痛、眩晕或不适，请立即停止。本页不是医疗或康复建议。
                <Link to="/settings#privacy">查看摄像头与隐私说明</Link>
              </p>
            </div>
          </aside>
        </div>
      )}
    </section>
  )
}