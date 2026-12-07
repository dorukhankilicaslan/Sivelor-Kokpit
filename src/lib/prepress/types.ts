// apps/panel/lib/prepress/types.ts
// Prepress Studio ve Imposition modüllerinin paylaştığı tip tanımları.
// workspace/_tools/imposition/types.ts bu dosyadan re-export eder.

export interface ImpositionSpecs {
  width: number; height: number; margin: number; gapX: number; gapY: number; cornerRadius: number;
  placementMode: 'auto' | 'manual'; manualStartX: number; manualStartY: number;
  templateMode: 'none' | 'plotter' | 'summa' | 'auto-summa' | 'summa+autosumma';
  plotterMarginTop: number; plotterMarginBottom: number; plotterMarginLeft: number;
  plotterMarginRight: number; plotterDiameter: number;
  summaMarginSide: number; summaMarginTop: number; summaMarginBottom: number;
  autoSummaEdge: number; autoSummaLength: number;
  bleed: number; overrideBleed: boolean; guillotineMarks: boolean;
  guillotineDistance: number; guillotineLength: number; bleedOffset: number;
  customLayoutActive: boolean; customLayoutWidth: number; customLayoutHeight: number;
}

export interface AdminModuleConfig {
  tabaka: boolean; olculer: boolean; sablon: boolean; kros: boolean;
}

/**
 * Yüklenen bir PDF sayfasının kutu ölçüleri (mm cinsinden).
 * pdf-lib page.getMediaBox()/getTrimBox()/getBleedBox() değerlerinden türetilir.
 * PdfCanvas (Phase 1) üretir; GuideOverlay (Phase 2) ve Step-and-Repeat (Phase 3) tüketir.
 */
export interface PageGeometry {
  mediaWMm: number;
  mediaHMm: number;
  trimWMm: number;
  trimHMm: number;
  bleedWMm: number;
  bleedHMm: number;
  /** MediaBox ile TrimBox genişlik farkı > 2pt ise PDF'in zaten taşırması vardır. */
  hasExistingBleed: boolean;
}
