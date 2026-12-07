// apps/panel/app/(dashboard)/workspace/_tools/diecut/_data/parametricTemplates.ts
//
// ─── PARAMETRİK BIÇAK İZİ KÜTÜPHANESİ ───────────────────────────────────────
// Bu dosyadaki şablonlar diecuttemplates.com mantığıyla tamamen parametriktir:
// hiçbir koordinat sabit değildir; tüm xForm/yForm ifadeleri kullanıcının
// girdiği mm ölçülerinden (w, h, d, f, g...) türetilir.
//
// Formül şeması `diecut_templates` Supabase tablosuyla birebir aynıdır —
// bir şablon hazır olduğunda JSON olarak Diecut Studio üzerinden veritabanına
// aktarılabilir. Aynı `code` değerine sahip statik DB satırları DiecutApp
// tarafında otomatik olarak bu parametrik sürümlerle ezilir.
//
// Formüllerde kullanılabilir yardımcılar (evaluateFormula scope'u):
//   min, max, abs, round, ceil, floor, sqrt, pow, Math.*

// ─── PAYLAŞILAN TİPLER ──────────────────────────────────────────────────────
export type TemplateParam = {
    id: string; label: string; default: number; min: number; max: number; step: number;
    name?: string; value?: number;
}

export type DiecutNode = { id: string; xForm: string; yForm: string; }
export type FoldDirection = 'inward' | 'outward';
export const MAX_FOLD_ANGLE_DEGREES = 180;
export const resolveFoldAngleRadians = (angle?: number) => {
    const degrees = angle !== undefined && Number.isFinite(angle)
        ? Math.min(MAX_FOLD_ANGLE_DEGREES, Math.max(0, Math.abs(angle)))
        : 90;
    return degrees * Math.PI / 180;
};
export type DiecutEdge = { id: string; sourceId: string; targetId: string; type: 'cut' | 'crease' | 'perforation'; foldOrder?: number; foldAngle?: number; foldDirection?: FoldDirection; }

// Manuel menteşe yönü ezişi: hingeId → sabit (parent) ve katlanan (child) yüz.
export type DiecutRigHingeOverride = {
    parentFaceId: string;
    childFaceId: string;
}

// 3D rig ayarı: formula JSON'una gömülür, DB migrasyonu gerekmez.
// Tanımsızsa/generic rig kapalıysa şablon koduna göre sabit rig kullanılır.
export type DiecutRigConfig = {
    version: 1;
    enabled: boolean;
    rootFaceId?: string;
    hingeOverrides?: Record<string, DiecutRigHingeOverride>;
}

export type DiecutTemplate = {
    id?: string;
    code: string;
    name: string;
    category: string;
    thumbnail: string;
    params: TemplateParam[];
    formula: { nodes: DiecutNode[]; edges: DiecutEdge[]; widthForm: string; heightForm: string; rig?: DiecutRigConfig; }
    // Artık kullanılmıyor — 3D rig desteği şablon kodu üzerinden
    // Diecut3DPreview.supportsDiecut3DTemplate ile belirlenir.
    preview3d?: 'rsc';
}

// Parametrik şablonu aynı `code`lu kalıcı DB satırıyla birleştirir: yerel
// geometri kaynak olmaya devam eder; DB satırının `id`'si, eşleşen edge'lerin
// foldOrder/foldAngle/foldDirection metaverisi ve kalıcı rig config'i korunur.
// Endpoint eşleştirmesi yapılmaz — yalnızca aynı edge id'sine sahip kayıtlar birleşir.
export const mergeParametricTemplateWithPersisted = (
    template: DiecutTemplate,
    persisted?: DiecutTemplate,
): DiecutTemplate => {
    if (!persisted) return template;
    const persistedEdgesById = new Map(persisted.formula.edges.map(edge => [edge.id, edge]));
    const edges = template.formula.edges.map(edge => {
        const persistedEdge = persistedEdgesById.get(edge.id);
        if (!persistedEdge) return edge;
        return {
            ...edge,
            ...(persistedEdge.foldOrder !== undefined ? { foldOrder: persistedEdge.foldOrder } : {}),
            ...(persistedEdge.foldAngle !== undefined ? { foldAngle: persistedEdge.foldAngle } : {}),
            ...(persistedEdge.foldDirection !== undefined ? { foldDirection: persistedEdge.foldDirection } : {}),
        };
    });
    return {
        ...persisted,
        ...template,
        id: persisted.id,
        formula: {
            ...template.formula,
            edges,
            rig: persisted.formula.rig ?? template.formula.rig,
        },
    };
};

// ═══════════════════════════════════════════════════════════════════════════
// ŞABLON 01 — FEFCO 0201 · AMERİKAN KUTU (RSC)
// ═══════════════════════════════════════════════════════════════════════════
//
// Parametreler:
//   w → Genişlik  (ön/arka panel genişliği)
//   h → Yükseklik (gövde yüksekliği)
//   d → Derinlik  (yan panel genişliği)
//   f → Kapak Flap boyu (üst/alt kapak uzunluğu)
//   g → Yapışma kanadı (glue flap) genişliği
//
// Türetilmiş ofsetler (formüllerin içinde inline kullanılır):
//   t  = min(f/4, 10)  → kapak ucu konik daralması (flap taper)
//   tb = min(g/2, 10)  → yapışma kanadı köşe eğimi
//
// ─── X EKSENİ ANKLARI ───────────────────────────────────────────────────────
//   x0 = 0           → yapışma kanadı sol kenarı
//   x1 = g           → 1. panel başlangıcı (D paneli)
//   x2 = g+d         → 2. panel (W paneli)
//   x3 = g+d+w       → 3. panel (D paneli)
//   x4 = g+2*d+w     → 4. panel (W paneli)
//   x5 = g+2*d+2*w   → sağ kenar = toplam bıçak genişliği
//
// ─── Y EKSENİ ANKLARI ───────────────────────────────────────────────────────
//   y0 = 0           → üst kapak uçları
//   y1 = f           → üst pilyaj çizgisi
//   y2 = f+h         → alt pilyaj çizgisi
//   y3 = 2*f+h       → alt kapak uçları
//
// Dış kontur tek parça kapalı kesim yoludur (n1→n2→…→n28→n1).
// Kapaklar yamuk (trapezoid) uçludur; panel aralarındaki yarıklar
// aynı pilyaj noktasından çıkan iki eğik kesimle oluşur.
// ═══════════════════════════════════════════════════════════════════════════

