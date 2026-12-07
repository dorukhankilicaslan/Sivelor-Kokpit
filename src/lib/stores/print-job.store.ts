// apps/panel/lib/stores/print-job.store.ts
//
// Sivelor Production Pipeline — merkezi iş durumu.
//
// Tüm araçlar (Prepress, Color, Imposition, Barcode, Numerator) bu store'a
// yazar veya okur. Araçlar birbirini doğrudan çağırmaz; veri bu hub üzerinden
// akar. `persist` middleware sayesinde araçlar arasında route değiştiğinde
// state kaybolmaz (localStorage'a yazılır).
//
// ─── Yazarlar ──────────────────────────────────────────────────────────────
//   Prepress   → pdfName, trimBox, bleedMm
//   Color      → colorProfile
//   Imposition → sheetCount
//   Barcode    → barcodeZone
//   Numerator  → serialConfig
//
// ─── Okuyucular ────────────────────────────────────────────────────────────
//   Imposition  → trimBox, bleedMm (otomatik öneri — Faz 2)
//   Barcode     → trimBox, bleedMm (overlap doğrulaması — Faz 2)
//   Numerator   → sheetCount (copy hesabı — Faz 1)
//   Color       → colorProfile
//   Simulator   → tüm alanlar (Faz 3)

import { create } from 'zustand'
import { persist } from 'zustand/middleware'

// ── Alt tipler ─────────────────────────────────────────────────────────────

export interface TrimBox {
  wMm: number
  hMm: number
}

/** Barkodun sayfadaki konumu (mm cinsinden). Bleed çakışma tespitinde kullanılır. */
export interface BarcodeZone {
  xMm: number
  yMm: number
  wMm: number
  hMm: number
}

export interface SerialConfig {
  startNum: number
  endNum: number
}

// ── Store tipi ─────────────────────────────────────────────────────────────

interface PrintJobState {
  // — Prepress çıktıları —
  pdfName: string | null
  trimBox: TrimBox | null
  bleedMm: number

  // — Color aracı —
  colorProfile: string | null

  // — Imposition çıktısı —
  sheetCount: number

  // — Barcode çıktısı —
  barcodeZone: BarcodeZone | null

  // — Numerator çıktısı —
  serialConfig: SerialConfig | null

  // — Actions —
  setPdfName:      (name: string | null) => void
  setTrimBox:      (box: TrimBox | null) => void
  setBleedMm:      (mm: number) => void
  setColorProfile: (profile: string | null) => void
  setSheetCount:   (count: number) => void
  setBarcodeZone:  (zone: BarcodeZone | null) => void
  setSerialConfig: (config: SerialConfig | null) => void
  /** Tüm iş verilerini fabrika değerlerine sıfırlar (Yeni İş). */
  resetJob: () => void
}

// ── Varsayılan değerler ────────────────────────────────────────────────────

const defaults = {
  pdfName:      null,
  trimBox:      null,
  bleedMm:      3,
  colorProfile: null,
  sheetCount:   0,
  barcodeZone:  null,
  serialConfig: null,
} satisfies Omit<PrintJobState, keyof Pick<PrintJobState,
  'setPdfName' | 'setTrimBox' | 'setBleedMm' | 'setColorProfile' |
  'setSheetCount' | 'setBarcodeZone' | 'setSerialConfig' | 'resetJob'
>>

// ── Store ──────────────────────────────────────────────────────────────────

export const usePrintJob = create<PrintJobState>()(
  persist(
    (set) => ({
      ...defaults,
      setPdfName:      (pdfName)      => set({ pdfName }),
      setTrimBox:      (trimBox)      => set({ trimBox }),
      setBleedMm:      (bleedMm)      => set({ bleedMm }),
      setColorProfile: (colorProfile) => set({ colorProfile }),
      setSheetCount:   (sheetCount)   => set({ sheetCount }),
      setBarcodeZone:  (barcodeZone)  => set({ barcodeZone }),
      setSerialConfig: (serialConfig) => set({ serialConfig }),
      resetJob:        ()             => set(defaults),
    }),
    {
      name: 'sivelor-print-job',
      // Yalnızca veri alanlarını persist et; action fonksiyonları hariç.
      partialize: (state) => ({
        pdfName:      state.pdfName,
        trimBox:      state.trimBox,
        bleedMm:      state.bleedMm,
        colorProfile: state.colorProfile,
        sheetCount:   state.sheetCount,
        barcodeZone:  state.barcodeZone,
        serialConfig: state.serialConfig,
      }),
    }
  )
)
