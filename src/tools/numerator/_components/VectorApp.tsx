// apps\panel\app\(dashboard)\numerator\_components\VectorApp.tsx
'use client'

import React, { useState, useRef, useEffect, useCallback } from 'react'
import type { jsPDF } from 'jspdf'
import SidebarVector from './SidebarVector'
import CanvasVector from './CanvasVector'
import { PAPER_PRESETS, PaperSize } from '@/lib/constants'
import { calculateLayout } from '../../imposition/_components/imposition-engine'
import { usePrintJob } from '@/lib/stores/print-job.store'

export interface UnifiedSpecs {
  width: number; height: number; startNum: number; endNum: number
  repeatCount: number; increaseBy: number; noNumbering: boolean
  paddingMode: 'none' | 'auto'; zeroPadding: number; prefix: string; suffix: string
  fontSizePt: number; fontFamily: string
  fontWeight: 'thin' | 'normal' | 'semibold' | 'bold' | 'extra-bold'
  colorC: number; colorM: number; colorY: number; colorK: number
  charSpacing: number; customFontData: Uint8Array | null; customFontName: string
  cornerRadius: number; gapX: number; gapY: number; margin: number
  templateMode: 'none' | 'summa' | 'plotter' | 'auto-summa'
  anchor: 'TL' | 'TC' | 'TR' | 'ML' | 'MC' | 'MR' | 'BL' | 'BC' | 'BR'
  offsetX: number; offsetY: number; textRotation: number
  orderMode: 'standard' | 'cut_stack'
  autoSummaEdge: number; autoSummaLength: number
}

const mmToPx = (mm: number) => mm * 3.7795
const uint8ToBase64 = (bytes: Uint8Array) => {
  let binary = ''
  const len = bytes.byteLength
  for (let i = 0; i < len; i++) binary += String.fromCharCode(bytes[i]!)
  return window.btoa(binary)
}

