// apps/panel/app/(dashboard)/workspace/_tools/diecut/_components/Diecut3DPreview.tsx
'use client'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { Canvas } from '@react-three/fiber'
import { Center, OrbitControls, Edges, GizmoHelper, GizmoViewport, PerspectiveCamera } from '@react-three/drei'
import { useSpring, a } from '@react-spring/three'
import { resolveFoldAngleRadians, type DiecutRigConfig, type FoldDirection } from '../_data/parametricTemplates'
import { buildRigTree } from '../_lib/rigTopology'
import type { RigFace, RigPoint, RigTopology, RigTree, RigTreeBranch, RigTreeNode } from '../_lib/rigTopology'

// ─── PARAMETRİK 3D KATLAMA ÖNİZLEMESİ ────────────────────────────────────────
// Desteklenen bıçak izi şablonlarının 3B karşılığı; rig seçimi `templateId`
// üzerinden RIG_COMPONENTS haritasıyla yapılır (FEFCO-0201, FEFCO-0401) veya
// formula.rig etkinse / kod desteklenmiyorsa geçerli bir RigTopology üzerinden
// generic graph rig'e düşülür.
// Statik .glb kullanılmaz; tüm geometri w/h/d/f/g ölçülerinden üretilir.
//
// FEFCO-0201 MENTEŞE RIG'İ:
//   Düz şerit +x yönünde uzanır: [yapışma][D][W][D][W]
//   Her dikey pilyaj, panelin sağ kenarına konumlanan iç içe <a.group>'tur ve
//   rotation.y = -t·90° ile katlanır. Bu sarma yönünde her panelin lokal +z
//   ekseni kutu İÇİNE bakar; bu yüzden tüm üst kapaklar rotation.x = +t·90°,
//   alt kapaklar rotation.x = -t·90° ile içeri katlanır.
//   Yapışma kanadı ilk panelin sol kenarında +t·90° (y-ekseni) ile arka panel
//   arkasına girer.
//
// SIRALI KATLAMA (0–100 slider):
//   Her parça grubu bir sequenceIndex'e sahiptir; global ilerleme p için
//   parçanın lokal katlanma oranı
//   seqT(p, idx, total) = clamp((p-(idx-1)*(100/total))/(100/total), 0,1)
//   formülüyle hesaplanır.
//   FEFCO-0201 fazları (total=5):
//     1 → Gövde panelleri (dikey menteşeler)
//     2 → Toz kapakları (D panelleri, üst+alt)
//     3 → Alt ana kapaklar (W panelleri, alt)
//     4 → Üst ana kapaklar (W panelleri, üst)
//     5 → Yapışma kanadı
//   FEFCO-0401 fazları (total=3):
//     1 → Üst/alt dış kapaklar
//     2 → Sol/sağ yan duvarlar
//     3 → Üst/alt yan duvarlar
//
// UV / TEXTURE HAZIRLIĞI:
//   Tüm yüzeyler 2D bıçak izi atlasına göre vertex başına UV alır; tek bir
//   tam-layout texture her mesh'te kullanılır ve her mesh yalnızca kendi
//   atlas bölgesini örnekler (yüz başına 0–1 normalizasyonu YAPILMAZ).
//   `textureSource` verildiğinde dieline çizgileri (ve opsiyonel tam-layout
//   artworkCanvas) bir canvas'a rasterize edilip CanvasTexture olarak bağlanır.

export type DielineTextureEdge = {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    type: 'cut' | 'crease' | 'perforation';
    color?: string;
    lineWidth?: number;
}

export type DielineTextureSource = {
    minX: number;
    minY: number;
    width: number;
    height: number;
    edges: DielineTextureEdge[];
    artworkCanvas?: HTMLCanvasElement | null;
    revision?: string | number;
}

export type DielineFoldEdge = {
    id: string;
    sourceId: string;
    targetId: string;
    foldOrder?: number;
    foldAngle?: number;
    foldDirection?: FoldDirection;
}

// Prop atlandığında her render'da yeni dizi oluşup foldPlan'i ve sıfırlama
// efektini tetiklemesin diye paylaşılan sabit boş dizi.
const EMPTY_FOLD_EDGES: DielineFoldEdge[] = [];

interface Diecut3DPreviewProps {
    width: number;    // w — ön/arka panel genişliği (mm)
    height: number;   // h — gövde yüksekliği (mm)
    depth: number;    // d — yan panel genişliği (mm)
    flap: number;     // f — kapak/flap boyu (mm)
    glue: number;     // g — yapışma kanadı (mm)
    thickness?: number; // kağıt/karton kalınlığı (mm)
    templateId: string; // şablon kodu — rig seçimi (örn. 'FEFCO-0201')
    foldEdges?: DielineFoldEdge[]; // pilyaj edge'leri — foldOrder/foldAngle metaverisi
    rigTopology?: RigTopology | null; // generic rig için düzlemsel yüz/menteşe topolojisi
    rigConfig?: DiecutRigConfig;      // formula.rig — generic rig etkinliği + kök yüz
    texture?: THREE.Texture | null;
    textureSource?: DielineTextureSource | null;
    bodyColor?: string;
    flapColor?: string;
}

export type SupportedDiecut3DTemplateId = 'FEFCO-0201' | 'FEFCO-0401';

const normalizeTemplateId = (templateId: string) => templateId.trim().toUpperCase();
const SUPPORTED_TEMPLATE_IDS = new Set<SupportedDiecut3DTemplateId>(['FEFCO-0201', 'FEFCO-0401']);

// Geçerli graph topolojisi, kod-tanımlı rig'i olmayan şablonlara da 3D desteği verir.
export const supportsDiecut3DTemplate = (templateId?: string | null, hasGenericTopology = false) =>
    hasGenericTopology || Boolean(templateId && SUPPORTED_TEMPLATE_IDS.has(normalizeTemplateId(templateId) as SupportedDiecut3DTemplateId));

const HALF_PI = Math.PI / 2;
const CANVAS_DPR: [number, number] = [1, 2];
const ROOT_ORIENTATION: [number, number, number] = [0, Math.PI, 0];

// Global 0–100 ilerlemeyi parçanın sıra aralığına (100/total %) indirger.
const seqT = (progress: number, index: number, total: number) => {
    const span = 100 / total;
    return Math.min(1, Math.max(0, (progress - (index - 1) * span) / span));
};

