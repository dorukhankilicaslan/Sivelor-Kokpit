import React, { useState } from 'react'
import {
  FaExclamationTriangle,
  FaChevronDown,
  FaChevronUp
} from 'react-icons/fa'

// admin-input ve admin-accent yerine Tailwind'in standart form ve border renkleri eklendi
export const inputStyle =
  'w-full bg-background border border-border rounded-xl p-2 text-xs text-foreground outline-none font-medium transition-all focus:ring-2 focus:ring-primary/50'

// admin-text-tertiary yerine text-muted-foreground kullanıldı
export const labelStyle =
  'text-[10px] font-bold text-muted-foreground uppercase tracking-tight block mb-1.5 ml-1'

export const ToggleSwitch = ({
  checked,
  onChange,
  disabled = false
}: {
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
}) => (
  // 1. 'p-3 -m-3' ekleyerek görseli bozmadan tıklama alanını her yönden 12px büyütüyoruz.
  // 2. 'hover:bg-accent/50' ekleyerek büyüyen alanın fareyle üzerine gelince parlamasını sağlıyoruz.
  <label className='inline-flex items-center justify-center cursor-pointer p-3 -m-3 rounded-full hover:bg-accent/50 transition-colors'>
    <input
      type='checkbox'
      className='sr-only peer'
      checked={checked}
      onChange={e => onChange(e.target.checked)}
      disabled={disabled}
    />
    {/* DİKKAT: 'relative' class'ını en dıştan alıp bu div'in içine taşıdık ki 
        içindeki beyaz top, büyüyen tıklama alanından (padding) etkilenip kaymasın */}
    <div className="relative w-8 h-4 bg-rose-400/40 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-border after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-emerald-400/50 opacity-100 peer-disabled:opacity-50"></div>
  </label>
)

export const ModuleCard = ({
  title,
  icon,
  active,
  onToggle,
  children,
  disabled = false,
  warning = '',
  isProcessing = false,
  hideToggle = false,
  startClosed = false
}: any) => {
  const [isOpen, setIsOpen] = useState(startClosed ? false : active)

  // YENİ: Eğer toggle gizliyse (Rasterize gibi), sadece menü açıkken aktif rengini al.
  // Toggle varsa, zaten düğmenin kendi aktiflik durumunu (active) kullan.
  const isVisuallyActive = hideToggle ? isOpen : active
  // İçeriğin görünme şartı: Toggle yoksa menünün açık olması yeterli.
  const isContentVisible = hideToggle ? isOpen : isOpen && active

  return (
    <div
      className={`border transition-all duration-300 ${
        isVisuallyActive
          ? 'border-primary/20 bg-primary/5 shadow-sm'
          : 'border-border bg-transparent'
      } rounded-2xl overflow-hidden`}
    >
      <div
        className='flex items-center justify-between p-4 select-none cursor-pointer hover:bg-muted/50 transition-colors'
        onClick={() => !disabled && setIsOpen(!isOpen)}
      >
        <div className='flex items-center gap-3'>
          <div
            className={`text-sm transition-colors ${
              isVisuallyActive ? 'text-primary' : 'text-muted-foreground'
            }`}
          >
            {icon}
          </div>

          <h3
            className={`text-[12px] font-bold tracking-tight transition-colors ${
              isVisuallyActive ? 'text-foreground' : 'text-muted-foreground'
            }`}
          >
            {title}
          </h3>
        </div>

        <div
          className='flex items-center gap-3'
          onClick={e => e.stopPropagation()}
        >
          {disabled && warning && (
            <FaExclamationTriangle
              className='text-destructive/80 text-xs'
              title={warning}
            />
          )}

          {!hideToggle && !disabled && (
            <ToggleSwitch
              checked={!!active}
              onChange={v => {
                // Defansif kontrol: onToggle gönderilmemişse bile çökmeyi engeller
                if (onToggle) {
                  onToggle(v)
                }
                if (v) setIsOpen(true)
              }}
              disabled={isProcessing}
            />
          )}

          <button
            onClick={() => setIsOpen(!isOpen)}
            className='text-muted-foreground hover:text-foreground transition-colors p-1'
          >
            {isOpen ? (
              <FaChevronUp className='text-[10px]' />
            ) : (
              <FaChevronDown className='text-[10px]' />
            )}
          </button>
        </div>
      </div>

      {isContentVisible && !disabled && (
        <div className='px-4 pb-4 fade-in'>
          <div className='pt-3 border-t border-border/40 space-y-3'>
            {children}
          </div>
        </div>
      )}
    </div>
  )
}
