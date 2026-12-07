// apps/panel/app/(dashboard)/imposition/_components/CanvasImposition.tsx
'use client'
import React, { useRef, useEffect, useState, useImperativeHandle, forwardRef, useCallback } from 'react'
import { PaperSize, SUMMA_CONFIGS, PLOTTER_CONFIGS, TEMPLATE_PRESETS } from '@/lib/constants'
import { ImpositionSpecs } from '../types'
import { mmToPx, getRandomColor, calculateLayout, getShapePoints, isSafeCell } from './imposition-engine'
import { createMirroredBleedPdf } from '@/lib/prepress/bleed'
import { ChevronLeft, ChevronRight } from 'lucide-react'

interface CanvasProps {
  specs: ImpositionSpecs
  activePaper: PaperSize
  workOrientation: 'portrait' | 'landscape'
  zoomLevel: number
  setZoomLevel: (z: number | ((prev: number) => number)) => void
  labelSize: number
  onCountChange: (c: number) => void
  showSafeArea: boolean
  showDieCut?: boolean
  currentSheet?: number
  totalSheets?: number
  onNextSheet?: () => void
  onPrevSheet?: () => void
  uploadedPdfData?: { name: string, bytes: Uint8Array, pageCount: number } | null
}

export interface CanvasImpositionRef {
  resetView: () => void
}