// ─── 2D BICAK İZİYLE BİREBİR GEOMETRİLER ────────────────────────────────────
// Kapaklar 2D şablondaki gibi yamuk (taper = min(f/4,10)); yapışma kanadı
// köşeleri pahlı (tb = min(g/2,10)). Her vertex'in UV'si 2D atlas koordinatına
// yansıtılıp bounds üzerinden 0–1'e kırpılır — böylece tüm mesh'ler tek bir
// tam-layout texture'ın kendi atlas bölgelerini örnekler.

type AtlasBounds = Pick<DielineTextureSource, 'minX' | 'minY' | 'width' | 'height'>;
type AtlasXRange = { min: number; max: number };
type AtlasPointMapper = (x: number, y: number) => { x: number; y: number };

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

const applyAtlasUVs = (
    geometry: THREE.BufferGeometry,
    bounds: AtlasBounds,
    toAtlasPoint: AtlasPointMapper,
    exteriorXRange: AtlasXRange,
) => {
    const positions = geometry.getAttribute('position') as THREE.BufferAttribute;
    const normals = geometry.getAttribute('normal') as THREE.BufferAttribute;
    const values = new Float32Array(positions.count * 2);
    for (let i = 0; i < positions.count; i++) {
        const point = toAtlasPoint(positions.getX(i), positions.getY(i));
        const atlasX = normals.getZ(i) < -0.5
            ? exteriorXRange.min + exteriorXRange.max - point.x
            : point.x;
        values[i * 2] = clamp01((atlasX - bounds.minX) / bounds.width);
        values[i * 2 + 1] = clamp01(1 - (point.y - bounds.minY) / bounds.height);
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(values, 2));
};

const makeRectangleShape = (width: number, height: number) => {
    const shape = new THREE.Shape();
    shape.moveTo(-width / 2, -height / 2);
    shape.lineTo(width / 2, -height / 2);
    shape.lineTo(width / 2, height / 2);
    shape.lineTo(-width / 2, height / 2);
    shape.closePath();
    return shape;
};

const makeThickShapeGeo = (
    shape: THREE.Shape,
    thickness: number,
    bounds: AtlasBounds,
    toAtlasPoint: AtlasPointMapper,
    exteriorXRange: AtlasXRange,
) => {
    const rawGeometry = new THREE.ExtrudeGeometry(shape, {
        depth: thickness,
        steps: 1,
        bevelEnabled: false,
        curveSegments: 1,
    });
    const geometry = rawGeometry.index ? rawGeometry.toNonIndexed() : rawGeometry;
    if (geometry !== rawGeometry) rawGeometry.dispose();
    geometry.translate(0, 0, -thickness / 2);
    applyAtlasUVs(geometry, bounds, toAtlasPoint, exteriorXRange);

    const normals = geometry.getAttribute('normal') as THREE.BufferAttribute;
    geometry.clearGroups();
    let groupStart = 0;
    let activeMaterial = -1;
    for (let start = 0; start < normals.count; start += 3) {
        const exterior = normals.getZ(start) < -0.5
            && normals.getZ(start + 1) < -0.5
            && normals.getZ(start + 2) < -0.5;
        const material = exterior ? 1 : 0;
        if (activeMaterial === -1) activeMaterial = material;
        else if (material !== activeMaterial) {
            geometry.addGroup(groupStart, start - groupStart, activeMaterial);
            groupStart = start;
            activeMaterial = material;
        }
    }
    if (activeMaterial !== -1) {
        geometry.addGroup(groupStart, normals.count - groupStart, activeMaterial);
    }
    return geometry;
};

// DielineTextureSource'u mm-uzayında bir canvas'a rasterize eder (maks. 4 px/mm,
// 4096px tavanı, atlas oranı korunur) ve CanvasTexture döndürür.
const createCanvasTexture = (source: DielineTextureSource): THREE.CanvasTexture | null => {
    if (typeof document === 'undefined') return null;
    if (!Number.isFinite(source.width) || !Number.isFinite(source.height) || source.width <= 0 || source.height <= 0) return null;

    const canvas = document.createElement('canvas');
    const scale = Math.min(4, 4096 / source.width, 4096 / source.height);
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // mm → piksel dönüşümü: atlas minX/minY canvas'ın (0,0) köşesine oturur.
    ctx.setTransform(
        canvas.width / source.width, 0, 0,
        canvas.height / source.height,
        -source.minX * canvas.width / source.width,
        -source.minY * canvas.height / source.height,
    );

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(source.minX, source.minY, source.width, source.height);

    // Tam-layout artwork (varsa) atlas alanının tamamına bir kez çizilir —
    // yüz başına ayrı görsel değildir.
    const artwork = source.artworkCanvas;
    if (artwork && artwork.width > 0 && artwork.height > 0) {
        ctx.drawImage(artwork, source.minX, source.minY, source.width, source.height);
    }

    source.edges.forEach(edge => {
        ctx.beginPath();
        ctx.strokeStyle = edge.color ?? (edge.type === 'cut' ? '#ef4444' : edge.type === 'perforation' ? '#f97316' : '#facc15');
        ctx.lineWidth = edge.lineWidth ?? (edge.type === 'cut' ? 0.4 : 0.3);
        ctx.setLineDash(edge.type === 'cut' ? [] : edge.type === 'perforation' ? [1.5, 1.5] : [3, 2]);
        ctx.moveTo(edge.x1, edge.y1);
        ctx.lineTo(edge.x2, edge.y2);
        ctx.stroke();
    });
    ctx.setLineDash([]);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.flipY = true;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
};

// Gövde paneli: lokal (x,y) → atlas (panelX + panelWidth/2 + x, bodyY + bodyHeight/2 - y)
const makePanelGeo = (panelWidth: number, bodyHeight: number, panelX: number, bodyY: number, thickness: number, bounds: AtlasBounds) => {
    const shape = makeRectangleShape(panelWidth, bodyHeight);
    return makeThickShapeGeo(
        shape,
        thickness,
        bounds,
        (x, y) => ({
            x: panelX + panelWidth / 2 + x,
            y: bodyY + bodyHeight / 2 - y,
        }),
        { min: panelX, max: panelX + panelWidth },
    );
};

// Yamuk kapak: menteşe kenarı tam genişlik (w), uç kenarı t kadar içeride.
// up=true → +y yönünde (üst kapak), false → -y (alt kapak).
const makeFlapGeo = (panelWidth: number, flap: number, up: boolean, panelX: number, bodyY: number, bodyHeight: number, thickness: number, bounds: AtlasBounds) => {
    const t = Math.min(flap / 4, 10);
    const s = up ? 1 : -1;
    const shape = new THREE.Shape();
    shape.moveTo(-panelWidth / 2, 0);
    shape.lineTo(panelWidth / 2, 0);
    shape.lineTo(panelWidth / 2 - t, s * flap);
    shape.lineTo(-panelWidth / 2 + t, s * flap);
    shape.closePath();
    return makeThickShapeGeo(
        shape,
        thickness,
        bounds,
        (x, y) => ({
            x: panelX + panelWidth / 2 + x,
            y: up ? bodyY - y : bodyY + bodyHeight - y,
        }),
        { min: panelX, max: panelX + panelWidth },
    );
};

