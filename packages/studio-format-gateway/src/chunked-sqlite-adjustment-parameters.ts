/**
 * `.clip` 색조 보정 설정 바이트(`FilterLayerInfo`의 머리 뒤)를 종류별 값으로 푼다. 보정은 적용하지 않는다. 사실의 출처는 설계 문서 3.10절에
 * 있다: 종류마다의 읽기 순서와 형은 CLIP STUDIO PAINT 5.1.5(macOS)의 종류별 읽기 함수를 Ghidra로 정적 분석해 알아냈고(R1), CELSYS 공식 샘플의
 * 실제 설정(R0: 레벨 4, 톤 커브 3, 색상·채도·명도 7, 컬러 밸런스 2)과 맞춰 보았다. 칸의 뜻은 제3자 명세 S1의 검증 기록 V6b(MIT, 문서만)를
 * 따랐다. 디컴파일한 코드는 옮기지 않았고 아래 배치만 자체 표현으로 적었다.
 *
 * 배치(모두 빅엔디언, 설정 바이트의 처음부터):
 * - 1 밝기·대비: `i32` 둘(구조체 이름 순서로 밝기, 대비).
 * - 2 레벨 보정: 기록 32개(10바이트씩): `u16` 입력 검정, 감마점, 입력 흰색, 출력 검정, 출력 흰색(기본 0, 0x7FFF, 0xFFFF, 0, 0xFFFF).
 * - 3 톤 커브: 기록 32개(130바이트씩): `u16 점 수`, 점 32자리(`u16 입력`, `u16 출력`). 점 수 뒤의 자리는 쓰지 않는다(CSP가 초기화하지 않은 값이
 *   들어 있을 수 있다).
 * - 4 색상·채도·명도: `i32` 셋. 5 컬러 밸런스: `i32` 열(밝기 유지, 그림자·중간·밝은 영역의 R·G·B).
 * - 7 포스터화: `i32` 단계 수. 8 2값화: `i32` 경계값(CSP의 기본값 127).
 * - 9 그라데이션 맵: `u32 길이`와 그만큼의 `GradationData`(그라데이션 레이어와 같은 배치, 3.12절). 길이 칸이 없거나 0이면 CSP는 기본
 *   그라데이션을 쓴다.
 * - 6 계조 반전, 10 텍스처 맵, 11 그레이스케일: 설정을 읽지 않는다.
 * - 12 2값 트레이스(15차 개정): `u32` 첫 값, `i32` 주선 있음, 있으면 `u32` 명도 문턱과 `u32` R·G·B, `i32` 색 선 수, 색 선마다 `u32` 색상 시작·끝,
 *   최소 채도, 최소 명도와 `u32` R·G·B(28바이트). 색은 32비트로 펼친 값이라 상위 8비트를 쓴다. 뜻은 CSP의 비교 함수와 내보내기 기본값(R1)에서
 *   알아냈다(설계 문서 3.10절).
 */

import { parseClipGradationData } from "./chunked-sqlite-gradient";

import type { ClipAdjustmentKind, ClipAdjustmentParameters, ClipBinaryTraceLine, ClipLevelsChannel } from "./chunked-sqlite-document-types";

/** 레벨·커브 기록 수(R1: 읽기 함수가 32개를 읽는다). */
export const CLIP_ADJUSTMENT_CHANNEL_SLOTS = 32;
const LEVELS_RECORD_BYTES = 10;
const CURVE_POINT_SLOTS = 32;
const CURVE_RECORD_BYTES = 2 + CURVE_POINT_SLOTS * 4;
/** 2값 트레이스의 색 선 하나: 비교 값 넷과 색 셋(`u32`). */
const BINARY_TRACE_LINE_BYTES = 28;

/** 정해진 만큼만 읽는 종류마다 읽는 바이트 수(R1). 그라데이션 맵과 2값 트레이스는 길이·개수 칸을 읽은 뒤 따로 본다. */
const REQUIRED_BYTES: Readonly<Record<Exclude<ClipAdjustmentKind, "gradient-map" | "binary-trace">, number>> = {
  "brightness-contrast": 8,
  levels: CLIP_ADJUSTMENT_CHANNEL_SLOTS * LEVELS_RECORD_BYTES,
  "tone-curve": CLIP_ADJUSTMENT_CHANNEL_SLOTS * CURVE_RECORD_BYTES,
  "hue-saturation-value": 12,
  "color-balance": 40,
  invert: 0,
  posterize: 4,
  threshold: 4,
  "texture-map": 0,
  grayscale: 0,
};

/**
 * 설정 바이트를 종류별 값으로 푼다. 바이트가 모자라거나 모양이 맞지 않으면 이유를 문자열로 돌려준다(CSP는 설정 크기를 넘어 읽으므로 이 경우를
 * 따로 알린다). 남는 바이트는 보지 않는다.
 */