const FEFCO_0201_NODES: DiecutNode[] = [
    // Yapışma kanadı (sol uç, köşeleri eğimli)
    { id: 'n1',  xForm: '0',                        yForm: 'f+min(g/2,10)' },
    { id: 'n2',  xForm: 'g',                        yForm: 'f' },
    // Üst kapaklar — 1. panel (D)
    { id: 'n3',  xForm: 'g+min(f/4,10)',            yForm: '0' },
    { id: 'n4',  xForm: 'g+d-min(f/4,10)',          yForm: '0' },
    { id: 'n5',  xForm: 'g+d',                      yForm: 'f' },
    // Üst kapaklar — 2. panel (W)
    { id: 'n6',  xForm: 'g+d+min(f/4,10)',          yForm: '0' },
    { id: 'n7',  xForm: 'g+d+w-min(f/4,10)',        yForm: '0' },
    { id: 'n8',  xForm: 'g+d+w',                    yForm: 'f' },
    // Üst kapaklar — 3. panel (D)
    { id: 'n9',  xForm: 'g+d+w+min(f/4,10)',        yForm: '0' },
    { id: 'n10', xForm: 'g+2*d+w-min(f/4,10)',      yForm: '0' },
    { id: 'n11', xForm: 'g+2*d+w',                  yForm: 'f' },
    // Üst kapaklar — 4. panel (W)
    { id: 'n12', xForm: 'g+2*d+w+min(f/4,10)',      yForm: '0' },
    { id: 'n13', xForm: 'g+2*d+2*w-min(f/4,10)',    yForm: '0' },
    { id: 'n14', xForm: 'g+2*d+2*w',                yForm: 'f' },
    // Sağ gövde kenarı
    { id: 'n15', xForm: 'g+2*d+2*w',                yForm: 'f+h' },
    // Alt kapaklar — 4. panel (W)  [sağdan sola ilerler]
    { id: 'n16', xForm: 'g+2*d+2*w-min(f/4,10)',    yForm: '2*f+h' },
    { id: 'n17', xForm: 'g+2*d+w+min(f/4,10)',      yForm: '2*f+h' },
    { id: 'n18', xForm: 'g+2*d+w',                  yForm: 'f+h' },
    // Alt kapaklar — 3. panel (D)
    { id: 'n19', xForm: 'g+2*d+w-min(f/4,10)',      yForm: '2*f+h' },
    { id: 'n20', xForm: 'g+d+w+min(f/4,10)',        yForm: '2*f+h' },
    { id: 'n21', xForm: 'g+d+w',                    yForm: 'f+h' },
    // Alt kapaklar — 2. panel (W)
    { id: 'n22', xForm: 'g+d+w-min(f/4,10)',        yForm: '2*f+h' },
    { id: 'n23', xForm: 'g+d+min(f/4,10)',          yForm: '2*f+h' },
    { id: 'n24', xForm: 'g+d',                      yForm: 'f+h' },
    // Alt kapaklar — 1. panel (D)
    { id: 'n25', xForm: 'g+d-min(f/4,10)',          yForm: '2*f+h' },
    { id: 'n26', xForm: 'g+min(f/4,10)',            yForm: '2*f+h' },
    { id: 'n27', xForm: 'g',                        yForm: 'f+h' },
    // Yapışma kanadı sol alt köşesi
    { id: 'n28', xForm: '0',                        yForm: 'f+h-min(g/2,10)' },
];

const FEFCO_0201_EDGES: DiecutEdge[] = [
    // ─── DIŞ KONTUR (KESİM) — saat yönünde tek kapalı yol ──────────────────
    { id: 'c1',  sourceId: 'n1',  targetId: 'n2',  type: 'cut' },
    { id: 'c2',  sourceId: 'n2',  targetId: 'n3',  type: 'cut' },
    { id: 'c3',  sourceId: 'n3',  targetId: 'n4',  type: 'cut' },
    { id: 'c4',  sourceId: 'n4',  targetId: 'n5',  type: 'cut' },
    { id: 'c5',  sourceId: 'n5',  targetId: 'n6',  type: 'cut' },
    { id: 'c6',  sourceId: 'n6',  targetId: 'n7',  type: 'cut' },
    { id: 'c7',  sourceId: 'n7',  targetId: 'n8',  type: 'cut' },
    { id: 'c8',  sourceId: 'n8',  targetId: 'n9',  type: 'cut' },
    { id: 'c9',  sourceId: 'n9',  targetId: 'n10', type: 'cut' },
    { id: 'c10', sourceId: 'n10', targetId: 'n11', type: 'cut' },
    { id: 'c11', sourceId: 'n11', targetId: 'n12', type: 'cut' },
    { id: 'c12', sourceId: 'n12', targetId: 'n13', type: 'cut' },
    { id: 'c13', sourceId: 'n13', targetId: 'n14', type: 'cut' },
    { id: 'c14', sourceId: 'n14', targetId: 'n15', type: 'cut' },
    { id: 'c15', sourceId: 'n15', targetId: 'n16', type: 'cut' },
    { id: 'c16', sourceId: 'n16', targetId: 'n17', type: 'cut' },
    { id: 'c17', sourceId: 'n17', targetId: 'n18', type: 'cut' },
    { id: 'c18', sourceId: 'n18', targetId: 'n19', type: 'cut' },
    { id: 'c19', sourceId: 'n19', targetId: 'n20', type: 'cut' },
    { id: 'c20', sourceId: 'n20', targetId: 'n21', type: 'cut' },
    { id: 'c21', sourceId: 'n21', targetId: 'n22', type: 'cut' },
    { id: 'c22', sourceId: 'n22', targetId: 'n23', type: 'cut' },
    { id: 'c23', sourceId: 'n23', targetId: 'n24', type: 'cut' },
    { id: 'c24', sourceId: 'n24', targetId: 'n25', type: 'cut' },
    { id: 'c25', sourceId: 'n25', targetId: 'n26', type: 'cut' },
    { id: 'c26', sourceId: 'n26', targetId: 'n27', type: 'cut' },
    { id: 'c27', sourceId: 'n27', targetId: 'n28', type: 'cut' },
    { id: 'c28', sourceId: 'n28', targetId: 'n1',  type: 'cut' },

    // ─── PİLYAJ / KIRIM ÇİZGİLERİ (CREASE) ─────────────────────────────────
    { id: 'p1', sourceId: 'n2',  targetId: 'n14', type: 'crease' }, // üst gövde pilyajı
    { id: 'p2', sourceId: 'n27', targetId: 'n15', type: 'crease' }, // alt gövde pilyajı
    { id: 'p3', sourceId: 'n2',  targetId: 'n27', type: 'crease' }, // yapışma kanadı katlama
    { id: 'p4', sourceId: 'n5',  targetId: 'n24', type: 'crease' }, // panel ayrımı 1
    { id: 'p5', sourceId: 'n8',  targetId: 'n21', type: 'crease' }, // panel ayrımı 2
    { id: 'p6', sourceId: 'n11', targetId: 'n18', type: 'crease' }, // panel ayrımı 3
];

