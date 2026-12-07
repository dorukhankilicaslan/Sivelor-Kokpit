'use client'

import React, { useState, useRef, useEffect } from 'react'
import {
  Channel,
  CMYK,
  PAPER_PRESETS,
  PaperSize,
  TEMPLATE_PRESETS,
  TemplateSpec
} from '@/lib/constants'
import { AppSettings } from '../page'
import {
  FaPalette,
  FaArrowsAlt,
  FaTh,
  FaEye,
  FaEyeSlash,
  FaLayerGroup,
  FaPrint,
  FaCut,
  FaChevronDown
} from 'react-icons/fa'
import { ModuleCard, inputStyle, labelStyle } from '../../global/shared-ui'

interface SidebarProps {
  baseCmyk: CMYK
  setBaseCmyk: React.Dispatch<React.SetStateAction<CMYK>>
  settings: AppSettings
  setSettings: React.Dispatch<React.SetStateAction<AppSettings>>
  activePaper: PaperSize
  setActivePaper: (p: PaperSize) => void
  activeTemplate: TemplateSpec
  setActiveTemplate: (t: TemplateSpec) => void
  showSafeZone: boolean
  setShowSafeZone: (s: boolean) => void
  onExportPdf: (type: 'print' | 'cut') => void
}

export default function Sidebar ({
  baseCmyk,
  setBaseCmyk,
  settings,
  setSettings,
  activePaper,
  setActivePaper,
  activeTemplate,
  setActiveTemplate,
  showSafeZone,
  setShowSafeZone,
  onExportPdf
}: SidebarProps) {
  const [rawSteps, setRawSteps] = useState({
    top: settings.topStep.toString(),
    bottom: settings.bottomStep.toString(),
    left: settings.leftStep.toString(),
    right: settings.rightStep.toString()
  })
  const [customPaper, setCustomPaper] = useState({ width: '350', height: '500' })

  const updateCustomPaper = (dimension: 'width' | 'height', value: string) => {
    setCustomPaper(prev => ({ ...prev, [dimension]: value }))
    const size = Number(value)
    if (value.trim() !== '' && Number.isFinite(size) && size >= 10 && size <= 1000) {
      setActivePaper({ ...activePaper, [dimension]: size })
    }
  }

  const restoreInvalidCustomPaper = (dimension: 'width' | 'height') => {
    const value = customPaper[dimension]
    const size = Number(value)
    if (value.trim() === '' || !Number.isFinite(size) || size < 10 || size > 1000) {
      setCustomPaper(prev => ({ ...prev, [dimension]: String(activePaper[dimension]) }))
    }
  }

  // Input Referansları
  const cmykRefs = useRef<(HTMLInputElement | null)[]>([])
  const topRef = useRef<HTMLInputElement>(null)
  const bottomRef = useRef<HTMLInputElement>(null)
  const leftRef = useRef<HTMLInputElement>(null)
  const rightRef = useRef<HTMLInputElement>(null)
  const patchRef = useRef<HTMLInputElement>(null)
  const gapRef = useRef<HTMLInputElement>(null)
  const rowRef = useRef<HTMLInputElement>(null)
  const colRef = useRef<HTMLInputElement>(null)

  const handleInputChange = (field: keyof AppSettings, value: any) => {
    setSettings(prev => ({ ...prev, [field]: value }))
  }

  const handleStepChange = (
    dir: 'top' | 'bottom' | 'left' | 'right',
    val: string
  ) => {
    if (/^-?\d*\.?\d*$/.test(val) || val === '') {
      setRawSteps(prev => ({ ...prev, [dir]: val }))
      const parsed = parseFloat(val)
      if (!isNaN(parsed))
        handleInputChange(`${dir}Step` as keyof AppSettings, parsed)
    }
  }

  // Mouse Wheel Kontrolü
  useEffect(() => {
    const attachWheel = (
      el: HTMLInputElement | null,
      setter: (newVal: number) => void,
      min: number = -Infinity,
      max: number = Infinity
    ) => {
      if (!el) return
      const onWheel = (e: WheelEvent) => {
        e.preventDefault()
        const direction = e.deltaY < 0 ? 1 : -1
        const currentVal = parseFloat(el.value) || 0
        let nextVal = Number((currentVal + direction).toFixed(2))
        if (nextVal < min) nextVal = min
        if (nextVal > max) nextVal = max
        setter(nextVal)
      }
      el.addEventListener('wheel', onWheel, { passive: false })
      return () => el.removeEventListener('wheel', onWheel)
    }

    const cleanups: (Function | undefined)[] = []
    const channels: Channel[] = ['c', 'm', 'y', 'k']

    cmykRefs.current.forEach((el, i) => {
      const key = channels[i] as any
      cleanups.push(
        attachWheel(
          el,
          v => setBaseCmyk(prev => ({ ...prev, [key]: v })),
          0,
          100
        )
      )
    })

    const updateStep = (
      key: 'top' | 'bottom' | 'left' | 'right',
      val: number
    ) => {
      setRawSteps(prev => ({ ...prev, [key]: String(val) }))
      setSettings(prev => ({ ...prev, [`${key}Step`]: val }))
    }

    cleanups.push(attachWheel(topRef.current, v => updateStep('top', v)))
    cleanups.push(attachWheel(bottomRef.current, v => updateStep('bottom', v)))
    cleanups.push(attachWheel(leftRef.current, v => updateStep('left', v)))
    cleanups.push(attachWheel(rightRef.current, v => updateStep('right', v)))
    cleanups.push(
      attachWheel(
        patchRef.current,
        v => setSettings(p => ({ ...p, patchSizeMm: v })),
        5
      )
    )
    cleanups.push(
      attachWheel(
        gapRef.current,
        v => setSettings(p => ({ ...p, gapMm: v })),
        0
      )
    )
    cleanups.push(
      attachWheel(
        rowRef.current,
        v => setSettings(p => ({ ...p, manualRows: v })),
        1
      )
    )
    cleanups.push(
      attachWheel(
        colRef.current,
        v => setSettings(p => ({ ...p, manualCols: v })),
        1
      )
    )

    return () => cleanups.forEach(c => c && c())
  }, [setBaseCmyk, setSettings])

  return (
    <>
      <div className='flex-1 overflow-y-auto p-4 space-y-4 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-border [&::-webkit-scrollbar-thumb]:rounded-full'>
        {/* TABAKA & ŞABLON (Varsayılan olarak KAPALI, Switch GİZLİ) */}
        <ModuleCard
          title='Tabaka & Kılavuz'
          icon={<FaLayerGroup />}
          active
          hideToggle
          startClosed={true}
        >
          <div className='space-y-3'>
            <div className='flex justify-between items-center mb-1'>
              <span className='text-[9px] font-bold text-muted-foreground uppercase tracking-widest'>
                Güvenli Alan
              </span>
              <button
                onClick={() => setShowSafeZone(!showSafeZone)}
                className={`flex items-center gap-1.5 text-[9px] px-2 py-1 rounded transition-all uppercase font-bold border ${
                  showSafeZone
                    ? 'bg-primary/10 text-primary border-primary/20'
                    : 'bg-muted text-muted-foreground border-border'
                }`}
              >
                {showSafeZone ? (
                  <>
                    <FaEye /> Açık
                  </>
                ) : (
                  <>
                    <FaEyeSlash /> Kapalı
                  </>
                )}
              </button>
            </div>

            <div className='relative'>
              <label className={labelStyle}>Tabaka Boyutu</label>
              <select
                value={activePaper?.id || ''}
                onChange={e => {
                  const found = PAPER_PRESETS.find(p => p.id === e.target.value)
                  if (found) {
                    const width = Number(customPaper.width)
                    const height = Number(customPaper.height)
                    if (found.id === 'custom') {
                      const customSize = {
                        ...found,
                        width: Number.isFinite(width) && width >= 10 && width <= 1000 ? width : found.width,
                        height: Number.isFinite(height) && height >= 10 && height <= 1000 ? height : found.height
                      }
                      setCustomPaper({ width: String(customSize.width), height: String(customSize.height) })
                      setActivePaper(customSize)
                    } else {
                      setActivePaper(found)
                    }
                  }
                }}
                className={`${inputStyle} appearance-none pr-8 cursor-pointer`}
              >
                {PAPER_PRESETS.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <FaChevronDown className='absolute right-3 top-8 text-muted-foreground pointer-events-none' />
            </div>

            {activePaper.id === 'custom' && (
              <div className='grid grid-cols-2 gap-3 rounded-lg border border-primary/20 bg-primary/5 p-3'>
                {(['width', 'height'] as const).map(dimension => (
                  <div key={dimension}>
                    <label htmlFor={`color-paper-${dimension}`} className={labelStyle}>
                      {dimension === 'width' ? 'En (mm)' : 'Boy (mm)'}
                    </label>
                    <input
                      id={`color-paper-${dimension}`}
                      type='number'
                      min='10'
                      max='1000'
                      step='0.5'
                      value={customPaper[dimension]}
                      onChange={e => updateCustomPaper(dimension, e.target.value)}
                      onBlur={() => restoreInvalidCustomPaper(dimension)}
                      className={inputStyle}
                    />
                  </div>
                ))}
                <p className='col-span-2 text-[10px] text-muted-foreground'>10–1000 mm arası ölçü girin.</p>
              </div>
            )}

            <div className='relative'>
              <label className={labelStyle}>Kesim Şablonu (Kros)</label>
              <select
                value={activeTemplate?.id || ''}
                onChange={e => {
                  const found = TEMPLATE_PRESETS.find(
                    t => t.id === e.target.value
                  )
                  if (found) setActiveTemplate(found)
                }}
                className={`${inputStyle} appearance-none pr-8 cursor-pointer`}
              >
                {TEMPLATE_PRESETS.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <FaChevronDown className='absolute right-3 top-8 text-muted-foreground pointer-events-none' />
            </div>
          </div>
        </ModuleCard>

        {/* MERKEZ RENK (Varsayılan olarak AÇIK, Switch GİZLİ) */}
        <ModuleCard title='Merkez Renk' icon={<FaPalette />} active hideToggle>
          <div className='grid grid-cols-2 gap-3'>
            {(['c', 'm', 'y', 'k'] as Channel[]).map((key, i) => {
              const sliderColor =
                key === 'c'
                  ? '#06b6d4'
                  : key === 'm'
                  ? '#ec4899'
                  : key === 'y'
                  ? '#eab308'
                  : '#71717a'

              return (
                <div
                  key={key}
                  className='bg-background p-2.5 rounded border border-border shadow-sm'
                >
                  <div className='flex justify-between items-center mb-1.5'>
                    <label className='text-[10px] font-bold text-muted-foreground uppercase'>
                      {key}
                    </label>
                    <span className='text-[10px] font-mono font-bold text-foreground'>
                      {baseCmyk[key].toFixed(1)}
                    </span>
                  </div>
                  <input
                    type='range'
                    min='0'
                    max='100'
                    step='0.1'
                    value={baseCmyk[key]}
                    onChange={e =>
                      setBaseCmyk(s => ({
                        ...s,
                        [key]: parseFloat(e.target.value)
                      }))
                    }
                    style={{ accentColor: sliderColor }}
                    className='w-full h-1.5 rounded-lg appearance-none cursor-pointer mb-2.5 bg-muted'
                  />
                  <input
                    ref={el => {
                      cmykRefs.current[i] = el
                    }}
                    type='number'
                    min='0'
                    max='100'
                    step='0.1'
                    value={baseCmyk[key]}
                    onChange={e =>
                      setBaseCmyk(s => ({
                        ...s,
                        [key]: parseFloat(e.target.value) || 0
                      }))
                    }
                    className={`${inputStyle} text-center font-mono`}
                  />
                </div>
              )
            })}
          </div>
        </ModuleCard>

        {/* YÖN AYARLARI (Varsayılan olarak AÇIK, Switch GİZLİ) */}
        <ModuleCard
          title='Renk Adımları (Yönler)'
          icon={<FaArrowsAlt />}
          active
          hideToggle
        >
          <div className='space-y-4 py-2'>
            <div className='flex justify-center'>
              <div className='flex flex-col items-center'>
                <label className='text-[9px] font-bold text-muted-foreground mb-1'>
                  YUKARI
                </label>
                <div className='flex gap-1.5'>
                  <select
                    value={settings.topChannel}
                    onChange={e =>
                      handleInputChange('topChannel', e.target.value)
                    }
                    className={`${inputStyle} !px-1 text-center font-bold w-12 cursor-pointer`}
                  >
                    <option value='c'>C</option>
                    <option value='m'>M</option>
                    <option value='y'>Y</option>
                    <option value='k'>K</option>
                  </select>
                  <input
                    ref={topRef}
                    type='text'
                    inputMode='decimal'
                    value={rawSteps.top}
                    onChange={e => handleStepChange('top', e.target.value)}
                    className={`${inputStyle} !px-1 text-center font-bold w-14`}
                  />
                </div>
              </div>
            </div>
            <div className='flex justify-between items-center px-2'>
              <div className='flex flex-col items-center'>
                <label className='text-[9px] font-bold text-muted-foreground mb-1'>
                  SOL
                </label>
                <div className='flex gap-1.5'>
                  <select
                    value={settings.leftChannel}
                    onChange={e =>
                      handleInputChange('leftChannel', e.target.value)
                    }
                    className={`${inputStyle} !px-1 text-center font-bold w-12 cursor-pointer`}
                  >
                    <option value='c'>C</option>
                    <option value='m'>M</option>
                    <option value='y'>Y</option>
                    <option value='k'>K</option>
                  </select>
                  <input
                    ref={leftRef}
                    type='text'
                    inputMode='decimal'
                    value={rawSteps.left}
                    onChange={e => handleStepChange('left', e.target.value)}
                    className={`${inputStyle} !px-1 text-center font-bold w-14`}
                  />
                </div>
              </div>
              <div className='text-lg font-bold text-muted-foreground/30 select-none'>
                ◆
              </div>
              <div className='flex flex-col items-center'>
                <label className='text-[9px] font-bold text-muted-foreground mb-1'>
                  SAĞ
                </label>
                <div className='flex gap-1.5'>
                  <select
                    value={settings.rightChannel}
                    onChange={e =>
                      handleInputChange('rightChannel', e.target.value)
                    }
                    className={`${inputStyle} !px-1 text-center font-bold w-12 cursor-pointer`}
                  >
                    <option value='c'>C</option>
                    <option value='m'>M</option>
                    <option value='y'>Y</option>
                    <option value='k'>K</option>
                  </select>
                  <input
                    ref={rightRef}
                    type='text'
                    inputMode='decimal'
                    value={rawSteps.right}
                    onChange={e => handleStepChange('right', e.target.value)}
                    className={`${inputStyle} !px-1 text-center font-bold w-14`}
                  />
                </div>
              </div>
            </div>
            <div className='flex justify-center'>
              <div className='flex flex-col items-center'>
                <label className='text-[9px] font-bold text-muted-foreground mb-1'>
                  AŞAĞI
                </label>
                <div className='flex gap-1.5'>
                  <select
                    value={settings.bottomChannel}
                    onChange={e =>
                      handleInputChange('bottomChannel', e.target.value)
                    }
                    className={`${inputStyle} !px-1 text-center font-bold w-12 cursor-pointer`}
                  >
                    <option value='c'>C</option>
                    <option value='m'>M</option>
                    <option value='y'>Y</option>
                    <option value='k'>K</option>
                  </select>
                  <input
                    ref={bottomRef}
                    type='text'
                    inputMode='decimal'
                    value={rawSteps.bottom}
                    onChange={e => handleStepChange('bottom', e.target.value)}
                    className={`${inputStyle} !px-1 text-center font-bold w-14`}
                  />
                </div>
              </div>
            </div>
          </div>
        </ModuleCard>

        {/* BOYUT & YERLEŞİM (Varsayılan olarak KAPALI, Switch GİZLİ) */}
        <ModuleCard
          title='Yerleşim Ayarları'
          icon={<FaTh />}
          active
          hideToggle
          startClosed={true}
        >
          <div className='flex items-center gap-2 pt-1 mb-4'>
            <input
              type='checkbox'
              checked={settings.isAutoFit}
              onChange={e => handleInputChange('isAutoFit', e.target.checked)}
              className='w-4 h-4 rounded border-border bg-background accent-primary cursor-pointer'
            />
            <label
              className='text-[9px] font-bold text-muted-foreground uppercase tracking-widest cursor-pointer'
              onClick={() =>
                handleInputChange('isAutoFit', !settings.isAutoFit)
              }
            >
              Otomatik Sığdır
            </label>
          </div>
          <div className='grid grid-cols-2 gap-3'>
            <div>
              <label className={labelStyle}>Kutu (mm)</label>
              <input
                ref={patchRef}
                type='number'
                min='5'
                value={settings.patchSizeMm}
                onChange={e =>
                  handleInputChange('patchSizeMm', Number(e.target.value) || 5)
                }
                className={inputStyle}
              />
            </div>
            <div>
              <label className={labelStyle}>Boşluk (mm)</label>
              <input
                ref={gapRef}
                type='number'
                min='0'
                value={settings.gapMm}
                onChange={e =>
                  handleInputChange('gapMm', Number(e.target.value) || 0)
                }
                className={inputStyle}
              />
            </div>
          </div>
          {!settings.isAutoFit && (
            <div className='grid grid-cols-2 gap-3 pt-3 mt-3 border-t border-border'>
              <div>
                <label className={labelStyle}>Satır</label>
                <input
                  ref={rowRef}
                  type='number'
                  min='1'
                  value={settings.manualRows}
                  onChange={e =>
                    handleInputChange('manualRows', Number(e.target.value) || 1)
                  }
                  className={inputStyle}
                />
              </div>
              <div>
                <label className={labelStyle}>Sütun</label>
                <input
                  ref={colRef}
                  type='number'
                  min='1'
                  value={settings.manualCols}
                  onChange={e =>
                    handleInputChange('manualCols', Number(e.target.value) || 1)
                  }
                  className={inputStyle}
                />
              </div>
            </div>
          )}
        </ModuleCard>
      </div>

      {/* FOOTER ACTIONS */}
      <div className='p-4 border-t border-border bg-card mt-auto shrink-0 flex gap-2 shadow-[0_-4px_15px_rgba(0,0,0,0.02)]'>
        <button
          onClick={() => onExportPdf('cut')}
          className='flex-1 py-3.5 rounded-lg text-[10px] font-black tracking-[0.2em] uppercase transition-all flex items-center justify-center gap-2 bg-muted text-muted-foreground hover:bg-accent hover:text-foreground border border-border'
        >
          <FaCut className='text-sm' /> BIÇAK
        </button>
        <button
          onClick={() => onExportPdf('print')}
          className='flex-1 py-3.5 rounded-lg text-[10px] font-black tracking-[0.2em] uppercase transition-all flex items-center justify-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90 shadow-lg shadow-primary/20'
        >
          <FaPrint className='text-sm' /> BASKI
        </button>
      </div>
    </>
  )
}
