// Sivelor Kokpit — standalone (panelden ayrılmış) sürüm
//
// Merkezi Kokpit — tüm araçlar tek çatı altında.
// Her araç SADECE aktifken mount edilir (render-only).
// Araçlar birbirinden tam izole; DOM'da eş zamanlı iki araç asla yaşamaz.

import React, { useState, useEffect, Suspense } from 'react'
import dynamic from 'next/dynamic'
import { FiMonitor } from 'react-icons/fi'
// ── Dinamik import'lar ─────────────────────────────────────────────────────

const DiecutApp = dynamic(() => import('./tools/diecut/_components/DiecutApp'), { ssr: false })
const DiecutStudioApp = dynamic(() => import('./tools/diecut-studio/_components/DiecutStudioApp'), { ssr: false })
const ImpositionApp = dynamic(() => import('./tools/imposition/_components/ImpositionApp'), { ssr: false })
const BarcodeClient = dynamic(() => import('./tools/barcode/BarcodeClient'), { ssr: false })
const VectorApp = dynamic(() => import('./tools/numerator/_components/VectorApp'), { ssr: false })
const ImportApp = dynamic(() => import('./tools/numerator/_components/ImportApp'), { ssr: false })

// ColorToolContent useSearchParams içerdiğinden dynamic + Suspense gerekir
const ColorDynamic = dynamic(
  () => import('./tools/color/page').then(m => ({ default: m.ColorToolContent })),
  { ssr: false }
)

// ── Alt bileşenler ─────────────────────────────────────────────────────────

function NumeratorInWorkspace() {
  const [sharedPdf, setSharedPdf] = useState<File | null>(null)
  if (sharedPdf) return <ImportApp sharedPdf={sharedPdf} setSharedPdf={setSharedPdf} />
  return <VectorApp setSharedPdf={setSharedPdf} />
}

function ColorInWorkspace() {
  return (
    <Suspense fallback={
      <div className='w-full h-full flex items-center justify-center bg-background'>
        <span className='animate-pulse text-muted-foreground text-[10px] uppercase tracking-widest font-bold'>
          Renk Motoru Yükleniyor...
        </span>
      </div>
    }>
      <ColorDynamic />
    </Suspense>
  )
}

// ── Araç tanımları ─────────────────────────────────────────────────────────

type ToolId = 'imposition' | 'prepress' | 'barcode' | 'numerator' | 'color' | 'diecut' | 'diecut-studio'

interface ToolDef {
  id: ToolId
  label: string
  subLabel: string
  emoji: string
  activeBg: string
  activeText: string
  activeBorder: string
  activeIndicator: string
  hoverBg: string
  adminOnly?: boolean
}

