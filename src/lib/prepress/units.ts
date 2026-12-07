// apps/panel/lib/prepress/units.ts
// Prepress Studio — tek gerçek kaynak (single source of truth) birim dönüşümleri.
// UI girdileri her zaman milimetre (mm); pdf-lib her zaman PostScript point (pt) kullanır.
// Bu dosya dışında hiçbir yerde ham "2.83465" veya "3.7795" literalleri KULLANILMAMALIDIR.

/** 1 mm kaç pt eder: 72 / 25.4 = 2.8346456692913385... (yuvarlanmamış tam kesir) */
export const MM_TO_PT = 72 / 25.4;
/** 1 pt kaç mm eder: 25.4 / 72 */
export const PT_TO_MM = 25.4 / 72;

/** mm → pt dönüşümü (pdf-lib çağrılarına girmeden önce kullan). */
export const mm = (v: number): number => v * MM_TO_PT;

/** pt → mm dönüşümü (pdf-lib'den okunan değerleri UI'a taşırken kullan). */
export const pt = (v: number): number => v * PT_TO_MM;

/** mm → ekran pikseli (dpi varsayılan 96 — CSS px ile örtüşür). */
export const mmToPx = (v: number, dpi: number = 96): number => (v / 25.4) * dpi;

/** px → mm (dpi varsayılan 96). */
export const pxToMm = (v: number, dpi: number = 96): number => (v / dpi) * 25.4;