export const FEFCO_0201: DiecutTemplate = {
    code: 'FEFCO-0201',
    name: 'Amerikan Kutu (RSC)',
    category: 'Oluklu Kutular',
    thumbnail: '📦',
    preview3d: 'rsc',
    params: [
        { id: 'w', label: 'Genişlik (W)',        default: 300, min: 50,  max: 1200, step: 1 },
        { id: 'h', label: 'Yükseklik (H)',       default: 200, min: 40,  max: 1200, step: 1 },
        { id: 'd', label: 'Derinlik (D)',        default: 200, min: 40,  max: 1200, step: 1 },
        { id: 'f', label: 'Kapak Flap (F)',      default: 100, min: 15,  max: 600,  step: 1 },
        { id: 'g', label: 'Yapışma Kanadı (G)',  default: 35,  min: 15,  max: 100,  step: 1 },
    ],
    formula: {
        nodes: FEFCO_0201_NODES,
        edges: FEFCO_0201_EDGES,
        widthForm: 'g+2*d+2*w',
        heightForm: '2*f+h',
    },
};

// ═══════════════════════════════════════════════════════════════════════════
// ŞABLON 02 — FEFCO 0401 · KAPAKLI TEPSİ (COVERED TRAY)
// ═══════════════════════════════════════════════════════════════════════════
//
// Parametreler:
//   w → Taban genişliği (W)
//   h → Taban derinliği (H)
//   d → Duvar yüksekliği (D)
//
// Yerleşim (Diecut3DPreview'deki Rig0401 atlas düzeniyle birebir):
//   Merkez taban w×h; dört kenarında d yüksekliğinde duvarlar; üst ve alt
//   duvarda w×w dış kapaklar. Toplam atlas: (w+2d) × (2w+2d+h).
//
// ─── X EKSENİ ANKLARI ───────────────────────────────────────────────────────
//   x0 = 0        → sol duvar dış kenarı
//   x1 = d        → taban/üst-alt duvar sol kenarı
//   x2 = d+w      → taban sağ kenarı
//   x3 = 2*d+w    → sağ duvar dış kenarı = toplam bıçak genişliği
//
// ─── Y EKSENİ ANKLARI ───────────────────────────────────────────────────────
//   y0 = 0            → üst kapak ucu
//   y1 = w            → üst kapak pilyajı (c1–c2)
//   y2 = w+d          → üst duvar/tabanı pilyajı (n1–n2)
//   y3 = w+d+h        → taban/alt duvar pilyajı (n3–n4)
//   y4 = w+2*d+h      → alt kapak pilyajı (c3–c4)
//   y5 = 2*w+2*d+h    → alt kapak ucu
//
// Düğüm/edge id'leri Diecut3DPreview FOLD_PART_DEFINITIONS ile eşleşir:
// pilyajlar cr1–cr6, taban köşeleri n1–n4, kapak menteşe köşeleri c1–c4.
// ═══════════════════════════════════════════════════════════════════════════

const FEFCO_0401_NODES: DiecutNode[] = [
    // Üst kapak
    { id: 'k1', xForm: 'd',         yForm: '0' },
    { id: 'k2', xForm: 'd+w',       yForm: '0' },
    // Üst kapak ↔ üst duvar menteşe köşeleri
    { id: 'c1', xForm: 'd',         yForm: 'w' },
    { id: 'c2', xForm: 'd+w',       yForm: 'w' },
    // Taban köşeleri
    { id: 'n1', xForm: 'd',         yForm: 'w+d' },
    { id: 'n2', xForm: 'd+w',       yForm: 'w+d' },
    { id: 'n3', xForm: 'd',         yForm: 'w+d+h' },
    { id: 'n4', xForm: 'd+w',       yForm: 'w+d+h' },
    // Yan duvar dış kenarları
    { id: 'r1', xForm: '2*d+w',     yForm: 'w+d' },
    { id: 'r2', xForm: '2*d+w',     yForm: 'w+d+h' },
    { id: 'l1', xForm: '0',         yForm: 'w+d' },
    { id: 'l2', xForm: '0',         yForm: 'w+d+h' },
    // Alt kapak menteşe köşeleri + uçları
    { id: 'c3', xForm: 'd',         yForm: 'w+2*d+h' },
    { id: 'c4', xForm: 'd+w',       yForm: 'w+2*d+h' },
    { id: 'k3', xForm: 'd',         yForm: '2*w+2*d+h' },
    { id: 'k4', xForm: 'd+w',       yForm: '2*w+2*d+h' },
];

const FEFCO_0401_EDGES: DiecutEdge[] = [
    // ─── DIŞ KONTUR (KESİM) — saat yönünde tek kapalı yol ──────────────────
    { id: 'c01', sourceId: 'k1', targetId: 'k2', type: 'cut' },
    { id: 'c02', sourceId: 'k2', targetId: 'c2', type: 'cut' },
    { id: 'c03', sourceId: 'c2', targetId: 'n2', type: 'cut' },
    { id: 'c04', sourceId: 'n2', targetId: 'r1', type: 'cut' },
    { id: 'c05', sourceId: 'r1', targetId: 'r2', type: 'cut' },
    { id: 'c06', sourceId: 'r2', targetId: 'n4', type: 'cut' },
    { id: 'c07', sourceId: 'n4', targetId: 'c4', type: 'cut' },
    { id: 'c08', sourceId: 'c4', targetId: 'k4', type: 'cut' },
    { id: 'c09', sourceId: 'k4', targetId: 'k3', type: 'cut' },
    { id: 'c10', sourceId: 'k3', targetId: 'c3', type: 'cut' },
    { id: 'c11', sourceId: 'c3', targetId: 'n3', type: 'cut' },
    { id: 'c12', sourceId: 'n3', targetId: 'l2', type: 'cut' },
    { id: 'c13', sourceId: 'l2', targetId: 'l1', type: 'cut' },
    { id: 'c14', sourceId: 'l1', targetId: 'n1', type: 'cut' },
    { id: 'c15', sourceId: 'n1', targetId: 'c1', type: 'cut' },
    { id: 'c16', sourceId: 'c1', targetId: 'k1', type: 'cut' },

    // ─── PİLYAJ / KIRIM ÇİZGİLERİ (CREASE) ─────────────────────────────────
    // Sıralar Rig0401'deki varsayılan fazlarla aynıdır (kapaklar 1, yan
    // duvarlar 2, üst/alt duvarlar 3) — generic rig'e düşülürse de korunur.
    { id: 'cr1', sourceId: 'n1', targetId: 'n2', type: 'crease', foldOrder: 3 }, // taban ↔ üst duvar
    { id: 'cr2', sourceId: 'n3', targetId: 'n4', type: 'crease', foldOrder: 3 }, // taban ↔ alt duvar
    { id: 'cr3', sourceId: 'n1', targetId: 'n3', type: 'crease', foldOrder: 2 }, // taban ↔ sol duvar
    { id: 'cr4', sourceId: 'n2', targetId: 'n4', type: 'crease', foldOrder: 2 }, // taban ↔ sağ duvar
    { id: 'cr5', sourceId: 'c1', targetId: 'c2', type: 'crease', foldOrder: 1 }, // üst duvar ↔ üst kapak
    { id: 'cr6', sourceId: 'c3', targetId: 'c4', type: 'crease', foldOrder: 1 }, // alt duvar ↔ alt kapak
];

