import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BarcodeScanner } from './BarcodeScanner'

const zxing = vi.hoisted(() => ({
  decodeFromStream: vi.fn(),
  decodeFromImageUrl: vi.fn()
}))

vi.mock('@zxing/browser', () => ({
  BrowserMultiFormatReader: class {
    decodeFromStream(...args: unknown[]) {
      return zxing.decodeFromStream(...args)
    }
    decodeFromImageUrl(...args: unknown[]) {
      return zxing.decodeFromImageUrl(...args)
    }
  }
}))

function fakeStream() {
  const stop = vi.fn()
  return { stream: { getTracks: () => [{ stop }] } as unknown as MediaStream, stop }
}

class FakeDetector {
  static formats = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128']
  static getSupportedFormats = vi.fn(async () => FakeDetector.formats)
  detect = vi.fn(async () => [] as Array<{ rawValue: string; format: string }>)
}

describe('BarcodeScanner', () => {
  beforeEach(() => {
    vi.stubGlobal('BarcodeDetector', FakeDetector)
    FakeDetector.formats = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128']
    FakeDetector.getSupportedFormats.mockClear()
    zxing.decodeFromStream.mockReset()
    zxing.decodeFromImageUrl.mockReset()
    HTMLMediaElement.prototype.play = vi.fn(async () => {})
    HTMLMediaElement.prototype.pause = vi.fn()
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn(async () => fakeStream().stream) }
    })
    URL.createObjectURL = vi.fn(() => 'blob:test')
    URL.revokeObjectURL = vi.fn()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('uses BarcodeDetector, detects a code and releases the camera tracks', async () => {
    const stop = vi.fn()
    const getUserMedia = vi.fn(
      async (_constraints: MediaStreamConstraints) =>
        ({ getTracks: () => [{ stop }] }) as unknown as MediaStream
    )
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia }
    })
    class DetectingDetector extends FakeDetector {
      detect = vi.fn(async () => [{ rawValue: '6901234567892', format: 'ean_13' }])
    }
    vi.stubGlobal('BarcodeDetector', DetectingDetector)

    const onDetected = vi.fn()
    render(<BarcodeScanner open onClose={() => {}} onDetected={onDetected} />)

    await waitFor(() => expect(onDetected).toHaveBeenCalledWith('6901234567892'))
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    const constraints = getUserMedia.mock.calls[0][0] as MediaStreamConstraints
    expect(constraints.video).toMatchObject({ facingMode: { ideal: 'environment' } })
    expect(stop).toHaveBeenCalled()
  })

  it('falls back to ZXing when the detector supports no usable barcode format', async () => {
    FakeDetector.formats = []
    zxing.decodeFromStream.mockImplementation(async (_stream, _video, callback) => {
      callback({ getText: () => '6900000000001' }, undefined)
      return { stop: vi.fn() }
    })
    const onDetected = vi.fn()
    render(<BarcodeScanner open onClose={() => {}} onDetected={onDetected} />)

    await waitFor(() => expect(onDetected).toHaveBeenCalledWith('6900000000001'))
    expect(zxing.decodeFromStream).toHaveBeenCalledTimes(1)
  })

  it('shows a permission error instead of scanning forever', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => {
          throw new DOMException('denied', 'NotAllowedError')
        })
      }
    })
    render(<BarcodeScanner open onClose={() => {}} onDetected={() => {}} />)

    expect((await screen.findAllByText(/摄像头权限被拒绝/)).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: '从图片识别' })).toBeTruthy()
  })

  it('decodes a local barcode image without a camera', async () => {
    FakeDetector.formats = []
    const getUserMedia = vi.fn(async () => {
      throw new DOMException('denied', 'NotAllowedError')
    })
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia }
    })
    zxing.decodeFromImageUrl.mockResolvedValue({ getText: () => '6901234567892' })
    const onDetected = vi.fn()
    render(<BarcodeScanner open onClose={() => {}} onDetected={onDetected} />)

    await screen.findAllByText(/摄像头权限被拒绝/)
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File(['image'], 'barcode.png', { type: 'image/png' })
    fireEvent.change(input, { target: { files: [file] } })

    await waitFor(() => expect(onDetected).toHaveBeenCalledWith('6901234567892'))
    expect(URL.createObjectURL).toHaveBeenCalled()
    expect(URL.revokeObjectURL).toHaveBeenCalled()
  })
})