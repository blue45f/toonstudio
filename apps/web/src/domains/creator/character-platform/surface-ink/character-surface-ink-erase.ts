/**
 * 3D 펜선 지우개의 문서 편집(G03). 화면에서 맞은 리본 구간(세그먼트)을 받아 획을 통째로 지우거나, 지운 구간에서
 * 획을 나눈다. 세그먼트 i 는 표면점 i 와 i+1 사이의 리본이다. 맞은 구간을 모으는 판정은 뷰포트 쪽이 하고, 이 모듈은
 * 누르고 뗀 한 번의 결과를 문서에 한꺼번에 적용한다(되돌리기 한 단계).
 *
 * 나누기 규칙: 지우지 않은 연속 구간마다 새 획 하나(표면점 둘 이상, 메시 · 토폴로지 개정 · 파츠 범위 · 상태는 원래
 * 획 그대로). 원래 시작을 품은 조각만 시작 가늘기를, 원래 끝을 품은 조각만 끝 가늘기를 지킨다 — 리본의 진행도는
 * 표면점 번호 기준이므로 비율을 조각 길이에 맞게 다시 계산해 같은 표면점 수만큼 가늘어진다. 지운 자리는 2D
 * 지우개처럼 뭉툭하게 끊긴다. 필압은 표면점마다 있으므로 그대로 따라간다.
 *
 * 대칭 짝: 좌우 대칭이 켜져 있을 때(`mirrorPairs`)만 맞은 획의 짝도 같은 구간을 지운다. 대칭 펜은 원본 표면점
 * 하나마다 거울 표면점 하나를 두므로 보통 같은 번호이고, 표면점 수가 다르면 비율로 옮긴다. 꺼져 있으면 맞은 획만
 * 바뀐다. 나눈 조각은 짝을 버린다(조각끼리 새 짝을 맺지 않는다). 잠기거나 숨긴 레이어의 획은 맞아도, 짝이어도
 * 건드리지 않는다.
 *
 * 순수 모듈이다(three 없음).
 */
import {
  CHARACTER_SURFACE_INK_MAX_STROKES,
  type CharacterSurfaceInkDocument,
  type CharacterSurfaceInkLayer,
  type CharacterSurfaceInkStroke,
} from "../../contracts/character-document/character-surface-ink-schema";

export type CharacterSurfaceInkEraseMode = "stroke" | "partial";

/** strokeId → 맞은 세그먼트 번호. */
export type CharacterSurfaceInkEraseHits = ReadonlyMap<string, ReadonlySet<number>>;

/**
 * 지우기를 멈춘 까닭. `id`: 새 조각 식별자를 만들지 못했거나, 문서에 이미 있는(지우는 획 자신 포함) · 조각끼리
 * 겹치는 식별자를 받았다. `limit`: 나눈 조각 때문에 획 수 안전 한도를 넘는다.
 */
export type CharacterSurfaceInkEraseAbort = "id" | "limit";

export interface CharacterSurfaceInkEraseTargetOptions {
  /** 이 레이어의 획을 지울 수 있는지. 기본은 보이고 잠기지 않은 레이어. */
  readonly editableLayer?: (layer: CharacterSurfaceInkLayer) => boolean;
  /** 좌우 대칭이 켜져 있으면 true — 맞은 획의 짝도 같은 구간을 지운다. 기본은 맞은 획만. */
  readonly mirrorPairs?: boolean;
}

export interface CharacterSurfaceInkEraseOptions extends CharacterSurfaceInkEraseTargetOptions {
  /** 새 조각 식별자. null 이면 지우기 전체를 멈춘다(문서를 반쯤 바꾸지 않는다). */
  readonly nextId: () => string | null;
}

export interface CharacterSurfaceInkEraseResult {
  /** 바뀐 것이 없거나 멈췄으면 받은 문서 그대로. */
  readonly document: CharacterSurfaceInkDocument;
  /** 통째로 사라진 획. */
  readonly removed: number;
  /** 일부만 지워 남은 조각으로 바뀐 획. */
  readonly split: number;
  /** 남은 조각 수. */
  readonly pieces: number;
  readonly aborted: CharacterSurfaceInkEraseAbort | null;
}

type KeptRun = readonly [number, number];

const defaultEditableLayer = (layer: CharacterSurfaceInkLayer): boolean => layer.visible && !layer.locked;

