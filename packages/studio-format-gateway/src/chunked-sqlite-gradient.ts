/**
 * `.clip` 그라데이션·단색 채움 레이어의 설정(`Layer.GradationFillInfo`)을 읽는다. 사실의 출처는 설계 문서 3.12절에 있다:
 * 배치는 CLIP STUDIO PAINT 5.1.5(macOS)의 읽기 함수와 그라데이션 데이터 해석 함수를 정적 분석해 알아냈고
 * (R1), CELSYS 공식 샘플의 실제 BLOB 26개(R0)와 맞춰 보았다. 칸의 뜻은 R1과 제3자 명세 S1의 검증 기록 V6b(MIT)를 따랐다. 디컴파일한 코드는 옮기지
 * 않았고 아래 배치만 자체 표현으로 적었다. 색과 자리의 계산은 `chunked-sqlite-gradient-paint.ts`에 있다.
 *
 * 배치(모두 빅엔디언):
 * - 머리: `u32 전체 길이`(BLOB 시작부터), `u32 판`(R0는 모두 2).
 * - 절 이름: `u32 글자 수` + UTF-16BE 이름. 절은 아래 순서로 오고 빠질 수 있다.
 * - `GradationData`: `u32 길이` 뒤에 그만큼의 바이트. 안은 `u32 머리 크기`(16 또는 24), `u32 스톱 크기`(28), `u32 스톱 수`,
 *   `u32 곡선 점 크기`(16)이고, 머리가 16바이트보다 크면 `u32 혼색 방법`과 `u32 밝기 보정`이 이어진다. 스톱은 머리 뒤에 스톱 크기 간격으로
 *   `i32` R·G·B·A(32비트 값, 0xFFFFFFFF가 최대), `i32 플래그`, `u32 위치`(0~32768), `u32 곡선 점 수`다. 곡선 점(`f64 x`, `f64 y`)은 모든
 *   스톱 뒤에 스톱 순서대로 곡선 점 크기 간격으로 이어진다.
 * - `GradationSetting`(길이 칸 없음, 68바이트): `u32` 셋(반복, 모양, 안티에일리어싱), `f64` 일곱(타원의 폭·높이·회전, 시작점 x·y, 끝점 x·y).
 * - `GradationSettingAdd0001`(판이 0이 아니고 `GradationSetting`이 있을 때만 읽는다): `u32 길이`(20), `u32 단색 채움`, `i32` R·G·B,
 *   판이 2 이상이고 길이가 20 이하면 `i32 디더링`이 더 온다.
 */

import { ClipDocumentError } from "./chunked-sqlite-document-types";
import { clipDiagnosticText } from "./chunked-sqlite-issues";
import { readClipLayerCell } from "./chunked-sqlite-layer-cells";

import type { ClipReaderContext } from "./chunked-sqlite-document-reader";
import type { ClipGradientStop, ClipLayerGradient, ClipSqliteValue } from "./chunked-sqlite-document-types";
import type { ClipIssueList } from "./chunked-sqlite-issues";

/** 설정 BLOB 하나의 상한. 실제 BLOB은 수백 바이트다(R0: 292바이트). 판독기에게는 이보다 1 큰 값을 요청한다. */
export const CLIP_GRADIENT_INFO_MAX_BYTES = 65_536;
/** 스톱 위치의 끝 값(CSP에 딸린 기본 그라데이션 세트에서 끝 스톱은 32768, 가운데는 16384였다). */
export const CLIP_GRADIENT_POSITION_SCALE = 32_768;
const GRADIENT_BATCH = 16;
const MAX_NAME_CHARS = 64;
const DATA_HEADER_MIN_BYTES = 16;
const DATA_HEADER_METHOD_BYTES = 24;
const STOP_MIN_BYTES = 28;
const CURVE_POINT_MIN_BYTES = 16;
const SETTING_BYTES = 68;
const ADD_FIELDS_BYTES = 16;
const ADD_DITHER_MAX_LENGTH = 20;
/** 머리 칸이 없을 때 CSP가 쓰는 값: 혼색 0(보통), 밝기 보정 3. 혼색 번호가 4 이상이면 CSP는 1과 3으로 바꾼다. */
const DEFAULT_LUMINANCE_CORRECTION = 3;
const KNOWN_BLEND_METHODS = 4;
const SHAPES: readonly ("linear" | "circle")[] = ["linear", "circle"];
const REPEATS: readonly ("clamp" | "repeat" | "mirror")[] = ["clamp", "repeat", "mirror"];
const KNOWN_VERSIONS = 3;

