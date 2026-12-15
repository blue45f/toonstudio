/**
 * 그림 레이어 AI 지우기·채우기·넓히기의 대상 검사(순수·결정적, DOM 없음, REA 8회차).
 *
 * 실행 버튼(인스펙터 청크)·열기 요청 판단·대화 상자·커밋 계획이 함께 쓴다. 실행 버튼이 큰 계획 모듈을 인스펙터
 * 청크로 끌어오지 않도록 따로 둔다. 움직이는 그림·3D 캡처·팀 에셋·연결된 3D 원본 판정은 기기 안 만화 글자 인식
 * (onnx-comic-ocr/studio-comic-ocr-geometry.ts)과 같은 함수를 쓴다.
 *
 * 회전·반전·불투명도·필터·혼합은 막지 않는다(지우기·채우기는 자연 좌표에서 src만 바꾸고, 넓히기는 프레임 계산에서
 * 회전·반전을 다룬다). 넓히기는 크기가 바뀌므로 자연 좌표에 묶인 마스크(레이어·필터·힌트 채색)와 기울이기를 거절한다.
 * 리빙 잉크·Hokusai 획 레이어는 영수증이 원본 PNG 해시와 묶여 있어 거절한다(올가미 지우개와 같은 기준).
 */
import {
  isMovingImage,
  isThreeDimensionalCapture,
  studioComicOcrReservedSourceCode,
} from "../onnx-comic-ocr/studio-comic-ocr-geometry";
import { isEffectivelyHidden, isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import { studioLinked3dPassDestructiveEditReason } from "../workspace/linked-3d-raster-edit-policy";
import { studioWorkAssetDestructiveEditReason } from "../project/work-asset-edit-guard";

import type { El, ImageEl } from "../studio-element-model";
import type { StudioFreeLayerEditMode } from "./studio-free-image-layer-edit-request";

/** 거절 사유. 문구 키는 `studio.freeImageLayerEdit.error.<code>`다. */
export type StudioFreeLayerEditTargetCode =
  | "masterEdit"
  | "notImage"
  | "hidden"
  | "locked"
  | "reviewLocked"
  | "collabLocked"
  | "adjustment"
  | "animated"
  | "capture3d"
  | "livingInk"
  | "hokusai"
  | "teamAsset"
  | "linked3d"
  | "clipped"
  | "masked"
  | "skewed"
  | "unreadable"
  | "tooLarge";

export interface StudioFreeLayerEditTargetContext {
  readonly mode: StudioFreeLayerEditMode;
  readonly masterEditMode: boolean;
  readonly groups: readonly LayerGroup[];
  readonly reviewLocked: boolean;
  readonly collaborationLocked: boolean;
  /** 원본을 숨긴 레이어로 남길지(번들 크레딧이 있으면 이 값과 상관없이 남긴다). */
  readonly keepBackup: boolean;
  /** 자연 크기를 알면 픽셀 상한도 검사한다. */
  readonly natural?: { readonly width: number; readonly height: number };
  readonly pixelLimit?: number;
}

/** 브라우저에서 한 번에 다룰 자연 픽셀 상한(엔진 상한 4096²). */
export const STUDIO_FREE_LAYER_EDIT_MAX_PIXELS = 4096 * 4096;

/** 엔진 상한과 이 기기의 디코드 상한(데스크톱 16,777,216, 휴대 기기 8,388,608) 중 작은 값. */
export function studioFreeLayerEditPixelLimit(decodedPixelLimit: number): number {
  return Number.isFinite(decodedPixelLimit) && decodedPixelLimit > 0
    ? Math.min(STUDIO_FREE_LAYER_EDIT_MAX_PIXELS, Math.floor(decodedPixelLimit))
    : STUDIO_FREE_LAYER_EDIT_MAX_PIXELS;
}

/** 번들 소재 크레딧은 src가 같을 때만 권리 명세에 잡혀서, 숨긴 백업이 출처를 계속 싣도록 백업을 강제한다. */
export function studioFreeLayerEditBackupRequired(el: ImageEl): boolean {
  return el.bundleSourceCredit !== undefined;
}

function hasPositionMask(el: El): boolean {
  const nonEmpty = (value: unknown) => typeof value === "string" && value.trim() !== "";
  if (nonEmpty(el.maskSrc) || el.colorizeMask !== undefined) return true;
  return el.type === "image" && (nonEmpty(el.filterMaskSrc) || el.filterMaskSurfaceId !== undefined);
}

function isSkewed(el: ImageEl): boolean {
  return [el.skewX, el.skewY].some((value) => value !== undefined && (!Number.isFinite(value) || Math.abs(value) > 1e-6));
}

function hasUsableBox(el: ImageEl): boolean {
  return [el.x, el.y, el.width, el.height].every(Number.isFinite) && el.width > 0 && el.height > 0;
}

/** 대상 검사. 되면 null, 아니면 먼저 풀어야 할 사유부터 하나를 돌려준다(설계 §5.1의 순서). */
export function inspectStudioFreeLayerEditTarget(
  el: El | null | undefined,
  context: StudioFreeLayerEditTargetContext,
): StudioFreeLayerEditTargetCode | null {
  if (context.masterEditMode) return "masterEdit";
  if (!el || el.type !== "image") return "notImage";
  const groups = [...context.groups];
  if (isEffectivelyHidden(el, groups)) return "hidden";
  if (isEffectivelyLocked(el, groups)) return "locked";
  if (context.reviewLocked) return "reviewLocked";
  if (context.collaborationLocked) return "collabLocked";
  // 조정 레이어의 src는 투명 자리표시라 고칠 그림이 없다.
  if (el.adjustmentLayer !== undefined) return "adjustment";
  if (isMovingImage(el)) return "animated";
  if (isThreeDimensionalCapture(el)) return "capture3d";
  // 픽셀을 바꾸면 영수증의 원본 해시와 어긋나 획 기록이 깨진다.
  if (el.livingInkReceipt) return "livingInk";
  if (el.hokusaiLiveReceipt) return "hokusai";
  if (studioWorkAssetDestructiveEditReason(el) !== null) return "teamAsset";
  if (studioLinked3dPassDestructiveEditReason(el) !== null) return "linked3d";
  const reserved = studioComicOcrReservedSourceCode(el.src);
  if (reserved) return reserved;
  // 백업을 바로 아래에 끼우면 아래로 클리핑하는 기준 레이어가 바뀐다(REA 7과 같은 이유).
  if ((context.keepBackup || studioFreeLayerEditBackupRequired(el)) && el.clipBelow === true) return "clipped";
  if (context.mode === "expand" && hasPositionMask(el)) return "masked";
  if (context.mode === "expand" && isSkewed(el)) return "skewed";
  if (typeof el.src !== "string" || el.src.trim() === "" || !hasUsableBox(el)) return "unreadable";
  const natural = context.natural;
  if (natural) {
    if (!(natural.width >= 1 && natural.height >= 1)) return "unreadable";
    if (natural.width * natural.height > (context.pixelLimit ?? STUDIO_FREE_LAYER_EDIT_MAX_PIXELS)) return "tooLarge";
  }
  return null;
}

/**
 * 실행 버튼과 열기 요청이 함께 쓰는 검사(지우기 기준, 원본 백업 없이). 백업 때문에 막히는 클리핑은 대화 상자에서 백업을
 * 끄면 풀리므로 막지 않는다. 둘이 같은 함수를 써야 열기 요청이 "열었어요"라고 답한 뒤 아무것도 열리지 않는 일이 없다.
 */
export function inspectStudioFreeLayerEditLauncherTarget(
  el: El | null | undefined,
  state: Pick<StudioFreeLayerEditTargetContext, "masterEditMode" | "groups" | "reviewLocked" | "collaborationLocked">,
): StudioFreeLayerEditTargetCode | null {
  return inspectStudioFreeLayerEditTarget(el, { ...state, mode: "remove", keepBackup: false });
}

/** 거절 사유 문구(키, 한국어 기본 문구). 화면은 t(키, 값, 기본 문구)로 부른다. tooLarge는 {pixels}·{limit}을 채운다. */
export const STUDIO_FREE_LAYER_EDIT_TARGET_COPY: Readonly<Record<StudioFreeLayerEditTargetCode, readonly [key: string, ko: string]>> = {
  masterEdit: ["studio.freeImageLayerEdit.error.masterEdit", "마스터 편집 중에는 쓸 수 없어요. 마스터 편집을 끝낸 뒤 다시 해 주세요."],
  notImage: ["studio.freeImageLayerEdit.error.notImage", "그림 레이어를 골라 주세요."],
  hidden: ["studio.freeImageLayerEdit.error.hidden", "숨긴 레이어예요. 보이게 한 뒤 다시 해 주세요."],
  locked: ["studio.freeImageLayerEdit.error.locked", "잠긴 레이어예요. 잠금을 푼 뒤 다시 해 주세요."],
  reviewLocked: ["studio.freeImageLayerEdit.error.reviewLocked", "검토 잠금을 푼 뒤 다시 해 주세요."],
  collabLocked: ["studio.freeImageLayerEdit.error.collabLocked", "공동 작업 잠금 중에는 고칠 수 없어요."],
  adjustment: ["studio.freeImageLayerEdit.error.adjustment", "조정 레이어에는 고칠 그림이 없어요."],
  animated: ["studio.freeImageLayerEdit.error.animated", "움직이는 그림(셀 애니메이션·GIF)은 고칠 수 없어요."],
  capture3d: ["studio.freeImageLayerEdit.error.capture3d", "3D 장면 캡처는 다시 렌더하면 바뀌어 고칠 수 없어요."],
  livingInk: ["studio.freeImageLayerEdit.error.livingInk", "리빙 잉크로 그린 레이어는 획 기록과 픽셀이 묶여 있어 AI로 고칠 수 없어요."],
  hokusai: ["studio.freeImageLayerEdit.error.hokusai", "Hokusai 붓으로 그린 레이어는 획 기록과 픽셀이 묶여 있어 AI로 고칠 수 없어요."],
  teamAsset: ["studio.freeImageLayerEdit.error.teamAsset", "팀 문서에서 함께 쓰는 소재 원본은 픽셀을 직접 고칠 수 없어요."],
  linked3d: ["studio.freeImageLayerEdit.error.linked3d", "연결된 3D 원본은 편집용 사본을 만든 뒤 고쳐 주세요."],
  clipped: ["studio.freeImageLayerEdit.error.clipped", "아래로 클리핑된 그림은 원본을 함께 남길 수 없어요. 백업을 끄거나 클리핑을 풀어 주세요."],
  masked: ["studio.freeImageLayerEdit.error.masked", "레이어 마스크·필터 마스크·힌트 채색이 있는 그림은 넓힐 수 없어요. 적용하거나 지운 뒤 다시 해 주세요."],
  skewed: ["studio.freeImageLayerEdit.error.skewed", "기울인 그림은 넓힐 수 없어요. 기울이기를 0으로 바꿔 주세요."],
  unreadable: ["studio.freeImageLayerEdit.error.unreadable", "그림 픽셀을 읽지 못했어요. 다른 사이트에서 가져온 그림일 수 있으니 그림 파일을 다시 올려 주세요."],
  tooLarge: ["studio.freeImageLayerEdit.error.tooLarge", "그림이 너무 커요({pixels}화소). {limit}화소 이하만 고칠 수 있어요. 자르거나 컷 자동 감지로 나눈 뒤 해 주세요."],
};
