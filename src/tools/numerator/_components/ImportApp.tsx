// apps\panel\app\(dashboard)\numerator\_components\ImportApp.tsx

'use client'

import React, { useState, useRef, useEffect, useCallback } from 'react'
import { PDFDocument, cmyk, degrees, StandardFonts } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import * as pdfjsLib from 'pdfjs-dist'
import SidebarImport from './SidebarImport'
import { PAPER_PRESETS, PaperSize } from '@/lib/constants'
import { calculateLayout } from '../../imposition/_components/imposition-engine'
import { FaUpload, FaSearchPlus, FaCrosshairs } from 'react-icons/fa'

export interface ImportSpecs {
  width: number
  height: number
  cornerRadius: number
  startNum: number
  endNum: number
  repeatCount: number
  increaseBy: number
  noNumbering: boolean
  paddingMode: 'none' | 'auto'
  zeroPadding: number
  prefix: string
  suffix: string
  fontSizePt: number
  fontFamily: string
  fontWeight: 'thin' | 'normal' | 'semibold' | 'bold' | 'extra-bold'
  charSpacing: number
  colorC: number
  colorM: number
  colorY: number
  colorK: number
  customFontData: Uint8Array | null
  customFontName: string
  textRotation: number
  anchor: 'TL' | 'TC' | 'TR' | 'ML' | 'MC' | 'MR' | 'BL' | 'BC' | 'BR'
  offsetX: number
  offsetY: number
  gapX: number
  gapY: number
  margin: number
  templateMode: 'none' | 'summa' | 'plotter' | 'auto-summa'
  orderMode: 'standard' | 'cut_stack'
  autoSummaEdge: number
  autoSummaLength: number
  processPages: 'all' | 'range'
  pageRangeStart: number
  pageRangeEnd: number
  pageFilter: 'all' | 'odd' | 'even'
}

const pt = (mm: number) => mm * 2.83465
const mmToPx = (mm: number) => mm * 3.7795