const TOOLS: ToolDef[] = [
  {
    id: 'imposition',
    label: 'Montaj', subLabel: 'Imposition', emoji: '✂️',
    activeBg: 'bg-amber-500/15 dark:bg-amber-500/20',
    activeText: 'text-amber-700 dark:text-amber-300',
    activeBorder: 'border-amber-500/70',
    activeIndicator: 'bg-amber-500',
    hoverBg: 'hover:bg-amber-500/8',
  },
  /*{
    id: 'prepress',
    label: 'Prepress', subLabel: 'Bıçak İzi', emoji: '📐',
    activeBg: 'bg-violet-500/15 dark:bg-violet-500/20',
    activeText: 'text-violet-700 dark:text-violet-300',
    activeBorder: 'border-violet-500/70',
    activeIndicator: 'bg-violet-500',
    hoverBg: 'hover:bg-violet-500/8',
  },*/
  {
    id: 'barcode',
    label: 'Barkod', subLabel: 'Barcode & QR', emoji: '▦',
    activeBg: 'bg-sky-500/15 dark:bg-sky-500/20',
    activeText: 'text-sky-700 dark:text-sky-300',
    activeBorder: 'border-sky-500/70',
    activeIndicator: 'bg-sky-500',
    hoverBg: 'hover:bg-sky-500/8',
  },
  {
    id: 'numerator',
    label: 'Numara', subLabel: 'Numaratör', emoji: '#',
    activeBg: 'bg-emerald-500/15 dark:bg-emerald-500/20',
    activeText: 'text-emerald-700 dark:text-emerald-300',
    activeBorder: 'border-emerald-500/70',
    activeIndicator: 'bg-emerald-500',
    hoverBg: 'hover:bg-emerald-500/8',
  },
  {
    id: 'color',
    label: 'Renk', subLabel: 'CMYK Grid', emoji: '◈',
    activeBg: 'bg-cyan-500/15 dark:bg-cyan-500/20',
    activeText: 'text-cyan-700 dark:text-cyan-300',
    activeBorder: 'border-cyan-500/70',
    activeIndicator: 'bg-cyan-500',
    hoverBg: 'hover:bg-cyan-500/8',
  },
  {
    id: 'diecut',
    label: 'Kesim', subLabel: 'Diecut', emoji: '🧩',
    activeBg: 'bg-indigo-500/15 dark:bg-indigo-500/20',
    activeText: 'text-indigo-700 dark:text-indigo-300',
    activeBorder: 'border-indigo-500/70',
    activeIndicator: 'bg-indigo-500',
    hoverBg: 'hover:bg-indigo-500/8',
  },
  {
    id: 'diecut-studio',
    label: 'Stüdyo', subLabel: 'Diecut Studio', emoji: '🛠️',
    activeBg: 'bg-rose-500/15 dark:bg-rose-500/20',
    activeText: 'text-rose-700 dark:text-rose-300',
    activeBorder: 'border-rose-500/70',
    activeIndicator: 'bg-rose-500',
    hoverBg: 'hover:bg-rose-500/8',
    adminOnly: true,
  },
]

function renderTool(id: ToolId, isAdmin: boolean) {
  switch (id) {
    case 'imposition': return <ImpositionApp />
    case 'barcode': return <BarcodeClient />
    case 'numerator': return <NumeratorInWorkspace />
    case 'color': return <ColorInWorkspace />
    case 'diecut': return <DiecutApp />
    case 'diecut-studio': return isAdmin ? <DiecutStudioApp /> : null
  }
}

// ── Sayfa ──────────────────────────────────────────────────────────────────