// Yapışma kanadı: sağ kenar menteşe (x=0), sol kenar tb pahlı.
const makeGlueGeo = (glue: number, bodyHeight: number, bodyY: number, thickness: number, bounds: AtlasBounds) => {
    const tb = Math.min(glue / 2, 10);
    const shape = new THREE.Shape();
    shape.moveTo(0, bodyHeight / 2);
    shape.lineTo(-glue, bodyHeight / 2 - tb);
    shape.lineTo(-glue, -bodyHeight / 2 + tb);
    shape.lineTo(0, -bodyHeight / 2);
    shape.closePath();
    return makeThickShapeGeo(
        shape,
        thickness,
        bounds,
        (x, y) => ({
            x: glue + x,
            y: bodyY + bodyHeight / 2 - y,
        }),
        { min: 0, max: glue },
    );
};

// ─── KATLAMA PLANI (FOLD PLAN) ──────────────────────────────────────────────
// Her rig parçası 2D bıçak izindeki bir pilyaj edge'ine bağlanır. Kullanıcının
// verdiği foldOrder/foldAngle/foldDirection metaverisi varsa varsayılan
// sırayı/açıyı ezer; 'outward' yön o pilyajın katlama işaretini ters çevirir.
// FEFCO-0201'de p1/p2 tek parça pilyaj olduğundan toz ve ana kapak tanımları
// aynı edge'i paylaşır — metaveri yoksa eski 5 fazlı davranış korunur.
type FoldPartDefinition = {
    key: string;
    label: string;
    edgeId: string;
    sourceId: string;
    targetId: string;
    defaultOrder: number;
}

type ResolvedFoldPart = FoldPartDefinition & {
    order: number;
    angle: number; // radyan, işaretsiz — rig yönü ile çarpılır
    direction: 1 | -1; // 'outward' → -1; tanımsız/'inward' → 1
}

type RigFoldPlan = {
    parts: Record<string, ResolvedFoldPart>;
    total: number;
}

const FOLD_PART_DEFINITIONS: Record<SupportedDiecut3DTemplateId, FoldPartDefinition[]> = {
    'FEFCO-0201': [
        { key: 'wall1', label: 'Gövde menteşesi 1', edgeId: 'p4', sourceId: 'n5', targetId: 'n24', defaultOrder: 1 },
        { key: 'wall2', label: 'Gövde menteşesi 2', edgeId: 'p5', sourceId: 'n8', targetId: 'n21', defaultOrder: 1 },
        { key: 'wall3', label: 'Gövde menteşesi 3', edgeId: 'p6', sourceId: 'n11', targetId: 'n18', defaultOrder: 1 },
        { key: 'dustTop', label: 'Üst toz kapakları', edgeId: 'p1', sourceId: 'n2', targetId: 'n14', defaultOrder: 2 },
        { key: 'dustBottom', label: 'Alt toz kapakları', edgeId: 'p2', sourceId: 'n27', targetId: 'n15', defaultOrder: 2 },
        { key: 'mainBottom', label: 'Alt ana kapaklar', edgeId: 'p2', sourceId: 'n27', targetId: 'n15', defaultOrder: 3 },
        { key: 'mainTop', label: 'Üst ana kapaklar', edgeId: 'p1', sourceId: 'n2', targetId: 'n14', defaultOrder: 4 },
        { key: 'glue', label: 'Yapışma kanadı', edgeId: 'p3', sourceId: 'n2', targetId: 'n27', defaultOrder: 5 },
    ],
    'FEFCO-0401': [
        { key: 'topCover', label: 'Üst dış kapak', edgeId: 'cr5', sourceId: 'c1', targetId: 'c2', defaultOrder: 1 },
        { key: 'bottomCover', label: 'Alt dış kapak', edgeId: 'cr6', sourceId: 'c3', targetId: 'c4', defaultOrder: 1 },
        { key: 'leftWall', label: 'Sol yan duvar', edgeId: 'cr3', sourceId: 'n1', targetId: 'n3', defaultOrder: 2 },
        { key: 'rightWall', label: 'Sağ yan duvar', edgeId: 'cr4', sourceId: 'n2', targetId: 'n4', defaultOrder: 2 },
        { key: 'topWall', label: 'Üst yan duvar', edgeId: 'cr1', sourceId: 'n1', targetId: 'n2', defaultOrder: 3 },
        { key: 'bottomWall', label: 'Alt yan duvar', edgeId: 'cr2', sourceId: 'n3', targetId: 'n4', defaultOrder: 3 },
    ],
};

// foldEdges içinde tanımı önce edge id'siyle, bulunamazsa uç nokta çiftiyle
// (yönsüz) eşleştirir; foldOrder 1–20'ye, foldAngle 0–180°'ye kırpılır,
// foldDirection 'outward' ise direction=-1 olur.
const resolveFoldPlan = (templateId: string, foldEdges: DielineFoldEdge[]): RigFoldPlan => {
    const definitions = supportsDiecut3DTemplate(templateId)
        ? FOLD_PART_DEFINITIONS[normalizeTemplateId(templateId) as SupportedDiecut3DTemplateId]
        : [];
    const parts: Record<string, ResolvedFoldPart> = {};
    for (const definition of definitions) {
        const matched = foldEdges.find(edge => edge.id === definition.edgeId)
            ?? foldEdges.find(edge =>
                (edge.sourceId === definition.sourceId && edge.targetId === definition.targetId) ||
                (edge.sourceId === definition.targetId && edge.targetId === definition.sourceId)
            );
        const order = matched?.foldOrder !== undefined && Number.isFinite(matched.foldOrder)
            ? Math.min(20, Math.max(1, Math.round(matched.foldOrder)))
            : definition.defaultOrder;
        const angle = resolveFoldAngleRadians(matched?.foldAngle);
        const direction: 1 | -1 = matched?.foldDirection === 'outward' ? -1 : 1;
        parts[definition.key] = { ...definition, order, angle, direction };
    }
    const total = Math.max(1, ...Object.values(parts).map(part => part.order));
    return { parts, total };
};

