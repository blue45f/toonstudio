import { registerStudioImageToolRequest, STUDIO_INSPECTOR_IMAGE_TOOL_OPENING_COPY, wakeStudioImageToolInspector } from "../inspector/studio-inspector-image-tool-channel";

/**
 * 그림 레이어 "채우기·선화" 탭의 선화 정리·자동 채색 힌트를 여는 요청(REA 8 studio-free-image-layer-edit-request.ts·
 * REA 9 shading/studio-shading-assist-open-request.ts와 같은 모양).
 *
 * AI 도구 팝오버의 "AI 작업 바로가기"는 인스펙터 밖에 있어 탭을 직접 열 수 없다. 그래서 대기 요청을 이 모듈에 적고(60초
 * 유효) 창 이벤트를 동기로 보내, 인스펙터(useStudioInspectorAsideModel)가 판단해 detail에 적은 결과를 그 자리에서
 * 돌려받는다. 듣는 곳이 없으면(휴대 기기에서 속성 시트가 닫혀 있는 등) "unhandled"다. 상시 헤더가 있으면 정본 패널·모바일 시트를 깨워 "opening"을 반환하고, 마운트 뒤 현재 대상 검사를 다시 한다. 두 패널은 마운트되거나 대기 요청이
 * 바뀌면 자기 도구의 요청만 꺼내 화면 안으로 스크롤하고 실행 단추에 초점을 준다(useStudioImageFillToolFocus).
 *
 * 판단은 순수 함수(resolveStudioImageFillToolOpenRequest)가 하고, 패널이 실제로 그려지는 조건을 따른다. 선화 정리는 팀
 * 소재 원본이면 그려지지 않고, 자동 채색 힌트는 읽을 수 있는 원본이 있어야 그려진다(StudioInspectorImageToolsSection).
 * 그림이 없으면 탭만 "채우기·선화"로 돌려 두고 대기 요청을 남긴다(1분 안에 그림 레이어를 고르면 그 탭이 보이고 패널이
 * 요청을 꺼낸다). 막히는 그림이면 "unsupported"로 답하고 대기 요청을 지운다.
 */
import { isEffectivelyHidden, type LayerGroup } from "../studio-layers";

import type { El } from "../studio-element-model";
import type { StudioInspectorLayout } from "../studio-inspector-layout";

// 아래 문구 키(studio.aiQueue.*)의 사전은 요청을 보내는 바로가기 청크가 등록한다. 이 모듈은 인스펙터 청크에도 실리므로
// 사전을 직접 불러오지 않는다(이벤트가 오기 전에 이미 등록돼 있고, 없더라도 t(key, ko)가 한국어로 돌아간다).

export type StudioImageFillTool = "line-cleanup" | "auto-color" | "reference-palette";
export type StudioImageFillToolOpenOutcome = "opened" | "opening" | "no-image" | "unsupported" | "unhandled";

export const STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT = "studio-image-fill-tool-open";
export const STUDIO_IMAGE_FILL_TOOL_REQUEST_TTL_MS = 60_000;

/** 창 이벤트의 detail. 듣는 곳이 outcome과(거절이면) 화면 언어로 옮긴 사유를 채운다. */
export interface StudioImageFillToolOpenDetail {
  readonly tool: StudioImageFillTool;
  outcome?: StudioImageFillToolOpenOutcome;
  reason?: string;
}

const TOOLS: ReadonlySet<unknown> = new Set<StudioImageFillTool>(["line-cleanup", "auto-color", "reference-palette"]);

export function isStudioImageFillToolOpenDetail(value: unknown): value is StudioImageFillToolOpenDetail {
  return typeof value === "object" && value !== null && "tool" in value && TOOLS.has(value.tool);
}

export interface StudioImageFillToolPendingRequest {
  readonly tool: StudioImageFillTool;
  readonly at: number;
}

let pending: StudioImageFillToolPendingRequest | null = null;
const listeners = new Set<() => void>();

