import { registerStudioImageToolRequest, STUDIO_INSPECTOR_IMAGE_TOOL_OPENING_COPY, wakeStudioImageToolInspector } from "../inspector/studio-inspector-image-tool-channel";

/**
 * 그림 레이어 "자동 명암" 섹션을 AI 입체가 골라진 채 여는 요청(REA 9회차, REA 8 studio-free-image-layer-edit-request.ts와
 * 같은 모양).
 *
 * 모드 패널(3D "조명 프리셋"·일러스트 "광원 제안")·AI 생성 큐 안내·확장 도구 서랍·AI 도구 팝오버는 인스펙터 밖에 있어
 * 섹션을 직접 열 수 없다. 그래서 대기 요청을 이 모듈에 적고(60초 유효) 창 이벤트를 동기로 보내, 인스펙터
 * (useStudioInspectorAsideModel)가 판단해 detail에 적은 결과를 그 자리에서 돌려받는다. 듣는 곳이 없으면(휴대 기기에서
 * 속성 시트가 닫혀 있는 등) "unhandled"다. 상시 헤더가 있으면 정본 패널·모바일 시트를 깨워 "opening"을 반환하고, 마운트 뒤 현재 대상 검사를 다시 한다. 빠른 수정 탭의 보정 패널이 대기 요청을 보고 "자동 명암" 섹션을 펼치고, 섹션의
 * 패널이 요청을 꺼내 AI 입체를 고른다(자동 실행은 하지 않는다). 섹션이 그려지지 않는 그림(숨김·마스터 편집·잠금·조정·
 * 움직이는 그림·보정 도구를 쓸 수 없는 상태)이면 "unsupported"로 답하고 대기 요청을 지운다. 팀 소재 원본·잠긴 레이어·
 * 3D 캡처는 막지 않는다(새 레이어를 위에 얹을 뿐이고 바로 합성 버튼만 지금처럼 숨긴다).
 */
import { isMovingImage } from "../onnx-comic-ocr/studio-comic-ocr-geometry";
import { isEffectivelyHidden, type LayerGroup } from "../studio-layers";

import type { El } from "../studio-element-model";
import type { StudioInspectorLayout } from "../studio-inspector-layout";

export type StudioShadingAssistGeometryRequest = "depth" | "normal-map" | null;
export type StudioShadingAssistOpenOutcome = "opened" | "opening" | "no-image" | "unsupported" | "unhandled";

export const STUDIO_SHADING_ASSIST_OPEN_EVENT = "studio-shading-assist-open";
export const STUDIO_SHADING_ASSIST_REQUEST_TTL_MS = 60_000;

/** 창 이벤트의 detail. 듣는 곳이 outcome과(거절이면) 화면 언어로 옮긴 사유를 채운다. */
export interface StudioShadingAssistOpenDetail {
  readonly geometry: StudioShadingAssistGeometryRequest;
  outcome?: StudioShadingAssistOpenOutcome;
  reason?: string;
}

export function isStudioShadingAssistOpenDetail(value: unknown): value is StudioShadingAssistOpenDetail {
  return typeof value === "object" && value !== null && "geometry" in value && (value.geometry === "depth" || value.geometry === "normal-map" || value.geometry === null);
}

export interface StudioShadingAssistPendingRequest {
  readonly geometry: StudioShadingAssistGeometryRequest;
  readonly at: number;
}

let pending: StudioShadingAssistPendingRequest | null = null;
const listeners = new Set<() => void>();

function setPending(next: StudioShadingAssistPendingRequest | null): void {
  pending = next;
  if (next) registerStudioImageToolRequest(next);
  for (const listener of listeners) listener();
  if (!next) return;
  // 아무도 꺼내지 않은 요청(그림을 고르지 않음·듣는 곳 없음)은 60초가 지나면 지워, 보정 패널이 섹션을 계속 펼치지 않게 한다.
  const timer = setTimeout(() => {
    if (pending === next) setPending(null);
  }, Math.max(0, next.at + STUDIO_SHADING_ASSIST_REQUEST_TTL_MS - Date.now()));
  (timer as { unref?: () => void }).unref?.();
}

export function subscribeStudioShadingAssistRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getStudioShadingAssistRequestSnapshot(): StudioShadingAssistPendingRequest | null {
  return pending;
}

/** 대기 요청을 꺼낸다(한 번만). 60초가 지났거나 없으면 null. */
export function takeStudioShadingAssistRequest(now = Date.now()): { readonly geometry: StudioShadingAssistGeometryRequest } | null {
  const current = pending;
  if (!current) return null;
  setPending(null);
  return now - current.at <= STUDIO_SHADING_ASSIST_REQUEST_TTL_MS ? { geometry: current.geometry } : null;
}

/** 섹션을 열어 달라고 요청한다. 대기 요청을 적고 인스펙터가 판단한 결과를 돌려준다. */
export function requestStudioShadingAssistOpen(
  geometry: StudioShadingAssistGeometryRequest,
  now = Date.now(),
  options: { readonly wakeInspector?: boolean } = {},
): { readonly outcome: StudioShadingAssistOpenOutcome; readonly reason?: string } {
  setPending({ geometry, at: now });
  if (typeof window === "undefined") return { outcome: "unhandled" };
  const detail: StudioShadingAssistOpenDetail = { geometry };
  window.dispatchEvent(new CustomEvent<StudioShadingAssistOpenDetail>(STUDIO_SHADING_ASSIST_OPEN_EVENT, { detail }));
  let outcome = detail.outcome ?? "unhandled";
  if (options.wakeInspector !== false && outcome === "opened") wakeStudioImageToolInspector({ primary: "properties", image: "quick" });
  else if (options.wakeInspector !== false && outcome !== "unsupported" && wakeStudioImageToolInspector() && outcome === "unhandled") outcome = "opening";
  if (outcome === "unsupported") setPending(null);
  return detail.reason ? { outcome, reason: detail.reason } : { outcome };
}

