'use client'

import React, {
  useRef,
  useEffect,
  useState,
  useImperativeHandle,
  forwardRef,
  useCallback
} from 'react'
import jsPDF from 'jspdf'
import {
  CMYK,
  PaperSize,
  TemplateSpec,
  cmykToRgbString,
  getContrastColor,
  Channel,
  SUMMA_CONFIGS
} from '@/lib/constants'
import { AppSettings, GridCoord } from '../page'

const mmToPx = (mm: number) => mm * 3.7795

interface CanvasBoardProps {
  activePaper: PaperSize
  activeTemplate: TemplateSpec
  baseCmyk: CMYK
  settings: AppSettings
  showSafeZone: boolean
  customOrigin: GridCoord | null
  onOriginChange: (coord: GridCoord) => void
}

export interface CanvasBoardRef {
  exportPdf: (type: 'print' | 'cut') => void
  resetView: () => void
}

interface ColorPatch {
  r: number
  c: number
  cmyk: CMYK
  xMm: number
  yMm: number
  isCenter: boolean
}

const CanvasBoard = forwardRef<CanvasBoardRef, CanvasBoardProps>(
  (props, ref) => {
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const containerRef = useRef<HTMLDivElement>(null)

    const [zoomLevel, setZoomLevel] = useState<number>(0.4)
    const [pan, setPan] = useState({ x: 0, y: 0 })
    const [isDragging, setIsDragging] = useState<boolean>(false)
    const [mouseDownPos, setMouseDownPos] = useState({ x: 0, y: 0 })
    const [dragStart, setDragStart] = useState({ x: 0, y: 0 })
    const [gridData, setGridData] = useState<ColorPatch[]>([])
    const [hoveredPatch, setHoveredPatch] = useState<{ patch: ColorPatch; x: number; y: number } | null>(null)

    // Yeni dinamik margin yapısına göre hesaplama
    const getLayoutSpecs = useCallback(() => {
      const { width, height } = props.activePaper
      const { marginTop, marginBottom, marginSide, type } = props.activeTemplate

      // Temel montaj alanı (Şablonun marginlerine göre)
      let availableWidth = width - marginSide * 2
      let availableHeight = height - (marginTop + marginBottom)

      let summaCfg = null
      if (type === 'summa' || type === 'auto-summa') {
        summaCfg =
          SUMMA_CONFIGS[props.activePaper.id] || SUMMA_CONFIGS['default']

        // Summa krosları için ek güvenlik payı (Dizgi motoruyla senkronize)
        const safetyPadding = summaCfg.markerSize + 2
        const summaAvailW = width - summaCfg.staticSide * 2 - safetyPadding * 2
        const summaAvailH =
          height -
          (summaCfg.staticTop + summaCfg.staticBottom) -
          safetyPadding * 2

        // Hangi alan daha darsa onu kullan (Çakışmayı önlemek için)
        availableWidth = Math.min(availableWidth, summaAvailW)
        availableHeight = Math.min(availableHeight, summaAvailH)
      }

      // İçeriği kağıdın merkezine ortalamak için başlangıç koordinatları
      const originX = (width - availableWidth) / 2
      const originY = (height - availableHeight) / 2

      return { availableWidth, availableHeight, originX, originY, summaCfg }
    }, [props.activePaper, props.activeTemplate])

    const handleAutoFit = useCallback(() => {
      if (!containerRef.current || !props.activePaper) return
      const fitZoom =
        Math.min(
          (containerRef.current.offsetWidth - 80) /
            mmToPx(props.activePaper.width),
          (containerRef.current.offsetHeight - 80) /
            mmToPx(props.activePaper.height)
        ) * 0.95
      setZoomLevel(fitZoom)
      setPan({ x: 0, y: 0 })
    }, [props.activePaper])

    useEffect(() => {
      handleAutoFit()
    }, [handleAutoFit])

    useImperativeHandle(ref, () => ({
      resetView: () => handleAutoFit(),
      exportPdf: (type: 'print' | 'cut') => exportToPdf(type)
    }))

    // Izgara Verisi Hesaplama
    useEffect(() => {
      const { availableWidth, availableHeight, originX, originY } =
        getLayoutSpecs()
      const itemSpace = props.settings.patchSizeMm + props.settings.gapMm

      let rows = 0,
        cols = 0
      if (props.settings.isAutoFit) {
        cols = Math.floor((availableWidth + props.settings.gapMm) / itemSpace)
        rows = Math.floor((availableHeight + props.settings.gapMm) / itemSpace)
      } else {
        rows = props.settings.manualRows
        cols = props.settings.manualCols
      }

      const centerRow = props.customOrigin
        ? Math.min(props.customOrigin.r, rows - 1)
        : Math.floor(rows / 2)
      const centerCol = props.customOrigin
        ? Math.min(props.customOrigin.c, cols - 1)
        : Math.floor(cols / 2)

      const totalGridWidth =
        cols * props.settings.patchSizeMm + (cols - 1) * props.settings.gapMm
      const totalGridHeight =
        rows * props.settings.patchSizeMm + (rows - 1) * props.settings.gapMm

      const startX = originX + (availableWidth - totalGridWidth) / 2
      const startY = originY + (availableHeight - totalGridHeight) / 2

      const newGrid: ColorPatch[] = []
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cc = { ...props.baseCmyk }
          const yD = centerRow - r
          const xD = c - centerCol

          if (yD > 0)
            cc[props.settings.topChannel as Channel] +=
              yD * props.settings.topStep
          if (yD < 0)
            cc[props.settings.bottomChannel as Channel] +=
              Math.abs(yD) * props.settings.bottomStep
          if (xD > 0)
            cc[props.settings.rightChannel as Channel] +=
              xD * props.settings.rightStep
          if (xD < 0)
            cc[props.settings.leftChannel as Channel] +=
              Math.abs(xD) * props.settings.leftStep
          ;(['c', 'm', 'y', 'k'] as Channel[]).forEach(
            k => (cc[k] = Math.max(0, Math.min(100, cc[k])))
          )

          newGrid.push({
            r,
            c,
            cmyk: cc,
            xMm: startX + c * itemSpace,
            yMm: startY + r * itemSpace,
            isCenter: r === centerRow && c === centerCol
          })
        }
      }
      setGridData(newGrid)
    }, [
      props.activePaper,
      props.activeTemplate,
      props.baseCmyk,
      props.settings,
      props.customOrigin,
      getLayoutSpecs
    ])

    const drawCanvas = (ctx: CanvasRenderingContext2D) => {
      const layout = getLayoutSpecs()
      const patchPx = mmToPx(props.settings.patchSizeMm)
      const templateType = props.activeTemplate.type as string

      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)

      // Kırmızı Kesik Çizgili Güvenli Alan
      if (props.showSafeZone) {
        ctx.save()
        const sW = mmToPx(layout.availableWidth)
        const sH = mmToPx(layout.availableHeight)
        const sX = (ctx.canvas.width - sW) / 2
        const sY = (ctx.canvas.height - sH) / 2
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.4)'
        ctx.setLineDash([5, 5])
        ctx.lineWidth = 1
        ctx.strokeRect(sX, sY, sW, sH)
        ctx.restore()
      }

      // Kros Çizimi
      if (
        (templateType === 'summa' || templateType === 'auto-summa') &&
        layout.summaCfg
      ) {
        ctx.save()
        ctx.fillStyle = '#000000'
        const mSize = mmToPx(layout.summaCfg.markerSize)
        const leftX = mmToPx(layout.summaCfg.staticSide)
        const rightX = mmToPx(
          props.activePaper.width -
            layout.summaCfg.staticSide -
            layout.summaCfg.markerSize
        )
        const topY = mmToPx(layout.summaCfg.staticTop)
        const bottomY = mmToPx(
          props.activePaper.height -
            layout.summaCfg.staticBottom -
            layout.summaCfg.markerSize
        )
        const midY = topY + (bottomY - topY) / 2

        ctx.fillRect(leftX, topY, mSize, mSize)
        ctx.fillRect(rightX, topY, mSize, mSize)
        ctx.fillRect(leftX, midY, mSize, mSize)
        ctx.fillRect(rightX, midY, mSize, mSize)
        ctx.fillRect(leftX, bottomY, mSize, mSize)
        ctx.fillRect(rightX, bottomY, mSize, mSize)
        const barH = mmToPx(layout.summaCfg.barHeight)
        const barGap = mmToPx(layout.summaCfg.barGap || 0)
        ctx.fillRect(
          leftX + mSize + barGap,
          bottomY + (mSize - barH) / 2,
          rightX - barGap - (leftX + mSize + barGap),
          barH
        )

        if (templateType === 'auto-summa') {
          const lLen = mmToPx(10)
          const edge = mmToPx(7)
          ctx.strokeStyle = '#000000'
          ctx.lineWidth = mmToPx(0.4)
          const pW = mmToPx(props.activePaper.width)
          const pH = mmToPx(props.activePaper.height)
          const drawL = (
            x1: number,
            y1: number,
            x2: number,
            y2: number,
            x3: number,
            y3: number
          ) => {
            ctx.beginPath()
            ctx.moveTo(x1, y1)
            ctx.lineTo(x2, y2)
            ctx.lineTo(x3, y3)
            ctx.stroke()
          }
          drawL(edge, edge + lLen, edge, edge, edge + lLen, edge)
          drawL(pW - edge, edge + lLen, pW - edge, edge, pW - edge - lLen, edge)
          drawL(edge, pH - edge - lLen, edge, pH - edge, edge + lLen, pH - edge)
          drawL(
            pW - edge,
            pH - edge - lLen,
            pW - edge,
            pH - edge,
            pW - edge - lLen,
            pH - edge
          )
        }
        ctx.restore()
      } else if (templateType === 'plotter') {
        ctx.fillStyle = '#000000'
        const r = mmToPx(5)
        const offset = mmToPx(15)
        const pts = [
          [offset, offset],
          [ctx.canvas.width - offset, offset],
          [offset, ctx.canvas.height - offset],
          [ctx.canvas.width - offset, ctx.canvas.height - offset]
        ]
        pts.forEach(([px, py]) => {
          ctx.beginPath()
          ctx.arc(px as any, py as any, r, 0, 2 * Math.PI)
          ctx.fill()
        })
      }

      // Renk Kutucukları
      gridData.forEach(box => {
        const xPx = mmToPx(box.xMm)
        const yPx = mmToPx(box.yMm)
        ctx.fillStyle = cmykToRgbString(
          box.cmyk.c,
          box.cmyk.m,
          box.cmyk.y,
          box.cmyk.k
        )
        ctx.fillRect(xPx, yPx, patchPx, patchPx)
        if (box.isCenter) {
          ctx.strokeStyle = '#ef4444'
          ctx.lineWidth = 3
          ctx.strokeRect(xPx, yPx, patchPx, patchPx)
        }
        ctx.fillStyle = getContrastColor(
          box.cmyk.c,
          box.cmyk.m,
          box.cmyk.y,
          box.cmyk.k
        )
        const fontSize = mmToPx(Math.min(3, props.settings.patchSizeMm * 0.15))
        ctx.font = `bold ${fontSize}px sans-serif`
        const p = mmToPx(1)
        ctx.fillText(`C:${box.cmyk.c.toFixed(1)}`, xPx + p, yPx + p + fontSize)
        ctx.fillText(
          `M:${box.cmyk.m.toFixed(1)}`,
          xPx + p,
          yPx + p + fontSize * 2.2
        )
        ctx.fillText(
          `Y:${box.cmyk.y.toFixed(1)}`,
          xPx + p,
          yPx + p + fontSize * 3.4
        )
        ctx.fillText(
          `K:${box.cmyk.k.toFixed(1)}`,
          xPx + p,
          yPx + p + fontSize * 4.6
        )
      })
    }

    useEffect(() => {
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      canvas.width = mmToPx(props.activePaper.width)
      canvas.height = mmToPx(props.activePaper.height)
      drawCanvas(ctx)
    }, [gridData, props.showSafeZone, props.activePaper, props.activeTemplate])

    const findPatchAt = (clientX: number, clientY: number) => {
      if (!canvasRef.current) return undefined
      const rect = canvasRef.current.getBoundingClientRect()
      if (!rect.width || !rect.height) return undefined
      const scaleX = canvasRef.current.width / rect.width
      const scaleY = canvasRef.current.height / rect.height
      const xMmClick = ((clientX - rect.left) * scaleX) / 3.7795
      const yMmClick = ((clientY - rect.top) * scaleY) / 3.7795
      return gridData.find(
        b =>
          xMmClick >= b.xMm &&
          xMmClick <= b.xMm + props.settings.patchSizeMm &&
          yMmClick >= b.yMm &&
          yMmClick <= b.yMm + props.settings.patchSizeMm
      )
    }

    const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
      const clickedBox = findPatchAt(e.clientX, e.clientY)
      if (clickedBox) props.onOriginChange({ r: clickedBox.r, c: clickedBox.c })
    }

    const exportToPdf = (type: 'print' | 'cut') => {
      const pdf = new jsPDF({
        orientation:
          props.activePaper.height > props.activePaper.width ? 'p' : 'l',
        unit: 'mm',
        format: [props.activePaper.width, props.activePaper.height]
      })

      const templateType = props.activeTemplate.type as string
      if (templateType === 'summa' || templateType === 'auto-summa') {
        const summaCfg =
          SUMMA_CONFIGS[props.activePaper.id] || SUMMA_CONFIGS['default']
        // @ts-ignore
        pdf.internal.write('0 0 0 1 k')
        const mSize = summaCfg.markerSize
        const leftX = summaCfg.staticSide
        const rightX = props.activePaper.width - summaCfg.staticSide - mSize
        const topY = summaCfg.staticTop
        const bottomY = props.activePaper.height - summaCfg.staticBottom - mSize
        const midY = topY + (bottomY - topY) / 2
        pdf.rect(leftX, topY, mSize, mSize, 'F')
        pdf.rect(rightX, topY, mSize, mSize, 'F')
        pdf.rect(leftX, midY, mSize, mSize, 'F')
        pdf.rect(rightX, midY, mSize, mSize, 'F')
        pdf.rect(leftX, bottomY, mSize, mSize, 'F')
        pdf.rect(rightX, bottomY, mSize, mSize, 'F')
        const barH = summaCfg.barHeight
        const barGap = summaCfg.barGap || 0
        pdf.rect(
          leftX + mSize + barGap,
          bottomY + (mSize - barH) / 2,
          rightX - barGap - (leftX + mSize + barGap),
          barH,
          'F'
        )

        if (templateType === 'auto-summa') {
          const lLen = 10
          const edge = 7
          pdf.setLineWidth(0.2)
          pdf.line(edge, edge + lLen, edge, edge)
          pdf.line(edge, edge, edge + lLen, edge)
          pdf.line(
            props.activePaper.width - edge,
            edge + lLen,
            props.activePaper.width - edge,
            edge
          )
          pdf.line(
            props.activePaper.width - edge,
            edge,
            props.activePaper.width - edge - lLen,
            edge
          )
          pdf.line(
            edge,
            props.activePaper.height - edge - lLen,
            edge,
            props.activePaper.height - edge
          )
          pdf.line(
            edge,
            props.activePaper.height - edge,
            edge + lLen,
            props.activePaper.height - edge
          )
          pdf.line(
            props.activePaper.width - edge,
            props.activePaper.height - edge - lLen,
            props.activePaper.width - edge,
            props.activePaper.height - edge
          )
          pdf.line(
            props.activePaper.width - edge,
            props.activePaper.height - edge,
            props.activePaper.width - edge - lLen,
            props.activePaper.height - edge
          )
        }
      } else if (templateType === 'plotter') {
        // @ts-ignore
        pdf.internal.write('0 0 0 1 k')
        const offset = 15
        const r = 5
        pdf.circle(offset, offset, r, 'F')
        pdf.circle(props.activePaper.width - offset, offset, r, 'F')
        pdf.circle(offset, props.activePaper.height - offset, r, 'F')
        pdf.circle(
          props.activePaper.width - offset,
          props.activePaper.height - offset,
          r,
          'F'
        )
      }

      gridData.forEach(box => {
        if (type === 'print') {
          const c = (box.cmyk.c / 100).toFixed(4),
            m = (box.cmyk.m / 100).toFixed(4)
          const y = (box.cmyk.y / 100).toFixed(4),
            k = (box.cmyk.k / 100).toFixed(4)
          // @ts-ignore
          pdf.internal.write(`${c} ${m} ${y} ${k} k`)
          pdf.rect(
            box.xMm,
            box.yMm,
            props.settings.patchSizeMm,
            props.settings.patchSizeMm,
            'F'
          )
          const textIsWhite = getContrastColor(
            box.cmyk.c, box.cmyk.m, box.cmyk.y, box.cmyk.k
          ) === '#ffffff'
          // Hücre CMYK basıldığı için yazıyı da saf kâğıt beyazı veya K siyahı
          // olarak yaz; her hücrede rengi yeniden ayarla.
          pdf.setTextColor(0, 0, 0, textIsWhite ? 0 : 1)
          pdf.setFont('helvetica', 'bold')
          pdf.setFontSize(Math.min(9, props.settings.patchSizeMm * 0.45))
          const p = 0.8
          const lineHeight = Math.min(3.5, (props.settings.patchSizeMm - 2 * p) / 4)
          pdf.text(`C:${box.cmyk.c.toFixed(1)}`, box.xMm + p, box.yMm + p + lineHeight)
          pdf.text(`M:${box.cmyk.m.toFixed(1)}`, box.xMm + p, box.yMm + p + lineHeight * 2)
          pdf.text(`Y:${box.cmyk.y.toFixed(1)}`, box.xMm + p, box.yMm + p + lineHeight * 3)
          pdf.text(`K:${box.cmyk.k.toFixed(1)}`, box.xMm + p, box.yMm + p + lineHeight * 4)
        } else {
          // @ts-ignore
          pdf.internal.write('0 0 0 1 K')
          pdf.setLineWidth(0.1)
          pdf.rect(
            box.xMm,
            box.yMm,
            props.settings.patchSizeMm,
            props.settings.patchSizeMm,
            'S'
          )
        }
      })
      pdf.save(
        `Sivelor_Skala_${props.activePaper.id}_${type.toUpperCase()}.pdf`
      )
    }

    useEffect(() => {
      const el = containerRef.current
      if (!el) return
      const handleWheel = (e: WheelEvent) => {
        e.preventDefault()
        setZoomLevel(p => Math.min(3, Math.max(0.1, p - e.deltaY * 0.001)))
      }
      el.addEventListener('wheel', handleWheel, { passive: false })
      return () => el.removeEventListener('wheel', handleWheel)
    }, [setZoomLevel])

    return (
      // bg-[#050505] yerine bg-accent/20 eklendi
      <div
        ref={containerRef}
        className='flex-1 overflow-hidden relative w-full h-full flex items-center justify-center bg-accent/20'
        onMouseDown={e => {
          if (e.button === 0) {
            setIsDragging(true)
            setMouseDownPos({ x: e.clientX, y: e.clientY })
            setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y })
          }
        }}
        onMouseMove={e => {
          if (isDragging) {
            setHoveredPatch(null)
            setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y })
          } else if (containerRef.current) {
            const patch = findPatchAt(e.clientX, e.clientY)
            const bounds = containerRef.current.getBoundingClientRect()
            setHoveredPatch(patch ? {
              patch,
              x: Math.max(8, Math.min(e.clientX - bounds.left + 12, bounds.width - 160)),
              y: Math.max(8, Math.min(e.clientY - bounds.top + 12, bounds.height - 64))
            } : null)
          }
        }}
        onMouseLeave={() => { setIsDragging(false); setHoveredPatch(null) }}
        onMouseUp={e => {
          setIsDragging(false)
          if (
            Math.hypot(e.clientX - mouseDownPos.x, e.clientY - mouseDownPos.y) <
            5
          )
            handleCanvasClick(e)
        }}
      >
        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoomLevel})`,
            transformOrigin: 'center center'
          }}
          className='shadow-2xl bg-white'
        >
          <canvas ref={canvasRef} className='block pointer-events-none' />
        </div>
        {hoveredPatch && (
          <div
            className='pointer-events-none absolute z-10 rounded-lg border border-border bg-card px-3 py-2 text-xs font-mono font-semibold text-foreground shadow-lg'
            style={{ left: hoveredPatch.x, top: hoveredPatch.y }}
          >
            C:{hoveredPatch.patch.cmyk.c.toFixed(1)} M:{hoveredPatch.patch.cmyk.m.toFixed(1)}<br />
            Y:{hoveredPatch.patch.cmyk.y.toFixed(1)} K:{hoveredPatch.patch.cmyk.k.toFixed(1)}
          </div>
        )}
      </div>
    )
  }
)

CanvasBoard.displayName = 'CanvasBoard'
export default CanvasBoard
