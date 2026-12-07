// apps/panel/app/(dashboard)/barcode/BarcodeClient.tsx
'use client'
//
// %100 client-side barkod ve QR üretimi.
// PrepressApp, handleApplyEngine, usePrintJob, formData, fetch('/api/...')
// bağlantısı YOK. Hiçbir ağ isteği atılmaz.

import React, { useState, useRef, useEffect, useCallback } from 'react'
import JsBarcode from 'jsbarcode'
import { ModuleCard, inputStyle, labelStyle } from '../global/shared-ui'
import {
  FaDownload,
  FaBarcode,
  FaVectorSquare,
  FaTextHeight,
  FaExclamationTriangle,
  FaListUl,
  FaRegCheckCircle,
  FaSpinner,
  FaMagic,
  FaPalette,
  FaShapes,
  FaFilePdf,
  FaArrowsAlt,
  FaFont,
  FaCopy
} from 'react-icons/fa'
import { FiDownload } from 'react-icons/fi'

import { WorkMode, PDFFormat, Specs, RowError } from './types'
import {
  BARCODE_GROUPS,
  JSBARCODE_FORMAT_MAP,
  FORMAT_INFO,
  ICON_PLACEHOLDER
} from './constants'

import { getSafeBarcodeData, generateDocument } from './pdf-generator'

// Hızlı erişim format kısayolları
const QUICK_FORMATS = [
  { val: 'EAN13',   label: 'EAN-13' },
  { val: 'CODE128', label: 'Code 128' },
  { val: 'QRCode',  label: 'QR Kod' },
]

