'use client'
// apps/panel/app/(dashboard)/color/page.tsx

import React, { useState, useRef, useEffect, useCallback } from 'react'
import { useSearchParams } from 'next/navigation'
import { usePrintJob } from '@/lib/stores/print-job.store'
import {
  CMYK,
  PaperSize,
  PAPER_PRESETS,
  TemplateSpec,
  TEMPLATE_PRESETS
} from '@/lib/constants'
import Sidebar from './_components/Sidebar'
import type { CanvasBoardRef } from './_components/CanvasBoard'
import dynamic from 'next/dynamic'

const CanvasBoard = dynamic(() => import('./_components/CanvasBoard'), {
  ssr: false,
  loading: () => (
    <div className='absolute inset-0 flex items-center justify-center bg-accent/20'>
      <span className='animate-pulse text-muted-foreground text-[10px] uppercase tracking-widest font-bold'>
        Skala Motoru Yükleniyor...
      </span>
    </div>
  )
})

export interface AppSettings {
  patchSizeMm: number
  gapMm: number
  topChannel: string
  topStep: number
  bottomChannel: string
  bottomStep: number
  leftChannel: string
  leftStep: number
  rightChannel: string
  rightStep: number
  isAutoFit: boolean
  manualRows: number
  manualCols: number
}

export interface GridCoord { r: number; c: number }

// ── HEX / CMYK dönüşüm yardımcıları ─────────────────────────────────────────

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.replace('#', '').trim()
  if (clean.length !== 6) return null
  const r = parseInt(clean.substring(0, 2), 16)
  const g = parseInt(clean.substring(2, 4), 16)
  const b = parseInt(clean.substring(4, 6), 16)
  if (isNaN(r) || isNaN(g) || isNaN(b)) return null
  return { r, g, b }
}

function rgbToCmyk(r: number, g: number, b: number): CMYK {
  const r1 = r / 255, g1 = g / 255, b1 = b / 255
  const k = 1 - Math.max(r1, g1, b1)
  if (k >= 1) return { c: 0, m: 0, y: 0, k: 100 }
  return {
    c: Math.round((1 - r1 - k) / (1 - k) * 100),
    m: Math.round((1 - g1 - k) / (1 - k) * 100),
    y: Math.round((1 - b1 - k) / (1 - k) * 100),
    k: Math.round(k * 100),
  }
}

function cmykToRgb(c: number, m: number, y: number, k: number) {
  const r = Math.round(255 * (1 - c / 100) * (1 - k / 100))
  const g = Math.round(255 * (1 - m / 100) * (1 - k / 100))
  const b = Math.round(255 * (1 - y / 100) * (1 - k / 100))
  return `rgb(${r},${g},${b})`
}

function clamp(v: number) { return Math.max(0, Math.min(100, Math.round(v))) }

// ── HEX Kartela Bileşeni ─────────────────────────────────────────────────────

interface KartelaProps { onClose: () => void }

