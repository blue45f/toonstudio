/**
 * `.clip` 레이어 효과 설정(`Layer.LayerEffectInfo`)에서 효과 종류와 켜짐, 테두리 효과의 굵기·색을 읽는다. 효과는 적용하지 않는다.
 * 사실의 출처는 설계 문서 3.11절에 있다: 배치는 CLIP STUDIO PAINT 5.1.5(macOS)의 읽기·쓰기 함수를 정적 분석해 알아냈고(R1),
 * CELSYS 공식 샘플의 실제 BLOB 33개(R0)와 바이트 단위로 맞춰 보았다. 디컴파일한 코드는 옮기지 않았고 아래 배치만 자체 표현으로 적었다.
 *
 * 배치(모두 빅엔디언):
 * - 머리: `u32 전체 길이`(BLOB 시작부터), `u32 판`(0~2만 읽는다. CSP도 3 이상은 읽지 않는다).
 * - 절 이름: `u32 글자 수` + UTF-16BE 이름. 절은 정해진 순서로 오고 빠질 수 있다.
 * - `EffectEdge`(테두리, 길이 없음): `u32 켜짐`, `f64 굵기`, 색 `u32` 셋(R·G·B, 0xFFFFFFFF가 최대).
 * - `EffectTone`(톤, 길이 없음): `u32 켜짐` 뒤에 판 0은 48바이트, 판 1은 56바이트, 판 2는 72바이트가 더 온다. 이 절이 없으면 뒤의 절은
 *   읽지 않는다(CSP의 읽기 함수도 그렇다). 켜짐 칸에서 센 자리: +4 `f64` 기준 해상도, +12 `u32` 망점 모양, +16 `u32` 농도 방식,
 *   +20 `u32` 고정 농도, +24 `f64` 선 수, +40 각도(12차 개정. 뜻은 제3자 명세 S1의 검증 기록 V6 6장, 자리와 형은 R1과 같다), +44와 +48
 *   노이즈의 크기와 늘이는 정도, +52(판 1부터 `i32` 둘)와 +60(판 2부터 `f64` 둘) 격자의 이동(32차 개정, R1).
 * - 그 뒤 길이 있는 절(`u32 길이`가 그 필드부터 센 절 길이): `EffectTextureMap`(`u32 켜짐`…), `EffectApplyOpacity`, `EffectToneAreaColor`,
 *   `EffectTonePosterize`, `EffectWaterEdge`(`u32` 테두리 종류…), `EffectLine`(`u32 켜짐`…). 길이를 따라 건너뛰므로 새 판이 늘린 칸도 읽을 수 있다.
 * - 16차 개정: 텍스처, 톤의 불투명도 반영과 포스터화 쌍, 수채 경계의 값을 읽는다. 배치는 R1의 쓰기 함수와 같고 R0의 BLOB 33개와
 *   맞춰 보았다. 선 추출은 켜짐만 읽는다(칸 이름은 설계 문서 3.11절).
 * - 19차 개정: 칸 이름을 CSP의 효과 객체 접근 함수 이름(R1의 이름 표)에 맞췄다. 텍스처의 +8은 강도(`EffectRate`), +12는 평균 농도다. 수채 경계
 *   절의 첫 칸은 켜짐이 아니라 테두리 효과의 종류(`EdgeType`)다. CSP는 테두리가 켜져 있을 때 종류가 1이면 수채 경계, 아니면 테두리를 그린다.
 * - 31차 개정: 절 뒤에 이어지는 `u32` 칸을 남은 만큼 읽는다. 차례로 표현색을 효과보다 먼저 거는지, 테두리의 안티에일리어싱, 톤 계산의 판, 테두리가
 *   그림의 불투명도를 따르는지, 효과의 판이다. CSP는 톤 절이 없어도 이 칸을 읽는다(R1). R0에서는 610바이트 BLOB이 앞의 셋을 갖고, 598바이트 BLOB에는
 *   없다.
 */

