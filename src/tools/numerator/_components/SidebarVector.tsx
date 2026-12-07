// apps\panel\app\(dashboard)\numerator\_components\SidebarVector.tsx
import React, { useRef } from 'react'
import { PAPER_PRESETS, PaperSize } from '@/lib/constants'
import { UnifiedSpecs } from './VectorApp'
import {
  FaArrowsAltV, FaRedo, FaCut, FaChevronDown, FaUpload,
  FaLayerGroup, FaVectorSquare, FaHashtag, FaFont, FaCropAlt,
  FaFilePdf, FaSortNumericDown, FaEye, FaEyeSlash
} from 'react-icons/fa'
import { ModuleCard, inputStyle, labelStyle } from '../../global/shared-ui'

interface SidebarProps {
  specs: UnifiedSpecs
  setSpecs: React.Dispatch<React.SetStateAction<UnifiedSpecs>>
  activePaper: PaperSize
  setActivePaper: (p: PaperSize) => void
  workOrientation: 'portrait' | 'landscape'
  setWorkOrientation: (o: 'portrait' | 'landscape') => void
  showSafeArea: boolean
  setShowSafeArea: (s: boolean) => void
  exportMode: 'montage' | 'single'
  setExportMode: (m: 'montage' | 'single') => void
  onExport: () => void
  setSharedPdf: (file: File | null) => void
}