/** 지우지 않은 연속 구간의 표면점 범위 [시작, 끝](끝 포함). 구간마다 표면점이 둘 이상이다. */
export function characterSurfaceInkKeptRuns(anchorCount: number, erased: ReadonlySet<number>): readonly KeptRun[] {
  const runs: KeptRun[] = [];
  let start = 0;
  for (let segment = 0; segment < anchorCount - 1; segment += 1) {
    if (!erased.has(segment)) continue;
    if (segment > start) runs.push([start, segment]);
    start = segment + 1;
  }
  if (anchorCount - 1 > start) runs.push([start, anchorCount - 1]);
  return runs;
}

/**
 * 표면점 수가 다른 짝으로 세그먼트를 비율대로 옮긴다. 같으면 그대로. 정수끼리 먼저 곱하고 한 번만 나눠
 * 경계가 딱 맞는 자리에서 소수 오차로 이웃 구간까지 지우지 않는다(표면점 수 안전 한도 안에서는 곱이 2^53 보다
 * 작아 몫의 내림 · 올림이 정확하다).
 */
export function mapCharacterSurfaceInkSegments(
  segments: ReadonlySet<number>,
  fromAnchors: number,
  toAnchors: number,
): ReadonlySet<number> {
  if (fromAnchors === toAnchors) return new Set(segments);
  const fromSegments = Math.max(1, fromAnchors - 1);
  const toSegments = Math.max(0, toAnchors - 1);
  const mapped = new Set<number>();
  for (const segment of segments) {
    const first = Math.max(0, Math.floor((segment * toSegments) / fromSegments));
    const last = Math.min(toSegments - 1, Math.ceil(((segment + 1) * toSegments) / fromSegments) - 1);
    for (let target = first; target <= last; target += 1) mapped.add(target);
  }
  return mapped;
}

function validSegments(stroke: CharacterSurfaceInkStroke, segments: Iterable<number>): ReadonlySet<number> {
  const valid = new Set<number>();
  for (const segment of segments) {
    if (Number.isSafeInteger(segment) && segment >= 0 && segment < stroke.anchors.length - 1) valid.add(segment);
  }
  return valid;
}

/** `taken` 은 이미 쓰는 식별자. 받은 새 식별자를 더해 가며 겹치면 null 로 멈춘다. */
function piecesFromRuns(
  stroke: CharacterSurfaceInkStroke,
  runs: readonly KeptRun[],
  nextId: () => string | null,
  taken: Set<string>,
): readonly CharacterSurfaceInkStroke[] | null {
  const lastAnchor = stroke.anchors.length - 1;
  const { pairId: _pairId, ...base } = stroke;
  const pieces: CharacterSurfaceInkStroke[] = [];
  for (const [start, end] of runs) {
    const strokeId = nextId();
    if (!strokeId || strokeId.trim().length === 0 || taken.has(strokeId)) return null;
    taken.add(strokeId);
    const scale = lastAnchor / (end - start);
    pieces.push(Object.freeze({
      ...base,
      strokeId,
      anchors: Object.freeze(stroke.anchors.slice(start, end + 1)),
      style: Object.freeze({
        ...stroke.style,
        taperStart: start === 0 ? Math.min(1, stroke.style.taperStart * scale) : 0,
        taperEnd: end === lastAnchor ? Math.min(1, stroke.style.taperEnd * scale) : 0,
      }),
    }));
  }
  return Object.freeze(pieces);
}

/**
 * 한 획을 지운 구간에서 나눈다. 조각은 짝 식별자를 갖지 않는다. 다 지웠으면 빈 배열, 지울 구간이 없으면 받은 획
 * 하나를 그대로 돌려준다. 식별자를 만들지 못하거나 원래 획 · 다른 조각과 같은 식별자를 받으면 null.
 */
export function splitCharacterSurfaceInkStroke(
  stroke: CharacterSurfaceInkStroke,
  erased: ReadonlySet<number>,
  nextId: () => string | null,
): readonly CharacterSurfaceInkStroke[] | null {
  if (validSegments(stroke, erased).size === 0) return Object.freeze([stroke]);
  return piecesFromRuns(stroke, characterSurfaceInkKeptRuns(stroke.anchors.length, erased), nextId, new Set([stroke.strokeId]));
}

/**
 * 실제로 지울 획과 구간. 지울 수 없는 레이어의 획 · 없는 획 · 범위 밖 세그먼트는 뺀다. `mirrorPairs` 면 맞은 획의
 * 짝(지울 수 있는 레이어에 있을 때만)에 옮긴 구간을 더한다.
 */
