// apps/panel/lib/prepress/layout.ts
// Step-and-Repeat ızgara (grid) çözümleyicisi. Orijinali:
// workspace/_tools/imposition/_components/imposition-engine.ts (taşındı, mantık değişmedi).
import { PaperSize, SUMMA_CONFIGS, PLOTTER_CONFIGS } from "@/lib/constants";
import { ImpositionSpecs } from "./types";

export function calculateLayout(
  specs: ImpositionSpecs,
  activePaper: PaperSize,
  workOrientation: "portrait" | "landscape",
) {
  const paperWidth = activePaper.width;
  const paperHeight = activePaper.height;
  const isLandscape = workOrientation === "landscape";

  const itemWidth = isLandscape
    ? Number(specs.height) || 0
    : Number(specs.width) || 0;
  const itemHeight = isLandscape
    ? Number(specs.width) || 0
    : Number(specs.height) || 0;
  const gapX = Number(specs.gapX) || 0;
  const gapY = Number(specs.gapY) || 0;

  let effectivePaperWidth = paperWidth;
  let effectivePaperHeight = paperHeight;

  // Özel Yerleşim Alanı Sınırlarını Uygula
  if (specs.customLayoutActive) {
    const cw = Number(specs.customLayoutWidth) || paperWidth;
    const ch = Number(specs.customLayoutHeight) || paperHeight;
    // Özel alan ana kağıttan büyük olamaz
    effectivePaperWidth = Math.min(effectivePaperWidth, cw);
    effectivePaperHeight = Math.min(effectivePaperHeight, ch);
  }

  let availableWidth = effectivePaperWidth - Number(specs.margin) * 2;
  let availableHeight = effectivePaperHeight - Number(specs.margin) * 2;

  let summaCfg = null;
  let plotterCfg = null;

  if (["summa", "auto-summa", "summa+autosumma"].includes(specs.templateMode)) {
    const baseCfg = SUMMA_CONFIGS[activePaper.id] || SUMMA_CONFIGS["default"];
    summaCfg = {
      ...baseCfg,
      staticSide:
        specs.summaMarginSide !== undefined &&
        !isNaN(Number(specs.summaMarginSide))
          ? Number(specs.summaMarginSide)
          : baseCfg.staticSide,
      staticTop:
        specs.summaMarginTop !== undefined &&
        !isNaN(Number(specs.summaMarginTop))
          ? Number(specs.summaMarginTop)
          : baseCfg.staticTop,
      staticBottom:
        specs.summaMarginBottom !== undefined &&
        !isNaN(Number(specs.summaMarginBottom))
          ? Number(specs.summaMarginBottom)
          : baseCfg.staticBottom,
    };

    const safetyPadding = summaCfg.markerSize + 2;
    const summaLimitW =
      paperWidth - summaCfg.staticSide * 2 - safetyPadding * 2;
    const summaLimitH =
      paperHeight -
      (summaCfg.staticTop + summaCfg.staticBottom) -
      safetyPadding * 2;

    availableWidth = Math.min(availableWidth, summaLimitW);
    availableHeight = Math.min(availableHeight, summaLimitH);
  }

  if (specs.templateMode === "plotter") {
    plotterCfg = PLOTTER_CONFIGS[activePaper.id] || PLOTTER_CONFIGS["default"];
  }

  const cols = Math.max(
    0,
    Math.floor((availableWidth + gapX) / (itemWidth + gapX)),
  );
  const rows = Math.max(
    0,
    Math.floor((availableHeight + gapY) / (itemHeight + gapY)),
  );

  const totalContentWidth = cols > 0 ? cols * itemWidth + (cols - 1) * gapX : 0;
  const totalContentHeight =
    rows > 0 ? rows * itemHeight + (rows - 1) * gapY : 0;

  // Standart Yerleşimde Ana Kağıdın (veya Özel Alanın kısıtladığı bloğun) Tam Ortasına Yerleştirir
  let startX = (paperWidth - totalContentWidth) / 2;
  let startY = (paperHeight - totalContentHeight) / 2;

  // EĞER SUMMA MODU AKTİFSE: (Quite Imposing Plus Mantığı)
  // Kroslar sayfa kenarlarına (statik olarak) sabit kalır, İÇERİK bu krosların oluşturduğu "güvenli çerçevenin" içine ortalanır.
  if (summaCfg && specs.placementMode === "auto") {
    const safetyPadding = summaCfg.markerSize + 2;
    const safeTop = summaCfg.staticTop + safetyPadding;
    const safeBottom = paperHeight - summaCfg.staticBottom - safetyPadding;
    const safeLeft = summaCfg.staticSide + safetyPadding;
    const safeRight = paperWidth - summaCfg.staticSide - safetyPadding;

    startX = safeLeft + (safeRight - safeLeft - totalContentWidth) / 2;
    startY = safeTop + (safeBottom - safeTop - totalContentHeight) / 2;
  }

  if (specs.placementMode === "manual") {
    startX = Number(specs.manualStartX) || 0;
    startY = Number(specs.manualStartY) || 0;
  }

  // Krosların Koordinatları (Statik)
  let summaMarks = null;
  if (summaCfg) {
    const mSize = summaCfg.markerSize;
    const topY = summaCfg.staticTop;
    const bottomY = paperHeight - summaCfg.staticBottom - mSize;

    summaMarks = {
      leftX: summaCfg.staticSide,
      rightX: paperWidth - summaCfg.staticSide - mSize,
      topY: topY,
      bottomY: bottomY,
      midY: topY + (bottomY - topY) / 2,
      markerSize: mSize,
      barHeight: summaCfg.barHeight || 5,
      barGap: summaCfg.barGap || 0,
    };
  }

  return {
    paperWidth,
    paperHeight,
    itemWidth,
    itemHeight,
    gapX,
    gapY,
    cols,
    rows,
    startX,
    startY,
    totalContentWidth,
    totalContentHeight,
    summaCfg,
    summaMarks,
    plotterCfg,
    availableWidth,
    availableHeight,
  };
}

