// apps/panel/lib/prepress/geometry.ts
// Şekil (rounded-rect) üretimi, önizleme yardımcıları ve PDF koordinat dönüşümü.
// getShapePoints/getRandomColor orijinali:
// workspace/_tools/imposition/_components/imposition-engine.ts (taşındı, mantık değişmedi).
import { mm, mmToPx as mmToPxUnits } from "./units";

/** @deprecated units.ts içindeki mmToPx'i kullan (dpi parametreli). Geriye dönük uyumluluk için burada bırakıldı. */
export const mmToPx = (v: number) => mmToPxUnits(v);

export const getRandomColor = (i: number) => `hsl(${(i * 55) % 360}, 45%, 55%)`;

export const getShapePoints = (
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) => {
  const pts: { x: number; y: number }[] = [];
  const addArc = (
    cx: number,
    cy: number,
    rArc: number,
    startA: number,
    endA: number,
  ) => {
    const steps = 12;
    const step = (endA - startA) / steps;
    for (let i = 0; i <= steps; i++)
      pts.push({
        x: cx + rArc * Math.cos(startA + step * i),
        y: cy + rArc * Math.sin(startA + step * i),
      });
  };
  if (r === 0) {
    pts.push(
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    );
  } else {
    const rad = Math.min(Math.abs(r), w / 2, h / 2);
    if (r > 0) {
      addArc(x + w - rad, y + rad, rad, -Math.PI / 2, 0);
      addArc(x + w - rad, y + h - rad, rad, 0, Math.PI / 2);
      addArc(x + rad, y + h - rad, rad, Math.PI / 2, Math.PI);
      addArc(x + rad, y + rad, rad, Math.PI, 1.5 * Math.PI);
    } else {
      addArc(x + w, y, rad, Math.PI, Math.PI / 2);
      addArc(x + w, y + h, rad, -Math.PI / 2, -Math.PI);
      addArc(x, y + h, rad, 0, -Math.PI / 2);
      addArc(x, y, rad, Math.PI / 2, 0);
    }
  }
  return pts;
};

/**
 * Sol-üst orijinli (top-left, mm) bir kutuyu, sol-alt orijinli (bottom-left, pt)
 * PDF sayfa uzayına çevirir. pdf-lib'e giden TÜM koordinatlar bu fonksiyondan geçmelidir.
 *
 * @param xMm      Kutunun sol kenarının X'i (mm, sayfanın solundan)
 * @param yTopMm   Kutunun üst kenarının Y'si (mm, sayfanın ÜSTÜNDEN — calculateLayout çıktısı budur)
 * @param wMm      Kutu genişliği (mm)
 * @param hMm      Kutu yüksekliği (mm)
 * @param sheetHMm Sayfanın toplam yüksekliği (mm) — flip için gereklidir
 */
export function toPdfBox(
  xMm: number,
  yTopMm: number,
  wMm: number,
  hMm: number,
  sheetHMm: number,
) {
  return {
    x: mm(xMm),
    y: mm(sheetHMm - yTopMm - hMm), // ← top-left → bottom-left flip
    width: mm(wMm),
    height: mm(hMm),
  };
}
