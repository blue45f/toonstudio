import { useState } from "react";

import { readStorySceneCues } from "../scene-3d/story-scene-cues";
import { useStudioOnDemandModule } from "../workspace/useStudioOnDemandModule";
import type { Bg3dShelfStageId } from "./StudioBg3dAssetShelf";
import type { StudioBg3dEditorModalHost } from "./StudioBg3dEditorModal";
import type { StudioBg3dDetailTab } from "./studio-bg3d-assistant-host";

const loadTools = () => import("./studio-bg3d-precision-tools");

interface Mode {
  readonly open: boolean;
  readonly target: string;
  readonly stage: Bg3dShelfStageId;
  readonly active: boolean;
  readonly fullTabs: boolean;
  readonly details: number;
  readonly request: { readonly direct?: boolean; readonly tab?: StudioBg3dDetailTab } | null;
}

function requestedStage(h: StudioBg3dEditorModalHost) {
  if (readStorySceneCues()) return "shot";
  if (typeof h.initialUnifiedStage === "string" && h.initialUnifiedStage.trim()) return h.initialUnifiedStage.trim();
  if (typeof window === "undefined") return;
  try { return new URLSearchParams(window.location.search).get("stage")?.trim(); }
  catch { return undefined; }
}

function initialMode(h: StudioBg3dEditorModalHost, target: string): Mode {
  const requested = requestedStage(h);
  const stage = requested === "live-ink" ? "ink" : requested;
  const direct = stage === "build" || stage === "pose" || stage === "shot" || stage === "ink";
  return {
    open: h.open, target, stage: direct ? stage : "build", active: false, fullTabs: false, details: 0,
    request: h.open && (direct || h.defaultExperienceMode === "pro") ? { direct: true } : null,
  };
}

/** 모듈은 재사용하되 화면 전환과 상세 탭 요청은 그 요청을 받은 컷에만 적용한다. */
export function useStudioBg3dPrecisionTools(h: StudioBg3dEditorModalHost, target: string, locked: boolean) {
  "use no memo"; // 편집기는 열림 상태가 달라져도 같은 호스트를 넘긴다.
  const [mode, setMode] = useState(() => initialMode(h, target));
  const current = mode.target === target && mode.open === h.open;
  const waiting = current && h.open && mode.request !== null;
  const { module, failed, retry: reload } = useStudioOnDemandModule(loadTools, waiting);
  if (!current) {
    setMode(!mode.open && h.open ? initialMode(h, target)
      : { ...mode, target, open: h.open, fullTabs: false, request: null });
  } else if (waiting && module && !locked) {
    const tab = mode.request?.tab;
    setMode({
      ...mode, request: null, active: true, fullTabs: Boolean(tab),
      stage: tab ? ({ models: "pose", view: "shot", lt: "ink", templates: "build" } as const)[tab] : mode.stage,
      details: mode.details + (tab ? 1 : 0),
    });
  }
  const retry = () => {
    // 링크로 직접 열다 실패하면 도우미를 제공한다. 다시 받는 동안 그 안에서 입력한 값도 남긴다.
    setMode(previous => previous.request?.direct ? { ...previous, request: {} } : previous);
    reload();
  };
  const request = (tab?: StudioBg3dDetailTab) => {
    if (!h.open || locked || h.framingPreviews?.isCaptureOwner?.() || h.outputPreview?.isCaptureOwner?.()) return;
    if (waiting && failed) reload();
    setMode(previous => !previous.open || previous.target !== target || (!tab && (previous.request || previous.active))
      ? previous : { ...previous, request: tab ? { tab } : {} });
  };
  return {
    tools: mode.active ? module : null,
    waiting, failed, retry,
    direct: waiting && mode.request?.direct && !failed,
    openDetails: request,
    openProfessional: () => request(),
    openSimple: () => setMode(previous => ({ ...previous, active: false, fullTabs: false, request: null })),
    activeUnifiedStage: mode.stage,
    setActiveUnifiedStage: (stage: Bg3dShelfStageId) => setMode(previous =>
      previous.target === target && previous.active && previous.stage !== stage ? { ...previous, stage } : previous),
    initialInspectorRequested: mode.fullTabs,
    detailRequest: mode.details,
  };
}
