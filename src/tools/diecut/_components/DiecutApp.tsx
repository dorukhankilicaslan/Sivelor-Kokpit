// apps/panel/app/(dashboard)/workspace/_tools/diecut/_components/DiecutApp.tsx
'use client'
import React, { useState, useMemo, useRef, useEffect } from 'react'
import { listTemplates } from '@/lib/diecut-store'
import { toast } from 'sonner'
import { FaBoxOpen, FaSlidersH, FaTimes, FaCube, FaVectorSquare, FaCheck, FaFileExport, FaDownload, FaSpinner, FaPalette, FaFilePdf, FaUndo, FaImage, FaUpload } from 'react-icons/fa'
import { PARAMETRIC_TEMPLATES, mergeParametricTemplateWithPersisted, type DiecutTemplate } from '../_data/parametricTemplates'
import Diecut3DPreview, { supportsDiecut3DTemplate, type DielineFoldEdge, type DielineTextureSource } from './Diecut3DPreview'
import { buildRigTopology, type RigTopology } from '../_lib/rigTopology'

// ─── 1. TİPLER ──────────────────────────────────────────────────────────────
// TemplateParam / DiecutNode / DiecutEdge / DiecutTemplate tipleri artık
// ../_data/parametricTemplates.ts içinde paylaşılıyor.

// ─── 2. GÜVENLİ MATEMATİK PARSERI ───────────────────────────────────────────
// Kutu bıçağı formülleri Math yardımcılarını (max/min/abs/round...) kullanabilir;
// bu yüzden Math ve kısayolları parametre scope'una eklenir.
const evaluateFormula = (formula: string, params: Record<string, number>): number => {
    try {
        if (!formula) return 0;
        const scope = {
            ...params,
            Math,
            min: Math.min, max: Math.max, abs: Math.abs,
            round: Math.round, ceil: Math.ceil, floor: Math.floor,
            sqrt: Math.sqrt, pow: Math.pow,
        };
        const func = new Function(...Object.keys(scope), `return ${formula}`);
        const result = func(...Object.values(scope));
        return typeof result === 'number' && isFinite(result) ? result : 0;
    } catch (e) { return 0; }
}

const inputStyle = "w-full bg-background border border-border rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:border-indigo-500 transition-colors";
const labelStyle = "block text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1.5";
type ArtworkKind = 'image' | 'pdf';
const ARTWORK_MAX_FILE_SIZE = 25 * 1024 * 1024;
const ARTWORK_IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/svg+xml']);
const ARTWORK_IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'svg']);
const PAPER_THICKNESS_OPTIONS = [
    { value: 0.3, label: '300gr Kuşe (0.3mm)' },
    { value: 0.45, label: 'Amerikan Bristol (0.45mm)' },
    { value: 1.5, label: 'E-Dalga Oluklu (1.5mm)' },
] as const;
const getArtworkKind = (file: File): ArtworkKind | null => {
    const extension = file.name.toLowerCase().split('.').pop() ?? '';
    if (file.type === 'application/pdf' || extension === 'pdf') return 'pdf';
    if (ARTWORK_IMAGE_MIME_TYPES.has(file.type) || ARTWORK_IMAGE_EXTENSIONS.has(extension)) return 'image';
    return null;
};