export default function WorkspacePage() {
  const [activeTool, setActiveTool] = useState<ToolId>('imposition')
  const [collapsed, setCollapsed] = useState(false)

  // Next.js Hydration uyumsuzluklarını önlemek için isMounted state'i
  const [isMounted, setIsMounted] = useState(false)

  // Yerel sürümde oturum yok; admin araçları da görünür
  const isAdmin = true // yerel sürüm: tüm araçlar açık
  const isProfileLoaded = true


  // Sayfa yüklendiğinde hafızadaki son durumu oku
  useEffect(() => {
    const savedTool = localStorage.getItem('workspace_active_tool') as ToolId
    if (savedTool && TOOLS.some(t => t.id === savedTool)) {
      setActiveTool(savedTool)
    }

    const savedCollapsed = localStorage.getItem('workspace_sidebar_collapsed')
    if (savedCollapsed === 'true') {
      setCollapsed(true)
    }

    setIsMounted(true)
  }, [])

  // Profil yüklendikten sonra admin-only araç seçiliyse ve kullanıcı
  // admin değilse varsayılan araca geri düş.
  useEffect(() => {
    if (isProfileLoaded && !isAdmin && activeTool === 'diecut-studio') {
      setActiveTool('imposition')
      localStorage.setItem('workspace_active_tool', 'imposition')
    }
  }, [isProfileLoaded, isAdmin, activeTool])

  const visibleTools = TOOLS.filter(t => !t.adminOnly || isAdmin)

  // Araç değiştiğinde hem state'i hem de tarayıcı hafızasını güncelle
  const handleToolChange = (id: ToolId) => {
    setActiveTool(id)
    localStorage.setItem('workspace_active_tool', id)
  }

  // Sidebar durumu değiştiğinde kaydet
  const toggleCollapse = () => {
    setCollapsed(prev => {
      const next = !prev
      localStorage.setItem('workspace_sidebar_collapsed', String(next))
      return next
    })
  }

  return (
    <div className="fixed top-0 left-0 right-0 bottom-0 z-40 bg-background flex flex-col overflow-hidden">

      {/* Mobil uyarı */}
      <div className="md:hidden shrink-0 flex items-center gap-2.5 px-4 py-2.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200/70 dark:border-amber-800/40">
        <FiMonitor className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
        <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300 leading-snug">
          Bu kokpit masaüstü ekranlar için optimize edilmiştir.
        </span>
      </div>

      <div className="flex flex-1 min-h-0 overflow-hidden">

        {/* ── Sol Sidebar ─────────────────────────────────────────────────── */}
        <div
          className={`
            shrink-0 flex flex-col h-full
            border-r border-border bg-card/80 backdrop-blur-sm
            transition-[width] duration-200
            ${collapsed ? 'w-[56px]' : 'w-[192px]'}
          `}
        >
          {/* Başlık satırı */}
          <div className={`shrink-0 border-b border-border flex items-center h-11 px-3 ${collapsed ? 'justify-center' : 'justify-between'}`}>
            {!collapsed && (
              <div>
                <div className="text-[8px] font-bold uppercase tracking-[0.3em] text-muted-foreground leading-none">Üretim</div>
                <div className="text-[11px] font-bold text-foreground leading-tight">Kokpit</div>
              </div>
            )}
            <button
              type="button"
              onClick={toggleCollapse}
              title={collapsed ? 'Genişlet' : 'Daralt'}
              className="w-6 h-6 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors text-[14px] font-bold shrink-0"
            >
              {collapsed ? '›' : '‹'}
            </button>
          </div>

          {/* Araç butonları */}
          <nav className="flex-1 overflow-y-auto py-2 space-y-0.5 px-1.5">
            {visibleTools.map(tool => {
              const isActive = activeTool === tool.id
              return (
                <button
                  type="button"
                  key={tool.id}
                  onClick={() => handleToolChange(tool.id)}
                  title={collapsed ? `${tool.label} — ${tool.subLabel}` : undefined}
                  className={`
                    w-full flex items-center gap-2.5 rounded-lg border
                    px-2 py-2.5 text-left transition-all duration-150
                    ${isActive
                      ? `${tool.activeBg} ${tool.activeText} ${tool.activeBorder} shadow-sm`
                      : `border-transparent text-muted-foreground ${tool.hoverBg} hover:text-foreground`
                    }
                  `}
                >
                  <span className={`w-7 h-7 shrink-0 flex items-center justify-center rounded-md text-[13px] ${isActive ? 'bg-white/25 dark:bg-white/15' : 'bg-muted/60'}`}>
                    {tool.emoji}
                  </span>
                  {!collapsed && (
                    <div className="min-w-0 flex-1">
                      <div className={`text-[11px] font-bold leading-tight truncate ${isActive ? tool.activeText : ''}`}>
                        {tool.label}
                      </div>
                      <div className="text-[9px] text-muted-foreground truncate leading-tight">
                        {tool.subLabel}
                      </div>
                    </div>
                  )}
                  {isActive && !collapsed && (
                    <div className={`ml-auto w-[3px] h-5 rounded-full shrink-0 ${tool.activeIndicator}`} />
                  )}
                </button>
              )
            })}
          </nav>

          {/* Alt bilgi */}
          {!collapsed && (
            <div className="shrink-0 px-3 py-2 border-t border-border">
              <div className="text-[8px] text-muted-foreground leading-snug">
                Her araç tam izole — eş zamanlı iki araç yok
              </div>
            </div>
          )}
        </div>

        {/* ── Araç İçerik Alanı ──────────────────────────────────────────── */}
        {/* Sadece aktif araç render edilir — DOM'da tek araç yaşar */}
        <div className="flex-1 min-w-0 h-full overflow-hidden relative">
          {isMounted ? (
            renderTool(activeTool, isAdmin)
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-muted/10 text-muted-foreground animate-pulse">
              <span className="text-xs font-bold uppercase tracking-widest">Çalışma Alanı Hazırlanıyor...</span>
            </div>
          )}
        </div>

      </div>
    </div>
  )
}