/** 설정 칸 하나를 푼 결과. `issue`는 알릴 것이 있을 때만 있다(`resource`면 한도 진단이다). */
export interface ClipLayerGradientParse {
  readonly gradient: ClipLayerGradient | null;
  readonly issue: { readonly code: string; readonly message: string; readonly resource: boolean } | null;
}

function invalid(message: string): ClipLayerGradientParse {
  return { gradient: null, issue: { code: "clip-layer-gradient-info-invalid", message: `GradationFillInfo를 읽지 못했다: ${message}`, resource: false } };
}

/** 32비트 색 값의 상위 8비트(값을 32비트로 펼쳐 저장한다: 0x80808080 = 128). */
function channel(value: number): number {
  return value >>> 24;
}

/**
 * `GradationData` 절의 바이트(길이 칸 뒤)를 푼다. 그라데이션 맵 보정(`FilterLayerInfo` 종류 9)도 같은 배치를 쓴다(S1 V6b). 구조가 맞지
 * 않으면 이유를 문자열로 돌려준다.
 */
export function parseClipGradationData(
  bytes: Uint8Array,
): { readonly stops: readonly ClipGradientStop[]; readonly blendMethod: number; readonly luminanceCorrection: number } | string {
  if (bytes.byteLength < DATA_HEADER_MIN_BYTES) return `GradationData가 머리(16바이트)보다 짧다(${bytes.byteLength}바이트)`;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerBytes = view.getUint32(0, false);
  const stopBytes = view.getUint32(4, false);
  const stopCount = view.getUint32(8, false);
  const curvePointBytes = view.getUint32(12, false);
  if (headerBytes < DATA_HEADER_MIN_BYTES || headerBytes > bytes.byteLength) return `GradationData 머리 크기 ${headerBytes}가 맞지 않는다`;
  if (stopBytes < STOP_MIN_BYTES) return `스톱 크기 ${stopBytes}가 ${STOP_MIN_BYTES}보다 작다`;
  if (curvePointBytes < CURVE_POINT_MIN_BYTES) return `곡선 점 크기 ${curvePointBytes}가 ${CURVE_POINT_MIN_BYTES}보다 작다`;
  // 스톱 수가 남은 바이트로 들어갈 수 있는지 먼저 본다(곱이 커져도 비교만 한다).
  if (stopCount > (bytes.byteLength - headerBytes) / stopBytes) return `스톱 ${stopCount}개가 GradationData ${bytes.byteLength}바이트에 들지 않는다`;
  let blendMethod = 0;
  let luminanceCorrection = DEFAULT_LUMINANCE_CORRECTION;
  if (headerBytes > DATA_HEADER_MIN_BYTES) {
    if (headerBytes < DATA_HEADER_METHOD_BYTES) return `GradationData 머리 크기 ${headerBytes}가 혼색 칸(24바이트)에 모자란다`;
    blendMethod = view.getUint32(16, false);
    luminanceCorrection = view.getUint32(20, false);
    if (blendMethod >= KNOWN_BLEND_METHODS) {
      blendMethod = 1;
      luminanceCorrection = DEFAULT_LUMINANCE_CORRECTION;
    }
  }
  let curveAt = headerBytes + stopCount * stopBytes;
  const stops: ClipGradientStop[] = [];
  for (let index = 0; index < stopCount; index += 1) {
    const at = headerBytes + index * stopBytes;
    const positionRaw = view.getUint32(at + 20, false);
    const pointCount = view.getUint32(at + 24, false);
    if (pointCount > (bytes.byteLength - curveAt) / curvePointBytes) return `스톱 ${index}의 곡선 점 ${pointCount}개가 GradationData 안에 들지 않는다`;
    const curve: { x: number; y: number }[] = [];
    for (let point = 0; point < pointCount; point += 1) {
      curve.push({ x: view.getFloat64(curveAt, false), y: view.getFloat64(curveAt + 8, false) });
      curveAt += curvePointBytes;
    }
    stops.push({
      color: { r: channel(view.getUint32(at, false)), g: channel(view.getUint32(at + 4, false)), b: channel(view.getUint32(at + 8, false)), a: channel(view.getUint32(at + 12, false)) },
      flags: view.getInt32(at + 16, false),
      position: positionRaw / CLIP_GRADIENT_POSITION_SCALE,
      positionRaw,
      curve,
    });
  }
  return { stops, blendMethod, luminanceCorrection };
}

