import { useLayoutEffect, useRef } from "react";

import {
  getStudioFreeLayerEditRequestSnapshot, isStudioFreeLayerEditOpenDetail, resolveStudioFreeLayerEditOpenRequest,
  STUDIO_FREE_LAYER_EDIT_OPEN_EVENT, STUDIO_FREE_LAYER_EDIT_REQUEST_TTL_MS, studioFreeLayerEditRouteNoticeKey,
  takeStudioFreeLayerEditRequest,
} from "../ai/studio-free-image-layer-edit-request";
import { STUDIO_FREE_LAYER_EDIT_TARGET_COPY } from "../ai/studio-free-image-layer-edit-target";
import {
  getStudioImageFillToolRequestSnapshot, isStudioImageFillToolOpenDetail, resolveStudioImageFillToolOpenRequest,
  STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, STUDIO_IMAGE_FILL_TOOL_REQUEST_TTL_MS, STUDIO_IMAGE_FILL_TOOL_TARGET_COPY,
  studioImageFillToolRouteNoticeKey, takeStudioImageFillToolRequest,
} from "../ai/studio-image-fill-tools-open-request";
import {
  getStudioShadingAssistRequestSnapshot, isStudioShadingAssistOpenDetail, resolveStudioShadingAssistOpenRequest,
  STUDIO_SHADING_ASSIST_OPEN_EVENT, STUDIO_SHADING_ASSIST_REQUEST_TTL_MS, STUDIO_SHADING_ASSIST_TARGET_COPY,
  studioShadingAssistRouteNoticeKey, takeStudioShadingAssistRequest,
} from "../shading/studio-shading-assist-open-request";

import type { StudioFreeLayerEditOpenDetail } from "../ai/studio-free-image-layer-edit-request";
import type { StudioImageFillToolOpenDetail, StudioImageFillToolOpenInput, StudioImageFillToolOpenOutcome } from "../ai/studio-image-fill-tools-open-request";
import type { StudioShadingAssistOpenDetail } from "../shading/studio-shading-assist-open-request";
import { studioImageToolRequestOrder } from "./studio-inspector-image-tool-channel";

import type { StudioInspectorLayout } from "../studio-inspector-layout";

import { useT } from "@/shared/lib/i18n";

export interface StudioInspectorImageToolRequestOptions extends Omit<StudioImageFillToolOpenInput, "tool"> {
  readonly filterAvailable: boolean;
  readonly setTool: (tool: "select") => void;
  readonly setRightPanelOpen: (open: boolean) => void;
  readonly changeInspectorLayout: (layout: StudioInspectorLayout) => void;
  readonly onAnnounce: (message: string) => void;
}
type Kind = "fill" | "shading" | "edit";
type Detail = { outcome?: StudioImageFillToolOpenOutcome; reason?: string };
type Decision = {
  readonly outcome: "opened" | "no-image" | "unsupported";
  readonly effects: { readonly layout?: StudioInspectorLayout; readonly selectTool?: boolean; readonly openRightPanel?: boolean };
};
type Copy = readonly [string, string];

/** 새로 열린 패널의 초기 문맥 정리보다 현재 검증된 사용자 요청을 우선한다. */
function pendingImageToolRoute(options: StudioInspectorImageToolRequestOptions): StudioInspectorLayout["image"] | null {
  const candidates: Array<{ request: { readonly at: number }; ttl: number; resolve: () => Decision }> = [];
  const fill = getStudioImageFillToolRequestSnapshot();
  if (fill) candidates.push({ request: fill, ttl: STUDIO_IMAGE_FILL_TOOL_REQUEST_TTL_MS, resolve: () => resolveStudioImageFillToolOpenRequest({ ...options, tool: fill.tool }) });
  const shading = getStudioShadingAssistRequestSnapshot();
  if (shading) candidates.push({ request: shading, ttl: STUDIO_SHADING_ASSIST_REQUEST_TTL_MS, resolve: () => resolveStudioShadingAssistOpenRequest(options) });
  const edit = getStudioFreeLayerEditRequestSnapshot();
  if (edit) candidates.push({ request: edit, ttl: STUDIO_FREE_LAYER_EDIT_REQUEST_TTL_MS, resolve: () => resolveStudioFreeLayerEditOpenRequest(options) });
  const next = candidates.sort((left, right) => studioImageToolRequestOrder(right.request) - studioImageToolRequestOrder(left.request) || right.request.at - left.request.at)[0];
  if (!next) return null;
  const age = Date.now() - next.request.at;
  if (age < 0 || age > next.ttl) return null;
  const decision = next.resolve();
  return decision.outcome === "opened" ? decision.effects.layout?.image ?? null : null;
}

