// apps/panel/app/(dashboard)/workspace/_tools/diecut-studio/_components/DiecutStudioApp.tsx
'use client'
import React, { useState, useMemo, useEffect, useRef } from 'react'
import { listTemplates, findIdByCode, saveTemplate } from '@/lib/diecut-store'
import { FaSave, FaTrash, FaCircle, FaTimes, FaBoxOpen, FaSpinner, FaCube, FaVectorSquare, FaProjectDiagram, FaFileImport, FaFileExport, FaSearch, FaRulerCombined, FaCut, FaEye, FaEyeSlash, FaChevronUp, FaChevronDown, FaCog, FaImage } from 'react-icons/fa'
import { toast } from 'sonner'
import DxfParser from 'dxf-parser'
import Diecut3DPreview, { supportsDiecut3DTemplate, type DielineFoldEdge, type DielineTextureSource } from '../../diecut/_components/Diecut3DPreview'
import { MAX_FOLD_ANGLE_DEGREES, PARAMETRIC_TEMPLATES, mergeParametricTemplateWithPersisted, type DiecutRigConfig, type FoldDirection } from '../../diecut/_data/parametricTemplates'
import { buildRigTopology, type RigHinge, type RigTopology } from '../../diecut/_lib/rigTopology'

// ─── 1. ÇEKİRDEK TİPLER (JSON GEOMETRİ MİMARİSİ) ─────────────────────────────
type TemplateParam = { id: string; label: string; default: number; min: number; max: number; step: number; name?: string; value?: number; }
type Node = { id: string; xForm: string; yForm: string; }
type Edge = { id: string; sourceId: string; targetId: string; type: 'cut' | 'crease' | 'perforation'; foldOrder?: number; foldAngle?: number; foldDirection?: FoldDirection; }

type DiecutTemplate = {
    id?: string;
    code: string;
    name: string;
    category: string;
    thumbnail: string;
    params: TemplateParam[];
    formula: { nodes: Node[]; edges: Edge[]; widthForm: string; heightForm: string; rig?: DiecutRigConfig; }
}

// ─── 2. GÜVENLİ MATEMATİK PARSERI VE FORMATLAMA ─────────────────────────────
// Parametrik şablon formülleri Math yardımcılarını (min/max/abs...) kullanır;
// scope'a eklenmezse `min(f/4,10)` gibi ifadeler 0'a çöker ve kulak/flap
// düğümleri görünmez olur.
const evaluateFormula = (formula: string, params: Record<string, number>): number => {
    try {
        if (!formula || !formula.trim()) return 0;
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

const formatDim = (n: number) => Number.isInteger(n) ? n.toString() : parseFloat(n.toFixed(1)).toString();
const ARTWORK_MAX_FILE_SIZE = 25 * 1024 * 1024;
const ARTWORK_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/svg+xml']);
const ARTWORK_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'svg']);
const PAPER_THICKNESS_OPTIONS = [
    { value: 0.3, label: '300gr Kuşe (0.3mm)' },
    { value: 0.45, label: 'Amerikan Bristol (0.45mm)' },
    { value: 1.5, label: 'E-Dalga Oluklu (1.5mm)' },
] as const;
const isSupportedArtworkFile = (file: File) => {
    const extension = file.name.toLowerCase().split('.').pop() ?? '';
    return ARTWORK_MIME_TYPES.has(file.type) || ARTWORK_EXTENSIONS.has(extension);
};

