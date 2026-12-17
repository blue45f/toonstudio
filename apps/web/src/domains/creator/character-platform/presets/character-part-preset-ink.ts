/**
 * 파츠 프리셋의 펜선 블록(G12) — 묶음 프리셋이 「이 파츠에 그린 펜선」을 담는 형식과, 적용할 때 지금 펜선과
 * 합치는 규칙.
 *
 * 획마다 두 가지 좌표를 함께 담는다.
 *  - 같은 토폴로지 계열(정점 수와 삼각형 연결이 같은 메시): 삼각형 번호 + 무게중심 좌표. 그대로 옮기면 정확하다.
 *  - 다른 두상: 얼굴 영역 표준 좌표(u, v, `character-face-canonical-frame.ts`). 적용할 때 다시 투영한다.
 * 다시 투영하지 못한 획은 지우지 않고 기존 `needs-reprojection` 상태로 둔다(표시만 멈춘다).
 *
 * 적용 선택지(숨은 수정키 대신 적용 팝오버에서 고른다):
 *  - `replace` 「프리셋 펜선 사용(기존 교체)」: 프리셋이 담은 파츠 위의 내 펜선을 지우고 프리셋 펜선을 넣는다.
 *  - `keep` 「내 펜선 유지」: 펜선은 그대로 두고 파츠만 바꾼다.
 *  - `both` 「둘 다」: 내 펜선을 두고 프리셋 펜선을 더한다.
 * 범위가 없는 예전 획과 잠기거나 숨긴 레이어의 획은 교체로 지우지 않는다. 프리셋 펜선을 더할 레이어가 잠겼거나
 * 숨겨졌으면 아무것도 바꾸지 않고 그 까닭을 돌려준다(그리기 · 지우개와 같은 레이어 규칙).
 *
 * 순수 모듈이다(three 없음). 장면에서 담고 다시 놓는 일은 `surface-ink/character-surface-ink-transfer.ts` 가 한다.
 */
import {
  characterInkPartKey,
  sanitizeCharacterSurfaceInkPartScope,
  type CharacterSurfaceInkPartScope,
} from "../../contracts/character-document/character-surface-ink-part-scope";
import {
  isCharacterSurfaceInkPairId,
  sanitizeCharacterSurfaceInkStyle,
  type CharacterSurfaceInkDocument,
  type CharacterSurfaceInkStroke,
  type CharacterSurfaceInkStyle,
} from "../../contracts/character-document/character-surface-ink-schema";
import {
  CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID,
  addCharacterSurfaceInkStrokesToLayer,
  characterSurfaceInkStrokeAddBlock,
  resolveCharacterSurfaceInkActiveLayer,
  type CharacterSurfaceInkStrokeAddBlock,
} from "../surface-ink/character-surface-ink-layers";

export type CharacterPresetInkChoice = "replace" | "keep" | "both";
export const CHARACTER_PRESET_INK_CHOICES: readonly CharacterPresetInkChoice[] = Object.freeze(["replace", "keep", "both"]);

/** [삼각형, 무게중심 b0, b1, 필압, 굵기]. b2 = 1 − b0 − b1. */
export type CharacterPresetInkAnchor = readonly [number, number, number, number, number];

export interface CharacterPresetInkStroke {
  readonly partScope: CharacterSurfaceInkPartScope;
  readonly style: CharacterSurfaceInkStyle;
  /** 원본 메시의 장면 경로와 연결 서명(정점 수 · 삼각형 연결만으로 만든 값, 위치는 넣지 않는다). */
  readonly mesh: { readonly path: string; readonly topology: string };
  readonly anchors: readonly CharacterPresetInkAnchor[];
  /** 얼굴 영역 획만: 표면점마다 영역 표준 좌표 [u, v]. 얼굴 기준점을 못 잡은 모델에서 담으면 없다. */
  readonly canonical?: readonly (readonly [number, number])[];
  /** 블록 안에서만 쓰는 대칭 짝 식별자. 짝의 두 획을 함께 담았을 때만 있다. 적용할 때 새 식별자로 바꾼다. */
  readonly pairId?: string;
}

export interface CharacterPartPresetInk {
  /** 이 블록이 담은 파츠 키(`characterInkPartKey`). 교체할 때 이 파츠 위의 내 펜선을 지운다. */
  readonly parts: readonly string[];
  readonly strokes: readonly CharacterPresetInkStroke[];
}

