import React, { useRef, useEffect, useState } from 'react'
import { PAPER_PRESETS, PaperSize, SUMMA_CONFIGS } from '@/lib/constants'
import { ImpositionSpecs, AdminModuleConfig } from '../types'
import { calculateLayout, isSafeCell } from './imposition-engine'
import { ModuleCard, inputStyle, labelStyle } from '../../global/shared-ui'
import { PDFDocument } from 'pdf-lib'
import { FaArrowsAltV, FaRedo, FaCut, FaChevronDown, FaEye, FaEyeSlash, FaLayerGroup, FaVectorSquare, FaCropAlt, FaCrosshairs, FaFilePdf, FaUpload, FaTrashAlt, FaPuzzlePiece, FaSave, FaLock, FaUnlock } from 'react-icons/fa'
import { IMPOSITION_PRESETS, getTemplateDefaultSpecs } from './imposition-presets'

const pt = (mm: number) => mm * 2.83465

interface SidebarProps {
  specs: ImpositionSpecs; setSpecs: React.Dispatch<React.SetStateAction<ImpositionSpecs>>
  activePaper: PaperSize; setActivePaper: React.Dispatch<React.SetStateAction<PaperSize>>
  workOrientation: 'portrait' | 'landscape'; setWorkOrientation: (o: 'portrait' | 'landscape') => void
  showSafeArea: boolean; setShowSafeArea: (s: boolean) => void
  adminModules: AdminModuleConfig
  onExport: () => void
  onApplyPreset?: (presetId: string, customSpecs?: Partial<ImpositionSpecs>) => void
  onCreateDieCut?: () => void
  showDieCut?: boolean
  onPdfLoad?: (fileName: string, pdfBytes: Uint8Array, pageCount: number) => void
  onClearPdf?: () => void
}