export const FEFCO_0401: DiecutTemplate = {
    code: 'FEFCO-0401',
    name: 'Kapaklı Tepsi (Covered Tray)',
    category: 'Oluklu Kutular',
    thumbnail: '🗃️',
    params: [
        { id: 'w', label: 'Taban Genişliği (W)',   default: 300, min: 50, max: 1200, step: 1 },
        { id: 'h', label: 'Taban Derinliği (H)',   default: 200, min: 50, max: 1200, step: 1 },
        { id: 'd', label: 'Duvar Yüksekliği (D)',  default: 60,  min: 10, max: 400,  step: 1 },
    ],
    formula: {
        nodes: FEFCO_0401_NODES,
        edges: FEFCO_0401_EDGES,
        widthForm: 'w+2*d',
        heightForm: '2*w+2*d+h',
    },
};

// ═══════════════════════════════════════════════════════════════════════════
// ŞABLON 03 — STE · DÜZ TIRNAKLI KARTON KUTU (STRAIGHT TUCK END)
// ═══════════════════════════════════════════════════════════════════════════
//
// Parametreler:
//   w → Genişlik  (ön/arka panel genişliği)
//   h → Yükseklik (gövde yüksekliği)
//   d → Derinlik  (yan panel genişliği)
//   f → Tırnak boyu (tuck tongue uzunluğu)
//   g → Yapışma kanadı (glue flap) genişliği
//
// Türetilmiş ofsetler (formüllerin içinde inline kullanılır):
//   hd = w/2-min(4,w/40)  → toz kapağı boyu (karşılıklı kapaklar ortada buluşur)
//   dc = min(d/6,5)       → toz kapağı yan daralması
//   lc = min(2,w/30)      → tırnak yan toleransı (kapak omuzu)
//   tq = min(w/6,15)      → tırnak konik daralması
//   tc = min(f/3,6)       → tırnak ucu pahı
//   tb = min(g/2,10)      → yapışma kanadı köşe eğimi
//   R  = max(f+d, hd)     → gövde üst pilyajının üstündeki erişim (Y1)
//
// ─── X EKSENİ ANKLARI ───────────────────────────────────────────────────────
//   x1 = g           → 1. panel (D) / yapışma kanadı sınırı
//   x2 = g+d         → 2. panel (W — ön, üstü/altı açık)
//   x3 = g+d+w       → 3. panel (D)
//   x4 = g+2*d+w     → 4. panel (W — arka, kapak+tırnak taşır)
//   x5 = g+2*d+2*w   → sağ kenar
//
// ─── Y EKSENİ ANKLARI ───────────────────────────────────────────────────────
//   R-d-f → üst tırnak ucu (R = f+d ise 0)
//   R-d   → kapak↔tırnak pilyajı
//   R     → gövde üst pilyajı (Y1)
//   R+h   → gövde alt pilyajı (Y2)
//   R+h+d → alt kapak↔tırnak pilyajı
//   R+h+d+f → alt tırnak ucu
//
// STE kuralı: üst VE alt kapak+tırnak aynı (arka) panelde; ön panelin
// kenarları tırnağın girdiği düz kesimdir. Yan panellerde toz kapakları.
// Kod-tanımlı rig yok — Diecut3DPreview generic graph rig'i kullanır;
// pilyaj edge'lerindeki foldOrder/foldAngle katlama sırasını belirler.
// ═══════════════════════════════════════════════════════════════════════════