/** 자식의 초점·요청 소비 effect보다 먼저 현재 선택·권한·읽기 원본으로 다시 판단한다. */
export function useStudioInspectorImageToolRequests(options: StudioInspectorImageToolRequestOptions): StudioInspectorLayout["image"] | null {
  const t = useT();
  const requestedImageTool = pendingImageToolRoute(options);
  const applied = useRef<{ request: unknown; selectedId: string | undefined; source: string | undefined; outcome: string; reason: string | undefined } | null>(null);
  const announced = useRef<{ request: unknown; outcome: string | undefined; reason: string | undefined } | null>(null);
  useLayoutEffect(() => {
    const discardFill = () => {
      const request = getStudioImageFillToolRequestSnapshot();
      if (request) takeStudioImageFillToolRequest(request.tool);
    };
    const discardOthers = (kind: Kind) => {
      if (kind !== "fill") discardFill();
      if (kind !== "shading") takeStudioShadingAssistRequest();
      if (kind !== "edit") takeStudioFreeLayerEditRequest();
    };
    const apply = (detail: Detail, decision: Decision, request: unknown, copy?: Copy) => {
      detail.outcome = decision.outcome;
      if (copy) detail.reason = t(...copy);
      const selectedId = options.selected?.id;
      const source = options.selected?.type === "image" ? options.selected.src : undefined;
      const previous = applied.current;
      if (request && previous?.request === request && previous.selectedId === selectedId
        && previous.source === source && previous.outcome === decision.outcome && previous.reason === detail.reason) return;
      applied.current = { request, selectedId, source, outcome: decision.outcome, reason: detail.reason };
      if (decision.effects.selectTool) options.setTool("select");
      if (decision.effects.openRightPanel) options.setRightPanelOpen(true);
      const layout = decision.effects.layout;
      if (layout && (layout.primary !== options.layout.primary || layout.image !== options.layout.image)) options.changeInspectorLayout(layout);
    };
    const fill = (detail: StudioImageFillToolOpenDetail) => {
      discardOthers("fill");
      const decision = resolveStudioImageFillToolOpenRequest({ ...options, tool: detail.tool });
      apply(detail, decision, getStudioImageFillToolRequestSnapshot(), decision.code ? STUDIO_IMAGE_FILL_TOOL_TARGET_COPY[decision.code] : undefined);
      if (decision.outcome === "unsupported") takeStudioImageFillToolRequest(detail.tool);
    };
    const shading = (detail: StudioShadingAssistOpenDetail) => {
      discardOthers("shading");
      const decision = resolveStudioShadingAssistOpenRequest(options);
      apply(detail, decision, getStudioShadingAssistRequestSnapshot(), decision.code ? STUDIO_SHADING_ASSIST_TARGET_COPY[decision.code] : undefined);
      if (decision.outcome === "unsupported") takeStudioShadingAssistRequest();
    };
    const edit = (detail: StudioFreeLayerEditOpenDetail) => {
      discardOthers("edit");
      const decision = resolveStudioFreeLayerEditOpenRequest(options);
      apply(detail, decision, getStudioFreeLayerEditRequestSnapshot(), decision.code ? STUDIO_FREE_LAYER_EDIT_TARGET_COPY[decision.code] : undefined);
      if (decision.outcome === "unsupported") takeStudioFreeLayerEditRequest();
    };
    const rememberSynchronous = (request: unknown, detail: Detail) => {
      announced.current = { request, outcome: detail.outcome, reason: detail.reason };
    };
    const onFill = (event: Event) => { const detail: unknown = event instanceof CustomEvent ? event.detail : null; if (isStudioImageFillToolOpenDetail(detail)) { const request = getStudioImageFillToolRequestSnapshot(); fill(detail); rememberSynchronous(request, detail); } };
    const onShading = (event: Event) => { const detail: unknown = event instanceof CustomEvent ? event.detail : null; if (isStudioShadingAssistOpenDetail(detail)) { const request = getStudioShadingAssistRequestSnapshot(); shading(detail); rememberSynchronous(request, detail); } };
    const onEdit = (event: Event) => { const detail: unknown = event instanceof CustomEvent ? event.detail : null; if (isStudioFreeLayerEditOpenDetail(detail)) { const request = getStudioFreeLayerEditRequestSnapshot(); edit(detail); rememberSynchronous(request, detail); } };
    window.addEventListener(STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, onFill);
    window.addEventListener(STUDIO_SHADING_ASSIST_OPEN_EVENT, onShading);
    window.addEventListener(STUDIO_FREE_LAYER_EDIT_OPEN_EVENT, onEdit);

    const waiting: Array<{ request: { readonly at: number }; ttl: number; discard: () => void; run: () => { detail: Detail; copy: Copy } }> = [];
    const pendingFill = getStudioImageFillToolRequestSnapshot();
    if (pendingFill) waiting.push({ request: pendingFill, ttl: STUDIO_IMAGE_FILL_TOOL_REQUEST_TTL_MS, discard: discardFill, run: () => {
      const detail: StudioImageFillToolOpenDetail = { tool: pendingFill.tool }; fill(detail);
      return { detail, copy: studioImageFillToolRouteNoticeKey(detail.tool, detail.outcome ?? "unhandled") };
    } });
    const pendingShading = getStudioShadingAssistRequestSnapshot();
    if (pendingShading) waiting.push({ request: pendingShading, ttl: STUDIO_SHADING_ASSIST_REQUEST_TTL_MS, discard: () => { takeStudioShadingAssistRequest(); }, run: () => {
      const detail: StudioShadingAssistOpenDetail = { geometry: pendingShading.geometry }; shading(detail);
      const copy: Copy = detail.geometry === "normal-map" && detail.outcome === "opened"
        ? ["studio.productionWorkflow.lightingOpened", "선택한 그림의 광원·노멀맵 편집을 열었어요."]
        : studioShadingAssistRouteNoticeKey(detail.outcome ?? "unhandled");
      return { detail, copy };
    } });
    const pendingEdit = getStudioFreeLayerEditRequestSnapshot();
    if (pendingEdit) waiting.push({ request: pendingEdit, ttl: STUDIO_FREE_LAYER_EDIT_REQUEST_TTL_MS, discard: () => { takeStudioFreeLayerEditRequest(); }, run: () => {
      const detail: StudioFreeLayerEditOpenDetail = { mode: pendingEdit.mode }; edit(detail);
      return { detail, copy: studioFreeLayerEditRouteNoticeKey(detail.outcome ?? "unhandled") };
    } });
    const next = waiting.sort((left, right) => studioImageToolRequestOrder(right.request) - studioImageToolRequestOrder(left.request) || right.request.at - left.request.at)[0];
    if (next) {
      if (Date.now() - next.request.at < 0 || Date.now() - next.request.at > next.ttl) waiting.forEach((entry) => entry.discard());
      else {
        const { detail, copy } = next.run();
        const previous = announced.current;
        if (previous?.request !== next.request || previous.outcome !== detail.outcome || previous.reason !== detail.reason) {
          announced.current = { request: next.request, outcome: detail.outcome, reason: detail.reason };
          options.onAnnounce(t(copy[0], { reason: detail.reason ?? "" }, copy[1]));
        }
      }
    }
    return () => {
      window.removeEventListener(STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, onFill);
      window.removeEventListener(STUDIO_SHADING_ASSIST_OPEN_EVENT, onShading);
      window.removeEventListener(STUDIO_FREE_LAYER_EDIT_OPEN_EVENT, onEdit);
    };
  }, [options, t]);
  return requestedImageTool;
}
