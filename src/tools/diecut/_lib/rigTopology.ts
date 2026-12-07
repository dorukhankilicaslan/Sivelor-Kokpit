// apps/panel/app/(dashboard)/workspace/_tools/diecut/_lib/rigTopology.ts
//
// ─── GENERIC RIG TOPOLOJİ ÇIKARICI ──────────────────────────────────────────
// Saf/deterministik düzlemsel topoloji çıkarımı ve menteşe ağacı kurulumu.
// Hiçbir UI/3D/DB bağımlılığı yoktur: girdi hesaplanmış düğüm koordinatları
// ve edge listesi, çıktı sınırlı yüzler, iki yüzü birleştiren pilyaj menteşeleri
// ve kök yüzden BFS ile kurulan katlama ağacıdır.
//
// Not: Düğüm olarak var olmayan kesişimler hesaplanmaz; mevcut DB analizi
// tüm pilyajların yatay/dikey olduğunu ve mevcut-düğüm bölünmesinin yeterli
// olduğunu gösterdi. Çapraz segmentler uyarıyla korunur.
import { resolveFoldAngleRadians, type DiecutEdge, type DiecutRigHingeOverride, type FoldDirection } from '../_data/parametricTemplates'

export type RigPoint = { id: string; x: number; y: number };
export type RigSourceEdge = Pick<DiecutEdge, 'id' | 'sourceId' | 'targetId' | 'type' | 'foldOrder' | 'foldAngle' | 'foldDirection'>;
export type RigAxis = 'x' | 'y' | 'diagonal';
export type RigSegment = { id: string; edgeId: string; sourceId: string; targetId: string; type: DiecutEdge['type']; axis: RigAxis };
export type RigFace = { id: string; nodeIds: string[]; area: number; centroid: { x: number; y: number } };
export type RigHinge = { id: string; edgeId: string; sourceId: string; targetId: string; faceIds: [string, string]; axis: RigAxis };
export type RigTopology = { nodes: Record<string, RigPoint>; edges: Record<string, RigSourceEdge>; segments: RigSegment[]; faces: RigFace[]; hinges: RigHinge[]; defaultRootFaceId: string | null; warnings: string[] };
export type RigTreeBranch = { hinge: RigHinge; order: number; angle: number; direction: FoldDirection; depth: number; child: RigTreeNode };
export type RigTreeNode = { face: RigFace; children: RigTreeBranch[] };
export type RigTree = { root: RigTreeNode | null; total: number; parts: Array<{ hingeId: string; label: string; order: number }>; warnings: string[] };

const EPSILON = 1e-6;

// Aynı düğüm çiftini üreten edge'lerde metaveri önceliği: pilyaj katlanabilir kalmalı.
const TYPE_PRIORITY: Record<DiecutEdge['type'], number> = { crease: 3, perforation: 2, cut: 1 };

const sortedPair = (a: string, b: string) => [a, b].sort().join('|');
const byId = <T extends { id: string }>(a: T, b: T) => a.id.localeCompare(b.id);