const STE_TUCK_NODES: DiecutNode[] = [
    // Yapışma kanadı üst eğimi + 1. panel (D) üst köşesi
    { id: 'n1',  xForm: '0',                                                                  yForm: 'max(f+d,w/2-min(4,w/40))+min(g/2,10)' },
    { id: 'n2',  xForm: 'g',                                                                  yForm: 'max(f+d,w/2-min(4,w/40))' },
    // Üst toz kapağı — 1. panel (D)
    { id: 'n3',  xForm: 'g+min(d/6,5)',                                                       yForm: 'max(f+d,w/2-min(4,w/40))-w/2+min(4,w/40)' },
    { id: 'n4',  xForm: 'g+d-min(d/6,5)',                                                     yForm: 'max(f+d,w/2-min(4,w/40))-w/2+min(4,w/40)' },
    { id: 'n5',  xForm: 'g+d',                                                                yForm: 'max(f+d,w/2-min(4,w/40))' },
    // 2. panel (W) üst kenarı — düz kesim (tırnak girişi)
    { id: 'n6',  xForm: 'g+d+w',                                                              yForm: 'max(f+d,w/2-min(4,w/40))' },
    // Üst toz kapağı — 3. panel (D)
    { id: 'n7',  xForm: 'g+d+w+min(d/6,5)',                                                   yForm: 'max(f+d,w/2-min(4,w/40))-w/2+min(4,w/40)' },
    { id: 'n8',  xForm: 'g+2*d+w-min(d/6,5)',                                                 yForm: 'max(f+d,w/2-min(4,w/40))-w/2+min(4,w/40)' },
    { id: 'n9',  xForm: 'g+2*d+w',                                                            yForm: 'max(f+d,w/2-min(4,w/40))' },
    // Üst kapak + tırnak — 4. panel (W)
    { id: 'n10', xForm: 'g+2*d+w',                                                            yForm: 'max(f+d,w/2-min(4,w/40))-d' },
    { id: 'n11', xForm: 'g+2*d+w+min(2,w/30)',                                                yForm: 'max(f+d,w/2-min(4,w/40))-d' },
    { id: 'n12', xForm: 'g+2*d+w+min(2,w/30)+min(w/6,15)',                                    yForm: 'max(f+d,w/2-min(4,w/40))-d-f+min(f/3,6)' },
    { id: 'n13', xForm: 'g+2*d+w+min(2,w/30)+min(w/6,15)+min(f/3,6)',                         yForm: 'max(f+d,w/2-min(4,w/40))-d-f' },
    { id: 'n14', xForm: 'g+2*d+2*w-min(2,w/30)-min(w/6,15)-min(f/3,6)',                       yForm: 'max(f+d,w/2-min(4,w/40))-d-f' },
    { id: 'n15', xForm: 'g+2*d+2*w-min(2,w/30)-min(w/6,15)',                                  yForm: 'max(f+d,w/2-min(4,w/40))-d-f+min(f/3,6)' },
    { id: 'n16', xForm: 'g+2*d+2*w-min(2,w/30)',                                              yForm: 'max(f+d,w/2-min(4,w/40))-d' },
    { id: 'n17', xForm: 'g+2*d+2*w',                                                          yForm: 'max(f+d,w/2-min(4,w/40))-d' },
    // Sağ gövde kenarı (n36 pilyaj ucu — kontur üzerinde değil)
    { id: 'n18', xForm: 'g+2*d+2*w',                                                          yForm: 'max(f+d,w/2-min(4,w/40))+h' },
    // Alt kapak + tırnak — 4. panel (W) [üstün aynası]
    { id: 'n19', xForm: 'g+2*d+2*w',                                                          yForm: 'max(f+d,w/2-min(4,w/40))+h+d' },
    { id: 'n20', xForm: 'g+2*d+2*w-min(2,w/30)',                                              yForm: 'max(f+d,w/2-min(4,w/40))+h+d' },
    { id: 'n21', xForm: 'g+2*d+2*w-min(2,w/30)-min(w/6,15)',                                  yForm: 'max(f+d,w/2-min(4,w/40))+h+d+f-min(f/3,6)' },
    { id: 'n22', xForm: 'g+2*d+2*w-min(2,w/30)-min(w/6,15)-min(f/3,6)',                       yForm: 'max(f+d,w/2-min(4,w/40))+h+d+f' },
    { id: 'n23', xForm: 'g+2*d+w+min(2,w/30)+min(w/6,15)+min(f/3,6)',                         yForm: 'max(f+d,w/2-min(4,w/40))+h+d+f' },
    { id: 'n24', xForm: 'g+2*d+w+min(2,w/30)+min(w/6,15)',                                    yForm: 'max(f+d,w/2-min(4,w/40))+h+d+f-min(f/3,6)' },
    { id: 'n25', xForm: 'g+2*d+w+min(2,w/30)',                                                yForm: 'max(f+d,w/2-min(4,w/40))+h+d' },
    { id: 'n26', xForm: 'g+2*d+w',                                                            yForm: 'max(f+d,w/2-min(4,w/40))+h+d' },
    { id: 'n27', xForm: 'g+2*d+w',                                                            yForm: 'max(f+d,w/2-min(4,w/40))+h' },
    // Alt toz kapağı — 3. panel (D)  [sağdan sola]
    { id: 'n28', xForm: 'g+2*d+w-min(d/6,5)',                                                 yForm: 'max(f+d,w/2-min(4,w/40))+h+w/2-min(4,w/40)' },
    { id: 'n29', xForm: 'g+d+w+min(d/6,5)',                                                   yForm: 'max(f+d,w/2-min(4,w/40))+h+w/2-min(4,w/40)' },
    // 2. panel (W) alt kenarı — düz kesim
    { id: 'n30', xForm: 'g+d+w',                                                              yForm: 'max(f+d,w/2-min(4,w/40))+h' },
    { id: 'n31', xForm: 'g+d',                                                                yForm: 'max(f+d,w/2-min(4,w/40))+h' },
    // Alt toz kapağı — 1. panel (D)
    { id: 'n32', xForm: 'g+d-min(d/6,5)',                                                     yForm: 'max(f+d,w/2-min(4,w/40))+h+w/2-min(4,w/40)' },
    { id: 'n33', xForm: 'g+min(d/6,5)',                                                       yForm: 'max(f+d,w/2-min(4,w/40))+h+w/2-min(4,w/40)' },
    { id: 'n34', xForm: 'g',                                                                  yForm: 'max(f+d,w/2-min(4,w/40))+h' },
    // Yapışma kanadı sol alt köşesi
    { id: 'n35', xForm: '0',                                                                  yForm: 'max(f+d,w/2-min(4,w/40))+h-min(g/2,10)' },
    // Sağ üst gövde köşesi — üst kapak pilyajının sağ ucu (kontur dışı)
    { id: 'n36', xForm: 'g+2*d+2*w',                                                          yForm: 'max(f+d,w/2-min(4,w/40))' },
];

