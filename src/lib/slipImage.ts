export interface SlipData {
  kicker: string
  title: string
  subtitle: string
  timestamp: string
  rows: Array<[string, string]>
  notes: string[]
  footer: string
}

function drawTornEdge(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, step = 14) {
  ctx.beginPath()
  ctx.moveTo(x, y)
  for (let cursor = 0; cursor <= width; cursor += step) {
    ctx.lineTo(x + cursor, y + (cursor % (step * 2) === 0 ? 3 : -3))
  }
  ctx.lineTo(x + width, y + 30)
  ctx.lineTo(x, y + 30)
  ctx.closePath()
}

export function renderSlip(data: SlipData): HTMLCanvasElement {
  const width = 760
  const padding = 58
  const rowHeight = 38
  const noteHeight = 34
  const height = 360 + data.rows.length * rowHeight + data.notes.length * noteHeight

  const canvas = document.createElement('canvas')
  const scale = 2
  canvas.width = width * scale
  canvas.height = height * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas_unavailable')
  ctx.scale(scale, scale)

  ctx.fillStyle = '#0a1512'
  ctx.fillRect(0, 0, width, height)

  ctx.save()
  ctx.fillStyle = '#f6efe1'
  ctx.shadowColor = 'rgba(0,0,0,0.5)'
  ctx.shadowBlur = 26
  ctx.shadowOffsetY = 12
  ctx.fillRect(padding * 0.55, 26, width - padding * 1.1, height - 54)
  ctx.restore()

  ctx.fillStyle = '#f6efe1'
  drawTornEdge(ctx, padding * 0.55, 23, width - padding * 1.1)
  ctx.fill()

  const left = padding
  const right = width - padding
  ctx.fillStyle = '#15332a'
  ctx.font = '700 12px "Courier New", monospace'
  ctx.textAlign = 'center'
  ctx.fillText(data.kicker.toUpperCase(), width / 2, 72)

  ctx.font = '700 40px "Iowan Old Style", "Noto Serif SC", serif'
  ctx.fillText(data.title, width / 2, 118)

  ctx.font = '15px "Courier New", monospace'
  ctx.fillStyle = '#567068'
  ctx.fillText(data.subtitle, width / 2, 148)

  ctx.setLineDash([5, 5])
  ctx.strokeStyle = '#aaae9d'
  ctx.beginPath()
  ctx.moveTo(left, 178)
  ctx.lineTo(right, 178)
  ctx.stroke()
  ctx.setLineDash([])

  let cursorY = 212
  ctx.font = '13px "Courier New", monospace'
  for (const [label, value] of data.rows) {
    ctx.textAlign = 'left'
    ctx.fillStyle = '#60746c'
    ctx.fillText(label, left, cursorY)
    ctx.textAlign = 'right'
    ctx.fillStyle = '#10281f'
    ctx.font = '700 15px "Courier New", monospace'
    ctx.fillText(value, right, cursorY)
    ctx.font = '13px "Courier New", monospace'
    cursorY += rowHeight
  }

  cursorY += 2
  ctx.setLineDash([3, 5])
  ctx.strokeStyle = '#b8b9a9'
  ctx.beginPath()
  ctx.moveTo(left, cursorY)
  ctx.lineTo(right, cursorY)
  ctx.stroke()
  ctx.setLineDash([])
  cursorY += 30

  ctx.font = '12px "Courier New", monospace'
  ctx.fillStyle = '#7a8277'
  ctx.textAlign = 'left'
  for (const note of data.notes) {
    ctx.fillText(note, left, cursorY)
    cursorY += noteHeight
  }

  ctx.textAlign = 'center'
  ctx.fillStyle = '#61756b'
  ctx.font = '12px "Courier New", monospace'
  ctx.fillText(data.footer, width / 2, height - 64)
  ctx.fillText(data.timestamp.slice(0, 19).replace('T', ' '), width / 2, height - 44)

  ctx.fillStyle = '#f6efe1'
  drawTornEdge(ctx, padding * 0.55, height - 33, width - padding * 1.1)
  ctx.fill()

  return canvas
}

export function slipToDataUrl(data: SlipData): string {
  return renderSlip(data).toDataURL('image/png')
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const link = document.createElement('a')
  link.href = dataUrl
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
}

export function downloadSlip(data: SlipData, filename: string): void {
  downloadDataUrl(slipToDataUrl(data), filename)
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  downloadDataUrl(url, filename)
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}