function ThickFaceMaterials({ texture, color }: { texture?: THREE.Texture | null; color: string }) {
    return (
        <>
            <meshStandardMaterial
                attach="material-0"
                color="#ffffff"
                side={THREE.FrontSide}
                roughness={0.85}
                metalness={0}
            />
            <meshStandardMaterial
                attach="material-1"
                color={texture ? '#ffffff' : color}
                map={texture ?? undefined}
                side={THREE.FrontSide}
                roughness={0.75}
                metalness={0.05}
            />
        </>
    );
}

function ThicknessHinge({
    axis, position, rotation, thickness, direction, children,
}: {
    axis: 'x' | 'y';
    position: [number, number, number];
    rotation: any;
    thickness: number;
    direction: 1 | -1;
    children: React.ReactNode;
}) {
    const offset = direction * thickness / 2;
    const pivotPosition: [number, number, number] = [position[0], position[1], position[2] + offset];
    const childPosition: [number, number, number] = [0, 0, -offset];
    return axis === 'x' ? (
        <a.group position={pivotPosition} rotation-x={rotation}>
            <group position={childPosition}>{children}</group>
        </a.group>
    ) : (
        <a.group position={pivotPosition} rotation-y={rotation}>
            <group position={childPosition}>{children}</group>
        </a.group>
    );
}

// ─── TEK PANEL + ÜST/ALT KAPAKLAR ───────────────────────────────────────────
// Panelin lokal orijini SOL kenarındadır; mesh merkezi +x yönünde w/2'de durur.
// Kapak menteşe grupları panelin üst/alt kenarlarına oturur; dönüş interpolasyonları
// (topRot/bottomRot) dışarıdan verilir — böylece panel tipine göre sıra atanır.
function PanelWithFlaps({
    w, h, f, panelX, bodyY, thickness, bounds, topRot, bottomRot,
    topDirection, bottomDirection, texture, bodyColor, flapColor,
}: {
    w: number; h: number; f: number; thickness: number;
    panelX: number; bodyY: number; bounds: AtlasBounds;
    topRot: any; bottomRot: any;
    topDirection: 1 | -1; bottomDirection: 1 | -1;
    texture?: THREE.Texture | null;
    bodyColor: string; flapColor: string;
}) {
    // Gövde + 2D bıçak iziyle aynı yamuk kapak geometrileri (taper = min(f/4,10))
    const bodyGeo = useMemo(() => makePanelGeo(w, h, panelX, bodyY, thickness, bounds), [w, h, panelX, bodyY, thickness, bounds]);
    const topGeo = useMemo(() => makeFlapGeo(w, f, true, panelX, bodyY, h, thickness, bounds), [w, f, panelX, bodyY, h, thickness, bounds]);
    const bottomGeo = useMemo(() => makeFlapGeo(w, f, false, panelX, bodyY, h, thickness, bounds), [w, f, panelX, bodyY, h, thickness, bounds]);
    useEffect(() => () => {
        bodyGeo.dispose();
        topGeo.dispose();
        bottomGeo.dispose();
    }, [bodyGeo, topGeo, bottomGeo]);

    return (
        <group>
            {/* Gövde paneli */}
            <mesh position={[w / 2, 0, 0]} geometry={bodyGeo}>
                <ThickFaceMaterials texture={texture} color={bodyColor} />
                <Edges threshold={15} color="#52525b" />
            </mesh>

            {/* Üst kapak — üst kenara menteşeli, içeri katlanır (+t·90°) */}
            <ThicknessHinge axis="x" position={[w / 2, h / 2, 0]} rotation={topRot} thickness={thickness} direction={topDirection}>
                <mesh geometry={topGeo}>
                    <ThickFaceMaterials texture={texture} color={flapColor} />
                    <Edges threshold={15} color="#52525b" />
                </mesh>
            </ThicknessHinge>

            {/* Alt kapak — alt kenara menteşeli, içeri katlanır (-t·90°) */}
            <ThicknessHinge axis="x" position={[w / 2, -h / 2, 0]} rotation={bottomRot} thickness={thickness} direction={bottomDirection}>
                <mesh geometry={bottomGeo}>
                    <ThickFaceMaterials texture={texture} color={flapColor} />
                    <Edges threshold={15} color="#52525b" />
                </mesh>
            </ThicknessHinge>
        </group>
    );
}

// ─── ORTAK ATLAS DÜZLEMİ ────────────────────────────────────────────────────
// Eksen-hizalı herhangi bir atlas dikdörtgeni için: makePanelGeo'nun afin
// eşlemesi (atlasX/atlasY = dikdörtgenin sol-üstü) doğrudan geçerlidir.
function AtlasPlane({
    width, height, atlasX, atlasY, thickness, bounds, position = [0, 0, 0], texture, color,
}: {
    width: number;
    height: number;
    atlasX: number;
    atlasY: number;
    thickness: number;
    bounds: AtlasBounds;
    position?: [number, number, number];
    texture?: THREE.Texture | null;
    color: string;
}) {
    const geometry = useMemo(
        () => makePanelGeo(width, height, atlasX, atlasY, thickness, bounds),
        [width, height, atlasX, atlasY, thickness, bounds],
    );
    useEffect(() => () => geometry.dispose(), [geometry]);
    return (
        <mesh position={position} geometry={geometry}>
            <ThickFaceMaterials texture={texture} color={color} />
            <Edges threshold={15} color="#52525b" />
        </mesh>
    );
}

type RigProps = {
    w: number;
    h: number;
    d: number;
    f: number;
    g: number;
    thickness: number;
    bounds: AtlasBounds;
    anim: any;
    foldPlan: RigFoldPlan;
    texture: THREE.Texture | null;
    bodyColor: string;
    flapColor: string;
}