export default function SidebarVector({ specs, setSpecs, activePaper, setActivePaper, workOrientation, setWorkOrientation, showSafeArea, setShowSafeArea, exportMode, setExportMode, onExport, setSharedPdf }: SidebarProps) {
  
  const wheelRefs = useRef<Record<string, (el: HTMLInputElement | null) => void>>({})

  const getWheelRef = (key: keyof UnifiedSpecs, min: number = -Infinity, max: number = Infinity, step: number = 1) => {
    if (!wheelRefs.current[key]) {
      wheelRefs.current[key] = (el: HTMLInputElement | null) => {
        if (el) {
          el.onwheel = (e: WheelEvent) => {
            e.preventDefault() 
            e.stopPropagation() 
            const direction = e.deltaY < 0 ? 1 : -1
            setSpecs(prev => {
              const currentVal = Number(prev[key]) || 0
              let nextVal = Number((currentVal + direction * step).toFixed(2))
              if (nextVal < min) nextVal = min
              if (nextVal > max) nextVal = max
              return { ...prev, [key]: nextVal } as any
            })
          }
        }
      }
    }
    return wheelRefs.current[key]
  }

  const update = (key: keyof UnifiedSpecs, val: string | boolean) => {
    if (['templateMode', 'paddingMode', 'fontFamily', 'fontWeight', 'orderMode', 'prefix', 'suffix', 'anchor'].includes(key) || typeof val === 'boolean') {
      setSpecs(p => ({ ...p, [key]: val } as any))
      if (key === 'templateMode' && val !== 'none') setShowSafeArea(true)
      return
    }
    if (val === '') { setSpecs(p => ({ ...p, [key]: '' } as any)); return }
    const num = parseFloat(val as string)
    if (isNaN(num)) return
    if (key !== 'charSpacing' && key !== 'offsetX' && key !== 'offsetY' && num < 0) return
    let safeVal = num
    if (key.startsWith('color')) safeVal = Math.min(100, Math.max(0, safeVal))
    if (key === 'cornerRadius') safeVal = Math.min(10, Math.max(0, safeVal))
    setSpecs(p => ({ ...p, [key]: safeVal } as any))
  }

  const handleFontUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = ev => {
      setSpecs(p => ({ ...p, customFontData: new Uint8Array(ev.target?.result as ArrayBuffer), customFontName: file.name.replace(/\.[^/.]+$/, ''), fontFamily: 'CustomFont' }))
    }
    reader.readAsArrayBuffer(file)
  }

  const renderAnchorGrid = () => (
    <div className='flex justify-center my-3'>
      <div className='grid grid-cols-3 gap-1 p-1 bg-muted rounded-lg border border-border w-fit'>
        {['TL', 'TC', 'TR', 'ML', 'MC', 'MR', 'BL', 'BC', 'BR'].map(pos => (
          <button
            key={pos}
            onClick={() => update('anchor', pos)}
            className={`w-7 h-7 rounded text-[10px] flex items-center justify-center transition-all ${specs.anchor === pos ? 'bg-primary text-primary-foreground shadow-md' : 'bg-background text-muted-foreground hover:bg-accent'}`}
            title={pos}
          >
            <div className={`w-1.5 h-1.5 rounded-full ${specs.anchor === pos ? 'bg-current' : 'bg-muted-foreground/40'}`} />
          </button>
        ))}
      </div>
    </div>
  )

  return (
    <>
      <div className='p-4 border-b border-border bg-card/80'>
        <label className='flex items-center justify-center gap-2 w-full py-3.5 bg-secondary text-secondary-foreground rounded-lg cursor-pointer hover:bg-secondary/80 transition-colors font-bold text-[10px] uppercase tracking-widest shadow-sm'>
          <FaUpload className='text-sm' /> Tasarım Yükle (PDF)
          <input type='file' accept='.pdf,.jpg,.jpeg,.png' className='hidden' onChange={e => { if (e.target.files?.[0]) setSharedPdf(e.target.files[0]) }} />
        </label>
      </div>

      <div className='flex-1 overflow-y-auto p-4 space-y-4 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-border [&::-webkit-scrollbar-thumb]:rounded-full'>
        <ModuleCard title='Tabaka & Yerleşim' icon={<FaLayerGroup />} active startClosed={true} hideToggle={true}>
          <div className='space-y-3'>
            <div className='flex justify-between items-center mb-1'>
              <span className='text-[9px] font-bold text-muted-foreground uppercase tracking-widest'>Kılavuz Çizgiler</span>
              <button onClick={() => setShowSafeArea(!showSafeArea)} className={`flex items-center gap-1.5 text-[9px] px-2 py-1 rounded transition-all uppercase font-bold border ${showSafeArea ? 'bg-primary/10 text-primary border-primary/20' : 'bg-muted text-muted-foreground border-border'}`}>
                {showSafeArea ? <><FaEye /> Açık</> : <><FaEyeSlash /> Kapalı</>}
              </button>
            </div>
            <div className='relative'>
              <label className={labelStyle}>Tabaka Boyutu</label>
              <select value={activePaper?.id || ''} onChange={e => { const found = PAPER_PRESETS.find(p => p.id === e.target.value); if (found) setActivePaper(found) }} className={`${inputStyle} appearance-none pr-8 cursor-pointer`}>
                {PAPER_PRESETS.map(p => (<option key={p.id} value={p.id}>{p.name}</option>))}
              </select>
              <FaChevronDown className='absolute right-3 top-8 text-muted-foreground pointer-events-none' />
            </div>
            <div className='flex bg-background rounded-lg border border-border p-1 shadow-sm'>
              <button onClick={() => setWorkOrientation('portrait')} className={`flex-1 py-1.5 text-[9px] uppercase font-bold rounded-md transition-all flex items-center justify-center gap-2 ${workOrientation === 'portrait' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/50'}`}><FaArrowsAltV /> Dikey</button>
              <button onClick={() => setWorkOrientation('landscape')} className={`flex-1 py-1.5 text-[9px] uppercase font-bold rounded-md transition-all flex items-center justify-center gap-2 ${workOrientation === 'landscape' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/50'}`}><FaRedo className='text-[8px]' /> Yatay</button>
            </div>
          </div>
        </ModuleCard>

        <ModuleCard title='Çıktı Tipi' icon={<FaFilePdf />} active hideToggle={true}>
          <div className='grid grid-cols-2 gap-2'>
            <button onClick={() => setExportMode('single')} className={`text-[9px] uppercase py-2.5 rounded-lg border font-bold transition-all shadow-sm ${exportMode === 'single' ? 'bg-primary/10 border-primary/50 text-primary shadow-inner' : 'bg-background border-border text-muted-foreground hover:bg-muted/50'}`}>Tekli Çıktı</button>
            <button onClick={() => setExportMode('montage')} className={`text-[9px] uppercase py-2.5 rounded-lg border font-bold transition-all shadow-sm ${exportMode === 'montage' ? 'bg-primary/10 border-primary/50 text-primary shadow-inner' : 'bg-background border-border text-muted-foreground hover:bg-muted/50'}`}>Montajlı Çıktı</button>
          </div>
        </ModuleCard>

        <ModuleCard title='Etiket Boyutları' icon={<FaVectorSquare />} active startClosed={true} hideToggle={true}>
          <div className='grid grid-cols-2 gap-3'>
            <div>
              <label className={labelStyle}>Genişlik (W)</label>
              <div className='flex gap-2 items-center'>
                <input ref={getWheelRef('width', 0)} type='number' value={specs.width ?? ''} onChange={e => update('width', e.target.value)} className={inputStyle} />
                <span className='text-[10px] text-muted-foreground'>mm</span>
              </div>
            </div>
            <div>
              <label className={labelStyle}>Yükseklik (H)</label>
              <div className='flex gap-2 items-center'>
                <input ref={getWheelRef('height', 0)} type='number' value={specs.height ?? ''} onChange={e => update('height', e.target.value)} className={inputStyle} />
                <span className='text-[10px] text-muted-foreground'>mm</span>
              </div>
            </div>
          </div>
          <div className='pt-2 border-t border-border mt-3'>
            <div className='flex justify-between items-center mb-1'>
              <label className={labelStyle + ' !mb-0'}>Köşe Ovalliği</label>
              <span className='text-[10px] text-primary font-bold'>{specs.cornerRadius} mm</span>
            </div>
            <input ref={getWheelRef('cornerRadius', 0, 10, 0.5)} type='range' min='0' max='10' step='0.5' value={specs.cornerRadius} onChange={e => update('cornerRadius', e.target.value)} className='w-full h-1.5 bg-muted rounded-lg appearance-none cursor-pointer accent-primary' />
          </div>
          <div className='grid grid-cols-2 gap-3 pt-2 border-t border-border mt-3'>
            <div><label className={labelStyle}>Ara Boşluk X</label><input ref={getWheelRef('gapX', 0)} type='number' value={specs.gapX ?? ''} onChange={e => update('gapX', e.target.value)} className={inputStyle} /></div>
            <div><label className={labelStyle}>Ara Boşluk Y</label><input ref={getWheelRef('gapY', 0)} type='number' value={specs.gapY ?? ''} onChange={e => update('gapY', e.target.value)} className={inputStyle} /></div>
          </div>
        </ModuleCard>

        <ModuleCard title='Sıralama & Tekrar' icon={<FaHashtag />} active hideToggle={true}>
          <div className='flex items-center gap-2 mb-3 pb-3 border-b border-border'>
            <input type='checkbox' checked={specs.noNumbering} onChange={e => update('noNumbering', e.target.checked)} className='w-4 h-4 rounded border-border bg-background accent-primary cursor-pointer' />
            <label className='text-[9px] font-bold text-muted-foreground uppercase tracking-widest cursor-pointer' onClick={() => update('noNumbering', !specs.noNumbering)}>Sadece Metin (Sayı Yok)</label>
          </div>
          
          <div className={`space-y-3 transition-opacity ${specs.noNumbering ? 'opacity-50 pointer-events-none' : ''}`}>
            <div className='grid grid-cols-2 gap-3'>
              <div><label className={labelStyle}>Başlangıç No</label><input ref={getWheelRef('startNum', 0)} type='number' value={specs.startNum ?? ''} onChange={e => update('startNum', e.target.value)} className={inputStyle} /></div>
              <div><label className={labelStyle}>Bitiş No</label><input ref={getWheelRef('endNum', 0)} type='number' value={specs.endNum ?? ''} onChange={e => update('endNum', e.target.value)} className={inputStyle} /></div>
            </div>
            <div className='grid grid-cols-2 gap-3'>
              <div><label className={labelStyle}>Tekrar Sayısı</label><input ref={getWheelRef('repeatCount', 1)} type='number' value={specs.repeatCount ?? ''} onChange={e => update('repeatCount', e.target.value)} className={inputStyle} /></div>
              <div><label className={labelStyle}>Artış Miktarı</label><input ref={getWheelRef('increaseBy', 1)} type='number' value={specs.increaseBy ?? ''} onChange={e => update('increaseBy', e.target.value)} className={inputStyle} /></div>
            </div>
            <div className='flex items-center gap-2 pt-1'>
              <input type='checkbox' checked={specs.paddingMode === 'auto'} onChange={e => update('paddingMode', e.target.checked ? 'auto' : 'none')} className='w-4 h-4 rounded border-border bg-background accent-primary cursor-pointer' />
              <label className='text-[9px] font-bold text-muted-foreground uppercase tracking-widest cursor-pointer' onClick={() => update('paddingMode', specs.paddingMode === 'auto' ? 'none' : 'auto')}>Sıfır Dolgusu (001)</label>
              {specs.paddingMode === 'auto' && (<input ref={getWheelRef('zeroPadding', 0)} type='number' value={specs.zeroPadding ?? ''} onChange={e => update('zeroPadding', e.target.value)} className={`${inputStyle} !w-16 !py-1 !px-2 ml-auto`} />)}
            </div>
          </div>

          <div className='grid grid-cols-2 gap-3 pt-3 border-t border-border mt-3'>
            <div><label className={labelStyle}>Ön Ek (Text Before)</label><input type='text' value={specs.prefix ?? ''} onChange={e => update('prefix', e.target.value)} className={inputStyle} /></div>
            <div><label className={labelStyle}>Son Ek (Text After)</label><input type='text' value={specs.suffix ?? ''} onChange={e => update('suffix', e.target.value)} className={inputStyle} /></div>
          </div>
        </ModuleCard>

        <ModuleCard title='Harman (Order)' icon={<FaSortNumericDown />} active startClosed={true} hideToggle={true}>
          <div className='grid grid-cols-2 gap-2'>
            <button onClick={() => update('orderMode', 'standard')} className={`text-[9px] uppercase py-2.5 rounded-lg border font-bold transition-all shadow-sm ${specs.orderMode === 'standard' || !specs.orderMode ? 'bg-primary/10 border-primary/30 text-primary' : 'bg-background border-border text-muted-foreground hover:bg-muted/50'}`}>Normal</button>
            <button onClick={() => update('orderMode', 'cut_stack')} className={`text-[9px] uppercase py-2.5 rounded-lg border font-bold transition-all shadow-sm ${specs.orderMode === 'cut_stack' ? 'bg-primary/10 border-primary/30 text-primary' : 'bg-background border-border text-muted-foreground hover:bg-muted/50'}`}>Kes-Harmanla</button>
          </div>
        </ModuleCard>

        <ModuleCard title='Görünüm & Konum' icon={<FaFont />} active hideToggle={true}>
          <div className='grid grid-cols-[1fr_auto] gap-2'>
            <div className='relative'>
              <label className={labelStyle}>Font Ailesi</label>
              <select value={specs.fontFamily} onChange={e => update('fontFamily', e.target.value)} className={`${inputStyle} appearance-none pr-8`}>
                <option value='helvetica'>Helvetica</option>
                <option value='arial'>Arial</option>
                <option value='times'>Times</option>
                <option value='courier'>Courier</option>
                {specs.customFontName && (<option value='CustomFont'>{specs.customFontName} (Özel)</option>)}
              </select>
              <FaChevronDown className='absolute right-3 top-8 text-muted-foreground pointer-events-none' />
            </div>
            <div className='flex flex-col justify-end'>
              <label className='w-9 h-9 flex items-center justify-center bg-muted hover:bg-accent text-foreground rounded-lg cursor-pointer transition-colors border border-border'><FaUpload className='text-xs' /><input type='file' accept='.ttf,.otf' onChange={handleFontUpload} className='hidden' /></label>
            </div>
          </div>

          <div className='pt-3'>
            <div className='relative'>
              <label className={labelStyle}>Kalınlık (Weight)</label>
              <select value={specs.fontWeight || 'bold'} onChange={e => update('fontWeight', e.target.value)} className={`${inputStyle} appearance-none pr-8`}>
                <option value='thin'>İnce (Thin)</option>
                <option value='normal'>Normal (Regular)</option>
                <option value='semibold'>Yarı Kalın (SemiBold)</option>
                <option value='bold'>Kalın (Bold)</option>
                <option value='extra-bold'>Ekstra Kalın (Extra Bold)</option>
              </select>
              <FaChevronDown className='absolute right-3 top-8 text-muted-foreground pointer-events-none text-[10px]' />
            </div>
          </div>

          <div className='grid grid-cols-3 gap-2 pt-3'>
            <div><label className={labelStyle}>Punto</label><input ref={getWheelRef('fontSizePt', 1)} type='number' value={specs.fontSizePt ?? ''} onChange={e => update('fontSizePt', e.target.value)} className={inputStyle} /></div>
            <div><label className={labelStyle}>Espas</label><input ref={getWheelRef('charSpacing', -Infinity)} type='number' value={specs.charSpacing ?? ''} onChange={e => update('charSpacing', e.target.value)} className={inputStyle} /></div>
            <div className='relative'>
              <label className={labelStyle}>Açı</label>
              <select value={specs.textRotation} onChange={e => update('textRotation', e.target.value)} className={`${inputStyle} appearance-none px-2`}>
                <option value='0'>0°</option><option value='90'>90°</option><option value='180'>180°</option><option value='270'>270°</option>
              </select>
              <FaChevronDown className='absolute right-2 top-8 text-muted-foreground pointer-events-none text-[10px]' />
            </div>
          </div>

          <div className='pt-3 border-t border-border mt-3'>
            <label className={labelStyle}>Konum (Anchor Grid)</label>
            {renderAnchorGrid()}
            <div className='grid grid-cols-2 gap-3'>
              <div><label className={labelStyle}>X Ofseti (mm)</label><input ref={getWheelRef('offsetX', -Infinity)} type='number' value={specs.offsetX ?? ''} onChange={e => update('offsetX', e.target.value)} className={inputStyle} /></div>
              <div><label className={labelStyle}>Y Ofseti (mm)</label><input ref={getWheelRef('offsetY', -Infinity)} type='number' value={specs.offsetY ?? ''} onChange={e => update('offsetY', e.target.value)} className={inputStyle} /></div>
            </div>
          </div>

          <div className='pt-3 border-t border-border mt-3'>
            <label className={labelStyle}>CMYK Yazı Rengi (%)</label>
            <div className='grid grid-cols-4 gap-2'>
              <input ref={getWheelRef('colorC', 0, 100)} type='number' value={specs.colorC ?? ''} onChange={e => update('colorC', e.target.value)} className={`${inputStyle} text-center border-b-2 !border-cyan-500`} title='Cyan' />
              <input ref={getWheelRef('colorM', 0, 100)} type='number' value={specs.colorM ?? ''} onChange={e => update('colorM', e.target.value)} className={`${inputStyle} text-center border-b-2 !border-pink-500`} title='Magenta' />
              <input ref={getWheelRef('colorY', 0, 100)} type='number' value={specs.colorY ?? ''} onChange={e => update('colorY', e.target.value)} className={`${inputStyle} text-center border-b-2 !border-yellow-500`} title='Yellow' />
              <input ref={getWheelRef('colorK', 0, 100)} type='number' value={specs.colorK ?? ''} onChange={e => update('colorK', e.target.value)} className={`${inputStyle} text-center border-b-2 !border-zinc-500`} title='Black' />
            </div>
          </div>
        </ModuleCard>

        <ModuleCard title='Kros & Kesim' icon={<FaCropAlt />} active startClosed={true} hideToggle={true}>
          <div className='grid grid-cols-2 gap-2'>
            {['none', 'summa', 'auto-summa', 'plotter'].map(mode => (
              <button key={mode} onClick={() => update('templateMode', mode)} className={`text-[9px] uppercase py-2.5 rounded-lg border font-bold transition-all shadow-sm ${specs.templateMode === mode ? 'bg-primary/10 border-primary/30 text-primary' : 'bg-background border-border text-muted-foreground hover:bg-muted/50'}`}>
                {mode === 'none' ? 'Yok' : mode === 'auto-summa' ? 'L Kros' : mode.toUpperCase()}
              </button>
            ))}
          </div>
        </ModuleCard>
      </div>

      <div className='p-4 border-t border-border bg-card mt-auto shrink-0 shadow-[0_-4px_15px_rgba(0,0,0,0.02)]'>
        <button type='button' onClick={onExport} className='w-full py-3.5 rounded-lg text-[10px] font-black tracking-[0.2em] uppercase transition-all flex items-center justify-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90 shadow-lg shadow-primary/20'>
          <FaCut className='text-sm' /> PDF Üret (Baskı + Bıçak)
        </button>
      </div>
    </>
  )
}