import { ClipDocumentError } from "./chunked-sqlite-document-types";
import { clipDiagnosticText } from "./chunked-sqlite-issues";
import { readClipLayerCell } from "./chunked-sqlite-layer-cells";

import type { ClipReaderContext } from "./chunked-sqlite-document-reader";
import type { ClipSqliteValue } from "./chunked-sqlite-document-types";
import type { ClipLayerEffectKind, ClipLayerEffects } from "./chunked-sqlite-effect-types";
import type { ClipIssueList } from "./chunked-sqlite-issues";

/** 효과 설정 BLOB 하나의 상한. 실제 BLOB은 수백 바이트다(R0: 610바이트). 판독기에게는 이보다 1 큰 값을 요청한다. */
export const CLIP_EFFECT_INFO_MAX_BYTES = 65_536;
const EFFECT_BATCH = 16;
/** 판마다 `EffectTone`의 `u32 켜짐` 뒤 바이트 수(R1: 판 0 = f64·u32 셋·f64·u32 다섯, 판 1은 u32 둘, 판 2는 f64 둘을 더 읽는다). */
const TONE_TAIL_BYTES: readonly number[] = [48, 56, 72];
const EDGE_TAIL_BYTES = 20;
const MAX_NAME_CHARS = 64;
/** 길이 있는 절: 이름, 켜짐 칸이 있는 효과의 종류(없으면 다른 효과의 부속 설정이다). */
const SIZED_SECTIONS: readonly (readonly [string, ClipLayerEffectKind | null])[] = [
  ["EffectTextureMap", "texture-map"],
  ["EffectApplyOpacity", null],
  ["EffectToneAreaColor", null],
  ["EffectTonePosterize", null],
  ["EffectWaterEdge", null],
  ["EffectLine", "line"],
];
const KIND_NAMES: Readonly<Record<ClipLayerEffectKind, string>> = {
  edge: "테두리",
  tone: "톤",
  "texture-map": "텍스처",
  "water-edge": "수채 경계",
  line: "선 추출",
};

/** 효과 종류의 한국어 이름(진단 문구와 사전 점검에 쓴다). */
export function clipLayerEffectKindName(kind: ClipLayerEffectKind): string {
  return KIND_NAMES[kind];
}

/** 설정 칸 하나를 푼 결과. `issue`는 알릴 것이 있을 때만 있다(`resource`면 한도 진단이다). */
export interface ClipLayerEffectParse {
  readonly effects: ClipLayerEffects | null;
  readonly issue: { readonly code: string; readonly message: string; readonly resource: boolean } | null;
}

function invalid(message: string): ClipLayerEffectParse {
  return { effects: null, issue: { code: "clip-layer-effect-info-invalid", message: `LayerEffectInfo를 읽지 못했다: ${message}`, resource: false } };
}

/**
 * `LayerEffectInfo` 칸 하나를 푼다. 판독기는 `CLIP_EFFECT_INFO_MAX_BYTES + 1`바이트까지 돌려주므로 그보다 길면 한도를 넘은 것이다.
 * 머리의 전체 길이가 BLOB보다 길거나 절이 그 안에 들지 않으면 invalid로 알리고 효과는 null이다.
 */