/** 섹션을 열 수 없는 사유. 문구 키는 `studio.shadingDepth.target.<code>`다. */
export type StudioShadingAssistTargetCode =
  | "masterEdit"
  | "hidden"
  | "reviewLocked"
  | "collabLocked"
  | "adjustment"
  | "animated"
  | "filterUnavailable";

export interface StudioShadingAssistOpenInput {
  readonly selected: El | null;
  readonly masterEditMode: boolean;
  readonly groups: readonly LayerGroup[];
  readonly reviewLocked: boolean;
  readonly collaborationLocked: boolean;
  /** 빠른 수정 탭이 보정 패널을 그리는지(rasterAvailability("filter").entry.enabled). */
  readonly filterAvailable: boolean;
  /** 그리기 도구가 켜져 이미지 탭이 숨은 상태인지. */
  readonly drawing: boolean;
  /** 데스크톱 작업 패널이 펼쳐져 있는지. */
  readonly panelOpen: boolean;
  readonly layout: StudioInspectorLayout;
}

export interface StudioShadingAssistOpenDecision {
  readonly outcome: Exclude<StudioShadingAssistOpenOutcome, "unhandled" | "opening">;
  readonly code?: StudioShadingAssistTargetCode;
  readonly effects: {
    readonly layout?: StudioInspectorLayout;
    readonly selectTool?: boolean;
    readonly openRightPanel?: boolean;
  };
}

/** 열기 요청 판단. 그림이 아니면 no-image, 섹션이 그려지지 않는 그림이면 unsupported(사유), 그 밖에는 opened와 효과. */
export function resolveStudioShadingAssistOpenRequest(input: StudioShadingAssistOpenInput): StudioShadingAssistOpenDecision {
  const { selected } = input;
  if (!selected || selected.type !== "image") return { outcome: "no-image", effects: {} };
  const code: StudioShadingAssistTargetCode | null = input.masterEditMode
    ? "masterEdit"
    : isEffectivelyHidden(selected, [...input.groups])
      ? "hidden"
      : input.reviewLocked
        ? "reviewLocked"
        : input.collaborationLocked
          ? "collabLocked"
          : selected.adjustmentLayer !== undefined
            ? "adjustment"
            : isMovingImage(selected)
              ? "animated"
              : !input.filterAvailable
                ? "filterUnavailable"
                : null;
  if (code) return { outcome: "unsupported", code, effects: {} };
  return {
    outcome: "opened",
    effects: {
      layout: { ...input.layout, primary: "properties", image: "quick" },
      ...(input.drawing ? { selectTool: true } : {}),
      ...(input.panelOpen ? {} : { openRightPanel: true }),
    },
  };
}

/** 사유 문구(키, 한국어 기본 문구). 화면은 t(키, 기본 문구)로 부른다. */
export const STUDIO_SHADING_ASSIST_TARGET_COPY: Readonly<Record<StudioShadingAssistTargetCode, readonly [key: string, ko: string]>> = {
  masterEdit: ["studio.shadingDepth.target.masterEdit", "마스터 편집 중에는 쓸 수 없어요. 마스터 편집을 끝낸 뒤 다시 눌러 주세요."],
  hidden: ["studio.shadingDepth.target.hidden", "숨긴 레이어예요. 보이게 한 뒤 다시 눌러 주세요."],
  reviewLocked: ["studio.shadingDepth.target.reviewLocked", "검토 잠금이 걸려 있어요. 검토 잠금을 푼 뒤 다시 눌러 주세요."],
  collabLocked: ["studio.shadingDepth.target.collabLocked", "공동 작업 잠금 중이에요. 잠금이 풀린 뒤 다시 눌러 주세요."],
  adjustment: ["studio.shadingDepth.target.adjustment", "조정 레이어에는 명암을 넣을 그림이 없어요. 그림 레이어를 선택해 주세요."],
  animated: ["studio.shadingDepth.target.animated", "움직이는 그림(셀 애니메이션·GIF)에는 쓸 수 없어요. 정지 그림 레이어를 선택해 주세요."],
  filterUnavailable: ["studio.shadingDepth.target.filterUnavailable", "지금은 이 그림에 보정 도구를 쓸 수 없어요. 빠른 수정 탭의 안내를 확인해 주세요."],
};

/** 열기 결과 알림(키, 한국어 기본 문구). unsupported는 {reason}을 채운다. */
export const STUDIO_SHADING_ASSIST_ROUTE_COPY: Readonly<Record<StudioShadingAssistOpenOutcome, readonly [key: string, ko: string]>> = {
  opening: STUDIO_INSPECTOR_IMAGE_TOOL_OPENING_COPY,
  opened: ["studio.shadingDepth.route.opened", "자동 명암을 AI 입체로 열었어요."],
  "no-image": ["studio.shadingDepth.route.noImage", "캔버스에서 그림 레이어를 먼저 골라 주세요. 1분 안에 고르면 바로 열려요."],
  unsupported: ["studio.shadingDepth.route.unsupported", "이 그림에는 쓸 수 없어요: {reason}"],
  unhandled: ["studio.shadingDepth.route.unhandled", "작업 패널(속성)을 열고 그림 레이어를 골라 주세요."],
};

export function studioShadingAssistRouteNoticeKey(outcome: StudioShadingAssistOpenOutcome): readonly [key: string, ko: string] {
  return STUDIO_SHADING_ASSIST_ROUTE_COPY[outcome];
}
