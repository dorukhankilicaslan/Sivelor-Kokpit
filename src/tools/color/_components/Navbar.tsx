// apps/tools/app/color/_components/Navbar.tsx
import React from 'react'
import {
  PaperSize,
  PAPER_PRESETS,
  TemplateSpec,
  TEMPLATE_PRESETS
} from '@/lib/constants'

interface NavbarProps {
  activePaper: PaperSize
  setActivePaper: (p: PaperSize) => void
  activeTemplate: TemplateSpec
  setActiveTemplate: (t: TemplateSpec) => void
  showSafeZone: boolean
  setShowSafeZone: (v: boolean) => void
  onExportPdf: (type: 'print' | 'cut') => void
  onResetView: () => void
}

const Navbar: React.FC<NavbarProps> = props => {
  return (
    <div className='w-full max-w-full overflow-x-auto admin-bg-primary border-b border-admin-border-primary z-10 shrink-0 shadow-md [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]'>
      <div className='flex items-center justify-between min-w-max px-4 py-3 gap-8'>
        {/* SOL: Ayarlar */}
        <div className='flex items-center gap-5'>
          <div className='flex flex-col shrink-0 w-[140px]'>
            <span className='text-[9px] admin-text-tertiary font-bold uppercase mb-0.5'>
              Kağıt
            </span>
            <select
              value={props.activePaper?.id || ''}
              onChange={e => {
                const found = PAPER_PRESETS.find(p => p.id === e.target.value)
                if (found) props.setActivePaper(found)
              }}
              className='admin-input text-xs rounded px-2 py-1.5 cursor-pointer w-full'
            >
              {PAPER_PRESETS.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className='flex flex-col shrink-0 w-[150px]'>
            <span
              style={{ color: 'var(--panel-text-muted)' }}
              className='text-[9px] font-bold uppercase mb-0.5'
            >
              Kesim Şablonu
            </span>
            <select
              value={props.activeTemplate?.id || ''}
              onChange={e => {
                const found = TEMPLATE_PRESETS.find(
                  t => t.id === e.target.value
                )
                if (found) props.setActiveTemplate(found)
              }}
              style={{ borderColor: 'var(--panel-text-muted)' }}
              className='admin-input text-xs border rounded px-2 py-1.5 cursor-pointer w-full'
            >
              {TEMPLATE_PRESETS.map(t => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* ORTA: Görünüm Kontrol */}
        <div className='flex items-center space-x-4 bg-black/20 px-4 py-2 rounded-lg border border-black/20 shrink-0'>
          <label className='flex items-center space-x-2 text-xs cursor-pointer select-none'>
            <input
              type='checkbox'
              checked={props.showSafeZone}
              onChange={e => props.setShowSafeZone(e.target.checked)}
              className='rounded w-4 h-4 focus:ring-0 border-admin-border-primary'
              style={{ accentColor: 'var(--panel-text-muted)' }}
            />
            <span className='admin-text-secondary font-medium whitespace-nowrap'>
              Güvenli Alan
            </span>
          </label>
          <div className='h-4 w-px bg-admin-border-primary'></div>
          <button
            onClick={props.onResetView}
            className='text-xs admin-button-secondary px-3 py-1 rounded whitespace-nowrap font-medium'
          >
            Ortala
          </button>
        </div>

        {/* SAĞ: Export */}
        <div className='flex items-center gap-3 shrink-0'>
          <button
            onClick={() => props.onExportPdf('cut')}
            className='admin-button-secondary px-4 py-2 rounded text-xs transition flex flex-col items-center leading-none hover:opacity-90'
          >
            <span className='font-bold whitespace-nowrap'>BIÇAK PDF</span>
            <span className='text-[9px] admin-text-secondary mt-1'>
              Sadece Çizgi
            </span>
          </button>
          <button
            onClick={() => props.onExportPdf('print')}
            style={{ backgroundColor: 'var(--btn-print)' }}
            className='text-white px-4 py-2 rounded text-xs shadow-lg transition flex flex-col items-center leading-none hover:opacity-90'
          >
            <span className='font-bold whitespace-nowrap'>BASKI PDF</span>
            <span className='text-[9px] mt-1 opacity-90'>Full Çıktı</span>
          </button>
        </div>
      </div>
    </div>
  )
}

export default Navbar
