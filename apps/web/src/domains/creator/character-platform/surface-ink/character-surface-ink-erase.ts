/**
 * 3D 펜선 지우개의 문서 편집(G03). 화면에서 맞은 리본 구간(세그먼트)을 받아 획을 통째로 지우거나, 지운 구간에서 획을
 * 나눈다. 세그먼트 i 는 표면점 i 와 i+1 사이의 리본이다.
 *
 * 나누기 규칙: 지운 세그먼트가 아닌 연속 구간마다 새 획 하나(표면점 둘 이상). 원래 시작을 품은 조각만 시작 테이퍼를,
 * 원래 끝을 품은 조각만 끝 테이퍼를 지킨다 — 테이퍼 비율은 조각 길이에 맞게 다시 계산해 같은 표면점 수만큼 가늘어진다.
 * 지운 자리는 2D 지우개처럼 뭉툭하게 끊긴다. 필압은 표면점마다 있으므로 그대로 따라간다.
 *
 * 대칭 짝: 한쪽을 지우면 짝도 같은 구간을 지운다(표면점 수가 같으면 같은 번호, 다르면 비율로 옮긴다). 두 획의 조각 수가
 * 같으면 조각끼리 새 짝을 맺고, 다르면 짝을 풀어 짝마다 두 획 규칙을 지킨다. 잠기거나 숨긴 레이어의 획은 건드리지 않는다.
 */
import type { CharacterSurfaceInkDocument, CharacterSurfaceInkLayer, CharacterSurfaceInkStroke } from "./character-surface-ink";

export type CharacterSurfaceInkEraseMode = "stroke" | "partial";

/** strokeId → 맞은 세그먼트 번호. */
export type CharacterSurfaceInkEraseHits = ReadonlyMap<string, ReadonlySet<number>>;

export type CharacterSurfaceInkIdKind = "stroke" | "pair";

export interface CharacterSurfaceInkEraseOptions {
  /** 새 조각 · 새 짝 식별자. null 이면 지우기 전체를 멈춘다(문서를 반쯤 바꾸지 않는다). */
  readonly nextId: (kind: CharacterSurfaceInkIdKind) => string | null;
  /** 이 레이어의 획을 지울 수 있는지. 기본은 보이고 잠기지 않은 레이어. */
  readonly editableLayer?: (layer: CharacterSurfaceInkLayer) => boolean;
}

export interface CharacterSurfaceInkEraseResult {
  readonly document: CharacterSurfaceInkDocument;
  /** 통째로 사라진 획. */
  readonly removed: number;
  /** 일부만 지워 남은 조각으로 바뀐 획. */
  readonly split: number;
  /** 남은 조각 수. */
  readonly pieces: number;
  /** 식별자를 만들지 못해 아무것도 바꾸지 않았다. */
  readonly aborted: boolean;
}

const defaultEditable = (layer: CharacterSurfaceInkLayer) => layer.visible && !layer.locked;

/** 지우지 않은 연속 구간의 표면점 범위 [시작, 끝](끝 포함). 구간마다 표면점이 둘 이상이다. */
export function characterSurfaceInkKeptRuns(anchorCount: number, erased: ReadonlySet<number>): readonly (readonly [number, number])[] {
  const runs: (readonly [number, number])[] = [];
  let start = 0;
  for (let segment = 0; segment < anchorCount - 1; segment += 1) {
    if (!erased.has(segment)) continue;
    if (segment > start) runs.push([start, segment]);
    start = segment + 1;
  }
  if (anchorCount - 1 > start) runs.push([start, anchorCount - 1]);
  return runs;
}

