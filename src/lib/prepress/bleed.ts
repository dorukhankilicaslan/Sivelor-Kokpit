// apps/panel/lib/prepress/bleed.ts
// PDF-lib kullanarak taşırma (bleed) aynalama motoru. Orijinali:
// workspace/_tools/imposition/_components/bleed-utils.ts (taşındı, mantık değişmedi).
import { PDFDocument } from "pdf-lib";
import { mm } from "./units";

/**
 * Seamless Mirrored Bleed — Kılcal Çizgisiz (Seam-free) Aynalama
 *
 * PDF-lib kullanarak PDF sayfasına bleed paylarını kusursuz aynalayarak ekler.
 * Sayfayı 9 parçaya böler ve taşırma alanlarına ters çevirerek yerleştirir.
 *
 * SEAM REMOVAL (Kılcal Çizgi Yok Etme):
 * PDF render motorları (Acrobat, pdfjs, Ghostscript vb.) klonlanan parçaları
 * orijinal merkez parçayla birleştirirken, piksel-altı yuvarlama hataları
 * nedeniyle beyaz kılcal çizgiler (seam/stitching artifacts) üretebilir.
 * Bunu yok etmek için aynalanan her parça orijinal merkeze doğru mikroskobik
 * bir miktar (SEAM_OVERLAP ≈ 0.2 pt) üst üste bindirilir (overlap/nudge).
 * Böylece kenarlar orijinal çalışmanın tam bittiği yerden değil, mikroskobik
 * olarak içinden başlar ve aradaki beyaz çizgiler tamamen yok olur.
 */

/** Kılcal çizgi yok etme için overlap miktarı (pt). 0.3 mm ≈ 0.85 pt —
 *  baskıda görünmez ama render artifact'lerini tamamen yok eder. */
const SEAM_OVERLAP = mm(0.3);