export function parseClipLayerEffectInfo(cell: ClipSqliteValue): ClipLayerEffectParse {
  if (cell === null) {
    return { effects: null, issue: { code: "clip-layer-effect-info-missing", message: "LayerEffectAttached가 1인데 LayerEffectInfo가 없어 효과 종류를 모른다", resource: false } };
  }
  if (!(cell instanceof Uint8Array)) return invalid("BLOB이 아니다");
  if (cell.byteLength > CLIP_EFFECT_INFO_MAX_BYTES) {
    return { effects: null, issue: { code: "clip-layer-effect-info-too-large", message: `LayerEffectInfo가 한도 ${CLIP_EFFECT_INFO_MAX_BYTES}바이트를 넘어 읽지 않았다`, resource: true } };
  }
  if (cell.byteLength < 8) return invalid(`머리(8바이트)보다 짧다(${cell.byteLength}바이트)`);
  const view = new DataView(cell.buffer, cell.byteOffset, cell.byteLength);
  const end = view.getUint32(0, false);
  const version = view.getUint32(4, false);
  if (end < 8 || end > cell.byteLength) return invalid(`머리의 전체 길이 ${end}가 BLOB 길이 ${cell.byteLength}와 맞지 않는다`);
  if (version >= TONE_TAIL_BYTES.length) {
    return { effects: null, issue: { code: "clip-layer-effect-version-unknown", message: `LayerEffectInfo 판 ${version}은 읽지 않는다(0~2만 안다)`, resource: false } };
  }
  let at = 8;
  /** 지금 위치의 절 이름이 `name`이면 이름을 건너뛰고 true, 아니면 위치를 두고 false. 이름이 BLOB 밖으로 나가면 null. */
  const takeName = (name: string): boolean | null => {
    if (at + 4 > end) return false;
    const chars = view.getUint32(at, false);
    if (chars > MAX_NAME_CHARS || at + 4 + chars * 2 > end) return null;
    if (chars !== name.length) return false;
    for (let index = 0; index < chars; index += 1) if (view.getUint16(at + 4 + index * 2, false) !== name.charCodeAt(index)) return false;
    at += 4 + chars * 2;
    return true;
  };
  const enabled: ClipLayerEffectKind[] = [];
  let edge: Pick<NonNullable<ClipLayerEffects["edge"]>, "enabled" | "width" | "color"> | null = null;
  let tone: Omit<NonNullable<ClipLayerEffects["tone"]>, "calculation"> | null = null;
  let textureMap: ClipLayerEffects["textureMap"] = null;
  let waterEdge: ClipLayerEffects["waterEdge"] = null;
  let line: ClipLayerEffects["line"] = null;
  /** 테두리 효과의 종류(`EffectWaterEdge`의 첫 칸). 절이 없으면 CSP처럼 0(테두리)이다. */
  let edgeType = 0;

  const hasEdge = takeName("EffectEdge");
  if (hasEdge === null) return invalid("EffectEdge 절 이름이 BLOB 밖으로 나간다");
  if (hasEdge) {
    if (at + 4 + EDGE_TAIL_BYTES > end) return invalid("EffectEdge 절이 BLOB 밖으로 나간다");
    const on = view.getUint32(at, false) !== 0;
    const component = (offset: number): number => view.getUint32(at + 12 + offset, false) >>> 24;
    edge = { enabled: on, width: view.getFloat64(at + 4, false), color: { r: component(0), g: component(4), b: component(8) } };
    at += 4 + EDGE_TAIL_BYTES;
  }
  const hasTone = takeName("EffectTone");
  if (hasTone === null) return invalid("EffectTone 절 이름이 BLOB 밖으로 나간다");
  if (hasTone) {
    const toneBytes = 4 + TONE_TAIL_BYTES[version]!;
    if (at + toneBytes > end) return invalid("EffectTone 절이 BLOB 밖으로 나간다");
    const on = view.getUint32(at, false) !== 0;
    const toneAt = at;
    if (on) enabled.push("tone");
    at += toneBytes;
    let reflectLayerOpacity: boolean | null = null;
    let posterize: NonNullable<ClipLayerEffects["tone"]>["posterize"] = null;
    for (const [name, kind] of SIZED_SECTIONS) {
      const present = takeName(name);
      if (present === null) return invalid(`${name} 절 이름이 BLOB 밖으로 나간다`);
      if (!present) continue;
      if (at + 4 > end) return invalid(`${name} 절의 길이 칸이 BLOB 밖으로 나간다`);
      const size = view.getUint32(at, false);
      const needs = kind === null ? 4 : 8;
      if (size < needs || at + size > end) return invalid(`${name} 절 길이 ${size}가 남은 ${end - at}바이트와 맞지 않는다`);
      const sectionOn = size >= 8 && view.getUint32(at + 4, false) !== 0;
      if (kind !== null && sectionOn) enabled.push(kind);
      if (name === "EffectApplyOpacity" && size >= 8) reflectLayerOpacity = sectionOn;
      else if (name === "EffectTonePosterize") posterize = readTonePosterize(view, at, size);
      else if (name === "EffectTextureMap") textureMap = readTextureMap(view, at, size, sectionOn);
      else if (name === "EffectWaterEdge") {
        if (size >= 8) edgeType = view.getUint32(at + 4, false);
        waterEdge = readWaterEdge(view, at, size);
      } else if (name === "EffectLine") line = readLine(view, at, size);
      at += size;
    }
    tone = {
      enabled: on,
      resolution: view.getFloat64(toneAt + 4, false),
      dotShape: view.getUint32(toneAt + 12, false),
      densitySource: view.getUint32(toneAt + 16, false),
      fixedDensity: view.getUint32(toneAt + 20, false),
      frequency: view.getFloat64(toneAt + 24, false),
      angle: view.getInt32(toneAt + 40, false),
      noise: { size: view.getInt32(toneAt + 44, false), stretch: view.getInt32(toneAt + 48, false) },
      offset: readToneOffset(view, toneAt, version),
      reflectLayerOpacity,
      posterize,
    };
  }
  /** 절 뒤의 칸. 없으면 null이다. */
  const tailWord = (index: number): number | null => (at + (index + 1) * 4 <= end ? view.getUint32(at + index * 4, false) : null);
  const isTailOn = (index: number, missing: boolean): boolean => (tailWord(index) ?? Number(missing)) !== 0;
  const painting = { followsPreviewColor: isTailOn(0, false), antiAlias: isTailOn(1, true), followsOpacity: isTailOn(3, false) };
  // 테두리 효과는 켜짐과 종류로 하나만 정하고 절 순서대로 맨 앞에 둔다(R1: 효과 그리기 함수는 켜져 있을 때 종류가 1이면 수채 경계를 그린다).
  const kinds: ClipLayerEffectKind[] = edge?.enabled === true ? [edgeType === 1 ? "water-edge" : "edge", ...enabled] : enabled;
  const calculation = tailWord(2) ?? 0;
  const screened = tone === null ? null : { ...tone, calculation: TONE_CALCULATIONS.has(calculation) ? calculation : LINE_AND_NOISE.has(tone.dotShape) ? 100 : 200 };
  return { effects: { version, enabled: kinds, edge: edge === null ? null : { ...edge, ...painting }, tone: screened, textureMap, waterEdge, line }, issue: null };
}

