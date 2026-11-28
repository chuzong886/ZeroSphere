import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link } from 'react-router-dom'
import { appStore } from '@/app/AppStore'
import { useAppStore } from '@/app/useAppStore'
import { usePreferences } from '@/app/preferences'
import { useScene, useVessel } from '@/scene/SceneProvider'
import { experimentLimits, type BurnUpdate } from '@/web3d/experiment'
import type { ExerciseKind, ExercisePayload } from '@/domain/types'
import { createId } from '@/domain/seed'
import { visualEnergyKcal } from '@/domain/nutrition'
import {
  EXERCISES,
  RepCounter,
  estimateExerciseRepKcal,
  exerciseById,
  recognitionHint,
  type PosePoint
} from '@/lib/exerciseRecognition'
import { cameraFailureMessage, createPoseLandmarker, openExerciseCamera, stopCamera } from '@/services/poseService'
import { playBurnTone, playCompleteTone } from '@/lib/sound'
import { downloadSlip } from '@/lib/slipImage'
import type { PoseLandmarker } from '@mediapipe/tasks-vision'
import { Button } from '@/components/ui'
import styles from './ExercisePage.module.css'

type SessionStatus = 'idle' | 'starting' | 'active' | 'finishing' | 'finished'

interface ProofData {
  exercise: ExerciseKind
  date: string
  cameraReps: number
  auxiliaryReps: number
  durationSec: number
  estimatedKcal: number | null
  repEnergyKcal: number | null
  burnedComponentIds: string[]
  timestamp: string
  payload: ExercisePayload
}