/**
 * `GradationFillInfo` 칸 하나를 푼다. 판독기는 `CLIP_GRADIENT_INFO_MAX_BYTES + 1`바이트까지 돌려주므로 그보다 길면 한도를 넘은 것이다.
 * 절은 CSP의 읽기 함수와 같은 순서로 맞춰 보고, 이름이 다르면 그 절이 없는 것으로 본다. 판이 3 이상이면 판 2처럼 읽고 알린다(CSP의 읽기
 * 함수는 판을 따로 거르지 않는다).
 */
export function parseClipGradientInfo(cell: ClipSqliteValue): ClipLayerGradientParse {
  if (cell === null) {
    return { gradient: null, issue: { code: "clip-layer-gradient-info-missing", message: "채움 레이어에 GradationFillInfo가 없어 채움 설정을 모른다", resource: false } };
  }
  if (!(cell instanceof Uint8Array)) return invalid("BLOB이 아니다");
  if (cell.byteLength > CLIP_GRADIENT_INFO_MAX_BYTES) {
    return { gradient: null, issue: { code: "clip-layer-gradient-info-too-large", message: `GradationFillInfo가 한도 ${CLIP_GRADIENT_INFO_MAX_BYTES}바이트를 넘어 읽지 않았다`, resource: true } };
  }
  if (cell.byteLength < 8) return invalid(`머리(8바이트)보다 짧다(${cell.byteLength}바이트)`);
  const view = new DataView(cell.buffer, cell.byteOffset, cell.byteLength);
  const end = view.getUint32(0, false);
  const version = view.getUint32(4, false);
  if (end < 8 || end > cell.byteLength) return invalid(`머리의 전체 길이 ${end}가 BLOB 길이 ${cell.byteLength}와 맞지 않는다`);
  let at = 8;
  const takeName = (name: string): boolean | null => {
    if (at + 4 > end) return false;
    const chars = view.getUint32(at, false);
    if (chars > MAX_NAME_CHARS || at + 4 + chars * 2 > end) return null;
    if (chars !== name.length) return false;
    for (let index = 0; index < chars; index += 1) if (view.getUint16(at + 4 + index * 2, false) !== name.charCodeAt(index)) return false;
    at += 4 + chars * 2;
    return true;
  };

  let data: Exclude<ReturnType<typeof parseClipGradationData>, string> | null = null;
  const hasData = takeName("GradationData");
  if (hasData === null) return invalid("GradationData 절 이름이 BLOB 밖으로 나간다");
  if (hasData) {
    if (at + 4 > end) return invalid("GradationData 절의 길이 칸이 BLOB 밖으로 나간다");
    const length = view.getUint32(at, false);
    if (length > end - at - 4) return invalid(`GradationData 절 길이 ${length}가 남은 ${end - at - 4}바이트보다 길다`);
    const parsed = parseClipGradationData(cell.subarray(at + 4, at + 4 + length));
    if (typeof parsed === "string") return invalid(parsed);
    data = parsed;
    at += 4 + length;
  }

  let shape: ClipLayerGradient["shape"] = null;
  const hasSetting = takeName("GradationSetting");
  if (hasSetting === null) return invalid("GradationSetting 절 이름이 BLOB 밖으로 나간다");
  if (hasSetting) {
    if (at + SETTING_BYTES > end) return invalid("GradationSetting 절이 BLOB 밖으로 나간다");
    const repeatCode = view.getUint32(at, false);
    const code = view.getUint32(at + 4, false);
    const real = (index: number): number => view.getFloat64(at + 12 + index * 8, false);
    shape = {
      kind: SHAPES[code] ?? "ellipse",
      code,
      repeat: REPEATS[repeatCode] ?? "none",
      repeatCode,
      antiAlias: view.getUint32(at + 8, false) !== 0,
      ellipseWidth: real(0),
      ellipseHeight: real(1),
      rotation: real(2),
      start: { x: real(3), y: real(4) },
      end: { x: real(5), y: real(6) },
    };
    at += SETTING_BYTES;
  }

  let solidFill: ClipLayerGradient["solidFill"] = null;
  let dither = !hasSetting;
  if (version !== 0 && hasSetting) {
    const hasAdd = takeName("GradationSettingAdd0001");
    if (hasAdd === null) return invalid("GradationSettingAdd0001 절 이름이 BLOB 밖으로 나간다");
    if (hasAdd) {
      if (at + 4 + ADD_FIELDS_BYTES > end) return invalid("GradationSettingAdd0001 절이 BLOB 밖으로 나간다");
      const length = view.getUint32(at, false);
      if (view.getUint32(at + 4, false) !== 0) {
        solidFill = { r: channel(view.getUint32(at + 8, false)), g: channel(view.getUint32(at + 12, false)), b: channel(view.getUint32(at + 16, false)) };
      }
      if (version >= 2 && length <= ADD_DITHER_MAX_LENGTH && length >= ADD_FIELDS_BYTES + 4) {
        if (at + 4 + ADD_FIELDS_BYTES + 4 > end) return invalid("GradationSettingAdd0001 절의 마지막 칸이 BLOB 밖으로 나간다");
        dither = view.getInt32(at + 4 + ADD_FIELDS_BYTES, false) !== 0;
      }
    }
  }

  const gradient: ClipLayerGradient = {
    version,
    stops: data?.stops ?? null,
    blendMethod: data?.blendMethod ?? null,
    luminanceCorrection: data?.luminanceCorrection ?? null,
    shape,
    solidFill,
    dither,
  };
  if (version >= KNOWN_VERSIONS) {
    return { gradient, issue: { code: "clip-layer-gradient-version-unknown", message: `GradationFillInfo 판 ${version}은 판 2와 같은 배치로 읽었다(0~2만 안다)`, resource: false } };
  }
  return { gradient, issue: null };
}