export default function DiecutStudioApp() {
    const canvasRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const artworkInputRef = useRef<HTMLInputElement>(null);
    const justLoadedRef = useRef(false);

    // ─── STATE YÖNETİMİ ──────────────────────────────────────────────────────
    const [templates, setTemplates] = useState<DiecutTemplate[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [activeTemplate, setActiveTemplate] = useState<DiecutTemplate | null>(null);

    const [paramValues, setParamValues] = useState<Record<string, number>>({});
    const [selection, setSelection] = useState<{ type: 'node' | 'edge' | null, id: string | null }>({ type: null, id: null });
    const [renderMode, setRenderMode] = useState<'2D' | '3D'>('2D');
    const [isSelectingRootFace, setIsSelectingRootFace] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [artworkSrc, setArtworkSrc] = useState<string | null>(null);
    const [artworkName, setArtworkName] = useState<string | null>(null);
    const [artworkCanvas, setArtworkCanvas] = useState<HTMLCanvasElement | null>(null);
    const [isArtworkLoading, setIsArtworkLoading] = useState(false);
    const [thickness, setThickness] = useState(0.45);

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

    // ─── GÖRÜNÜM VE ÖLÇÜLENDİRME AYARLARI ────────────────────────────────────
    const [isSettingsOpen, setIsSettingsOpen] = useState(true);
    const [showDims, setShowDims] = useState(true);
    const [dimFontSize, setDimFontSize] = useState(12);
    const [dimColor, setDimColor] = useState('#71717a');
    const [showNodes, setShowNodes] = useState(true);
    const [nodeSize, setNodeSize] = useState(4);
    const [edgeThickness, setEdgeThickness] = useState(1.5);

    // ─── ATOMİK TRANFORM STATE (SENKRON ZOOM & PAN) ──────────────────────────
    const [transform, setTransform] = useState({ zoom: 1, x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState(false);
    const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

    const handleArtworkUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (!file) return;
        if (!isSupportedArtworkFile(file)) {
            toast.error('Yalnızca PNG, JPG veya SVG artwork yükleyebilirsiniz.');
            return;
        }
        if (file.size === 0 || file.size > ARTWORK_MAX_FILE_SIZE) {
            toast.error('Artwork dosyası boş veya 25 MB sınırını aşıyor.');
            return;
        }
        setArtworkCanvas(null);
        setArtworkName(file.name);
        setIsArtworkLoading(true);
        setArtworkSrc(URL.createObjectURL(file));
    };

    const handleClearArtwork = () => {
        setArtworkSrc(null);
        setArtworkName(null);
        setArtworkCanvas(null);
        setIsArtworkLoading(false);
        if (artworkInputRef.current) artworkInputRef.current.value = '';
    };

    useEffect(() => () => {
        if (artworkSrc) URL.revokeObjectURL(artworkSrc);
    }, [artworkSrc]);

    // ─── BAŞLANGIÇ VERİ YÜKLEME ──────────────────────────────────────────────
    useEffect(() => {
        fetchTemplates();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const fetchTemplates = async () => {
        setIsLoading(true);
        try {
            const data = listTemplates();
            const normalizedData = (data || []).map(t => ({
                ...t,
                params: (t.params || []).map((p: any) => ({ ...p, label: p.label || p.name, default: p.default ?? p.value ?? 0 }))
            })) as DiecutTemplate[];
            // Parametrik (kod tanımlı) şablonlar aynı `code`lu statik DB
            // kayıtlarını ezer — DiecutApp ile aynı birleştirme kuralı.
            // Eşleşen DB satırının `id`'si korunur ki kaydetme update yapabilsin.
            const persistedByCode = new Map(normalizedData.map(template => [template.code, template]));
            const mergedParametricTemplates = PARAMETRIC_TEMPLATES.map(template =>
                mergeParametricTemplateWithPersisted(template, persistedByCode.get(template.code))
            );
            const parametricCodes = new Set(PARAMETRIC_TEMPLATES.map(template => template.code));
            setTemplates([
                ...mergedParametricTemplates,
                ...normalizedData.filter(template => !parametricCodes.has(template.code)),
            ]);
        } catch (err) {
            console.error("Şablon okuma hatası:", err);
            toast.error("Şablonlar yüklenirken bir hata oluştu.");
        }
        finally { setIsLoading(false); }
    };

    const uniqueCategories = useMemo(() => {
        const categories = new Set(templates.map(t => t.category).filter(Boolean));
        return Array.from(categories);
    }, [templates]);

    const filteredTemplates = useMemo(() => {
        return templates.filter(t => {
            const matchesSearch = t.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                t.code.toLowerCase().includes(searchTerm.toLowerCase());
            const matchesCategory = selectedCategory === null || t.category === selectedCategory;
            return matchesSearch && matchesCategory;
        });
    }, [templates, searchTerm, selectedCategory]);

    // ─── IMPORT / EXPORT FONKSİYONLARI ───────────────────────────────────────
    const handleExportTemplate = () => {
        if (!activeTemplate) return toast.error("Dışa aktarılacak aktif bir şablon yok.");
        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(activeTemplate, null, 2));
        const downloadAnchorNode = document.createElement('a');
        downloadAnchorNode.setAttribute("href", dataStr);
        downloadAnchorNode.setAttribute("download", `${activeTemplate.code || 'sablon'}.json`);
        document.body.appendChild(downloadAnchorNode);
        downloadAnchorNode.click();
        downloadAnchorNode.remove();
        toast.success("Şablon JSON olarak indirildi.");
    };

    const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const fileReader = new FileReader();
        fileReader.readAsText(file, "UTF-8");
        fileReader.onload = ev => {
            const fileContent = ev.target?.result as string;
            const ext = file.name.toLowerCase().split('.').pop();

            // ─── 1. JSON IMPORT ───
            if (ext === 'json') {
                try {
                    const parsed = JSON.parse(fileContent);
                    setActiveTemplate(parsed);
                    const defaults: Record<string, number> = {};
                    parsed.params?.forEach((p: TemplateParam) => defaults[p.id] = p.default);
                    setParamValues(defaults);
                    justLoadedRef.current = true;
                    toast.success(`${file.name} başarıyla içe aktarıldı!`);
                } catch (err) {
                    toast.error("JSON dosyası geçersiz veya bozuk.");
                }
            }
            // ─── 2. SVG IMPORT (MÜKEMMEL SÜRÜM) ───
            else if (ext === 'svg') {
                try {
                    const parser = new DOMParser();
                    const svgDoc = parser.parseFromString(fileContent, "image/svg+xml");

                    const newNodes: Node[] = [];
                    const newEdges: Edge[] = [];
                    const nodeMap = new Map<string, string>();

                    let nodeIdCounter = 1;
                    let edgeIdCounter = 1;

                    const getOrAddNodeId = (x: number, y: number) => {
                        const xRound = Math.round(x * 100) / 100;
                        const yRound = Math.round(y * 100) / 100;
                        const key = `${xRound},${yRound}`;
                        if (nodeMap.has(key)) return nodeMap.get(key)!;

                        const id = `n_${nodeIdCounter++}`;
                        nodeMap.set(key, id);
                        newNodes.push({ id, xForm: xRound.toString(), yForm: yRound.toString() });
                        return id;
                    };

                    const getEdgeTypeFromElement = (el: Element) => {
                        const stroke = (el.getAttribute('stroke') || '').toLowerCase().trim();
                        const idAttr = (el.getAttribute('id') || '').toLowerCase();
                        const classAttr = (el.getAttribute('class') || '').toLowerCase();

                        if (
                            stroke === 'yellow' || stroke === '#ffff00' || stroke === '#facc15' ||
                            stroke.includes('255,255,0') || idAttr.includes('crease') ||
                            idAttr.includes('pilyaj') || idAttr.includes('kırım') || classAttr.includes('kırım')
                        ) {
                            return 'crease';
                        }
                        if (stroke === 'orange' || stroke === '#f97316' || idAttr.includes('perf') || classAttr.includes('perf')) {
                            return 'perforation';
                        }
                        return 'cut';
                    };

                    // A. <line> Elemanlarını tara
                    const lines = svgDoc.getElementsByTagName('line');
                    for (let i = 0; i < lines.length; i++) {
                        const line = lines[i];
                        const x1 = parseFloat(line.getAttribute('x1') || '0');
                        const y1 = parseFloat(line.getAttribute('y1') || '0');
                        const x2 = parseFloat(line.getAttribute('x2') || '0');
                        const y2 = parseFloat(line.getAttribute('y2') || '0');
                        const type = getEdgeTypeFromElement(line);

                        const id1 = getOrAddNodeId(x1, y1);
                        const id2 = getOrAddNodeId(x2, y2);
                        if (id1 !== id2) newEdges.push({ id: `e_${edgeIdCounter++}`, sourceId: id1, targetId: id2, type });
                    }

                    // B. <polyline> ve <polygon> Elemanlarını tara
                    const processPoints = (elements: HTMLCollectionOf<SVGElement>, isClosed: boolean) => {
                        for (let i = 0; i < elements.length; i++) {
                            const el = elements[i];
                            const pointsStr = el.getAttribute('points') || '';
                            const coords = pointsStr.trim().split(/[\s,]+/).map(parseFloat).filter(n => !isNaN(n));
                            const type = getEdgeTypeFromElement(el);

                            const elNodes: string[] = [];
                            for (let j = 0; j < coords.length; j += 2) {
                                if (j + 1 < coords.length) elNodes.push(getOrAddNodeId(coords[j], coords[j + 1]));
                            }
                            for (let j = 0; j < elNodes.length - 1; j++) {
                                if (elNodes[j] !== elNodes[j + 1]) {
                                    newEdges.push({ id: `e_${edgeIdCounter++}`, sourceId: elNodes[j], targetId: elNodes[j + 1], type });
                                }
                            }
                            if (isClosed && elNodes.length > 2) {
                                const first = elNodes[0]; const last = elNodes[elNodes.length - 1];
                                if (first !== last) newEdges.push({ id: `e_${edgeIdCounter++}`, sourceId: last, targetId: first, type });
                            }
                        }
                    };
                    processPoints(svgDoc.getElementsByTagName('polyline') as any, false);
                    processPoints(svgDoc.getElementsByTagName('polygon') as any, true);

                    // C. <path> Elemanlarını tara
                    const paths = svgDoc.getElementsByTagName('path');
                    for (let i = 0; i < paths.length; i++) {
                        const path = paths[i];
                        const d = path.getAttribute('d') || '';
                        const type = getEdgeTypeFromElement(path);

                        const tokens = d.match(/([MLHVZmlhvz])|(-?\d*\.?\d+)/g) || [];
                        let currentX = 0; let currentY = 0;
                        let lastNodeId = ''; let firstNodeId = ''; let cmd = '';

                        for (let j = 0; j < tokens.length; j++) {
                            const t = tokens[j];
                            if (/[MLHVZmlhvz]/.test(t)) {
                                cmd = t;
                                if ((cmd === 'Z' || cmd === 'z') && firstNodeId && lastNodeId && firstNodeId !== lastNodeId) {
                                    newEdges.push({ id: `e_${edgeIdCounter++}`, sourceId: lastNodeId, targetId: firstNodeId, type });
                                }
                            } else {
                                if (cmd === 'M' || cmd === 'L') {
                                    const x = parseFloat(t); const y = parseFloat(tokens[++j] || '0');
                                    currentX = x; currentY = y;
                                    const id = getOrAddNodeId(x, y);
                                    if (!firstNodeId) firstNodeId = id;
                                    if (cmd === 'L' && lastNodeId && lastNodeId !== id) {
                                        newEdges.push({ id: `e_${edgeIdCounter++}`, sourceId: lastNodeId, targetId: id, type });
                                    }
                                    lastNodeId = id;
                                } else if (cmd === 'm' || cmd === 'l') {
                                    const dx = parseFloat(t); const dy = parseFloat(tokens[++j] || '0');
                                    currentX += dx; currentY += dy;
                                    const id = getOrAddNodeId(currentX, currentY);
                                    if (!firstNodeId) firstNodeId = id;
                                    if (lastNodeId && lastNodeId !== id) {
                                        newEdges.push({ id: `e_${edgeIdCounter++}`, sourceId: lastNodeId, targetId: id, type });
                                    }
                                    lastNodeId = id;
                                    if (cmd === 'm') cmd = 'l';
                                }
                            }
                        }
                    }

                    const importedTemplate: DiecutTemplate = {
                        id: undefined,
                        code: file.name.replace('.svg', '').toUpperCase().substring(0, 15),
                        name: file.name.replace('.svg', ''),
                        category: 'İçe Aktarılanlar',
                        thumbnail: '🎨',
                        params: [],
                        formula: { nodes: newNodes, edges: newEdges, widthForm: '', heightForm: '' }
                    };

                    setActiveTemplate(importedTemplate);
                    setParamValues({});
                    justLoadedRef.current = true;
                    toast.success(`${file.name} başarıyla SVG'den çözümlendi! ${newNodes.length} Nokta, ${newEdges.length} Çizgi yüklendi.`);
                } catch (err) {
                    console.error("SVG Parse Error:", err);
                    toast.error("SVG dosyası ayrıştırılamadı.");
                }
            }
            // ─── 3. DXF IMPORT ───
            else if (ext === 'dxf') {
                try {
                    const parser = new DxfParser();
                    const dxf = parser.parseSync(fileContent);

                    const newNodes: Node[] = [];
                    const newEdges: Edge[] = [];
                    const nodeMap = new Map<string, string>();

                    let nodeIdCounter = 1;
                    let edgeIdCounter = 1;

                    const getOrAddNodeId = (x: number, y: number) => {
                        const xRound = Math.round(x * 100) / 100;
                        const yRound = Math.round(y * 100) / 100;
                        const key = `${xRound},${yRound}`;

                        if (nodeMap.has(key)) return nodeMap.get(key)!;

                        const id = `n_${nodeIdCounter++}`;
                        nodeMap.set(key, id);
                        newNodes.push({ id, xForm: xRound.toString(), yForm: yRound.toString() });
                        return id;
                    };

                    dxf.entities.forEach((entity: any) => {
                        const layerName = (entity.layer || '').toLowerCase();
                        let actualColor = entity.color;

                        if (actualColor === undefined && (dxf as any).layers && (dxf as any).layers[entity.layer]) {
                            actualColor = (dxf as any).layers[entity.layer].color;
                        }

                        let edgeType: 'cut' | 'crease' | 'perforation' = 'cut';

                        if (
                            actualColor === 2 ||
                            layerName.includes('crease') ||
                            layerName.includes('pilyaj') ||
                            layerName.includes('kırım') ||
                            layerName.includes('kirim') ||
                            layerName.includes('kat') ||
                            layerName.includes('sarı') ||
                            layerName.includes('sari')
                        ) {
                            edgeType = 'crease';
                        }
                        else if (actualColor === 3 || layerName.includes('perf') || layerName.includes('perforaj')) {
                            edgeType = 'perforation';
                        }
                        else if (
                            actualColor === 1 ||
                            layerName.includes('cut') ||
                            layerName.includes('kesim') ||
                            layerName.includes('bıçak') ||
                            layerName.includes('bicak') ||
                            layerName.includes('kırmızı') ||
                            layerName.includes('kirmizi')
                        ) {
                            edgeType = 'cut';
                        }

                        if (entity.type === 'LINE') {
                            const v1 = entity.vertices[0];
                            const v2 = entity.vertices[1];
                            const id1 = getOrAddNodeId(v1.x, v1.y);
                            const id2 = getOrAddNodeId(v2.x, v2.y);

                            if (id1 !== id2) newEdges.push({ id: `e_${edgeIdCounter++}`, sourceId: id1, targetId: id2, type: edgeType });
                        }
                        else if (entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE') {
                            const vertices = entity.vertices;
                            for (let i = 0; i < vertices.length - 1; i++) {
                                const id1 = getOrAddNodeId(vertices[i].x, vertices[i].y);
                                const id2 = getOrAddNodeId(vertices[i + 1].x, vertices[i + 1].y);
                                if (id1 !== id2) newEdges.push({ id: `e_${edgeIdCounter++}`, sourceId: id1, targetId: id2, type: edgeType });
                            }
                            if (entity.shape || entity.closed) {
                                const idFirst = getOrAddNodeId(vertices[0].x, vertices[0].y);
                                const idLast = getOrAddNodeId(vertices[vertices.length - 1].x, vertices[vertices.length - 1].y);
                                if (idFirst !== idLast) newEdges.push({ id: `e_${edgeIdCounter++}`, sourceId: idLast, targetId: idFirst, type: edgeType });
                            }
                        }
                    });

                    const importedTemplate: DiecutTemplate = {
                        id: undefined,
                        code: file.name.replace('.dxf', '').toUpperCase().substring(0, 15),
                        name: file.name.replace('.dxf', ''),
                        category: 'İçe Aktarılanlar',
                        thumbnail: '📁',
                        params: [],
                        formula: { nodes: newNodes, edges: newEdges, widthForm: '', heightForm: '' }
                    };

                    setActiveTemplate(importedTemplate);
                    setParamValues({});
                    justLoadedRef.current = true;
                    toast.success(`${file.name} başarıyla DXF olarak çözümlendi! Toplam: ${newNodes.length} Nokta, ${newEdges.length} Çizgi.`);
                } catch (err) {
                    console.error("DXF Parse Error:", err);
                    toast.error("DXF dosyası okunamadı. Format bozuk veya desteklenmiyor olabilir.");
                }
            } else {
                toast.error("Lütfen sadece .json, .dxf veya .svg dosyası yükleyin.");
            }
        };
        e.target.value = '';
    };

    const handleSelectTemplate = (tpl: DiecutTemplate) => {
        setActiveTemplate(JSON.parse(JSON.stringify(tpl)));
        const defaults: Record<string, number> = {};
        tpl.params.forEach(p => defaults[p.id] = p.default);
        setParamValues(defaults);
        setSelection({ type: null, id: null });
        setIsSelectingRootFace(false);
        justLoadedRef.current = true;
        setIsModalOpen(false);
    };

    const handleSaveTemplate = async () => {
        if (!activeTemplate) {
            toast.error("Hata: Kaydedilecek şablon seçilmedi veya geçersiz.");
            return;
        }
        const templateToSave = activeTemplate;
        setIsSaving(true);
        try {
            const payload = {
                code: templateToSave.code,
                name: templateToSave.name,
                category: templateToSave.category,
                thumbnail: templateToSave.thumbnail,
                params: templateToSave.params,
                formula: templateToSave.formula,
            };

            // ID'siz (yerel/parametrik) şablonda aynı `code`lu kayıt aranır.
            const targetId = templateToSave.id ?? findIdByCode(templateToSave.code);
            const savedId = saveTemplate(payload, targetId);

            toast.success("Şablon başarıyla güncellendi!");
            setActiveTemplate(current => current?.code === templateToSave.code
                ? { ...current, id: savedId }
                : current
            );
            await fetchTemplates();
        } catch (err) {
            toast.error(`Kayıt başarısız oldu: ${err.message}`);
        } finally {
            setIsSaving(false);
        }
    };

    // ─── HESAPLANMIŞ KOORDİNATLAR (Processed Render) ─────────────────────────
    const processedRender = useMemo(() => {
        if (!activeTemplate || !activeTemplate.formula.nodes) return null;
        const { nodes, edges, widthForm, heightForm } = activeTemplate.formula;

        const calculatedNodes: Record<string, { x: number, y: number }> = {};
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

        nodes.forEach(n => {
            const xVal = evaluateFormula(n.xForm, paramValues);
            const yVal = evaluateFormula(n.yForm, paramValues);
            calculatedNodes[n.id] = { x: xVal, y: yVal };

            if (xVal < minX) minX = xVal;
            if (xVal > maxX) maxX = xVal;
            if (yVal < minY) minY = yVal;
            if (yVal > maxY) maxY = yVal;
        });

        const totalWidth = evaluateFormula(widthForm, paramValues) || (maxX - minX);
        const totalHeight = evaluateFormula(heightForm, paramValues) || (maxY - minY);
        const hasValidBounds = minX !== Infinity && maxX !== -Infinity;
        const boundingBox = hasValidBounds ? { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY } : null;

        const hLines: any[] = [];
        const vLines: any[] = [];

        edges.forEach(edge => {
            const s = calculatedNodes[edge.sourceId];
            const t = calculatedNodes[edge.targetId];
            if (!s || !t) return;
            const len = Math.sqrt(Math.pow(s.x - t.x, 2) + Math.pow(s.y - t.y, 2));
            if (len < 1) return;

            if (Math.abs(s.y - t.y) < 1) hLines.push({ x1: Math.min(s.x, t.x), x2: Math.max(s.x, t.x), y: (s.y + t.y) / 2, len: len });
            else if (Math.abs(s.x - t.x) < 1) vLines.push({ y1: Math.min(s.y, t.y), y2: Math.max(s.y, t.y), x: (s.x + t.x) / 2, len: len });
        });

        const yGroups = hLines.reduce<Record<string, { y: number, totalLen: number }>>((acc, line) => {
            const key = Math.round(line.y).toString();
            if (!acc[key]) acc[key] = { y: line.y, totalLen: 0 };
            acc[key].totalLen += line.len;
            return acc;
        }, {});

        const sortedYGroups = Object.values(yGroups).sort((a, b) => b.totalLen - a.totalLen);
        const mainY = sortedYGroups.length > 0 ? sortedYGroups[0].y : 0;

        const xCoordsSet = new Set<number>();
        hLines.filter(l => Math.abs(l.y - mainY) < 1).forEach(l => { xCoordsSet.add(Math.round(l.x1)); xCoordsSet.add(Math.round(l.x2)); });
        vLines.forEach(l => { if (l.y1 - 1 <= mainY && l.y2 + 1 >= mainY) xCoordsSet.add(Math.round(l.x)); });
        const xCoordsOnMainY = Array.from(xCoordsSet).sort((a, b) => a - b);

        const innerHorizontalDims: any[] = [];
        const seenHLens = new Set<string>();

        for (let i = 0; i < xCoordsOnMainY.length - 1; i++) {
            const len = xCoordsOnMainY[i + 1] - xCoordsOnMainY[i];
            if (len > 5) {
                const lenKey = Math.round(len).toString();
                const showText = !seenHLens.has(lenKey);
                seenHLens.add(lenKey);
                innerHorizontalDims.push({ x1: xCoordsOnMainY[i], x2: xCoordsOnMainY[i + 1], y: mainY, len: len, showText: showText });
            }
        }

        const xGroups = vLines.reduce<Record<string, { x: number, totalLen: number }>>((acc, line) => {
            const key = Math.round(line.x).toString();
            if (!acc[key]) acc[key] = { x: line.x, totalLen: 0 };
            acc[key].totalLen += line.len;
            return acc;
        }, {});

        const sortedXGroups = Object.values(xGroups).sort((a, b) => b.totalLen - a.totalLen);
        const maxVLen = sortedXGroups.length > 0 ? sortedXGroups[0].totalLen : 0;
        const majorXGroups = sortedXGroups.filter(g => g.totalLen >= maxVLen * 0.5).sort((a, b) => b.x - a.x);
        const mainX = majorXGroups.length > 0 ? majorXGroups[0].x : 0;

        const yCoordsSet = new Set<number>();
        vLines.filter(l => Math.abs(l.x - mainX) < 1).forEach(l => { yCoordsSet.add(Math.round(l.y1)); yCoordsSet.add(Math.round(l.y2)); });
        hLines.forEach(l => { if (l.x1 - 1 <= mainX && l.x2 + 1 >= mainX) yCoordsSet.add(Math.round(l.y)); });
        const yCoordsOnMainX = Array.from(yCoordsSet).sort((a, b) => a - b);

        const innerVerticalDims: any[] = [];
        const seenVLens = new Set<string>();

        for (let i = 0; i < yCoordsOnMainX.length - 1; i++) {
            const len = yCoordsOnMainX[i + 1] - yCoordsOnMainX[i];
            if (len > 5) {
                const lenKey = Math.round(len).toString();
                const showText = !seenVLens.has(lenKey);
                seenVLens.add(lenKey);
                innerVerticalDims.push({ x: mainX, y1: yCoordsOnMainX[i], y2: yCoordsOnMainX[i + 1], len: len, showText: showText });
            }
        }

        return { calculatedNodes, edges, nodes, totalWidth, totalHeight, boundingBox, innerHorizontalDims, innerVerticalDims };
    }, [activeTemplate, paramValues]);

    const artworkBoundsWidth = processedRender?.boundingBox?.w ?? 0;
    const artworkBoundsHeight = processedRender?.boundingBox?.h ?? 0;

    useEffect(() => {
        if (!artworkSrc || artworkBoundsWidth <= 0 || artworkBoundsHeight <= 0) {
            setArtworkCanvas(null);
            setIsArtworkLoading(false);
            return;
        }

        let cancelled = false;
        const image = new Image();
        setIsArtworkLoading(true);

        const fail = () => {
            if (cancelled) return;
            setArtworkCanvas(null);
            setArtworkName(null);
            setArtworkSrc(null);
            setIsArtworkLoading(false);
            toast.error('Artwork görseli yüklenemedi.');
        };

        image.onload = () => {
            if (cancelled || image.naturalWidth <= 0 || image.naturalHeight <= 0) {
                if (!cancelled) fail();
                return;
            }
            const canvas = document.createElement('canvas');
            const scale = Math.min(4, 4096 / artworkBoundsWidth, 4096 / artworkBoundsHeight);
            canvas.width = Math.max(1, Math.round(artworkBoundsWidth * scale));
            canvas.height = Math.max(1, Math.round(artworkBoundsHeight * scale));
            const context = canvas.getContext('2d');
            if (!context) {
                fail();
                return;
            }
            try {
                context.imageSmoothingEnabled = true;
                context.imageSmoothingQuality = 'high';
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
            } catch {
                fail();
                return;
            }
            if (cancelled) return;
            setArtworkCanvas(canvas);
            setIsArtworkLoading(false);
        };
        image.onerror = fail;
        image.src = artworkSrc;

        return () => {
            cancelled = true;
            image.onload = null;
            image.onerror = null;
        };
    }, [artworkSrc, artworkBoundsWidth, artworkBoundsHeight]);

    // Generic rig topolojisi: hesaplanmış düğümler + edge grafiği üzerinden
    // düzlemsel yüz/menteşe çıkarımı (saf fonksiyon — 3D önizleme ve kök yüz
    // seçim overlay'i bunu paylaşır).
    const activeFormulaEdges = activeTemplate?.formula.edges;
    const rigTopology = useMemo<RigTopology | null>(() => {
        if (!processedRender || !activeFormulaEdges) return null;
        const points = Object.entries(processedRender.calculatedNodes).map(([id, point]) => ({ id, x: point.x, y: point.y }));
        return buildRigTopology(points, activeFormulaEdges);
    }, [processedRender, activeFormulaEdges]);
    const hasGenericTopology = Boolean(rigTopology?.faces.length && rigTopology.hinges.length);

    // 3D önizleme için bıçak izi atlas kaynağı: yalnızca gerçek dieline
    // çizgileri taşınır — ölçü çizgileri, düğüm daireleri, seçim mavisi ve
    // katlama sırası etiketleri editör anotasyonudur, texture'a girmez.
    const dielineTextureSource = useMemo<DielineTextureSource | null>(() => {
        if (!processedRender?.boundingBox) return null;
        const { minX, minY, w, h } = processedRender.boundingBox;
        if (w <= 0 || h <= 0) return null;
        return {
            minX,
            minY,
            width: w,
            height: h,
            artworkCanvas: artworkCanvas ?? undefined,
            revision: artworkCanvas
                ? `${artworkSrc}:${artworkCanvas.width}x${artworkCanvas.height}`
                : artworkSrc ? `${artworkSrc}:loading` : 'no-artwork',
            edges: processedRender.edges
                .filter(edge => processedRender.calculatedNodes[edge.sourceId] && processedRender.calculatedNodes[edge.targetId])
                .map(edge => {
                    const source = processedRender.calculatedNodes[edge.sourceId];
                    const target = processedRender.calculatedNodes[edge.targetId];
                    return {
                        x1: source.x,
                        y1: source.y,
                        x2: target.x,
                        y2: target.y,
                        type: edge.type,
                        color: edge.type === 'cut' ? '#ef4444' : edge.type === 'perforation' ? '#f97316' : '#facc15',
                        lineWidth: edge.type === 'cut' ? edgeThickness : edgeThickness * 0.7,
                    };
                }),
        };
    }, [processedRender, edgeThickness, artworkCanvas, artworkSrc]);

    // ─── OTOMATİK EKRANA SIĞDIRMA (Auto-Fit) ─────────────────────────────────
    const handleFitToScreen = () => {
        if (!processedRender?.boundingBox || !canvasRef.current) return;
        const { minX, minY, w, h } = processedRender.boundingBox;
        const canvasW = canvasRef.current.clientWidth;
        const canvasH = canvasRef.current.clientHeight;

        if (w === 0 || h === 0) return;

        const scaleX = (canvasW * 0.8) / w;
        const scaleY = (canvasH * 0.8) / h;
        const newZoom = Math.max(0.1, Math.min(scaleX, scaleY, 5));

        const newPanX = (canvasW - w * newZoom) / 2 - minX * newZoom;
        const newPanY = (canvasH - h * newZoom) / 2 - minY * newZoom;

        setTransform({ zoom: newZoom, x: newPanX, y: newPanY });
    };

    useEffect(() => {
        if (justLoadedRef.current && processedRender?.boundingBox) {
            handleFitToScreen();
            justLoadedRef.current = false;
        }
    }, [processedRender]);


    // ─── GÜVENLİ VE AKILLI MOUSE-RELATIVE ZOOM & PAN MANTISI ─────────────────
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const onWheel = (e: WheelEvent) => {
            e.preventDefault();

            const rect = canvas.getBoundingClientRect();
            const mouseX = e.clientX - rect.left;
            const mouseY = e.clientY - rect.top;

            const delta = -e.deltaY;
            const zoomIntensity = 0.0015;
            const factor = Math.exp(delta * zoomIntensity);

            setTransform(prev => {
                const newZoom = Math.max(0.05, Math.min(prev.zoom * factor, 20));
                return {
                    zoom: newZoom,
                    x: mouseX - (mouseX - prev.x) * (newZoom / prev.zoom),
                    y: mouseY - (mouseY - prev.y) * (newZoom / prev.zoom)
                };
            });
        };
        canvas.addEventListener('wheel', onWheel, { passive: false });
        return () => canvas.removeEventListener('wheel', onWheel);
    }, []);

    const handleMouseDown = (e: React.MouseEvent) => {
        if (e.target instanceof SVGElement) e.preventDefault();
        setIsDragging(true);
        setDragStart({ x: e.clientX, y: e.clientY });
    };

    const handleMouseMove = (e: React.MouseEvent) => {
        if (!isDragging) return;
        const dx = e.clientX - dragStart.x;
        const dy = e.clientY - dragStart.y;

        setTransform(prev => ({ ...prev, x: prev.x + dx, y: prev.y + dy }));
        setDragStart({ x: e.clientX, y: e.clientY });
    };

    const handleMouseUp = () => setIsDragging(false);
    const handleCanvasClick = () => setSelection({ type: null, id: null });


    // ─── CRUD (DÜZENLEME) İŞLEMLERİ ──────────────────────────────────────────
    const updateActiveNode = (id: string, key: keyof Node, value: string) => {
        if (!activeTemplate) return;
        setActiveTemplate({ ...activeTemplate, formula: { ...activeTemplate.formula, nodes: activeTemplate.formula.nodes.map(n => n.id === id ? { ...n, [key]: value } : n) } });
    };

    const updateActiveEdge = (id: string, key: keyof Edge, value: any) => {
        if (!activeTemplate) return;
        setActiveTemplate({ ...activeTemplate, formula: { ...activeTemplate.formula, edges: activeTemplate.formula.edges.map(e => e.id === id ? { ...e, [key]: value } : e) } });
    };

    // ─── GENERIC RIG (GRAPH RIG) YÖNETİMİ ────────────────────────────────────
    // Rig config formula JSON'una gömülür; handleSaveTemplate ayrıca iş gerekmez.
    const handleEnableGenericRig = () => {
        if (!rigTopology?.defaultRootFaceId || rigTopology.hinges.length === 0) {
            toast.error('Otomatik rig için kapalı yüzler ve en az bir pilyaj menteşesi gerekli.');
            return;
        }
        const defaultRootFaceId = rigTopology.defaultRootFaceId;
        setActiveTemplate(prev => {
            if (!prev) return prev;
            const configuredRoot = prev.formula.rig?.rootFaceId;
            const rootFaceId = configuredRoot && rigTopology.faces.some(face => face.id === configuredRoot)
                ? configuredRoot
                : defaultRootFaceId;
            return { ...prev, formula: { ...prev.formula, rig: { version: 1, enabled: true, rootFaceId } } };
        });
        setIsSelectingRootFace(true);
        setRenderMode('2D');
        toast.success('Otomatik rig etkin — canvas üzerinde sabit ana panele (kök yüze) tıklayın.');
    };

    // Kök yüz seçimi yalnızca 2D canvas overlay'inde tıklanabilir — moda
    // girerken 2D'ye dönülür ki kullanıcı tıklanabilir yüzleri görsün.
    const handleToggleRootFaceSelection = () => {
        setIsSelectingRootFace(prev => {
            if (!prev) setRenderMode('2D');
            return !prev;
        });
    };

    // Kod rig'i olan şablonlarda generic rig'i kapatıp fallback'e döner.
    const handleDisableGenericRig = () => {
        setActiveTemplate(prev => {
            if (!prev?.formula.rig) return prev;
            return { ...prev, formula: { ...prev.formula, rig: { ...prev.formula.rig, enabled: false } } };
        });
        setIsSelectingRootFace(false);
    };

    const handleSelectRootFace = (faceId: string) => {
        setActiveTemplate(prev => {
            if (!prev) return prev;
            return { ...prev, formula: { ...prev.formula, rig: { version: 1, enabled: true, rootFaceId: faceId } } };
        });
        setIsSelectingRootFace(false);
        toast.success('Ana panel (kök yüz) güncellendi.');
    };

    // Manuel menteşe hiyerarşisi: seçilen child'ın diğer ucu parent olur.
    // Seçim generic rig'i etkinleştirir — kod rig'li şablonlar da ezilebilir.
    const handleSetHingeChild = (hinge: RigHinge, childFaceId: string) => {
        setActiveTemplate(prev => {
            if (!prev) return prev;
            const overrides = { ...(prev.formula.rig?.hingeOverrides ?? {}) };
            const existingRig = prev.formula.rig;
            if (!childFaceId) {
                delete overrides[hinge.id];
                if (!existingRig) return prev;
                const nextRig: DiecutRigConfig = { ...existingRig };
                if (Object.keys(overrides).length > 0) nextRig.hingeOverrides = overrides;
                else delete nextRig.hingeOverrides;
                return { ...prev, formula: { ...prev.formula, rig: nextRig } };
            }
            if (!hinge.faceIds.includes(childFaceId)) return prev;
            const parentFaceId = hinge.faceIds[0] === childFaceId ? hinge.faceIds[1] : hinge.faceIds[0];
            overrides[hinge.id] = { parentFaceId, childFaceId };
            return {
                ...prev,
                formula: {
                    ...prev.formula,
                    rig: {
                        version: 1,
                        enabled: true,
                        rootFaceId: existingRig?.rootFaceId ?? rigTopology?.defaultRootFaceId ?? undefined,
                        hingeOverrides: overrides,
                    },
                },
            };
        });
    };

    const deleteSelection = () => {
        if (!activeTemplate || !selection.id) return;
        if (selection.type === 'node') {
            setActiveTemplate({ ...activeTemplate, formula: { ...activeTemplate.formula, nodes: activeTemplate.formula.nodes.filter(n => n.id !== selection.id), edges: activeTemplate.formula.edges.filter(e => e.sourceId !== selection.id && e.targetId !== selection.id) } });
            toast.info("Nokta silindi.");
        } else if (selection.type === 'edge') {
            setActiveTemplate({ ...activeTemplate, formula: { ...activeTemplate.formula, edges: activeTemplate.formula.edges.filter(e => e.id !== selection.id) } });
            toast.info("Çizgi silindi.");
        }
        setSelection({ type: null, id: null });
    };

    const addNewNode = () => {
        if (!activeTemplate) return;
        const newNodeId = `n_${Date.now().toString().slice(-4)}`;
        setActiveTemplate({ ...activeTemplate, formula: { ...activeTemplate.formula, nodes: [...activeTemplate.formula.nodes, { id: newNodeId, xForm: '0', yForm: '0' }] } });
        setSelection({ type: 'node', id: newNodeId });
    };

    const addNewEdge = () => {
        if (!activeTemplate || activeTemplate.formula.nodes.length < 2) return toast.warning("Çizgi eklemek için en az 2 nokta olmalıdır!");
        const newEdgeId = `e_${Date.now().toString().slice(-4)}`;
        setActiveTemplate({ ...activeTemplate, formula: { ...activeTemplate.formula, edges: [...activeTemplate.formula.edges, { id: newEdgeId, sourceId: activeTemplate.formula.nodes[0].id, targetId: activeTemplate.formula.nodes[1].id, type: 'cut' }] } });
        setSelection({ type: 'edge', id: newEdgeId });
    };

    const addNewParam = () => {
        if (!activeTemplate) return;
        const newParamId = `v${activeTemplate.params.length + 1}`;
        setActiveTemplate({ ...activeTemplate, params: [...activeTemplate.params, { id: newParamId, label: 'Yeni Ölçü', default: 50, min: 10, max: 500, step: 1 }] });
        setParamValues(prev => ({ ...prev, [newParamId]: 50 }));
        toast.success("Yeni ölçü eklendi.");
    };

    const updateParamDef = (id: string, key: keyof TemplateParam, value: any) => {
        if (!activeTemplate) return;
        setActiveTemplate({ ...activeTemplate, params: activeTemplate.params.map(p => p.id === id ? { ...p, [key]: value } : p) });
    };

    const deleteParam = (id: string) => {
        if (!activeTemplate) return;
        setActiveTemplate({ ...activeTemplate, params: activeTemplate.params.filter(p => p.id !== id) });
        toast.info("Ölçü silindi.");
    };

    const inputBase = "w-full bg-muted/50 border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-indigo-500 font-mono transition-colors";
    const labelBase = "block text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1.5";

    const selectedNode = selection.type === 'node' ? activeTemplate?.formula.nodes.find(n => n.id === selection.id) : null;
    const selectedEdge = selection.type === 'edge' ? activeTemplate?.formula.edges.find(e => e.id === selection.id) : null;
    // Seçili pilyajın ürettiği menteşeler (aynı edge birden fazla segmente bölünebilir).
    const selectedEdgeHinges = selection.type === 'edge' && selectedEdge
        ? (rigTopology?.hinges.filter(hinge => hinge.edgeId === selectedEdge.id) ?? [])
        : [];

    // Kod rig'i (FEFCO-0201/0401) veya geçerli graph topolojisi 3D desteği verir.
    const hasExplicitCodeRig = supportsDiecut3DTemplate(activeTemplate?.code);
    const activeTemplateSupports3D = supportsDiecut3DTemplate(activeTemplate?.code, hasGenericTopology);
    const hasRequired3DParams = ['w', 'h', 'd'].every(id => paramValues[id] !== undefined);
    // Generic rig için w/h/d şart değildir — topoloji geometrisi yeterlidir;
    // w/h/d yalnızca kod rig'i (0201/0401) fallback'i için gereklidir.
    const canPreview3D = Boolean(
        activeTemplate && activeTemplateSupports3D && (hasGenericTopology || hasRequired3DParams)
    );

    // Pilyaj edge'lerinin fold metaverisi 3D rig'e canlı taşınır —
    // updateActiveEdge ile yapılan değişiklik kaydetmeden animasyona yansır.
    const foldEdges = useMemo<DielineFoldEdge[]>(() =>
        (activeTemplate?.formula.edges ?? [])
            .filter(edge => edge.type === 'crease')
            .map(({ id, sourceId, targetId, foldOrder, foldAngle, foldDirection }) => ({ id, sourceId, targetId, foldOrder, foldAngle, foldDirection })),
    [activeTemplate?.formula.edges]);

    return (
        <div className="flex-1 w-full h-full min-h-0 flex bg-background overflow-hidden">
            <input type="file" accept=".json,.dxf,.svg" className="hidden" ref={fileInputRef} onChange={handleImportFile} />
            <input
                type="file"
                accept="image/png,image/jpeg,image/svg+xml,.png,.jpg,.jpeg,.svg"
                className="hidden"
                ref={artworkInputRef}
                onChange={handleArtworkUpload}
            />

            {/* ─── MODAL: ŞABLON SEÇİMİ ─────────────────────────────────────────── */}
            {isModalOpen && (
                <div className="absolute w-full h-full inset-0 z-[100] flex items-center justify-center p-4 overflow-y-auto bg-zinc-950/60 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="w-full h-full max-w-3xl max-h-[70vh] bg-background border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden">
                        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted/10 shrink-0">
                            <div>
                                <h2 className="text-lg font-bold">Kayıtlı Şablonlar</h2>
                                <p className="text-xs text-muted-foreground">Düzenlemek veya referans almak için bir şablon seçin.</p>
                            </div>
                            <button onClick={() => setIsModalOpen(false)} className="p-2 hover:bg-muted rounded-lg text-muted-foreground transition-colors"><FaTimes size={18} /></button>
                        </div>
                        <div className="px-6 py-3 border-b border-border shrink-0">
                            <div className="relative">
                                <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={12} />
                                <input type="text" placeholder="Şablon Kodu veya Adı ile ara..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="w-full pl-8 pr-3 py-2 bg-muted/30 border border-border rounded-lg text-sm focus:outline-none focus:border-indigo-500" />
                            </div>
                        </div>
                        <div className="flex flex-1 overflow-hidden">
                            <div className="w-48 bg-muted/5 border-r border-border flex flex-col overflow-y-auto shrink-0">
                                <button onClick={() => setSelectedCategory(null)} className={`px-4 py-3 text-left text-xs font-bold border-b border-border transition-colors ${selectedCategory === null ? 'bg-indigo-500/10 text-indigo-600 border-l-2 border-l-indigo-500' : 'hover:bg-muted/50 text-muted-foreground border-l-2 border-l-transparent'}`}>Tümü</button>
                                {uniqueCategories.map(cat => (
                                    <button key={cat} onClick={() => setSelectedCategory(cat)} className={`px-4 py-3 text-left text-xs font-bold border-b border-border transition-colors ${selectedCategory === cat ? 'bg-indigo-500/10 text-indigo-600 border-l-2 border-l-indigo-500' : 'hover:bg-muted/50 text-muted-foreground border-l-2 border-l-transparent'}`}>{cat}</button>
                                ))}
                            </div>
                            <div className="flex-1 p-5 overflow-y-auto bg-zinc-50/50 dark:bg-zinc-900/20">
                                {isLoading ? (
                                    <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
                                        <FaSpinner className="animate-spin text-4xl mb-4 text-indigo-500" />
                                        <p className="text-sm font-bold">Yükleniyor...</p>
                                    </div>
                                ) : filteredTemplates.length === 0 ? (
                                    <div className="text-center text-muted-foreground py-8 text-sm">Şablon bulunamadı.</div>
                                ) : (
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                                        {filteredTemplates.map(tpl => (
                                            <div key={tpl.id || tpl.code} onClick={() => handleSelectTemplate(tpl)} className="group cursor-pointer bg-card border border-border rounded-lg overflow-hidden hover:border-indigo-500 hover:shadow-md transition-all flex flex-col">
                                                <div className="h-16 bg-muted/30 flex items-center justify-center text-3xl border-b border-border group-hover:bg-indigo-500/5">{tpl.thumbnail}</div>
                                                <div className="p-3 flex-1 flex flex-col">
                                                    <span className="text-[9px] font-black tracking-widest text-indigo-500 mb-0.5 truncate">{tpl.code}</span>
                                                    <h3 className="text-xs font-bold leading-tight line-clamp-2" title={tpl.name}>{tpl.name}</h3>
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

            {/* ─── SOL PANEL ──────────────────────────────────────────────────────── */}
            <div className="w-[340px] shrink-0 border-r border-border bg-card flex flex-col h-full overflow-hidden z-10 shadow-xl relative">
                <div className="p-4 border-b border-border flex items-center justify-between bg-muted/20">
                    <h2 className="font-bold flex items-center gap-2 text-sm"><FaRulerCombined className="text-indigo-500" /> Şablon & Ölçüler</h2>
                    <div className="flex gap-2">
                        <button onClick={() => fileInputRef.current?.click()} title="Dosya İçe Aktar (.json, .dxf, .svg)" className="text-[10px] bg-emerald-500/10 text-emerald-600 px-2 py-1.5 rounded hover:bg-emerald-500 hover:text-white transition-colors flex items-center gap-1"><FaFileImport /> Aktar</button>
                        <button onClick={() => setIsModalOpen(true)} className="text-[10px] bg-indigo-500/10 text-indigo-600 px-2 py-1.5 rounded hover:bg-indigo-500 hover:text-white transition-colors flex items-center gap-1"><FaBoxOpen /> Yükle</button>
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-6">
                    {!activeTemplate ? (
                        <div className="text-center p-6 border-2 border-dashed border-border rounded-xl text-muted-foreground text-sm flex flex-col gap-3">
                            <p>Şablon seçilmedi.</p>
                            <button onClick={() => setIsModalOpen(true)} className="w-full py-2 bg-indigo-500/10 text-indigo-600 rounded-lg text-xs font-bold hover:bg-indigo-500 hover:text-white transition-all">Kayıtlı Şablonlardan Yükle</button>
                            <button onClick={() => fileInputRef.current?.click()} className="w-full py-2 bg-emerald-500/10 text-emerald-600 rounded-lg text-xs font-bold hover:bg-emerald-500 hover:text-white transition-all">Dosya İçe Aktar (SVG/DXF)</button>
                        </div>
                    ) : (
                        <>
                            <div className="space-y-3 pb-5 border-b border-border">
                                <h3 className="text-[10px] font-black text-indigo-500 uppercase tracking-widest mb-2 flex items-center gap-2"><FaProjectDiagram /> Şablon Bilgileri</h3>
                                <div><label className={labelBase}>Kod (Örn: FEFCO-0201)</label><input type="text" value={activeTemplate.code} onChange={e => setActiveTemplate({ ...activeTemplate, code: e.target.value })} className={inputBase} /></div>
                                <div><label className={labelBase}>Şablon Adı</label><input type="text" value={activeTemplate.name} onChange={e => setActiveTemplate({ ...activeTemplate, name: e.target.value })} className={inputBase} /></div>
                                <div><label className={labelBase}>Kategori</label><input type="text" value={activeTemplate.category} onChange={e => setActiveTemplate({ ...activeTemplate, category: e.target.value })} className={inputBase} /></div>
                            </div>

                            <div className="space-y-3 pb-5 border-b border-border">
                                <h3 className="text-[10px] font-black text-indigo-500 uppercase tracking-widest mb-2 flex items-center gap-2"><FaImage /> Artwork</h3>
                                <div className="p-3 bg-muted/10 border border-border rounded-xl space-y-3">
                                    {artworkName ? (
                                        <div className="flex items-center gap-2 min-w-0">
                                            {isArtworkLoading ? <FaSpinner className="animate-spin shrink-0 text-indigo-500" /> : <FaImage className="shrink-0 text-emerald-500" />}
                                            <span className="text-[10px] font-medium truncate" title={artworkName}>{artworkName}</span>
                                        </div>
                                    ) : (
                                        <p className="text-[10px] text-muted-foreground leading-snug">PNG, JPG veya SVG tasarımını tam dieline atlasına yerleştirin.</p>
                                    )}
                                    <div className="grid grid-cols-2 gap-2">
                                        <button type="button" onClick={() => artworkInputRef.current?.click()} className="py-2 rounded-lg text-[10px] font-bold border border-indigo-500/30 bg-indigo-500/10 text-indigo-600 hover:bg-indigo-500 hover:text-white transition-colors">
                                            {artworkName ? 'Değiştir' : 'Artwork Yükle'}
                                        </button>
                                        <button type="button" onClick={handleClearArtwork} disabled={!artworkSrc} className="py-2 rounded-lg text-[10px] font-bold border border-border text-muted-foreground hover:bg-red-500/10 hover:text-red-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                                            Kaldır
                                        </button>
                                    </div>
                                    <p className="text-[9px] text-muted-foreground leading-snug">Maksimum 25 MB. Görsel atlas sınırlarına esnetilir; kesim ve pilyaj çizgileri üstte kalır.</p>
                                </div>
                            </div>

                            <div className="space-y-3 pb-5 border-b border-border">
                                <h3 className="text-[10px] font-black text-indigo-500 uppercase tracking-widest mb-2 flex items-center gap-2"><FaRulerCombined /> Kağıt Tipi & Kalınlık</h3>
                                <select value={thickness} onChange={event => setThickness(Number(event.target.value))} className={`${inputBase} cursor-pointer`}>
                                    {PAPER_THICKNESS_OPTIONS.map(option => (
                                        <option key={option.value} value={option.value}>{option.label}</option>
                                    ))}
                                </select>
                                <p className="text-[9px] text-muted-foreground">Aktif kalınlık: {thickness} mm</p>
                            </div>

                            {/* ─── 3D RIG (GENERIC GRAPH RIG) ─── */}
                            <div className="space-y-3 pb-5 border-b border-border">
                                <h3 className="text-[10px] font-black text-indigo-500 uppercase tracking-widest mb-2 flex items-center gap-2"><FaCube /> 3D Rig</h3>
                                <div className="p-3 bg-muted/10 border border-border rounded-xl space-y-2">
                                    <div className="flex items-center justify-between text-[10px] font-bold">
                                        <span className="text-muted-foreground uppercase tracking-wider">Durum</span>
                                        <span className={activeTemplate.formula.rig?.enabled ? 'text-emerald-500' : 'text-indigo-500'}>
                                            {activeTemplate.formula.rig?.enabled
                                                ? 'Otomatik Graph Rig'
                                                : hasExplicitCodeRig ? 'Kod Rigi (Fallback)' : 'Otomatik Önizleme'}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between text-[10px] font-mono text-muted-foreground">
                                        <span>Yüz: {rigTopology?.faces.length ?? 0}</span>
                                        <span>Menteşe: {rigTopology?.hinges.length ?? 0}</span>
                                    </div>
                                    {rigTopology?.warnings.slice(0, 2).map((warning, index) => (
                                        <p key={index} className="text-[9px] text-amber-600 dark:text-amber-400 leading-snug">⚠ {warning}</p>
                                    ))}
                                    <button onClick={handleEnableGenericRig} className="w-full py-2 rounded-lg text-[10px] font-bold border border-indigo-500/30 bg-indigo-500/10 text-indigo-600 hover:bg-indigo-500 hover:text-white transition-colors">
                                        Otomatik Rig Oluştur / Yenile
                                    </button>
                                    <button
                                        onClick={handleToggleRootFaceSelection}
                                        disabled={!rigTopology?.faces.length}
                                        className="w-full py-2 rounded-lg text-[10px] font-bold border border-border hover:bg-muted text-muted-foreground transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                        {isSelectingRootFace ? "Canvas'ta Bir Yüze Tıklayın" : 'Ana Panel Seç'}
                                    </button>
                                    {hasExplicitCodeRig && activeTemplate.formula.rig?.enabled && (
                                        <button onClick={handleDisableGenericRig} className="w-full py-2 rounded-lg text-[10px] font-bold border border-border hover:bg-muted text-muted-foreground transition-colors">
                                            Kod Rigine Dön
                                        </button>
                                    )}
                                </div>
                            </div>

                            <div className="space-y-3">
                                <div className="flex items-center justify-between mb-2">
                                    <h3 className="text-[10px] font-black text-indigo-500 uppercase tracking-widest flex items-center gap-2"><FaRulerCombined /> Değişkenler</h3>
                                    <button onClick={addNewParam} className="text-[10px] font-bold text-emerald-500 hover:bg-emerald-500/10 px-2 py-1 rounded transition-colors">+ Ölçü Ekle</button>
                                </div>
                                {activeTemplate.params.map((param) => (
                                    <div key={param.id} className="p-3 bg-muted/10 border border-border rounded-xl space-y-3 relative group">
                                        <button onClick={() => deleteParam(param.id)} className="absolute top-2 right-2 text-muted-foreground hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"><FaTimes size={12} /></button>
                                        <div>
                                            <div className="flex justify-between items-center mb-1">
                                                <label className="text-xs font-bold uppercase tracking-wider">{param.label} <span className="text-indigo-500">({param.id})</span></label>
                                                <span className="text-[10px] font-mono font-bold bg-muted px-2 py-0.5 rounded">{paramValues[param.id] || param.default} mm</span>
                                            </div>
                                            <input type="range" min={param.min} max={param.max} step={param.step} value={paramValues[param.id] || param.default} onChange={e => setParamValues(prev => ({ ...prev, [param.id]: Number(e.target.value) }))} className="w-full accent-indigo-500" />
                                        </div>
                                        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/50">
                                            <div><label className={labelBase}>ID (Değişken)</label><input type="text" value={param.id} onChange={e => updateParamDef(param.id, 'id', e.target.value)} className={`${inputBase} px-2 py-1 text-xs text-indigo-500 font-bold`} /></div>
                                            <div><label className={labelBase}>Etiket İsim</label><input type="text" value={param.label} onChange={e => updateParamDef(param.id, 'label', e.target.value)} className={`${inputBase} px-2 py-1 text-xs`} /></div>
                                            <div><label className={labelBase}>Minimum</label><input type="number" value={param.min} onChange={e => updateParamDef(param.id, 'min', Number(e.target.value))} className={`${inputBase} px-2 py-1 text-xs`} /></div>
                                            <div><label className={labelBase}>Maksimum</label><input type="number" value={param.max} onChange={e => updateParamDef(param.id, 'max', Number(e.target.value))} className={`${inputBase} px-2 py-1 text-xs`} /></div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </div>

                <div className="p-4 border-t border-border bg-card shrink-0 shadow-[0_-4px_15px_rgba(0,0,0,0.02)]">
                    <button onClick={handleSaveTemplate} disabled={!activeTemplate || isSaving} className="w-full py-3.5 rounded-lg text-xs font-black uppercase tracking-widest bg-indigo-500 text-white hover:bg-indigo-600 disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/20 transition-all">
                        {isSaving ? <FaSpinner className="animate-spin" /> : <FaSave />} {isSaving ? 'Kaydediliyor...' : 'Kaydet'}
                    </button>
                </div>
            </div>

            {/* ─── ORTA PANEL: DEVASA CANVAS VE TOOLTİP ──────────────────────────── */}
            <div
                ref={canvasRef}
                className="flex-1 flex flex-col relative bg-zinc-100 dark:bg-zinc-950 overflow-hidden cursor-grab active:cursor-grabbing select-none"
                onClick={handleCanvasClick}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={handleMouseUp}
            >

                {/* ─── GÖRÜNÜM AYARLARI MENÜSÜ (SOL ÜST) ─── */}
                {activeTemplate && (
                    <div className="absolute top-4 left-4 z-20 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border border-border rounded-xl shadow-lg flex flex-col min-w-[200px] overflow-hidden" onMouseDown={e => e.stopPropagation()}>
                        <div
                            className="p-3 bg-muted/30 text-[10px] uppercase font-black tracking-widest text-indigo-500 flex items-center justify-between cursor-pointer hover:bg-muted/50 transition-colors"
                            onClick={() => setIsSettingsOpen(!isSettingsOpen)}
                        >
                            <span className="flex items-center gap-1.5"><FaCog /> Görünüm Ayarları</span>
                            {isSettingsOpen ? <FaChevronUp size={10} /> : <FaChevronDown size={10} />}
                        </div>

                        {isSettingsOpen && (
                            <div className="p-3 flex flex-col gap-4 border-t border-border/50">
                                {/* Ölçüler */}
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[10px] font-bold text-foreground">ÖLÇÜLER</span>
                                        <button onClick={() => setShowDims(!showDims)} className="text-muted-foreground hover:text-foreground transition-colors">
                                            {showDims ? <FaEye size={12} /> : <FaEyeSlash size={12} />}
                                        </button>
                                    </div>
                                    {showDims && (
                                        <>
                                            <div className="flex items-center justify-between gap-3">
                                                <label className="text-[10px] font-bold text-muted-foreground">Yazı Boyutu</label>
                                                <div className="flex items-center gap-1.5">
                                                    <input type="range" min="8" max="32" value={dimFontSize} onChange={e => setDimFontSize(Number(e.target.value))} className="w-16 accent-indigo-500" />
                                                    <span className="text-[10px] font-mono font-bold w-4 text-right">{dimFontSize}</span>
                                                </div>
                                            </div>
                                            <div className="flex items-center justify-between gap-3">
                                                <label className="text-[10px] font-bold text-muted-foreground">Renk</label>
                                                <input type="color" value={dimColor} onChange={e => setDimColor(e.target.value)} className="w-6 h-4 p-0 border-0 rounded cursor-pointer" />
                                            </div>
                                        </>
                                    )}
                                </div>

                                {/* Çizgiler */}
                                <div className="space-y-2 pt-3 border-t border-border/50">
                                    <span className="text-[10px] font-bold text-foreground">ÇİZGİLER</span>
                                    <div className="flex items-center justify-between gap-3">
                                        <label className="text-[10px] font-bold text-muted-foreground">Kalınlık</label>
                                        <div className="flex items-center gap-1.5">
                                            <input type="range" min="0.5" max="8" step="0.5" value={edgeThickness} onChange={e => setEdgeThickness(Number(e.target.value))} className="w-16 accent-indigo-500" />
                                            <span className="text-[10px] font-mono font-bold w-4 text-right">{edgeThickness}</span>
                                        </div>
                                    </div>
                                </div>

                                {/* Noktalar */}
                                <div className="space-y-2 pt-3 border-t border-border/50">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[10px] font-bold text-foreground">NOKTALAR (DÜĞÜM)</span>
                                        <button onClick={() => setShowNodes(!showNodes)} className="text-muted-foreground hover:text-foreground transition-colors">
                                            {showNodes ? <FaEye size={12} /> : <FaEyeSlash size={12} />}
                                        </button>
                                    </div>
                                    {showNodes && (
                                        <div className="flex items-center justify-between gap-3">
                                            <label className="text-[10px] font-bold text-muted-foreground">Boyut</label>
                                            <div className="flex items-center gap-1.5">
                                                <input type="range" min="1" max="15" step="1" value={nodeSize} onChange={e => setNodeSize(Number(e.target.value))} className="w-16 accent-indigo-500" />
                                                <span className="text-[10px] font-mono font-bold w-4 text-right">{nodeSize}</span>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* TOOLBAR */}
                <div className="absolute top-4 right-4 z-10 flex gap-2">
                    <button onClick={() => fileInputRef.current?.click()} className="bg-white dark:bg-zinc-800 text-foreground px-3 py-1.5 rounded-md text-xs font-bold shadow-sm hover:text-indigo-500 transition-colors flex items-center gap-2"><FaFileImport className="text-[12px]" /> Aktar</button>
                    {activeTemplate && <button onClick={handleExportTemplate} className="bg-white dark:bg-zinc-800 text-foreground px-3 py-1.5 rounded-md text-xs font-bold shadow-sm hover:text-indigo-500 transition-colors flex items-center gap-2 mr-4"><FaFileExport className="text-[12px]" /> JSON İndir</button>}
                    {activeTemplate && (
                        <>
                            <button onClick={(e) => { e.stopPropagation(); addNewNode(); }} className="bg-white dark:bg-zinc-800 text-foreground px-3 py-1.5 rounded-md text-xs font-bold shadow-sm hover:text-indigo-500 transition-colors flex items-center gap-2"><FaCircle className="text-[10px]" /> Nokta Ekle</button>
                            <button onClick={(e) => { e.stopPropagation(); addNewEdge(); }} className="bg-white dark:bg-zinc-800 text-foreground px-3 py-1.5 rounded-md text-xs font-bold shadow-sm hover:text-indigo-500 transition-colors flex items-center gap-2 mr-4"><FaCut className="text-[10px]" /> Çizgi Ekle</button>
                        </>
                    )}
                    <button onClick={(e) => { e.stopPropagation(); handleFitToScreen(); }} className="bg-white dark:bg-zinc-800 text-indigo-500 px-3 py-1.5 rounded-md text-xs font-bold shadow-sm hover:bg-muted border border-indigo-500/20">Sığdır</button>
                    <button onClick={(e) => { e.stopPropagation(); setRenderMode('2D'); }} className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-bold transition-all ${renderMode === '2D' ? 'bg-indigo-500 text-white shadow' : 'bg-white dark:bg-zinc-800 text-muted-foreground shadow-sm'}`}><FaVectorSquare /> 2D</button>
                    <button onClick={(e) => { e.stopPropagation(); setRenderMode('3D'); }} className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-bold transition-all ${renderMode === '3D' ? 'bg-indigo-500 text-white shadow' : 'bg-white dark:bg-zinc-800 text-muted-foreground shadow-sm'}`}><FaCube /> 3D</button>
                </div>

                {/* ─── DİNAMİK TOOLTIP EDİTÖRÜ ─── */}
                {renderMode === '2D' && selection.type && (
                    <div className="absolute top-44 left-4 z-20 w-80 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border border-indigo-500/30 rounded-xl shadow-2xl p-5 animate-in fade-in zoom-in-95 cursor-auto" onClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between border-b border-border pb-3 mb-4">
                            <h3 className="font-bold text-sm flex items-center gap-2 text-indigo-500">
                                {selection.type === 'node' ? <><FaCircle size={10} /> Düğüm</> : <><FaCut size={12} /> Çizgi</>}
                                <span className="text-foreground">{selection.id}</span>
                            </h3>
                            <button onClick={() => setSelection({ type: null, id: null })} className="text-muted-foreground hover:text-foreground"><FaTimes size={14} /></button>
                        </div>
                        {selection.type === 'node' && selectedNode && (
                            <div className="space-y-4">
                                <div><label className={labelBase}>X Ekseni Formülü</label><input type="text" value={selectedNode.xForm} onChange={e => updateActiveNode(selectedNode.id, 'xForm', e.target.value)} className={inputBase} /></div>
                                <div><label className={labelBase}>Y Ekseni Formülü</label><input type="text" value={selectedNode.yForm} onChange={e => updateActiveNode(selectedNode.id, 'yForm', e.target.value)} className={inputBase} /></div>
                            </div>
                        )}
                        {selection.type === 'edge' && selectedEdge && (
                            <div className="space-y-4">
                                <div>
                                    <label className={labelBase}>Bağlantı Noktaları</label>
                                    <div className="flex items-center gap-2">
                                        <select value={selectedEdge.sourceId} onChange={e => updateActiveEdge(selectedEdge.id, 'sourceId', e.target.value)} className={`${inputBase} cursor-pointer px-2`}>{activeTemplate?.formula.nodes.map(n => <option key={n.id} value={n.id}>{n.id}</option>)}</select>
                                        <span className="text-muted-foreground font-black">→</span>
                                        <select value={selectedEdge.targetId} onChange={e => updateActiveEdge(selectedEdge.id, 'targetId', e.target.value)} className={`${inputBase} cursor-pointer px-2`}>{activeTemplate?.formula.nodes.map(n => <option key={n.id} value={n.id}>{n.id}</option>)}</select>
                                    </div>
                                </div>
                                <div>
                                    <label className={labelBase}>Çizgi Tipi</label>
                                    <div className="grid grid-cols-3 gap-2">
                                        <button onClick={() => updateActiveEdge(selectedEdge.id, 'type', 'cut')} className={`py-2 rounded-lg text-[10px] font-bold border transition-colors ${selectedEdge.type === 'cut' ? 'bg-zinc-800 border-zinc-800 text-white dark:bg-zinc-200 dark:text-zinc-900' : 'bg-transparent border-border hover:bg-muted text-muted-foreground'}`}>Kesim</button>
                                        <button onClick={() => updateActiveEdge(selectedEdge.id, 'type', 'crease')} className={`py-2 rounded-lg text-[10px] font-bold border transition-colors ${selectedEdge.type === 'crease' ? 'bg-red-500 border-red-500 text-white' : 'bg-transparent border-border hover:bg-muted text-muted-foreground'}`}>Pilyaj</button>
                                        <button onClick={() => updateActiveEdge(selectedEdge.id, 'type', 'perforation')} className={`py-2 rounded-lg text-[10px] font-bold border transition-colors ${selectedEdge.type === 'perforation' ? 'bg-orange-500 border-orange-500 text-white' : 'bg-transparent border-border hover:bg-muted text-muted-foreground'}`}>Perforaj</button>
                                    </div>
                                </div>
                                {selectedEdge.type === 'crease' && (
                                    <>
                                        <div>
                                            <label className={labelBase}>Katlama Sırası (Fold Order)</label>
                                            <input
                                                type="number" min={1} max={20} step={1}
                                                value={selectedEdge.foldOrder ?? ''}
                                                onChange={e => updateActiveEdge(selectedEdge.id, 'foldOrder', e.target.value === '' ? undefined : Number(e.target.value))}
                                                placeholder="Örn: 1, 2, 3..."
                                                className={inputBase}
                                            />
                                            <p className="text-[9px] text-muted-foreground mt-1.5 leading-snug">
                                                3D sıralı katlamada bu pilyajın hangi animasyon sırasında katlanacağını belirler. Boş bırakılırsa varsayılan sıra kullanılır.
                                            </p>
                                        </div>
                                        <div>
                                            <label className={labelBase}>Katlama Açısı (°)</label>
                                            <input
                                                type="number" min={0} max={MAX_FOLD_ANGLE_DEGREES} step={1}
                                                value={selectedEdge.foldAngle ?? 90}
                                                onChange={e => updateActiveEdge(selectedEdge.id, 'foldAngle', e.target.value === '' ? undefined : Number(e.target.value))}
                                                className={inputBase}
                                            />
                                            <p className="text-[9px] text-muted-foreground mt-1.5 leading-snug">
                                                Boş bırakılırsa varsayılan 90° kullanılır.
                                            </p>
                                        </div>
                                        <div>
                                            <label className={labelBase}>Katlama Yönü</label>
                                            <div className="grid grid-cols-2 gap-2">
                                                <button
                                                    onClick={() => updateActiveEdge(selectedEdge.id, 'foldDirection', 'inward')}
                                                    className={`py-2 rounded-lg text-[10px] font-bold border transition-colors ${(selectedEdge.foldDirection ?? 'inward') === 'inward' ? 'bg-zinc-800 border-zinc-800 text-white dark:bg-zinc-200 dark:text-zinc-900' : 'bg-transparent border-border hover:bg-muted text-muted-foreground'}`}
                                                >İçeri</button>
                                                <button
                                                    onClick={() => updateActiveEdge(selectedEdge.id, 'foldDirection', 'outward')}
                                                    className={`py-2 rounded-lg text-[10px] font-bold border transition-colors ${selectedEdge.foldDirection === 'outward' ? 'bg-zinc-800 border-zinc-800 text-white dark:bg-zinc-200 dark:text-zinc-900' : 'bg-transparent border-border hover:bg-muted text-muted-foreground'}`}
                                                >Dışarı</button>
                                            </div>
                                            <p className="text-[9px] text-muted-foreground mt-1.5 leading-snug">
                                                Yön, seçili panele/menteşeye göre tanımlıdır; önizlemede pilyaj ters yöne katlanıyorsa Dışarı seçerek çevirin.
                                            </p>
                                        </div>
                                        {selectedEdgeHinges.length > 0 && (
                                            <div>
                                                <label className={labelBase}>Menteşe Hiyerarşisi</label>
                                                <div className="space-y-3">
                                                    {selectedEdgeHinges.map((hinge, index) => {
                                                        const override = activeTemplate?.formula.rig?.hingeOverrides?.[hinge.id];
                                                        const faceLabel = (faceId: string) => {
                                                            const faceIndex = rigTopology?.faces.findIndex(face => face.id === faceId) ?? -1;
                                                            return faceIndex >= 0 ? `Yüz ${faceIndex + 1}` : faceId;
                                                        };
                                                        return (
                                                            <div key={hinge.id} className="p-3 bg-muted/10 border border-border rounded-xl space-y-2">
                                                                <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Menteşe {index + 1}</p>
                                                                <div>
                                                                    <label className={labelBase}>Katlanan Panel (Child)</label>
                                                                    <select
                                                                        value={override?.childFaceId ?? ''}
                                                                        onChange={e => handleSetHingeChild(hinge, e.target.value)}
                                                                        className={`${inputBase} cursor-pointer`}
                                                                    >
                                                                        <option value="">Otomatik</option>
                                                                        {hinge.faceIds.map(faceId => (
                                                                            <option key={faceId} value={faceId}>{faceLabel(faceId)}</option>
                                                                        ))}
                                                                    </select>
                                                                </div>
                                                                <p className="text-[9px] text-muted-foreground leading-snug">
                                                                    {override
                                                                        ? `Sabit panel (Parent): ${faceLabel(override.parentFaceId)}`
                                                                        : 'Parent/child ana panele göre otomatik belirlenir.'}
                                                                </p>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        )}
                        <div className="mt-5 pt-4 border-t border-border">
                            <button onClick={deleteSelection} className="w-full py-2.5 rounded-lg text-xs font-bold text-red-500 hover:bg-red-500/10 transition-colors flex items-center justify-center gap-2"><FaTrash /> Seçili Öğeyi Sil</button>
                        </div>
                    </div>
                )}

                {/* ─── 3D PARAMETRİK ÖNİZLEME ─── */}
                {/* Studio'daki ölçü slider'ları (paramValues) doğrudan 3D modele bağlıdır;
                    admin burada bıçak izinin katlanışını canlı test eder. Canvas sürekli
                    mount'ta kalır — 2D/3D geçişi yalnızca görünürlüğü değiştirir. */}
                {canPreview3D && (
                    <div
                        className={`absolute inset-0 z-[5] ${renderMode === '3D' ? 'visible opacity-100' : 'invisible opacity-0 pointer-events-none'}`}
                        onMouseDown={e => e.stopPropagation()}
                        onClick={e => e.stopPropagation()}
                    >
                        <Diecut3DPreview
                            width={paramValues.w ?? 100}
                            height={paramValues.h ?? paramValues.l ?? 100}
                            depth={paramValues.d ?? paramValues.s ?? 30}
                            flap={paramValues.f ?? Math.min(paramValues.w ?? 100, paramValues.d ?? paramValues.h ?? 100) / 2}
                            glue={paramValues.g ?? 30}
                            thickness={thickness}
                            templateId={activeTemplate?.code ?? ''}
                            foldEdges={foldEdges}
                            rigTopology={rigTopology}
                            rigConfig={activeTemplate?.formula.rig}
                            textureSource={dielineTextureSource}
                        />
                    </div>
                )}
                {renderMode === '3D' && !canPreview3D && (
                    <div className="absolute inset-0 z-[5]" onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
                        <div className="absolute inset-0 flex flex-col items-center justify-center text-muted-foreground gap-3">
                            <FaCube size={48} className="text-indigo-500/40" />
                            {activeTemplate && !activeTemplateSupports3D ? (
                                <>
                                    <p className="text-sm font-bold">{activeTemplate.code} için 3D rig oluşturulamadı.</p>
                                    <p className="text-xs text-muted-foreground/70">Kod rigi (FEFCO-0201/0401) veya kapalı yüzler + pilyaj menteşeleri üreten geçerli bir topoloji gerekli.</p>
                                </>
                            ) : (
                                <>
                                    <p className="text-sm font-bold">3D önizleme için geçerli bir rig bulunamadı.</p>
                                    <p className="text-xs text-muted-foreground/70">Kapalı yüzler ve pilyajlar üreten graph-uyumlu bir bıçak izi seçin ya da kod rigi kullanan şablonlarda w, h, d (ve opsiyonel f, g) değişkenlerini tanımlayın.</p>
                                </>
                            )}
                        </div>
                    </div>
                )}

                {/* ─── SVG CANVAS İÇERİĞİ ─── */}
                {renderMode === '2D' && (!processedRender ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-muted-foreground opacity-50 pointer-events-none">
                        <FaProjectDiagram size={64} className="mb-4" />
                        <p className="text-base font-bold">Admin Canvas'a başlamak için sol panelden şablon yükleyin.</p>
                    </div>
                ) : (
                    <svg width="100%" height="100%" className="outline-none pointer-events-none" xmlns="http://www.w3.org/2000/svg">

                        {/* ─── SVG MARKERS (Dinamik Renkli Oklar) ─── */}
                        <defs>
                            <marker id="arrow-start" markerWidth="8" markerHeight="8" refX="0" refY="4" orient="auto">
                                <path d="M8,0 L0,4 L8,8 z" fill={dimColor} />
                            </marker>
                            <marker id="arrow-end" markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto">
                                <path d="M0,0 L8,4 L0,8 z" fill={dimColor} />
                            </marker>
                            <marker id="arrow-start-inner" markerWidth="8" markerHeight="8" refX="0" refY="4" orient="auto">
                                <path d="M8,0 L0,4 L8,8 z" fill={dimColor} />
                            </marker>
                            <marker id="arrow-end-inner" markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto">
                                <path d="M0,0 L8,4 L0,8 z" fill={dimColor} />
                            </marker>
                        </defs>

                        <g transform={`translate(${transform.x}, ${transform.y}) scale(${transform.zoom})`} className="pointer-events-auto">

                            {artworkSrc && artworkCanvas && processedRender.boundingBox && (
                                <image
                                    href={artworkSrc}
                                    x={processedRender.boundingBox.minX}
                                    y={processedRender.boundingBox.minY}
                                    width={processedRender.boundingBox.w}
                                    height={processedRender.boundingBox.h}
                                    preserveAspectRatio="none"
                                    className="pointer-events-none"
                                />
                            )}

                            {/* ─── KÖK YÜZ SEÇİM OVERLAY'İ ───────────────────
                                Yalnızca editör anotasyonudur — texture'a veya
                                export'a girmez. Tıklama yayılmaz. */}
                            {isSelectingRootFace && rigTopology && (
                                <g>
                                    {rigTopology.faces.map((face, index) => {
                                        const pointsAttr = face.nodeIds
                                            .map(nodeId => processedRender.calculatedNodes[nodeId])
                                            .filter((point): point is { x: number; y: number } => Boolean(point))
                                            .map(point => `${point.x},${point.y}`)
                                            .join(' ');
                                        const isRoot = face.id === (activeTemplate?.formula.rig?.rootFaceId ?? rigTopology.defaultRootFaceId);
                                        return (
                                            <g key={face.id}>
                                                <polygon
                                                    points={pointsAttr}
                                                    fill={isRoot ? 'rgba(16,185,129,0.35)' : 'rgba(99,102,241,0.18)'}
                                                    stroke={isRoot ? '#10b981' : '#6366f1'}
                                                    strokeWidth="1.5"
                                                    className="cursor-pointer hover:opacity-70 transition-opacity pointer-events-auto"
                                                    onClick={e => { e.stopPropagation(); handleSelectRootFace(face.id); }}
                                                />
                                                <text
                                                    x={face.centroid.x}
                                                    y={face.centroid.y}
                                                    textAnchor="middle"
                                                    dominantBaseline="central"
                                                    fontSize="12"
                                                    fontWeight="bold"
                                                    fill={isRoot ? '#059669' : '#6366f1'}
                                                    className="pointer-events-none select-none"
                                                >Yüz {index + 1}</text>
                                            </g>
                                        );
                                    })}
                                </g>
                            )}

                            {/* ─── ÖLÇÜLENDİRME ÇİZGİLERİ (CAD STYLE) ─── */}
                            {showDims && processedRender.boundingBox && processedRender.boundingBox.w > 0 && (
                                <g className="dimension-lines select-none pointer-events-none" style={{ color: dimColor, fill: dimColor }}>

                                    {/* 1. DIŞ ÜST GENİŞLİK (Overall Width) */}
                                    <line x1={processedRender.boundingBox.minX} y1={processedRender.boundingBox.minY - 30} x2={processedRender.boundingBox.minX} y2={processedRender.boundingBox.minY - 5} stroke={dimColor} strokeWidth="1" />
                                    <line x1={processedRender.boundingBox.maxX} y1={processedRender.boundingBox.minY - 30} x2={processedRender.boundingBox.maxX} y2={processedRender.boundingBox.minY - 5} stroke={dimColor} strokeWidth="1" />
                                    <line x1={processedRender.boundingBox.minX} y1={processedRender.boundingBox.minY - 25} x2={processedRender.boundingBox.maxX} y2={processedRender.boundingBox.minY - 25} stroke={dimColor} strokeWidth="1" markerStart="url(#arrow-start)" markerEnd="url(#arrow-end)" />
                                    <text x={processedRender.boundingBox.minX + processedRender.boundingBox.w / 2} y={processedRender.boundingBox.minY - 30} fill="currentColor" fontSize={dimFontSize} fontWeight="bold" textAnchor="middle">{formatDim(processedRender.boundingBox.w)} mm</text>

                                    {/* 2. DIŞ SOL YÜKSEKLİK (Overall Height) */}
                                    <line x1={processedRender.boundingBox.minX - 30} y1={processedRender.boundingBox.minY} x2={processedRender.boundingBox.minX - 5} y2={processedRender.boundingBox.minY} stroke={dimColor} strokeWidth="1" />
                                    <line x1={processedRender.boundingBox.minX - 30} y1={processedRender.boundingBox.maxY} x2={processedRender.boundingBox.minX - 5} y2={processedRender.boundingBox.maxY} stroke={dimColor} strokeWidth="1" />
                                    <line x1={processedRender.boundingBox.minX - 25} y1={processedRender.boundingBox.minY} x2={processedRender.boundingBox.minX - 25} y2={processedRender.boundingBox.maxY} stroke={dimColor} strokeWidth="1" markerStart="url(#arrow-start)" markerEnd="url(#arrow-end)" />
                                    <text x={processedRender.boundingBox.minX - 32} y={processedRender.boundingBox.minY + processedRender.boundingBox.h / 2} fill="currentColor" fontSize={dimFontSize} fontWeight="bold" textAnchor="middle" transform={`rotate(-90 ${processedRender.boundingBox.minX - 32} ${processedRender.boundingBox.minY + processedRender.boundingBox.h / 2})`}>{formatDim(processedRender.boundingBox.h)} mm</text>

                                    {/* 3. İÇ YATAY SEGMENTLER (Auto Bottom Dimensions) */}
                                    {processedRender.innerHorizontalDims.map((dim, idx) => (
                                        <g key={`h-dim-${idx}`}>
                                            <line x1={dim.x1} y1={dim.y - 12} x2={dim.x2} y2={dim.y - 12} stroke={dimColor} strokeWidth="1" markerStart="url(#arrow-start-inner)" markerEnd="url(#arrow-end-inner)" />
                                            <line x1={dim.x1} y1={dim.y - 15} x2={dim.x1} y2={dim.y - 5} stroke={dimColor} strokeWidth="1" />
                                            <line x1={dim.x2} y1={dim.y - 15} x2={dim.x2} y2={dim.y - 5} stroke={dimColor} strokeWidth="1" />

                                            {dim.showText && (
                                                <text x={(dim.x1 + dim.x2) / 2} y={dim.y - 18} fill="currentColor" fontSize={Math.max(8, dimFontSize - 2)} textAnchor="middle">{formatDim(dim.len)} mm</text>
                                            )}
                                        </g>
                                    ))}

                                    {/* 4. İÇ DİKEY SEGMENTLER (Auto Right Dimensions) */}
                                    {processedRender.innerVerticalDims.map((dim, idx) => (
                                        <g key={`v-dim-${idx}`}>
                                            <line x1={dim.x + 12} y1={dim.y1} x2={dim.x + 12} y2={dim.y2} stroke={dimColor} strokeWidth="1" markerStart="url(#arrow-start-inner)" markerEnd="url(#arrow-end-inner)" />
                                            <line x1={dim.x + 5} y1={dim.y1} x2={dim.x + 15} y2={dim.y1} stroke={dimColor} strokeWidth="1" />
                                            <line x1={dim.x + 5} y1={dim.y2} x2={dim.x + 15} y2={dim.y2} stroke={dimColor} strokeWidth="1" />

                                            {dim.showText && (
                                                <text x={dim.x + 18} y={(dim.y1 + dim.y2) / 2} fill="currentColor" fontSize={Math.max(8, dimFontSize - 2)} textAnchor="middle" transform={`rotate(90 ${dim.x + 18} ${(dim.y1 + dim.y2) / 2})`}>{formatDim(dim.len)} mm</text>
                                            )}
                                        </g>
                                    ))}
                                </g>
                            )}

                            {/* ÇİZGİLER (EDGES) */}
                            {processedRender.edges.map(edge => {
                                const source = processedRender.calculatedNodes[edge.sourceId];
                                const target = processedRender.calculatedNodes[edge.targetId];
                                if (!source || !target) return null;
                                const isSelected = selection.type === 'edge' && selection.id === edge.id;

                                let strokeColor = '#71717a';
                                if (edge.type === 'crease') strokeColor = '#facc15'; // Sarı Kırım
                                else if (edge.type === 'perforation') strokeColor = '#f97316'; // Turuncu Perforaj
                                if (edge.type === 'cut') strokeColor = '#ef4444'; // Kırmızı Kesim
                                if (isSelected) strokeColor = '#0ea5e9'; // Seçili Mavi

                                const strokeDash = edge.type === 'crease' ? '6,6' : (edge.type === 'perforation' ? '2,4' : 'none');
                                const strokeWidth = isSelected ? edgeThickness * 3 : (edge.type === 'cut' ? edgeThickness : edgeThickness * 0.7);

                                return (
                                    <g key={edge.id} onClick={(e) => { e.stopPropagation(); setSelection({ type: 'edge', id: edge.id }); }} className="cursor-pointer">
                                        <line x1={source.x} y1={source.y} x2={target.x} y2={target.y} stroke="transparent" strokeWidth="20" />
                                        <line x1={source.x} y1={source.y} x2={target.x} y2={target.y} style={{ stroke: strokeColor, strokeWidth: strokeWidth, strokeDasharray: strokeDash }} className="transition-all duration-200" />
                                        {edge.type === 'crease' && edge.foldOrder != null && (
                                            <text
                                                x={(source.x + target.x) / 2}
                                                y={(source.y + target.y) / 2}
                                                fill={isSelected ? '#0ea5e9' : '#facc15'}
                                                fontSize={Math.max(8, dimFontSize - 2)}
                                                fontWeight="bold"
                                                textAnchor="middle"
                                                dominantBaseline="middle"
                                                className="pointer-events-none select-none"
                                            >
                                                {edge.foldOrder}
                                            </text>
                                        )}
                                    </g>
                                );
                            })}

                            {/* NOKTALAR (NODES) */}
                            {showNodes && processedRender.nodes.map(node => {
                                const pos = processedRender.calculatedNodes[node.id];
                                if (!pos) return null;
                                const isSelected = selection.type === 'node' && selection.id === node.id;
                                const radius = isSelected ? nodeSize * 1.5 : nodeSize;

                                return (
                                    <circle key={node.id} cx={pos.x} cy={pos.y} r={radius} onClick={(e) => { e.stopPropagation(); setSelection({ type: 'node', id: node.id }); }} className={`cursor-pointer transition-all duration-200 hover:fill-indigo-400 stroke-1 ${isSelected ? 'fill-indigo-500 stroke-white dark:stroke-zinc-900' : 'fill-zinc-800 dark:fill-zinc-200 stroke-white dark:stroke-zinc-950'}`} />
                                );
                            })}
                        </g>
                    </svg>
                ))}
            </div>
        </div>
    )
}