// ─── FEFCO-0201 (RSC) RIG'İ ────────────────────────────────────────────────
function Rig0201({ w, h, d, f, g, thickness, bounds, anim, foldPlan, texture, bodyColor, flapColor }: RigProps) {
    // Sıralı katlama interpolasyonları — sıra, açı ve yön foldPlan'den çözülür
    const wall1Rot      = useMemo(() => anim.to((p: number) => -seqT(p, foldPlan.parts.wall1.order, foldPlan.total) * foldPlan.parts.wall1.angle * foldPlan.parts.wall1.direction), [anim, foldPlan]);
    const wall2Rot      = useMemo(() => anim.to((p: number) => -seqT(p, foldPlan.parts.wall2.order, foldPlan.total) * foldPlan.parts.wall2.angle * foldPlan.parts.wall2.direction), [anim, foldPlan]);
    const wall3Rot      = useMemo(() => anim.to((p: number) => -seqT(p, foldPlan.parts.wall3.order, foldPlan.total) * foldPlan.parts.wall3.angle * foldPlan.parts.wall3.direction), [anim, foldPlan]);
    const dustTopRot    = useMemo(() => anim.to((p: number) =>  seqT(p, foldPlan.parts.dustTop.order, foldPlan.total) * foldPlan.parts.dustTop.angle * foldPlan.parts.dustTop.direction), [anim, foldPlan]);
    const dustBottomRot = useMemo(() => anim.to((p: number) => -seqT(p, foldPlan.parts.dustBottom.order, foldPlan.total) * foldPlan.parts.dustBottom.angle * foldPlan.parts.dustBottom.direction), [anim, foldPlan]);
    const mainBottomRot = useMemo(() => anim.to((p: number) => -seqT(p, foldPlan.parts.mainBottom.order, foldPlan.total) * foldPlan.parts.mainBottom.angle * foldPlan.parts.mainBottom.direction), [anim, foldPlan]);
    const mainTopRot    = useMemo(() => anim.to((p: number) =>  seqT(p, foldPlan.parts.mainTop.order, foldPlan.total) * foldPlan.parts.mainTop.angle * foldPlan.parts.mainTop.direction), [anim, foldPlan]);
    const glueRot       = useMemo(() => anim.to((p: number) =>  seqT(p, foldPlan.parts.glue.order, foldPlan.total) * foldPlan.parts.glue.angle * foldPlan.parts.glue.direction), [anim, foldPlan]);

    // Yapışma kanadı — 2D'deki pahlı köşeli şeklin birebir karşılığı
    const glueGeo = useMemo(() => makeGlueGeo(g, h, f, thickness, bounds), [g, h, f, thickness, bounds]);
    useEffect(() => () => glueGeo.dispose(), [glueGeo]);

    // Katlı kutuyu orijine ortala: kapalıyken kutu x∈[0,d], z∈[0,w]
    return (
        <group position={[-d / 2, 0, -w / 2]}>

            {/* Yapışma kanadı — 1. panelin sol kenarına menteşeli (sıra 5) */}
            <ThicknessHinge axis="y" position={[0, 0, 0]} rotation={glueRot} thickness={thickness} direction={foldPlan.parts.glue.direction}>
                <mesh geometry={glueGeo}>
                    <ThickFaceMaterials texture={texture} color={flapColor} />
                    <Edges threshold={15} color="#52525b" />
                </mesh>
            </ThicknessHinge>

            {/* Panel 1 (D) — sabit referans panel; kapakları toz kapağı */}
            <PanelWithFlaps w={d} h={h} f={f} panelX={g} bodyY={f} thickness={thickness} bounds={bounds} topRot={dustTopRot} bottomRot={dustBottomRot} topDirection={foldPlan.parts.dustTop.direction} bottomDirection={foldPlan.parts.dustBottom.direction} texture={texture} bodyColor={bodyColor} flapColor={flapColor} />

            {/* Panel 2 (W) — menteşe: panel1 sağ kenarı */}
            <ThicknessHinge axis="y" position={[d, 0, 0]} rotation={wall1Rot} thickness={thickness} direction={foldPlan.parts.wall1.direction}>
                <PanelWithFlaps w={w} h={h} f={f} panelX={g + d} bodyY={f} thickness={thickness} bounds={bounds} topRot={mainTopRot} bottomRot={mainBottomRot} topDirection={foldPlan.parts.mainTop.direction} bottomDirection={foldPlan.parts.mainBottom.direction} texture={texture} bodyColor={bodyColor} flapColor={flapColor} />

                {/* Panel 3 (D) — menteşe: panel2 sağ kenarı */}
                <ThicknessHinge axis="y" position={[w, 0, 0]} rotation={wall2Rot} thickness={thickness} direction={foldPlan.parts.wall2.direction}>
                    <PanelWithFlaps w={d} h={h} f={f} panelX={g + d + w} bodyY={f} thickness={thickness} bounds={bounds} topRot={dustTopRot} bottomRot={dustBottomRot} topDirection={foldPlan.parts.dustTop.direction} bottomDirection={foldPlan.parts.dustBottom.direction} texture={texture} bodyColor={bodyColor} flapColor={flapColor} />

                    {/* Panel 4 (W) — menteşe: panel3 sağ kenarı */}
                    <ThicknessHinge axis="y" position={[d, 0, 0]} rotation={wall3Rot} thickness={thickness} direction={foldPlan.parts.wall3.direction}>
                        <PanelWithFlaps w={w} h={h} f={f} panelX={g + 2 * d + w} bodyY={f} thickness={thickness} bounds={bounds} topRot={mainTopRot} bottomRot={mainBottomRot} topDirection={foldPlan.parts.mainTop.direction} bottomDirection={foldPlan.parts.mainBottom.direction} texture={texture} bodyColor={bodyColor} flapColor={flapColor} />
                    </ThicknessHinge>
                </ThicknessHinge>
            </ThicknessHinge>
        </group>
    );
}