/** 설정을 읽을 레이어: 결과 배열의 위치, `Layer.MainId`, 진단에 붙일 경로. */
export interface ClipGradientTarget {
  readonly index: number;
  readonly id: number;
  readonly path: string;
}

/**
 * 대상 레이어(채움 레이어)의 `GradationFillInfo`를 레이어 16개씩 레이어 행에서 다시 읽어 푼다(`readClipLayerCell`). 결과는 대상의 `index`로
 * 찾는다. 열이 없거나 칸을 읽지 못한 레이어는 결과에 없다(`ClipLayer.gradient`가 null). 판독기가 실패해도 가져오기를 멈추지 않고 알린다(중단
 * 신호는 그대로 던진다).
 */
export async function readClipLayerGradients(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  targets: readonly ClipGradientTarget[],
): Promise<Map<number, ClipLayerGradient>> {
  const gradients = new Map<number, ClipLayerGradient>();
  if (targets.length === 0) return gradients;
  const byId = new Map<number, ClipGradientTarget[]>();
  for (const target of targets) byId.set(target.id, [...(byId.get(target.id) ?? []), target]);
  const settle = (id: number, parsed: ClipLayerGradientParse): void => {
    for (const target of byId.get(id) ?? []) {
      if (parsed.issue !== null) {
        if (parsed.issue.resource) unsupported.add("resource", parsed.issue.code, parsed.issue.message, target.path);
        else ctx.warnings.add("semantic", parsed.issue.code, parsed.issue.message, target.path);
      }
      if (parsed.gradient !== null) gradients.set(target.index, parsed.gradient);
    }
  };
  try {
    const present = await readClipLayerCell(
      ctx,
      "채움 설정",
      { name: "GradationFillInfo", limit: CLIP_GRADIENT_INFO_MAX_BYTES + 1, textLimit: 0 },
      [...byId.keys()],
      GRADIENT_BATCH,
      (id, cell) => settle(id, parseClipGradientInfo(cell)),
    );
    if (!present) for (const id of byId.keys()) settle(id, parseClipGradientInfo(null));
  } catch (error) {
    if (error instanceof ClipDocumentError && error.code === "reader-failed") {
      ctx.warnings.add("semantic", "clip-layer-gradient-unreadable", `채움 설정을 끝까지 읽지 못해 남은 레이어의 gradient는 null이다: ${clipDiagnosticText(error.message, 200)}`);
      return gradients;
    }
    throw error;
  }
  return gradients;
}
