import { registerStudioImageToolRequest, STUDIO_INSPECTOR_IMAGE_TOOL_OPENING_COPY, wakeStudioImageToolInspector } from "../inspector/studio-inspector-image-tool-channel";

/**
 * 그림 레이어 AI 지우기·채우기·넓히기 대화 상자를 여는 요청(REA 8회차).
 *
 * 모드 패널·AI 도구 팝오버·AI 생성 큐는 인스펙터 밖에 있어 대화 상자를 직접 열 수 없다. 그래서 대기 요청을 이 모듈에
 * 적고(60초 유효) 창 이벤트를 동기로 보내, 인스펙터(useStudioInspectorAsideModel)가 판단해 detail에 적은 결과를 그
 * 자리에서 돌려받는다. 듣는 곳이 없으면(휴대 기기에서 속성 시트가 닫혀 있는 등) "unhandled"다. 상시 헤더가 있으면 정본 패널·모바일 시트를 깨워 "opening"을 반환하고, 마운트 뒤 현재 대상 검사를 다시 한다. 빠른 수정 탭의 실행
 * 버튼이 마운트되거나 대기 요청이 바뀌면 그 요청을 꺼내 그 모드로 대화 상자를 연다(그림 레이어를 1분 안에 고르면
 * 열린다). 판단은 순수 함수(resolveStudioFreeLayerEditOpenRequest)가 하고 인스펙터 훅은 효과만 적용한다. 실행 버튼이
 * 막히는 그림이면 "unsupported"로 답하고 대기 요청을 지운다(나중에 잠금을 풀었을 때 묻지도 않고 열리지 않게).
 */
import {
  inspectStudioFreeLayerEditLauncherTarget,
  type StudioFreeLayerEditTargetCode,
} from "./studio-free-image-layer-edit-target";

import type { El } from "../studio-element-model";
import type { StudioInspectorLayout } from "../studio-inspector-layout";
import type { LayerGroup } from "../studio-layers";

export type StudioFreeLayerEditMode = "remove" | "fill" | "expand" | "relight";
export type StudioFreeLayerEditOpenOutcome = "opened" | "opening" | "no-image" | "unsupported" | "unhandled";

export const STUDIO_FREE_LAYER_EDIT_OPEN_EVENT = "studio-free-layer-edit-open";
export const STUDIO_FREE_LAYER_EDIT_REQUEST_TTL_MS = 60_000;

/** 창 이벤트의 detail. 듣는 곳이 outcome과(거절이면) 화면 언어로 옮긴 사유를 채운다. */
export interface StudioFreeLayerEditOpenDetail {
  readonly mode: StudioFreeLayerEditMode;
  outcome?: StudioFreeLayerEditOpenOutcome;
  reason?: string;
}

const MODES: ReadonlySet<unknown> = new Set<StudioFreeLayerEditMode>(["remove", "fill", "expand", "relight"]);

/** 창 이벤트 detail이 이 요청의 모양인지(다른 곳에서 같은 이름으로 보낸 이벤트는 무시한다). */
export function isStudioFreeLayerEditOpenDetail(value: unknown): value is StudioFreeLayerEditOpenDetail {
  return typeof value === "object" && value !== null && "mode" in value && MODES.has(value.mode);
}

export interface StudioFreeLayerEditPendingRequest {
  readonly mode: StudioFreeLayerEditMode;
  readonly at: number;
}

let pending: StudioFreeLayerEditPendingRequest | null = null;
const listeners = new Set<() => void>();

function setPending(next: StudioFreeLayerEditPendingRequest | null): void {
  pending = next;
  if (next) registerStudioImageToolRequest(next);
  for (const listener of listeners) listener();
}

export function subscribeStudioFreeLayerEditRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getStudioFreeLayerEditRequestSnapshot(): StudioFreeLayerEditPendingRequest | null {
  return pending;
}

/** 대기 요청을 꺼낸다(한 번만). 60초가 지났으면 버리고 null. */
export function takeStudioFreeLayerEditRequest(now = Date.now()): StudioFreeLayerEditMode | null {
  const current = pending;
  if (!current) return null;
  setPending(null);
  return now - current.at <= STUDIO_FREE_LAYER_EDIT_REQUEST_TTL_MS ? current.mode : null;
}