export function buildRigTopology(points: RigPoint[], edges: RigSourceEdge[]): RigTopology {
    const warnings: string[] = [];

    // 1. Yalnızca sonlu koordinatlı noktalar
    const nodes: Record<string, RigPoint> = {};
    for (const point of points) {
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
            warnings.push(`Sonlu olmayan nokta atlandı: ${point.id}`);
            continue;
        }
        nodes[point.id] = point;
    }
    const allPoints = Object.values(nodes);

    // 2–3. Her edge, kapalı segment üzerinde doğrusal duran TÜM mevcut noktalardan bölünür.
    const sourceEdges: Record<string, RigSourceEdge> = {};
    const segmentsByPair = new Map<string, RigSegment>();
    for (const edge of edges) {
        const a = nodes[edge.sourceId];
        const b = nodes[edge.targetId];
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const length = Math.hypot(dx, dy);
        if (length <= EPSILON) continue;
        sourceEdges[edge.id] = edge;

        const hits: Array<{ point: RigPoint; t: number }> = [];
        for (const point of allPoints) {
            const apx = point.x - a.x;
            const apy = point.y - a.y;
            const t = (apx * dx + apy * dy) / (length * length);
            if (t < -EPSILON || t > 1 + EPSILON) continue;
            const cross = Math.abs(apx * dy - apy * dx);
            if (cross > EPSILON * Math.max(1, length)) continue;
            hits.push({ point, t: Math.min(1, Math.max(0, t)) });
        }
        hits.sort((p, q) => p.t - q.t);

        const kept: Array<{ point: RigPoint; t: number }> = [];
        for (const hit of hits) {
            const last = kept[kept.length - 1];
            if (last && (last.point.id === hit.point.id || Math.abs(hit.t - last.t) <= EPSILON)) continue;
            kept.push(hit);
        }
        for (let i = 0; i < kept.length - 1; i++) {
            const u = kept[i].point;
            const v = kept[i + 1].point;
            const sdx = v.x - u.x;
            const sdy = v.y - u.y;
            if (Math.hypot(sdx, sdy) <= EPSILON) continue;
            const pair = sortedPair(u.id, v.id);
            const axis: RigAxis = Math.abs(sdy) <= EPSILON ? 'x' : Math.abs(sdx) <= EPSILON ? 'y' : 'diagonal';
            const existing = segmentsByPair.get(pair);
            if (existing && TYPE_PRIORITY[existing.type] >= TYPE_PRIORITY[edge.type]) continue;
            segmentsByPair.set(pair, {
                id: `segment:${edge.id}:${pair}`,
                edgeId: edge.id,
                sourceId: u.id,
                targetId: v.id,
                type: edge.type,
                axis,
            });
        }
    }
    const segments = [...segmentsByPair.values()];

    // 4. Nokta komşuluğu: y-aşağı ekran koordinatlarında atan2 açısına göre artan sıra
    const adjacency = new Map<string, string[]>();
    for (const segment of segments) {
        if (!adjacency.has(segment.sourceId)) adjacency.set(segment.sourceId, []);
        if (!adjacency.has(segment.targetId)) adjacency.set(segment.targetId, []);
        adjacency.get(segment.sourceId)!.push(segment.targetId);
        adjacency.get(segment.targetId)!.push(segment.sourceId);
    }
    for (const [nodeId, neighbors] of adjacency) {
        const node = nodes[nodeId];
        neighbors.sort((na, nb) => {
            const pa = nodes[na];
            const pb = nodes[nb];
            return Math.atan2(pa.y - node.y, pa.x - node.x) - Math.atan2(pb.y - node.y, pb.x - node.x);
        });
    }

    // 5. Yönlü yarı-kenar dolaşımı: varışta ters komşunun SIRALI dairesel
    // listesindeki ÖNCEKİ komşu seçilir → sınırlı yüzler tutarlı işaretli alanla çıkar.
    const visitedHalfEdges = new Set<string>();
    const facesById = new Map<string, RigFace>();
    const walkLimit = Math.max(32, segments.length * 4);

    for (const segment of segments) {
        const directions: Array<[string, string]> = [
            [segment.sourceId, segment.targetId],
            [segment.targetId, segment.sourceId],
        ];
        for (const [startU, startV] of directions) {
            if (visitedHalfEdges.has(`${startU}|${startV}`)) continue;

            const faceNodes: string[] = [startU, startV];
            const traversed: string[] = [`${startU}|${startV}`];
            let prev = startU;
            let curr = startV;
            let closed = false;
            for (let i = 0; i < walkLimit; i++) {
                const neighbors = adjacency.get(curr);
                const idx = neighbors?.indexOf(prev) ?? -1;
                if (!neighbors || idx === -1) break;
                const next = neighbors[(idx - 1 + neighbors.length) % neighbors.length];
                traversed.push(`${curr}|${next}`);
                if (curr === startU && next === startV) {
                    closed = true;
                    break;
                }
                faceNodes.push(next);
                prev = curr;
                curr = next;
            }
            for (const key of traversed) visitedHalfEdges.add(key);
            if (!closed) continue;
            if (faceNodes.length > 1 && faceNodes[faceNodes.length - 1] === faceNodes[0]) faceNodes.pop();

            // Shoelace işaretli alan (y-aşağı koordinatlar)
            let twiceArea = 0;
            for (let i = 0; i < faceNodes.length; i++) {
                const p = nodes[faceNodes[i]];
                const q = nodes[faceNodes[(i + 1) % faceNodes.length]];
                twiceArea += p.x * q.y - q.x * p.y;
            }
            const area = twiceArea / 2;
            if (area <= EPSILON) continue;

            const uniqueIds = [...new Set(faceNodes)];
            if (uniqueIds.length < 3) continue;
            const faceId = `face:${[...uniqueIds].sort().join('~')}`;
            if (facesById.has(faceId)) continue;

            // Poligon ağırlık merkezi; dejenereyse düğüm ortalaması
            let crossSum = 0;
            let cxSum = 0;
            let cySum = 0;
            for (let i = 0; i < faceNodes.length; i++) {
                const p = nodes[faceNodes[i]];
                const q = nodes[faceNodes[(i + 1) % faceNodes.length]];
                const cross = p.x * q.y - q.x * p.y;
                crossSum += cross;
                cxSum += (p.x + q.x) * cross;
                cySum += (p.y + q.y) * cross;
            }
            let centroid: { x: number; y: number };
            if (Math.abs(crossSum) > EPSILON) {
                centroid = { x: cxSum / (3 * crossSum), y: cySum / (3 * crossSum) };
            } else {
                let ax = 0;
                let ay = 0;
                for (const id of uniqueIds) {
                    ax += nodes[id].x;
                    ay += nodes[id].y;
                }
                centroid = { x: ax / uniqueIds.length, y: ay / uniqueIds.length };
            }
            facesById.set(faceId, { id: faceId, nodeIds: faceNodes, area, centroid });
        }
    }

    // 6. Deterministik yüz sırası
    const faces = [...facesById.values()].sort(byId);

    // 7. Segment → yüz üyeliği (yüz sınırındaki yönsüz düğüm çiftleri)
    const faceIdsByPair = new Map<string, Set<string>>();
    for (const face of faces) {
        for (let i = 0; i < face.nodeIds.length; i++) {
            const pair = sortedPair(face.nodeIds[i], face.nodeIds[(i + 1) % face.nodeIds.length]);
            if (!faceIdsByPair.has(pair)) faceIdsByPair.set(pair, new Set());
            faceIdsByPair.get(pair)!.add(face.id);
        }
    }

    // 8. Tam iki sınırlı yüzü birleştiren pilyaj segmentleri menteşe olur
    const hinges: RigHinge[] = [];
    for (const segment of segments) {
        if (segment.axis === 'diagonal') {
            warnings.push(`Çapraz segment korundu (yeni kesişim düğümü hesaplanmaz): ${segment.id}`);
        }
        if (segment.type !== 'crease') continue;
        const pair = sortedPair(segment.sourceId, segment.targetId);
        const faceIds = [...(faceIdsByPair.get(pair) ?? [])].sort();
        if (faceIds.length !== 2) {
            warnings.push(`Pilyaj ${segment.edgeId} (${segment.id}) için ${faceIds.length} sınırlı yüz bulundu — menteşe atlandı`);
            continue;
        }
        hinges.push({
            id: `hinge:${segment.edgeId}:${pair}`,
            edgeId: segment.edgeId,
            sourceId: segment.sourceId,
            targetId: segment.targetId,
            faceIds: [faceIds[0], faceIds[1]],
            axis: segment.axis,
        });
    }

    // 9. Deterministik çıktı sırası ve varsayılan kök (en büyük alan, eşitlikte ID)
    segments.sort(byId);
    hinges.sort(byId);
    let defaultRootFaceId: string | null = null;
    for (const face of faces) {
        const current = defaultRootFaceId ? facesById.get(defaultRootFaceId) : undefined;
        if (!current || face.area > current.area) defaultRootFaceId = face.id;
    }
    if (faces.length === 0) warnings.push('Sınırlı yüz bulunamadı.');
    if (hinges.length === 0) warnings.push('İki sınırlı yüzü birleştiren pilyaj (menteşe) bulunamadı.');

    return { nodes, edges: sourceEdges, segments, faces, hinges, defaultRootFaceId, warnings };
}

