import type { PoseLandmarker } from '@mediapipe/tasks-vision'

const WASM_PATH = `${import.meta.env.BASE_URL}vendor/mediapipe/wasm`
const MODEL_PATH = `${import.meta.env.BASE_URL}vendor/mediapipe/pose_landmarker_lite.task`

let landmarkerPromise: Promise<PoseLandmarker> | null = null

export async function createPoseLandmarker(): Promise<PoseLandmarker> {
  if (landmarkerPromise) return landmarkerPromise
  landmarkerPromise = (async () => {
    const { FilesetResolver, PoseLandmarker: PoseLandmarkerClass } = await import('@mediapipe/tasks-vision')
    const vision = await FilesetResolver.forVisionTasks(WASM_PATH)
    const options = {
      baseOptions: {
        modelAssetPath: MODEL_PATH,
        delegate: 'GPU' as const
      },
      runningMode: 'VIDEO' as const,
      numPoses: 1,
      minPoseDetectionConfidence: 0.55,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5
    }
    try {
      return await PoseLandmarkerClass.createFromOptions(vision, options)
    } catch {
      return await PoseLandmarkerClass.createFromOptions(vision, {
        ...options,
        baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'CPU' }
      })
    }
  })().catch((error) => {
    landmarkerPromise = null
    throw error
  })
  return landmarkerPromise
}

export async function openExerciseCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new DOMException('camera_unsupported', 'NotSupportedError')
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: 'user',
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30, max: 30 }
    },
    audio: false
  })
  video.srcObject = stream
  await video.play()
  return stream
}

export function stopCamera(stream: MediaStream | null, video: HTMLVideoElement | null): void {
  if (stream) for (const track of stream.getTracks()) track.stop()
  if (video) {
    video.pause()
    video.srcObject = null
  }
}

export function cameraFailureMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError') return '摄像头权限被拒绝。允许权限后可以重试，或先用空格做辅助计数。'
  if (name === 'NotFoundError') return '没有找到摄像头。可以先用空格做辅助计数，记录会明确标为辅助。'
  if (name === 'NotReadableError') return '摄像头正在被其他程序占用，关闭占用的程序后再试。'
  if (name === 'NotSupportedError') return '这个浏览器无法访问摄像头。可以先用辅助计数。'
  return '摄像头无法启动。请检查权限，或先用辅助计数。'
}