const CONNECTIONS: Array<[number, number]> = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [23, 24], [23, 25],
  [25, 27], [24, 26], [26, 28], [11, 23], [12, 24], [15, 19], [16, 20]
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
  const host = useScene()
  const vesselStatus = useVessel('planet-ring')
  const [selected, setSelected] = useState<ExerciseKind>('seated-raise')
  const [status, setStatus] = useState<SessionStatus>('idle')
  const [cameraRequested, setCameraRequested] = useState(false)
  const [cameraReady, setCameraReady] = useState(false)
  const [setupError, setSetupError] = useState('')
  const [hint, setHint] = useState('准备好后开始')
  const [cameraReps, setCameraReps] = useState(0)
  const [auxiliaryReps, setAuxiliaryReps] = useState(0)
  const [burnedIds, setBurnedIds] = useState<string[]>([])
  const [flashKey, setFlashKey] = useState(0)
  const [proof, setProof] = useState<ProofData | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [burnRevision, setBurnRevision] = useState(0)
  const [energyKcal, setEnergyKcal] = useState(0)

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
  const burnedGramsRef = useRef<Record<string, number>>({})
  const energyRef = useRef(0)
  const eventIdRef = useRef<string | null>(null)
  const startTokenRef = useRef(0)
  const orbSig = useRef('')
  const orbOrderRef = useRef(new Map<string, number>())

  const definition = exerciseById(selected)
  const totalReps = cameraReps + auxiliaryReps
  const repEnergyKcal = estimateExerciseRepKcal(definition, profile?.weightKg ?? null, profile?.heightCm ?? null)
  const remainingObjects = summary.visualObjects.filter((object) => !burnedIds.includes(object.id))

  const orbReady = Boolean(host) && vesselStatus.state === 'ready'
    && (vesselStatus.vessel === 'planet-ring' || vesselStatus.vessel === 'planet-ring-fire')
  const burnsPending = Boolean(host?.hasPendingBurns)
  useEffect(() => {
    if (!host || !orbReady) return
    const signature = summary.visualObjects.map((o) => `${o.id}:${o.grams}`).join(',')
    if (signature === orbSig.current) return
    orbOrderRef.current.clear()
    let cancelled = false
    void (async () => {
      host.clear()
      host.setLevel(Math.round(Math.min(1, summary.waterMl / (profile?.waterGoalMl ?? 2000)) * 100))
      let total = 0
      for (const object of summary.visualObjects) {
        if (cancelled) return
        if (total >= experimentLimits.maxPieces) break
        const definition = host.ingredientByKind(object.kind)
        if (!definition) continue
        const added = await host.addPiece(
          definition,
          visualEnergyKcal(object.kind, object.grams),
          object.grams
        )
        if (cancelled) return
        if (!added) continue
        const order = host.experiment?.lastAddedOrder
        if (order != null) orbOrderRef.current.set(object.id, order)
        total += 1
      }
      if (!cancelled) orbSig.current = signature
    })()
    return () => {
      cancelled = true
    }
  }, [host, orbReady, summary.visualObjects, summary.waterMl, profile?.waterGoalMl])

  const addExerciseEnergy = useCallback((): boolean => {
    const kcal = estimateExerciseRepKcal(
      exerciseById(selected),
      profile?.weightKg ?? null,
      profile?.heightCm ?? null
    )
    if (kcal === null) return false
    energyRef.current += kcal
    setEnergyKcal(Math.round(energyRef.current * 10) / 10)
    if (!host?.consumeEnergy(kcal)) return false
    setFlashKey((value) => value + 1)
    playBurnTone(preferences.sound)
    return true
  }, [host, preferences.sound, profile?.heightCm, profile?.weightKg, selected])

  useEffect(() => {
    if (!host || vesselStatus.state !== 'ready') return
    return host.onBurnUpdate((update: BurnUpdate | null) => {
      setBurnRevision((value) => value + 1)
      if (!update) return
      const objectId = [...orbOrderRef.current.entries()].find(([, order]) => order === update.order)?.[0]
      const object = summary.visualObjects.find((item) => item.id === objectId)
      if (!objectId || !object) return
      if (update.consumed) {
        burnedGramsRef.current[objectId] = object.grams
        if (!burnedRef.current.includes(objectId)) {
          burnedRef.current = [...burnedRef.current, objectId]
          setBurnedIds(burnedRef.current)
        }
      } else {
        burnedGramsRef.current[objectId] = Math.min(
          object.grams,
          (burnedGramsRef.current[objectId] ?? 0) + update.grams
        )
      }
    })
  }, [host, summary.visualObjects, vesselStatus.state])

  useEffect(() => {
    if (!host || (status !== 'idle' && status !== 'finished') || host.hasPendingBurns) return
    void host.showVessel('planet-ring')
  }, [host, status, burnRevision])

  useEffect(() => () => {
    if (host?.activeVessel === 'planet-ring-fire') void host.showVessel('planet-ring')
  }, [host])

  const addAuxiliary = useCallback(() => {
    if (!activeRef.current) return
    auxiliaryRef.current += 1
    setAuxiliaryReps(auxiliaryRef.current)
    addExerciseEnergy()
  }, [addExerciseEnergy])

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

  const completeSession = useCallback(() => {
    const durationSec = Math.max(1, Math.round((performance.now() - startAtRef.current) / 1000))
    const camera = cameraRepsRef.current
    const auxiliary = auxiliaryRef.current
    const current = exerciseById(selected)
    const repEnergy = estimateExerciseRepKcal(current, profile?.weightKg ?? null, profile?.heightCm ?? null)
    const estimated = repEnergy === null
      ? null
      : Math.round((camera + auxiliary) * repEnergy * 10) / 10
    const data: ProofData = {
      exercise: selected,
      date: today,
      cameraReps: camera,
      auxiliaryReps: auxiliary,
      durationSec,
      estimatedKcal: estimated,
      repEnergyKcal: repEnergy,
      burnedComponentIds: [...burnedRef.current],
      timestamp: new Date().toISOString(),
      payload: {
        exerciseType: selected,
        cameraReps: camera,
        auxiliaryReps: auxiliary,
        durationSec,
        met: current.met,
        weightKg: profile?.weightKg ?? null,
        estimatedKcal: estimated,
        burnedComponentIds: [...burnedRef.current],
        burnedComponentGrams: { ...burnedGramsRef.current }
      }
    }
    setProof(data)
    setSaved(false)
    setSaveError('')
    eventIdRef.current = null
    setStatus('finished')
    playCompleteTone(preferences.sound)
    void saveExercise(data)
  }, [profile?.heightCm, profile?.weightKg, saveExercise, selected, today, preferences.sound])

  const finishSession = useCallback(() => {
    if (!activeRef.current && status !== 'active') return
    const hasReps = cameraRepsRef.current + auxiliaryRef.current > 0
    clearSession()
    setCameraReps(cameraRepsRef.current)
    setAuxiliaryReps(auxiliaryRef.current)
    if (!hasReps) {
      setStatus('idle')
      setHint('没有有效动作，本次不生成运动记录')
      appStore.notify('info', '没有有效动作，本次未写入记录')
      return
    }
    setStatus('finishing')
  }, [clearSession, status])

  useEffect(() => {
    if (status !== 'finishing' || host?.hasPendingBurns) return
    completeSession()
  }, [completeSession, host, status, burnRevision])

  useEffect(() => {
    return () => {
      startTokenRef.current += 1
      const hadSession = activeRef.current && cameraRepsRef.current + auxiliaryRef.current > 0
      if (hadSession) {
        const durationSec = Math.max(1, Math.round((performance.now() - startAtRef.current) / 1000))
        const current = exerciseById(selected)
        const repEnergy = estimateExerciseRepKcal(
          current,
          profile?.weightKg ?? null,
          profile?.heightCm ?? null
        )
        const estimated = repEnergy === null
          ? null
          : Math.round((cameraRepsRef.current + auxiliaryRef.current) * repEnergy * 10) / 10
        const payload: ExercisePayload = {
          exerciseType: selected,
          cameraReps: cameraRepsRef.current,
          auxiliaryReps: auxiliaryRef.current,
          durationSec,
          met: current.met,
          weightKg: profile?.weightKg ?? null,
          estimatedKcal: estimated,
          burnedComponentIds: [...burnedRef.current],
          burnedComponentGrams: { ...burnedGramsRef.current }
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
  }, [profile?.heightCm, profile?.weightKg, selected])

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
              addExerciseEnergy()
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
    setCameraRequested(true)
    flushSync(() => setStatus('starting'))
    setSetupError('')
    setHint('正在启动摄像头与本地姿态模型…')
    setCameraReps(0)
    setAuxiliaryReps(0)
    setBurnedIds([])
    setProof(null)
    setSaved(false)
    setSaveError('')
    setFlashKey(0)
    setEnergyKcal(0)
    cameraRepsRef.current = 0
    auxiliaryRef.current = 0
    energyRef.current = 0
    burnedRef.current = []
    burnedGramsRef.current = {}
    eventIdRef.current = null
    startAtRef.current = performance.now()
    lastDetectRef.current = 0
    lastHintRef.current = 0
    const fireReady = host?.showVessel('planet-ring-fire').catch(() => undefined)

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
        setSetupError('本地姿态模型没有加载成功。可以重试，或先用空格做辅助计数。')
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
      await fireReady
      if (startTokenRef.current !== token) return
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

  const startAuxiliaryOnly = async () => {
    const token = startTokenRef.current + 1
    startTokenRef.current = token
    setCameraRequested(false)
    flushSync(() => setStatus('starting'))
    setSetupError('')
    setHint('正在切换燃烧球…')
    setCameraReps(0)
    setAuxiliaryReps(0)
    setBurnedIds([])
    setProof(null)
    setSaved(false)
    setSaveError('')
    setFlashKey(0)
    setEnergyKcal(0)
    cameraRepsRef.current = 0
    auxiliaryRef.current = 0
    energyRef.current = 0
    burnedRef.current = []
    burnedGramsRef.current = {}
    eventIdRef.current = null
    try {
      await host?.showVessel('planet-ring-fire')
    } catch {
      if (startTokenRef.current !== token) return
      setStatus('idle')
      setSetupError('燃烧球加载失败')
      return
    }
    if (startTokenRef.current !== token) return
    activeRef.current = true
    startAtRef.current = performance.now()
    setStatus('active')
    setHint('仅辅助计数：每次按空格标记为辅助')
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
    setHint('准备好后开始')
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
        ['每次供能', proof.repEnergyKcal === null ? '未知' : `约 ${proof.repEnergyKcal} kcal`],
        ['已燃烧', `${Object.values(proof.payload.burnedComponentGrams ?? {}).reduce((sum, grams) => sum + grams, 0).toFixed(1)} g`]
      ] as Array<[string, string]>,
      notes: [`项目: ${def.name} · MET ${def.met}`],
      footer: '运动记录'
    }
  }, [proof])

  useEffect(() => {
    if (!host) return
    const desktop = window.matchMedia('(min-width: 1024px)')
    const apply = () => {
      const split = desktop.matches && (status === 'active' || status === 'starting')
      host.setViewCenter(split ? 0.25 : null, 0.5, split ? 1.35 : 1)
    }
    apply()
    desktop.addEventListener('change', apply)
    return () => {
      desktop.removeEventListener('change', apply)
      host.setViewCenter(null)
    }
  }, [host, status])

  const saveProof = () => {
    if (!proofSlip || !proof) return
    try {
      downloadSlip(proofSlip, `清零球-运动-${proof.date}.png`)
    } catch {
      appStore.notify('error', '运动证明图片生成失败')
    }
  }

  return (
    <>
      <section
        className={`${styles.panel} ${status === 'starting' || status === 'active' ? styles.panelLive : ''}`}
        aria-label="运动控制"
      >
        <div className={styles.panelHead}>
          <span className={styles.kicker}>运动</span>
          <h1 className={styles.panelTitle}>{definition.name}</h1>
        </div>

        <div className={styles.chooser} role="radiogroup" aria-label="选择运动项目">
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
              </span>
              <span className={styles.exerciseGoal}>MET {exercise.met} · {exercise.goalReps} 次</span>
            </button>
          ))}
        </div>

        {status === 'finished' && proof && proofSlip ? (
          <>
            <div className={styles.proofSeal} aria-hidden="true">
              <span>{proof.cameraReps + proof.auxiliaryReps}</span>
              次
            </div>
            <dl className={styles.proofStats}>
              <div><dt>摄像头识别</dt><dd>{proof.cameraReps} 次</dd></div>
              <div><dt>辅助标记</dt><dd>{proof.auxiliaryReps} 次</dd></div>
              <div><dt>时长</dt><dd>{proof.durationSec} 秒</dd></div>
              <div><dt>估算消耗</dt><dd>{proof.estimatedKcal === null ? '未知' : `约 ${proof.estimatedKcal} kcal`}</dd></div>
              <div><dt>每次供能</dt><dd>{proof.repEnergyKcal === null ? '未知' : `约 ${proof.repEnergyKcal} kcal`}</dd></div>
              <div><dt>已燃烧</dt><dd>{Object.values(proof.payload.burnedComponentGrams ?? {}).reduce((sum, grams) => sum + grams, 0).toFixed(1)} g</dd></div>
            </dl>
            {saveError ? <p className={styles.saveError} role="alert">{saveError}</p> : null}
            <div className={styles.actionRow}>
              {!saved ? (
                <Button onClick={() => void saveExercise(proof)} loading={saving}>重试保存</Button>
              ) : (
                <span className={styles.savedTag}>✓ 已保存</span>
              )}
              <Button variant="secondary" onClick={saveProof}>保存证明</Button>
              <Button variant="ghost" onClick={startSession} disabled={burnsPending || saving}>再来一次</Button>
            </div>
            <Link className={styles.outlineLink} to="/">回到玻璃球</Link>
          </>
        ) : (
          <>
            {(status === 'active' || status === 'starting' || status === 'finishing') && !cameraReady ? (
              <div className={styles.bigCount}>
                <strong>{totalReps}</strong>
                <span>次</span>
              </div>
            ) : null}
            {(status === 'active' || status === 'finishing') && repEnergyKcal !== null ? (
              <p className={styles.energyEstimate}>每次约 {repEnergyKcal} kcal</p>
            ) : null}
            {setupError ? <p className={styles.setupError} role="alert">{setupError}</p> : null}

            <div className={styles.actionRow}>
              {status === 'starting' ? (
                <Button variant="secondary" onClick={cancelStart}>取消启动</Button>
              ) : status === 'finishing' ? (
                <Button variant="danger" loading>结束运动</Button>
              ) : status === 'active' ? (
                <>
                  {!cameraReady ? <Button variant="secondary" onClick={addAuxiliary}>辅助 +1</Button> : null}
                  <Button variant="danger" onClick={finishSession}>结束运动</Button>
                </>
              ) : (
                <>
                  <Button onClick={() => void startSession()}>开启摄像头</Button>
                  <Button variant="secondary" onClick={() => void startAuxiliaryOnly()}>仅辅助计数</Button>
                </>
              )}
            </div>

            {summary.visualObjects.length > 0 ? (
              <div className={styles.compartment}>
                <div className={styles.compartmentHead}>
                  <h3 className={styles.sideTitle}>球内成分</h3>
                  <span className={styles.burnMeta}>剩余 {remainingObjects.length} · 消耗 {energyKcal} kcal</span>
                </div>
                <div className={styles.objectCloud}>
                  {summary.visualObjects.map((object) => {
                    const burned = burnedIds.includes(object.id)
                    return (
                      <span
                        key={object.id}
                        className={`${styles.objectChip} ${styles[`object_${object.kind}`]} ${burned ? styles.objectBurned : ''}`}
                        title={burned ? '已被本次运动燃尽' : object.label}
                      />
                    )
                  })}
                </div>
              </div>
            ) : null}

            <p className={styles.caution}>{definition.caution}</p>
          </>
        )}
      </section>

      {(status === 'starting' && cameraRequested) || (status === 'active' && cameraReady) ? (
        <div className={styles.cameraPort}>
          <video ref={videoRef} className={styles.video} playsInline muted />
          <canvas ref={overlayRef} className={styles.overlay} aria-hidden="true" />
          {status === 'active' ? (
            <>
              <div className={styles.liveBadge}>
                <span className={styles.liveDot} />
                本地姿态识别中
              </div>
              <div className={styles.portCount}>
                <strong>{totalReps}</strong>
                <span>次</span>
              </div>
              {flashKey > 0 ? <span key={flashKey} className={styles.flame} aria-hidden="true" /> : null}
              <p className={styles.portHint} aria-live="polite">{hint}</p>
            </>
          ) : (
            <p className={styles.startingTag} role="status">{hint}</p>
          )}
        </div>
      ) : null}
    </>
  )
}