/** CSP가 아는 톤 계산 번호(R1). */
const TONE_CALCULATIONS: ReadonlySet<number> = new Set([100, 200, 300]);
/** 계산 번호가 없는 파일에서 옛 방법(100)으로 찍는 망점 모양(R1). */
const LINE_AND_NOISE: ReadonlySet<number> = new Set([4, 7]);

/** 톤 절의 끝에 있는 격자의 이동: 판 1부터 `i32` 둘(+52), 판 2는 `f64` 둘(+60)을 더한다. 유한하지 않은 값은 0으로 본다. */
function readToneOffset(view: DataView, toneAt: number, version: number): { readonly x: number; readonly y: number } {
  const [x, y] = [0, 1].map((axis) => {
    const stored = version >= 1 ? view.getInt32(toneAt + 52 + axis * 4, false) : 0;
    const chosen = version >= 2 ? view.getFloat64(toneAt + 60 + axis * 8, false) : 0;
    return Number.isFinite(chosen) ? Math.trunc(stored + chosen) + 0 : stored;
  }) as [number, number];
  return { x, y };
}

/**
 * `EffectTonePosterize`(R1: 읽기 함수가 `u32 켜짐`, `i32 쌍 수`를 읽고 절 길이가 12 + 8 × 쌍 수일 때만 (`i32` 문턱, `i32` 농도) 쌍을 읽는다.
 * 맞지 않으면 CSP는 기본값을 쓰므로 null로 둔다). `at`은 길이 칸의 자리다.
 */