export type Layout = ReturnType<typeof calculateLayout>;

export const isSafeCell = (
  r: number,
  c: number,
  layout: any,
  specs: ImpositionSpecs,
) => {
  if (r < 0 || r >= layout.rows || c < 0 || c >= layout.cols) return false;

  if (specs.templateMode === "plotter" && layout.plotterCfg) {
    const marginT = Number(layout.plotterCfg.top);
    const marginB = Number(layout.plotterCfg.bottom);
    const marginL = Number(layout.plotterCfg.left);
    const marginR = Number(layout.plotterCfg.right);
    const dia = Number(layout.plotterCfg.diameter);
    const rad = dia / 2;

    const exclusionRadius = rad + 10;

    const cellX = layout.startX + c * (layout.itemWidth + layout.gapX);
    const cellY = layout.startY + r * (layout.itemHeight + layout.gapY);
    const cellW = layout.itemWidth;
    const cellH = layout.itemHeight;

    const pW = layout.paperWidth;
    const pH = layout.paperHeight;

    const cropCenters = [
      { x: marginL + rad, y: marginT + rad }, // TL
      { x: pW - marginR - rad, y: marginT + rad }, // TR
      { x: marginL + rad, y: pH - marginB - rad }, // BL
      { x: pW - marginR - rad, y: pH - marginB - rad }, // BR
    ];

    for (const center of cropCenters) {
      let testX = center.x;
      let testY = center.y;

      if (center.x < cellX) testX = cellX;
      else if (center.x > cellX + cellW) testX = cellX + cellW;

      if (center.y < cellY) testY = cellY;
      else if (center.y > cellY + cellH) testY = cellY + cellH;

      const distX = center.x - testX;
      const distY = center.y - testY;
      const distance = Math.sqrt(distX * distX + distY * distY);

      if (distance <= exclusionRadius) {
        return false;
      }
    }
  }
  return true;
};
