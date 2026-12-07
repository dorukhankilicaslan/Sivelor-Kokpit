export type WorkMode = "single" | "batch";
export type PDFFormat = "vector" | "raster";

export interface Specs {
  value: string;
  batchValues: string;
  format: string;
  // 1D Barkod Özel
  width: number;
  height: number;
  displayValue: boolean;
  fontSize: number;
  textMargin: number;
  lineColor: string;

  // QR Özel - Tasarım
  qrDotType:
    | "dots"
    | "rounded"
    | "classy"
    | "classy-rounded"
    | "square"
    | "extra-rounded";
  qrCornerSquareType: "dot" | "square" | "extra-rounded" | "rounded";
  qrCornerDotType: "dot" | "square";
  qrColor: string;
  qrBgColor: string;
  reserveIconSpace: boolean;
  iconSize: number;
  iconMargin: number;

  // QR Özel - Sayfa ve Yerleşim
  qrPageWidth: number;
  qrPageHeight: number;
  qrSize: number;
  qrAnchor:
    | "top-left"
    | "top-center"
    | "top-right"
    | "center-left"
    | "center"
    | "center-right"
    | "bottom-left"
    | "bottom-center"
    | "bottom-right";
  qrPosX: number;
  qrPosY: number;

  // QR Özel - Metin / Yazı
  qrAddText: boolean;
  qrTextType: "value" | "custom";
  qrCustomText: string;
  qrTextSize: number;
  qrTextFont: "helvetica" | "times" | "courier";
  qrTextColor: string;
  qrTextPosX: number;
  qrTextPosY: number;
  qrTextAnchor: "left" | "center" | "right";
}

export interface RowError {
  row: number;
  value: string;
  reason: string;
}