function setPending(next: StudioImageFillToolPendingRequest | null): void {
  pending = next;
  if (next) registerStudioImageToolRequest(next);
  for (const listener of listeners) listener();
  if (!next) return;
  // 아무도 꺼내지 않은 요청(그림을 고르지 않음·듣는 곳 없음)은 60초가 지나면 지운다.
  const timer = setTimeout(() => {
    if (pending === next) setPending(null);
  }, Math.max(0, next.at + STUDIO_IMAGE_FILL_TOOL_REQUEST_TTL_MS - Date.now()));
  (timer as { unref?: () => void }).unref?.();
}

export function subscribeStudioImageFillToolRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getStudioImageFillToolRequestSnapshot(): StudioImageFillToolPendingRequest | null {
  return pending;
}

/** 그 도구의 대기 요청을 꺼낸다(한 번만). 다른 도구의 요청은 남긴다. 60초가 지났으면 버리고 false. */
export function takeStudioImageFillToolRequest(tool: StudioImageFillTool, now = Date.now()): boolean {
  const current = pending;
  if (!current || current.tool !== tool) return false;
  setPending(null);
  return now - current.at <= STUDIO_IMAGE_FILL_TOOL_REQUEST_TTL_MS;
}

/** 도구를 열어 달라고 요청한다. 대기 요청을 적고 인스펙터가 판단한 결과를 돌려준다. */
export function requestStudioImageFillToolOpen(
  tool: StudioImageFillTool,
  now = Date.now(),
  options: { readonly wakeInspector?: boolean } = {},
): { readonly outcome: StudioImageFillToolOpenOutcome; readonly reason?: string } {
  setPending({ tool, at: now });
  if (typeof window === "undefined") return { outcome: "unhandled" };
  const detail: StudioImageFillToolOpenDetail = { tool };
  window.dispatchEvent(new CustomEvent<StudioImageFillToolOpenDetail>(STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, { detail }));
  let outcome = detail.outcome ?? "unhandled";
  if (options.wakeInspector !== false && outcome === "opened") wakeStudioImageToolInspector({ primary: "properties", image: tool === "reference-palette" ? "quick" : "fill" });
  else if (options.wakeInspector !== false && outcome !== "unsupported" && wakeStudioImageToolInspector() && outcome === "unhandled") outcome = "opening";
  if (outcome === "unsupported") setPending(null);
  return detail.reason ? { outcome, reason: detail.reason } : { outcome };
}

/** 열 수 없는 사유. 문구 키는 `studio.aiQueue.fillTool.target.<code>`다. */
export type StudioImageFillToolTargetCode = "masterEdit" | "hidden" | "reviewLocked" | "collabLocked" | "unreadable" | "teamAsset";

export interface StudioImageFillToolOpenInput {
  readonly tool: StudioImageFillTool;
  readonly selected: El | null;
  readonly masterEditMode: boolean;
  readonly groups: readonly LayerGroup[];
  readonly reviewLocked: boolean;
  readonly collaborationLocked: boolean;
  /** 검증된 읽기 원본이 있는지(없으면 자동 채색 힌트 패널이 그려지지 않는다). */
  readonly readable: boolean;
  /** 팀 소재 원본이면 인스펙터가 알린 사유(있으면 선화 정리 패널이 그려지지 않는다). */
  readonly workAssetReason: string | null;
  /** 그리기 도구가 켜져 이미지 탭이 숨은 상태인지. */
  readonly drawing: boolean;
  /** 데스크톱 작업 패널이 펼쳐져 있는지. */
  readonly panelOpen: boolean;
  readonly layout: StudioInspectorLayout;
}

export interface StudioImageFillToolOpenDecision {
  readonly outcome: Exclude<StudioImageFillToolOpenOutcome, "unhandled" | "opening">;
  readonly code?: StudioImageFillToolTargetCode;
  readonly effects: {
    readonly layout?: StudioInspectorLayout;
    readonly selectTool?: boolean;
    readonly openRightPanel?: boolean;
  };
}

function targetCode(input: StudioImageFillToolOpenInput, selected: El): StudioImageFillToolTargetCode | null {
  if (input.masterEditMode) return "masterEdit";
  if (isEffectivelyHidden(selected, [...input.groups])) return "hidden";
  if (input.reviewLocked) return "reviewLocked";
  if (input.collaborationLocked) return "collabLocked";
  if (input.tool !== "line-cleanup" && !input.readable) return "unreadable";
  if (input.tool !== "auto-color" && input.workAssetReason) return "teamAsset";
  return null;
}