/** 대화 상자를 열어 달라고 요청한다. 대기 요청을 적고 인스펙터가 판단한 결과를 돌려준다. */
export function requestStudioFreeLayerEdit(
  mode: StudioFreeLayerEditMode,
  now = Date.now(),
  options: { readonly wakeInspector?: boolean } = {},
): { readonly outcome: StudioFreeLayerEditOpenOutcome; readonly reason?: string } {
  setPending({ mode, at: now });
  if (typeof window === "undefined") return { outcome: "unhandled" };
  const detail: StudioFreeLayerEditOpenDetail = { mode };
  window.dispatchEvent(new CustomEvent<StudioFreeLayerEditOpenDetail>(STUDIO_FREE_LAYER_EDIT_OPEN_EVENT, { detail }));
  let outcome = detail.outcome ?? "unhandled";
  if (options.wakeInspector !== false && outcome === "opened") wakeStudioImageToolInspector({ primary: "properties", image: "quick" });
  else if (options.wakeInspector !== false && outcome !== "unsupported" && wakeStudioImageToolInspector() && outcome === "unhandled") outcome = "opening";
  if (outcome === "unsupported") setPending(null);
  return detail.reason ? { outcome, reason: detail.reason } : { outcome };
}

export interface StudioFreeLayerEditOpenInput {
  readonly selected: El | null;
  readonly masterEditMode: boolean;
  readonly groups: readonly LayerGroup[];
  readonly reviewLocked: boolean;
  readonly collaborationLocked: boolean;
  /** 팀 에셋 원본이면 인스펙터가 알린 사유(있으면 빠른 수정 탭에 실행 버튼이 없다). */
  readonly workAssetReason: string | null;
  /** 그리기 도구가 켜져 이미지 탭이 숨은 상태인지. */
  readonly drawing: boolean;
  /** 데스크톱 작업 패널이 펼쳐져 있는지. */
  readonly panelOpen: boolean;
  readonly layout: StudioInspectorLayout;
}

export interface StudioFreeLayerEditOpenDecision {
  readonly outcome: Exclude<StudioFreeLayerEditOpenOutcome, "unhandled" | "opening">;
  readonly code?: StudioFreeLayerEditTargetCode;
  readonly effects: {
    readonly layout?: StudioInspectorLayout;
    readonly selectTool?: boolean;
    readonly openRightPanel?: boolean;
  };
}

/**
 * 열기 요청 판단. 그림이 아니면 no-image, 실행 버튼이 막히는 그림(마스터 편집·숨김·잠금·검토/공동 작업 잠금·조정·움직이는
 * 그림·3D·획 기록·팀 에셋·연결된 3D 원본 등)이면 unsupported(사유 코드), 그 밖에는 opened와 함께 빠른 수정 탭으로 가는
 * 효과(그리기 도구 해제, 접힌 패널 펼치기)를 돌려준다. 실행 버튼과 같은 검사를 써서 "열었어요"는 실제로 열릴 때만 답한다.
 */
export function resolveStudioFreeLayerEditOpenRequest(input: StudioFreeLayerEditOpenInput): StudioFreeLayerEditOpenDecision {
  const { selected } = input;
  if (!selected || selected.type !== "image") return { outcome: "no-image", effects: {} };
  const code = inspectStudioFreeLayerEditLauncherTarget(selected, input) ?? (input.workAssetReason ? "teamAsset" : null);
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

/** 열기 결과 알림(키, 한국어 기본 문구). unsupported는 {reason}을 채운다. */
export const STUDIO_FREE_LAYER_EDIT_ROUTE_COPY: Readonly<Record<StudioFreeLayerEditOpenOutcome, readonly [key: string, ko: string]>> = {
  opening: STUDIO_INSPECTOR_IMAGE_TOOL_OPENING_COPY,
  opened: ["studio.freeImageLayerEdit.route.opened", "선택한 그림 레이어의 AI 지우기·채우기·넓히기를 열었어요."],
  "no-image": ["studio.freeImageLayerEdit.route.noImage", "캔버스에서 그림 레이어를 먼저 골라 주세요. 1분 안에 고르면 바로 열려요."],
  unsupported: ["studio.freeImageLayerEdit.route.unsupported", "이 그림은 AI로 고칠 수 없어요: {reason}"],
  unhandled: ["studio.freeImageLayerEdit.route.unhandled", "작업 패널(속성)을 열고 그림 레이어를 골라 주세요."],
};

export function studioFreeLayerEditRouteNoticeKey(outcome: StudioFreeLayerEditOpenOutcome): readonly [key: string, ko: string] {
  return STUDIO_FREE_LAYER_EDIT_ROUTE_COPY[outcome];
}
