//apps\panel\app\(dashboard)\barcode\constants.ts
export const ICON_PLACEHOLDER = `data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='100' height='100' viewBox='0 0 100 100'%3E%3Crect width='92' height='92' x='4' y='4' rx='15' fill='%23ef4444' stroke='%23ffffff' stroke-width='6'/%3E%3Ctext x='50' y='55' font-family='Arial, sans-serif' font-size='22' font-weight='bold' fill='%23ffffff' text-anchor='middle' alignment-baseline='middle'%3EICON%3C/text%3E%3C/svg%3E`;

export const BARCODE_GROUPS = [
  {
    name: "Linear Codes (1D)",
    options: [
      {
        val: "CODE128",
        label: "Code-128",
        tip: "Harf, rakam ve sembollerin tümünü destekler.",
        example: "SIVELOR-128",
      },
      {
        val: "CODE39",
        label: "Code-39",
        tip: "Harf, rakam ve temel noktalama işaretlerini destekler.",
        example: "SIVELOR",
      },
      {
        val: "ITF14",
        label: "ITF-14 (Code 2 of 5)",
        tip: "Koli ve nakliye barkodudur. 14 rakam alır.",
        example: "12345678901231",
      },
      {
        val: "MSI",
        label: "MSI",
        tip: "Sadece rakamları destekler.",
        example: "12345678",
      },
      {
        val: "pharmacode",
        label: "Pharmacode",
        tip: "Sadece 3 ile 131070 arasındaki tam sayıları destekler.",
        example: "11984",
      },
    ],
  },
  {
    name: "EAN / UPC (Perakende)",
    options: [
      {
        val: "EAN13",
        label: "EAN-13",
        tip: "Global standart ürün barkodudur (13 Hane).",
        example: "8691234567891",
      },
      {
        val: "EAN8",
        label: "EAN-8",
        tip: "Küçük ambalajlı ürün barkodudur (8 Hane).",
        example: "12345670",
      },
      {
        val: "UPC",
        label: "UPC-A",
        tip: "Kuzey Amerika perakende standardıdır (12 Hane).",
        example: "123456789012",
      },
    ],
  },
  {
    name: "ISBN / Kitap & Yayın",
    options: [
      {
        val: "ISBN13",
        label: "ISBN 13",
        tip: "Uluslararası kitap tanımlama numarasıdır (EAN-13 tabanlı).",
        example: "9786051234567",
      },
    ],
  },
  {
    name: "2D Matrix Formatları",
    options: [
      {
        val: "QRCode",
        label: "QR Code",
        tip: "URL, vCard veya uzun metinleri destekler. Sınırsız karakter.",
        example: "https://sivelor.com",
      },
    ],
  },
];

export const JSBARCODE_FORMAT_MAP: Record<string, string> = {
  EAN13: "EAN13",
  EAN8: "EAN8",
  CODE128: "CODE128",
  CODE39: "CODE39",
  UPC: "UPC",
  ITF14: "ITF",
  ISBN13: "EAN13",
  MSI: "MSI",
  pharmacode: "pharmacode",
};

export const FORMAT_INFO: Record<string, { tip: string; example: string }> =
  BARCODE_GROUPS.reduce(
    (acc, group) => {
      group.options.forEach((opt) => {
        acc[opt.val] = { tip: opt.tip, example: opt.example };
      });
      return acc;
    },
    {} as Record<string, { tip: string; example: string }>,
  );