export async function createMirroredBleedPdf(
  originalPdfBytes: Uint8Array,
  bleedMm: number,
  offsetMm: number,
): Promise<Uint8Array> {
  const b = mm(bleedMm);
  const ov = SEAM_OVERLAP; // seam-removal overlap (pt)

  const srcDoc = await PDFDocument.load(originalPdfBytes);
  const srcPage = srcDoc.getPage(0);
  const srcBox = srcPage.getTrimBox() || srcPage.getMediaBox();

  const { x: sx, y: sy, width: bw, height: bh } = srcBox;

  // İçe taşma (inset): artwork tam boyutta çizilir ve değiştirilmez.
  // `ins` (kros payı/offset) bleed dilimlerinin artwork içine taştığı mesafedir
  // ve örnekleme çizgisidir — dış kenardaki beyaz paylar örneklenmez ve
  // üzerine bleed aynası yazılır. Sayfanın yarısını aşmasın diye sınırlanır.
  const ins = Math.min(
    Math.max(0, mm(offsetMm)),
    Math.max(0, bw / 2 - mm(0.5)),
    Math.max(0, bh / 2 - mm(0.5)),
  );
  const reach = b + ins + ov; // dilim uzanma mesafesi: dış sınır → inset çizgisi + ov

  // Hedef PDF boyutu (Orijinal + 2*Bleed)
  const targetW = bw + 2 * b;
  const targetH = bh + 2 * b;

  const bleedDoc = await PDFDocument.create();
  const bPage = bleedDoc.addPage([targetW, targetH]);

  // Yardımcı: Belirli bir alanı fiziksel olarak kesip gömer (pdf-lib destekli crop)
  const embed = async (
    left: number,
    bottom: number,
    right: number,
    top: number,
  ) => {
    return await bleedDoc.embedPage(srcPage, { left, bottom, right, top });
  };

  // 1. Orijinal Merkezi Gövde — artwork TAM BOYUTTA ve dokunulmadan çizilir.
  //    Tıraşlama yok; artefaktlı dış kenarlar sonradan bleed dilimleriyle örtülür.
  const eCenter = await embed(sx, sy, sx + bw, sy + bh);

  // 2. Kenarlar (Edges) - İçe çekme (ins) uygulanarak temiz alan alınır.
  //    Örnekleme mutlak kenardan değil inset çizgisinden (ins) başlar ve
  //    inset payını da kapsayacak şekilde (b + ins) genişliğinde alınır.
  const eLeft = await embed(sx + ins, sy, sx + ins + b + ins, sy + bh);
  const eRight = await embed(sx + bw - ins - b - ins, sy, sx + bw - ins, sy + bh);
  const eBottom = await embed(sx, sy + ins, sx + bw, sy + ins + b + ins);
  const eTop = await embed(sx, sy + bh - ins - b - ins, sx + bw, sy + bh - ins);

  // 3. Köşeler (Corners) — örnekleme köşede inset çizgisinin kesişiminden başlar
  const eBL = await embed(sx + ins, sy + ins, sx + ins + b + ins, sy + ins + b + ins);
  const eBR = await embed(
    sx + bw - ins - b - ins,
    sy + ins,
    sx + bw - ins,
    sy + ins + b + ins,
  );
  const eTL = await embed(
    sx + ins,
    sy + bh - ins - b - ins,
    sx + ins + b + ins,
    sy + bh - ins,
  );
  const eTR = await embed(
    sx + bw - ins - b - ins,
    sy + bh - ins - b - ins,
    sx + bw - ins,
    sy + bh - ins,
  );

  // -- ÇİZİM AŞAMASI (Merkez) — artwork değiştirilmeden tam boyutta --
  bPage.drawPage(eCenter, { x: b, y: b, width: bw, height: bh });

  // -- KENARLARI AYNALAYARAK ÇİZ (Seamless Mirrored Bleed) --
  // Her kenar dilimi dış bleed sınırından inset çizgisinin `ov` kadar içine kadar
  // uzanır (reach = b + ins + ov): trim içindeki ins'lik çerçeveyi de doldurur
  // ve kaynağın tıraşlanan dış çeperi tamamen üzerine yazılır.
  // Negatif genişlik/yükseklik ile flip uygulanır.
  //
  // pdf-lib drawPage koordinat sistemi: (x, y) çizimin anchor noktasıdır.
  // Negatif width → anchor'dan SOLA doğru çizer (anchor = sağ kenar).
  // Negatif height → anchor'dan AŞAĞI doğru çizer (anchor = üst kenar).
  //
  // Sol kenar: anchor x=b+ins+ov, sola reach uzar → [0, b+ins+ov] aralığını kaplar
  bPage.drawPage(eLeft,   { x: b + ins + ov, y: b,            width: -reach, height: bh });
  // Sağ kenar: anchor x=targetW, sola reach uzar → [b+bw-ins-ov, targetW] aralığını kaplar
  bPage.drawPage(eRight,  { x: targetW,      y: b,            width: -reach, height: bh });
  // Üst kenar: anchor y=targetH, aşağı reach uzar → [b+bh-ins-ov, targetH] aralığını kaplar
  bPage.drawPage(eTop,    { x: b,            y: targetH,      width: bw,     height: -reach });
  // Alt kenar: anchor y=b+ins+ov, aşağı reach uzar → [0, b+ins+ov] aralığını kaplar
  bPage.drawPage(eBottom, { x: b,            y: b + ins + ov, width: bw,     height: -reach });

  // -- KÖŞELERİ ÇİFT YÖNLÜ AYNALAYARAK ÇİZ (Seamless) --
  // Her köşe dilimi inset köşe noktasının ov kadar içine kadar uzanır.
  // Sol-Alt köşe: [0, b+ins+ov] × [0, b+ins+ov]
  bPage.drawPage(eBL, { x: b + ins + ov, y: b + ins + ov, width: -reach, height: -reach });
  // Sağ-Alt köşe: [b+bw-ins-ov, targetW] × [0, b+ins+ov]
  bPage.drawPage(eBR, { x: targetW,      y: b + ins + ov, width: -reach, height: -reach });
  // Sol-Üst köşe: [0, b+ins+ov] × [b+bh-ins-ov, targetH]
  bPage.drawPage(eTL, { x: b + ins + ov, y: targetH,      width: -reach, height: -reach });
  // Sağ-Üst köşe: [b+bw-ins-ov, targetW] × [b+bh-ins-ov, targetH]
  bPage.drawPage(eTR, { x: targetW,      y: targetH,      width: -reach, height: -reach });

  return await bleedDoc.save();
}
