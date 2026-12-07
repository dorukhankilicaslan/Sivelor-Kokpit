// apps/panel/app/(dashboard)/imposition/_components/imposition-presets.ts
import { PaperSize, PLOTTER_CONFIGS, SUMMA_CONFIGS, TEMPLATE_PRESETS } from "@/lib/constants";
import { ImpositionSpecs } from "../types";

export interface ImpositionPreset {
  id: string;
  name: string;
  description: string;
  paperId?: string;
  paperOverride?: { width: number; height: number };
  // PDF ölçülerini koru, sadece dizilim/şablon ayarlarını uygula
  specs: Partial<ImpositionSpecs>;
  // 'auto' => yatay/dikey otomatik seçilir (hangisi çok sığarsa)
  orientation?: "portrait" | "landscape" | "auto";
}

export const IMPOSITION_PRESETS: ImpositionPreset[] = [
  {
    id: "manual",
    name: "Manuel Ayar",
    description: "Tüm ayarları kendiniz yapın.",
    specs: {},
    orientation: "portrait",
  },
  {
    id: "auto-paper-350x500",
    name: "Kuşe/Bristol (35x50)",
    description:
      "350x500 tabaka, otomatik yön, giyotin krosları ile sıkı dizilim.",
    paperOverride: { width: 350, height: 500 },
    orientation: "auto",
    specs: {
      margin: 5,
      gapX: 0,
      gapY: 0,
      bleed: 3,
      overrideBleed: true,
      bleedOffset: 0,
      guillotineMarks: true,
      guillotineDistance: 3,
      guillotineLength: 7,
      templateMode: "none",
      placementMode: "auto",
    },
  },
  {
    id: "auto-sticker-350x500",
    name: "Etiket (35x50)",
    description: "350x500 tabaka, 3mm dış bleed, otomatik yön, summa cross.",
    paperOverride: { width: 350, height: 500 },
    orientation: "auto",
    specs: {
      margin: 5,
      gapX: 0,
      gapY: 0,
      bleed: 3,
      overrideBleed: true,
      bleedOffset: 0,
      guillotineMarks: false,
      guillotineDistance: 2,
      guillotineLength: 5,
      templateMode: "summa+autosumma",
      placementMode: "auto",
    },
  },
  {
    id: "auto-paper-330x487",
    name: "Kuşe/Bristol (33x48,7)",
    description:
      "350x500 tabaka, otomatik yön, giyotin krosları ile sıkı dizilim.",
    paperOverride: { width: 330, height: 487 },
    orientation: "auto",
    specs: {
      margin: 5,
      gapX: 0,
      gapY: 0,
      bleed: 3,
      overrideBleed: true,
      bleedOffset: 0,
      guillotineMarks: true,
      guillotineDistance: 3,
      guillotineLength: 7,
      templateMode: "none",
      placementMode: "auto",
    },
  },
  {
    id: "auto-sticker-330x487",
    name: "Etiket (33x48,7)",
    description: "330x487 tabaka, 3mm dış bleed, otomatik yön, summa cross.",
    paperOverride: { width: 330, height: 487 },
    orientation: "auto",
    specs: {
      margin: 5,
      gapX: 0,
      gapY: 0,
      bleed: 3,
      overrideBleed: true,
      bleedOffset: 0,
      guillotineMarks: false,
      guillotineDistance: 2,
      guillotineLength: 5,
      templateMode: "summa+autosumma",
      placementMode: "auto",
    },
  },
  {
    id: "auto-330x480-summa",
    name: "Summa Kesim (33x48)",
    description: "330x480 tabaka, Summa krosları, 3mm bleed.",
    paperOverride: { width: 330, height: 480 },
    orientation: "auto",
    specs: {
      margin: 5,
      gapX: 3,
      gapY: 3,
      bleed: 3,
      overrideBleed: true,
      bleedOffset: 0,
      guillotineMarks: false,
      templateMode: "summa",
      placementMode: "auto",
    },
  },
  {
    id: "auto-plotter",
    name: "Plotter Kesim",
    description: "Mevcut tabaka, plotter krosları, 3mm bleed.",
    orientation: "auto",
    specs: {
      margin: 10,
      gapX: 3,
      gapY: 3,
      bleed: 3,
      overrideBleed: true,
      bleedOffset: 0,
      guillotineMarks: false,
      templateMode: "plotter",
      placementMode: "auto",
    },
  },
];

export function getTemplateDefaultSpecs(
  mode: ImpositionSpecs["templateMode"],
  paper: PaperSize,
): Pick<
  ImpositionSpecs,
  | "templateMode"
  | "margin"
  | "plotterMarginTop"
  | "plotterMarginBottom"
  | "plotterMarginLeft"
  | "plotterMarginRight"
  | "plotterDiameter"
  | "summaMarginSide"
  | "summaMarginTop"
  | "summaMarginBottom"
> {
  const preset =
    TEMPLATE_PRESETS.find((item) => item.id === mode) ??
    TEMPLATE_PRESETS.find((item) => item.id === "none");
  const summaCfg = SUMMA_CONFIGS[paper.id] || SUMMA_CONFIGS["default"];
  const plotterCfg = PLOTTER_CONFIGS[paper.id] || PLOTTER_CONFIGS["default"];

  return {
    templateMode: preset?.type ?? "none",
    margin: Number(preset?.marginSide) || 0,
    plotterMarginTop: Number(plotterCfg.top),
    plotterMarginBottom: Number(plotterCfg.bottom),
    plotterMarginLeft: Number(plotterCfg.left),
    plotterMarginRight: Number(plotterCfg.right),
    plotterDiameter: Number(plotterCfg.diameter),
    summaMarginSide: Number(summaCfg.staticSide),
    summaMarginTop: Number(summaCfg.staticTop),
    summaMarginBottom: Number(summaCfg.staticBottom),
  };
}

/**
 * Verilen ürün ölçüsü ve tabaka için hangi yönün (portrait/landscape)
 * daha fazla adet sığdırdığını hesaplar.
 */
export function pickBestOrientation(
  itemW: number,
  itemH: number,
  gapX: number,
  gapY: number,
  paperW: number,
  paperH: number,
  margin: number,
): "portrait" | "landscape" {
  const availW = paperW - margin * 2;
  const availH = paperH - margin * 2;

  const fit = (iw: number, ih: number) => {
    if (iw <= 0 || ih <= 0) return 0;
    const cols = Math.max(0, Math.floor((availW + gapX) / (iw + gapX)));
    const rows = Math.max(0, Math.floor((availH + gapY) / (ih + gapY)));
    return cols * rows;
  };

  const portraitCount = fit(itemW, itemH);
  const landscapeCount = fit(itemH, itemW);

  return landscapeCount > portraitCount ? "landscape" : "portrait";
}