function readTonePosterize(view: DataView, at: number, size: number): NonNullable<ClipLayerEffects["tone"]>["posterize"] {
  if (size < 12) return null;
  const count = view.getInt32(at + 8, false);
  // 쌍 수가 음수면 이 식도 맞지 않는다(size는 12 이상).
  if (size - 12 !== count * 8) return null;
  const levels: { threshold: number; density: number }[] = [];
  for (let index = 0; index < count; index += 1) levels.push({ threshold: view.getInt32(at + 12 + index * 8, false), density: view.getInt32(at + 16 + index * 8, false) });
  return { enabled: view.getUint32(at + 4, false) !== 0, levels };
}

/** `EffectTextureMap`: 길이 칸 뒤에 `u32 켜짐`, `i32` 강도(`EffectRate`), `u32` 평균 농도(32비트로 펼친 값). 절이 짧으면 둘은 null이다. */
function readTextureMap(view: DataView, at: number, size: number, on: boolean): ClipLayerEffects["textureMap"] {
  if (size < 16) return { enabled: on, effectRate: null, averageDensity: null };
  return { enabled: on, effectRate: view.getInt32(at + 8, false), averageDensity: view.getUint8(at + 12) };
}

/** `EffectWaterEdge`: 길이 칸 뒤에 `u32` 테두리 종류, `f64` 넷(범위, 불투명도, 어둡기, 흐림 폭), 새 판은 `i32` 스타일과 `f64` 둘(강도, 선명도)을 더 쓴다. */
function readWaterEdge(view: DataView, at: number, size: number): ClipLayerEffects["waterEdge"] {
  if (size < 40) return null;
  const f64 = (offset: number): number => view.getFloat64(at + offset, false);
  const extra = size >= 60;
  return {
    edgeType: view.getUint32(at + 4, false),
    radius: f64(8),
    opacity: f64(16),
    darkness: f64(24),
    blurWidth: f64(32),
    style: extra ? view.getInt32(at + 40, false) : null,
    strength: extra ? f64(44) : null,
    vividness: extra ? f64(52) : null,
  };
}

/** `EffectLine`의 값이 끝나고 방향 표가 시작하는 자리(길이 칸부터). */
const LINE_TABLE_AT = 52;

/**
 * `EffectLine`(R1): 길이 칸 뒤에 `u32` 켜짐, 검정 채우기, 검정 문턱(32비트로 펼친 값), 포스터화, 다듬기와 `i32` 굵기 조정, 알고리즘, 문턱, `f64` 캐니의 높은
 * 문턱과 낮은 문턱이 있다. 그 뒤로 수를 앞에 단 쌍의 표가 둘 온다: (`i32` 방향, `u32` 켜짐)과 (`i32` 문턱, `i32` 농도). 표에 없는 방향은 켜진 것이다.
 */
function readLine(view: DataView, at: number, size: number): ClipLayerEffects["line"] {
  /** `offset`에서 시작하는 표의 쌍들. 절 밖으로 나가면 null이다. */
  const pairsAt = (offset: number): readonly (readonly [number, number])[] | null => {
    if (offset + 4 > size) return null;
    const count = view.getInt32(at + offset, false);
    if (count < 0 || offset + 4 + count * 8 > size) return null;
    return Array.from({ length: count }, (_value, index) => [view.getInt32(at + offset + 4 + index * 8, false), view.getInt32(at + offset + 8 + index * 8, false)] as const);
  };
  const directions = pairsAt(LINE_TABLE_AT);
  const levels = directions === null ? null : pairsAt(LINE_TABLE_AT + 4 + directions.length * 8);
  if (directions === null || levels === null) return null;
  const isOn = (offset: number): boolean => view.getUint32(at + offset, false) !== 0;
  const table = new Map(directions);
  const isSearched = (direction: number): boolean => table.get(direction) !== 0;
  return {
    enabled: isOn(4),
    black: { enabled: isOn(8), threshold: view.getUint8(at + 12) },
    posterize: { enabled: isOn(16), levels: levels.map(([threshold, density]) => ({ threshold, density })) },
    smooths: isOn(20),
    widthTune: view.getInt32(at + 24, false),
    algorithm: view.getInt32(at + 28, false),
    threshold: view.getInt32(at + 32, false),
    canny: { high: view.getFloat64(at + 36, false), low: view.getFloat64(at + 44, false) },
    directions: [isSearched(0), isSearched(1), isSearched(2), isSearched(3)],
  };
}