export default function ImportApp ({ sharedPdf, setSharedPdf }: { sharedPdf: File, setSharedPdf: (f: File | null) => void }) {
  const [pdfFile, setPdfFile] = useState<File | null>(null)
  const [pdfInfo, setPdfInfo] = useState<{ w: number, h: number, pages: number } | null>(null)
  const [pdfBackground, setPdfBackground] = useState<HTMLCanvasElement | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const defaultPaper = PAPER_PRESETS.find(p => p.id === '350x500') || PAPER_PRESETS[1]!
  const [activePaper, setActivePaper] = useState<PaperSize>(defaultPaper)
  const [workOrientation, setWorkOrientation] = useState<'portrait' | 'landscape'>('portrait')
  const [exportMode, setExportMode] = useState<'montage' | 'single'>('single')

  const [redrawTrigger, setRedrawTrigger] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const [zoomLevel, setZoomLevel] = useState(0.8)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [isDraggingCanvas, setIsDraggingCanvas] = useState(false)
  const [canvasDragStart, setCanvasDragStart] = useState({ x: 0, y: 0 })

  const [specs, setSpecs] = useState<ImportSpecs>({
    width: 50, height: 50, cornerRadius: 0, startNum: 1, endNum: 100, repeatCount: 1, increaseBy: 1, noNumbering: false,
    paddingMode: 'auto', zeroPadding: 4, prefix: 'No: ', suffix: '', fontSizePt: 24, fontFamily: 'helvetica', fontWeight: 'bold',
    charSpacing: 0, colorC: 0, colorM: 0, colorY: 0, colorK: 100,
    customFontData: null, customFontName: '', textRotation: 0, anchor: 'MC', offsetX: 0, offsetY: 0,
    gapX: 2, gapY: 2, margin: 10, templateMode: 'auto-summa', orderMode: 'standard', autoSummaEdge: 7, autoSummaLength: 10,
    processPages: 'all', pageRangeStart: 1, pageRangeEnd: 100, pageFilter: 'all'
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
    if (!pdfInfo) return { cols: 0, rows: 0, itemsPerPage: 0, layout: null }
    const layoutSpecs = { ...specs, width: Number(specs.width) || pdfInfo.w, height: Number(specs.height) || pdfInfo.h }
    const layout = calculateLayout(layoutSpecs as any, activePaper, workOrientation)
    return { cols: layout.cols, rows: layout.rows, itemsPerPage: layout.cols * layout.rows, layout }
  }, [pdfInfo, specs, activePaper, workOrientation])

  const handleAutoFit = useCallback(() => {
    if (!containerRef.current || !pdfInfo) return
    const cW = containerRef.current.offsetWidth - 100
    const cH = containerRef.current.offsetHeight - 100
    const itemW = Number(specs.width) || pdfInfo.w
    const itemH = Number(specs.height) || pdfInfo.h
    
    const { layout } = getLayoutInfo()
    const paperPxW = mmToPx(exportMode === 'montage' && layout ? layout.paperWidth : itemW)
    const paperPxH = mmToPx(exportMode === 'montage' && layout ? layout.paperHeight : itemH)
    
    setZoomLevel(Math.min(cW / paperPxW, cH / paperPxH) * 0.95)
    setPan({ x: 0, y: 0 })
  }, [pdfInfo, exportMode, getLayoutInfo, specs.width, specs.height])

  const handleResetPosition = () => {
    setSpecs(s => ({ ...s, anchor: 'MC', offsetX: 0, offsetY: 0 }))
  }

  useEffect(() => {
    window.addEventListener('resize', handleAutoFit)
    return () => window.removeEventListener('resize', handleAutoFit)
  }, [handleAutoFit])

  useEffect(() => {
    const timer = setTimeout(handleAutoFit, 150)
    return () => clearTimeout(timer)
  }, [pdfInfo, exportMode, activePaper.id, workOrientation, specs.width, specs.height, specs.gapX, specs.gapY])

  const handleFile = useCallback(async (uploadedFile: File) => {
    setPdfFile(uploadedFile)
    try {
      const arrayBuffer = await uploadedFile.arrayBuffer()
      let pdfBytesToProcess = new Uint8Array(arrayBuffer) as any

      if (uploadedFile.type.startsWith('image/')) {
        const tempDoc = await PDFDocument.create()
        const embeddedImage = uploadedFile.type === 'image/jpeg' ? await tempDoc.embedJpg(pdfBytesToProcess) : await tempDoc.embedPng(pdfBytesToProcess)
        const page = tempDoc.addPage([embeddedImage.width, embeddedImage.height])
        page.drawImage(embeddedImage, { x: 0, y: 0, width: embeddedImage.width, height: embeddedImage.height })
        pdfBytesToProcess = await tempDoc.save()
      }

      const pdfDoc = await PDFDocument.load(pdfBytesToProcess, { ignoreEncryption: true })
      const firstPage = pdfDoc.getPages()[0]!
      const widthMm = firstPage.getWidth() * 0.3527
      const heightMm = firstPage.getHeight() * 0.3527
      const pagesCount = pdfDoc.getPageCount()

      setPdfInfo({ w: widthMm, h: heightMm, pages: pagesCount })
      setSpecs(p => ({
        ...p, width: Number(widthMm.toFixed(2)), height: Number(heightMm.toFixed(2)),
        endNum: pagesCount > 1 ? p.startNum + pagesCount - 1 : p.endNum,
        pageRangeEnd: pagesCount
      }))

      if (pagesCount > 1) setExportMode('single')

      const pdf = await pdfjsLib.getDocument({ data: pdfBytesToProcess }).promise
      const page = await pdf.getPage(1)
      const viewport = page.getViewport({ scale: 2.0 })
      const offCanvas = document.createElement('canvas')
      const ctx = offCanvas.getContext('2d', { alpha: false })
      if (ctx) {
        offCanvas.width = viewport.width; offCanvas.height = viewport.height
        ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, offCanvas.width, offCanvas.height)
        await page.render({ canvasContext: ctx, viewport: viewport } as any).promise
        setPdfBackground(offCanvas)
      }
    } catch (err) { alert('Dosya yüklenirken hata oluştu!') }
  }, [])

  useEffect(() => {
    if (sharedPdf) handleFile(sharedPdf)
  }, [sharedPdf, handleFile])

  const formatNumber = (val: number) => {
    if (specs.noNumbering) return `${specs.prefix || ''}${specs.suffix || ''}`
    let str = val.toString()
    if (specs.paddingMode === 'auto') str = str.padStart(Number(specs.zeroPadding) || 0, '0')
    return `${specs.prefix || ''}${str}${specs.suffix || ''}`
  }

  // YENİ: PDF-Lib Çizim Fonksiyonu (Tam Hizalama ve Espas Senkronizasyonu)
  const drawRotatedTextPdfLib = (page: any, text: string, font: any, fontSize: number, color: any, centerX: number, centerY: number, angleDeg: number, charSpacingPt: number, anchor: string) => {
    const textWidth = font.widthOfTextAtSize(text, fontSize)
    const totalWidth = textWidth + (text.length > 1 ? (text.length - 1) * charSpacingPt : 0)
    
    let dx = 0;
    let dy = 0;

    // Yatay hizalama
    if (anchor.includes('L')) dx = 0;
    else if (anchor.includes('C')) dx = -totalWidth / 2;
    else if (anchor.includes('R')) dx = -totalWidth;

    // PDF-Lib metni taban çizgisinden (baseline) çizer. Canvas ile tam eşleşmesi için offset hesaplaması:
    if (anchor.includes('T')) dy = -fontSize * 0.72;      // Canvas 'top' karşılığı
    else if (anchor.includes('M')) dy = -fontSize * 0.28; // Canvas 'middle' karşılığı
    else if (anchor.includes('B')) dy = fontSize * 0.22;  // Canvas 'bottom' karşılığı

    const angleRad = (-angleDeg * Math.PI) / 180
    const rotatedDx = dx * Math.cos(angleRad) - dy * Math.sin(angleRad)
    const rotatedDy = dx * Math.sin(angleRad) + dy * Math.cos(angleRad)
    const drawX = centerX + rotatedDx
    const drawY = centerY + rotatedDy

    // Eğer espas varsa karakterleri tek tek bas
    if (charSpacingPt !== 0) {
      let currentX = drawX; let currentY = drawY
      for (let j = 0; j < text.length; j++) {
        const char = text[j]
        page.drawText(char, { x: currentX, y: currentY, size: fontSize, font: font, color: color, rotate: degrees(-angleDeg) })
        const charW = font.widthOfTextAtSize(char, fontSize) + charSpacingPt
        currentX += charW * Math.cos(angleRad)
        currentY += charW * Math.sin(angleRad)
      }
    } else {
      page.drawText(text, { x: drawX, y: drawY, size: fontSize, font: font, color: color, rotate: degrees(-angleDeg) })
    }
  }

  const drawSummaMarksPdfLib = (page: any, specs: ImportSpecs, layout: any) => {
    if ((specs.templateMode === 'summa' || specs.templateMode === 'auto-summa') && layout.summaCfg) {
      const fill = cmyk(0, 0, 0, 1)
      const mSize = pt(layout.summaCfg.markerSize)
      const leftX = pt(layout.summaCfg.staticSide)
      const rightX = pt(layout.paperWidth - layout.summaCfg.staticSide - layout.summaCfg.markerSize)
      const bY = pt(layout.summaCfg.staticBottom)
      const tY = pt(layout.paperHeight - layout.summaCfg.staticTop - layout.summaCfg.markerSize)
      const mY = bY + (tY - bY) / 2

      const rects = [[leftX, tY], [rightX, tY], [leftX, mY], [rightX, mY], [leftX, bY], [rightX, bY]]
      rects.forEach(([rx, ry]) => page.drawRectangle({ x: rx, y: ry, width: mSize, height: mSize, color: fill }))

      const barH = pt(layout.summaCfg.barHeight)
      const barGap = pt(layout.summaCfg.barGap || 0)
      page.drawRectangle({ x: leftX + mSize + barGap, y: bY + (mSize - barH) / 2, width: rightX - barGap - (leftX + mSize + barGap), height: barH, color: fill })

      if (specs.templateMode === 'auto-summa') {
        const lLen = pt(Number(specs.autoSummaLength) || 10)
        const edge = pt(Number(specs.autoSummaEdge) || 7)
        const thick = pt(0.2)
        const pW = pt(layout.paperWidth)
        const pH = pt(layout.paperHeight)
        page.drawLine({ start: { x: edge, y: pH - edge - lLen }, end: { x: edge, y: pH - edge }, thickness: thick, color: fill })
        page.drawLine({ start: { x: edge, y: pH - edge }, end: { x: edge + lLen, y: pH - edge }, thickness: thick, color: fill })
        page.drawLine({ start: { x: pW - edge, y: pH - edge - lLen }, end: { x: pW - edge, y: pH - edge }, thickness: thick, color: fill })
        page.drawLine({ start: { x: pW - edge, y: pH - edge }, end: { x: pW - edge - lLen, y: pH - edge }, thickness: thick, color: fill })
        page.drawLine({ start: { x: edge, y: edge + lLen }, end: { x: edge, y: edge }, thickness: thick, color: fill })
        page.drawLine({ start: { x: edge, y: edge }, end: { x: edge + lLen, y: edge }, thickness: thick, color: fill })
        page.drawLine({ start: { x: pW - edge, y: edge + lLen }, end: { x: pW - edge, y: edge }, thickness: thick, color: fill })
        page.drawLine({ start: { x: pW - edge, y: edge }, end: { x: pW - edge - lLen, y: edge }, thickness: thick, color: fill })
      }
    }
  }

  const drawRoundedRectPdfLib = (page: any, x: number, y: number, w: number, h: number, r: number, color: any, thickness: number) => {
    if (r === 0) {
      page.drawRectangle({ x, y, width: w, height: h, borderColor: color, borderWidth: thickness })
      return
    }
    const k = r * 0.552284749831
    page.drawLine({ start: {x: x+r, y: y}, end: {x: x+w-r, y: y}, thickness, color })
    page.drawLine({ start: {x: x+w, y: y+r}, end: {x: x+w, y: y+h-r}, thickness, color })
    page.drawLine({ start: {x: x+w-r, y: y+h}, end: {x: x+r, y: y+h}, thickness, color })
    page.drawLine({ start: {x: x, y: y+h-r}, end: {x: x, y: y+r}, thickness, color })
    page.drawBezierCurve({ start: {x: x+w-r, y: y}, p1: {x: x+w-r+k, y: y}, p2: {x: x+w, y: y+r-k}, end: {x: x+w, y: y+r}, thickness, color })
    page.drawBezierCurve({ start: {x: x+w, y: y+h-r}, p1: {x: x+w, y: y+h-r+k}, p2: {x: x+w-r+k, y: y+h}, end: {x: x+w-r, y: y+h}, thickness, color })
    page.drawBezierCurve({ start: {x: x+r, y: y+h}, p1: {x: x+r-k, y: y+h}, p2: {x: x, y: y+h-r+k}, end: {x: x, y: y+h-r}, thickness, color })
    page.drawBezierCurve({ start: {x: x, y: y+r}, p1: {x: x, y: y+r-k}, p2: {x: x+r-k, y: y}, end: {x: x+r, y: y}, thickness, color })
  }

  const processAndDownloadPDF = async () => {
    if (!pdfFile || !pdfInfo) return
    setIsProcessing(true)

    try {
      const arrayBuffer = await pdfFile.arrayBuffer()
      const pdfBytesToProcess = new Uint8Array(arrayBuffer) as any

      const uploadedPdf = await PDFDocument.load(pdfBytesToProcess)
      const outDoc = await PDFDocument.create()
      outDoc.registerFontkit(fontkit)

      let fontToEmbed = StandardFonts.HelveticaBold;
      const isBold = ['semibold', 'bold', 'extra-bold'].includes(specs.fontWeight)

      if (specs.fontFamily === 'helvetica' || specs.fontFamily === 'arial') {
         fontToEmbed = isBold ? StandardFonts.HelveticaBold : StandardFonts.Helvetica;
      } else if (specs.fontFamily === 'times') {
         fontToEmbed = isBold ? StandardFonts.TimesRomanBold : StandardFonts.TimesRoman;
      } else if (specs.fontFamily === 'courier') {
         fontToEmbed = isBold ? StandardFonts.CourierBold : StandardFonts.Courier;
      }

      const renderFont = specs.customFontData ? await outDoc.embedFont(specs.customFontData.buffer as ArrayBuffer) : await outDoc.embedFont(fontToEmbed)
      const textColor = cmyk(Number(specs.colorC) / 100, Number(specs.colorM) / 100, Number(specs.colorY) / 100, Number(specs.colorK) / 100)
      const charSpacingPt = Number(specs.charSpacing) * 0.75
      const safeFontPt = Number(specs.fontSizePt) || 24
      const safeRot = Number(specs.textRotation) || 0
      
      const uniqueNums = Math.max(0, Math.floor((Number(specs.endNum) - Number(specs.startNum)) / (Number(specs.increaseBy) || 1)) + 1)
      const totalItems = uniqueNums * (Number(specs.repeatCount) || 1)
      
      const safeW = pt(Number(specs.width) || pdfInfo.w)
      const safeH = pt(Number(specs.height) || pdfInfo.h)
      const embeddedPages = await outDoc.embedPdf(uploadedPdf, uploadedPdf.getPageIndices())

      let ax = safeW / 2; let ay = safeH / 2;
      if (specs.anchor.includes('L')) ax = 0;
      if (specs.anchor.includes('R')) ax = safeW;
      if (specs.anchor.includes('B')) ay = 0;
      if (specs.anchor.includes('T')) ay = safeH;

      if (exportMode === 'single') {
        let numberIndex = 0;

        for (let i = 0; i < embeddedPages.length; i++) {
          const pageNum = i + 1;
          
          if (specs.processPages === 'range' && (pageNum < specs.pageRangeStart || pageNum > specs.pageRangeEnd)) {
            const page = outDoc.addPage([safeW, safeH])
            if (embeddedPages[i]) page.drawPage(embeddedPages[i]!, { x: 0, y: 0, width: safeW, height: safeH })
            continue;
          }
          if (specs.pageFilter === 'odd' && pageNum % 2 === 0) {
            const page = outDoc.addPage([safeW, safeH])
            if (embeddedPages[i]) page.drawPage(embeddedPages[i]!, { x: 0, y: 0, width: safeW, height: safeH })
            continue;
          }
          if (specs.pageFilter === 'even' && pageNum % 2 !== 0) {
            const page = outDoc.addPage([safeW, safeH])
            if (embeddedPages[i]) page.drawPage(embeddedPages[i]!, { x: 0, y: 0, width: safeW, height: safeH })
            continue;
          }

          const page = outDoc.addPage([safeW, safeH])
          if (embeddedPages[i]) page.drawPage(embeddedPages[i]!, { x: 0, y: 0, width: safeW, height: safeH })
          
          if (numberIndex < totalItems) {
            const val = Number(specs.startNum) + Math.floor(numberIndex / Number(specs.repeatCount)) * Number(specs.increaseBy)
            const textX = ax + pt(Number(specs.offsetX))
            const textY = ay - pt(Number(specs.offsetY))
            
            drawRotatedTextPdfLib(page, formatNumber(val), renderFont, safeFontPt, textColor, textX, textY, safeRot, charSpacingPt, specs.anchor)
          }
          numberIndex++;
        }
      } else {
        const { cols, rows, itemsPerPage, layout } = getLayoutInfo()
        if (itemsPerPage === 0 || !layout) return alert('Hata: Sığmıyor!')
        const totalPrintPages = Math.ceil(totalItems / itemsPerPage)
        const embeddedPage = embeddedPages[0]

        const pW = pt(layout.paperWidth)
        const pH = pt(layout.paperHeight)

        for (let p = 0; p < totalPrintPages; p++) {
          const page = outDoc.addPage([pW, pH])
          drawSummaMarksPdfLib(page, specs, layout)

          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              const itemIdx = specs.orderMode === 'cut_stack' ? (r * cols + c) * totalPrintPages + p : p * itemsPerPage + (r * cols + c)
              
              if (itemIdx < totalItems) {
                const cellX = pt(layout.startX + c * (layout.itemWidth + layout.gapX))
                const cellY = pt(layout.paperHeight - (layout.startY + r * (layout.itemHeight + layout.gapY) + layout.itemHeight))
                
                if (embeddedPage) page.drawPage(embeddedPage, { x: cellX, y: cellY, width: safeW, height: safeH })
                
                const val = Number(specs.startNum) + Math.floor(itemIdx / Number(specs.repeatCount)) * Number(specs.increaseBy)
                const textX = cellX + ax + pt(Number(specs.offsetX))
                const textY = cellY + ay - pt(Number(specs.offsetY))
                drawRotatedTextPdfLib(page, formatNumber(val), renderFont, safeFontPt, textColor, textX, textY, safeRot, charSpacingPt, specs.anchor)
              }
            }
          }
        }

        const diePage = outDoc.addPage([pW, pH])
        drawSummaMarksPdfLib(diePage, specs, layout)
        
        const strokeColor = cmyk(0, 1, 0, 0)
        const thick = pt(0.3)
        const isSingleLineGrid = Number(specs.gapX) === 0 && Number(specs.gapY) === 0 && Number(specs.cornerRadius) === 0
        
        if (isSingleLineGrid && cols > 0 && rows > 0) {
           const totalW = pt(cols * layout.itemWidth)
           const totalH = pt(rows * layout.itemHeight)
           const startX = pt(layout.startX)
           const startY = pH - pt(layout.startY) - totalH
           
           diePage.drawRectangle({ x: startX, y: startY, width: totalW, height: totalH, borderColor: strokeColor, borderWidth: thick })
           
           for (let c = 1; c < cols; c++) {
             const x = startX + pt(c * layout.itemWidth)
             diePage.drawLine({ start: {x, y: startY}, end: {x, y: startY + totalH}, color: strokeColor, thickness: thick })
           }
           for (let r = 1; r < rows; r++) {
             const y = startY + pt(r * layout.itemHeight)
             diePage.drawLine({ start: {x: startX, y}, end: {x: startX + totalW, y}, color: strokeColor, thickness: thick })
           }
        } else {
           const rRadius = pt(Number(specs.cornerRadius) || 0)
           for (let r = 0; r < rows; r++) {
             for (let c = 0; c < cols; c++) {
               const cellX = pt(layout.startX + c * (layout.itemWidth + layout.gapX))
               const cellY = pH - pt(layout.startY + r * (layout.itemHeight + layout.gapY) + layout.itemHeight)
               drawRoundedRectPdfLib(diePage, cellX, cellY, pt(layout.itemWidth), pt(layout.itemHeight), rRadius, strokeColor, thick)
             }
           }
        }
      }

      const pdfBytes = await outDoc.save()
      const blob = new Blob([pdfBytes] as any, { type: 'application/pdf' })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = `Sivelor_Import_${exportMode}.pdf`
      link.click()
    } catch (e) { alert('PDF üretilirken hata oluştu!') }
    setIsProcessing(false)
  }

  const getFontFamily = (ff: string) => {
    if (ff === 'CustomFont') return 'CustomFont'
    if (ff === 'arial') return 'Arial, sans-serif'
    if (ff === 'times') return '"Times New Roman", Times, serif'
    if (ff === 'courier') return '"Courier New", Courier, monospace'
    return 'Helvetica, Arial, sans-serif'
  }

  useEffect(() => {
    if (!canvasRef.current || !pdfInfo) return
    const ctx = canvasRef.current.getContext('2d')
    if (!ctx) return
    const itemW = Number(specs.width) || pdfInfo.w
    const itemH = Number(specs.height) || pdfInfo.h
    
    const { layout, itemsPerPage } = getLayoutInfo()
    
    const cWidth = mmToPx(exportMode === 'montage' && layout ? layout.paperWidth : itemW)
    const cHeight = mmToPx(exportMode === 'montage' && layout ? layout.paperHeight : itemH)
    canvasRef.current.width = cWidth
    canvasRef.current.height = cHeight

    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, cWidth, cHeight)

    const weightMap: Record<string, string> = { thin: '100', normal: 'normal', semibold: '600', bold: 'bold', 'extra-bold': '800' }

    const align = specs.anchor.includes('L') ? 'left' : specs.anchor.includes('R') ? 'right' : 'center'
    const baseline = specs.anchor.includes('T') ? 'top' : specs.anchor.includes('B') ? 'bottom' : 'middle'

    let ax = itemW / 2
    let ay = itemH / 2
    if (specs.anchor.includes('L')) ax = 0
    if (specs.anchor.includes('R')) ax = itemW
    if (specs.anchor.includes('T')) ay = 0
    if (specs.anchor.includes('B')) ay = itemH

    const drawTextOnCanvas = (cx: number, cy: number, val: number) => {
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate((Number(specs.textRotation) * Math.PI) / 180)
      const c = Number(specs.colorC) / 100, m = Number(specs.colorM) / 100, y = Number(specs.colorY) / 100, k = Number(specs.colorK) / 100
      ctx.fillStyle = `rgb(${Math.round(255 * (1 - c) * (1 - k))},${Math.round(255 * (1 - m) * (1 - k))},${Math.round(255 * (1 - y) * (1 - k))})`
      ctx.font = `${weightMap[specs.fontWeight || 'bold']} ${mmToPx(Number(specs.fontSizePt) * 0.3527)}px ${getFontFamily(specs.fontFamily)}`
      ctx.textAlign = align as CanvasTextAlign
      ctx.textBaseline = baseline as CanvasTextBaseline
      
      // YENİ: Canvas Önizlemesi İçin Espas (Letter Spacing) Eklendi
      if (specs.charSpacing !== 0) {
        ctx.letterSpacing = `${mmToPx(specs.charSpacing / 3.7795)}px`
      } else {
        ctx.letterSpacing = '0px'
      }

      ctx.fillText(formatNumber(val), 0, 0)
      ctx.restore()
    }

    const uniqueNums = Math.max(0, Math.floor((Number(specs.endNum) - Number(specs.startNum)) / (Number(specs.increaseBy) || 1)) + 1)
    const totalItems = uniqueNums * (Number(specs.repeatCount) || 1)

    if (exportMode === 'single') {
      if (pdfBackground) ctx.drawImage(pdfBackground, 0, 0, cWidth, cHeight)
      drawTextOnCanvas(mmToPx(ax + specs.offsetX), mmToPx(ay + specs.offsetY), specs.startNum)
    } else {
      if (!layout) return
      const totalPrintPages = itemsPerPage > 0 ? Math.ceil(totalItems / itemsPerPage) : 1

      for (let r = 0; r < layout.rows; r++) {
        for (let c = 0; c < layout.cols; c++) {
          const x = layout.startX + c * (itemW + Number(specs.gapX))
          const y = layout.startY + r * (itemH + Number(specs.gapY))
          if (r === 0 && c === 0 && pdfBackground) ctx.drawImage(pdfBackground, mmToPx(x), mmToPx(y), mmToPx(itemW), mmToPx(itemH))
          else { ctx.fillStyle = '#f4f4f5'; ctx.fillRect(mmToPx(x), mmToPx(y), mmToPx(itemW), mmToPx(itemH)) }
          
          const itemIdx = specs.orderMode === 'cut_stack' ? (r * layout.cols + c) * totalPrintPages : r * layout.cols + c
          if (itemIdx < totalItems) {
            const val = Number(specs.startNum) + Math.floor(itemIdx / Number(specs.repeatCount)) * Number(specs.increaseBy)
            drawTextOnCanvas(mmToPx(x + ax + specs.offsetX), mmToPx(y + ay + specs.offsetY), val)
          }
        }
      }

      if ((specs.templateMode === 'summa' || specs.templateMode === 'auto-summa') && layout.summaCfg) {
        ctx.fillStyle = '#000000'
        const mSize = mmToPx(layout.summaCfg.markerSize)
        const leftX = mmToPx(layout.summaCfg.staticSide)
        const rightX = mmToPx(layout.paperWidth - layout.summaCfg.staticSide - layout.summaCfg.markerSize)
        const topY = mmToPx(layout.summaCfg.staticTop)
        const bottomY = mmToPx(layout.paperHeight - layout.summaCfg.staticBottom - layout.summaCfg.markerSize)
        const midY = topY + (bottomY - topY) / 2
        const pts = [[leftX, topY], [rightX, topY], [leftX, midY], [rightX, midY], [leftX, bottomY], [rightX, bottomY]]
        pts.forEach(([px, py]) => ctx.fillRect(px as any, py as any, mSize, mSize))
        const bH = mmToPx(layout.summaCfg.barHeight)
        const bG = mmToPx(layout.summaCfg.barGap || 0)
        ctx.fillRect(leftX + mSize + bG, bottomY + (mSize - bH) / 2, rightX - bG - (leftX + mSize + bG), bH)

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
      }
    }
  }, [specs, pdfInfo, pdfBackground, exportMode, activePaper, workOrientation, getLayoutInfo, redrawTrigger])

  return (
    <div className='flex h-[calc(100vh-4rem)] w-full overflow-hidden bg-background'>
      <div className='flex-1 relative flex flex-col min-w-0 bg-accent/20'>
        <div className='w-full bg-card/80 backdrop-blur-md border-b border-border z-10 shrink-0 shadow-sm flex items-center justify-between px-6 py-3'>
          <div className='flex flex-col'><span className='text-[9px] text-muted-foreground uppercase tracking-[0.3em] font-bold italic leading-none'>Sivelor Prepress</span><span className='text-[8px] text-primary uppercase tracking-[0.2em] mt-1.5'>PDF Üzerine Numaratör</span></div>
          <div className='flex items-center gap-2'>
            <button onClick={handleResetPosition} disabled={!pdfFile} className={`text-[9px] px-4 py-2.5 rounded-full uppercase font-bold flex items-center gap-2 shadow-sm transition-colors ${pdfFile ? 'bg-muted text-foreground hover:bg-accent hover:text-accent-foreground border border-border' : 'bg-background text-muted-foreground opacity-50 cursor-not-allowed border border-border'}`}><FaCrosshairs /> Reset</button>
            <button onClick={handleAutoFit} disabled={!pdfFile} className={`text-[9px] px-5 py-2.5 rounded-full uppercase font-bold flex items-center gap-2 shadow-sm transition-colors ${pdfFile ? 'bg-primary text-primary-foreground hover:bg-primary/90' : 'bg-muted text-muted-foreground opacity-50 cursor-not-allowed border border-border'}`}><FaSearchPlus /> Ortala</button>
          </div>
        </div>

        <div
          ref={containerRef}
          className={`flex-1 relative w-full h-full overflow-hidden ${isDraggingCanvas ? 'cursor-grabbing' : 'cursor-grab'}`}
          onWheel={e => { if (!pdfFile) return; setZoomLevel(z => Math.max(0.05, Math.min(6, z + e.deltaY * -0.001))) }}
          onMouseDown={e => { if (e.button === 0 && pdfFile) { setIsDraggingCanvas(true); setCanvasDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y }) } }}
          onMouseMove={e => isDraggingCanvas && setPan({ x: e.clientX - canvasDragStart.x, y: e.clientY - canvasDragStart.y })}
          onMouseUp={() => setIsDraggingCanvas(false)}
          onMouseLeave={() => setIsDraggingCanvas(false)}
        >
          {!pdfFile ? (
            <div className='absolute inset-0 flex flex-col items-center justify-center gap-4 text-muted-foreground'>
              <div className='bg-background border border-border rounded-full p-8 shadow-sm'><FaUpload className='text-4xl text-primary/50' /></div>
              <p className='font-bold uppercase tracking-widest mt-2'>Dosya Hazırlanıyor...</p>
            </div>
          ) : (
            <div className='absolute top-1/2 left-1/2' style={{ transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px)) scale(${zoomLevel})`, transformOrigin: 'center center' }}>
              <canvas ref={canvasRef} className='shadow-[0_0_50px_rgba(0,0,0,0.15)] dark:shadow-[0_0_50px_rgba(0,0,0,0.5)]' />
            </div>
          )}
        </div>
      </div>

      <aside className='w-[340px] shrink-0 border-l border-border bg-card/50 backdrop-blur-xl flex flex-col z-20 shadow-[-8px_0_24px_rgba(0,0,0,0.02)] dark:shadow-[-8px_0_24px_rgba(0,0,0,0.2)]'>
        <SidebarImport
          pdfFile={pdfFile} pdfInfo={pdfInfo} isProcessing={isProcessing} specs={specs} setSpecs={setSpecs}
          exportMode={exportMode} setExportMode={setExportMode} activePaper={activePaper} setActivePaper={setActivePaper}
          workOrientation={workOrientation} setWorkOrientation={setWorkOrientation}
          onUpload={e => { if (e.target.files?.[0]) setSharedPdf(e.target.files[0]) }}
          onRemovePdf={() => setSharedPdf(null)}
          onProcess={processAndDownloadPDF}
          onFontUpload={e => {
            const file = e.target.files?.[0]
            if (!file) return
            const reader = new FileReader()
            reader.onload = ev => setSpecs(p => ({ ...p, customFontData: new Uint8Array(ev.target?.result as ArrayBuffer), customFontName: file.name.replace(/\.[^/.]+$/, ''), fontFamily: 'CustomFont' }))
            reader.readAsArrayBuffer(file)
          }}
        />
      </aside>
    </div>
  )
}