const STE_TUCK_EDGES: DiecutEdge[] = [
    // ─── DIŞ KONTUR (KESİM) — saat yönünde tek kapalı yol ──────────────────
    { id: 'c01', sourceId: 'n1',  targetId: 'n2',  type: 'cut' },
    { id: 'c02', sourceId: 'n2',  targetId: 'n3',  type: 'cut' },
    { id: 'c03', sourceId: 'n3',  targetId: 'n4',  type: 'cut' },
    { id: 'c04', sourceId: 'n4',  targetId: 'n5',  type: 'cut' },
    { id: 'c05', sourceId: 'n5',  targetId: 'n6',  type: 'cut' },
    { id: 'c06', sourceId: 'n6',  targetId: 'n7',  type: 'cut' },
    { id: 'c07', sourceId: 'n7',  targetId: 'n8',  type: 'cut' },
    { id: 'c08', sourceId: 'n8',  targetId: 'n9',  type: 'cut' },
    { id: 'c09', sourceId: 'n9',  targetId: 'n10', type: 'cut' },
    { id: 'c10', sourceId: 'n10', targetId: 'n11', type: 'cut' },
    { id: 'c11', sourceId: 'n11', targetId: 'n12', type: 'cut' },
    { id: 'c12', sourceId: 'n12', targetId: 'n13', type: 'cut' },
    { id: 'c13', sourceId: 'n13', targetId: 'n14', type: 'cut' },
    { id: 'c14', sourceId: 'n14', targetId: 'n15', type: 'cut' },
    { id: 'c15', sourceId: 'n15', targetId: 'n16', type: 'cut' },
    { id: 'c16', sourceId: 'n16', targetId: 'n17', type: 'cut' },
    { id: 'c17', sourceId: 'n17', targetId: 'n18', type: 'cut' },
    { id: 'c18', sourceId: 'n18', targetId: 'n19', type: 'cut' },
    { id: 'c19', sourceId: 'n19', targetId: 'n20', type: 'cut' },
    { id: 'c20', sourceId: 'n20', targetId: 'n21', type: 'cut' },
    { id: 'c21', sourceId: 'n21', targetId: 'n22', type: 'cut' },
    { id: 'c22', sourceId: 'n22', targetId: 'n23', type: 'cut' },
    { id: 'c23', sourceId: 'n23', targetId: 'n24', type: 'cut' },
    { id: 'c24', sourceId: 'n24', targetId: 'n25', type: 'cut' },
    { id: 'c25', sourceId: 'n25', targetId: 'n26', type: 'cut' },
    { id: 'c26', sourceId: 'n26', targetId: 'n27', type: 'cut' },
    { id: 'c27', sourceId: 'n27', targetId: 'n28', type: 'cut' },
    { id: 'c28', sourceId: 'n28', targetId: 'n29', type: 'cut' },
    { id: 'c29', sourceId: 'n29', targetId: 'n30', type: 'cut' },
    { id: 'c30', sourceId: 'n30', targetId: 'n31', type: 'cut' },
    { id: 'c31', sourceId: 'n31', targetId: 'n32', type: 'cut' },
    { id: 'c32', sourceId: 'n32', targetId: 'n33', type: 'cut' },
    { id: 'c33', sourceId: 'n33', targetId: 'n34', type: 'cut' },
    { id: 'c34', sourceId: 'n34', targetId: 'n35', type: 'cut' },
    { id: 'c35', sourceId: 'n35', targetId: 'n1',  type: 'cut' },

    // ─── PİLYAJ / KIRIM ÇİZGİLERİ (CREASE) ─────────────────────────────────
    // Gövde sarması sıra 1; toz kapakları + kapaklar sıra 2; tırnaklar +
    // yapışma kanadı sıra 3. Tırnaklar 100° ile kapağa göre hafif içeri
    // aşırı-katlanır ki uç kutunun içine otursun.
    { id: 'v1', sourceId: 'n2',  targetId: 'n34', type: 'crease', foldOrder: 3 },              // yapışma kanadı
    { id: 'v2', sourceId: 'n5',  targetId: 'n31', type: 'crease', foldOrder: 1 },              // panel ayrımı 1
    { id: 'v3', sourceId: 'n6',  targetId: 'n30', type: 'crease', foldOrder: 1 },              // panel ayrımı 2
    { id: 'v4', sourceId: 'n9',  targetId: 'n27', type: 'crease', foldOrder: 1 },              // panel ayrımı 3
    { id: 'p1', sourceId: 'n2',  targetId: 'n5',  type: 'crease', foldOrder: 2 },              // üst toz kapağı 1
    { id: 'p2', sourceId: 'n6',  targetId: 'n9',  type: 'crease', foldOrder: 2 },              // üst toz kapağı 2
    { id: 'p3', sourceId: 'n9',  targetId: 'n36', type: 'crease', foldOrder: 2 },              // üst kapak
    { id: 'p4', sourceId: 'n34', targetId: 'n31', type: 'crease', foldOrder: 2 },              // alt toz kapağı 1
    { id: 'p5', sourceId: 'n30', targetId: 'n27', type: 'crease', foldOrder: 2 },              // alt toz kapağı 2
    { id: 'p6', sourceId: 'n27', targetId: 'n18', type: 'crease', foldOrder: 2 },              // alt kapak
    { id: 't1', sourceId: 'n11', targetId: 'n16', type: 'crease', foldOrder: 3, foldAngle: 100 }, // üst tırnak
    { id: 't2', sourceId: 'n25', targetId: 'n20', type: 'crease', foldOrder: 3, foldAngle: 100 }, // alt tırnak
];

export const STE_TUCK: DiecutTemplate = {
    code: 'STE-TUCK',
    name: 'Düz Tırnaklı Kutu (Straight Tuck End)',
    category: 'Karton Kutular',
    thumbnail: '🎁',
    params: [
        { id: 'w', label: 'Genişlik (W)',           default: 120, min: 20, max: 600, step: 1 },
        { id: 'h', label: 'Yükseklik (H)',          default: 160, min: 20, max: 800, step: 1 },
        { id: 'd', label: 'Derinlik (D)',           default: 60,  min: 10, max: 400, step: 1 },
        { id: 'f', label: 'Tırnak Boyu (F)',        default: 18,  min: 8,  max: 80,  step: 1 },
        { id: 'g', label: 'Yapışma Kanadı (G)',     default: 12,  min: 5,  max: 60,  step: 1 },
    ],
    formula: {
        nodes: STE_TUCK_NODES,
        edges: STE_TUCK_EDGES,
        widthForm: 'g+2*d+2*w',
        heightForm: '2*max(f+d,w/2-min(4,w/40))+h',
    },
};