export default function BarcodeClient () {
  // ── Refs ──────────────────────────────────────────────────────────────────
  const svgRef          = useRef<SVGSVGElement>(null)
  const qrRef           = useRef<HTMLDivElement>(null)
  const qrCodeInstance  = useRef<any>(null)

  // ── State ─────────────────────────────────────────────────────────────────
  const [isMounted,    setIsMounted]    = useState(false)
  const [workMode,     setWorkMode]     = useState<WorkMode>('single')
  const [pdfFormat,    setPdfFormat]    = useState<PDFFormat>('vector')
  const [error,        setError]        = useState<string | null>(null)
  const [warning,      setWarning]      = useState<string | null>(null)
  const [batchErrors,  setBatchErrors]  = useState<RowError[]>([])
  const [isProcessing, setIsProcessing] = useState(false)
  const [svgCopied,    setSvgCopied]    = useState(false)

  const [specs, setSpecs] = useState<Specs>({
    value: '9786051234567',
    batchValues: '9786051234567\n9786051234568',
    format: 'EAN13',
    width: 2, height: 100,
    displayValue: true, fontSize: 20, textMargin: 4,
    lineColor: '#000000',
    qrDotType: 'square', qrCornerSquareType: 'square', qrCornerDotType: 'square',
    qrColor: '#000000', qrBgColor: 'transparent',
    reserveIconSpace: false, iconSize: 0.22, iconMargin: 5,
    qrPageWidth: 50, qrPageHeight: 50, qrSize: 40,
    qrAnchor: 'center', qrPosX: 0, qrPosY: 0,
    qrAddText: false, qrTextType: 'value', qrCustomText: 'Özel Etiket',
    qrTextSize: 12, qrTextFont: 'helvetica', qrTextColor: '#000000',
    qrTextPosX: 25, qrTextPosY: 47, qrTextAnchor: 'center'
  })

  const isQR      = specs.format === 'QRCode'
  const activeInfo = FORMAT_INFO[specs.format]

  // ── SVG / QR eylem fonksiyonları (sıfır network request) ─────────────────

  const handleCopySvg = useCallback(async () => {
    if (isQR || !svgRef.current) return
    try {
      await navigator.clipboard.writeText(svgRef.current.outerHTML)
      setSvgCopied(true)
      setTimeout(() => setSvgCopied(false), 2200)
    } catch { /* clipboard izni olmayabilir */ }
  }, [isQR])

  const handleDownloadSvg = useCallback(() => {
    if (!isQR && svgRef.current) {
      const blob = new Blob([svgRef.current.outerHTML], { type: 'image/svg+xml' })
      const url  = URL.createObjectURL(blob)
      const a    = document.createElement('a')
      a.href = url; a.download = `barcode-${specs.value}.svg`
      document.body.appendChild(a); a.click()
      document.body.removeChild(a); URL.revokeObjectURL(url)
    } else if (isQR && qrCodeInstance.current) {
      // qr-code-styling kütüphanesi client-side SVG export
      qrCodeInstance.current.download({ name: `qrcode-${specs.value}`, extension: 'svg' })
    }
  }, [isQR, specs.value])

  // ── Batch validation ──────────────────────────────────────────────────────

  useEffect(() => {
    if (workMode === 'batch' && !isQR) {
      const rows = specs.batchValues.split('\n')
      const newErrors: RowError[] = []
      rows.forEach((row, index) => {
        const val = row.trim()
        if (!val) return
        if (['EAN13', 'ISBN13', 'EAN8', 'UPC', 'ITF14'].includes(specs.format)) {
          if (!/^\d+$/.test(val)) newErrors.push({ row: index + 1, value: val, reason: 'Sadece rakam içermeli' })
          else if (['EAN13', 'ISBN13'].includes(specs.format) && val.length < 12)
            newErrors.push({ row: index + 1, value: val, reason: 'En az 12 hane olmalı' })
        }
      })
      setBatchErrors(newErrors)
    } else {
      setBatchErrors([])
    }
  }, [specs.batchValues, specs.format, workMode, isQR])

  useEffect(() => setIsMounted(true), [])

  const update = (key: keyof Specs, val: string | boolean | number) =>
    setSpecs(p => ({ ...p, [key]: val }))

  const getQRPos = () => {
    let x = specs.qrPosX, y = specs.qrPosY
    const w = specs.qrSize, h = specs.qrSize
    const pw = specs.qrPageWidth, ph = specs.qrPageHeight
    if (['top-center', 'center', 'bottom-center'].includes(specs.qrAnchor))       x += (pw - w) / 2
    else if (['top-right', 'center-right', 'bottom-right'].includes(specs.qrAnchor)) x += (pw - w)
    if (['center-left', 'center', 'center-right'].includes(specs.qrAnchor))         y += (ph - h) / 2
    else if (['bottom-left', 'bottom-center', 'bottom-right'].includes(specs.qrAnchor)) y += (ph - h)
    return { x, y }
  }

  // ── Barkod / QR render (tamamen client-side, sıfır network) ──────────────

  useEffect(() => {
    if (!isMounted) return
    const previewVal = workMode === 'single' ? specs.value : specs.batchValues.split('\n')[0] || ''
    if (!previewVal) {
      setError('Veri bekleniyor...')
      if (svgRef.current) svgRef.current.innerHTML = ''
      if (qrRef.current)  qrRef.current.innerHTML  = ''
      return
    }
    if (isQR) {
      import('qr-code-styling').then(({ default: QRCodeStyling }) => {
        const qrOpts = {
          data: previewVal,
          image: specs.reserveIconSpace ? ICON_PLACEHOLDER : '',
          imageOptions: { crossOrigin: 'anonymous' as const, margin: specs.iconMargin, imageSize: specs.iconSize, hideBackgroundDots: true },
          dotsOptions: { color: specs.qrColor, type: specs.qrDotType },
          cornersSquareOptions: { color: specs.qrColor, type: specs.qrCornerSquareType },
          cornersDotOptions: { color: specs.qrColor, type: specs.qrCornerDotType },
          backgroundOptions: { color: specs.qrBgColor === 'transparent' ? '#ffffff00' : specs.qrBgColor }
        }
        if (!qrCodeInstance.current) {
          qrCodeInstance.current = new QRCodeStyling({ width: 1000, height: 1000, type: 'svg', margin: 0, ...qrOpts })
          if (qrRef.current) { qrRef.current.innerHTML = ''; qrCodeInstance.current.append(qrRef.current) }
        } else {
          qrCodeInstance.current.update(qrOpts)
        }
        setError(null); setWarning(null)
      })
    } else {
      if (!svgRef.current) return
      try {
        const { safeVal, warning } = getSafeBarcodeData(previewVal, specs.format)
        JsBarcode(svgRef.current, safeVal, {
          format: JSBARCODE_FORMAT_MAP[specs.format],
          width: specs.width, height: specs.height,
          displayValue: specs.displayValue, fontSize: specs.fontSize, textMargin: specs.textMargin,
          margin: 0, background: 'transparent', lineColor: specs.lineColor, fontOptions: 'bold',
          valid: (valid) => { if (!valid) throw new Error('Invalid') }
        })
        setError(null); setWarning(warning)
      } catch {
        svgRef.current.innerHTML = ''
        setError(`Girdiğiniz veri "${specs.format}" kurallarına uymuyor.`)
        setWarning(null)
      }
    }
  }, [specs, workMode, isQR, isMounted])

  // ── PDF üretimi (jsPDF + svg2pdf — client-side) ───────────────────────────

  const handleGeneratePDF = async () => {
    if (batchErrors.length > 0) return alert('Lütfen listedeki hataları düzeltin.')
    setIsProcessing(true)
    try {
      await generateDocument(workMode, pdfFormat, specs, isQR)
    } catch (e) {
      console.error(e); alert('PDF üretilirken beklenmeyen bir hata oluştu.')
    } finally {
      setIsProcessing(false)
    }
  }

  if (!isMounted) return null

  const previewVal = workMode === 'single' ? specs.value : specs.batchValues.split('\n')[0] || ''

  return (
    <div className='flex h-full w-full overflow-hidden bg-background'>

      {/* ── ORTA ALAN: Önizleme ─────────────────────────────────────────── */}
      <div className='flex-1 relative flex flex-col min-w-0 bg-accent/20'>
        <div className='w-full bg-card/80 backdrop-blur-md border-b border-border z-10 shrink-0 shadow-sm flex items-center justify-between px-6 py-3'>
          <div className='flex flex-col'>
            <span className='text-[9px] text-muted-foreground uppercase tracking-[0.3em] font-bold italic leading-none'>Canlı Önizleme</span>
            <span className='text-[8px] text-primary uppercase tracking-[0.2em] mt-1.5'>Barkod & QR Kod Üretimi</span>
          </div>
          <div className='flex items-center gap-4 bg-background/50 px-6 py-2 rounded-full border border-border shadow-sm'>
            <span className='text-[10px] text-primary uppercase font-bold tracking-widest'>Format:</span>
            <span className='text-sm font-black italic text-foreground leading-none'>{specs.format}</span>
          </div>
        </div>

        <div className='flex-1 w-full h-full relative flex flex-col items-center justify-center p-10 overflow-hidden'>
          {/* Hata overlay */}
          {error && (
            <div className='absolute inset-0 z-20 bg-background/90 backdrop-blur-sm flex flex-col items-center justify-center p-10'>
              <div className='bg-red-500/5 border border-red-500/20 p-8 rounded-3xl flex flex-col items-center gap-4 animate-in fade-in zoom-in duration-300 max-w-lg text-center shadow-2xl'>
                <FaExclamationTriangle className='text-5xl text-red-500/80' />
                <h3 className='text-red-500 font-black tracking-widest uppercase'>Format Uyumsuzluğu</h3>
                <p className='text-muted-foreground text-[11px] leading-relaxed'>{error}</p>
              </div>
            </div>
          )}

          <div className={`group relative w-full h-full flex flex-col items-center justify-center gap-5 transition-all duration-500 ${error ? 'opacity-0 scale-95' : 'opacity-100 scale-100'}`}>
            {warning && !error && (
              <div className='absolute top-4 left-1/2 -translate-x-1/2 z-30 bg-background border border-amber-500/30 text-amber-500 px-4 py-2 rounded-full text-[10px] font-bold tracking-widest flex items-center gap-2 whitespace-nowrap shadow-xl'>
                <FaRegCheckCircle /> {warning}
              </div>
            )}

            {/* Önizleme */}
            {!isQR ? (
              <div className='bg-white p-12 rounded-[2rem] shadow-2xl transition-transform duration-500 group-hover:scale-[1.02] border border-border flex items-center justify-center min-w-[250px] min-h-[200px]'>
                <svg ref={svgRef} className='max-w-full h-auto block'></svg>
              </div>
            ) : (
              <svg
                viewBox={`0 0 ${specs.qrPageWidth} ${specs.qrPageHeight}`}
                className='max-w-full max-h-full shadow-2xl bg-white border border-border transition-all duration-500'
                style={{ aspectRatio: `${specs.qrPageWidth} / ${specs.qrPageHeight}` }}
              >
                <foreignObject x={getQRPos().x} y={getQRPos().y} width={specs.qrSize} height={specs.qrSize}>
                  <div ref={qrRef} className='w-full h-full [&>svg]:w-full [&>svg]:h-full' />
                </foreignObject>
                {specs.qrAddText && (
                  <text
                    x={specs.qrTextPosX} y={specs.qrTextPosY}
                    fill={specs.qrTextColor} fontSize={specs.qrTextSize * 0.352777}
                    fontFamily={specs.qrTextFont}
                    textAnchor={specs.qrTextAnchor === 'center' ? 'middle' : specs.qrTextAnchor === 'right' ? 'end' : 'start'}
                    dominantBaseline='auto'
                  >
                    {specs.qrTextType === 'value' ? previewVal : specs.qrCustomText}
                  </text>
                )}
              </svg>
            )}

            {/* SVG / QR Eylem Butonları */}
            {!error && (
              <div className='flex items-center gap-2.5'>
                {!isQR && (
                  <button
                    type='button'
                    onClick={handleCopySvg}
                    className={`flex items-center gap-2 px-4 py-2 rounded-full text-[10px] font-bold uppercase tracking-widest transition-all border shadow-sm ${
                      svgCopied
                        ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                        : 'bg-background border-border text-muted-foreground hover:text-foreground hover:border-sky-500/60 hover:bg-sky-500/5'
                    }`}
                  >
                    <FaCopy className='text-[10px]' />
                    {svgCopied ? '✓ Kopyalandı' : 'SVG Kopyala'}
                  </button>
                )}
                <button
                  type='button'
                  onClick={handleDownloadSvg}
                  className='flex items-center gap-2 px-4 py-2 rounded-full text-[10px] font-bold uppercase tracking-widest border border-border bg-background text-muted-foreground hover:text-foreground hover:border-sky-500/60 hover:bg-sky-500/5 transition-all shadow-sm'
                >
                  <FiDownload className='text-[11px]' />
                  SVG İndir
                </button>
              </div>
            )}

            {workMode === 'batch' && (
              <div className='absolute bottom-4 text-[10px] text-muted-foreground uppercase font-bold tracking-[0.2em] text-center'>
                * Listedeki ilk kod önizleniyor
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── SAĞ ALAN: Ayarlar ───────────────────────────────────────────── */}
      <aside className='w-[340px] shrink-0 border-l border-border bg-card/50 backdrop-blur-xl flex flex-col z-20 shadow-[-8px_0_24px_rgba(0,0,0,0.02)] dark:shadow-[-8px_0_24px_rgba(0,0,0,0.2)]'>
        <div className='p-4 border-b border-border'>
          <div className='grid grid-cols-2 gap-2'>
            {(['single', 'batch'] as WorkMode[]).map(m => (
              <button type='button' key={m} onClick={() => setWorkMode(m)}
                className={`text-[9px] uppercase py-2.5 rounded-lg border font-bold transition-all shadow-sm flex items-center justify-center gap-2 ${
                  workMode === m
                    ? 'bg-primary/10 border-primary/50 text-primary shadow-inner'
                    : 'bg-background border-border text-muted-foreground hover:bg-muted/50'
                }`}
              >
                {m === 'single' ? <><FaBarcode className='text-xs' /> Tekli</> : <><FaListUl className='text-xs' /> Toplu Liste</>}
              </button>
            ))}
          </div>
        </div>

        <div className='flex-1 overflow-y-auto p-4 space-y-4 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-border [&::-webkit-scrollbar-thumb]:rounded-full'>
          <ModuleCard title='Yapılandırma & Veri' icon={<FaBarcode />} active hideToggle={true}>
            <div className='space-y-3'>
              {/* Hızlı format kısayolları */}
              <div>
                <label className={labelStyle}>Hızlı Seçim</label>
                <div className='flex gap-1.5'>
                  {QUICK_FORMATS.map(f => (
                    <button type='button' key={f.val} onClick={() => update('format', f.val)}
                      className={`flex-1 py-1.5 text-[9px] font-bold rounded-md border transition-all ${
                        specs.format === f.val
                          ? 'bg-sky-500/10 border-sky-500/50 text-sky-700 dark:text-sky-400'
                          : 'bg-background border-border text-muted-foreground hover:text-foreground hover:border-sky-500/40'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tam format listesi */}
              <div>
                <label className={labelStyle}>Tüm Formatlar</label>
                <select value={specs.format} onChange={e => update('format', e.target.value)} className={`${inputStyle} font-mono`}>
                  {BARCODE_GROUPS.map((group, idx) => (
                    <optgroup key={idx} label={group.name} className='bg-background text-muted-foreground font-bold'>
                      {group.options.map((opt, i) => (
                        <option key={i} value={opt.val} className='text-foreground font-normal'>{opt.label}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              {workMode === 'single' ? (
                <div>
                  <label className={labelStyle}>Veri (Değer)</label>
                  <input type='text' value={specs.value} onChange={e => update('value', e.target.value)}
                    className={`${inputStyle} text-foreground font-mono tracking-widest`} />
                </div>
              ) : (
                <div>
                  <label className={labelStyle}>Liste (Satır Satır)</label>
                  <textarea value={specs.batchValues} onChange={e => update('batchValues', e.target.value)}
                    className={`${inputStyle} h-32 resize-none font-mono custom-scrollbar`} />
                  {batchErrors.length > 0 && (
                    <div className='mt-2 p-3 bg-red-500/10 border border-red-500/20 rounded-xl'>
                      <p className='text-[10px] text-red-500 font-bold uppercase mb-2 flex items-center gap-1'>
                        <FaExclamationTriangle /> Hata Raporu
                      </p>
                      <div className='max-h-24 overflow-y-auto custom-scrollbar space-y-1.5'>
                        {batchErrors.map((err, i) => (
                          <p key={i} className='text-[10px] text-muted-foreground border-b border-border pb-1'>
                            <span className='font-bold text-red-400'>{err.row}. Satır:</span> {err.reason}<br />
                            <span className='opacity-50 break-all'>{err.value}</span>
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className='bg-card border border-border p-3 rounded-xl space-y-2.5 mt-2'>
                <p className='text-[10px] text-muted-foreground leading-relaxed'>
                  <span className='font-bold text-primary mr-1'>Bilgi:</span>
                  {activeInfo?.tip || 'Mevcut standart kullanılır.'}
                </p>
                {activeInfo?.example && (
                  <div className='flex items-center gap-2 pt-2 border-t border-border'>
                    <span className='text-[9px] font-bold text-muted-foreground uppercase tracking-wider'>Örnek:</span>
                    <button type='button'
                      onClick={() => {
                        if (workMode === 'single') update('value', activeInfo.example)
                        else update('batchValues', `${activeInfo.example}\n${isQR ? activeInfo.example + '/2' : activeInfo.example.slice(0, -1) + '9'}`)
                      }}
                      className='group flex items-center gap-1.5 px-2.5 py-1 bg-primary/10 text-primary hover:bg-primary/20 border border-primary/20 rounded-lg transition-all'
                    >
                      <FaMagic className='text-[8px] group-hover:scale-110 transition-transform' />
                      <span className='text-[10px] font-mono tracking-wider font-bold truncate max-w-[150px]'>{activeInfo.example}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </ModuleCard>

          {!isQR && (
            <>
              <ModuleCard title='Tipografi & Görünüm' icon={<FaTextHeight />} active startClosed={true} hideToggle={true}>
                <div className='flex items-center gap-2 mb-3'>
                  <input type='checkbox' checked={specs.displayValue} onChange={e => update('displayValue', e.target.checked)}
                    className='w-4 h-4 rounded border-border bg-background accent-primary cursor-pointer' />
                  <label className='text-[10px] font-bold text-foreground uppercase tracking-widest cursor-pointer'
                    onClick={() => update('displayValue', !specs.displayValue)}>Rakamları Göster</label>
                </div>
                {specs.displayValue && (
                  <div className='grid grid-cols-2 gap-3'>
                    <div><label className={labelStyle}>Yazı Puntosu</label>
                      <input type='number' value={specs.fontSize} onChange={e => update('fontSize', e.target.value)} className={inputStyle} /></div>
                    <div><label className={labelStyle}>Yazı Boşluğu</label>
                      <input type='number' value={specs.textMargin} onChange={e => update('textMargin', e.target.value)} className={inputStyle} /></div>
                  </div>
                )}
              </ModuleCard>

              <ModuleCard title='Barkod Çizgileri' icon={<FaVectorSquare />} active startClosed={true} hideToggle={true}>
                <div className='grid grid-cols-2 gap-3 mb-3'>
                  <div><label className={labelStyle}>Çizgi Kalınlığı</label>
                    <input type='number' value={specs.width} onChange={e => update('width', e.target.value)} className={inputStyle} /></div>
                  <div><label className={labelStyle}>Yükseklik</label>
                    <input type='number' value={specs.height} onChange={e => update('height', e.target.value)} className={inputStyle} /></div>
                </div>
                <div className='pt-3 border-t border-border'>
                  <label className={labelStyle}>Barkod Rengi</label>
                  <input type='color' value={specs.lineColor} onChange={e => update('lineColor', e.target.value)}
                    className='w-full h-8 rounded cursor-pointer border border-border bg-transparent p-0.5' />
                </div>
              </ModuleCard>
            </>
          )}

          {isQR && (
            <>
              <ModuleCard title='Sayfa & Yerleşim (QR)' icon={<FaArrowsAlt />} active hideToggle={true}>
                <div className='grid grid-cols-2 gap-3 mb-3'>
                  <div><label className={labelStyle}>Sayfa Genişlik (mm)</label>
                    <input type='number' value={specs.qrPageWidth} onChange={e => update('qrPageWidth', Number(e.target.value))} className={inputStyle} /></div>
                  <div><label className={labelStyle}>Sayfa Yükseklik (mm)</label>
                    <input type='number' value={specs.qrPageHeight} onChange={e => update('qrPageHeight', Number(e.target.value))} className={inputStyle} /></div>
                </div>
                <div className='grid grid-cols-2 gap-3 pt-3 border-t border-border mb-3'>
                  <div><label className={labelStyle}>QR Boyutu (mm)</label>
                    <input type='number' value={specs.qrSize} onChange={e => update('qrSize', Number(e.target.value))} className={inputStyle} /></div>
                  <div><label className={labelStyle}>Bağlantı Noktası</label>
                    <select value={specs.qrAnchor} onChange={e => update('qrAnchor', e.target.value)} className={inputStyle}>
                      <option value='top-left'>Sol Üst</option><option value='top-center'>Üst Orta</option>
                      <option value='top-right'>Sağ Üst</option><option value='center-left'>Sol Orta</option>
                      <option value='center'>Tam Merkez</option><option value='center-right'>Sağ Orta</option>
                      <option value='bottom-left'>Sol Alt</option><option value='bottom-center'>Alt Orta</option>
                      <option value='bottom-right'>Sağ Alt</option>
                    </select>
                  </div>
                </div>
                <div className='grid grid-cols-2 gap-3'>
                  <div><label className={labelStyle}>Uzaklık X (mm)</label>
                    <input type='number' value={specs.qrPosX} onChange={e => update('qrPosX', Number(e.target.value))} className={inputStyle} /></div>
                  <div><label className={labelStyle}>Uzaklık Y (mm)</label>
                    <input type='number' value={specs.qrPosY} onChange={e => update('qrPosY', Number(e.target.value))} className={inputStyle} /></div>
                </div>
              </ModuleCard>

              <ModuleCard title='Etiket Yazısı (Text)' icon={<FaFont />} active hideToggle={true}>
                <div className='flex items-center gap-2 mb-3'>
                  <input type='checkbox' checked={specs.qrAddText} onChange={e => update('qrAddText', e.target.checked)}
                    className='w-4 h-4 rounded border-border bg-background accent-primary cursor-pointer' />
                  <label className='text-[10px] font-bold text-foreground uppercase tracking-widest cursor-pointer'
                    onClick={() => update('qrAddText', !specs.qrAddText)}>Sayfaya Yazı Ekle</label>
                </div>
                {specs.qrAddText && (
                  <div className='space-y-3 pt-3 border-t border-border'>
                    <div><label className={labelStyle}>Yazı Kaynağı</label>
                      <select value={specs.qrTextType} onChange={e => update('qrTextType', e.target.value)} className={inputStyle}>
                        <option value='value'>QR Değeri (Otomatik)</option>
                        <option value='custom'>Özel Metin</option>
                      </select>
                    </div>
                    {specs.qrTextType === 'custom' && (
                      <div><label className={labelStyle}>Özel Metniniz</label>
                        <input type='text' value={specs.qrCustomText} onChange={e => update('qrCustomText', e.target.value)} className={inputStyle} /></div>
                    )}
                    <div className='grid grid-cols-3 gap-2 pt-3 border-t border-border'>
                      <div><label className={labelStyle}>Punto</label>
                        <input type='number' value={specs.qrTextSize} onChange={e => update('qrTextSize', Number(e.target.value))} className={inputStyle} /></div>
                      <div><label className={labelStyle}>Font</label>
                        <select value={specs.qrTextFont} onChange={e => update('qrTextFont', e.target.value)} className={inputStyle}>
                          <option value='helvetica'>Helvetica</option><option value='times'>Times</option><option value='courier'>Courier</option>
                        </select>
                      </div>
                      <div><label className={labelStyle}>Renk</label>
                        <input type='color' value={specs.qrTextColor} onChange={e => update('qrTextColor', e.target.value)}
                          className='w-full h-[34px] rounded cursor-pointer border border-border bg-transparent p-0.5' /></div>
                    </div>
                    <div className='grid grid-cols-3 gap-2'>
                      <div><label className={labelStyle}>Poz. X</label>
                        <input type='number' value={specs.qrTextPosX} onChange={e => update('qrTextPosX', Number(e.target.value))} className={inputStyle} /></div>
                      <div><label className={labelStyle}>Poz. Y</label>
                        <input type='number' value={specs.qrTextPosY} onChange={e => update('qrTextPosY', Number(e.target.value))} className={inputStyle} /></div>
                      <div><label className={labelStyle}>Hizalama</label>
                        <select value={specs.qrTextAnchor} onChange={e => update('qrTextAnchor', e.target.value)} className={inputStyle}>
                          <option value='left'>Sol</option><option value='center'>Orta</option><option value='right'>Sağ</option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </ModuleCard>

              <ModuleCard title='Renk Ayarları' icon={<FaPalette />} active startClosed={true} hideToggle={true}>
                <div className='grid grid-cols-2 gap-3'>
                  <div><label className={labelStyle}>QR Rengi</label>
                    <input type='color' value={specs.qrColor} onChange={e => update('qrColor', e.target.value)}
                      className='w-full h-8 rounded cursor-pointer border border-border bg-transparent p-0.5' /></div>
                  <div><label className={labelStyle}>Zemin</label>
                    <select value={specs.qrBgColor} onChange={e => update('qrBgColor', e.target.value)} className={inputStyle}>
                      <option value='transparent'>Şeffaf</option><option value='#ffffff'>Beyaz</option>
                    </select>
                  </div>
                </div>
              </ModuleCard>

              <ModuleCard title='Desen & Görünüm' icon={<FaShapes />} active startClosed={true} hideToggle={true}>
                <div className='space-y-4'>
                  <div><label className={labelStyle}>İç Desen (Gövde)</label>
                    <select value={specs.qrDotType} onChange={e => update('qrDotType', e.target.value)} className={inputStyle}>
                      <option value='square'>Kareler</option><option value='rounded'>Yuvarlak Noktalar</option>
                      <option value='classy'>Klasik Akıcı</option><option value='extra-rounded'>Ekstra Yuvarlak</option>
                    </select>
                  </div>
                  <div className='grid grid-cols-2 gap-3'>
                    <div><label className={labelStyle}>Dış Çerçeve</label>
                      <select value={specs.qrCornerSquareType} onChange={e => update('qrCornerSquareType', e.target.value)} className={inputStyle}>
                        <option value='square'>Kare</option><option value='extra-rounded'>Ekstra Oval</option>
                        <option value='rounded'>Yuvarlak</option><option value='dot'>Nokta</option>
                      </select>
                    </div>
                    <div><label className={labelStyle}>İç Nokta</label>
                      <select value={specs.qrCornerDotType} onChange={e => update('qrCornerDotType', e.target.value)} className={inputStyle}>
                        <option value='square'>Kare</option><option value='dot'>Yuvarlak</option>
                      </select>
                    </div>
                  </div>
                  <div className='pt-3 border-t border-border flex flex-col gap-3'>
                    <div className='flex items-center gap-2'>
                      <input type='checkbox' checked={specs.reserveIconSpace} onChange={e => update('reserveIconSpace', e.target.checked)}
                        className='w-4 h-4 rounded border-border bg-background accent-primary cursor-pointer' />
                      <label className='text-[10px] font-bold text-foreground uppercase tracking-widest cursor-pointer'
                        onClick={() => update('reserveIconSpace', !specs.reserveIconSpace)}>Ortada İkon Boşluğu Aç</label>
                    </div>
                    {specs.reserveIconSpace && (
                      <div className='bg-card p-3 rounded-lg border border-border space-y-3'>
                        <div className='space-y-1.5'>
                          <label className='text-[9px] font-bold text-muted-foreground uppercase tracking-widest'>Boyut</label>
                          <div className='flex bg-background rounded border border-border p-1'>
                            {[0.15, 0.22, 0.3].map((s, i) => (
                              <button type='button' key={i} onClick={() => update('iconSize', s)}
                                className={`flex-1 py-1.5 text-[9px] font-bold uppercase rounded transition-colors ${specs.iconSize === s ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                                {i === 0 ? 'Küçük' : i === 1 ? 'Orta' : 'Büyük'}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className='space-y-1.5'>
                          <label className='text-[9px] font-bold text-muted-foreground uppercase tracking-widest'>Çerçeve İtme</label>
                          <div className='flex bg-background rounded border border-border p-1'>
                            {[0, 5, 10].map((m, i) => (
                              <button type='button' key={i} onClick={() => update('iconMargin', m)}
                                className={`flex-1 py-1.5 text-[9px] font-bold uppercase rounded transition-colors ${specs.iconMargin === m ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                                {i === 0 ? 'Yok' : i === 1 ? 'İnce' : 'Kalın'}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </ModuleCard>
            </>
          )}
        </div>

        {/* Alt panel */}
        <div className='p-4 border-t border-border bg-card mt-auto shrink-0 shadow-[0_-4px_15px_rgba(0,0,0,0.02)] space-y-3'>
          <ModuleCard title='Çıktı Formatı' icon={<FaFilePdf />} active hideToggle={true}>
            <div className='grid grid-cols-2 gap-2'>
              {(['vector', 'raster'] as PDFFormat[]).map(f => (
                <button type='button' key={f} onClick={() => setPdfFormat(f)}
                  className={`text-[9px] uppercase py-2.5 rounded-lg border font-bold transition-all shadow-sm ${
                    pdfFormat === f
                      ? 'bg-primary/10 border-primary/50 text-primary shadow-inner'
                      : 'bg-background border-border text-muted-foreground hover:bg-muted/50'
                  }`}
                >
                  {f === 'vector' ? 'Vektör (SVG)' : 'Resim (PNG)'}
                </button>
              ))}
            </div>
          </ModuleCard>
          <button
            type='button'
            onClick={handleGeneratePDF}
            disabled={isProcessing || batchErrors.length > 0 || !!error}
            className={`w-full py-3.5 rounded-lg text-[10px] font-black tracking-[0.2em] uppercase transition-all flex items-center justify-center gap-2 ${
              error || isProcessing
                ? 'bg-muted text-muted-foreground cursor-not-allowed border border-border'
                : 'bg-primary text-primary-foreground hover:bg-primary/90 shadow-lg shadow-primary/20'
            }`}
          >
            {isProcessing ? <FaSpinner className='animate-spin text-sm' /> : <FaDownload className='text-sm' />}
            {isProcessing ? 'PDF Üretiliyor...' : 'PDF İndir'}
          </button>
        </div>
      </aside>
    </div>
  )
}