export default function DiecutApp() {
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [selectedTemplate, setSelectedTemplate] = useState<DiecutTemplate | null>(null);
    const [paramValues, setParamValues] = useState<Record<string, number>>({});
    const [activeCategory, setActiveCategory] = useState<string | null>(null);
    const [renderMode, setRenderMode] = useState<'2D' | '3D'>('2D');

    // Renk Kontrolleri
    const [cutColor, setCutColor] = useState<string>('#ef4444');
    const [creaseColor, setCreaseColor] = useState<string>('#b8a800');
    const [templates, setTemplates] = useState<DiecutTemplate[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isExportingPdf, setIsExportingPdf] = useState(false);
    const [artworkSrc, setArtworkSrc] = useState<string | null>(null);
    const [artworkName, setArtworkName] = useState<string | null>(null);
    const [artworkKind, setArtworkKind] = useState<ArtworkKind | null>(null);
    const [artworkCanvas, setArtworkCanvas] = useState<HTMLCanvasElement | null>(null);
    const [artworkPreviewSrc, setArtworkPreviewSrc] = useState<string | null>(null);
    const [isArtworkLoading, setIsArtworkLoading] = useState(false);
    const [thickness, setThickness] = useState(0.45);

    const svgRef = useRef<SVGSVGElement>(null);
    const artworkInputRef = useRef<HTMLInputElement>(null);

    const handleArtworkUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (!file) return;
        const kind = getArtworkKind(file);
        if (!kind) {
            toast.error('Yalnızca PNG, JPG, SVG veya PDF artwork yükleyebilirsiniz.');
            return;
        }
        if (file.size === 0 || file.size > ARTWORK_MAX_FILE_SIZE) {
            toast.error('Artwork dosyası boş veya 25 MB sınırını aşıyor.');
            return;
        }
        setArtworkCanvas(null);
        setArtworkPreviewSrc(null);
        setArtworkName(file.name);
        setArtworkKind(kind);
        setIsArtworkLoading(true);
        setArtworkSrc(URL.createObjectURL(file));
    };

    const handleClearArtwork = () => {
        setArtworkSrc(null);
        setArtworkName(null);
        setArtworkKind(null);
        setArtworkCanvas(null);
        setArtworkPreviewSrc(null);
        setIsArtworkLoading(false);
        if (artworkInputRef.current) artworkInputRef.current.value = '';
    };

    useEffect(() => () => {
        if (artworkSrc) URL.revokeObjectURL(artworkSrc);
    }, [artworkSrc]);

    useEffect(() => {
        if (!artworkSrc || !artworkKind) {
            setArtworkCanvas(null);
            setArtworkPreviewSrc(null);
            setIsArtworkLoading(false);
            return;
        }

        let cancelled = false;
        let image: HTMLImageElement | null = null;
        let cancelPdfRender: (() => void) | null = null;
        let destroyPdf: (() => void) | null = null;
        setIsArtworkLoading(true);

        const fail = () => {
            if (cancelled) return;
            setArtworkSrc(null);
            setArtworkName(null);
            setArtworkKind(null);
            setArtworkCanvas(null);
            setArtworkPreviewSrc(null);
            setIsArtworkLoading(false);
            toast.error('Artwork dosyası işlenemedi.');
        };

        const commitCanvas = (canvas: HTMLCanvasElement) => {
            if (cancelled) return;
            try {
                const previewSrc = canvas.toDataURL('image/png');
                setArtworkCanvas(canvas);
                setArtworkPreviewSrc(previewSrc);
                setIsArtworkLoading(false);
            } catch {
                fail();
            }
        };

        if (artworkKind === 'image') {
            image = new Image();
            image.onload = () => {
                if (cancelled || !image || image.naturalWidth <= 0 || image.naturalHeight <= 0) {
                    if (!cancelled) fail();
                    return;
                }
                const scale = Math.min(4, 4096 / image.naturalWidth, 4096 / image.naturalHeight);
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
                canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
                const context = canvas.getContext('2d');
                if (!context) {
                    fail();
                    return;
                }
                try {
                    context.imageSmoothingEnabled = true;
                    context.imageSmoothingQuality = 'high';
                    context.drawImage(image, 0, 0, canvas.width, canvas.height);
                    commitCanvas(canvas);
                } catch {
                    fail();
                }
            };
            image.onerror = fail;
            image.src = artworkSrc;
        } else {
            const renderPdf = async () => {
                try {
                    const pdfjsLib = await import('pdfjs-dist');
                    if (cancelled) return;
                    const loadingTask = pdfjsLib.getDocument(artworkSrc);
                    destroyPdf = () => { void loadingTask.destroy(); };
                    const pdf = await loadingTask.promise;
                    if (cancelled) return;
                    const page = await pdf.getPage(1);
                    if (cancelled) return;
                    const baseViewport = page.getViewport({ scale: 1 });
                    const scale = Math.min(2, 4096 / baseViewport.width, 4096 / baseViewport.height);
                    const viewport = page.getViewport({ scale });
                    const canvas = document.createElement('canvas');
                    canvas.width = Math.max(1, Math.round(viewport.width));
                    canvas.height = Math.max(1, Math.round(viewport.height));
                    const context = canvas.getContext('2d');
                    if (!context) {
                        fail();
                        return;
                    }
                    context.fillStyle = '#ffffff';
                    context.fillRect(0, 0, canvas.width, canvas.height);
                    const renderTask = page.render({ canvasContext: context, viewport });
                    cancelPdfRender = () => renderTask.cancel();
                    await renderTask.promise;
                    cancelPdfRender = null;
                    if (cancelled) return;
                    commitCanvas(canvas);
                    void loadingTask.destroy();
                    destroyPdf = null;
                } catch (error) {
                    if (cancelled || (error instanceof Error && error.name === 'RenderingCancelledException')) return;
                    fail();
                }
            };
            void renderPdf();
        }

        return () => {
            cancelled = true;
            if (image) {
                image.onload = null;
                image.onerror = null;
                image.src = '';
            }
            cancelPdfRender?.();
            destroyPdf?.();
        };
    }, [artworkSrc, artworkKind]);

    useEffect(() => {
        const fetchTemplates = async () => {
            setIsLoading(true);
            try {
                const data = listTemplates();
                if (data && data.length > 0) {
                    const normalizedData = data.map(t => ({
                        ...t,
                        params: (t.params || []).map((p: any) => ({ ...p, label: p.label || p.name || p.id, default: p.default ?? p.value ?? 0 }))
                    }));
                    setTemplates(normalizedData as DiecutTemplate[]);
                }
            } catch (err) { console.error("Şablon okuma hatası:", err); }
            finally { setIsLoading(false); }
        };
        fetchTemplates();
    }, []);

    // Parametrik (kod tanımlı) şablonlar, aynı `code` değerine sahip statik
    // veritabanı kayıtlarını ezer; kalan DB şablonları listeye eklenir.
    const allTemplates = useMemo(() => {
        const persistedByCode = new Map(templates.map(t => [t.code, t]));
        const mergedParametric = PARAMETRIC_TEMPLATES.map(t => mergeParametricTemplateWithPersisted(t, persistedByCode.get(t.code)));
        const parametricCodes = new Set(PARAMETRIC_TEMPLATES.map(t => t.code));
        return [...mergedParametric, ...templates.filter(t => !parametricCodes.has(t.code))];
    }, [templates]);

    const dynamicCategories = useMemo(() => Array.from(new Set(allTemplates.map(t => t.category))).sort(), [allTemplates]);

    const categoryCounts = useMemo(() => {
        const counts: Record<string, number> = {};
        dynamicCategories.forEach(c => counts[c] = 0);
        allTemplates.forEach(t => { if (counts[t.category] !== undefined) counts[t.category]++; });
        return counts;
    }, [allTemplates, dynamicCategories]);

    const filteredTemplates = useMemo(() => activeCategory ? allTemplates.filter(t => t.category === activeCategory) : allTemplates, [activeCategory, allTemplates]);

    const processedRender = useMemo(() => {
        if (!selectedTemplate || !selectedTemplate.formula?.nodes) return null;
        const { nodes, edges, widthForm, heightForm } = selectedTemplate.formula;

        const calculatedNodes: Record<string, { x: number, y: number }> = {};
        (nodes || []).forEach(n => {
            calculatedNodes[n.id] = { x: evaluateFormula(n.xForm, paramValues), y: evaluateFormula(n.yForm, paramValues) };
        });

        const totalWidth = evaluateFormula(widthForm, paramValues) || 100;
        const totalHeight = evaluateFormula(heightForm, paramValues) || 100;

        // Görünüm kutusu gerçek düğüm sınırlarından hesaplanır — kutu bıçaklarında
        // tırnak/flap gibi totalWidth/totalHeight dışına taşan düğümler kırpılmaz.
        const xs = Object.values(calculatedNodes).map(n => n.x);
        const ys = Object.values(calculatedNodes).map(n => n.y);
        const minX = xs.length ? Math.min(...xs) : 0;
        const maxX = xs.length ? Math.max(...xs) : totalWidth;
        const minY = ys.length ? Math.min(...ys) : 0;
        const maxY = ys.length ? Math.max(...ys) : totalHeight;

        // Kayıp düğüme işaret eden edge'leri ayıkla (sessizce atlamak yerine sayısını bildir).
        const validEdges = (edges || []).filter(e => calculatedNodes[e.sourceId] && calculatedNodes[e.targetId]);
        const missingEdgeCount = (edges || []).length - validEdges.length;

        return { calculatedNodes, edges: validEdges, totalWidth, totalHeight, minX, minY, maxX, maxY, missingEdgeCount };
    }, [selectedTemplate, paramValues]);

    // 3D önizleme için bıçak izi atlas kaynağı: 2D'deki gerçek düğüm sınırları
    // (processedRender) + çizgi tipleri/renkleri aynen texture'a taşınır.
    const dielineTextureSource = useMemo<DielineTextureSource | null>(() => {
        if (!processedRender) return null;
        const width = processedRender.maxX - processedRender.minX;
        const height = processedRender.maxY - processedRender.minY;
        if (width <= 0 || height <= 0) return null;
        return {
            minX: processedRender.minX,
            minY: processedRender.minY,
            width,
            height,
            artworkCanvas: artworkCanvas ?? undefined,
            revision: artworkCanvas
                ? `${artworkSrc}:${artworkCanvas.width}x${artworkCanvas.height}`
                : artworkSrc ? `${artworkSrc}:loading` : 'no-artwork',
            edges: processedRender.edges.map(edge => {
                const source = processedRender.calculatedNodes[edge.sourceId];
                const target = processedRender.calculatedNodes[edge.targetId];
                return {
                    x1: source.x,
                    y1: source.y,
                    x2: target.x,
                    y2: target.y,
                    type: edge.type,
                    color: edge.type === 'cut' ? cutColor : creaseColor,
                    lineWidth: edge.type === 'cut' ? 0.4 : 0.3,
                };
            }),
        };
    }, [processedRender, cutColor, creaseColor, artworkCanvas, artworkSrc]);

    // Pilyaj edge'lerinin fold metaverisi 3D rig'e canlı taşınır.
    const foldEdges = useMemo<DielineFoldEdge[]>(() =>
        (selectedTemplate?.formula.edges ?? [])
            .filter(edge => edge.type === 'crease')
            .map(({ id, sourceId, targetId, foldOrder, foldAngle, foldDirection }) => ({ id, sourceId, targetId, foldOrder, foldAngle, foldDirection })),
    [selectedTemplate?.formula.edges]);

    // Generic rig topolojisi: hesaplanmış düğümler + edge grafiği üzerinden
    // düzlemsel yüz/menteşe çıkarımı (saf fonksiyon, 3D önizlemeye taşınır).
    const selectedFormulaEdges = selectedTemplate?.formula.edges;
    const rigTopology = useMemo<RigTopology | null>(() => {
        if (!processedRender || !selectedFormulaEdges) return null;
        const points = Object.entries(processedRender.calculatedNodes).map(([id, point]) => ({ id, x: point.x, y: point.y }));
        return buildRigTopology(points, selectedFormulaEdges);
    }, [processedRender, selectedFormulaEdges]);
    const hasGenericTopology = Boolean(rigTopology?.faces.length && rigTopology.hinges.length);

    // 3D katlama önizlemesi kod rig'i (FEFCO-0201/0401) veya kapalı yüz +
    // menteşe üreten geçerli graph topolojisi varsa açılır.
    const supports3D = useMemo(() => supportsDiecut3DTemplate(selectedTemplate?.code, hasGenericTopology), [selectedTemplate, hasGenericTopology]);

    const handleParamChange = (id: string, val: number) => setParamValues(prev => ({ ...prev, [id]: isNaN(val) ? 0 : val }));

    const handleResetParams = () => {
        if (!selectedTemplate) return;
        const defaults: Record<string, number> = {};
        (selectedTemplate.params || []).forEach(p => defaults[p.id] = p.default);
        setParamValues(defaults);
    };

    const handleSelectTemplate = (tpl: DiecutTemplate) => {
        setSelectedTemplate(tpl);
        const defaults: Record<string, number> = {};
        (tpl.params || []).forEach(p => defaults[p.id] = p.default);
        setParamValues(defaults);
        if (!supportsDiecut3DTemplate(tpl.code)) setRenderMode('2D');
        setIsModalOpen(false);
    };

    // ─── BİREBİR ÖLÇEKLİ EXPORT SVG ÜRETİCİ ─────────────────────────────────
    // Önizleme SVG'si ekran dolgusu (±10mm padding) içerir; export için
    // padding'siz, gerçek mm ölçüsünde ve mm cinsinden çizgi kalınlıklı
    // bağımsız bir <svg> üretilir. Hem .svg indirme hem PDF dönüşümü bunu kullanır.
    const buildExportSvg = (): SVGSVGElement | null => {
        if (!processedRender) return null;
        const { edges, calculatedNodes, minX, minY, maxX, maxY } = processedRender;
        const w = maxX - minX;
        const h = maxY - minY;
        if (w <= 0 || h <= 0) return null;

        const NS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('xmlns', NS);
        svg.setAttribute('width', `${w}mm`);
        svg.setAttribute('height', `${h}mm`);
        svg.setAttribute('viewBox', `${minX} ${minY} ${w} ${h}`);

        edges.forEach(edge => {
            const s = calculatedNodes[edge.sourceId];
            const t = calculatedNodes[edge.targetId];
            const line = document.createElementNS(NS, 'line');
            line.setAttribute('x1', String(s.x));
            line.setAttribute('y1', String(s.y));
            line.setAttribute('x2', String(t.x));
            line.setAttribute('y2', String(t.y));
            if (edge.type === 'cut') {
                line.setAttribute('stroke', cutColor);
                line.setAttribute('stroke-width', '0.4');
            } else {
                line.setAttribute('stroke', creaseColor);
                line.setAttribute('stroke-width', '0.3');
                line.setAttribute('stroke-dasharray', edge.type === 'perforation' ? '1.5 1.5' : '3 2');
            }
            svg.appendChild(line);
        });
        return svg;
    };

    const handleExportSVG = () => {
        if (!selectedTemplate) return;
        const svg = buildExportSvg();
        if (!svg) return;
        const svgData = new XMLSerializer().serializeToString(svg);
        const blob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${selectedTemplate.code}_bicak_izi.svg`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    const handleExportPDF = async () => {
        if (!selectedTemplate || !processedRender || isExportingPdf) return;
        const svg = buildExportSvg();
        if (!svg) return;
        setIsExportingPdf(true);
        try {
            const w = processedRender.maxX - processedRender.minX;
            const h = processedRender.maxY - processedRender.minY;
            const { jsPDF } = await import('jspdf');
            await import('svg2pdf.js');
            const doc = new jsPDF({
                orientation: w >= h ? 'landscape' : 'portrait',
                unit: 'mm',
                format: [w, h],
            });
            await (doc as any).svg(svg, { x: 0, y: 0, width: w, height: h });
            doc.save(`${selectedTemplate.code}_bicak_izi.pdf`);
        } catch (err) {
            console.error('PDF export hatası:', err);
        } finally {
            setIsExportingPdf(false);
        }
    };

    return (
        <div className="flex flex-row w-full h-[calc(100vh-60px)] min-h-0 overflow-hidden bg-muted/20 relative">
            <input
                type="file"
                accept="image/png,image/jpeg,image/svg+xml,application/pdf,.png,.jpg,.jpeg,.svg,.pdf"
                className="hidden"
                ref={artworkInputRef}
                onChange={handleArtworkUpload}
            />

            {/* ─── MODAL ───────────────────────────────────────────────────────────── */}
            {isModalOpen && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-8 bg-zinc-950/60 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="w-full max-w-6xl h-[85vh] bg-background border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden">
                        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted/10">
                            <div>
                                <h2 className="text-lg font-bold">Şablon Kütüphanesi</h2>
                                <p className="text-xs text-muted-foreground">Kullanmak istediğiniz bıçak izi modelini seçin.</p>
                            </div>
                            <button onClick={() => setIsModalOpen(false)} className="p-2 hover:bg-muted rounded-lg text-muted-foreground transition-colors"><FaTimes size={18} /></button>
                        </div>

                        <div className="flex flex-1 overflow-hidden">
                            <div className="w-64 shrink-0 border-r border-border bg-muted/5 overflow-y-auto p-4 space-y-1">
                                <button onClick={() => setActiveCategory(null)} className={`w-full flex justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors ${!activeCategory ? 'bg-indigo-500/10 text-indigo-600' : 'hover:bg-muted text-muted-foreground'}`}>
                                    Tüm Şablonlar
                                </button>
                                {dynamicCategories.map(cat => (
                                    <button key={cat} onClick={() => setActiveCategory(cat)} className={`w-full flex justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors group ${activeCategory === cat ? 'bg-indigo-500 text-white' : 'hover:bg-muted text-muted-foreground'}`}>
                                        <span className="truncate mr-2">{cat}</span>
                                        <span className={`text-[10px] px-2 py-0.5 rounded-full shrink-0 ${activeCategory === cat ? 'bg-white/20 text-white' : 'bg-muted-foreground/10 text-muted-foreground group-hover:bg-indigo-500/10 group-hover:text-indigo-600'}`}>
                                            {categoryCounts[cat]}
                                        </span>
                                    </button>
                                ))}
                            </div>

                            <div className="flex-1 p-6 overflow-y-auto bg-zinc-50/50 dark:bg-zinc-900/20 relative">
                                {isLoading ? (
                                    <div className="absolute inset-0 flex flex-col items-center justify-center text-muted-foreground">
                                        <FaSpinner className="animate-spin text-4xl mb-4 text-indigo-500" />
                                        <p className="text-sm font-bold">Şablonlar yükleniyor...</p>
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                                        {filteredTemplates.map(tpl => (
                                            <div key={tpl.id || tpl.code} onClick={() => handleSelectTemplate(tpl)} className="group cursor-pointer bg-card border border-border rounded-xl overflow-hidden hover:border-indigo-500 hover:shadow-md transition-all flex flex-col">
                                                <div className="h-32 bg-muted/30 flex items-center justify-center text-4xl border-b border-border group-hover:bg-indigo-500/5 transition-colors">{tpl.thumbnail}</div>
                                                <div className="p-4 flex-1 flex flex-col">
                                                    <span className="text-[10px] font-black tracking-widest text-indigo-500 mb-1">{tpl.code}</span>
                                                    <h3 className="text-sm font-bold leading-tight mb-2 flex-1">{tpl.name}</h3>
                                                    <div className="flex justify-between mt-auto pt-3 border-t border-border border-dashed">
                                                        <span className="text-[10px] text-muted-foreground">{tpl.category}</span>
                                                        <span className="text-indigo-500 opacity-0 group-hover:opacity-100 transition-opacity"><FaCheck size={12} /></span>
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ─── ANA EKRAN ───────────────────────────────────────────────────────── */}
            <div className="flex-1 relative p-4 lg:p-8 bg-zinc-100 dark:bg-zinc-950 overflow-hidden flex flex-col">
                <div className="absolute top-6 right-6 z-10 flex bg-white dark:bg-zinc-800 p-1 rounded-lg border border-border shadow-sm">
                    <button onClick={() => setRenderMode('2D')} className={`flex items-center gap-2 px-4 py-1.5 rounded-md text-xs font-bold transition-all ${renderMode === '2D' ? 'bg-indigo-500 text-white shadow' : 'text-muted-foreground hover:bg-muted'}`}><FaVectorSquare /> 2D Vektör</button>
                    <button
                        onClick={() => supports3D && setRenderMode('3D')}
                        disabled={!supports3D}
                        title={supports3D ? 'Parametrik 3D katlama önizlemesi' : 'Bu şablon için kod rigi (FEFCO-0201/0401) veya geçerli graph topolojisi yok'}
                        className={`flex items-center gap-2 px-4 py-1.5 rounded-md text-xs font-bold transition-all disabled:opacity-40 disabled:cursor-not-allowed ${renderMode === '3D' && supports3D ? 'bg-indigo-500 text-white shadow' : 'text-muted-foreground hover:bg-muted'}`}
                    ><FaCube /> 3D Mockup</button>
                </div>

                <div className="w-full h-full flex items-center justify-center border-2 border-dashed border-border/50 rounded-2xl bg-white/50 dark:bg-zinc-900/50 overflow-hidden relative">
                    {!processedRender ? (
                        <div className="text-center">
                            <div className="w-20 h-20 bg-muted rounded-full flex items-center justify-center mx-auto mb-4 text-muted-foreground/50"><FaBoxOpen size={32} /></div>
                            <p className="text-sm font-medium text-muted-foreground">İşleme başlamak için yan panelden bir şablon seçin.</p>
                        </div>
                    ) : (
                        <>
                            {/* 2D SVG ve 3D Canvas birlikte mount'ta kalır; geçiş yalnızca
                                görünürlük değiştirir (Canvas remount / context loss yok). */}
                            <div className={`absolute inset-0 p-8 flex items-center justify-center drop-shadow-xl ${renderMode === '2D' ? 'visible opacity-100' : 'invisible opacity-0 pointer-events-none'}`}>
                                <svg
                                        ref={svgRef}
                                        viewBox={`${processedRender.minX - 10} ${processedRender.minY - 10} ${(processedRender.maxX - processedRender.minX) + 20} ${(processedRender.maxY - processedRender.minY) + 20}`}
                                        width={`${(processedRender.maxX - processedRender.minX) + 20}mm`}
                                        height={`${(processedRender.maxY - processedRender.minY) + 20}mm`}
                                        className="w-full h-full max-h-full max-w-full origin-center transition-all duration-300"
                                        xmlns="http://www.w3.org/2000/svg"
                                    >
                                        {artworkPreviewSrc && artworkCanvas && (
                                            <image
                                                href={artworkPreviewSrc}
                                                x={processedRender.minX}
                                                y={processedRender.minY}
                                                width={processedRender.maxX - processedRender.minX}
                                                height={processedRender.maxY - processedRender.minY}
                                                preserveAspectRatio="none"
                                                className="pointer-events-none"
                                            />
                                        )}
                                        {processedRender.edges.map(edge => {
                                            const source = processedRender.calculatedNodes[edge.sourceId];
                                            const target = processedRender.calculatedNodes[edge.targetId];
                                            const isCut = edge.type === 'cut';
                                            const isPerf = edge.type === 'perforation';

                                            return (
                                                <line
                                                    key={edge.id}
                                                    x1={source.x} y1={source.y} x2={target.x} y2={target.y}
                                                    stroke={isCut ? cutColor : creaseColor}
                                                    strokeWidth={isCut ? "1.5" : "1"}
                                                    strokeDasharray={isCut ? "none" : isPerf ? "2 2" : "4 2"}
                                                    vectorEffect="non-scaling-stroke"
                                                />
                                            );
                                        })}
                                    </svg>
                            </div>
                            {supports3D && (
                                <div className={`absolute inset-0 ${renderMode === '3D' ? 'visible opacity-100' : 'invisible opacity-0 pointer-events-none'}`}>
                                    <Diecut3DPreview
                                        width={paramValues.w ?? 200}
                                        height={paramValues.h ?? 150}
                                        depth={paramValues.d ?? 120}
                                        flap={paramValues.f ?? 60}
                                        glue={paramValues.g ?? 30}
                                        thickness={thickness}
                                        templateId={selectedTemplate?.code ?? ''}
                                        foldEdges={foldEdges}
                                        rigTopology={rigTopology}
                                        rigConfig={selectedTemplate?.formula.rig}
                                        textureSource={dielineTextureSource}
                                    />
                                </div>
                            )}
                            {renderMode === '3D' && !supports3D && (
                                <div className="text-center p-12 bg-zinc-900 text-white shadow-xl rounded-xl border border-zinc-800">
                                    <div className="text-pink-500 flex justify-center mb-4"><FaCube size={48} /></div>
                                    <h3 className="font-bold text-lg mb-2">3D Önizleme Yok</h3>
                                    <p className="text-sm text-zinc-400">3D önizleme için kod rigi (FEFCO-0201/0401) veya kapalı yüzler ve pilyaj menteşeleri üreten geçerli bir bıçak izi topolojisi gerekli.</p>
                                </div>
                            )}

                            <div className="absolute bottom-6 left-6 z-10 bg-white/90 dark:bg-zinc-800/90 backdrop-blur border border-border p-3 rounded-lg shadow-sm text-sm pointer-events-none">
                                <p className="font-bold text-foreground flex items-center gap-2"><FaFileExport className="text-indigo-500" /> Toplam Bıçak Ölçüsü</p>
                                <p className="text-muted-foreground text-[10px] mt-1">Genişlik: {processedRender.totalWidth} mm</p>
                                <p className="text-muted-foreground text-[10px]">Yükseklik: {processedRender.totalHeight} mm</p>
                                <p className="text-muted-foreground text-[10px]">Sınırlar: {(processedRender.maxX - processedRender.minX).toFixed(1)} × {(processedRender.maxY - processedRender.minY).toFixed(1)} mm</p>
                                {processedRender.missingEdgeCount > 0 && (
                                    <p className="text-amber-600 dark:text-amber-400 text-[10px] font-bold mt-1">⚠ {processedRender.missingEdgeCount} çizgi eksik düğüm nedeniyle atlandı</p>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* ─── SAĞ SIDEBAR ─────────────────────────────────────────────────────── */}
            <div className="w-1/4 shrink-0 min-w-[320px] max-w-[360px] bg-background flex flex-col h-full min-h-0 overflow-hidden z-10 shadow-sm relative border-l border-border">
                <div className="flex-1 overflow-y-auto p-5 space-y-5">
                    <div>
                        <label className={labelStyle}>Aktif Şablon</label>
                        <button onClick={() => setIsModalOpen(true)} className="w-full flex items-center justify-between p-3 rounded-xl border-2 border-indigo-500/20 bg-indigo-500/5 hover:bg-indigo-500/10 hover:border-indigo-500/40 transition-all group">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 bg-white dark:bg-zinc-800 shadow-sm rounded-lg flex items-center justify-center text-lg group-hover:scale-105 transition-transform">
                                    {selectedTemplate ? selectedTemplate.thumbnail : <FaBoxOpen className="text-indigo-400" />}
                                </div>
                                <div className="text-left">
                                    <div className="text-[10px] font-black text-indigo-500 tracking-wider">{selectedTemplate ? selectedTemplate.code : 'ŞABLON SEÇİLMEDİ'}</div>
                                    <div className="text-sm font-bold text-foreground leading-tight">{selectedTemplate ? selectedTemplate.name : 'Model Seçmek İçin Tıklayın'}</div>
                                </div>
                            </div>
                        </button>
                    </div>

                    {selectedTemplate && (
                        <div className="bg-white dark:bg-zinc-800/50 rounded-xl border border-border overflow-hidden">
                            <div className="flex items-center gap-2 px-4 py-3 border-b border-border bg-muted/20">
                                <FaImage className="text-indigo-500" />
                                <h3 className="font-bold text-sm">Artwork Tasarımı</h3>
                            </div>
                            <div className="p-4 space-y-3">
                                {artworkName ? (
                                    <div className="flex items-center gap-2 min-w-0 rounded-lg border border-border bg-background px-3 py-2">
                                        {isArtworkLoading
                                            ? <FaSpinner className="animate-spin shrink-0 text-indigo-500" />
                                            : artworkKind === 'pdf'
                                                ? <FaFilePdf className="shrink-0 text-red-500" />
                                                : <FaImage className="shrink-0 text-emerald-500" />}
                                        <span className="truncate text-xs font-medium" title={artworkName}>{artworkName}</span>
                                    </div>
                                ) : (
                                    <p className="text-[10px] leading-snug text-muted-foreground">PNG, JPG, SVG veya PDF tasarımınızı tam dieline atlasına yerleştirin.</p>
                                )}
                                <button type="button" onClick={() => artworkInputRef.current?.click()} className="w-full py-3 rounded-lg text-[10px] font-bold uppercase transition-all flex items-center justify-center gap-2 border border-dashed bg-background border-border text-muted-foreground hover:bg-muted/50 hover:border-indigo-500/50 hover:text-indigo-500">
                                    {isArtworkLoading ? <><FaSpinner className="animate-spin" /> İşleniyor...</> : <><FaUpload /> {artworkName ? 'Artwork Değiştir' : 'Artwork veya PDF Seç'}</>}
                                </button>
                                <button type="button" onClick={handleClearArtwork} disabled={!artworkSrc} className="w-full py-2 rounded-lg text-[10px] font-bold border border-border text-muted-foreground hover:bg-red-500/10 hover:text-red-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2">
                                    <FaTimes /> Artwork Kaldır
                                </button>
                                <p className="text-[9px] leading-snug text-muted-foreground">Maksimum 25 MB. PDF dosyalarında ilk sayfa kullanılır.</p>
                            </div>
                        </div>
                    )}

                    {selectedTemplate && (
                        <div className="bg-white dark:bg-zinc-800/50 rounded-xl border border-border overflow-hidden">
                            <div className="flex items-center gap-2 px-4 py-3 border-b border-border bg-muted/20">
                                <FaSlidersH className="text-indigo-500" />
                                <h3 className="font-bold text-sm">Kağıt Tipi & Kalınlık</h3>
                            </div>
                            <div className="p-4 space-y-2">
                                <select value={thickness} onChange={event => setThickness(Number(event.target.value))} className={`${inputStyle} cursor-pointer`}>
                                    {PAPER_THICKNESS_OPTIONS.map(option => (
                                        <option key={option.value} value={option.value}>{option.label}</option>
                                    ))}
                                </select>
                                <p className="text-[9px] text-muted-foreground">Aktif kalınlık: {thickness} mm</p>
                            </div>
                        </div>
                    )}

                    {selectedTemplate && (
                        <div className="bg-white dark:bg-zinc-800/50 rounded-xl border border-border overflow-hidden">
                            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/20">
                                <div className="flex items-center gap-2">
                                    <FaSlidersH className="text-indigo-500" />
                                    <h3 className="font-bold text-sm">Milimetrik Ölçüler</h3>
                                </div>
                                <button
                                    onClick={handleResetParams}
                                    title="Varsayılan ölçülere dön"
                                    className="flex items-center gap-1.5 text-[10px] font-bold text-muted-foreground hover:text-indigo-500 transition-colors"
                                >
                                    <FaUndo size={9} /> SIFIRLA
                                </button>
                            </div>
                            <div className="p-4 space-y-5">
                                {selectedTemplate.params.map(param => {
                                    const pMin = param.min ?? 0;
                                    const pMax = param.max ?? (param.default * 2 || 100);
                                    const pStep = param.step ?? 1;
                                    const current = paramValues[param.id] ?? param.default ?? 0;
                                    return (
                                        <div key={param.id}>
                                            <div className="flex items-end justify-between gap-3 mb-2">
                                                <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{param.label || param.name}</label>
                                                <div className="relative w-28 shrink-0">
                                                    <input
                                                        type="number" min={pMin} max={pMax} step={pStep}
                                                        value={paramValues[param.id] ?? ''}
                                                        onChange={e => handleParamChange(param.id, Number(e.target.value))}
                                                        className={inputStyle + " pr-8 font-mono py-1.5"}
                                                    />
                                                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-muted-foreground pointer-events-none">mm</span>
                                                </div>
                                            </div>
                                            <input
                                                type="range"
                                                min={pMin} max={pMax} step={pStep}
                                                value={Math.min(pMax, Math.max(pMin, current))}
                                                onChange={e => handleParamChange(param.id, Number(e.target.value))}
                                                className="w-full h-1.5 accent-indigo-500 cursor-pointer"
                                            />
                                            <div className="flex justify-between text-[9px] text-muted-foreground/60 font-mono mt-1">
                                                <span>{pMin}</span>
                                                <span>{pMax}</span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* Çizgi Renk Ayarları */}
                    {selectedTemplate && (
                        <div className="bg-white dark:bg-zinc-800/50 rounded-xl border border-border overflow-hidden">
                            <div className="flex items-center gap-2 px-4 py-3 border-b border-border bg-muted/20">
                                <FaPalette className="text-indigo-500" />
                                <h3 className="font-bold text-sm">Çizgi Renkleri</h3>
                            </div>
                            <div className="p-4 flex gap-4">
                                <div className="flex-1">
                                    <label className={labelStyle}>Bıçak İzi (Cut)</label>
                                    <div className="flex items-center gap-2 bg-background border border-border rounded-lg p-1.5">
                                        <input type="color" value={cutColor} onChange={e => setCutColor(e.target.value)} className="w-8 h-8 rounded cursor-pointer border-0 p-0 bg-transparent" />
                                        <span className="text-xs font-mono text-muted-foreground uppercase">{cutColor}</span>
                                    </div>
                                </div>
                                <div className="flex-1">
                                    <label className={labelStyle}>Kırım İzi (Crease)</label>
                                    <div className="flex items-center gap-2 bg-background border border-border rounded-lg p-1.5">
                                        <input type="color" value={creaseColor} onChange={e => setCreaseColor(e.target.value)} className="w-8 h-8 rounded cursor-pointer border-0 p-0 bg-transparent" />
                                        <span className="text-xs font-mono text-muted-foreground uppercase">{creaseColor}</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                <div className="shrink-0 border-t border-border bg-card px-5 py-5 shadow-[0_-4px_15px_rgba(0,0,0,0.02)] space-y-2">
                    <button
                        onClick={handleExportPDF}
                        disabled={!selectedTemplate || isExportingPdf}
                        className="w-full shrink-0 py-3.5 rounded-lg text-[11px] font-black tracking-[0.15em] uppercase transition-all flex items-center justify-center gap-2 bg-indigo-500 text-white hover:bg-indigo-600 shadow-lg shadow-indigo-500/20 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {isExportingPdf ? <FaSpinner className="text-sm animate-spin" /> : <FaFilePdf className="text-sm" />} PDF İndir (1:1 Ölçek)
                    </button>
                    <button
                        onClick={handleExportSVG}
                        disabled={!selectedTemplate}
                        className="w-full shrink-0 py-3 rounded-lg text-[11px] font-black tracking-[0.15em] uppercase transition-all flex items-center justify-center gap-2 bg-background border border-border text-foreground hover:border-indigo-500 hover:text-indigo-500 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        <FaDownload className="text-sm" /> Vektör İndir (.SVG)
                    </button>
                </div>
            </div>
        </div>
    )
}