/** 효과 설정을 읽을 레이어: 결과 배열의 위치, `Layer.MainId`, 진단에 붙일 경로. */
export interface ClipLayerEffectTarget {
  readonly index: number;
  readonly id: number;
  readonly path: string;
}

/**
 * 대상 레이어(`LayerEffectAttached`가 1인 레이어)의 `LayerEffectInfo`를 레이어 16개씩 레이어 행에서 다시 읽어 푼다. 레이어마다 적용하지 않는
 * 효과를 `clip-layer-effect-not-applied`(의도된 미지원)로 알린다: 켜진 효과의 이름을 싣고, 설정을 읽지 못했으면 종류 없이 알린다. 설정을
 * 읽었는데 켜진 효과가 없으면 알리지 않는다. 판독기가 실패해도 가져오기를 멈추지 않는다(중단 신호는 그대로 던진다).
 */
export async function readClipLayerEffects(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  targets: readonly ClipLayerEffectTarget[],
): Promise<Map<number, ClipLayerEffects>> {
  const effects = new Map<number, ClipLayerEffects>();
  const pending = new Map<number, ClipLayerEffectTarget[]>();
  for (const target of targets) pending.set(target.id, [...(pending.get(target.id) ?? []), target]);
  const notApplied = (target: ClipLayerEffectTarget, parsed: ClipLayerEffects | null): void => {
    if (parsed !== null && parsed.enabled.length === 0) return;
    const names = parsed === null ? "LayerEffectAttached = 1" : parsed.enabled.map(clipLayerEffectKindName).join("·");
    unsupported.add("semantic", "clip-layer-effect-not-applied", `레이어 효과(${names}): 효과를 적용하지 않고 효과 전 픽셀을 싣는다`, target.path);
  };
  const settle = (id: number, cell: ClipSqliteValue | undefined): void => {
    const parsed = cell === undefined ? null : parseClipLayerEffectInfo(cell);
    for (const target of pending.get(id) ?? []) {
      if (parsed?.issue != null) {
        if (parsed.issue.resource) unsupported.add("resource", parsed.issue.code, parsed.issue.message, target.path);
        else ctx.warnings.add("semantic", parsed.issue.code, parsed.issue.message, target.path);
      }
      if (parsed?.effects != null) effects.set(target.index, parsed.effects);
      notApplied(target, parsed?.effects ?? null);
    }
    pending.delete(id);
  };
  if (targets.length > 0) {
    try {
      const present = await readClipLayerCell(
        ctx,
        "레이어 효과 설정",
        { name: "LayerEffectInfo", limit: CLIP_EFFECT_INFO_MAX_BYTES + 1, textLimit: 0 },
        [...pending.keys()],
        EFFECT_BATCH,
        (id, cell) => settle(id, cell),
      );
      if (!present) for (const id of [...pending.keys()]) settle(id, null);
    } catch (error) {
      if (!(error instanceof ClipDocumentError && error.code === "reader-failed")) throw error;
      ctx.warnings.add("semantic", "clip-layer-effect-unreadable", `레이어 효과 설정을 끝까지 읽지 못해 남은 레이어의 effects는 null이다: ${clipDiagnosticText(error.message, 200)}`);
    }
  }
  // 칸을 읽지 못한 레이어(판독기 실패, 행을 다시 집지 못함)도 적용하지 않는 효과는 알린다.
  for (const id of [...pending.keys()]) settle(id, undefined);
  return effects;
}