export const CHARACTER_PRESET_INK_MAX_STROKES = 240;
export const CHARACTER_PRESET_INK_MAX_ANCHORS = 24_000;
const MAX_PARTS = 64;
const MAX_PATH = 512;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function unit(value: unknown): boolean {
  return finite(value) && value >= 0 && value <= 1;
}

function text(value: unknown, maximum: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maximum;
}

/** 저장 크기를 줄이려고 자릿수를 정한다(무게중심 1e-6 은 1 m 삼각형에서도 1 µm). */
export function roundCharacterPresetInk(value: number, digits: number): number {
  const scale = 10 ** digits;
  // −0 은 JSON 왕복 뒤 0 이 되므로 처음부터 0 으로 둔다.
  return Math.round(value * scale) / scale || 0;
}

function validStyle(value: unknown): value is CharacterSurfaceInkStyle {
  return isRecord(value)
    && text(value.color, 64)
    && (value.widthMode === "surface" || value.widthMode === "screen")
    && finite(value.baseWidth) && value.baseWidth > 0
    && [value.opacity, value.taperStart, value.taperEnd, value.pressureWidth, value.pressureOpacity, value.smoothing].every(unit)
    && finite(value.surfaceOffset)
    && (value.cap === "round" || value.cap === "square")
    && (value.join === "round" || value.join === "bevel")
    && typeof value.frontFacesOnly === "boolean";
}

function validAnchor(value: unknown): value is CharacterPresetInkAnchor {
  if (!Array.isArray(value) || value.length !== 5) return false;
  const [triangle, b0, b1, pressure, width]: unknown[] = value;
  return finite(triangle) && Number.isSafeInteger(triangle) && triangle >= 0
    && finite(b0) && finite(b1) && b0 >= -1e-6 && b1 >= -1e-6 && b0 + b1 <= 1 + 1e-6
    && unit(pressure) && finite(width) && width > 0;
}

/** 펜선 블록을 검증해 읽는다. 형식이 틀리면 오류를 던진다(프리셋 전체가 거부된다). */
export function parseCharacterPartPresetInk(value: unknown): CharacterPartPresetInk {
  const invalid = () => new Error("프리셋의 펜선 형식이 올바르지 않아요.");
  if (!isRecord(value) || !Array.isArray(value.parts) || !Array.isArray(value.strokes)) throw invalid();
  if (value.parts.length > MAX_PARTS || !value.parts.every((part) => text(part, 200))) throw invalid();
  if (value.strokes.length > CHARACTER_PRESET_INK_MAX_STROKES) throw new Error("프리셋에 담을 수 있는 펜선 수를 넘었어요.");
  let anchors = 0;
  const strokes = value.strokes.map((raw): CharacterPresetInkStroke => {
    if (!isRecord(raw) || !validStyle(raw.style) || !isRecord(raw.mesh)
      || !text(raw.mesh.path, MAX_PATH) || !text(raw.mesh.topology, 200)
      || !Array.isArray(raw.anchors) || raw.anchors.length < 2) throw invalid();
    const partScope = sanitizeCharacterSurfaceInkPartScope(raw.partScope);
    if (!partScope) throw invalid();
    // 표면점 수 상한을 먼저 확인해 큰 입력을 복사하기 전에 거부한다.
    anchors += raw.anchors.length;
    if (anchors > CHARACTER_PRESET_INK_MAX_ANCHORS) throw new Error("프리셋에 담을 수 있는 펜선 표면점 수를 넘었어요.");
    const strokeAnchors: CharacterPresetInkAnchor[] = [];
    for (const anchor of raw.anchors) {
      if (!validAnchor(anchor)) throw invalid();
      strokeAnchors.push(Object.freeze([anchor[0], anchor[1], anchor[2], anchor[3], anchor[4]] as const));
    }
    let canonical: CharacterPresetInkStroke["canonical"];
    if (raw.canonical !== undefined) {
      if (!Array.isArray(raw.canonical) || raw.canonical.length !== raw.anchors.length
        || !raw.canonical.every((point) => Array.isArray(point) && point.length === 2 && point.every(finite))) throw invalid();
      canonical = Object.freeze(raw.canonical.map((point) => Object.freeze([point[0], point[1]] as const)));
    }
    // 색 출처·대칭 짝은 보조 정보라 형식이 틀려도 블록을 거부하지 않고 그 값만 버린다(문서 검증과 같은 규칙).
    return Object.freeze({
      partScope,
      style: sanitizeCharacterSurfaceInkStyle(raw.style),
      mesh: Object.freeze({ path: raw.mesh.path, topology: raw.mesh.topology }),
      anchors: Object.freeze(strokeAnchors),
      ...(canonical ? { canonical } : {}),
      ...(isCharacterSurfaceInkPairId(raw.pairId) ? { pairId: raw.pairId } : {}),
    });
  });
  const parts = value.parts.filter((part): part is string => text(part, 200));
  return Object.freeze({ parts: Object.freeze([...new Set(parts)]), strokes: Object.freeze(withoutOverusedPresetInkPairs(strokes)) });
}

