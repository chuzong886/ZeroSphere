import { useEffect, useRef, useState } from 'react'
import type { IScannerControls } from '@zxing/browser'
import { Button, Sheet } from './ui'
import styles from './BarcodeScanner.module.css'

export function BarcodeScanner({
  open,
  onClose,
  onDetected
}: {
  open: boolean
  onClose: () => void
  onDetected: (code: string) => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const detectedRef = useRef(onDetected)
  const [status, setStatus] = useState<'starting' | 'scanning' | 'error'>('starting')
  const [message, setMessage] = useState('正在请求摄像头…')

  detectedRef.current = onDetected

  useEffect(() => {
    if (!open) return
    let cancelled = false
    let stream: MediaStream | null = null
    let controls: IScannerControls | null = null
    let timer: ReturnType<typeof setTimeout> | null = null

    const fail = (error: unknown) => {
      if (cancelled) return
      const name = error instanceof DOMException ? error.name : ''
      const reason =
        name === 'NotAllowedError'
          ? '摄像头权限被拒绝。请在浏览器地址栏重新允许后重试。'
          : name === 'NotFoundError'
            ? '没有找到可用摄像头。'
            : name === 'NotReadableError'
              ? '摄像头正被其他程序占用。'
              : '摄像头无法启动，请检查权限或改用键盘输入条码。'
      setStatus('error')
      setMessage(reason)
    }

    const accept = (code: string) => {
      if (cancelled) return
      cancelled = true
      if (stream) for (const track of stream.getTracks()) track.stop()
      controls?.stop()
      detectedRef.current(code)
    }

    const start = async () => {
      setStatus('starting')
      setMessage('正在请求摄像头…')
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('error')
        setMessage('浏览器不支持摄像头访问，可改用键盘输入条码。')
        return
      }
      try {
        if (window.BarcodeDetector) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false
          })
          if (cancelled) {
            for (const track of stream.getTracks()) track.stop()
            return
          }
          const video = videoRef.current
          if (!video) return
          video.srcObject = stream
          await video.play()
          const detector = new window.BarcodeDetector({
            formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128']
          })
          setStatus('scanning')
          setMessage('把条码放进取景框，保持几秒')
          const scan = async () => {
            if (cancelled || !videoRef.current) return
            try {
              const results = await detector.detect(videoRef.current)
              const code = results.find((item) => /^\d{8,14}$/.test(item.rawValue))?.rawValue
              if (code) {
                accept(code)
                return
              }
            } catch {
              // 单帧识别失败不退出扫描。
            }
            if (!cancelled) timer = setTimeout(scan, 260)
          }
          void scan()
        } else {
          const { BrowserMultiFormatReader } = await import('@zxing/browser')
          if (cancelled) return
          const video = videoRef.current
          if (!video) return
          setMessage('正在启动条码识别…')
          const reader = new BrowserMultiFormatReader()
          controls = await reader.decodeFromVideoDevice(undefined, video, (result, error) => {
            if (cancelled) return
            if (result) {
              const text = result.getText()
              if (/^\d{8,14}$/.test(text)) accept(text)
              return
            }
            if (error && error.name !== 'NotFoundException') {
              // 未识别到条码是正常帧，忽略 ZXing 的查找异常。
            }
          })
          if (!cancelled) {
            setStatus('scanning')
            setMessage('把条码放进取景框，保持几秒')
          }
        }
      } catch (error) {
        fail(error)
      }
    }

    void start()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      if (stream) for (const track of stream.getTracks()) track.stop()
      controls?.stop()
      const video = videoRef.current
      if (video) {
        video.pause()
        video.srcObject = null
      }
    }
  }, [open])

  return (
    <Sheet
      open={open}
      title="扫描包装条码"
      description="识别在本机完成，画面不会上传。"
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          改用键盘输入
        </Button>
      }
    >
      <div className={styles.viewport}>
        <video ref={videoRef} playsInline muted className={styles.video} />
        <div className={styles.mask} aria-hidden="true">
          <span className={styles.frame} />
          {status === 'scanning' ? <span className={styles.scanLine} /> : null}
        </div>
        {status !== 'scanning' ? (
          <div className={styles.state} role="status">
            <span className={styles.spinner} aria-hidden="true" />
            <p>{message}</p>
          </div>
        ) : null}
      </div>
      <p className={styles.hint} role="status" aria-live="polite">
        {status === 'error' ? message : '支持 EAN-13 / EAN-8 / UPC / Code 128。识别到 8–14 位条码后会自动查询。'}
      </p>
      {status === 'error' ? (
        <div className={styles.errorActions}>
          <Button variant="secondary" onClick={onClose}>
            返回手动输入
          </Button>
        </div>
      ) : null}
    </Sheet>
  )
}