export function characterSurfaceInkEraseTargets(
  document: CharacterSurfaceInkDocument,
  hits: CharacterSurfaceInkEraseHits,
  options: CharacterSurfaceInkEraseTargetOptions = {},
): ReadonlyMap<string, ReadonlySet<number>> {
  const editableLayer = options.editableLayer ?? defaultEditableLayer;
  const strokes = new Map<string, CharacterSurfaceInkStroke>();
  const pairs = new Map<string, CharacterSurfaceInkStroke[]>();
  for (const layer of document.layers) {
    if (!editableLayer(layer)) continue;
    for (const stroke of layer.strokes) {
      strokes.set(stroke.strokeId, stroke);
      if (stroke.pairId === undefined) continue;
      const members = pairs.get(stroke.pairId) ?? [];
      members.push(stroke);
      pairs.set(stroke.pairId, members);
    }
  }
  const targets = new Map<string, Set<number>>();
  const add = (strokeId: string, segments: Iterable<number>): void => {
    const target = targets.get(strokeId) ?? new Set<number>();
    for (const segment of segments) target.add(segment);
    if (target.size > 0) targets.set(strokeId, target);
  };
  for (const [strokeId, segments] of hits) {
    const stroke = strokes.get(strokeId);
    if (!stroke) continue;
    const valid = validSegments(stroke, segments);
    if (valid.size === 0) continue;
    add(strokeId, valid);
    if (!options.mirrorPairs || stroke.pairId === undefined) continue;
    for (const partner of pairs.get(stroke.pairId) ?? []) {
      if (partner.strokeId === strokeId) continue;
      add(partner.strokeId, validSegments(partner, mapCharacterSurfaceInkSegments(valid, stroke.anchors.length, partner.anchors.length)));
    }
  }
  return targets;
}

function unchangedErase(document: CharacterSurfaceInkDocument, aborted: CharacterSurfaceInkEraseAbort | null): CharacterSurfaceInkEraseResult {
  return Object.freeze({ document, removed: 0, split: 0, pieces: 0, aborted });
}

interface ErasePlan {
  readonly stroke: CharacterSurfaceInkStroke;
  readonly runs: readonly KeptRun[];
}

/**
 * 지우개 한 번(누르고 떼기)의 결과를 문서에 적용한다. 조각은 원래 획 자리에 순서대로 들어간다. 바뀐 것이 없으면
 * 받은 문서 그대로이고, 식별자를 못 만들거나(이미 문서에 있는 식별자 포함) 획 수 한도를 넘으면 아무것도 바꾸지
 * 않고 `aborted` 로 알린다(한도는 식별자를 만들기 전에 본다). 그래서 결과 문서는 늘 문서 검사를 통과한다.
 */
export function eraseCharacterSurfaceInk(
  document: CharacterSurfaceInkDocument,
  hits: CharacterSurfaceInkEraseHits,
  mode: CharacterSurfaceInkEraseMode,
  options: CharacterSurfaceInkEraseOptions,
): CharacterSurfaceInkEraseResult {
  const editableLayer = options.editableLayer ?? defaultEditableLayer;
  const targets = characterSurfaceInkEraseTargets(document, hits, options);
  if (targets.size === 0) return unchangedErase(document, null);
  const plans: ErasePlan[] = [];
  let strokeCount = 0;
  for (const layer of document.layers) {
    strokeCount += layer.strokes.length;
    if (!editableLayer(layer)) continue;
    for (const stroke of layer.strokes) {
      const segments = targets.get(stroke.strokeId);
      if (!segments) continue;
      plans.push({ stroke, runs: mode === "stroke" ? [] : characterSurfaceInkKeptRuns(stroke.anchors.length, segments) });
    }
  }
  const pieces = plans.reduce((total, plan) => total + plan.runs.length, 0);
  if (strokeCount - plans.length + pieces > CHARACTER_SURFACE_INK_MAX_STROKES) return unchangedErase(document, "limit");
  const replaced = new Map<string, readonly CharacterSurfaceInkStroke[]>();
  const taken = new Set(document.layers.flatMap((layer) => layer.strokes.map((stroke) => stroke.strokeId)));
  for (const plan of plans) {
    const next = piecesFromRuns(plan.stroke, plan.runs, options.nextId, taken);
    if (!next) return unchangedErase(document, "id");
    replaced.set(plan.stroke.strokeId, next);
  }
  const removed = plans.filter((plan) => plan.runs.length === 0).length;
  const layers = document.layers.map((layer) => {
    if (!layer.strokes.some((stroke) => replaced.has(stroke.strokeId))) return layer;
    return Object.freeze({ ...layer, strokes: Object.freeze(layer.strokes.flatMap((stroke) => replaced.get(stroke.strokeId) ?? [stroke])) });
  });
  return Object.freeze({
    document: Object.freeze({ ...document, layers: Object.freeze(layers) }),
    removed,
    split: plans.length - removed,
    pieces,
    aborted: null,
  });
}