// ─── FEFCO-0401 RIG'İ ───────────────────────────────────────────────────────
// Merkez taban + 4 duvar + üst/alt dış kapaklar. Kök -90°X döner ki taban
// katlı sahnede yatay olsun; sol +90°Y / sağ -90°Y ve üst +90°X / alt -90°X
// duvarları yukarı kaldırır, kapaklar aynı X işaretleriyle içeri kapanır.
function Rig0401({ w, h, d, thickness, bounds, anim, foldPlan, texture, bodyColor, flapColor }: RigProps) {
    const topCoverRot = useMemo(() => anim.to((p: number) => seqT(p, foldPlan.parts.topCover.order, foldPlan.total) * foldPlan.parts.topCover.angle * foldPlan.parts.topCover.direction), [anim, foldPlan]);
    const bottomCoverRot = useMemo(() => anim.to((p: number) => -seqT(p, foldPlan.parts.bottomCover.order, foldPlan.total) * foldPlan.parts.bottomCover.angle * foldPlan.parts.bottomCover.direction), [anim, foldPlan]);
    const leftWallRot = useMemo(() => anim.to((p: number) => seqT(p, foldPlan.parts.leftWall.order, foldPlan.total) * foldPlan.parts.leftWall.angle * foldPlan.parts.leftWall.direction), [anim, foldPlan]);
    const rightWallRot = useMemo(() => anim.to((p: number) => -seqT(p, foldPlan.parts.rightWall.order, foldPlan.total) * foldPlan.parts.rightWall.angle * foldPlan.parts.rightWall.direction), [anim, foldPlan]);
    const topWallRot = useMemo(() => anim.to((p: number) => seqT(p, foldPlan.parts.topWall.order, foldPlan.total) * foldPlan.parts.topWall.angle * foldPlan.parts.topWall.direction), [anim, foldPlan]);
    const bottomWallRot = useMemo(() => anim.to((p: number) => -seqT(p, foldPlan.parts.bottomWall.order, foldPlan.total) * foldPlan.parts.bottomWall.angle * foldPlan.parts.bottomWall.direction), [anim, foldPlan]);

    return (
        <group rotation-x={-HALF_PI}>
            <AtlasPlane width={w} height={h} atlasX={d} atlasY={w + d} thickness={thickness} bounds={bounds} texture={texture} color={bodyColor} />

            <ThicknessHinge axis="y" position={[-w / 2, 0, 0]} rotation={leftWallRot} thickness={thickness} direction={foldPlan.parts.leftWall.direction}>
                <AtlasPlane width={d} height={h} atlasX={0} atlasY={w + d} thickness={thickness} bounds={bounds} position={[-d / 2, 0, 0]} texture={texture} color={flapColor} />
            </ThicknessHinge>

            <ThicknessHinge axis="y" position={[w / 2, 0, 0]} rotation={rightWallRot} thickness={thickness} direction={foldPlan.parts.rightWall.direction}>
                <AtlasPlane width={d} height={h} atlasX={d + w} atlasY={w + d} thickness={thickness} bounds={bounds} position={[d / 2, 0, 0]} texture={texture} color={flapColor} />
            </ThicknessHinge>

            <ThicknessHinge axis="x" position={[0, h / 2, 0]} rotation={topWallRot} thickness={thickness} direction={foldPlan.parts.topWall.direction}>
                <AtlasPlane width={w} height={d} atlasX={d} atlasY={w} thickness={thickness} bounds={bounds} position={[0, d / 2, 0]} texture={texture} color={flapColor} />
                <ThicknessHinge axis="x" position={[0, d, 0]} rotation={topCoverRot} thickness={thickness} direction={foldPlan.parts.topCover.direction}>
                    <AtlasPlane width={w} height={w} atlasX={d} atlasY={0} thickness={thickness} bounds={bounds} position={[0, w / 2, 0]} texture={texture} color={bodyColor} />
                </ThicknessHinge>
            </ThicknessHinge>

            <ThicknessHinge axis="x" position={[0, -h / 2, 0]} rotation={bottomWallRot} thickness={thickness} direction={foldPlan.parts.bottomWall.direction}>
                <AtlasPlane width={w} height={d} atlasX={d} atlasY={w + d + h} thickness={thickness} bounds={bounds} position={[0, -d / 2, 0]} texture={texture} color={flapColor} />
                <ThicknessHinge axis="x" position={[0, -d, 0]} rotation={bottomCoverRot} thickness={thickness} direction={foldPlan.parts.bottomCover.direction}>
                    <AtlasPlane width={w} height={w} atlasX={d} atlasY={w + d + h + d} thickness={thickness} bounds={bounds} position={[0, -w / 2, 0]} texture={texture} color={bodyColor} />
                </ThicknessHinge>
            </ThicknessHinge>
        </group>
    );
}

const RIG_COMPONENTS: Record<SupportedDiecut3DTemplateId, React.ComponentType<RigProps>> = {
    'FEFCO-0201': Rig0201,
    'FEFCO-0401': Rig0401,
};

// ─── GENERİK GRAPH RIG ──────────────────────────────────────────────────────
// Şablon-bağımsız rig: RigTopology yüzleri kalın ExtrudeGeometry olarak çizilir, kök
// yüz sabit durur ve her menteşe dalı ebeveynine göre katlanır. Yön işareti
// menteşe ekseni (x→rotation-x, y→rotation-y) ve çocuk yüzün menteşeye göre
// tarafından türetilir; 'outward' foldDirection işareti ters çevirir.
// Diyagonal menteşeler desteklenmez — topoloji zaten uyarı üretir.

// Yüzün nodeIds sırası Shape'e verilir; ekran y-aşağı koordinatları
// (x-origin.x, origin.y-y) ile lokal y-yukarı düzleme çevrilir.
const makeGenericFaceGeo = (
    face: RigFace,
    nodes: Record<string, RigPoint>,
    origin: { x: number; y: number },
    thickness: number,
    bounds: AtlasBounds,
) => {
    const points = face.nodeIds
        .map(nodeId => nodes[nodeId])
        .filter((point): point is RigPoint => Boolean(point));
    const shape = new THREE.Shape();
    points.forEach((point, index) => {
        const localX = point.x - origin.x;
        const localY = origin.y - point.y;
        if (index === 0) shape.moveTo(localX, localY);
        else shape.lineTo(localX, localY);
    });
    shape.closePath();
    const faceMinX = points.length ? Math.min(...points.map(point => point.x)) : origin.x;
    const faceMaxX = points.length ? Math.max(...points.map(point => point.x)) : origin.x;
    return makeThickShapeGeo(
        shape,
        thickness,
        bounds,
        (x, y) => ({ x: origin.x + x, y: origin.y - y }),
        { min: faceMinX, max: faceMaxX },
    );
};

function GenericFaceMesh({
    face, nodes, origin, thickness, bounds, texture, color,
}: {
    face: RigFace;
    nodes: Record<string, RigPoint>;
    origin: { x: number; y: number };
    thickness: number;
    bounds: AtlasBounds;
    texture?: THREE.Texture | null;
    color: string;
}) {
    const geometry = useMemo(
        () => makeGenericFaceGeo(face, nodes, origin, thickness, bounds),
        [face, nodes, origin, thickness, bounds],
    );
    useEffect(() => () => geometry.dispose(), [geometry]);
    return (
        <mesh geometry={geometry}>
            <ThickFaceMaterials texture={texture} color={color} />
            <Edges threshold={15} color="#52525b" />
        </mesh>
    );
}