/** 표면점 수가 다른 짝으로 세그먼트를 옮긴다. 같으면 그대로. */
export function mapCharacterSurfaceInkSegments(
  segments: ReadonlySet<number>,
  fromAnchors: number,
  toAnchors: number,
): Set<number> {
  if (fromAnchors === toAnchors) return new Set(segments);
  const fromSegments = Math.max(1, fromAnchors - 1);
  const toSegments = Math.max(0, toAnchors - 1);
  const result = new Set<number>();
  for (const segment of segments) {
    const first = Math.floor((segment / fromSegments) * toSegments);
    const last = Math.ceil(((segment + 1) / fromSegments) * toSegments) - 1;
    for (let target = Math.max(0, first); target <= Math.min(toSegments - 1, last); target += 1) result.add(target);
  }
  return result;
}

/**
 * 한 획을 지운 구간에서 나눈다. 조각에는 원래 짝 식별자를 붙이지 않는다(짝은 호출한 쪽이 다시 맺는다).
 * 식별자를 만들지 못하면 null.
 */
export function splitCharacterSurfaceInkStroke(
  stroke: CharacterSurfaceInkStroke,
  erased: ReadonlySet<number>,
  nextId: () => string | null,
): readonly CharacterSurfaceInkStroke[] | null {
  const count = stroke.anchors.length;
  const runs = characterSurfaceInkKeptRuns(count, erased);
  const pieces: CharacterSurfaceInkStroke[] = [];
  const { pairId: _pairId, ...base } = stroke;
  for (const [start, end] of runs) {
    const strokeId = nextId();
    if (!strokeId) return null;
    const scale = (count - 1) / (end - start);
    pieces.push(Object.freeze({
      ...base,
      strokeId,
      anchors: Object.freeze(stroke.anchors.slice(start, end + 1)),
      style: Object.freeze({
        ...stroke.style,
        taperStart: start === 0 ? Math.min(1, stroke.style.taperStart * scale) : 0,
        taperEnd: end === count - 1 ? Math.min(1, stroke.style.taperEnd * scale) : 0,
      }),
    }));
  }
  return Object.freeze(pieces);
}

interface Located {
  readonly stroke: CharacterSurfaceInkStroke;
  readonly layerId: string;
}

function editableStrokes(document: CharacterSurfaceInkDocument, editable: (layer: CharacterSurfaceInkLayer) => boolean): Map<string, Located> {
  const located = new Map<string, Located>();
  for (const layer of document.layers) {
    if (!editable(layer)) continue;
    for (const stroke of layer.strokes) located.set(stroke.strokeId, { stroke, layerId: layer.layerId });
  }
  return located;
}

/** 맞은 구간에 짝의 구간을 더한다. 지울 수 없는 획 · 없는 세그먼트는 뺀다. */
export function expandCharacterSurfaceInkEraseToPairs(
  document: CharacterSurfaceInkDocument,
  hits: CharacterSurfaceInkEraseHits,
  editable: (layer: CharacterSurfaceInkLayer) => boolean = defaultEditable,
): Map<string, Set<number>> {
  const located = editableStrokes(document, editable);
  const expanded = new Map<string, Set<number>>();
  const add = (strokeId: string, segments: Iterable<number>) => {
    const target = expanded.get(strokeId) ?? new Set<number>();
    for (const segment of segments) target.add(segment);
    if (target.size > 0) expanded.set(strokeId, target);
  };
  for (const [strokeId, segments] of hits) {
    const stroke = located.get(strokeId)?.stroke;
    if (!stroke) continue;
    const valid = new Set([...segments].filter((segment) =>
      Number.isSafeInteger(segment) && segment >= 0 && segment < stroke.anchors.length - 1));
    if (valid.size === 0) continue;
    add(strokeId, valid);
    const partner = pairPartner(located, stroke);
    if (partner) add(partner.strokeId, mapCharacterSurfaceInkSegments(valid, stroke.anchors.length, partner.anchors.length));
  }
  return expanded;
}

function pairPartner(located: ReadonlyMap<string, Located>, stroke: CharacterSurfaceInkStroke): CharacterSurfaceInkStroke | null {
  if (!stroke.pairId) return null;
  for (const entry of located.values()) {
    if (entry.stroke.strokeId !== stroke.strokeId && entry.stroke.pairId === stroke.pairId) return entry.stroke;
  }
  return null;
}

