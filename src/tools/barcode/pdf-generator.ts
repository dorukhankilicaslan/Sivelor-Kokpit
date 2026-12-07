// apps/panel/app/(dashboard)/barcode/pdf-generator.ts
import { jsPDF } from "jspdf";
import JsBarcode from "jsbarcode";
import "svg2pdf.js";
import { Specs, WorkMode, PDFFormat } from "./types";
import { JSBARCODE_FORMAT_MAP, ICON_PLACEHOLDER } from "./constants";

export const getSafeBarcodeData = (
  val: string,
  format: string,
): { safeVal: string; warning: string | null } => {
  const cleaned = val.trim();
  let safeVal = cleaned;
  let warningMsg = null;
  if (["EAN13", "ISBN13"].includes(format) && cleaned.length >= 12) {
    safeVal = cleaned.substring(0, 12);
    if (cleaned.length === 13) {
      let sum = 0;
      for (let i = 0; i < 12; i++)
        sum += parseInt(safeVal[i]!) * (i % 2 === 0 ? 1 : 3);
      const check = (10 - (sum % 10)) % 10;
      if (check.toString() !== cleaned[12]) {
        warningMsg = `13. hane (${cleaned[12]}) sistem tarafından (${check}) olarak düzeltildi.`;
      }
    }
  }
  return { safeVal, warning: warningMsg };
};

const getQRPos = (specs: Specs) => {
  let x = specs.qrPosX;
  let y = specs.qrPosY;
  const w = specs.qrSize;
  const h = specs.qrSize;
  const pw = specs.qrPageWidth;
  const ph = specs.qrPageHeight;

  if (["top-center", "center", "bottom-center"].includes(specs.qrAnchor))
    x += (pw - w) / 2;
  else if (
    ["top-right", "center-right", "bottom-right"].includes(specs.qrAnchor)
  )
    x += pw - w;

  if (["center-left", "center", "center-right"].includes(specs.qrAnchor))
    y += (ph - h) / 2;
  else if (
    ["bottom-left", "bottom-center", "bottom-right"].includes(specs.qrAnchor)
  )
    y += ph - h;

  return { x, y };
};

export const generateDocument = async (
  workMode: WorkMode,
  pdfFormat: PDFFormat,
  specs: Specs,
  isQR: boolean,
) => {
  const vals =
    workMode === "single"
      ? [specs.value]
      : specs.batchValues
          .split("\n")
          .map((v) => v.trim())
          .filter((v) => v);
  let doc: jsPDF | null = null;

  if (isQR) {
    const { default: QRCodeStyling } = await import("qr-code-styling");

    const pw = specs.qrPageWidth;
    const ph = specs.qrPageHeight;
    const sizeMm = specs.qrSize;
    const { x: cx, y: cy } = getQRPos(specs);

    for (let i = 0; i < vals.length; i++) {
      const qr = new QRCodeStyling({
        width: 1000, // Yüksek Çözünürlük ve keskinlik için
        height: 1000,
        type: "svg",
        data: vals[i],
        margin: 0,
        image: specs.reserveIconSpace ? ICON_PLACEHOLDER : "",
        imageOptions: {
          margin: specs.iconMargin,
          imageSize: specs.iconSize,
          hideBackgroundDots: true,
        },
        dotsOptions: { color: specs.qrColor, type: specs.qrDotType },
        cornersSquareOptions: {
          color: specs.qrColor,
          type: specs.qrCornerSquareType,
        },
        cornersDotOptions: {
          color: specs.qrColor,
          type: specs.qrCornerDotType,
        },
        backgroundOptions: {
          color:
            specs.qrBgColor === "transparent" ? "#ffffff00" : specs.qrBgColor,
        },
      });

      if (!doc)
        doc = new jsPDF({
          orientation: pw > ph ? "l" : "p",
          unit: "mm",
          format: [pw, ph],
        });
      else doc.addPage([pw, ph], pw > ph ? "l" : "p");

      // QR Kod Çizimi
      if (pdfFormat === "vector") {
        const blob = (await qr.getRawData("svg")) as any;
        if (!blob) continue;
        const svgText = await blob.text();
        const parser = new DOMParser();
        const svgDoc = parser.parseFromString(svgText, "image/svg+xml");
        const tempSvg = svgDoc.documentElement as unknown as SVGSVGElement;
        await doc.svg(tempSvg, { x: cx, y: cy, width: sizeMm, height: sizeMm });
      } else {
        const blob = await qr.getRawData("png");
        if (blob) {
          const url = URL.createObjectURL(blob as Blob);
          doc.addImage(url, "PNG", cx, cy, sizeMm, sizeMm);
          URL.revokeObjectURL(url);
        }
      }

      // Opsiyonel Text (Yazı) Çizimi
      if (specs.qrAddText) {
        const textStr =
          specs.qrTextType === "value" ? vals[i]! : specs.qrCustomText;
        doc.setFont(specs.qrTextFont);
        doc.setFontSize(specs.qrTextSize);
        doc.setTextColor(specs.qrTextColor);

        doc.text(textStr, specs.qrTextPosX, specs.qrTextPosY, {
          align: specs.qrTextAnchor,
        });
      }
    }
  } else {
    const engineFormat = JSBARCODE_FORMAT_MAP[specs.format];

    for (let i = 0; i < vals.length; i++) {
      const { safeVal } = getSafeBarcodeData(vals[i]!, specs.format);
      const tempSvg = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "svg",
      );

      JsBarcode(tempSvg, safeVal, {
        format: engineFormat,
        width: specs.width,
        height: specs.height,
        displayValue: specs.displayValue,
        fontSize: specs.fontSize,
        margin: 0,
        lineColor: specs.lineColor,
        textMargin: specs.textMargin,
        fontOptions: "bold",
      });

      const hiddenDiv = document.createElement("div");
      hiddenDiv.style.cssText =
        "position:absolute;top:-9999px;left:-9999px;visibility:hidden;";
      document.body.appendChild(hiddenDiv);
      hiddenDiv.appendChild(tempSvg);

      const rect = tempSvg.getBoundingClientRect();
      const wMm = rect.width * 0.264583;
      const hMm = rect.height * 0.264583;

      document.body.removeChild(hiddenDiv);

      if (!doc)
        doc = new jsPDF({
          orientation: wMm > hMm ? "l" : "p",
          unit: "mm",
          format: [wMm, hMm],
        });
      else doc.addPage([wMm, hMm], wMm > hMm ? "l" : "p");

      if (pdfFormat === "vector") {
        await doc.svg(tempSvg, { x: 0, y: 0, width: wMm, height: hMm });
      } else {
        const canvas = document.createElement("canvas");
        const scale = 4;
        canvas.width = rect.width * scale;
        canvas.height = rect.height * scale;
        const img = new Image();
        const svgStr = new XMLSerializer().serializeToString(tempSvg);
        await new Promise((res) => {
          img.onload = () => {
            canvas
              .getContext("2d")
              ?.drawImage(img, 0, 0, canvas.width, canvas.height);
            doc?.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, wMm, hMm);
            res(null);
          };
          img.src =
            "data:image/svg+xml;base64," +
            btoa(unescape(encodeURIComponent(svgStr)));
        });
      }
    }
  }

  doc?.save(`Sivelor_${specs.format}.pdf`);
};
