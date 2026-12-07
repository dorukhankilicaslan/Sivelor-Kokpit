'use client'
// apps/panel/app/(dashboard)/imposition/_components/ImpositionApp.tsx

import React, { useState, useRef, useEffect } from 'react'
import type { ImpositionSpecs, AdminModuleConfig } from '../types'
import SidebarImposition from './SidebarImposition'
import CanvasImposition, { CanvasImpositionRef } from './CanvasImposition'
import { PAPER_PRESETS, PaperSize, PLOTTER_CONFIGS } from '@/lib/constants'
import { calculateLayout, isSafeCell } from './imposition-engine'
import { PDFDocument, rgb, degrees, pushGraphicsState, popGraphicsState, moveTo, lineTo, clip, endPath } from 'pdf-lib'
import { IMPOSITION_PRESETS, getTemplateDefaultSpecs } from './imposition-presets'
import { createMirroredBleedPdf } from './bleed-utils'
import { usePrintJob } from '@/lib/stores/print-job.store'

const pt = (mm: number) => mm * 2.83465

export default function ImpositionApp() {
  const { setSheetCount, trimBox: jobTrimBox, bleedMm: jobBleedMm, pdfName: jobPdfName } = usePrintJob()

  const [activePaper, setActivePaper] = useState<PaperSize>(PAPER_PRESETS[0])
  const [workOrientation, setWorkOrientation] = useState<'portrait' | 'landscape'>('portrait')
  const [showSafeArea, setShowSafeArea] = useState(false)
  const [zoomLevel, setZoomLevel] = useState(1)
  const [labelSize, setLabelSize] = useState(6)
  const [actualCount, setActualCount] = useState(0)
  const [uploadedPdfData, setUploadedPdfData] = useState<{ name: string; bytes: Uint8Array; pageCount: number } | null>(null)
  const [showDieCut, setShowDieCut] = useState(false)
  const [currentSheet, setCurrentSheet] = useState(0)
  const canvasRef = useRef<CanvasImpositionRef>(null)

  const [specs, setSpecs] = useState<ImpositionSpecs>(() => ({
    width: 50, height: 50, gapX: 2, gapY: 2, cornerRadius: 0,
    placementMode: 'auto', manualStartX: 0, manualStartY: 0,
    ...getTemplateDefaultSpecs('none', PAPER_PRESETS[0]),
    autoSummaEdge: 5, autoSummaLength: 10,
    bleed: 0, bleedOffset: 0, overrideBleed: true, guillotineMarks: false, guillotineDistance: 2, guillotineLength: 5,
    customLayoutActive: false, customLayoutWidth: 297, customLayoutHeight: 420,
  }))

  useEffect(() => { setSheetCount(actualCount) }, [actualCount, setSheetCount])

  const [suggestionKey, setSuggestionKey] = useState<string | null>(null)
  const [suggestionDismissed, setSuggestionDismissed] = useState(false)

  useEffect(() => {
    if (!jobTrimBox) return
    const key = `${jobPdfName}|${jobTrimBox.wMm}|${jobTrimBox.hMm}|${jobBleedMm}`
    if (key !== suggestionKey) { setSuggestionKey(key); setSuggestionDismissed(false) }
  }, [jobTrimBox, jobBleedMm, jobPdfName, suggestionKey])

  const showPrepressSuggestion = !suggestionDismissed && !!jobTrimBox

  const applyPrepressSuggestion = () => {
    if (!jobTrimBox) return
    setSpecs(prev => ({
      ...prev,
      width: Math.round(jobTrimBox.wMm * 10) / 10,
      height: Math.round(jobTrimBox.hMm * 10) / 10,
      bleed: jobBleedMm,
    }))
    setSuggestionDismissed(true)
  }

  const handleClearPdf = () => {
    setUploadedPdfData(null)
    setShowDieCut(false)
    setCurrentSheet(0)
    setSpecs(prev => ({
      ...prev,
      ...getTemplateDefaultSpecs('none', activePaper),
    }))
    setShowSafeArea(false)
  }

  const adminModules: AdminModuleConfig = { tabaka: true, olculer: true, sablon: true, kros: true }

  const applyPreset = (presetId: string, customSpecs?: Partial<ImpositionSpecs>) => {
    let targetSpecs = customSpecs
    let orientation = 'auto'
    let paperOverride: { width: number; height: number } | null = null
    let paperId: string | null = null

    if (!targetSpecs) {
      const preset = IMPOSITION_PRESETS.find(p => p.id === presetId)
      if (preset) {
        targetSpecs = preset.specs
        orientation = preset.orientation || 'auto'
        paperOverride = preset.paperOverride ?? null
        paperId = preset.paperId ?? null
      }
    }

    if (targetSpecs) {
      let nextPaper = activePaper
      if (paperOverride) {
        const existing = PAPER_PRESETS.find(p => p.width === paperOverride!.width && p.height === paperOverride!.height)
        nextPaper = existing || { id: 'custom', name: `${paperOverride.width}x${paperOverride.height}`, width: paperOverride.width, height: paperOverride.height } as PaperSize
      } else if (paperId) {
        const found = PAPER_PRESETS.find(p => p.id === paperId)
        if (found) nextPaper = found
      }

      const nextTemplateMode = targetSpecs.templateMode ?? specs.templateMode
      const templateDefaults = getTemplateDefaultSpecs(nextTemplateMode, nextPaper)
      let nextOrientation: 'portrait' | 'landscape' = workOrientation
      if (orientation === 'auto') {
        const tempSpecs = { ...specs, ...targetSpecs, ...templateDefaults } as ImpositionSpecs
        const lPort = calculateLayout(tempSpecs, nextPaper, 'portrait')
        let cPort = 0
        for (let r = 0; r < lPort.rows; r++) for (let c = 0; c < lPort.cols; c++) if (isSafeCell(r, c, lPort, tempSpecs)) cPort++
        const lLand = calculateLayout(tempSpecs, nextPaper, 'landscape')
        let cLand = 0
        for (let r = 0; r < lLand.rows; r++) for (let c = 0; c < lLand.cols; c++) if (isSafeCell(r, c, lLand, tempSpecs)) cLand++
        nextOrientation = cLand > cPort ? 'landscape' : 'portrait'
      } else if (orientation === 'portrait' || orientation === 'landscape') {
        nextOrientation = orientation as 'portrait' | 'landscape'
      }
      setActivePaper(nextPaper)
      setWorkOrientation(nextOrientation)
      setSpecs(prev => ({
        ...prev,
        ...targetSpecs,
        ...templateDefaults,
      }))
      if (targetSpecs.templateMode && targetSpecs.templateMode !== 'none') setShowSafeArea(true)
    }
  }

  const handleCreateDieCut = () => {
    setShowDieCut(prev => !prev)
  }

  const designSheets = uploadedPdfData ? uploadedPdfData.pageCount : 1
  const totalSheets = designSheets + (showDieCut ? 1 : 0)

  useEffect(() => {
    setCurrentSheet(0)
  }, [uploadedPdfData, showDieCut])

  const handleExport = async () => {
    try {
      const layout = calculateLayout(specs, activePaper, workOrientation)
      const newPdf = await PDFDocument.create()
      const isLandscape = workOrientation === 'landscape'
      const origW = Number(specs.width) || 0
      const origH = Number(specs.height) || 0
      const bleed = Number(specs.bleed) || 0
      const b = pt(bleed)
      const W = pt(origW)
      const H = pt(origH)
      const cBlack = rgb(0, 0, 0)
      const cMagenta = rgb(1, 0, 1)

      const drawMarks = (targetPage: any) => {
        if (specs.guillotineMarks && layout.cols > 0 && layout.rows > 0) {
          const gDist = pt(Number(specs.guillotineDistance) || 0); const gLen = pt(Number(specs.guillotineLength) || 0)
          const gridLeft = pt(layout.startX); const gridRight = pt(layout.startX + layout.cols * layout.itemWidth + (layout.cols - 1) * layout.gapX)
          const gridPdfBottom = pt(layout.paperHeight - (layout.startY + layout.rows * layout.itemHeight + (layout.rows - 1) * layout.gapY))
          const gridPdfTop = pt(layout.paperHeight - layout.startY)
          const cutXs = new Set<number>(); const cutYs = new Set<number>()
          for (let c = 0; c < layout.cols; c++) { cutXs.add(pt(layout.startX + c * (layout.itemWidth + layout.gapX))); cutXs.add(pt(layout.startX + c * (layout.itemWidth + layout.gapX) + layout.itemWidth)) }
          for (let r = 0; r < layout.rows; r++) { const y1 = layout.startY + r * (layout.itemHeight + layout.gapY); cutYs.add(pt(layout.paperHeight - y1)); cutYs.add(pt(layout.paperHeight - (y1 + layout.itemHeight))) }
          cutXs.forEach(cx => { targetPage.drawLine({ start: { x: cx, y: gridPdfBottom - gDist }, end: { x: cx, y: gridPdfBottom - gDist - gLen }, thickness: 0.5, color: cBlack }); targetPage.drawLine({ start: { x: cx, y: gridPdfTop + gDist }, end: { x: cx, y: gridPdfTop + gDist + gLen }, thickness: 0.5, color: cBlack }) })
          cutYs.forEach(cy => { targetPage.drawLine({ start: { x: gridLeft - gDist, y: cy }, end: { x: gridLeft - gDist - gLen, y: cy }, thickness: 0.5, color: cBlack }); targetPage.drawLine({ start: { x: gridRight + gDist, y: cy }, end: { x: gridRight + gDist + gLen, y: cy }, thickness: 0.5, color: cBlack }) })
        }
        if (['summa', 'auto-summa', 'summa+autosumma'].includes(specs.templateMode) && layout.summaCfg) {
          const mSize = layout.summaCfg.markerSize; const leftX = layout.summaCfg.staticSide; const rightX = layout.paperWidth - layout.summaCfg.staticSide - mSize
          const topY = layout.summaCfg.staticTop; const bottomY = layout.paperHeight - layout.summaCfg.staticBottom - mSize; const midY = topY + (bottomY - topY) / 2
          if (['summa', 'summa+autosumma'].includes(specs.templateMode)) {
            const drawRect = (cx: number, cy: number, size: number) => { targetPage.drawRectangle({ x: pt(cx), y: pt(layout.paperHeight - cy - size), width: pt(size), height: pt(size), color: cBlack }) }
            drawRect(leftX, topY, mSize); drawRect(rightX, topY, mSize); drawRect(leftX, midY, mSize); drawRect(rightX, midY, mSize); drawRect(leftX, bottomY, mSize); drawRect(rightX, bottomY, mSize)
            const barGap = layout.summaCfg.barGap || 0; const barH = layout.summaCfg.barHeight; const barStartX = leftX + mSize + barGap; const barEndX = rightX - barGap
            targetPage.drawRectangle({ x: pt(barStartX), y: pt(layout.paperHeight - bottomY - mSize + (mSize - barH) / 2), width: pt(barEndX - barStartX), height: pt(barH), color: cBlack })
          }
          if (['auto-summa', 'summa+autosumma'].includes(specs.templateMode)) {
            const lLen = Number(specs.autoSummaLength) || 10; const edge = Number(specs.autoSummaEdge) || 7; const pW = layout.paperWidth; const pH = layout.paperHeight
            const drawLine = (x1: number, y1: number, x2: number, y2: number) => { targetPage.drawLine({ start: { x: pt(x1), y: pt(pH - y1) }, end: { x: pt(x2), y: pt(pH - y2) }, thickness: 0.5, color: cBlack }) }
            drawLine(edge, edge + lLen, edge, edge); drawLine(edge, edge, edge + lLen, edge); drawLine(pW - edge, edge + lLen, pW - edge, edge); drawLine(pW - edge, edge, pW - edge - lLen, edge)
            drawLine(edge, pH - edge - lLen, edge, pH - edge); drawLine(edge, pH - edge, edge + lLen, pH - edge); drawLine(pW - edge, pH - edge - lLen, pW - edge, pH - edge); drawLine(pW - edge, pH - edge, pW - edge - lLen, pH - edge)
          }
        }
        if (specs.templateMode === 'plotter') {
          const cfg = PLOTTER_CONFIGS[activePaper.id] || PLOTTER_CONFIGS['default']
          const marginT = Number(cfg.top); const marginB = Number(cfg.bottom)
          const marginL = Number(cfg.left); const marginR = Number(cfg.right)
          const rVal = Number(cfg.diameter) / 2
          const drawPlotterMark = (cx: number, cy: number) => { targetPage.drawCircle({ x: pt(cx), y: pt(layout.paperHeight - cy), size: pt(rVal), color: cBlack }) }
          drawPlotterMark(marginL + rVal, marginT + rVal); drawPlotterMark(layout.paperWidth - marginR - rVal, marginT + rVal)
          drawPlotterMark(marginL + rVal, layout.paperHeight - marginB - rVal); drawPlotterMark(layout.paperWidth - marginR - rVal, layout.paperHeight - marginB - rVal)
        }
      }

      const drawDieCutLines = (targetPage: any) => {
        const rawW = pt(layout.itemWidth); const rawH = pt(layout.itemHeight)
        const maxRadius = Math.min(rawW / 2, rawH / 2)
        const rPt = Math.min(pt(Number(specs.cornerRadius) || 0), maxRadius)

        if (rPt <= 0) {
          const hSegments = new Map<string, { start: number; end: number }[]>()
          const vSegments = new Map<string, { start: number; end: number }[]>()
          for (let r = 0; r < layout.rows; r++) {
            for (let c = 0; c < layout.cols; c++) {
              if (!isSafeCell(r, c, layout, specs)) continue
              const x = layout.startX + c * (layout.itemWidth + layout.gapX); const y = layout.startY + r * (layout.itemHeight + layout.gapY)
              const pdfY = layout.paperHeight - y - layout.itemHeight
              const x1 = x; const x2 = x + layout.itemWidth; const y1 = pdfY; const y2 = pdfY + layout.itemHeight
              const y1Key = y1.toFixed(4); if (!hSegments.has(y1Key)) hSegments.set(y1Key, []); hSegments.get(y1Key)!.push({ start: x1, end: x2 })
              const y2Key = y2.toFixed(4); if (!hSegments.has(y2Key)) hSegments.set(y2Key, []); hSegments.get(y2Key)!.push({ start: x1, end: x2 })
              const x1Key = x1.toFixed(4); if (!vSegments.has(x1Key)) vSegments.set(x1Key, []); vSegments.get(x1Key)!.push({ start: y1, end: y2 })
              const x2Key = x2.toFixed(4); if (!vSegments.has(x2Key)) vSegments.set(x2Key, []); vSegments.get(x2Key)!.push({ start: y1, end: y2 })
            }
          }
          const mergeIntervals = (intervals: { start: number; end: number }[]) => {
            if (!intervals.length) return []
            intervals.sort((a, b) => a.start - b.start)
            const merged = [intervals[0]!]
            for (let i = 1; i < intervals.length; i++) {
              const cur = intervals[i]!; const last = merged[merged.length - 1]!
              if (cur.start <= last.end + 0.01) last.end = Math.max(last.end, cur.end); else merged.push(cur)
            }
            return merged
          }
          hSegments.forEach((intervals, yStr) => {
            const yMm = parseFloat(yStr); const merged = mergeIntervals(intervals)
            merged.forEach(interval => targetPage.drawLine({ start: { x: pt(interval.start), y: pt(yMm) }, end: { x: pt(interval.end), y: pt(yMm) }, thickness: 0.5, color: cMagenta }))
          })
          vSegments.forEach((intervals, xStr) => {
            const xMm = parseFloat(xStr); const merged = mergeIntervals(intervals)
            merged.forEach(interval => targetPage.drawLine({ start: { x: pt(xMm), y: pt(interval.start) }, end: { x: pt(xMm), y: pt(interval.end) }, thickness: 0.5, color: cMagenta }))
          })
        } else {
          const isPerfectCircle = Math.abs(origW - origH) < 0.01 && Math.abs(Number(specs.cornerRadius) - origW / 2) < 0.01
          for (let r = 0; r < layout.rows; r++) {
            for (let c = 0; c < layout.cols; c++) {
              if (!isSafeCell(r, c, layout, specs)) continue
              const x = layout.startX + c * (layout.itemWidth + layout.gapX); const y = layout.startY + r * (layout.itemHeight + layout.gapY)
              const pdfY = layout.paperHeight - y - layout.itemHeight
              const xPt = pt(x); const yPt = pt(pdfY)
              if (isPerfectCircle) {
                targetPage.drawCircle({ x: xPt + rawW / 2, y: yPt + rawH / 2, size: rawW / 2, borderColor: cMagenta, borderWidth: 0.5 })
              } else {
                const wPt = rawW; const hPt = rawH; const k = rPt * 0.5522847498; const f = (n: number) => Number(n).toFixed(3)
                const seg: string[] = []
                seg.push(`M ${f(xPt + rPt)} ${f(yPt)}`)
                if (wPt - 2 * rPt > 0.01) seg.push(`L ${f(xPt + wPt - rPt)} ${f(yPt)}`)
                seg.push(`C ${f(xPt + wPt - rPt + k)} ${f(yPt)} ${f(xPt + wPt)} ${f(yPt + rPt - k)} ${f(xPt + wPt)} ${f(yPt + rPt)}`)
                if (hPt - 2 * rPt > 0.01) seg.push(`L ${f(xPt + wPt)} ${f(yPt + hPt - rPt)}`)
                seg.push(`C ${f(xPt + wPt)} ${f(yPt + hPt - rPt + k)} ${f(xPt + wPt - rPt + k)} ${f(yPt + hPt)} ${f(xPt + wPt - rPt)} ${f(yPt + hPt)}`)
                if (wPt - 2 * rPt > 0.01) seg.push(`L ${f(xPt + rPt)} ${f(yPt + hPt)}`)
                seg.push(`C ${f(xPt + rPt - k)} ${f(yPt + hPt)} ${f(xPt)} ${f(yPt + hPt - rPt + k)} ${f(xPt)} ${f(yPt + hPt - rPt)}`)
                if (hPt - 2 * rPt > 0.01) seg.push(`L ${f(xPt)} ${f(yPt + rPt)}`)
                seg.push(`C ${f(xPt)} ${f(yPt + rPt - k)} ${f(xPt + rPt - k)} ${f(yPt)} ${f(xPt + rPt)} ${f(yPt)}`, 'Z')
                targetPage.drawSvgPath(seg.join(' '), { borderColor: cMagenta, borderWidth: 0.5 })
              }
            }
          }
        }
      }

      const safeCells: { r: number; c: number; x: number; y: number }[] = []
      for (let r = 0; r < layout.rows; r++) {
        for (let c = 0; c < layout.cols; c++) {
          if (!isSafeCell(r, c, layout, specs)) continue
          const x = layout.startX + c * (layout.itemWidth + layout.gapX)
          const y = layout.startY + r * (layout.itemHeight + layout.gapY)
          safeCells.push({ r, c, x, y })
        }
      }

      if (uploadedPdfData) {
        const srcPdf = await PDFDocument.load(uploadedPdfData.bytes)
        const pageCount = srcPdf.getPageCount()
        const hasBleed = bleed > 0 && specs.overrideBleed
        const blockW = W + (hasBleed ? 2 * b : 0)
        const blockH = H + (hasBleed ? 2 * b : 0)

        const embeddedPages = []
        for (let i = 0; i < pageCount; i++) {
          const srcPage = srcPdf.getPage(i)
          const srcBox = srcPage.getTrimBox() || srcPage.getMediaBox()
          if (hasBleed) {
            const singleDoc = await PDFDocument.create()
            const [copied] = await singleDoc.copyPages(srcPdf, [i])
            singleDoc.addPage(copied)
            const singleBytes = await singleDoc.save()
            const bledBytes = await createMirroredBleedPdf(singleBytes, bleed, Number(specs.bleedOffset) || 0)
            const bledDoc = await PDFDocument.load(bledBytes)
            embeddedPages.push(await newPdf.embedPage(bledDoc.getPage(0)))
          } else {
            embeddedPages.push(await newPdf.embedPage(srcPage, { left: srcBox.x, bottom: srcBox.y, right: srcBox.x + srcBox.width, top: srcBox.y + srcBox.height }))
          }
        }

        // Ara boşluk içindeki bleed'ler yarı aralığa kilitlenir (gap/2) ve
        // komşu bleed'lerin arasında anti-aliasing beyaz çizgisi kalmaması için
        // +0.2mm mikro-örtüşme eklenir. Dış kenarlar tam bleedValue alır.
        const BLEED_OVERSHOOT_MM = 0.2
        const innerAllowXmm = (hasBleed && specs.gapX > 0) ? Math.min(bleed, specs.gapX / 2) + BLEED_OVERSHOOT_MM : 0
        const innerAllowYmm = (hasBleed && specs.gapY > 0) ? Math.min(bleed, specs.gapY / 2) + BLEED_OVERSHOOT_MM : 0

        // Her PDF sayfası kendi tam boyutlu tabakasına impoze edilir.
        for (let p = 0; p < pageCount; p++) {
          const page = newPdf.addPage([pt(layout.paperWidth), pt(layout.paperHeight)])
          const finalBlock = embeddedPages[p]
          for (let i = 0; i < safeCells.length; i++) {
            const cell = safeCells[i]
            const x = cell.x; const y = cell.y
            const pdfY = layout.paperHeight - y - layout.itemHeight
            const cellX = pt(x) - (hasBleed ? b : 0)
            const cellY = pt(pdfY) - (hasBleed ? b : 0)
            if (hasBleed) {
              // Kırpma kutusu: trim + kenar bazlı bleed payı — bleed asla komşu
              // artwork'ün üzerine binmez (clip) ve yarı aralıkta durur.
              const aL = cell.c === 0 ? bleed : innerAllowXmm
              const aR = cell.c === layout.cols - 1 ? bleed : innerAllowXmm
              const aT = cell.r === 0 ? bleed : innerAllowYmm
              const aB = cell.r === layout.rows - 1 ? bleed : innerAllowYmm
              const clipX = pt(x - aL); const clipY = pt(pdfY - aB)
              const clipW = pt(layout.itemWidth + aL + aR); const clipH = pt(layout.itemHeight + aT + aB)
              page.pushOperators(
                pushGraphicsState(),
                moveTo(clipX, clipY),
                lineTo(clipX + clipW, clipY),
                lineTo(clipX + clipW, clipY + clipH),
                lineTo(clipX, clipY + clipH),
                clip(),
                endPath()
              )
            }
            if (isLandscape) page.drawPage(finalBlock, { x: cellX, y: cellY + blockW, width: blockW, height: blockH, rotate: degrees(-90) })
            else page.drawPage(finalBlock, { x: cellX, y: cellY, width: blockW, height: blockH })
            if (hasBleed) page.pushOperators(popGraphicsState())
          }
          drawMarks(page)
        }
      } else {
        // PDF yüklü değilken çıktı, güncel montajın bıçak (die-cut) çizgisidir:
        // radius 0 → birleştirilmiş dikdörtgen çizgiler, radius>0 → yuvarlak
        // köşeli path, genişlik=boy ve radius=çap/2 ise tam daire.
        const page1 = newPdf.addPage([pt(layout.paperWidth), pt(layout.paperHeight)])
        drawMarks(page1)
        drawDieCutLines(page1)
      }

      // Bıçak çizgileri (varsa) PDF'in en sonuna ayrı bir sayfa olarak eklenir.
      // Aynı kros/registration mark'lar baskı sayfalarıyla birebir hizalanması için bıçak sayfasına da çizilir.
      if (showDieCut && uploadedPdfData) {
        const dieCutPage = newPdf.addPage([pt(layout.paperWidth), pt(layout.paperHeight)])
        drawMarks(dieCutPage)
        drawDieCutLines(dieCutPage)
      }

      const pdfBytes = await newPdf.save()
      const blob = new Blob([pdfBytes] as any, { type: 'application/pdf' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url; link.download = `Sivelor_Montaj_${activePaper.name}.pdf`
      document.body.appendChild(link); link.click()
      document.body.removeChild(link); URL.revokeObjectURL(url)
    } catch (err) {
      console.error('PDF Üretim Hatası:', err)
      alert(`PDF üretilirken bir hata oluştu: ${(err as Error).message || 'Bilinmeyen Hata'}`)
    }
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex flex-row flex-1 overflow-hidden bg-muted/20">
        <div className="flex-1 relative border-r border-border flex flex-col min-w-0 min-h-0 overflow-hidden">
          <CanvasImposition
            ref={canvasRef}
            specs={specs}
            activePaper={activePaper}
            workOrientation={workOrientation}
            zoomLevel={zoomLevel}
            setZoomLevel={setZoomLevel}
            labelSize={labelSize}
            onCountChange={setActualCount}
            showSafeArea={showSafeArea}
            showDieCut={showDieCut}
            currentSheet={currentSheet}
            totalSheets={totalSheets}
            onNextSheet={() => setCurrentSheet(prev => Math.min(prev + 1, totalSheets - 1))}
            onPrevSheet={() => setCurrentSheet(prev => Math.max(prev - 1, 0))}
            uploadedPdfData={uploadedPdfData}
          />
          <div className="absolute top-14 left-4 z-10 bg-background/80 backdrop-blur border border-border p-3 rounded-lg shadow-sm text-sm pointer-events-none">
            <p className="font-bold text-foreground">Toplam: <span className="text-primary">{actualCount} Adet</span></p>
            <p className="text-muted-foreground text-[10px] mt-1">{activePaper.name} ({activePaper.width}×{activePaper.height}mm)</p>
            {uploadedPdfData && (
              <p className="text-muted-foreground text-[10px] mt-1">PDF: {uploadedPdfData.pageCount} sayfa</p>
            )}
            {specs.gapX === 0 && specs.gapY === 0 && specs.bleed > 0 && specs.overrideBleed && (
              <p className="text-amber-600 text-[9px] font-bold mt-1 bg-amber-500/10 px-1 py-0.5 rounded border border-amber-500/20">Dış Taşırma Modu Aktif</p>
            )}
          </div>
        </div>
        <div className="w-1/4 shrink-0 min-w-[300px] max-w-[420px] bg-background flex flex-col h-full min-h-0 overflow-hidden z-10 shadow-sm relative">
          <SidebarImposition
            specs={specs} setSpecs={setSpecs}
            activePaper={activePaper} setActivePaper={setActivePaper}
            workOrientation={workOrientation} setWorkOrientation={setWorkOrientation}
            showSafeArea={showSafeArea} setShowSafeArea={setShowSafeArea}
            adminModules={adminModules}
            onExport={handleExport}
            onApplyPreset={applyPreset}
            onCreateDieCut={handleCreateDieCut}
            showDieCut={showDieCut}
            onPdfLoad={(name, bytes, pageCount) => { setUploadedPdfData({ name, bytes, pageCount }); setShowDieCut(false) }}
            onClearPdf={handleClearPdf}
          />
        </div>
      </div>
    </div>
  )
}