/**
 * 열기 요청 판단. 그림이 아니면 no-image(탭은 채우기·선화로 돌려 둔다), 패널이 그려지지 않거나 쓸 수 없는 그림이면
 * unsupported(사유), 그 밖에는 opened와 채우기·선화 탭으로 가는 효과(그리기 도구 해제, 접힌 패널 펼치기).
 */
export function resolveStudioImageFillToolOpenRequest(input: StudioImageFillToolOpenInput): StudioImageFillToolOpenDecision {
  const { selected } = input;
  const layout: StudioInspectorLayout = { ...input.layout, primary: "properties", image: input.tool === "reference-palette" ? "quick" : "fill" };
  const openRightPanel = input.panelOpen ? {} : { openRightPanel: true };
  if (!selected || selected.type !== "image") return { outcome: "no-image", effects: { layout, ...openRightPanel } };
  const code = targetCode(input, selected);
  if (code) return { outcome: "unsupported", code, effects: {} };
  return { outcome: "opened", effects: { layout, ...(input.drawing ? { selectTool: true } : {}), ...openRightPanel } };
}

/** 사유 문구(키, 한국어 기본 문구). 화면은 t(키, 기본 문구)로 부른다. */
export const STUDIO_IMAGE_FILL_TOOL_TARGET_COPY: Readonly<Record<StudioImageFillToolTargetCode, readonly [key: string, ko: string]>> = {
  masterEdit: ["studio.aiQueue.fillTool.target.masterEdit", "마스터 편집 중이에요. 마스터 편집을 끝낸 뒤 다시 눌러 주세요."],
  hidden: ["studio.aiQueue.fillTool.target.hidden", "숨긴 레이어예요. 보이게 한 뒤 다시 눌러 주세요."],
  reviewLocked: ["studio.aiQueue.fillTool.target.reviewLocked", "검토 잠금이 걸려 있어요. 검토 잠금을 푼 뒤 다시 눌러 주세요."],
  collabLocked: ["studio.aiQueue.fillTool.target.collabLocked", "공동 작업 잠금 중이에요. 잠금이 풀린 뒤 다시 눌러 주세요."],
  unreadable: ["studio.aiQueue.fillTool.target.unreadable", "그림 데이터를 아직 읽을 수 없어요. 잠시 뒤 다시 눌러 주세요."],
  teamAsset: ["studio.aiQueue.fillTool.target.teamAsset", "팀 소재 원본은 직접 고칠 수 없어요. 사본을 만든 뒤 다시 눌러 주세요."],
};

/** 열기 결과 알림(키, 한국어 기본 문구). unsupported는 {reason}을 채운다. */
export function studioImageFillToolRouteNoticeKey(
  tool: StudioImageFillTool,
  outcome: StudioImageFillToolOpenOutcome,
): readonly [key: string, ko: string] {
  switch (outcome) {
    case "opening": return STUDIO_INSPECTOR_IMAGE_TOOL_OPENING_COPY;
    case "opened":
      if (tool === "reference-palette") return ["studio.aiQueue.fillTool.opened.referencePalette", "선택한 그림 레이어의 참조 색상 채색을 열었어요."];
      return tool === "line-cleanup"
        ? ["studio.aiQueue.fillTool.opened.lineCleanup", "선택한 그림 레이어의 선화 정리를 열었어요."]
        : ["studio.aiQueue.fillTool.opened.autoColor", "선택한 그림 레이어의 자동 채색 힌트를 열었어요."];
    case "no-image":
      return ["studio.aiQueue.fillTool.noImage", "캔버스에서 그림 레이어를 먼저 골라 주세요. 1분 안에 고르면 바로 열려요."];
    case "unsupported":
      return ["studio.aiQueue.fillTool.unsupported", "이 그림에서는 쓸 수 없어요: {reason}"];
    case "unhandled":
      return ["studio.aiQueue.fillTool.unhandled", "작업 패널(속성)을 열고 그림 레이어를 골라 주세요."];
  }
}