// Bir menteşe dalı: animasyonlu grup, menteşe orta noktasına (ebeveyn orijinine
// göre) oturur; çocuk yüz ağacı bu grup içinde menteşe merkezli kurulur.
function GenericHingeBranch({
    branch, parentOrigin, topology, thickness, bounds, anim, total, texture, bodyColor, flapColor,
}: {
    branch: RigTreeBranch;
    parentOrigin: { x: number; y: number };
    topology: RigTopology;
    thickness: number;
    bounds: AtlasBounds;
    anim: any;
    total: number;
    texture: THREE.Texture | null;
    bodyColor: string;
    flapColor: string;
}) {
    const sourcePoint = topology.nodes[branch.hinge.sourceId];
    const targetPoint = topology.nodes[branch.hinge.targetId];
    const mid = useMemo(() => (
        sourcePoint && targetPoint
            ? { x: (sourcePoint.x + targetPoint.x) / 2, y: (sourcePoint.y + targetPoint.y) / 2 }
            : null
    ), [sourcePoint, targetPoint]);

    // inward=1, outward=-1. Taban işaret: yatay pilyajda (axis 'x') menteşenin
    // üstündeki çocuk yüz +1; dikey pilyajda (axis 'y') soldaki çocuk yüz +1.
    const directionMultiplier: 1 | -1 = branch.direction === 'outward' ? -1 : 1;
    const axis = branch.hinge.axis;
    const baseSign = mid
        ? (axis === 'x'
            ? (branch.child.face.centroid.y < mid.y ? 1 : -1)
            : (branch.child.face.centroid.x < mid.x ? 1 : -1))
        : 1;
    const rotation = useMemo(() => anim.to(
        (p: number) => baseSign * directionMultiplier * seqT(p, branch.order, total) * branch.angle,
    ), [anim, branch, total, baseSign, directionMultiplier]);

    if (!mid || axis === 'diagonal') return null;

    const position: [number, number, number] = [mid.x - parentOrigin.x, parentOrigin.y - mid.y, 0];
    return (
        <ThicknessHinge axis={axis} position={position} rotation={rotation} thickness={thickness} direction={directionMultiplier}>
            <GenericFaceNode
                node={branch.child}
                origin={mid}
                color={flapColor}
                topology={topology}
                thickness={thickness}
                bounds={bounds}
                anim={anim}
                total={total}
                texture={texture}
                bodyColor={bodyColor}
                flapColor={flapColor}
            />
        </ThicknessHinge>
    );
}

// Yüz düğümü: kendi mesh'i + her menteşe dalı özyinelemeli.
function GenericFaceNode({
    node, origin, color, topology, thickness, bounds, anim, total, texture, bodyColor, flapColor,
}: {
    node: RigTreeNode;
    origin: { x: number; y: number };
    color: string;
    topology: RigTopology;
    thickness: number;
    bounds: AtlasBounds;
    anim: any;
    total: number;
    texture: THREE.Texture | null;
    bodyColor: string;
    flapColor: string;
}) {
    return (
        <>
            <GenericFaceMesh face={node.face} nodes={topology.nodes} origin={origin} thickness={thickness} bounds={bounds} texture={texture} color={color} />
            {node.children.map(branch => (
                <GenericHingeBranch
                    key={branch.hinge.id}
                    branch={branch}
                    parentOrigin={origin}
                    topology={topology}
                    thickness={thickness}
                    bounds={bounds}
                    anim={anim}
                    total={total}
                    texture={texture}
                    bodyColor={bodyColor}
                    flapColor={flapColor}
                />
            ))}
        </>
    );
}

// Kök yüz ağırlık merkezine oturur; -90°X ile düz yerleşim sahneye yatay döner.
function GenericRig({ tree, topology, thickness, bounds, anim, texture, bodyColor, flapColor }: {
    tree: RigTree;
    topology: RigTopology;
    thickness: number;
    bounds: AtlasBounds;
    anim: any;
    texture: THREE.Texture | null;
    bodyColor: string;
    flapColor: string;
}) {
    if (!tree.root) return null;
    return (
        <group rotation-x={-HALF_PI}>
            <GenericFaceNode
                node={tree.root}
                origin={tree.root.face.centroid}
                color={bodyColor}
                topology={topology}
                thickness={thickness}
                bounds={bounds}
                anim={anim}
                total={tree.total}
                texture={texture}
                bodyColor={bodyColor}
                flapColor={flapColor}
            />
        </group>
    );
}

