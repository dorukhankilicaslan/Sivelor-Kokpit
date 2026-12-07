// apps\panel\app\(dashboard)\numerator\_components\CanvasVector.tsx
'use client'

import React, { useRef, useEffect } from 'react'
import { PaperSize } from '@/lib/constants'
import { UnifiedSpecs } from './VectorApp'
import { calculateLayout, getShapePoints } from '../../imposition/_components/imposition-engine'

interface CanvasVectorProps {
  specs: UnifiedSpecs
  activePaper: PaperSize
  workOrientation: 'portrait' | 'landscape'
  showSafeArea: boolean
  pageIndex: number
}

const mmToPx = (mm: number) => mm * 3.7795

const getFontFamily = (ff: string) => {
  if (ff === 'CustomFont') return 'CustomFont'
  if (ff === 'arial') return 'Arial, sans-serif'
  if (ff === 'times') return '"Times New Roman", Times, serif'
  if (ff === 'courier') return '"Courier New", Courier, monospace'
  return 'Helvetica, Arial, sans-serif'
}

export default function CanvasVector({ specs, activePaper, workOrientation, showSafeArea, pageIndex }: CanvasVectorProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const layout = calculateLayout(specs as any, activePaper, workOrientation)

    canvas.width = mmToPx(layout.paperWidth)
    canvas.height = mmToPx(layout.paperHeight)

    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    if (showSafeArea) {
      ctx.save()
      const sW = mmToPx(layout.availableWidth)
      const sH = mmToPx(layout.availableHeight)
      const sX = (canvas.width - sW) / 2
      const sY = (canvas.height - sH) / 2
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.4)'
      ctx.setLineDash([5, 5])
      ctx.lineWidth = 1
      ctx.strokeRect(sX, sY, sW, sH)
      ctx.fillStyle = 'rgba(239, 68, 68, 0.02)'
      ctx.fillRect(sX, sY, sW, sH)
      ctx.restore()
    }

    const itemsPerPage = layout.cols * layout.rows
    const uniqueNums = Math.max(0, Math.floor((Number(specs.endNum) - Number(specs.startNum)) / (Number(specs.increaseBy) || 1)) + 1)
    const totalItems = uniqueNums * (Number(specs.repeatCount) || 1)
    const totalPrintPages = Math.ceil(totalItems / itemsPerPage)

    const formatNumber = (val: number) => {
      if (specs.noNumbering) return `${specs.prefix || ''}${specs.suffix || ''}`
      let str = val.toString()
      if (specs.paddingMode === 'auto') str = str.padStart(specs.zeroPadding, '0')
      return `${specs.prefix || ''}${str}${specs.suffix || ''}`
    }

    const weightMap: Record<string, string> = { thin: '100', normal: 'normal', semibold: '600', bold: 'bold', 'extra-bold': '800' }

    const align = specs.anchor.includes('L') ? 'left' : specs.anchor.includes('R') ? 'right' : 'center'
    const baseline = specs.anchor.includes('T') ? 'top' : specs.anchor.includes('B') ? 'bottom' : 'middle'

    let ax = layout.itemWidth / 2
    let ay = layout.itemHeight / 2
    if (specs.anchor.includes('L')) ax = 0
    if (specs.anchor.includes('R')) ax = layout.itemWidth
    if (specs.anchor.includes('T')) ay = 0
    if (specs.anchor.includes('B')) ay = layout.itemHeight

    if (layout.cols > 0 && layout.rows > 0) {
      for (let r = 0; r < layout.rows; r++) {
        for (let c = 0; c < layout.cols; c++) {
          const x = layout.startX + c * (layout.itemWidth + layout.gapX)
          const y = layout.startY + r * (layout.itemHeight + layout.gapY)

          const pts = getShapePoints(mmToPx(x), mmToPx(y), mmToPx(layout.itemWidth), mmToPx(layout.itemHeight), mmToPx(specs.cornerRadius || 0)) as any
          ctx.beginPath()
          ctx.moveTo(pts[0].x, pts[0].y)
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
          ctx.closePath()
          ctx.fillStyle = '#f4f4f5'
          ctx.fill()
          ctx.strokeStyle = '#e4e4e7'
          ctx.stroke()

          const itemIdx = specs.orderMode === 'cut_stack' ? (r * layout.cols + c) * totalPrintPages + pageIndex : pageIndex * itemsPerPage + (r * layout.cols + c)

          if (itemIdx < totalItems) {
            ctx.save()
            ctx.translate(mmToPx(x + ax + specs.offsetX), mmToPx(y + ay + specs.offsetY))
            ctx.rotate((Number(specs.textRotation) * Math.PI) / 180)

            const colorC = Number(specs.colorC) / 100, colorM = Number(specs.colorM) / 100, colorY = Number(specs.colorY) / 100, colorK = Number(specs.colorK) / 100
            ctx.fillStyle = `rgb(${Math.round(255 * (1 - colorC) * (1 - colorK))},${Math.round(255 * (1 - colorM) * (1 - colorK))},${Math.round(255 * (1 - colorY) * (1 - colorK))})`

            ctx.font = `${weightMap[specs.fontWeight || 'bold']} ${mmToPx(specs.fontSizePt * 0.3527)}px ${getFontFamily(specs.fontFamily)}`
            ctx.textAlign = align as CanvasTextAlign
            ctx.textBaseline = baseline as CanvasTextBaseline

            const val = Number(specs.startNum) + Math.floor(itemIdx / Number(specs.repeatCount)) * Number(specs.increaseBy)
            const textStr = formatNumber(val);
            if (specs.charSpacing !== 0) {
                let cursorX = 0;
                // Metni karakter karakter çizerek letter-spacing'i visualize et
                for (const char of textStr) {
                    ctx.fillText(char, cursorX, 0);
                    cursorX += ctx.measureText(char).width + mmToPx(specs.charSpacing / 3.7795);
                }
            } else {
                ctx.fillText(textStr, 0, 0);
            }
            
            if (specs.charSpacing > 0) ctx.letterSpacing = `${mmToPx(specs.charSpacing / 3.7795)}px`
            ctx.fillText(textStr, 0, 0)
            ctx.restore()
          }
        }
      }
    }

    if ((specs.templateMode === 'summa' || specs.templateMode === 'auto-summa') && layout.summaCfg) {
      ctx.save()
      ctx.fillStyle = '#000000'
      const mSize = mmToPx(layout.summaCfg.markerSize)
      const leftX = mmToPx(layout.summaCfg.staticSide)
      const rightX = mmToPx(layout.paperWidth - layout.summaCfg.staticSide - layout.summaCfg.markerSize)
      const topY = mmToPx(layout.summaCfg.staticTop)
      const bottomY = mmToPx(layout.paperHeight - layout.summaCfg.staticBottom - layout.summaCfg.markerSize)
      const midY = topY + (bottomY - topY) / 2

      ctx.fillRect(leftX, topY, mSize, mSize)
      ctx.fillRect(rightX, topY, mSize, mSize)
      ctx.fillRect(leftX, midY, mSize, mSize)
      ctx.fillRect(rightX, midY, mSize, mSize)
      ctx.fillRect(leftX, bottomY, mSize, mSize)
      ctx.fillRect(rightX, bottomY, mSize, mSize)

      const barGap = mmToPx(layout.summaCfg.barGap || 0)
      const barH = mmToPx(layout.summaCfg.barHeight)
      ctx.fillRect(leftX + mSize + barGap, bottomY + (mSize - barH) / 2, rightX - barGap - (leftX + mSize + barGap), barH)

      if (specs.templateMode === 'auto-summa') {
        const lLen = mmToPx(Number(specs.autoSummaLength) || 10)
        const edge = mmToPx(Number(specs.autoSummaEdge) || 7)
        ctx.strokeStyle = '#000000'
        ctx.lineWidth = mmToPx(0.3)
        ctx.beginPath()
        ctx.moveTo(edge, edge + lLen)
        ctx.lineTo(edge, edge)
        ctx.lineTo(edge + lLen, edge)
        const pW = mmToPx(layout.paperWidth)
        const pH = mmToPx(layout.paperHeight)
        ctx.moveTo(pW - edge, edge + lLen)
        ctx.lineTo(pW - edge, edge)
        ctx.lineTo(pW - edge - lLen, edge)
        ctx.moveTo(edge, pH - edge - lLen)
        ctx.lineTo(edge, pH - edge)
        ctx.lineTo(edge + lLen, pH - edge)
        ctx.moveTo(pW - edge, pH - edge - lLen)
        ctx.lineTo(pW - edge, pH - edge)
        ctx.lineTo(pW - edge - lLen, pH - edge)
        ctx.stroke()
      }
      ctx.restore()
    }
  }, [specs, activePaper, workOrientation, showSafeArea, pageIndex])

  return <canvas ref={canvasRef} className='block' />
}