const CanvasImposition = forwardRef<CanvasImpositionRef, CanvasProps>((props, ref) => {
    const {
      specs, activePaper, workOrientation, zoomLevel, setZoomLevel, labelSize,
      onCountChange, showSafeArea, showDieCut,
      currentSheet = 0, totalSheets = 1, onNextSheet, onPrevSheet,
      uploadedPdfData
    } = props
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const containerRef = useRef<HTMLDivElement>(null)
    const [pan, setPan] = useState({ x: 0, y: 0 })
    const [isDragging, setIsDragging] = useState(false)
    const [dragStart, setDragStart] = useState({ x: 0, y: 0 })
    const [labels, setLabels] = useState<any[]>([])
    
    const [pdfThumbnails, setPdfThumbnails] = useState<HTMLCanvasElement[] | null>(null)

    const layout = calculateLayout(specs, activePaper, workOrientation)
    const canvasCssWidth = mmToPx(layout.paperWidth)
    const canvasCssHeight = mmToPx(layout.paperHeight)

    const handleAutoFit = useCallback(() => {
      if (!containerRef.current || !activePaper) return
      const fitZoom = Math.min((containerRef.current.offsetWidth - 80) / mmToPx(activePaper.width), (containerRef.current.offsetHeight - 80) / mmToPx(activePaper.height)) * 0.95
      setZoomLevel(fitZoom)
      setPan({ x: 0, y: 0 })
    }, [activePaper, setZoomLevel])

    useEffect(() => {
      handleAutoFit()
      window.addEventListener('resize', handleAutoFit)
      return () => window.removeEventListener('resize', handleAutoFit)
    }, [handleAutoFit])

    useImperativeHandle(ref, () => ({ resetView: () => handleAutoFit() }))

    useEffect(() => {
      if (!uploadedPdfData) { setPdfThumbnails(null); return; }
      let isActive = true;
      const loadPdfThumbs = async () => {
        try {
          const pdfjsLib = await import('pdfjs-dist');
          const loadingTask = pdfjsLib.getDocument({ data: uploadedPdfData.bytes.slice(0) });
          const pdf = await loadingTask.promise;
          const thumbs: HTMLCanvasElement[] = [];
          for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            const viewport = page.getViewport({ scale: 2.0 });
            const canvas = document.createElement('canvas');
            const context = canvas.getContext('2d');
            if (context) {
              canvas.height = viewport.height; canvas.width = viewport.width;
              await page.render({ canvasContext: context, viewport: viewport }).promise;
              thumbs.push(canvas);
            }
          }
          if (isActive) setPdfThumbnails(thumbs);
        } catch (err) { console.error("PDF thumbnail oluşturulamadı", err); }
      };
      loadPdfThumbs();
      return () => { isActive = false; }
    }, [uploadedPdfData])

    // Taşırma (bleed) önizlemesi — prepress modülündeki çalışan yaklaşımın birebir
    // kopyası: createMirroredBleedPdf() ile üretilen (trim + aynalı bleed + offset
    // içe-taşması içeren) sayfa rasterize edilir ve her hücreye TEK PARÇA olarak,
    // clip (trim + gap/2) içinde çizilir. Elle dilim/aynarlama çizimi YOKTUR.
    const bleedMmVal = specs.overrideBleed ? (Number(specs.bleed) || 0) : 0
    const bledCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map())
    const [bledThumb, setBledThumb] = useState<HTMLCanvasElement | null>(null)

    useEffect(() => {
      if (!uploadedPdfData || bleedMmVal <= 0 || currentSheet >= uploadedPdfData.pageCount) {
        setBledThumb(null)
        return
      }
      const key = `${currentSheet}|${bleedMmVal}|${specs.bleedOffset}`
      const cached = bledCacheRef.current.get(key)
      if (cached) { setBledThumb(cached); return }
      let cancelled = false
      ;(async () => {
        try {
          const { PDFDocument } = await import('pdf-lib')
          const srcPdf = await PDFDocument.load(uploadedPdfData.bytes.slice(0))
          const singleDoc = await PDFDocument.create()
          const [copied] = await singleDoc.copyPages(srcPdf, [currentSheet])
          singleDoc.addPage(copied)
          const singleBytes = await singleDoc.save()
          const bledBytes = await createMirroredBleedPdf(singleBytes, bleedMmVal, Number(specs.bleedOffset) || 0)
          const pdfjsLib = await import('pdfjs-dist')
          const pdf = await pdfjsLib.getDocument({ data: bledBytes.slice(0) }).promise
          const page = await pdf.getPage(1)
          const viewport = page.getViewport({ scale: 2.0 })
          const cnv = document.createElement('canvas')
          cnv.width = viewport.width; cnv.height = viewport.height
          const c2 = cnv.getContext('2d')
          if (!c2 || cancelled) return
          c2.fillStyle = '#ffffff'; c2.fillRect(0, 0, cnv.width, cnv.height)
          await page.render({ canvasContext: c2, viewport }).promise
          if (cancelled) return
          bledCacheRef.current.set(key, cnv)
          setBledThumb(cnv)
        } catch (err) { console.error('Bleed önizleme üretilemedi', err) }
      })()
      return () => { cancelled = true }
    }, [uploadedPdfData, currentSheet, bleedMmVal, specs.bleedOffset, specs.overrideBleed])

    const drawDieCutOnCanvas = (ctx: CanvasRenderingContext2D) => {
      if (!layout || layout.cols <= 0 || layout.rows <= 0) return
      const rPx = Math.min(mmToPx(Number(specs.cornerRadius) || 0), mmToPx(layout.itemWidth) / 2, mmToPx(layout.itemHeight) / 2)

      if (rPx <= 0) {
        const hSegments = new Map<string, { start: number; end: number }[]>()
        const vSegments = new Map<string, { start: number; end: number }[]>()
        for (let r = 0; r < layout.rows; r++) {
          for (let c = 0; c < layout.cols; c++) {
            if (!isSafeCell(r, c, layout, specs)) continue
            const x = layout.startX + c * (layout.itemWidth + layout.gapX)
            const y = layout.startY + r * (layout.itemHeight + layout.gapY)
            const xPx = mmToPx(x); const yPx = mmToPx(y)
            const wPx = mmToPx(layout.itemWidth); const hPx = mmToPx(layout.itemHeight)
            const y1Key = yPx.toFixed(4); if (!hSegments.has(y1Key)) hSegments.set(y1Key, []); hSegments.get(y1Key)!.push({ start: xPx, end: xPx + wPx })
            const y2Key = (yPx + hPx).toFixed(4); if (!hSegments.has(y2Key)) hSegments.set(y2Key, []); hSegments.get(y2Key)!.push({ start: xPx, end: xPx + wPx })
            const x1Key = xPx.toFixed(4); if (!vSegments.has(x1Key)) vSegments.set(x1Key, []); vSegments.get(x1Key)!.push({ start: yPx, end: yPx + hPx })
            const x2Key = (xPx + wPx).toFixed(4); if (!vSegments.has(x2Key)) vSegments.set(x2Key, []); vSegments.get(x2Key)!.push({ start: yPx, end: yPx + hPx })
          }
        }
        const mergeIntervals = (intervals: { start: number; end: number }[]) => {
          if (!intervals.length) return []
          intervals.sort((a, b) => a.start - b.start)
          const merged = [intervals[0]!]
          for (let i = 1; i < intervals.length; i++) {
            const cur = intervals[i]!; const last = merged[merged.length - 1]!
            if (cur.start <= last.end + 0.05) last.end = Math.max(last.end, cur.end); else merged.push(cur)
          }
          return merged
        }
        ctx.save()
        ctx.strokeStyle = 'rgba(255, 0, 255, 0.85)'
        ctx.lineWidth = 1.5
        ctx.setLineDash([])
        hSegments.forEach((intervals, yStr) => {
          const y = parseFloat(yStr); const merged = mergeIntervals(intervals)
          merged.forEach(interval => { ctx.beginPath(); ctx.moveTo(interval.start, y); ctx.lineTo(interval.end, y); ctx.stroke(); })
        })
        vSegments.forEach((intervals, xStr) => {
          const x = parseFloat(xStr); const merged = mergeIntervals(intervals)
          merged.forEach(interval => { ctx.beginPath(); ctx.moveTo(x, interval.start); ctx.lineTo(x, interval.end); ctx.stroke(); })
        })
        ctx.restore()
      } else {
        const isPerfectCircle = Math.abs(Number(specs.width) - Number(specs.height)) < 0.01 && Math.abs(Number(specs.cornerRadius) - Number(specs.width) / 2) < 0.01
        ctx.save()
        ctx.strokeStyle = 'rgba(255, 0, 255, 0.85)'
        ctx.lineWidth = 1.5
        for (let r = 0; r < layout.rows; r++) {
          for (let c = 0; c < layout.cols; c++) {
            if (!isSafeCell(r, c, layout, specs)) continue
            const x = mmToPx(layout.startX + c * (layout.itemWidth + layout.gapX))
            const y = mmToPx(layout.startY + r * (layout.itemHeight + layout.gapY))
            const w = mmToPx(layout.itemWidth); const h = mmToPx(layout.itemHeight)
            if (isPerfectCircle) {
              ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, w / 2, 0, 2 * Math.PI); ctx.stroke()
            } else {
              const pts = getShapePoints(x, y, w, h, rPx) as any
              ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y); ctx.closePath(); ctx.stroke()
            }
          }
        }
        ctx.restore()
      }
    }

    const pageCount = pdfThumbnails?.length || 0
    const designSheets = uploadedPdfData ? uploadedPdfData.pageCount : 1
    const isDieCutSheet = !!(showDieCut && currentSheet >= designSheets)

    useEffect(() => {
      const canvas = canvasRef.current; if (!canvas) return;
      const ctx = canvas.getContext('2d'); if (!ctx) return;
      const layout = calculateLayout(specs, activePaper, workOrientation)

      canvas.width = canvasCssWidth
      canvas.height = canvasCssHeight

      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      if (isDieCutSheet) {
        drawDieCutOnCanvas(ctx)
        setLabels([])
        onCountChange(0)
      } else {

      if (showSafeArea && specs.templateMode !== 'plotter') {
        ctx.save()
        const sX = (canvas.width - mmToPx(layout.availableWidth)) / 2
        const sY = (canvas.height - mmToPx(layout.availableHeight)) / 2
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.4)'; ctx.setLineDash([5, 5]); ctx.lineWidth = 1;
        ctx.strokeRect(sX, sY, mmToPx(layout.availableWidth), mmToPx(layout.availableHeight))
        ctx.fillStyle = 'rgba(239, 68, 68, 0.02)'; ctx.fillRect(sX, sY, mmToPx(layout.availableWidth), mmToPx(layout.availableHeight))
        ctx.restore()
      }

      const newLabels = []
      let actualCount = 0
      const bleedMm = bleedMmVal

      // KIRPMA (CLIP) KURALI — prepress GuideOverlay ile birebir aynı matematik:
      // taşırma komşu hücrenin trim alanına giremesin diye her kenarda en fazla
      // Gap/2 kadar dışa taşar (dış çeperlerde tam bleedMm). Komşu bleed'lerin
      // tam ortada buluşup anti-aliasing beyaz çizgisi bırakmaması için +0.2mm
      // mikro-örtüşme eklenir — iki tarafta da aynı ayna içeriği vardır.
      const BLEED_OVERSHOOT = 0.2 // mm — ara boşlukta komşu bleed ile örtüşme
      const innerBleedXmm = (bleedMm > 0 && specs.gapX > 0) ? Math.min(bleedMm, specs.gapX / 2) + BLEED_OVERSHOOT : 0
      const innerBleedYmm = (bleedMm > 0 && specs.gapY > 0) ? Math.min(bleedMm, specs.gapY / 2) + BLEED_OVERSHOOT : 0
      const bPx = mmToPx(bleedMm)
      const innerXPx = mmToPx(innerBleedXmm)
      const innerYPx = mmToPx(innerBleedYmm)

      if (layout.cols > 0 && layout.rows > 0) {
        const thumb = pdfThumbnails && currentSheet < pageCount ? pdfThumbnails[currentSheet] : null
        // Bleed aktifken hücreye yerleşen görsel, createMirroredBleedPdf() çıktısının
        // rasteridir: trim + aynalı bleed + offset içe-taşması TEK görselde gömülüdür
        // ve artwork orijinal koordinat/boyutunda kalır (prepress ile aynı mantık).
        const useBled = !!(bledThumb && bleedMm > 0)
        const artImg = useBled ? bledThumb : thumb
        const bDraw = useBled ? bPx : 0

        for (let r = 0; r < layout.rows; r++) {
          for (let c = 0; c < layout.cols; c++) {
            if (!isSafeCell(r, c, layout, specs)) continue

            const x = layout.startX + c * (layout.itemWidth + layout.gapX)
            const y = layout.startY + r * (layout.itemHeight + layout.gapY)
            const pts = getShapePoints(mmToPx(x), mmToPx(y), mmToPx(layout.itemWidth), mmToPx(layout.itemHeight), mmToPx(Number(specs.cornerRadius) || 0)) as any

            if (artImg) {
              ctx.save()
              // Hücre kırpma kutusu: trim + kenar bazlı bleed payı
              // (iç kenarlar: gap/2+0.2mm, dış çeperler: tam bleed)
              if (useBled) {
                const dxPx = mmToPx(x), dyPx = mmToPx(y)
                const dwPx = mmToPx(layout.itemWidth), dhPx = mmToPx(layout.itemHeight)
                const aL = c === 0 ? bPx : innerXPx
                const aR = c === layout.cols - 1 ? bPx : innerXPx
                const aT = r === 0 ? bPx : innerYPx
                const aB = r === layout.rows - 1 ? bPx : innerYPx
                ctx.beginPath()
                ctx.rect(dxPx - aL, dyPx - aT, dwPx + aL + aR, dhPx + aT + aB)
                ctx.clip()
              }
              if (workOrientation === 'landscape') {
                ctx.translate(mmToPx(x + layout.itemWidth / 2), mmToPx(y + layout.itemHeight / 2))
                ctx.rotate(-Math.PI / 2)
                ctx.drawImage(artImg, -mmToPx(layout.itemHeight) / 2 - bDraw, -mmToPx(layout.itemWidth) / 2 - bDraw, mmToPx(layout.itemHeight) + 2 * bDraw, mmToPx(layout.itemWidth) + 2 * bDraw)
              } else {
                ctx.drawImage(artImg, mmToPx(x) - bDraw, mmToPx(y) - bDraw, mmToPx(layout.itemWidth) + 2 * bDraw, mmToPx(layout.itemHeight) + 2 * bDraw)
              }
              ctx.restore()

              if (actualCount === 0) {
                ctx.strokeStyle = 'rgba(239, 68, 68, 0.8)'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1.5;
                ctx.strokeRect(mmToPx(x), mmToPx(y), mmToPx(layout.itemWidth), mmToPx(layout.itemHeight))
                ctx.setLineDash([])
              }
            } else {
              ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y); ctx.closePath();
              ctx.fillStyle = uploadedPdfData ? 'rgba(59, 130, 246, 0.1)' : getRandomColor(actualCount)
              ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,0.1)'; ctx.stroke();
              ctx.save(); ctx.translate(mmToPx(x + layout.itemWidth / 2), mmToPx(y + layout.itemHeight / 2));
              if (uploadedPdfData) {
                ctx.rotate(-Math.PI / 4); ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.font = 'bold 16px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText(uploadedPdfData.name.substring(0, 15) + '...', 0, 0)
              }
              ctx.restore()
            }

            newLabels.push({ id: actualCount + 1, x: mmToPx(x + layout.itemWidth / 2), y: mmToPx(y + layout.itemHeight / 2) })
            actualCount++
          }
        }
      }
      setLabels(newLabels); onCountChange(actualCount)
      }

      if (specs.guillotineMarks && layout.cols > 0 && layout.rows > 0) {
        ctx.save(); ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = mmToPx(0.3);
        const gDist = mmToPx(Number(specs.guillotineDistance) || 0); const gLen = mmToPx(Number(specs.guillotineLength) || 0);
        const gridLeft = mmToPx(layout.startX); const gridRight = mmToPx(layout.startX + layout.cols * layout.itemWidth + (layout.cols - 1) * layout.gapX);
        const gridTop = mmToPx(layout.startY); const gridBottom = mmToPx(layout.startY + layout.rows * layout.itemHeight + (layout.rows - 1) * layout.gapY);

        ctx.beginPath();
        for (let c = 0; c < layout.cols; c++) {
          const x1 = mmToPx(layout.startX + c * (layout.itemWidth + layout.gapX)); const x2 = x1 + mmToPx(layout.itemWidth);
          ctx.moveTo(x1, gridTop - gDist); ctx.lineTo(x1, gridTop - gDist - gLen); ctx.moveTo(x2, gridTop - gDist); ctx.lineTo(x2, gridTop - gDist - gLen);
          ctx.moveTo(x1, gridBottom + gDist); ctx.lineTo(x1, gridBottom + gDist + gLen); ctx.moveTo(x2, gridBottom + gDist); ctx.lineTo(x2, gridBottom + gDist + gLen);
        }
        for (let r = 0; r < layout.rows; r++) {
          const y1 = mmToPx(layout.startY + r * (layout.itemHeight + layout.gapY)); const y2 = y1 + mmToPx(layout.itemHeight);
          ctx.moveTo(gridLeft - gDist, y1); ctx.lineTo(gridLeft - gDist - gLen, y1); ctx.moveTo(gridLeft - gDist, y2); ctx.lineTo(gridLeft - gDist - gLen, y2);
          ctx.moveTo(gridRight + gDist, y1); ctx.lineTo(gridRight + gDist + gLen, y1); ctx.moveTo(gridRight + gDist, y2); ctx.lineTo(gridRight + gDist + gLen, y2);
        }
        ctx.stroke(); ctx.restore();
      }

      if (['summa', 'auto-summa', 'summa+autosumma'].includes(specs.templateMode) && layout.summaCfg) {
        ctx.save()
        ctx.fillStyle = '#000000'
        const mSize = mmToPx(layout.summaCfg.markerSize); const leftX = mmToPx(layout.summaCfg.staticSide); const rightX = mmToPx(layout.paperWidth - layout.summaCfg.staticSide - layout.summaCfg.markerSize);
        const topY = mmToPx(layout.summaCfg.staticTop); const bottomY = mmToPx(layout.paperHeight - layout.summaCfg.staticBottom - layout.summaCfg.markerSize); const midY = topY + (bottomY - topY) / 2;
        if (['summa', 'summa+autosumma'].includes(specs.templateMode)) {
            ctx.fillRect(leftX, topY, mSize, mSize); ctx.fillRect(rightX, topY, mSize, mSize); ctx.fillRect(leftX, midY, mSize, mSize); ctx.fillRect(rightX, midY, mSize, mSize); ctx.fillRect(leftX, bottomY, mSize, mSize); ctx.fillRect(rightX, bottomY, mSize, mSize);
            const barH = mmToPx(layout.summaCfg.barHeight); const barStartX = leftX + mSize + mmToPx(layout.summaCfg.barGap || 0); const barEndX = rightX - mmToPx(layout.summaCfg.barGap || 0);
            ctx.fillRect(barStartX, bottomY + (mSize - barH) / 2, barEndX - barStartX, barH)
        }
        if (['auto-summa', 'summa+autosumma'].includes(specs.templateMode)) {
          const lLen = mmToPx(Number(specs.autoSummaLength) || 10); const edge = mmToPx(Number(specs.autoSummaEdge) || 7); const pW = mmToPx(layout.paperWidth); const pH = mmToPx(layout.paperHeight);
          ctx.strokeStyle = '#000000'; ctx.lineWidth = mmToPx(0.3);
          const drawL = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.stroke(); }
          drawL(edge, edge + lLen, edge, edge, edge + lLen, edge); drawL(pW - edge, edge + lLen, pW - edge, edge, pW - edge - lLen, edge);
          drawL(edge, pH - edge - lLen, edge, pH - edge, edge + lLen, pH - edge); drawL(pW - edge, pH - edge - lLen, pW - edge, pH - edge, pW - edge - lLen, pH - edge);
        }
        ctx.restore()
      }

      if (specs.templateMode === 'plotter') {
        ctx.save()
        ctx.fillStyle = '#000000'
        const cfg = PLOTTER_CONFIGS[activePaper.id] || PLOTTER_CONFIGS['default']
        const marginT = mmToPx(Number(cfg.top)); const marginB = mmToPx(Number(cfg.bottom));
        const marginL = mmToPx(Number(cfg.left)); const marginR = mmToPx(Number(cfg.right));
        const r = mmToPx(Number(cfg.diameter)) / 2;
        const drawPlotterMark = (cx: number, cy: number) => { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI); ctx.fill(); }
        const pW = mmToPx(layout.paperWidth); const pH = mmToPx(layout.paperHeight);
        drawPlotterMark(marginL + r, marginT + r); drawPlotterMark(pW - marginR - r, marginT + r); drawPlotterMark(marginL + r, pH - marginB - r); drawPlotterMark(pW - marginR - r, pH - marginB - r);
        ctx.restore()
      }
    }, [specs, activePaper, workOrientation, showSafeArea, currentSheet, totalSheets, isDieCutSheet, onCountChange, uploadedPdfData, pdfThumbnails, bledThumb, bleedMmVal])

    useEffect(() => {
      const el = containerRef.current
      if (!el) return
      const handleWheel = (e: WheelEvent) => {
        e.preventDefault()
        setZoomLevel(prev => Math.min(4, Math.max(0.01, prev + e.deltaY * -0.0008)))
      }
      el.addEventListener('wheel', handleWheel, { passive: false })
      return () => el.removeEventListener('wheel', handleWheel)
    }, [setZoomLevel])

    const sheetLabel = isDieCutSheet
      ? 'Bıçak Sayfası'
      : uploadedPdfData
        ? `PDF Sayfası ${currentSheet + 1}`
        : 'Tasarım Sayfası'

    return (
      <div className="flex flex-col h-full w-full bg-muted/20">
        <div className="shrink-0 flex items-center justify-between px-4 py-2 bg-background/90 backdrop-blur border-b border-border z-20">
          <button
            type="button"
            onClick={onPrevSheet}
            disabled={currentSheet === 0}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase transition-all border border-border bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Önceki
          </button>
          <div className="flex flex-col items-center">
            <span className="text-[11px] font-bold text-foreground">Sayfa {currentSheet + 1} / {totalSheets}</span>
            <span className="text-[9px] font-semibold text-primary uppercase tracking-wider">{sheetLabel}</span>
          </div>
          <button
            type="button"
            onClick={onNextSheet}
            disabled={currentSheet >= totalSheets - 1}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase transition-all border border-border bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Sonraki <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div
          ref={containerRef}
          className="relative flex-1 min-h-0 w-full overflow-hidden overflow-[clip] cursor-grab active:cursor-grabbing bg-accent/20"
          onMouseDown={e => {
            if (e.button === 0) {
              setIsDragging(true)
              setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y })
            }
          }}
          onMouseMove={e => isDragging && setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y })}
          onMouseUp={() => setIsDragging(false)}
          onMouseLeave={() => setIsDragging(false)}
        >
          <div
            className="absolute bg-white shadow-2xl"
            style={{
              top: '50%',
              left: '50%',
              width: canvasCssWidth,
              height: canvasCssHeight,
              transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px)) scale(${zoomLevel})`,
              transformOrigin: 'center center',
            }}
          >
            <canvas ref={canvasRef} className='block' />
            <div className='absolute inset-0 pointer-events-none'>
              {!uploadedPdfData && !isDieCutSheet && labels.map(l => (
                <span key={l.id} style={{ left: l.x, top: l.y, fontSize: `${mmToPx(labelSize)}px`, transform: 'translate(-50%, -50%)', fontWeight: '900', color: 'rgba(0,0,0,0.5)', textShadow: '0 0 2px white', position: 'absolute' }}>{l.id}</span>
              ))}
            </div>
          </div>
        </div>
      </div>
    )
})

CanvasImposition.displayName = 'CanvasImposition'
export default CanvasImposition