export default function VectorApp({ setSharedPdf }: { setSharedPdf: (file: File | null) => void }) {
  const { sheetCount: impositionSheetCount } = usePrintJob()

  const defaultPaper = PAPER_PRESETS.find(p => p.id === '350x500' || p.id === '35x50' || p.name.includes('35')) || PAPER_PRESETS[0]!

  const [activePaper,      setActivePaper]      = useState<PaperSize>(defaultPaper)
  const [workOrientation,  setWorkOrientation]  = useState<'portrait' | 'landscape'>('portrait')
  const [showSafeArea,     setShowSafeArea]     = useState(true)
  const [redrawTrigger,    setRedrawTrigger]    = useState(0)
  const [showNumList,      setShowNumList]      = useState(false)

  const containerRef = useRef<HTMLDivElement>(null)
  const [zoomLevel,   setZoomLevel]   = useState(0.3)
  const [pan,         setPan]         = useState({ x: 0, y: 0 })
  const [isDragging,  setIsDragging]  = useState(false)
  const [dragStart,   setDragStart]   = useState({ x: 0, y: 0 })
  const [exportMode,  setExportMode]  = useState<'montage' | 'single'>('single')

  const [specs, setSpecs] = useState<UnifiedSpecs>({
    width: 50, height: 30, startNum: 1, endNum: 100, repeatCount: 1, increaseBy: 1, noNumbering: false,
    paddingMode: 'auto', zeroPadding: 4, prefix: 'No: ', suffix: '', fontSizePt: 24, fontFamily: 'helvetica', fontWeight: 'bold',
    colorC: 0, colorM: 0, colorY: 0, colorK: 100, charSpacing: 0, customFontData: null, customFontName: '',
    cornerRadius: 3, gapX: 2, gapY: 2, margin: 10, templateMode: 'auto-summa',
    anchor: 'MC', offsetX: 0, offsetY: 0, textRotation: 0, orderMode: 'standard', autoSummaEdge: 7, autoSummaLength: 10
  })

  useEffect(() => {
    if (specs.customFontData) {
      const font = new FontFace('CustomFont', specs.customFontData.buffer as ArrayBuffer)
      font.load().then(loaded => {
        document.fonts.add(loaded)
        setRedrawTrigger(p => p + 1)
      }).catch(e => console.error('Font yüklenemedi:', e))
    }
  }, [specs.customFontData])

  const getLayoutInfo = useCallback(() => {
    const layout = calculateLayout(specs as any, activePaper, workOrientation)
    return { cols: layout.cols, rows: layout.rows, itemsPerPage: layout.cols * layout.rows, layout }
  }, [specs, activePaper, workOrientation])

  const { itemsPerPage, layout } = getLayoutInfo()
  const uniqueNums     = Math.max(0, Math.floor((Number(specs.endNum) - Number(specs.startNum)) / (Number(specs.increaseBy) || 1)) + 1)
  const totalItems     = uniqueNums * (Number(specs.repeatCount) || 1)
  const totalPrintPages = itemsPerPage > 0 ? Math.ceil(totalItems / itemsPerPage) : 0

  let pagesToShow: number[] = []
  if (totalPrintPages === 1) pagesToShow = [0]
  else if (totalPrintPages === 2) pagesToShow = [0, 1]
  else if (totalPrintPages >= 3) pagesToShow = [0, Math.floor((totalPrintPages - 1) / 2), totalPrintPages - 1]

  const handleAutoFit = useCallback(() => {
    if (!containerRef.current || !activePaper.width || pagesToShow.length === 0) return
    const cW = containerRef.current.offsetWidth - 100
    const cH = containerRef.current.offsetHeight - 100
    const paperPxW = mmToPx(activePaper.width)
    const paperPxH = mmToPx(activePaper.height)
    const gapPx = 64
    const totalW = paperPxW * pagesToShow.length + gapPx * (pagesToShow.length - 1)
    setZoomLevel(Math.min(cW / totalW, cH / paperPxH) * 0.95)
    setPan({ x: 0, y: 0 })
  }, [activePaper, pagesToShow.length])

  useEffect(() => {
    const timer = setTimeout(handleAutoFit, 100)
    window.addEventListener('resize', handleAutoFit)
    return () => { clearTimeout(timer); window.removeEventListener('resize', handleAutoFit) }
  }, [handleAutoFit])

  // ── Numara üretim yardımcıları ────────────────────────────────────────────

  const formatNumber = useCallback((val: number): string => {
    if (specs.noNumbering) return `${specs.prefix || ''}${specs.suffix || ''}`
    let str = val.toString()
    const pad = Number(specs.zeroPadding) || 0
    if (specs.paddingMode === 'auto') str = str.padStart(pad, '0')
    return `${specs.prefix || ''}${str}${specs.suffix || ''}`
  }, [specs])

  const generateNumbers = useCallback((): string[] => {
    const start  = Number(specs.startNum)
    const end    = Number(specs.endNum)
    const step   = Number(specs.increaseBy) || 1
    const repeat = Number(specs.repeatCount) || 1
    const result: string[] = []
    for (let i = start; i <= end; i += step) {
      for (let r = 0; r < repeat; r++) result.push(formatNumber(i))
    }
    return result
  }, [specs, formatNumber])

  const handleDownloadTxt = useCallback(() => {
    const nums    = generateNumbers()
    const blob    = new Blob([nums.join('\n')], { type: 'text/plain;charset=utf-8' })
    const url     = URL.createObjectURL(blob)
    const a       = document.createElement('a')
    a.href        = url
    a.download    = `numara-${specs.startNum}-${specs.endNum}.txt`
    document.body.appendChild(a); a.click()
    document.body.removeChild(a); URL.revokeObjectURL(url)
  }, [generateNumbers, specs.startNum, specs.endNum])

  const handleDownloadCsv = useCallback(() => {
    const nums    = generateNumbers()
    const rows    = ['Sıra,Değer', ...nums.map((n, i) => `${i + 1},"${n.replace(/"/g, '""')}"`)].join('\n')
    const blob    = new Blob([rows], { type: 'text/csv;charset=utf-8' })
    const url     = URL.createObjectURL(blob)
    const a       = document.createElement('a')
    a.href        = url
    a.download    = `numara-${specs.startNum}-${specs.endNum}.csv`
    document.body.appendChild(a); a.click()
    document.body.removeChild(a); URL.revokeObjectURL(url)
  }, [generateNumbers, specs.startNum, specs.endNum])

  // ── PDF export fonksiyonları ──────────────────────────────────────────────

  const exportSinglePDF = async () => {
    const { jsPDF } = await import('jspdf')
    const safeW = Number(specs.width) || 0; const safeH = Number(specs.height) || 0
    const safeCharSp = Number(specs.charSpacing) || 0; const safeFontPt = Number(specs.fontSizePt) || 24
    const safeRot = Number(specs.textRotation) || 0; const safeRadius = Number(specs.cornerRadius) || 0
    const safeOffX = Number(specs.offsetX) || 0; const safeOffY = Number(specs.offsetY) || 0
    const doc = new jsPDF({ orientation: safeW > safeH ? 'l' : 'p', unit: 'mm', format: [safeW, safeH] })
    if (specs.customFontData && specs.customFontName) {
      const base64 = uint8ToBase64(specs.customFontData)
      doc.addFileToVFS('CustomFont.ttf', base64)
      doc.addFont('CustomFont.ttf', 'CustomFont', 'normal')
      doc.addFont('CustomFont.ttf', 'CustomFont', 'bold')
    }
    const charSpaceMm = safeCharSp > 0 ? safeCharSp / 3.7795 : 0
    doc.setLineWidth(0.3)
    // @ts-ignore
    doc.internal.write('0 1 0 0 K')
    if (safeRadius > 0) doc.roundedRect(0, 0, safeW, safeH, safeRadius, safeRadius, 'S')
    else doc.rect(0, 0, safeW, safeH, 'S')
    const isBold = ['semibold', 'bold', 'extra-bold'].includes(specs.fontWeight)
    const jsPdfWeight = isBold ? 'bold' : 'normal'
    const align = specs.anchor.includes('L') ? 'left' : specs.anchor.includes('R') ? 'right' : 'center'
    const baseline = specs.anchor.includes('T') ? 'top' : specs.anchor.includes('B') ? 'bottom' : 'middle'
    let ax = safeW / 2, ay = safeH / 2
    if (specs.anchor.includes('L')) ax = 0; if (specs.anchor.includes('R')) ax = safeW
    if (specs.anchor.includes('T')) ay = 0; if (specs.anchor.includes('B')) ay = safeH
    for (let i = 0; i < totalItems; i++) {
      doc.addPage()
      doc.setTextColor(Number(specs.colorC) || 0, Number(specs.colorM) || 0, Number(specs.colorY) || 0, Number(specs.colorK) || 100)
      const fontWeight = specs.fontFamily === 'CustomFont' ? 'normal' : jsPdfWeight
      const mappedFont = specs.fontFamily === 'arial' ? 'helvetica' : specs.fontFamily
      doc.setFont(specs.fontFamily === 'CustomFont' ? 'CustomFont' : mappedFont, fontWeight)
      doc.setFontSize(safeFontPt)
      // @ts-ignore
      if (safeCharSp > 0 && typeof doc.setCharSpace === 'function') doc.setCharSpace(charSpaceMm)
      const val = Number(specs.startNum) + Math.floor(i / Number(specs.repeatCount)) * Number(specs.increaseBy)
      const cx = ax + safeOffX; const cy = ay + safeOffY
      doc.text(formatNumber(val), cx, cy, { align: align as any, baseline: baseline as any, angle: -safeRot })
    }
    doc.save(`Sivelor_Tekli_Etiket.pdf`)
  }

  const exportMontagePDF = async () => {
    if (itemsPerPage === 0) return alert('Hata: Sayfaya sığan etiket yok!')
    const { jsPDF } = await import('jspdf')
    const doc = new jsPDF({ orientation: layout.paperHeight > layout.paperWidth ? 'p' : 'l', unit: 'mm', format: [layout.paperWidth, layout.paperHeight] })
    if (specs.customFontData && specs.customFontName) {
      const base64 = uint8ToBase64(specs.customFontData)
      doc.addFileToVFS('CustomFont.ttf', base64)
      doc.addFont('CustomFont.ttf', 'CustomFont', 'normal')
      doc.addFont('CustomFont.ttf', 'CustomFont', 'bold')
    }
    const drawSummaMarks = (pdfDoc: jsPDF) => {
      if ((specs.templateMode === 'summa' || specs.templateMode === 'auto-summa') && layout.summaCfg) {
        const mSize = layout.summaCfg.markerSize; const barH = layout.summaCfg.barHeight; const barGap = layout.summaCfg.barGap || 0
        // @ts-ignore
        pdfDoc.internal.write('0 0 0 1 k')
        const leftX = layout.summaCfg.staticSide; const rightX = layout.paperWidth - layout.summaCfg.staticSide - mSize
        const topY = layout.summaCfg.staticTop; const bottomY = layout.paperHeight - layout.summaCfg.staticBottom - mSize; const midY = topY + (bottomY - topY) / 2
        pdfDoc.rect(leftX, topY, mSize, mSize, 'F'); pdfDoc.rect(rightX, topY, mSize, mSize, 'F')
        pdfDoc.rect(leftX, midY, mSize, mSize, 'F'); pdfDoc.rect(rightX, midY, mSize, mSize, 'F')
        pdfDoc.rect(leftX, bottomY, mSize, mSize, 'F'); pdfDoc.rect(rightX, bottomY, mSize, mSize, 'F')
        pdfDoc.rect(leftX + mSize + barGap, bottomY + (mSize - barH) / 2, rightX - barGap - (leftX + mSize + barGap), barH, 'F')
        if (specs.templateMode === 'auto-summa') {
          const lLen = Number(specs.autoSummaLength) || 10; const edge = Number(specs.autoSummaEdge) || 7
          pdfDoc.setLineWidth(0.2)
          pdfDoc.line(edge, edge + lLen, edge, edge); pdfDoc.line(edge, edge, edge + lLen, edge)
          pdfDoc.line(layout.paperWidth - edge, edge + lLen, layout.paperWidth - edge, edge)
          pdfDoc.line(layout.paperWidth - edge, edge, layout.paperWidth - edge - lLen, edge)
          pdfDoc.line(edge, layout.paperHeight - edge - lLen, edge, layout.paperHeight - edge)
          pdfDoc.line(edge, layout.paperHeight - edge, edge + lLen, layout.paperHeight - edge)
          pdfDoc.line(layout.paperWidth - edge, layout.paperHeight - edge - lLen, layout.paperWidth - edge, layout.paperHeight - edge)
          pdfDoc.line(layout.paperWidth - edge, layout.paperHeight - edge, layout.paperWidth - edge - lLen, layout.paperHeight - edge)
        }
      }
    }
    const charSpaceMm = specs.charSpacing > 0 ? specs.charSpacing / 3.7795 : 0
    const isBold = ['semibold', 'bold', 'extra-bold'].includes(specs.fontWeight)
    const jsPdfWeight = isBold ? 'bold' : 'normal'
    const align = specs.anchor.includes('L') ? 'left' : specs.anchor.includes('R') ? 'right' : 'center'
    const baseline = specs.anchor.includes('T') ? 'top' : specs.anchor.includes('B') ? 'bottom' : 'middle'
    let ax = layout.itemWidth / 2, ay = layout.itemHeight / 2
    if (specs.anchor.includes('L')) ax = 0; if (specs.anchor.includes('R')) ax = layout.itemWidth
    if (specs.anchor.includes('T')) ay = 0; if (specs.anchor.includes('B')) ay = layout.itemHeight
    for (let p = 0; p < totalPrintPages; p++) {
      if (p > 0) doc.addPage()
      drawSummaMarks(doc)
      doc.setTextColor(Number(specs.colorC) || 0, Number(specs.colorM) || 0, Number(specs.colorY) || 0, Number(specs.colorK) || 100)
      const fontWeight = specs.fontFamily === 'CustomFont' ? 'normal' : jsPdfWeight
      const mappedFont = specs.fontFamily === 'arial' ? 'helvetica' : specs.fontFamily
      doc.setFont(specs.fontFamily === 'CustomFont' ? 'CustomFont' : mappedFont, fontWeight)
      doc.setFontSize(specs.fontSizePt)
      // @ts-ignore
      if (specs.charSpacing > 0 && typeof doc.setCharSpace === 'function') doc.setCharSpace(charSpaceMm)
      for (let r = 0; r < layout.rows; r++) {
        for (let c = 0; c < layout.cols; c++) {
          const itemIdx = specs.orderMode === 'cut_stack' ? (r * layout.cols + c) * totalPrintPages + p : p * itemsPerPage + (r * layout.cols + c)
          if (itemIdx < totalItems) {
            const cellX = layout.startX + c * (layout.itemWidth + layout.gapX)
            const cellY = layout.startY + r * (layout.itemHeight + layout.gapY)
            const val = Number(specs.startNum) + Math.floor(itemIdx / Number(specs.repeatCount)) * Number(specs.increaseBy)
            doc.text(formatNumber(val), cellX + ax + Number(specs.offsetX), cellY + ay + Number(specs.offsetY),
              { align: align as any, baseline: baseline as any, angle: -Number(specs.textRotation) })
          }
        }
      }
    }
    doc.addPage()
    drawSummaMarks(doc)
    doc.setLineWidth(0.3)
    // @ts-ignore
    doc.internal.write('0 1 0 0 K')
    const isSingleLineGrid = Number(specs.gapX) === 0 && Number(specs.gapY) === 0 && Number(specs.cornerRadius) === 0
    if (isSingleLineGrid && layout.cols > 0 && layout.rows > 0) {
      const totalW = layout.cols * layout.itemWidth; const totalH = layout.rows * layout.itemHeight
      doc.rect(layout.startX, layout.startY, totalW, totalH, 'S')
      for (let c = 1; c < layout.cols; c++) { const x = layout.startX + c * layout.itemWidth; doc.line(x, layout.startY, x, layout.startY + totalH) }
      for (let r = 1; r < layout.rows; r++) { const y = layout.startY + r * layout.itemHeight; doc.line(layout.startX, y, layout.startX + totalW, y) }
    } else {
      for (let r = 0; r < layout.rows; r++) {
        for (let c = 0; c < layout.cols; c++) {
          const cellX = layout.startX + c * (layout.itemWidth + layout.gapX)
          const cellY = layout.startY + r * (layout.itemHeight + layout.gapY)
          if (specs.cornerRadius > 0) doc.roundedRect(cellX, cellY, layout.itemWidth, layout.itemHeight, specs.cornerRadius, specs.cornerRadius, 'S')
          else doc.rect(cellX, cellY, layout.itemWidth, layout.itemHeight, 'S')
        }
      }
    }
    doc.save(`Sivelor_Etiket_Montaj.pdf`)
  }

  // ── Render ────────────────────────────────────────────────────────────────

  const previewNums  = generateNumbers().slice(0, 100)
  const remaining    = Math.max(0, totalItems - 100)

  return (
    <div className='flex h-full w-full overflow-hidden bg-background'>
      <div className='flex-1 relative flex flex-col min-w-0 bg-accent/20'>

        {/* Toolbar */}
        <div className='w-full bg-card/80 backdrop-blur-md border-b border-border z-10 shrink-0 shadow-sm flex items-center justify-between px-6 py-3 gap-3 flex-wrap'>
          <div className='flex flex-col'>
            <span className='text-[9px] text-muted-foreground uppercase tracking-[0.3em] font-bold italic leading-none'>Canlı Önizleme</span>
            <span className='text-[8px] text-primary uppercase tracking-[0.2em] mt-1.5'>Vektör Numaratör Üretimi</span>
          </div>

          <div className='flex items-center gap-4 bg-background/50 px-6 py-2 rounded-full border border-border shadow-sm'>
            <span className='text-[10px] text-primary uppercase font-bold tracking-widest'>
              {exportMode === 'single' ? 'Toplam Etiket:' : 'Toplam Tabaka:'}
            </span>
            <span className='text-xl font-black italic text-foreground leading-none'>
              {exportMode === 'single' ? totalItems : totalPrintPages || 0}
            </span>
          </div>

          {/* Pipeline: İmposisyon önerisi */}
          {impositionSheetCount > 0 && itemsPerPage > 0 && (
            <div className='flex items-center gap-2 bg-primary/5 border border-primary/20 px-4 py-2 rounded-full'>
              <span className='text-[9px] text-primary font-bold uppercase tracking-widest leading-none'>İmposisyon</span>
              <span className='text-[9px] text-muted-foreground'>
                {impositionSheetCount} × {itemsPerPage} = <strong className='text-foreground'>{impositionSheetCount * itemsPerPage} seri no</strong>
              </span>
            </div>
          )}

          {/* TXT / CSV butonları */}
          <div className='flex items-center gap-1.5'>
            <button onClick={handleDownloadTxt}
              className='flex items-center gap-1.5 px-3 py-1.5 text-[9px] font-bold uppercase tracking-widest rounded-lg border border-border bg-background text-muted-foreground hover:text-emerald-600 hover:border-emerald-500/60 hover:bg-emerald-500/5 transition-all'>
              ↓ TXT
            </button>
            <button onClick={handleDownloadCsv}
              className='flex items-center gap-1.5 px-3 py-1.5 text-[9px] font-bold uppercase tracking-widest rounded-lg border border-border bg-background text-muted-foreground hover:text-emerald-600 hover:border-emerald-500/60 hover:bg-emerald-500/5 transition-all'>
              ↓ CSV
            </button>
            <button
              onClick={() => setShowNumList(v => !v)}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-[9px] font-bold uppercase tracking-widest rounded-lg border transition-all ${
                showNumList
                  ? 'bg-emerald-500/10 border-emerald-500/50 text-emerald-600 dark:text-emerald-400'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground hover:border-emerald-500/40'
              }`}
            >
              Liste
            </button>
          </div>

          <button onClick={handleAutoFit}
            className='text-[9px] px-5 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-full uppercase tracking-widest font-bold transition-colors shadow-md'>
            Ortala
          </button>
        </div>

        {/* Canvas */}
        <div
          ref={containerRef}
          className='flex-1 relative w-full h-full overflow-hidden cursor-grab active:cursor-grabbing'
          onWheel={e => setZoomLevel(z => Math.max(0.05, Math.min(4, z + e.deltaY * -0.001)))}
          onMouseDown={e => { if (e.button === 0) { setIsDragging(true); setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y }) }}}
          onMouseMove={e => isDragging && setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y })}
          onMouseUp={() => setIsDragging(false)}
          onMouseLeave={() => setIsDragging(false)}
        >
          <div
            className='absolute top-1/2 left-1/2 flex items-center justify-center gap-16'
            style={{
              transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px)) scale(${zoomLevel})`,
              transformOrigin: 'center center',
              transition: isDragging ? 'none' : 'transform 0.1s ease-out'
            }}
          >
            {pagesToShow.length === 0 ? (
              <div className='text-muted-foreground font-bold text-2xl uppercase tracking-widest bg-background/80 p-10 rounded-3xl border border-border shadow-sm'>
                Sayfaya Sığmıyor
              </div>
            ) : (
              pagesToShow.map(pageIndex => (
                <div key={`${pageIndex}-${redrawTrigger}`} className='flex flex-col items-center gap-6 shrink-0'>
                  <div className='bg-primary text-primary-foreground text-[10px] px-6 py-2 rounded-full font-black uppercase tracking-widest shadow-lg shadow-primary/20'>
                    Sayfa {pageIndex + 1}
                  </div>
                  <div className='bg-white shadow-[0_0_50px_rgba(0,0,0,0.15)] dark:shadow-[0_0_50px_rgba(0,0,0,0.5)]'>
                    <CanvasVector specs={specs} activePaper={activePaper} workOrientation={workOrientation} showSafeArea={showSafeArea} pageIndex={pageIndex} />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* ── Numara Listesi Paneli ──────────────────────────────────────── */}
        {showNumList && (
          <div className='shrink-0 h-44 border-t border-border bg-background/95 dark:bg-background/98 backdrop-blur-xl flex flex-col'>
            <div className='flex items-center justify-between px-4 py-2 border-b border-border shrink-0'>
              <div className='flex items-center gap-3'>
                <span className='text-[10px] font-bold uppercase tracking-widest text-foreground'>
                  Numara Listesi
                </span>
                <span className='text-[9px] text-muted-foreground font-mono'>{totalItems} adet</span>
              </div>
              <div className='flex items-center gap-2'>
                <button onClick={handleDownloadTxt}
                  className='flex items-center gap-1.5 px-3 py-1 text-[9px] font-bold uppercase rounded-md border border-emerald-500/40 bg-emerald-500/5 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 transition-colors'>
                  ↓ TXT İndir
                </button>
                <button onClick={handleDownloadCsv}
                  className='flex items-center gap-1.5 px-3 py-1 text-[9px] font-bold uppercase rounded-md border border-emerald-500/40 bg-emerald-500/5 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 transition-colors'>
                  ↓ CSV İndir
                </button>
                <button onClick={() => setShowNumList(false)}
                  className='text-[11px] text-muted-foreground hover:text-foreground px-2 py-1 rounded transition-colors'>✕</button>
              </div>
            </div>
            <div className='flex-1 overflow-y-auto p-3 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-border [&::-webkit-scrollbar-thumb]:rounded-full'>
              <div className='grid gap-1' style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(90px, 1fr))' }}>
                {previewNums.map((n, i) => (
                  <div key={i} className='text-[9px] font-mono bg-muted/50 border border-border/50 px-2 py-1 rounded text-center truncate text-foreground/80' title={n}>
                    {n}
                  </div>
                ))}
                {remaining > 0 && (
                  <div className='text-[9px] text-muted-foreground text-center py-2 col-span-full italic'>
                    ...ve {remaining} numara daha (TXT/CSV ile indir)
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Sidebar */}
      <aside className='w-[340px] shrink-0 border-l border-border bg-card/50 backdrop-blur-xl flex flex-col z-20 shadow-[-8px_0_24px_rgba(0,0,0,0.02)] dark:shadow-[-8px_0_24px_rgba(0,0,0,0.2)]'>
        <SidebarVector
          specs={specs} setSpecs={setSpecs}
          activePaper={activePaper} setActivePaper={setActivePaper}
          workOrientation={workOrientation} setWorkOrientation={setWorkOrientation}
          showSafeArea={showSafeArea} setShowSafeArea={setShowSafeArea}
          exportMode={exportMode} setExportMode={setExportMode}
          onExport={() => exportMode === 'single' ? exportSinglePDF() : exportMontagePDF()}
          setSharedPdf={setSharedPdf}
        />
      </aside>
    </div>
  )
}
