import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { SceneHost, isWebGLAvailable, type SceneStatus, type VesselId } from '@/web3d/sceneTools'
import { usePreferences } from '@/app/preferences'
import styles from './scene.module.css'

const SceneContext = createContext<SceneHost | null>(null)
const SceneStatusContext = createContext<SceneStatus>({ state: 'idle' })

export function SceneProvider({ children }: { children: ReactNode }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [host, setHost] = useState<SceneHost | null>(null)
  const [status, setStatus] = useState<SceneStatus>({ state: 'idle' })
  const [webgl] = useState(isWebGLAvailable)
  const { reduceMotion } = usePreferences()

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !webgl) return
    const instance = new SceneHost(canvas)
    const off = instance.onStatus(setStatus)
    instance.setReducedMotion(reduceMotion)
    setHost(instance)
    return () => {
      off()
      instance.dispose()
      setHost(null)
    }
    // reduceMotion 由下方独立 effect 同步，避免重建渲染器。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webgl])

  useEffect(() => {
    host?.setReducedMotion(reduceMotion)
  }, [host, reduceMotion])

  return (
    <SceneContext.Provider value={host}>
      <SceneStatusContext.Provider value={status}>
        {webgl ? (
          <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
        ) : (
          <>
            <div className={styles.fallback} aria-hidden="true" />
            <span className={styles.fallbackNote}>当前设备不支持 WebGL，已切换列表视图</span>
          </>
        )}
        {children}
      </SceneStatusContext.Provider>
    </SceneContext.Provider>
  )
}

export function useScene(): SceneHost | null {
  return useContext(SceneContext)
}

export function useSceneStatus(): SceneStatus {
  return useContext(SceneStatusContext)
}

export function useVessel(id: VesselId): SceneStatus {
  const host = useScene()
  const status = useSceneStatus()
  useEffect(() => {
    if (!host) return
    void host.showVessel(id).catch(() => {
      // 加载失败已通过 onStatus 上报，页面据此显示重试。
    })
  }, [host, id])
  return status
}