/** 짝 하나에 획이 셋 이상이면 어느 둘이 짝인지 알 수 없으니 그 짝을 모두 버린다. */
function withoutOverusedPresetInkPairs(strokes: readonly CharacterPresetInkStroke[]): readonly CharacterPresetInkStroke[] {
  const counts = new Map<string, number>();
  for (const stroke of strokes) {
    if (stroke.pairId !== undefined) counts.set(stroke.pairId, (counts.get(stroke.pairId) ?? 0) + 1);
  }
  return strokes.map((stroke) => {
    if (stroke.pairId === undefined || (counts.get(stroke.pairId) ?? 0) <= 2) return stroke;
    const { pairId: _overused, ...unpaired } = stroke;
    return Object.freeze(unpaired);
  });
}

/** 이 블록이 담은 파츠에 속한 범위인지. 액세서리는 인스턴스와 상관없이 「액세서리」 파츠로 본다. */
export function characterPresetInkCovers(parts: ReadonlySet<string>, scope: CharacterSurfaceInkPartScope | undefined): boolean {
  if (!scope) return false;
  const key = characterInkPartKey(scope);
  return parts.has(key) || (scope.kind === "accessory" && parts.has("accessory:*"));
}

interface CharacterPresetInkMergeResult {
  readonly document: CharacterSurfaceInkDocument;
  readonly removed: number;
  readonly added: number;
  /**
   * 프리셋 펜선을 더할 레이어가 잠겼거나 숨겨졌거나, 안전 한도 · 겹친 식별자 때문에 더할 수 없어 아무것도 바꾸지
   * 않았을 때 그 까닭(이때 교체도 하지 않는다). 호출하는 쪽은 이 값으로 안내하고 적용을 멈춘다.
   */
  readonly blocked: CharacterSurfaceInkStrokeAddBlock | null;
}

/**
 * 지금 펜선 문서와 다시 놓은 프리셋 펜선을 선택지대로 합친다. 새 획은 `options.layerId`(그리기의 활성 레이어)에,
 * 없으면 그리기와 같은 기본 레이어에 더한다. 그 레이어가 문서에 없으면 맨 위 레이어에 더한다(레이어를 새로 만들지
 * 않는다). `keep` 은 문서를 그대로 돌려준다. 교체는 잠기거나 숨긴 레이어의 획을 지우지 않는다. 더할 레이어에
 * 넣을 수 없으면 교체도 하지 않고 받은 문서와 `blocked` 를 돌려준다(반쯤 바뀐 문서를 만들지 않는다).
 */
export function mergeCharacterPresetInk(
  current: CharacterSurfaceInkDocument,
  incoming: readonly CharacterSurfaceInkStroke[],
  parts: readonly string[],
  choice: CharacterPresetInkChoice,
  options: { readonly layerId?: string } = {},
): CharacterPresetInkMergeResult {
  if (choice === "keep") return Object.freeze({ document: current, removed: 0, added: 0, blocked: null });
  const covered = new Set(parts);
  let removed = 0;
  let document: CharacterSurfaceInkDocument = current;
  if (choice === "replace") {
    document = Object.freeze({
      version: 1,
      layers: Object.freeze(current.layers.map((layer) => {
        if (layer.locked || !layer.visible) return layer;
        const strokes = layer.strokes.filter((stroke) => !characterPresetInkCovers(covered, stroke.partScope));
        removed += layer.strokes.length - strokes.length;
        return strokes.length === layer.strokes.length ? layer : Object.freeze({ ...layer, strokes: Object.freeze(strokes) });
      })),
    });
  }
  if (incoming.length === 0) return Object.freeze({ document, removed, added: 0, blocked: null });
  const layerId = resolveCharacterSurfaceInkActiveLayer(document, options.layerId ?? CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID);
  const blocked = characterSurfaceInkStrokeAddBlock(document, layerId, incoming);
  if (blocked !== null) return Object.freeze({ document: current, removed: 0, added: 0, blocked });
  return Object.freeze({ document: addCharacterSurfaceInkStrokesToLayer(document, layerId, incoming), removed, added: incoming.length, blocked: null });
}
