import { useEffect, useRef, useState } from 'react'
import type { IScannerControls } from '@zxing/browser'
import { Button, Sheet } from './ui'
import styles from './BarcodeScanner.module.css'

const BARCODE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128']
const BARCODE_PATTERN = /^\d{8,14}$/
const CAMERA_CONSTRAINTS: MediaStreamConstraints = {
  video: {
    facingMode: { ideal: 'environment' },
    width: { ideal: 1920 },
    height: { ideal: 1080 }
  },
  audio: false
}

type ScannerStatus = 'starting' | 'scanning' | 'slow' | 'error'

async function createReader() {
  const [{ BrowserMultiFormatReader }, { DecodeHintType, BarcodeFormat }] = await Promise.all([
    import('@zxing/browser'),
    import('@zxing/library')
  ])
  const hints = new Map()
  hints.set(DecodeHintType.TRY_HARDER, true)
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128
  ])
  return new BrowserMultiFormatReader(hints)
}

async function supportedDetectorFormats(): Promise<string[] | null> {
  if (!window.BarcodeDetector) return null
  try {
    const supported = await window.BarcodeDetector.getSupportedFormats()
    const usable = BARCODE_FORMATS.filter((format) => supported.includes(format))
    return usable.length > 0 ? usable : null
  } catch {
    return null
  }
}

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
  const fileRef = useRef<HTMLInputElement>(null)
  const detectedRef = useRef(onDetected)
  const [status, setStatus] = useState<ScannerStatus>('starting')
  const [message, setMessage] = useState('正在请求摄像头…')
  const [restartKey, setRestartKey] = useState(0)
  const [decodingImage, setDecodingImage] = useState(false)

  detectedRef.current = onDetected

  useEffect(() => {
    if (!open) return
    let cancelled = false
    let stream: MediaStream | null = null
    let controls: IScannerControls | null = null
    let scanTimer: ReturnType<typeof setTimeout> | null = null
    let slowTimer: ReturnType<typeof setTimeout> | null = null
    let scanning = false

    setStatus('starting')
    setMessage('正在请求摄像头…')

    const clearTimers = () => {
      if (scanTimer) clearTimeout(scanTimer)
      if (slowTimer) clearTimeout(slowTimer)
      scanTimer = null
      slowTimer = null
    }

    const stopStream = () => {
      if (stream) {
        for (const track of stream.getTracks()) track.stop()
        stream = null
      }
      controls?.stop()
      controls = null
    }

    const fail = (error: unknown) => {
      if (cancelled) return
      scanning = false
      clearTimers()
      const name = error instanceof DOMException ? error.name : ''
      const reason =
        name === 'NotAllowedError'
          ? '摄像头权限被拒绝。请在浏览器地址栏重新允许后重试，或改用键盘输入。'
          : name === 'NotFoundError'
            ? '没有找到可用摄像头。可以改用键盘输入或从图片识别。'
            : name === 'NotReadableError'
              ? '摄像头正被其他程序占用。关闭占用程序后重试。'
              : '摄像头无法启动，请检查权限，或改用键盘输入、图片识别。'
      setStatus('error')
      setMessage(reason)
    }

    const accept = (code: string) => {
      if (cancelled) return
      cancelled = true
      scanning = false
      clearTimers()
      stopStream()
      detectedRef.current(code)
    }

    const armSlowTimer = () => {
      if (slowTimer) clearTimeout(slowTimer)
      slowTimer = setTimeout(() => {
        if (cancelled || !scanning) return
        scanning = false
        setStatus('slow')
        setMessage('还没有识别到条码。可以重试、改用键盘输入，或从相册选一张条码照片。')
      }, 10_000)
    }

    const markScanning = () => {
      if (cancelled) return
      scanning = true
      setStatus('scanning')
      setMessage('把条码放进取景框，保持几秒')
      armSlowTimer()
    }

    const startDetector = async (formats: string[]) => {
      stream = await navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS)
      if (cancelled) {
        stopStream()
        return false
      }
      const video = videoRef.current
      if (!video) {
        stopStream()
        return false
      }
      video.srcObject = stream
      await video.play()
      const detector = new window.BarcodeDetector!({ formats })
      markScanning()
      const scan = async () => {
        if (cancelled || !videoRef.current) return
        try {
          const results = await detector.detect(videoRef.current)
          const code = results.find((item) => BARCODE_PATTERN.test(item.rawValue))?.rawValue
          if (code) {
            accept(code)
            return
          }
        } catch {
          // 单帧识别失败不退出扫描。
        }
        if (!cancelled) scanTimer = setTimeout(scan, 260)
      }
      void scan()
      return true
    }

    const startZxing = async () => {
      const reader = await createReader()
      if (cancelled) return
      stream = await navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS)
      if (cancelled) {
        stopStream()
        return
      }
      const video = videoRef.current
      if (!video) {
        stopStream()
        return
      }
      setMessage('正在启动条码识别…')
      controls = await reader.decodeFromStream(stream, video, (result, error) => {
        if (cancelled) return
        if (result) {
          const text = result.getText()
          if (BARCODE_PATTERN.test(text)) accept(text)
          return
        }
        if (error && error.name !== 'NotFoundException') {
          // 未识别到条码是正常帧，忽略 ZXing 的查找异常。
        }
      })
      if (!cancelled) markScanning()
    }

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('error')
        setMessage('浏览器不支持摄像头访问，可改用键盘输入或图片识别。')
        return
      }
      try {
        const formats = await supportedDetectorFormats()
        if (formats) {
          try {
            await startDetector(formats)
            return
          } catch (error) {
            if (cancelled) return
            stopStream()
            if (error instanceof DOMException && error.name === 'NotAllowedError') {
              fail(error)
              return
            }
          }
        }
        await startZxing()
      } catch (error) {
        fail(error)
      }
    }

    void start()
    return () => {
      cancelled = true
      clearTimers()
      stopStream()
      const video = videoRef.current
      if (video) {
        video.pause()
        video.srcObject = null
      }
    }
  }, [open, restartKey])

  const decodeImage = async (file: File) => {
    setDecodingImage(true)
    setMessage('正在本机识别图片中的条码…')
    const url = URL.createObjectURL(file)
    try {
      const reader = await createReader()
      const result = await reader.decodeFromImageUrl(url)
      const text = result.getText()
      if (BARCODE_PATTERN.test(text)) {
        onDetected(text)
      } else {
        setStatus('slow')
        setMessage('图片里没有 8–14 位商品条码，可以换一张或改用键盘输入。')
      }
    } catch {
      setStatus('slow')
      setMessage('没有从这张图片里识别到条码，可以换一张或改用键盘输入。')
    } finally {
      URL.revokeObjectURL(url)
      setDecodingImage(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const retry = () => {
    setStatus('starting')
    setMessage('正在重新启动摄像头…')
    setRestartKey((key) => key + 1)
  }

  const showFilePicker = () => fileRef.current?.click()

  const actions = (
    <div className={styles.actions}>
      {status === 'error' || status === 'slow' ? (
        <Button variant="secondary" onClick={retry}>
          重试摄像头
        </Button>
      ) : null}
      <Button variant="secondary" onClick={showFilePicker} disabled={decodingImage}>
        {decodingImage ? '识别中…' : '从图片识别'}
      </Button>
      <Button variant="secondary" onClick={onClose}>
        改用键盘输入
      </Button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className={styles.fileInput}
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) void decodeImage(file)
        }}
      />
    </div>
  )

  return (
    <Sheet
      open={open}
      title="扫描包装条码"
      description="识别在本机完成，画面不会上传。"
      onClose={onClose}
      footer={actions}
    >
      <div className={styles.viewport}>
        <video ref={videoRef} playsInline muted className={styles.video} />
        <div className={styles.mask} aria-hidden="true">
          <span className={styles.frame} />
          {status === 'scanning' ? <span className={styles.scanLine} /> : null}
        </div>
        {status !== 'scanning' ? (
          <div className={styles.state} role="status">
            {status === 'starting' ? <span className={styles.spinner} aria-hidden="true" /> : null}
            <p>{message}</p>
          </div>
        ) : null}
      </div>
      <p className={styles.hint} role="status" aria-live="polite">
        {status === 'error' || status === 'slow'
          ? message
          : '支持 EAN-13 / EAN-8 / UPC / Code 128。识别到 8–14 位条码后会自动查询。'}
      </p>
    </Sheet>
  )
}