export default function SidebarImposition ({ specs, setSpecs, activePaper, setActivePaper, workOrientation, setWorkOrientation, showSafeArea, setShowSafeArea, adminModules, onExport, onApplyPreset, onCreateDieCut, showDieCut, onPdfLoad, onClearPdf }: SidebarProps) {
  const [localWidth, setLocalWidth] = useState(String(specs.width))
  const [localHeight, setLocalHeight] = useState(String(specs.height))
  const [uploading, setUploading] = useState(false)
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null)
  
  const [customPresets, setCustomPresets] = useState<any[]>([])
  const [gapLocked, setGapLocked] = useState(true)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const sidebarRef = useRef<HTMLDivElement>(null)

  const isSummaSupported = activePaper.id === 'custom' || activePaper.width === 330 || activePaper.width === 350 || activePaper.id.includes('35') || activePaper.id.includes('33')
  const defaultSummaCfg = SUMMA_CONFIGS[activePaper.id] || SUMMA_CONFIGS['default']

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('sivelor_presets');
      if (saved) setCustomPresets(JSON.parse(saved));
    }
  }, []);

  useEffect(() => {
    if (specs.overrideBleed) {
      const gX = Number(specs.gapX) || 0;
      const gY = Number(specs.gapY) || 0;
      
      if (gX > 0 || gY > 0) {
        const effectiveGap = (gX > 0 && gY > 0) ? Math.min(gX, gY) : Math.max(gX, gY);
        const targetBleed = Number((effectiveGap / 2).toFixed(2));
        setSpecs(p => ({ ...p, bleed: targetBleed }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [specs.gapX, specs.gapY]);

  useEffect(() => { setLocalWidth(String(specs.width)); setLocalHeight(String(specs.height)) }, [specs.width, specs.height])

  useEffect(() => {
    if (!isSummaSupported && ['summa', 'auto-summa', 'summa+autosumma'].includes(specs.templateMode)) {
      setSpecs(p => ({
        ...p,
        ...getTemplateDefaultSpecs('none', activePaper),
      }))
    }
  }, [activePaper, isSummaSupported, specs.templateMode, setSpecs])

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return; setUploading(true)
    try {
      const arrayBuffer = await file.arrayBuffer()
      const pdfDoc = await PDFDocument.load(arrayBuffer)
      const pages = pdfDoc.getPages()
      if (pages.length > 0) {
        const page = pages[0]
        const mediaBox = page.getMediaBox()
        const trimBox = page.getTrimBox() || mediaBox 
        const ptToMm = (ptVal: number) => Number(((ptVal * 25.4) / 72).toFixed(1))

        const widthMm = ptToMm(trimBox.width); const heightMm = ptToMm(trimBox.height)
        setLocalWidth(String(widthMm)); setLocalHeight(String(heightMm))
        
        setSpecs(p => ({ ...p, width: widthMm, height: heightMm, bleed: 0, overrideBleed: true }))
        setUploadedFileName(file.name)
        if (onPdfLoad) onPdfLoad(file.name, new Uint8Array(arrayBuffer), pages.length)
      }
    } catch (error) {
      console.error("PDF yükleme hatası:", error)
      alert("PDF okunurken bir hata oluştu. Geçerli ve şifresiz bir PDF olduğundan emin olun.")
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleClearPdfAction = () => {
    setUploadedFileName(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
    if (onClearPdf) onClearPdf()
  }

  const handlePresetSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const id = e.target.value
    if (id.startsWith('custom-')) {
        const found = customPresets.find(p => p.id === id);
        if (found && onApplyPreset) onApplyPreset('custom', found.specs);
    } else if (id && onApplyPreset) {
        onApplyPreset(id);
    }
  }

  const handleSavePreset = () => {
    const name = prompt("Bu ayarları kaydetmek için bir isim verin:");
    if (!name) return;
    const newPreset = {
      id: 'custom-' + Date.now(),
      name,
      specs: { ...specs },
      paperId: activePaper.id,
      orientation: workOrientation
    };
    const updated = [...customPresets, newPreset];
    setCustomPresets(updated);
    localStorage.setItem('sivelor_presets', JSON.stringify(updated));
  }

  const handleDeletePreset = (id: string) => {
    const updated = customPresets.filter(p => p.id !== id);
    setCustomPresets(updated);
    localStorage.setItem('sivelor_presets', JSON.stringify(updated));
  }

  const update = (key: keyof ImpositionSpecs, val: any) => {
    if (key === 'placementMode') { setSpecs(p => ({ ...p, [key]: val } as any)); return }
    
    if (val === '') {
        setSpecs(p => {
            const next = { ...p, [key]: '' as any };
            if (gapLocked) {
                if (key === 'gapX') next.gapY = '' as any;
                if (key === 'gapY') next.gapX = '' as any;
            }
            return next;
        });
        return;
    }

    const num = parseFloat(val)
    if (isNaN(num)) return
    if ((key === 'width' || key === 'height')) {
      if (key === 'width') setLocalWidth(val)
      else setLocalHeight(val)
      if (num < 10) return
    }
    if (key !== 'cornerRadius' && num < 0) return

    setSpecs(p => {
        const next = { ...p, [key]: num };
        if (gapLocked) {
            if (key === 'gapX') next.gapY = num;
            if (key === 'gapY') next.gapX = num;
        }
        return next;
    });
  }

  const handleTemplateChange = (mode: ImpositionSpecs['templateMode'], paper: PaperSize = activePaper) => {
    setSpecs(prev => ({
      ...prev,
      ...getTemplateDefaultSpecs(mode, paper),
    }))
    if (mode !== 'none') setShowSafeArea(true)
  }

  const handleBlur = (key: 'width' | 'height', val: string) => {
    const num = parseFloat(val); if (isNaN(num) || num < 10) { const fallback = 10; if (key === 'width') setLocalWidth(String(fallback)); else setLocalHeight(String(fallback)); setSpecs(p => ({ ...p, [key]: fallback })) }
  }

  const toggleGapLock = () => {
    if (!gapLocked) {
        setSpecs(p => ({ ...p, gapY: p.gapX }));
    }
    setGapLocked(!gapLocked);
  };

  useEffect(() => {
      const sidebar = sidebarRef.current;
      if (!sidebar) return;
      const onWheel = (e: WheelEvent) => {
          const target = e.target as HTMLInputElement;
          if (target && target.tagName === 'INPUT' && (target.type === 'number' || target.type === 'text')) {
              const val = parseFloat(target.value);
              if (!isNaN(val)) {
                  e.preventDefault(); e.stopPropagation();
                  const direction = e.deltaY < 0 ? 1 : -1;
                  const parsedStep = target.step ? parseFloat(target.step) : 0.5;
                  const step = isNaN(parsedStep) || parsedStep <= 0 ? 0.5 : parsedStep; 
                  
                  const newVal = Number((val + direction * step).toFixed(2));
                  
                  const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
                  nativeInputValueSetter?.call(target, String(newVal));
                  const ev = new Event('input', { bubbles: true });
                  target.dispatchEvent(ev);
              }
          }
      };
      sidebar.addEventListener('wheel', onWheel, { passive: false });
      return () => sidebar.removeEventListener('wheel', onWheel);
  }, []);

  const showKrosModule = (['summa', 'auto-summa', 'summa+autosumma'].includes(specs.templateMode) && isSummaSupported) || specs.templateMode === 'plotter'

  return (
    <div ref={sidebarRef} className="flex h-full max-h-full min-h-0 flex-col w-full overflow-hidden">
      <div className='flex-1 min-h-0 overflow-y-auto p-4 space-y-4 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-border [&::-webkit-scrollbar-thumb]:rounded-full'>
        <ModuleCard title='Tasarım Yükle' icon={<FaFilePdf />} active={true} onToggle={() => {}} hideToggle startClosed={false}>
          <div className='flex flex-col gap-3'>
            <input type="file" accept=".pdf" className="hidden" ref={fileInputRef} onChange={handlePdfUpload} />

            {!uploadedFileName ? (
              <button onClick={() => fileInputRef.current?.click()} disabled={uploading} className='w-full py-3 rounded-lg text-[10px] font-bold uppercase transition-all flex items-center justify-center gap-2 border border-dashed bg-background border-border text-muted-foreground hover:bg-muted/50 hover:border-primary/50'>
                {uploading ? 'İşleniyor...' : <><FaUpload className='text-sm' /> PDF Seç ve Ölçüleri Al</>}
              </button>
            ) : (
              <div className='flex flex-col gap-2'>
                <div className='w-full py-2.5 px-3 rounded-lg text-[10px] font-bold uppercase flex items-center gap-2 border border-primary/30 bg-primary/5 text-primary'>
                  <FaFilePdf className='text-sm shrink-0' />
                  <span className='truncate flex-1 text-left normal-case'>{uploadedFileName}</span>
                </div>
                <div className='flex gap-2'>
                  <button onClick={() => fileInputRef.current?.click()} disabled={uploading} className='flex-1 py-2 rounded-lg text-[9px] font-bold uppercase transition-all flex items-center justify-center gap-1.5 border border-border bg-background text-muted-foreground hover:bg-muted/50 hover:border-primary/50'>
                    <FaUpload className='text-[10px]' /> Değiştir
                  </button>
                  <button
                    type="button"
                    onClick={onCreateDieCut}
                    title="Bıçak İzi Oluştur"
                    className={`w-9 shrink-0 rounded-lg flex items-center justify-center border transition-all ${showDieCut ? 'bg-primary text-primary-foreground border-primary shadow-md shadow-primary/20' : 'bg-background text-muted-foreground border-border hover:bg-muted/50 hover:border-primary/50'}`}
                  >
                    <FaPuzzlePiece className='text-[12px]' />
                  </button>
                  <button onClick={handleClearPdfAction} disabled={uploading} className='flex-1 py-2 rounded-lg text-[9px] font-bold uppercase transition-all flex items-center justify-center gap-1.5 border border-red-500/30 bg-red-500/5 text-red-500 hover:bg-red-500/10'>
                    <FaTrashAlt className='text-[10px]' /> Sil
                  </button>
                </div>
              </div>
            )}
            {uploadedFileName && (<div className="text-[9px] text-muted-foreground text-center">Ölçüler otomatik çekildi.</div>)}
          </div>
        </ModuleCard>

        <ModuleCard title='Tabaka & Yerleşim' icon={<FaLayerGroup />} active={adminModules.tabaka} disabled={!adminModules.tabaka} onToggle={() => {}} hideToggle startClosed={false}>
          <div className='space-y-3'>
            {/* Otomatik Montaj (Preset) — bu modülün en üst elemanı */}
            <div className='space-y-2'>
              <div className='flex gap-2 items-center'>
                <div className='relative flex-1'>
                  <select defaultValue="" onChange={handlePresetSelect} className={`${inputStyle} appearance-none pr-8 cursor-pointer`}>
                    <option value="" disabled>Hazır ayar seçin...</option>
                    <optgroup label="Sistem Ayarları">
                      {IMPOSITION_PRESETS.filter(p => p.id !== 'manual').map(p => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </optgroup>
                    {customPresets.length > 0 && (
                      <optgroup label="Kişisel Ayarlarım">
                        {customPresets.map(p => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  <FaChevronDown className='absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none text-[10px]' />
                </div>
                <button onClick={handleSavePreset} title="Mevcut ayarları kaydet" className="w-9 h-9 flex items-center justify-center shrink-0 rounded-md border border-primary/20 bg-primary/10 text-primary hover:bg-primary hover:text-white transition-colors">
                   <FaSave size={12} />
                </button>
              </div>

              {customPresets.length > 0 && (
                 <div className="flex flex-col gap-1 border-t border-border pt-2">
                   {customPresets.map(p => (
                     <div key={p.id} className="flex justify-between items-center bg-muted/50 px-2 py-1.5 rounded">
                        <span className="text-[9px] font-semibold">{p.name}</span>
                        <button onClick={() => handleDeletePreset(p.id)} className="text-red-500 hover:text-red-700 p-1"><FaTrashAlt size={10}/></button>
                     </div>
                   ))}
                 </div>
              )}
            </div>

            <div className='border-t border-border' />

            <div className='flex justify-between items-center mb-1'>
              <span className='text-[9px] font-bold text-muted-foreground uppercase tracking-widest'>Kılavuz Çizgiler</span>
              <button onClick={() => setShowSafeArea(!showSafeArea)} className={`flex items-center gap-1.5 text-[9px] px-2 py-1 rounded transition-all uppercase font-bold border ${showSafeArea ? 'bg-primary/10 text-primary border-primary/20' : 'bg-muted text-muted-foreground border-border'}`}>
                {showSafeArea ? <><FaEye /> Açık</> : <><FaEyeSlash /> Kapalı</>}
              </button>
            </div>
            <div className='relative'>
              <label className={labelStyle}>Tabaka Boyutu</label>
              <select value={activePaper?.id || ''} onChange={e => { const found = PAPER_PRESETS.find(p => p.id === e.target.value); if (found) { setActivePaper(found); handleTemplateChange(specs.templateMode, found); } }} className={`${inputStyle} appearance-none pr-8 cursor-pointer`}>
                {PAPER_PRESETS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <FaChevronDown className='absolute right-3 top-8 text-muted-foreground pointer-events-none' />
            </div>

            {activePaper.id === 'custom' && (
              <div className='grid grid-cols-2 gap-3 mt-2 p-3 bg-primary/5 border border-primary/20 rounded-lg shadow-sm'>
                <div><label className={labelStyle + ' text-primary'}>Özel En (W)</label><div className='flex gap-1 items-center'><input type='number' step="0.5" value={activePaper.width} onChange={e => setActivePaper(p => ({ ...p, width: Number(e.target.value) || 10 }))} className={inputStyle} /><span className='text-[10px] text-muted-foreground'>mm</span></div></div>
                <div><label className={labelStyle + ' text-primary'}>Özel Boy (H)</label><div className='flex gap-1 items-center'><input type='number' step="0.5" value={activePaper.height} onChange={e => setActivePaper(p => ({ ...p, height: Number(e.target.value) || 10 }))} className={inputStyle} /><span className='text-[10px] text-muted-foreground'>mm</span></div></div>
              </div>
            )}

            <div className='flex items-center justify-between mt-3'>
              <label className={labelStyle + ' !mb-0 cursor-pointer'} htmlFor="custom-layout-toggle">Özel Yerleşim Alanı</label>
              <input id="custom-layout-toggle" type="checkbox" checked={specs.customLayoutActive} onChange={e => setSpecs(p => ({ ...p, customLayoutActive: e.target.checked }))} className="accent-primary w-4 h-4 cursor-pointer" />
            </div>

            {specs.customLayoutActive && (
              <div className='grid grid-cols-2 gap-3 p-3 bg-primary/5 border border-primary/20 rounded-lg shadow-sm'>
                <div><label className={labelStyle + ' text-primary'}>Alan En (W)</label><div className='flex gap-1 items-center'><input type='number' step="0.5" value={specs.customLayoutWidth ?? 297} onChange={e => update('customLayoutWidth', e.target.value)} className={inputStyle} /><span className='text-[10px] text-muted-foreground'>mm</span></div></div>
                <div><label className={labelStyle + ' text-primary'}>Alan Boy (H)</label><div className='flex gap-1 items-center'><input type='number' step="0.5" value={specs.customLayoutHeight ?? 420} onChange={e => update('customLayoutHeight', e.target.value)} className={inputStyle} /><span className='text-[10px] text-muted-foreground'>mm</span></div></div>
              </div>
            )}

            <div className='flex bg-background rounded-lg border border-border p-1 shadow-sm mt-3'>
              <button onClick={() => setWorkOrientation('portrait')} className={`flex-1 py-1.5 text-[9px] uppercase font-bold rounded-md transition-all flex items-center justify-center gap-2 ${workOrientation === 'portrait' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/50'}`}><FaArrowsAltV /> Dikey</button>
              <button onClick={() => setWorkOrientation('landscape')} className={`flex-1 py-1.5 text-[9px] uppercase font-bold rounded-md transition-all flex items-center justify-center gap-2 ${workOrientation === 'landscape' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/50'}`}><FaRedo className='text-[8px]' /> Yatay</button>
            </div>
          </div>
        </ModuleCard>

        <ModuleCard title='Çalışma Ölçüleri' icon={<FaVectorSquare />} active={adminModules.olculer} disabled={!adminModules.olculer} onToggle={() => {}} hideToggle>
          <div className={`space-y-3 transition-all duration-300 ${specs.templateMode !== 'none' ? 'opacity-50 pointer-events-none' : ''}`}>
            <div>
              <div className='flex justify-between items-center mb-1'><label className={labelStyle + ' !mb-0'}>Kenar Boşluğu</label><span className='text-[10px] text-primary font-bold'>{specs.margin} mm</span></div>
              <input type='range' min='0' max='50' step="0.5" value={specs.margin} onChange={e => update('margin', e.target.value)} className='w-full h-1.5 bg-muted rounded-lg appearance-none cursor-pointer accent-primary' />
            </div>
          </div>
          <div className='grid grid-cols-3 gap-3 mt-3'>
            <div><label className={labelStyle}>Genişlik (W)</label><input type='text' step="0.5" value={localWidth} onChange={e => update('width', e.target.value)} onBlur={e => handleBlur('width', e.target.value)} className={inputStyle} /></div>
            <div><label className={labelStyle}>Yükseklik (H)</label><input type='text' step="0.5" value={localHeight} onChange={e => update('height', e.target.value)} onBlur={e => handleBlur('height', e.target.value)} className={inputStyle} /></div>
            <div><label className={labelStyle}>Radius (R)</label><input type='text' step="0.5" value={specs.cornerRadius ?? ''} onChange={e => update('cornerRadius', e.target.value)} className={inputStyle} /></div>
          </div>
          
          <div className='flex items-end gap-2 pt-2'>
            <div className='flex-1'><label className={labelStyle}>Ara Boşluk X</label><input type='text' step="0.5" value={specs.gapX ?? ''} onChange={e => update('gapX', e.target.value)} className={inputStyle} /></div>
            
            <button 
              type="button" 
              onClick={toggleGapLock} 
              title={gapLocked ? "Kilidi Aç (Ayrı Değerler)" : "Kilitle (Eşit Değerler)"} 
              className={`w-8 h-9 shrink-0 flex items-center justify-center rounded-lg border transition-colors ${gapLocked ? 'bg-primary/10 border-primary/30 text-primary' : 'bg-muted/30 border-border text-muted-foreground hover:bg-muted'}`}
            >
              {gapLocked ? <FaLock size={12} /> : <FaUnlock size={12} />}
            </button>

            <div className='flex-1'><label className={labelStyle}>Ara Boşluk Y</label><input type='text' step="0.5" value={specs.gapY ?? ''} onChange={e => update('gapY', e.target.value)} className={inputStyle} /></div>
          </div>

          {/* Taşırma (Bleed) ayarları */}
          <div className='border-t border-border pt-3 mt-3 space-y-3'>
            <div className='flex items-center justify-between bg-primary/5 p-2 rounded border border-primary/10'>
               <label className={labelStyle + ' !mb-0 text-primary cursor-pointer'} htmlFor="override-bleed">Taşma Yeniden Üret (Aynalama)</label>
               <input id="override-bleed" type="checkbox" checked={specs.overrideBleed} onChange={e => setSpecs(p => ({ ...p, overrideBleed: e.target.checked }))} className="accent-primary w-4 h-4 cursor-pointer" />
            </div>
            {specs.overrideBleed && (
               <p className="text-[9px] text-muted-foreground leading-tight">
                 {specs.gapX === 0 && specs.gapY === 0
                    ? "Ara boşluk 0 olduğu için taşırma YALNIZCA en dış kenarlara uygulanacaktır (Çakışmayı önlemek için)."
                    : "Ara boşluk tespit edildi. Taşırma miktarı otomatik olarak boşluğun yarısına ayarlandı."}
               </p>
            )}
            <div className='grid grid-cols-2 gap-3'>
              <div>
                <label className={labelStyle}>Taşma Miktarı</label>
                <div className='flex gap-2 items-center'>
                  <input type='number' min="0" step="0.1" value={specs.bleed} onChange={e => update('bleed', e.target.value)} className={inputStyle} />
                  <span className='text-[10px] text-muted-foreground'>mm</span>
                </div>
              </div>
              <div className={!specs.overrideBleed ? 'opacity-40 pointer-events-none' : ''}>
                <label className={labelStyle}>İçe Çekme (Offset)</label>
                <div className='flex gap-2 items-center'>
                  <input type='number' min="0" step="0.1" value={specs.bleedOffset ?? 0} onChange={e => update('bleedOffset', e.target.value)} className={inputStyle} />
                  <span className='text-[10px] text-muted-foreground'>mm</span>
                </div>
              </div>
            </div>
          </div>

          {/* Giyotin Kros çizgileri — checkbox'a bağlı alt inputlar */}
          <div className='border-t border-border pt-3 mt-3 space-y-3'>
            <div className='flex items-center justify-between'>
              <label className={labelStyle + ' !mb-0 cursor-pointer'} htmlFor="guillotine-toggle">Giyotin Krosları</label>
              <input id="guillotine-toggle" type="checkbox" checked={specs.guillotineMarks} onChange={e => setSpecs(p => ({ ...p, guillotineMarks: e.target.checked }))} className="accent-primary w-4 h-4 cursor-pointer" />
            </div>
            {specs.guillotineMarks && (
              <div className='grid grid-cols-2 gap-3'>
                <div><label className={labelStyle}>Uzaklık (Offset)</label><div className='flex gap-2 items-center'><input type='number' step="0.5" value={specs.guillotineDistance} onChange={e => update('guillotineDistance', e.target.value)} className={inputStyle} /><span className='text-[10px] text-muted-foreground'>mm</span></div></div>
                <div><label className={labelStyle}>Uzunluk</label><div className='flex gap-2 items-center'><input type='number' step="0.5" value={specs.guillotineLength} onChange={e => update('guillotineLength', e.target.value)} className={inputStyle} /><span className='text-[10px] text-muted-foreground'>mm</span></div></div>
              </div>
            )}
          </div>
        </ModuleCard>

        <ModuleCard title='Şablon' icon={<FaCropAlt />} active={adminModules.sablon} disabled={!adminModules.sablon} onToggle={() => {}} hideToggle startClosed={true}>
          <div className='space-y-3'>
            {/* Kesim şablonu seçimi */}
            <div className='grid grid-cols-2 gap-2'>
              {['none', 'plotter', 'summa', 'auto-summa', 'summa+autosumma'].map(mode => {
                if (['summa', 'auto-summa', 'summa+autosumma'].includes(mode) && !isSummaSupported) return null
                const label = mode === 'none' ? 'Yok' : mode === 'plotter' ? 'Plotter' : mode === 'summa' ? 'Summa (Klasik)' : mode === 'auto-summa' ? 'Auto-Summa (L)' : 'Summa + L Kros'
                return (
                  <button key={mode} onClick={() => handleTemplateChange(mode as any)} className={`text-[9px] uppercase py-2.5 rounded-lg border font-bold transition-all shadow-sm ${mode === 'summa+autosumma' ? 'col-span-2' : ''} ${specs.templateMode === mode ? 'bg-primary/10 border-primary/30 text-primary' : 'bg-background border-border text-muted-foreground hover:bg-muted/50'}`}>{label}</button>
                )
              })}
            </div>

            {/* Tabaka yerleşimi — otomatik ortalama / manuel X-Y */}
            <div className='border-t border-border pt-3 mt-1 space-y-3'>
              <div className='flex items-center gap-2'>
                <button onClick={() => update('placementMode', 'auto')} className={`flex-1 text-[9px] uppercase py-2 rounded-lg border font-bold transition-all shadow-sm ${specs.placementMode === 'auto' ? 'bg-primary/10 border-primary/30 text-primary' : 'bg-background border-border text-muted-foreground hover:bg-muted/50'}`}>Otomatik Ortalama</button>
                <button onClick={() => {
                    if (specs.placementMode !== 'manual') {
                        const l = calculateLayout(specs, activePaper, workOrientation);
                        setSpecs(p => ({ ...p, placementMode: 'manual', manualStartX: Number(l.startX.toFixed(1)), manualStartY: Number(l.startY.toFixed(1)) }));
                    }
                }} className={`flex-1 text-[9px] uppercase py-2 rounded-lg border font-bold transition-all shadow-sm ${specs.placementMode === 'manual' ? 'bg-primary/10 border-primary/30 text-primary' : 'bg-background border-border text-muted-foreground hover:bg-muted/50'}`}>Manuel (X-Y)</button>
              </div>
              {specs.placementMode === 'manual' && (
                <div className='grid grid-cols-2 gap-3'>
                  <div><label className={labelStyle}>Başlangıç X</label><div className='flex gap-2 items-center'><input type='number' step="0.5" value={specs.manualStartX ?? ''} onChange={e => update('manualStartX', e.target.value)} className={inputStyle} /><span className='text-[10px] text-muted-foreground'>mm</span></div></div>
                  <div><label className={labelStyle}>Başlangıç Y</label><div className='flex gap-2 items-center'><input type='number' step="0.5" value={specs.manualStartY ?? ''} onChange={e => update('manualStartY', e.target.value)} className={inputStyle} /><span className='text-[10px] text-muted-foreground'>mm</span></div></div>
                </div>
              )}
            </div>
          </div>
        </ModuleCard>

        {showKrosModule && (
          <ModuleCard title='Kros Optimizasyon' icon={<FaCrosshairs />} active={adminModules.kros} disabled={!adminModules.kros} onToggle={() => {}} hideToggle startClosed={true}>
            <div className='space-y-3'>
              {specs.templateMode === 'plotter' ? (
                <>
                  <div className='grid grid-cols-2 gap-2 mb-2'>
                    <div><label className={labelStyle}>Üst (Top)</label><div className='flex gap-1 items-center'><input type='number' step="0.5" value={specs.plotterMarginTop ?? ''} onChange={e => update('plotterMarginTop', e.target.value)} className={inputStyle} /><span className='text-[10px] text-muted-foreground'>mm</span></div></div>
                    <div><label className={labelStyle}>Alt (Bottom)</label><div className='flex gap-1 items-center'><input type='number' step="0.5" value={specs.plotterMarginBottom ?? ''} onChange={e => update('plotterMarginBottom', e.target.value)} className={inputStyle} /><span className='text-[10px] text-muted-foreground'>mm</span></div></div>
                    <div><label className={labelStyle}>Sol (Left)</label><div className='flex gap-1 items-center'><input type='number' step="0.5" value={specs.plotterMarginLeft ?? ''} onChange={e => update('plotterMarginLeft', e.target.value)} className={inputStyle} /><span className='text-[10px] text-muted-foreground'>mm</span></div></div>
                    <div><label className={labelStyle}>Sağ (Right)</label><div className='flex gap-1 items-center'><input type='number' step="0.5" value={specs.plotterMarginRight ?? ''} onChange={e => update('plotterMarginRight', e.target.value)} className={inputStyle} /><span className='text-[10px] text-muted-foreground'>mm</span></div></div>
                  </div>
                  <div className='pt-2 border-t border-border mt-2'><div className='w-1/2 pr-1'><label className={labelStyle}>Kros Çapı</label><div className='flex gap-2 items-center'><input type='number' step="0.5" value={specs.plotterDiameter ?? ''} onChange={e => update('plotterDiameter', e.target.value)} className={inputStyle} /><span className='text-[10px] text-muted-foreground'>mm</span></div></div></div>
                </>
              ) : (
                <>
                  <div className='grid grid-cols-3 gap-2'>
                    <div><label className={labelStyle}>Yan Boşluk</label><input type='text' step="0.5" value={specs.summaMarginSide ?? ''} placeholder={String(defaultSummaCfg.staticSide)} onChange={e => update('summaMarginSide', e.target.value)} className={inputStyle} /></div>
                    <div><label className={labelStyle}>Üst Boşluk</label><input type='text' step="0.5" value={specs.summaMarginTop ?? ''} placeholder={String(defaultSummaCfg.staticTop)} onChange={e => update('summaMarginTop', e.target.value)} className={inputStyle} /></div>
                    <div><label className={labelStyle}>Alt Boşluk</label><input type='text' step="0.5" value={specs.summaMarginBottom ?? ''} placeholder={String(defaultSummaCfg.staticBottom)} onChange={e => update('summaMarginBottom', e.target.value)} className={inputStyle} /></div>
                  </div>
                  {['auto-summa', 'summa+autosumma'].includes(specs.templateMode) && (
                    <div className='pt-3 mt-1 border-t border-border'><div className='grid grid-cols-2 gap-2'><div><label className={labelStyle}>Kenar Uzaklığı</label><input type='text' step="0.5" value={specs.autoSummaEdge ?? ''} onChange={e => update('autoSummaEdge', e.target.value)} className={inputStyle} /></div><div><label className={labelStyle}>Çizgi Boyu</label><input type='text' step="0.5" value={specs.autoSummaLength ?? ''} onChange={e => update('autoSummaLength', e.target.value)} className={inputStyle} /></div></div></div>
                  )}
                </>
              )}
            </div>
          </ModuleCard>
        )}
      </div>

      <div className="shrink-0 border-t border-border bg-card px-4 py-4 shadow-[0_-4px_15px_rgba(0,0,0,0.02)]">
        <button
          type="button"
          onClick={onExport}
          className="w-full shrink-0 py-3.5 rounded-lg text-[10px] font-black tracking-[0.2em] uppercase transition-all flex items-center justify-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90 shadow-lg shadow-primary/20"
        >
          <FaCut className="text-sm" /> PDF Üret (Baskı Montajı)
        </button> 
      </div>
    </div>
  )
}