const UNCHANGED = (document: CharacterSurfaceInkDocument, aborted: boolean): CharacterSurfaceInkEraseResult =>
  Object.freeze({ document, removed: 0, split: 0, pieces: 0, aborted });

/** 두 획이 모두 같은 수의 조각으로 나뉘었으면 조각끼리 새 짝을 맺는다. 식별자를 못 만들면 null. */
function repairPieces(
  own: readonly CharacterSurfaceInkStroke[],
  other: readonly CharacterSurfaceInkStroke[],
  nextId: () => string | null,
): readonly [readonly CharacterSurfaceInkStroke[], readonly CharacterSurfaceInkStroke[]] | null {
  const ownPieces: CharacterSurfaceInkStroke[] = [];
  const otherPieces: CharacterSurfaceInkStroke[] = [];
  for (const [index, piece] of own.entries()) {
    const partner = other[index];
    const pairId = nextId();
    if (!partner || !pairId) return null;
    ownPieces.push(Object.freeze({ ...piece, pairId }));
    otherPieces.push(Object.freeze({ ...partner, pairId }));
  }
  return [Object.freeze(ownPieces), Object.freeze(otherPieces)];
}

/** 지우개 한 번(누르고 떼기)의 결과를 문서에 적용한다. 바뀐 것이 없으면 받은 문서 그대로. */
export function eraseCharacterSurfaceInk(
  document: CharacterSurfaceInkDocument,
  hits: CharacterSurfaceInkEraseHits,
  mode: CharacterSurfaceInkEraseMode,
  options: CharacterSurfaceInkEraseOptions,
): CharacterSurfaceInkEraseResult {
  const editable = options.editableLayer ?? defaultEditable;
  const targets = expandCharacterSurfaceInkEraseToPairs(document, hits, editable);
  if (targets.size === 0) return UNCHANGED(document, false);
  const located = editableStrokes(document, editable);
  const replaced = new Map<string, readonly CharacterSurfaceInkStroke[]>();
  let removed = 0;
  let split = 0;
  let pieces = 0;
  for (const [strokeId, segments] of targets) {
    const stroke = located.get(strokeId)?.stroke;
    if (!stroke) continue;
    const next = mode === "stroke" ? [] : splitCharacterSurfaceInkStroke(stroke, segments, () => options.nextId("stroke"));
    if (!next) return UNCHANGED(document, true);
    replaced.set(strokeId, next);
    if (next.length === 0) removed += 1;
    else { split += 1; pieces += next.length; }
  }
  // 짝을 다시 맺는다: 두 획이 모두 바뀌었고 조각 수가 같을 때만. 아니면 조각은 짝 없이 남는다.
  const repaired = new Set<string>();
  for (const [strokeId, next] of [...replaced]) {
    const stroke = located.get(strokeId)?.stroke;
    const partner = stroke ? pairPartner(located, stroke) : null;
    const partnerPieces = partner ? replaced.get(partner.strokeId) : undefined;
    if (!partner || !partnerPieces || repaired.has(strokeId) || next.length === 0 || partnerPieces.length !== next.length) continue;
    const pairs = repairPieces(next, partnerPieces, () => options.nextId("pair"));
    if (!pairs) return UNCHANGED(document, true);
    replaced.set(strokeId, pairs[0]);
    replaced.set(partner.strokeId, pairs[1]);
    repaired.add(strokeId);
    repaired.add(partner.strokeId);
  }
  const layers = document.layers.map((layer) => {
    if (!layer.strokes.some((stroke) => replaced.has(stroke.strokeId))) return layer;
    return Object.freeze({
      ...layer,
      strokes: Object.freeze(layer.strokes.flatMap((stroke) => replaced.get(stroke.strokeId) ?? [stroke])),
    });
  });
  return Object.freeze({
    document: Object.freeze({ version: 1 as const, layers: Object.freeze(layers) }),
    removed,
    split,
    pieces,
    aborted: false,
  });
}