// ═══════════════════════════════════════════════════════════════════════════
// ŞABLON 04 — FEFCO 0427 · KARGO KUTUSU / MAİLER (ROLL-END TUCK FRONT)
// ═══════════════════════════════════════════════════════════════════════════
//
// Parametreler:
//   w → Genişlik  (taban/ön-arka duvar genişliği)
//   d → Derinlik  (taban derinliği / kapak boyu)
//   h → Duvar yüksekliği (yan duvar + kulak boyu tabanı)
//   f → Tırnak boyu (ön tuck flap uzunluğu)
//
// Türetilmiş ofsetler (formüllerin içinde inline kullanılır):
//   eh = h-min(4,h/10)    → kulak (ear) boyu — duvar içine sarılır
//   ei = min(h/4,12)      → kulak yan konik daralması
//   hf = h-min(3,h/8)     → kapak yan flap inişi
//   sc = min(6,h/5)       → yan flap köşe pahı
//   li = min(3,w/30)      → tırnak yan toleransı
//   tq = min(w/5,20)      → tırnak konik daralması
//   tc = min(f/3,8)       → tırnak ucu pahı
//
// ─── X EKSENİ ANKLARI ───────────────────────────────────────────────────────
//   x0 = 0         → sol duvar dış kenarı
//   x1 = h         → taban sol kenarı (sol duvar pilyajı)
//   x2 = h+w       → taban sağ kenarı (sağ duvar pilyajı)
//   x3 = 2*h+w     → sağ duvar dış kenarı = toplam bıçak genişliği
//
// ─── Y EKSENİ ANKLARI ───────────────────────────────────────────────────────
//   y0 = 0            → tırnak ucu
//   y1 = f            → kapak↔tırnak pilyajı
//   y2 = f+d          → arka duvar↔kapak pilyajı
//   y3 = f+d+h        → taban↔arka duvar pilyajı
//   y4 = f+2*d+h      → taban↔ön duvar pilyajı
//   y5 = f+2*d+2*h    → ön duvar dış kenarı (tırnak girişi)
//
// Yan duvarların uçlarındaki yamuk kulaklar (ears) katlandığında ön/arka
// duvarların içine sarılır; kapağın yan flap'leri yan duvarların içine iner.
// Kod-tanımlı rig yok — generic graph rig kullanılır; formula.rig kök yüzü
// tabana sabitler (yoksa eşit alanlı kapak kök seçilebilirdi).
// ═══════════════════════════════════════════════════════════════════════════

const FEFCO_0427_NODES: DiecutNode[] = [
    // Ön tırnak (kapak ucunda, konik + pahlı)
    { id: 'n1',  xForm: 'h+min(3,w/30)+min(w/5,20)+min(f/3,8)',   yForm: '0' },
    { id: 'n2',  xForm: 'h+w-min(3,w/30)-min(w/5,20)-min(f/3,8)', yForm: '0' },
    { id: 'n3',  xForm: 'h+w-min(3,w/30)-min(w/5,20)',            yForm: 'min(f/3,8)' },
    { id: 'n4',  xForm: 'h+w-min(3,w/30)',                        yForm: 'f' },
    // Kapak üst kenarı + sağ yan flap
    { id: 'n5',  xForm: 'h+w',                                    yForm: 'f' },
    { id: 'n6',  xForm: '2*h+w-min(3,h/8)-min(6,h/5)',            yForm: 'f' },
    { id: 'n7',  xForm: '2*h+w-min(3,h/8)',                       yForm: 'f+min(6,h/5)' },
    { id: 'n8',  xForm: '2*h+w-min(3,h/8)',                       yForm: 'f+d' },
    // Arka duvar sağ kenarı + arka-sağ kulak
    { id: 'n9',  xForm: 'h+w',                                    yForm: 'f+d' },
    { id: 'n10', xForm: 'h+w',                                    yForm: 'f+d+h' },
    { id: 'n11', xForm: 'h+w+min(h/4,12)',                        yForm: 'f+d+min(4,h/10)' },
    { id: 'n12', xForm: '2*h+w',                                  yForm: 'f+d+min(4,h/10)' },
    { id: 'n13', xForm: '2*h+w',                                  yForm: 'f+d+h' },
    // Sağ duvar + ön-sağ kulak
    { id: 'n14', xForm: '2*h+w',                                  yForm: 'f+2*d+h' },
    { id: 'n15', xForm: '2*h+w',                                  yForm: 'f+2*d+2*h-min(4,h/10)' },
    { id: 'n16', xForm: 'h+w+min(h/4,12)',                        yForm: 'f+2*d+2*h-min(4,h/10)' },
    { id: 'n17', xForm: 'h+w',                                    yForm: 'f+2*d+h' },
    // Ön duvar (dış kenar = tırnak girişi)
    { id: 'n18', xForm: 'h+w',                                    yForm: 'f+2*d+2*h' },
    { id: 'n19', xForm: 'h',                                      yForm: 'f+2*d+2*h' },
    { id: 'n20', xForm: 'h',                                      yForm: 'f+2*d+h' },
    // Ön-sol kulak + sol duvar
    { id: 'n21', xForm: 'h-min(h/4,12)',                          yForm: 'f+2*d+2*h-min(4,h/10)' },
    { id: 'n22', xForm: '0',                                      yForm: 'f+2*d+2*h-min(4,h/10)' },
    { id: 'n23', xForm: '0',                                      yForm: 'f+2*d+h' },
    { id: 'n24', xForm: '0',                                      yForm: 'f+d+h' },
    // Arka-sol kulak + arka duvar sol kenarı
    { id: 'n25', xForm: '0',                                      yForm: 'f+d+min(4,h/10)' },
    { id: 'n26', xForm: 'h-min(h/4,12)',                          yForm: 'f+d+min(4,h/10)' },
    { id: 'n27', xForm: 'h',                                      yForm: 'f+d+h' },
    { id: 'n28', xForm: 'h',                                      yForm: 'f+d' },
    // Sol yan flap + kapak üst kenarı + tırnak tabanı
    { id: 'n29', xForm: 'min(3,h/8)',                             yForm: 'f+d' },
    { id: 'n30', xForm: 'min(3,h/8)',                             yForm: 'f+min(6,h/5)' },
    { id: 'n31', xForm: 'min(3,h/8)+min(6,h/5)',                  yForm: 'f' },
    { id: 'n32', xForm: 'h',                                      yForm: 'f' },
    { id: 'n33', xForm: 'h+min(3,w/30)',                          yForm: 'f' },
    { id: 'n34', xForm: 'h+min(3,w/30)+min(w/5,20)',              yForm: 'min(f/3,8)' },
];