export function buildRigTree(
    topology: RigTopology,
    requestedRootFaceId?: string,
    hingeOverrides: Record<string, DiecutRigHingeOverride> = {},
): RigTree {
    const warnings = [...topology.warnings];
    const faceById = new Map(topology.faces.map(face => [face.id, face]));

    // 1. İstenen kök yalnızca bulunursa; yoksa varsayılan
    const rootFace = (requestedRootFaceId ? faceById.get(requestedRootFaceId) : undefined)
        ?? (topology.defaultRootFaceId ? faceById.get(topology.defaultRootFaceId) : undefined);
    if (!rootFace) {
        return { root: null, total: 1, parts: [], warnings };
    }

    // 2. Yüz → menteşe komşuluğu (hinge id sıralı), BFS ile ağaç kurulumu
    const hingesByFace = new Map<string, RigHinge[]>();
    for (const hinge of topology.hinges) {
        for (const faceId of hinge.faceIds) {
            if (!hingesByFace.has(faceId)) hingesByFace.set(faceId, []);
            hingesByFace.get(faceId)!.push(hinge);
        }
    }
    for (const list of hingesByFace.values()) list.sort(byId);

    const visited = new Set<string>([rootFace.id]);
    const treeHingeIds = new Set<string>();
    const cycleWarned = new Set<string>();
    const invalidOverrideWarned = new Set<string>();
    const childrenByFace = new Map<string, Array<{ hinge: RigHinge; faceId: string; depth: number }>>();
    const queue: Array<{ faceId: string; depth: number }> = [{ faceId: rootFace.id, depth: 0 }];
    while (queue.length) {
        const { faceId, depth } = queue.shift()!;
        for (const hinge of hingesByFace.get(faceId) ?? []) {
            // Manuel parent/child ezmesi: geçerliyse hinge yönü sabitlenir;
            // geçersizse bir kez uyarılır ve otomatik davranışa dönülür.
            const override = hingeOverrides[hinge.id];
            const isValidOverride = Boolean(override)
                && override!.parentFaceId !== override!.childFaceId
                && hinge.faceIds.includes(override!.parentFaceId)
                && hinge.faceIds.includes(override!.childFaceId);
            if (override && !isValidOverride && !invalidOverrideWarned.has(hinge.id)) {
                invalidOverrideWarned.add(hinge.id);
                warnings.push(`Geçersiz menteşe hiyerarşisi ezmesi yok sayıldı: ${hinge.id}`);
            }

            // Geçerli ezme: yalnızca parent tarafından child'a gidilir;
            // child tarafındayken geriye (parent'a) geçilmez.
            let other: string | null;
            if (isValidOverride) {
                other = override!.parentFaceId === faceId ? override!.childFaceId : null;
            } else {
                other = hinge.faceIds[0] === faceId ? hinge.faceIds[1] : hinge.faceIds[0];
            }
            if (other === null) continue;

            if (visited.has(other)) {
                if (!treeHingeIds.has(hinge.id) && !cycleWarned.has(hinge.id)) {
                    cycleWarned.add(hinge.id);
                    warnings.push(`Çevrim (ağaç dışı) menteşe yok sayıldı: ${hinge.id}`);
                }
                continue;
            }
            visited.add(other);
            treeHingeIds.add(hinge.id);
            if (!childrenByFace.has(faceId)) childrenByFace.set(faceId, []);
            childrenByFace.get(faceId)!.push({ hinge, faceId: other, depth: depth + 1 });
            queue.push({ faceId: other, depth: depth + 1 });
        }
    }

    // 3. Dal metaverisi: foldOrder yoksa derinlik, foldAngle yoksa 90°
    const branchMeta = (hinge: RigHinge, depth: number): { order: number; angle: number; direction: FoldDirection } => {
        const edge = topology.edges[hinge.edgeId];
        const order = edge?.foldOrder !== undefined && Number.isFinite(edge.foldOrder)
            ? Math.min(20, Math.max(1, Math.round(edge.foldOrder)))
            : depth;
        const angle = resolveFoldAngleRadians(edge?.foldAngle);
        return { order, angle, direction: edge?.foldDirection ?? 'inward' };
    };

    // 4. Ağaç düğümlerini özyinelemeli kur; dallar hinge id sıralı
    const materialize = (faceId: string): RigTreeNode => ({
        face: faceById.get(faceId)!,
        children: (childrenByFace.get(faceId) ?? []).map(entry => {
            const meta = branchMeta(entry.hinge, entry.depth);
            return {
                hinge: entry.hinge,
                order: meta.order,
                angle: meta.angle,
                direction: meta.direction,
                depth: entry.depth,
                child: materialize(entry.faceId),
            };
        }),
    });
    const root = materialize(rootFace.id);

    const parts: RigTree['parts'] = [];
    for (const entries of childrenByFace.values()) {
        for (const entry of entries) {
            const meta = branchMeta(entry.hinge, entry.depth);
            parts.push({ hingeId: entry.hinge.id, label: entry.hinge.edgeId, order: meta.order });
        }
    }
    parts.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
    const total = Math.max(1, ...parts.map(part => part.order));

    for (const face of topology.faces) {
        if (!visited.has(face.id)) warnings.push(`Ulaşılamayan yüz: ${face.id}`);
    }

    return { root, total, parts, warnings };
}