export function parseClipAdjustmentParameters(kind: ClipAdjustmentKind, settings: Uint8Array): ClipAdjustmentParameters | string {
  const view = new DataView(settings.buffer, settings.byteOffset, settings.byteLength);
  if (kind === "binary-trace") return parseBinaryTrace(view);
  if (kind === "gradient-map") {
    // CSP는 길이 칸이 들어갈 만큼 남았을 때만 읽고, 길이가 0이면 기본 그라데이션을 쓴다.
    if (settings.byteLength < 4) return { kind, gradient: null };
    const length = view.getUint32(0, false);
    if (length === 0) return { kind, gradient: null };
    if (length > settings.byteLength - 4) return `그라데이션 맵의 GradationData 길이 ${length}가 남은 ${settings.byteLength - 4}바이트보다 길다`;
    const data = parseClipGradationData(settings.subarray(4, 4 + length));
    if (typeof data === "string") return `그라데이션 맵: ${data}`;
    return { kind, gradient: data };
  }
  const required = REQUIRED_BYTES[kind];
  if (settings.byteLength < required) return `설정이 ${settings.byteLength}바이트라서 이 종류가 읽는 ${required}바이트에 모자란다`;
  const i32 = (offset: number): number => view.getInt32(offset, false);
  const u16 = (offset: number): number => view.getUint16(offset, false);
  switch (kind) {
    case "brightness-contrast":
      return { kind, brightness: i32(0), contrast: i32(4) };
    case "levels": {
      const channels: ClipLevelsChannel[] = [];
      for (let slot = 0; slot < CLIP_ADJUSTMENT_CHANNEL_SLOTS; slot += 1) {
        const at = slot * LEVELS_RECORD_BYTES;
        channels.push({ inputBlack: u16(at), gamma: u16(at + 2), inputWhite: u16(at + 4), outputBlack: u16(at + 6), outputWhite: u16(at + 8) });
      }
      return { kind, channels };
    }
    case "tone-curve": {
      const curves: { readonly x: number; readonly y: number }[][] = [];
      for (let slot = 0; slot < CLIP_ADJUSTMENT_CHANNEL_SLOTS; slot += 1) {
        const at = slot * CURVE_RECORD_BYTES;
        const count = u16(at);
        if (count > CURVE_POINT_SLOTS) return `톤 커브 ${slot}의 점 수 ${count}가 자리 수 ${CURVE_POINT_SLOTS}를 넘는다`;
        const points: { x: number; y: number }[] = [];
        for (let point = 0; point < count; point += 1) points.push({ x: u16(at + 2 + point * 4), y: u16(at + 4 + point * 4) });
        curves.push(points);
      }
      return { kind, curves };
    }
    case "hue-saturation-value":
      return { kind, hue: i32(0), saturation: i32(4), value: i32(8) };
    case "color-balance": {
      const rgb = (offset: number) => ({ r: i32(offset), g: i32(offset + 4), b: i32(offset + 8) });
      return { kind, preserveLuminosity: i32(0) !== 0, shadows: rgb(4), midtones: rgb(16), highlights: rgb(28) };
    }
    case "posterize":
      return { kind, levels: i32(0) };
    case "threshold":
      return { kind, threshold: i32(0) };
    case "invert":
    case "texture-map":
    case "grayscale":
      return { kind };
  }
}

/**
 * 2값 트레이스 설정(R1: 읽기 함수 0x1027734ac, 쓰기 함수 0x10277324a). CSP는 주선 칸을 0이 아니면 있다고 읽고, 색 선 수만큼 목록을 잡는다(음수면
 * 읽기가 실패한다).
 */
function parseBinaryTrace(view: DataView): ClipAdjustmentParameters | string {
  const size = view.byteLength;
  const short = (required: number): string => `설정이 ${size}바이트라서 이 종류가 읽는 ${required}바이트에 모자란다`;
  const u32 = (offset: number): number => view.getUint32(offset, false);
  // 32비트로 펼친 색 값의 상위 8비트(빅엔디언이라 첫 바이트).
  const rgb = (offset: number) => ({ r: view.getUint8(offset), g: view.getUint8(offset + 4), b: view.getUint8(offset + 8) });
  if (size < 8) return short(8);
  const hasMainLine = view.getInt32(4, false) !== 0;
  let at = hasMainLine ? 24 : 8;
  if (size < at + 4) return short(at + 4);
  const mainLine = hasMainLine ? { threshold: u32(8), color: rgb(12) } : null;
  const count = view.getInt32(at, false);
  at += 4;
  if (count < 0) return `2값 트레이스의 색 선 수 ${count}가 음수다`;
  if (count > (size - at) / BINARY_TRACE_LINE_BYTES) return short(at + count * BINARY_TRACE_LINE_BYTES);
  const colorLines: ClipBinaryTraceLine[] = [];
  for (let line = 0; line < count; line += 1, at += BINARY_TRACE_LINE_BYTES) {
    colorLines.push({ hueFrom: u32(at), hueTo: u32(at + 4), minSaturation: u32(at + 8), minValue: u32(at + 12), color: rgb(at + 16) });
  }
  return { kind: "binary-trace", firstValue: u32(0), mainLine, colorLines };
}
