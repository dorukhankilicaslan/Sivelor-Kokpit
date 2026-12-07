// apps\panel\lib\constants.ts
export type Channel = "c" | "m" | "y" | "k";
export type TemplateType =
  | "none"
  | "plotter"
  | "summa"
  | "auto-summa"
  | "summa+autosumma";

export interface CMYK {
  c: number;
  m: number;
  y: number;
  k: number;
}

export interface TemplateSpec {
  id: string;
  name: string;
  type: TemplateType;
  marginSide: number;
  marginTop: number;
  marginBottom: number;
}

export const MACHINE_LIMITS = {
  none: null,
  plotter: {
    markerRadius: 5.0,
    centerOffset: 10,
  },
  summa: {
    markerSize: 3,
    staticTop: 30,
  },
};

export const TEMPLATE_PRESETS: TemplateSpec[] = [
  {
    id: "none",
    name: "Şablonsuz (Ham)",
    type: "none",
    marginSide: 5,
    marginTop: 5,
    marginBottom: 5,
  },
  {
    id: "summa",
    name: "Summa (Klasik)",
    type: "summa",
    marginSide: 7,
    marginTop: 30,
    marginBottom: 15,
  },
  {
    id: "plotter",
    name: "Plotter (Daire Kros)",
    type: "plotter",
    marginSide: 15,
    marginTop: 15,
    marginBottom: 15,
  },
  {
    id: "auto-summa",
    name: "Auto-Summa (L Kros)",
    type: "auto-summa",
    marginSide: 8,
    marginTop: 30,
    marginBottom: 15,
  },
  {
    id: "summa+autosumma",
    name: "Summa + L Kros",
    type: "summa+autosumma",
    marginSide: 8,
    marginTop: 30,
    marginBottom: 15,
  },
];

export interface PaperSize {
  id: string;
  name: string;
  width: number;
  height: number;
  safeWidth?: number;
  safeHeight?: number;
}

export const PAPER_PRESETS: PaperSize[] = [
  { id: "330x487", name: "33x48.7 cm (Konika)", width: 330, height: 487 },
  { id: "350x500", name: "35x50 cm (Xerox)", width: 350, height: 500 },
  { id: "320x450", name: "32x45 cm (SRA3)", width: 320, height: 450 },
  { id: "700x1000", name: "70x100 cm (Tam Tabaka)", width: 700, height: 1000 },
  { id: "custom", name: "Manuel / Özel Ölçü", width: 350, height: 500 },
];

export const SUMMA_CONFIGS: Record<string, any> = {
  "350x500": {
    markerSize: 3,
    staticSide: 5,
    staticTop: 28.5,
    staticBottom: 14,
    barGap: 10,
    barHeight: 3,
  },
  "330x487": {
    markerSize: 3,
    staticSide: 5,
    staticTop: 32,
    staticBottom: 10,
    barGap: 10,
    barHeight: 3,
  },
  custom: {
    markerSize: 3,
    staticSide: 5,
    staticTop: 28.5,
    staticBottom: 14,
    barGap: 10,
    barHeight: 3,
  }, // 35x50 DEĞERLERİ KOPYALANDI
  default: {
    markerSize: 3,
    staticSide: 5,
    staticTop: 30,
    staticBottom: 15,
    barGap: 10,
    barHeight: 3,
  },
};

export const PLOTTER_CONFIGS: Record<string, any> = {
  "330x487": { top: 15, bottom: 15, left: 15, right: 15, diameter: 5 },
  "350x500": { top: 20, bottom: 20, left: 20, right: 20, diameter: 6 },
  custom: { top: 20, bottom: 20, left: 20, right: 20, diameter: 6 }, // 35x50 DEĞERLERİ KOPYALANDI
  default: { top: 10, bottom: 10, left: 10, right: 10, diameter: 5 },
};

export function cmykToRgbString(
  c: number,
  m: number,
  y: number,
  k: number,
): string {
  const r = 255 * (1 - c / 100) * (1 - k / 100);
  const g = 255 * (1 - m / 100) * (1 - k / 100);
  const b = 255 * (1 - y / 100) * (1 - k / 100);
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
}

export function getContrastColor(
  c: number,
  m: number,
  y: number,
  k: number,
): string {
  const toLinear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.04045
      ? value / 12.92
      : ((value + 0.055) / 1.055) ** 2.4;
  };
  const red = 255 * (1 - c / 100) * (1 - k / 100);
  const green = 255 * (1 - m / 100) * (1 - k / 100);
  const blue = 255 * (1 - y / 100) * (1 - k / 100);
  const luminance =
    0.2126 * toLinear(red) +
    0.7152 * toLinear(green) +
    0.0722 * toLinear(blue);
  return luminance > Math.sqrt(0.0525) - 0.05 ? "#000000" : "#ffffff";
}
