/**
 * 레이어 퀵 액션 사용 조건(순수 함수).
 *
 * 실행 전에 막는 경우:
 * - 그림 레이어가 아님 / 마스터 편집(실행 취소 기록 없이 바로 써서 한 번에 되돌릴 수 없음) / 숨김 / 잠금 /
 *   조정 레이어(투명 자리표시 원본) / 애니메이션(프레임마다 픽셀이 다름) / 읽을 수 있는 원본 없음.
 * - 보호된 원본(작업 자산·연결된 3D 패스): 원본 픽셀을 바꾸는 동작만 막는다. 배경 제거는 레이어 마스크만
 *   쓰므로 허용한다(patchEl도 마스크 패치는 받는다).
 * - 꺼 둔 기존 마스크: 덮어쓰면 사용자가 꺼 둔 마스크가 사라지므로 배경 제거만 막는다.
 * 그룹 잠금처럼 여기서 알 수 없는 거절은 patchEl이 false를 돌려주고 화면이 그대로 알린다.
 */
import { isStudioLinked3dReservedRasterSource } from "../workspace/linked-3d-raster-edit-policy";

import type { StudioLayerQuickActionId } from "./studio-layer-quick-action-kernels";
import type { El } from "../studio-element-model";

export type StudioQuickActionDisabledReason =
  | "no-layer"
  | "master-edit"
  | "hidden"
  | "locked"
  | "adjustment-layer"
  | "animated"
  | "unreadable"
  | "protected-source"
  | "mask-disabled";

export interface StudioQuickActionGateInput {
  readonly selected: El | null | undefined;
  readonly readableImageSrc?: string | null;
  readonly protectedSourceReason?: string | null;
  readonly masterEditMode?: boolean;
}

export interface StudioQuickActionGate {
  /** 모든 동작을 막는 이유. */
  readonly common: StudioQuickActionDisabledReason | null;
  /** 원본 픽셀을 바꾸는 동작(배경 제거 외 12종)을 막는 이유. */
  readonly pixel: StudioQuickActionDisabledReason | null;
  /** 배경 제거(마스크)를 막는 이유. */
  readonly remove: StudioQuickActionDisabledReason | null;
  /** 픽셀과 모델 입력으로 읽을 주소. */
  readonly readSrc: string | null;
  /** 배경 제거에서 곱할 켜진 기존 마스크. */
  readonly existingMaskSrc: string | null;
}

function commonReason(input: StudioQuickActionGateInput, readSrc: string | null): StudioQuickActionDisabledReason | null {
  const { selected } = input;
  if (!selected || selected.type !== "image") return "no-layer";
  if (input.masterEditMode) return "master-edit";
  if (selected.hidden) return "hidden";
  if (selected.locked) return "locked";
  if (selected.adjustmentLayer) return "adjustment-layer";
  if (selected.isAnimatedGif || (selected.frames?.length ?? 0) > 1) return "animated";
  if (!readSrc) return "unreadable";
  return null;
}

export function resolveStudioQuickActionGate(input: StudioQuickActionGateInput): StudioQuickActionGate {
  const selected = input.selected?.type === "image" ? input.selected : null;
  const ownSrc = selected && typeof selected.src === "string" && selected.src.length > 0 ? selected.src : null;
  const readSrc = input.readableImageSrc || (ownSrc && !isStudioLinked3dReservedRasterSource(ownSrc) ? ownSrc : null);
  const common = commonReason(input, readSrc);
  const protectedSource = Boolean(input.protectedSourceReason) || isStudioLinked3dReservedRasterSource(ownSrc);
  const maskSrc = selected && typeof selected.maskSrc === "string" && selected.maskSrc.length > 0 ? selected.maskSrc : null;
  const maskOff = maskSrc !== null && selected?.maskEnabled === false;
  const existingMaskSrc = maskSrc !== null && !maskOff ? maskSrc : null;
  return {
    common,
    pixel: common ?? (protectedSource ? "protected-source" : null),
    remove:
      common ??
      (maskOff ? "mask-disabled" : existingMaskSrc && isStudioLinked3dReservedRasterSource(existingMaskSrc) ? "unreadable" : null),
    readSrc: common ? null : readSrc,
    existingMaskSrc: common ? null : existingMaskSrc,
  };
}

export function quickActionDisabledReason(
  gate: StudioQuickActionGate,
  actionId: StudioLayerQuickActionId,
): StudioQuickActionDisabledReason | null {
  return actionId === "remove_background" ? gate.remove : gate.pixel;
}
