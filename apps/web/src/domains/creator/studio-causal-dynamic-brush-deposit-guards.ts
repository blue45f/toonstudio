/**
 * Causal dynamic-brush deposit walker의 입력 경계 — 표본과 세그먼트 영수증의 유한성·범위 검사.
 *
 * `studio-causal-dynamic-brush-deposit-v2.ts`(파일 크기 래칫 기준선)에서 동작 변경 없이 옮긴 순수
 * 함수다. 워커 공개 타입 `StudioCausalDynamicBrushSampleV2`도 여기서 정의하고 워커 모듈이 그대로
 * 다시 내보내므로 소비자 import 경로는 바뀌지 않는다.
 */

import type { StudioDynamicBrushSegmentStartFrame } from "./brush/studio-brush-dynamics";

export const STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_COORDINATE_ABS = 1_000_000_000;
export const STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_POINTER_SPEED = 64;

export interface StudioCausalDynamicBrushSampleV2 {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly tangentialPressure: number;
  readonly speed: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist: number;
}

export function studioCausalDynamicBrushSampleIsValid(sample: StudioCausalDynamicBrushSampleV2): boolean {
  return Number.isFinite(sample.x)
    && Math.abs(sample.x) <= STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_COORDINATE_ABS
    && Number.isFinite(sample.y)
    && Math.abs(sample.y) <= STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_COORDINATE_ABS
    && Number.isFinite(sample.pressure)
    && sample.pressure >= 0
    && sample.pressure <= 1
    && Number.isFinite(sample.tangentialPressure)
    && sample.tangentialPressure >= -1
    && sample.tangentialPressure <= 1
    && Number.isFinite(sample.speed)
    && sample.speed >= 0
    && sample.speed <= STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_POINTER_SPEED
    && Number.isFinite(sample.tiltX)
    && sample.tiltX >= -90
    && sample.tiltX <= 90
    && Number.isFinite(sample.tiltY)
    && sample.tiltY >= -90
    && sample.tiltY <= 90
    && Number.isFinite(sample.twist)
    && sample.twist >= 0
    && sample.twist <= 359;
}

export function studioCausalDynamicBrushSegmentFrameIsValid(
  frame: StudioDynamicBrushSegmentStartFrame,
): boolean {
  return Number.isSafeInteger(frame?.index)
    && frame.index >= 0
    && Number.isFinite(frame.sourceX)
    && Math.abs(frame.sourceX) <= STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_COORDINATE_ABS
    && Number.isFinite(frame.sourceY)
    && Math.abs(frame.sourceY) <= STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_COORDINATE_ABS
    && Number.isFinite(frame.direction)
    && Number.isFinite(frame.size)
    && frame.size >= 0.05
    && frame.size <= 4_096
    && Number.isFinite(frame.roundness)
    && frame.roundness >= 0.01
    && frame.roundness <= 1
    && (
      frame.distanceFromStrokeStart === undefined
      || (
        Number.isFinite(frame.distanceFromStrokeStart)
        && frame.distanceFromStrokeStart >= 0
      )
    )
    && (
      frame.contactLoadFromStrokeStart === undefined
      || (
        Number.isFinite(frame.contactLoadFromStrokeStart)
        && frame.contactLoadFromStrokeStart >= 0
      )
    )
    && (
      frame.contactFactor === undefined
      || (
        Number.isFinite(frame.contactFactor)
        && frame.contactFactor >= 0
      )
    );
}