const FEFCO_0427_EDGES: DiecutEdge[] = [
    // ─── DIŞ KONTUR (KESİM) — saat yönünde tek kapalı yol ──────────────────
    { id: 'c01', sourceId: 'n1',  targetId: 'n2',  type: 'cut' },
    { id: 'c02', sourceId: 'n2',  targetId: 'n3',  type: 'cut' },
    { id: 'c03', sourceId: 'n3',  targetId: 'n4',  type: 'cut' },
    { id: 'c04', sourceId: 'n4',  targetId: 'n5',  type: 'cut' },
    { id: 'c05', sourceId: 'n5',  targetId: 'n6',  type: 'cut' },
    { id: 'c06', sourceId: 'n6',  targetId: 'n7',  type: 'cut' },
    { id: 'c07', sourceId: 'n7',  targetId: 'n8',  type: 'cut' },
    { id: 'c08', sourceId: 'n8',  targetId: 'n9',  type: 'cut' },
    { id: 'c09', sourceId: 'n9',  targetId: 'n10', type: 'cut' },
    { id: 'c10', sourceId: 'n10', targetId: 'n11', type: 'cut' },
    { id: 'c11', sourceId: 'n11', targetId: 'n12', type: 'cut' },
    { id: 'c12', sourceId: 'n12', targetId: 'n13', type: 'cut' },
    { id: 'c13', sourceId: 'n13', targetId: 'n14', type: 'cut' },
    { id: 'c14', sourceId: 'n14', targetId: 'n15', type: 'cut' },
    { id: 'c15', sourceId: 'n15', targetId: 'n16', type: 'cut' },
    { id: 'c16', sourceId: 'n16', targetId: 'n17', type: 'cut' },
    { id: 'c17', sourceId: 'n17', targetId: 'n18', type: 'cut' },
    { id: 'c18', sourceId: 'n18', targetId: 'n19', type: 'cut' },
    { id: 'c19', sourceId: 'n19', targetId: 'n20', type: 'cut' },
    { id: 'c20', sourceId: 'n20', targetId: 'n21', type: 'cut' },
    { id: 'c21', sourceId: 'n21', targetId: 'n22', type: 'cut' },
    { id: 'c22', sourceId: 'n22', targetId: 'n23', type: 'cut' },
    { id: 'c23', sourceId: 'n23', targetId: 'n24', type: 'cut' },
    { id: 'c24', sourceId: 'n24', targetId: 'n25', type: 'cut' },
    { id: 'c25', sourceId: 'n25', targetId: 'n26', type: 'cut' },
    { id: 'c26', sourceId: 'n26', targetId: 'n27', type: 'cut' },
    { id: 'c27', sourceId: 'n27', targetId: 'n28', type: 'cut' },
    { id: 'c28', sourceId: 'n28', targetId: 'n29', type: 'cut' },
    { id: 'c29', sourceId: 'n29', targetId: 'n30', type: 'cut' },
    { id: 'c30', sourceId: 'n30', targetId: 'n31', type: 'cut' },
    { id: 'c31', sourceId: 'n31', targetId: 'n32', type: 'cut' },
    { id: 'c32', sourceId: 'n32', targetId: 'n33', type: 'cut' },
    { id: 'c33', sourceId: 'n33', targetId: 'n34', type: 'cut' },
    { id: 'c34', sourceId: 'n34', targetId: 'n1',  type: 'cut' },

    // ─── PİLYAJ / KIRIM ÇİZGİLERİ (CREASE) ─────────────────────────────────
    // Duvarlar sıra 1; kapak + kulaklar sıra 2; yan flap'ler + tırnak sıra 3.
    // Tırnak 100° ile hafif aşırı-katlanır ki uç ön duvarın içine otursun.
    { id: 'p1',  sourceId: 'n27', targetId: 'n10', type: 'crease', foldOrder: 1 },               // taban ↔ arka duvar
    { id: 'p2',  sourceId: 'n20', targetId: 'n17', type: 'crease', foldOrder: 1 },               // taban ↔ ön duvar
    { id: 'p3',  sourceId: 'n27', targetId: 'n20', type: 'crease', foldOrder: 1 },               // taban ↔ sol duvar
    { id: 'p4',  sourceId: 'n10', targetId: 'n17', type: 'crease', foldOrder: 1 },               // taban ↔ sağ duvar
    { id: 'p5',  sourceId: 'n28', targetId: 'n9',  type: 'crease', foldOrder: 2 },               // arka duvar ↔ kapak
    { id: 'p6',  sourceId: 'n24', targetId: 'n27', type: 'crease', foldOrder: 2 },               // sol duvar ↔ arka kulak
    { id: 'p7',  sourceId: 'n10', targetId: 'n13', type: 'crease', foldOrder: 2 },               // sağ duvar ↔ arka kulak
    { id: 'p8',  sourceId: 'n23', targetId: 'n20', type: 'crease', foldOrder: 2 },               // sol duvar ↔ ön kulak
    { id: 'p9',  sourceId: 'n14', targetId: 'n17', type: 'crease', foldOrder: 2 },               // sağ duvar ↔ ön kulak
    { id: 'p10', sourceId: 'n32', targetId: 'n28', type: 'crease', foldOrder: 3 },               // kapak ↔ sol yan flap
    { id: 'p11', sourceId: 'n5',  targetId: 'n9',  type: 'crease', foldOrder: 3 },               // kapak ↔ sağ yan flap
    { id: 'p12', sourceId: 'n33', targetId: 'n4',  type: 'crease', foldOrder: 3, foldAngle: 100 }, // kapak ↔ tırnak
];

export const FEFCO_0427: DiecutTemplate = {
    code: 'FEFCO-0427',
    name: 'Kargo Kutusu (Roll-End Mailer)',
    category: 'E-Ticaret Kutuları',
    thumbnail: '📮',
    params: [
        { id: 'w', label: 'Genişlik (W)',            default: 220, min: 50, max: 800, step: 1 },
        { id: 'd', label: 'Derinlik (D)',            default: 160, min: 50, max: 600, step: 1 },
        { id: 'h', label: 'Duvar Yüksekliği (H)',    default: 50,  min: 10, max: 300, step: 1 },
        { id: 'f', label: 'Tırnak Boyu (F)',         default: 25,  min: 10, max: 120, step: 1 },
    ],
    formula: {
        nodes: FEFCO_0427_NODES,
        edges: FEFCO_0427_EDGES,
        widthForm: '2*h+w',
        heightForm: 'f+2*d+2*h',
        // Kök yüz = taban paneli (n10~n17~n20~n27). Tanımlanmasa bile
        // generic rig en büyük yüzü seçer; kapakla aynı alanlı olduğundan
        // deterministik olması için sabitlendi.
        rig: {
            version: 1,
            enabled: true,
            rootFaceId: 'face:n10~n17~n20~n27',
        },
    },
};

// ─── KAYITLI PARAMETRİK ŞABLONLAR ───────────────────────────────────────────
// DiecutApp ve DiecutStudioApp bu listeyi Supabase'ten gelen statik kayıtların
// üzerine `code` eşleşmesiyle ezer. FEFCO-0201/0401 kod rig'i kullanır;
// STE-TUCK ve FEFCO-0427 ise Diecut3DPreview'deki generic graph rig ile
// katlanır (pilyaj edge'lerindeki foldOrder/foldAngle/foldDirection ve
// formula.rig kök/menteşe ayarları animasyonu yönetir).
export const PARAMETRIC_TEMPLATES: DiecutTemplate[] = [
    FEFCO_0201,
    FEFCO_0401,
    STE_TUCK,
    FEFCO_0427,
];