function Diecut3DPreview({
    width: w, height: h, depth: d, flap: f, glue: g, thickness: requestedThickness = 0.45, templateId,
    foldEdges = EMPTY_FOLD_EDGES,
    rigTopology = null,
    rigConfig,
    texture = null,
    textureSource = null,
    bodyColor = '#fafafa',
    flapColor = '#e4e4e7',
}: Diecut3DPreviewProps) {
    const [progress, setProgress] = useState(0); // 0–100 slider değeri
    const [centeredProgress, setCenteredProgress] = useState(0);
    const handleFoldAnimationRest = useCallback(() => setCenteredProgress(progress), [progress]);
    const thickness = Number.isFinite(requestedThickness)
        ? Math.min(10, Math.max(0.05, requestedThickness))
        : 0.45;

    const normalizedTemplateId = normalizeTemplateId(templateId);

    // Pilyaj metaverisinden (foldOrder/foldAngle) katlama planı çözülür.
    const foldPlan = useMemo(
        () => resolveFoldPlan(normalizedTemplateId, foldEdges),
        [normalizedTemplateId, foldEdges],
    );

    // Rig seçimi: kod-tanımlı rig veya generic graph rig. Etkin rig config'i
    // kod rig'inden önce gelir; desteklenmeyen kod + geçerli topoloji otomatik
    // generic'e düşer; etkin ama geçersiz generic, kod rig'ine geri döner.
    const ExplicitRig = supportsDiecut3DTemplate(normalizedTemplateId)
        ? RIG_COMPONENTS[normalizedTemplateId as SupportedDiecut3DTemplateId]
        : null;
    const genericTree = useMemo(
        () => (rigTopology ? buildRigTree(rigTopology, rigConfig?.rootFaceId, rigConfig?.hingeOverrides) : null),
        [rigTopology, rigConfig?.rootFaceId, rigConfig?.hingeOverrides],
    );
    const genericReady = Boolean(genericTree?.root);
    const useGenericRig = genericReady && (rigConfig?.enabled === true || !ExplicitRig);

    // Aktif animasyon planı generic ağaçtan, yoksa kod rig planından gelir.
    const activeTotal = useGenericRig && genericTree ? genericTree.total : foldPlan.total;
    const activeParts = useMemo(
        () => (useGenericRig && genericTree
            ? genericTree.parts
            : Object.values(foldPlan.parts).map(part => ({ label: part.label, order: part.order }))),
        [useGenericRig, genericTree, foldPlan],
    );

    // Şablon/rig/kök/parça sırası/menteşe hiyerarşisi değişiminde slider
    // sıfırlanır — Canvas remount edilmez. İmza koordinatsız tutulur: ölçü
    // değişimi topolojiyi yenilese de aynı parça sırası animasyonu sıfırlamaz.
    const rigSignature = useMemo(() => [
        normalizedTemplateId,
        useGenericRig ? 'generic' : 'explicit',
        genericTree?.root?.face.id ?? '',
        ...Object.entries(rigConfig?.hingeOverrides ?? {})
            .map(([hingeId, override]) => `${hingeId}:${override.parentFaceId}>${override.childFaceId}`)
            .sort(),
        ...activeParts.map(part => `${part.label}:${part.order}`).sort(),
    ].join('|'), [normalizedTemplateId, useGenericRig, genericTree, activeParts, rigConfig?.hingeOverrides]);
    useEffect(() => setProgress(0), [rigSignature]);

    // Atlas sınırları: geçerli bir textureSource verilirse onun bounds'u,
    // yoksa şablona özgü fiziksel yerleşim kullanılır.
    // Primitive'lere indirgenir ki renk/edge güncellemeleri geometriyi yenilemesin.
    const sourceMinX = textureSource?.minX ?? Number.NaN;
    const sourceMinY = textureSource?.minY ?? Number.NaN;
    const sourceWidth = textureSource?.width ?? Number.NaN;
    const sourceHeight = textureSource?.height ?? Number.NaN;
    const bounds = useMemo<AtlasBounds>(() => {
        if (
            Number.isFinite(sourceMinX) && Number.isFinite(sourceMinY) &&
            Number.isFinite(sourceWidth) && Number.isFinite(sourceHeight) &&
            sourceWidth > 0 && sourceHeight > 0
        ) {
            return {
                minX: sourceMinX,
                minY: sourceMinY,
                width: sourceWidth,
                height: sourceHeight,
            };
        }
        if (normalizedTemplateId === 'FEFCO-0401') {
            return { minX: 0, minY: 0, width: w + 2 * d, height: 2 * w + 2 * d + h };
        }
        return { minX: 0, minY: 0, width: g + 2 * d + 2 * w, height: 2 * f + h };
    }, [sourceMinX, sourceMinY, sourceWidth, sourceHeight, normalizedTemplateId, g, d, w, f, h]);

    // textureSource → rasterize edilmiş tam-layout CanvasTexture
    const canvasTexture = useMemo(
        () => (textureSource ? createCanvasTexture(textureSource) : null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [textureSource, textureSource?.revision],
    );
    useEffect(() => () => canvasTexture?.dispose(), [canvasTexture]);

    const mappedTexture = texture ?? canvasTexture;

    // Slider değeri yaya bağlanır; sürükleme sırasında da yumuşak geçiş sağlanır.
    const { anim } = useSpring({
        anim: progress,
        config: { mass: 1, tension: 180, friction: 26 },
        onRest: handleFoldAnimationRest,
    });

    // Kamera mesafesi ve merkezleme ölçülerden türetilir.
    const maxDim = Math.max(bounds.width, bounds.height, w, h, d, f, g, 1);
    const camDist = maxDim * 1.4;
    const centerCacheKey = useMemo(
        () => ({ rigSignature, centeredProgress, bounds, w, h, d, f, g, thickness, rigTopology, genericTree, foldPlan }),
        [rigSignature, centeredProgress, bounds, w, h, d, f, g, thickness, rigTopology, genericTree, foldPlan],
    );

    const phaseSpan = 100 / activeTotal;
    const currentPhase = Math.min(activeTotal, Math.max(1, Math.floor(progress / phaseSpan) + 1));
    const phasePartLabels = [...new Set(
        activeParts
            .filter(part => part.order === currentPhase)
            .map(part => part.label)
    )];
    const phaseLabel = `${currentPhase}/${activeTotal} · ${phasePartLabels.length ? phasePartLabels.join(' + ') : 'Boş sıra'}`;

    return (
        <div className="w-full h-full relative">
            {/* Sıralı katlama slider'ı */}
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 w-[min(420px,80%)] bg-white/90 dark:bg-zinc-800/90 backdrop-blur border border-border rounded-xl shadow-sm px-4 py-3">
                <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{phaseLabel}</span>
                    <span className="text-[10px] font-mono font-bold text-indigo-500">%{Math.round(progress)}</span>
                </div>
                <input
                    type="range"
                    min={0} max={100} step={1}
                    value={progress}
                    onChange={e => setProgress(Number(e.target.value))}
                    className="w-full h-1.5 accent-indigo-500 cursor-pointer"
                />
                <div className="flex justify-between text-[9px] text-muted-foreground/60 font-mono mt-1">
                    <span>Açık (2D)</span>
                    <span>Kapalı (3D)</span>
                </div>
            </div>

            <Canvas dpr={CANVAS_DPR} frameloop="demand">
                {/* near=0.01 → yakın zoom'da clipping olmaz; ayrı dış/iç kapak ve
                    kenar malzemeleri her bakış yönünde doğru yüzeyi gösterir. */}
                <PerspectiveCamera
                    makeDefault
                    position={[camDist * 0.6, maxDim * 0.7, camDist]}
                    fov={35}
                    near={0.01}
                    far={maxDim * 100}
                />

                <ambientLight intensity={0.65} />
                <directionalLight position={[maxDim, maxDim * 1.5, maxDim]} intensity={1.4} />
                <directionalLight position={[-maxDim, maxDim * 0.5, -maxDim]} intensity={0.4} />

                <Center cacheKey={centerCacheKey} rotation={ROOT_ORIENTATION}>
                    {useGenericRig && genericTree && rigTopology ? (
                        <GenericRig
                            tree={genericTree}
                            topology={rigTopology}
                            thickness={thickness}
                            bounds={bounds}
                            anim={anim}
                            texture={mappedTexture}
                            bodyColor={bodyColor}
                            flapColor={flapColor}
                        />
                    ) : ExplicitRig ? (
                        <ExplicitRig
                            w={w} h={h} d={d} f={f} g={g}
                            thickness={thickness}
                            bounds={bounds}
                            anim={anim}
                            foldPlan={foldPlan}
                            texture={mappedTexture}
                            bodyColor={bodyColor}
                            flapColor={flapColor}
                        />
                    ) : null}
                </Center>

                <OrbitControls makeDefault enableDamping dampingFactor={0.08} />
                <GizmoHelper alignment="top-right" margin={[80, 80]}>
                    <GizmoViewport
                        axisColors={['#ef4444', '#22c55e', '#3b82f6']}
                        labelColor="white"
                    />
                </GizmoHelper>
            </Canvas>
        </div>
    );
}

export default React.memo(Diecut3DPreview);