function HexKartela({ onClose }: KartelaProps) {
  const [hexInput, setHexInput] = useState('#FF6B35')
  const [cmyk, setCmyk] = useState<CMYK | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => {
    const rgb = hexToRgb(hexInput)
    if (rgb) setCmyk(rgbToCmyk(rgb.r, rgb.g, rgb.b))
    else setCmyk(null)
  }, [hexInput])

  const copyValue = useCallback((c: CMYK) => {
    const text = `C:${c.c} M:${c.m} Y:${c.y} K:${c.k}`
    navigator.clipboard.writeText(text).catch(() => {})
    setCopied(text)
    setTimeout(() => setCopied(null), 1800)
  }, [])

  const CHANNELS: { key: keyof CMYK; label: string; color: string }[] = [
    { key: 'c', label: 'C · Cyan',    color: '#00bcd4' },
    { key: 'm', label: 'M · Magenta', color: '#e91e8c' },
    { key: 'y', label: 'Y · Yellow',  color: '#f5c200' },
    { key: 'k', label: 'K · Key',     color: '#333333' },
  ]
  const DELTAS = [-10, -5, 0, +5, +10]

  return (
    <div className="absolute bottom-0 left-0 right-0 z-30 bg-background/96 dark:bg-background/98 backdrop-blur-xl border-t border-border shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-border">
        <div className="flex items-center gap-3">
          <span className="text-[10px] font-bold uppercase tracking-widest text-foreground">HEX → CMYK Kartela</span>
          <input
            type="text"
            value={hexInput}
            onChange={e => setHexInput(e.target.value)}
            placeholder="#FF6B35"
            spellCheck={false}
            className="w-28 h-7 px-2 text-[11px] font-mono bg-muted border border-border rounded-md focus:outline-none focus:ring-1 focus:ring-primary"
          />
          {cmyk && (
            <span className="text-[10px] text-muted-foreground font-mono">
              C:{cmyk.c} M:{cmyk.m} Y:{cmyk.y} K:{cmyk.k}
            </span>
          )}
          {hexToRgb(hexInput) && (
            <div
              className="w-5 h-5 rounded-sm border border-border shadow-inner shrink-0"
              style={{ background: hexInput.startsWith('#') ? hexInput : `#${hexInput}` }}
            />
          )}
        </div>
        <button onClick={onClose} className="text-[11px] text-muted-foreground hover:text-foreground px-2 py-1 rounded transition-colors">✕ Kapat</button>
      </div>

      {!cmyk && (
        <div className="px-4 py-3 text-[11px] text-muted-foreground">Geçerli bir HEX kodu girin (örn. #FF6B35)</div>
      )}

      {/* Varyasyon grid */}
      {cmyk && (
        <div className="px-4 py-3 space-y-2">
          {copied && (
            <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 mb-1">✓ Kopyalandı: {copied}</div>
          )}
          {CHANNELS.map(ch => (
            <div key={ch.key} className="flex items-center gap-2">
              <span className="text-[9px] font-bold uppercase tracking-widest w-16 shrink-0" style={{ color: ch.color }}>
                {ch.label}
              </span>
              <div className="flex gap-1.5">
                {DELTAS.map(delta => {
                  const val = clamp(cmyk[ch.key] + delta)
                  const variation: CMYK = { ...cmyk, [ch.key]: val }
                  const isBase = delta === 0
                  const bgColor = cmykToRgb(variation.c, variation.m, variation.y, variation.k)
                  return (
                    <button
                      key={delta}
                      title={`C:${variation.c} M:${variation.m} Y:${variation.y} K:${variation.k}\nTıkla: Kopyala`}
                      onClick={() => copyValue(variation)}
                      className={`group relative flex flex-col items-center gap-0.5 rounded-md overflow-hidden transition-all hover:scale-105 hover:shadow-md ${isBase ? 'ring-2 ring-offset-1 ring-primary/60' : ''}`}
                    >
                      <div
                        className="w-10 h-10 rounded-t-md"
                        style={{ background: bgColor }}
                      />
                      <div className={`px-0.5 pb-1 text-center bg-card/80 w-full ${isBase ? 'bg-primary/5' : ''}`}>
                        <div className="text-[7px] font-mono text-muted-foreground leading-tight">
                          {delta > 0 ? `+${delta}` : delta === 0 ? '±0' : `${delta}`}
                        </div>
                        <div className="text-[6.5px] font-mono leading-tight text-foreground/60">
                          {variation.c}/{variation.m}/{variation.y}/{variation.k}
                        </div>
                      </div>
                      <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 bg-black/30 rounded-md transition-opacity">
                        <span className="text-[8px] text-white font-bold">Kopyala</span>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Ana İçerik Bileşeni (workspace'e export edilir) ──────────────────────────

export function ColorToolContent() {
  const searchParams = useSearchParams()
  const { colorProfile: jobColorProfile, setColorProfile } = usePrintJob()

  const [baseCmyk, setBaseCmyk] = useState<CMYK>({ c: 40, m: 40, y: 40, k: 0 })
  const [activePaper, setActivePaper] = useState<PaperSize>(PAPER_PRESETS[1]!)
  const [activeTemplate, setActiveTemplate] = useState<TemplateSpec>(TEMPLATE_PRESETS[0]!)
  const [showSafeZone, setShowSafeZone] = useState<boolean>(true)
  const [customOrigin, setCustomOrigin] = useState<GridCoord | null>(null)
  const [showKartela, setShowKartela] = useState(false)

  const [settings, setSettings] = useState<AppSettings>({
    patchSizeMm: 20, gapMm: 3,
    topChannel: 'k', topStep: 5,
    bottomChannel: 'c', bottomStep: 5,
    leftChannel: 'y', leftStep: 5,
    rightChannel: 'm', rightStep: 5,
    isAutoFit: true, manualRows: 5, manualCols: 5,
  })

  const canvasRef = useRef<CanvasBoardRef>(null)

  useEffect(() => {
    const c = searchParams.get('c'), m = searchParams.get('m'), y = searchParams.get('y'), k = searchParams.get('k')
    if (c !== null && m !== null && y !== null && k !== null) {
      setBaseCmyk({
        c: Math.min(100, Math.max(0, Number(c))),
        m: Math.min(100, Math.max(0, Number(m))),
        y: Math.min(100, Math.max(0, Number(y))),
        k: Math.min(100, Math.max(0, Number(k))),
      })
    }
  }, [searchParams])

  return (
    <div className='flex h-full w-full overflow-hidden bg-background'>
      {/* ORTA ALAN: CANVAS */}
      <div className='flex-1 relative flex flex-col min-w-0 bg-accent/20'>
        <div className='w-full bg-card/80 backdrop-blur-md border-b border-border z-10 shrink-0 shadow-sm flex items-center justify-between px-6 py-3'>
          <div className='flex flex-col'>
            <span className='text-[9px] text-muted-foreground uppercase tracking-[0.3em] font-bold italic leading-none'>
              Canlı Önizleme
            </span>
            <span className='text-[8px] text-primary uppercase tracking-[0.2em] mt-1.5'>
              Akıllı Renk Skalası
            </span>
          </div>

          <div className='flex items-center gap-2'>
            {/* HEX Kartela toggle */}
            <button
              onClick={() => setShowKartela(v => !v)}
              className={`text-[9px] px-4 py-2 rounded-full uppercase tracking-widest font-bold transition-colors shadow-sm border ${showKartela ? 'bg-cyan-600 border-cyan-600 text-white' : 'bg-card border-border text-muted-foreground hover:text-foreground hover:border-cyan-500'}`}
            >
              HEX → Kartela
            </button>
            <button
              onClick={() => canvasRef.current?.resetView()}
              className='text-[9px] px-5 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-full uppercase tracking-widest font-bold transition-colors shadow-md'
            >
              Ortala
            </button>
          </div>
        </div>

        <div className='flex-1 relative w-full h-full overflow-hidden'>
          <CanvasBoard
            ref={canvasRef}
            activePaper={activePaper}
            activeTemplate={activeTemplate}
            baseCmyk={baseCmyk}
            settings={settings}
            showSafeZone={showSafeZone}
            customOrigin={customOrigin}
            onOriginChange={setCustomOrigin}
          />
          {showKartela && <HexKartela onClose={() => setShowKartela(false)} />}
        </div>
      </div>

      {/* SAĞ ALAN: AYARLAR */}
      <aside className='w-[340px] shrink-0 border-l border-border bg-card/50 backdrop-blur-xl flex flex-col z-20 shadow-[-8px_0_24px_rgba(0,0,0,0.02)] dark:shadow-[-8px_0_24px_rgba(0,0,0,0.2)]'>
        <Sidebar
          baseCmyk={baseCmyk}
          setBaseCmyk={setBaseCmyk}
          settings={settings}
          setSettings={setSettings}
          activePaper={activePaper}
          setActivePaper={setActivePaper}
          activeTemplate={activeTemplate}
          setActiveTemplate={setActiveTemplate}
          showSafeZone={showSafeZone}
          setShowSafeZone={setShowSafeZone}
          onExportPdf={type => canvasRef.current?.exportPdf(type)}
        />
      </aside>
    </div>
  )
}
