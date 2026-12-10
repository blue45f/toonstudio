import { Clapperboard, FileText, Palette, PenTool, Sun, type LucideIcon } from "lucide-react";
import { useState } from "react";

import { requestStudioShadingAssistOpen, studioShadingAssistRouteNoticeKey } from "../shading/studio-shading-assist-open-request";

import { requestStudioFreeLayerEdit, studioFreeLayerEditRouteNoticeKey } from "./studio-free-image-layer-edit-request";
import { requestStudioAiDrawingLayerOpen } from "./drawing-layer/studio-ai-drawing-layer-open";
import type { StudioAiDrawingLayerMode } from "./drawing-layer/studio-ai-drawing-layer-types";
import { requestStudioImageFillToolOpen, studioImageFillToolRouteNoticeKey, type StudioImageFillTool } from "./studio-image-fill-tools-open-request";

import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import "./studio-ai-queue-route-i18n";
import "./studio-production-workflow-i18n";
import "./drawing-layer/studio-ai-drawing-layer-launcher-i18n";
import "./studio-free-image-relight-i18n";
import "./studio-free-image-layer-edit-i18n";
import "../shading/studio-shading-depth-i18n";

type ProductionStep = "planning" | "storyboard" | "lineart" | "color" | "effects";

const STEPS: ReadonlyArray<{ id: ProductionStep; icon: LucideIcon; label: string; hint: string }> = [
  { id: "planning", icon: FileText, label: "기획", hint: "이야기와 대사를 정리해요." },
  { id: "storyboard", icon: Clapperboard, label: "콘티", hint: "컷 구성과 인물의 포즈를 잡아요." },
  { id: "lineart", icon: PenTool, label: "선화", hint: "선택한 그림의 선을 정리해요." },
  { id: "color", icon: Palette, label: "채색", hint: "직접 색을 찍거나 참조 그림의 색을 사용해요." },
  { id: "effects", icon: Sun, label: "효과", hint: "명암과 광원을 조절하고 원본을 보존해요." },
];

const ACTION = "flex min-h-11 min-w-0 items-center justify-center rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg [word-break:keep-all] hover:border-accent/50 hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

export interface StudioProductionWorkflowPanelProps {
  readonly planningDisabled: boolean;
  readonly hasSelectedImage: boolean;
  readonly onOpenScenario: () => void;
  readonly onOpenComposition: () => void;
  readonly onOpenPose: () => void;
  readonly onOpenLayerEdit: () => void;
  readonly onOpenShadingDepth: () => void;
  readonly onOpenImageInspector: (section: "quick" | "fill") => void;
  readonly onLeavePopover: () => void;
  readonly onAnnounce: (message: string) => void;
}

/** 현재 원고의 기존 도구를 연결한다. 단계 선택만으로 생성하거나 원고를 변경하지 않는다. */
export function StudioProductionWorkflowPanel({
  planningDisabled, hasSelectedImage, onOpenScenario, onOpenComposition, onOpenPose,
  onOpenLayerEdit, onOpenShadingDepth, onOpenImageInspector, onLeavePopover, onAnnounce,
}: StudioProductionWorkflowPanelProps) {
  const t = useT();
  const [step, setStep] = useState<ProductionStep>("planning");
  const [notice, setNotice] = useState<string | null>(null);
  const announce = (message: string) => { setNotice(message); onAnnounce(message); };
  const current = STEPS.find((item) => item.id === step) ?? STEPS[0];
  const selectImageNotice = () => announce(t("studio.productionWorkflow.selectImage", "캔버스에서 그림 레이어를 먼저 골라 주세요. 고른 뒤 이 도구를 다시 눌러 주세요."));
  const openFill = (tool: StudioImageFillTool) => {
    if (!hasSelectedImage) return selectImageNotice();
    const routed = requestStudioImageFillToolOpen(tool, Date.now(), { wakeInspector: false });
    const outcome = routed.outcome;
    const [key, fallback] = studioImageFillToolRouteNoticeKey(tool, outcome);
    if (outcome !== "unsupported" && outcome !== "no-image") {
      onOpenImageInspector(tool === "reference-palette" ? "quick" : "fill");
      onLeavePopover();
    }
    announce(outcome === "no-image"
      ? t("studio.productionWorkflow.selectImage", "캔버스에서 그림 레이어를 먼저 골라 주세요. 고른 뒤 이 도구를 다시 눌러 주세요.")
      : outcome === "unhandled"
      ? t("studio.productionWorkflow.openingInspector", "그림 도구 패널을 여는 중이에요.")
      : t(key, { reason: routed.reason ?? "" }, fallback));
  };
  const openRelighting = () => {
    if (!hasSelectedImage) return selectImageNotice();
    const routed = requestStudioFreeLayerEdit("relight", Date.now(), { wakeInspector: false });
    const outcome = routed.outcome;
    const [key, fallback] = studioFreeLayerEditRouteNoticeKey(outcome);
    if (outcome !== "unsupported" && outcome !== "no-image") {
      onOpenImageInspector("quick");
      onLeavePopover();
    }
    announce(outcome === "no-image"
      ? t("studio.productionWorkflow.selectImage", "캔버스에서 그림 레이어를 먼저 골라 주세요. 고른 뒤 이 도구를 다시 눌러 주세요.")
      : outcome === "unhandled"
      ? t("studio.productionWorkflow.openingInspector", "그림 도구 패널을 여는 중이에요.")
      : t(key, { reason: routed.reason ?? "" }, fallback));
  };
  const openDrawingLayer = (mode: StudioAiDrawingLayerMode) => {
    const opening = requestStudioAiDrawingLayerOpen(mode);
    onLeavePopover();
    onAnnounce(opening
      ? t("studio.aiDrawingLayer.opening", "입력 범위를 선택할 AI 선화·그림자 도구를 열고 있어요.")
      : t("studio.aiDrawingLayer.routeUnavailable", "속성 패널에서 AI 선화·그림자를 열어 주세요."));
  };
  const openNormalLighting = () => {
    if (!hasSelectedImage) return selectImageNotice();
    const routed = requestStudioShadingAssistOpen("normal-map", Date.now(), { wakeInspector: false });
    const outcome = routed.outcome;
    const [key, fallback] = studioShadingAssistRouteNoticeKey(outcome);
    if (outcome !== "unsupported" && outcome !== "no-image") {
      onOpenImageInspector("quick");
      onLeavePopover();
    }
    announce(outcome === "no-image"
      ? t("studio.productionWorkflow.selectImage", "캔버스에서 그림 레이어를 먼저 골라 주세요. 고른 뒤 이 도구를 다시 눌러 주세요.")
      : outcome === "unhandled"
      ? t("studio.productionWorkflow.openingInspector", "그림 도구 패널을 여는 중이에요.")
      : outcome === "opened"
        ? t("studio.productionWorkflow.lightingOpened", "선택한 그림의 광원·노멀맵 편집을 열었어요.")
        : t(key, { reason: routed.reason ?? "" }, fallback));
  };

  return (
    <section className="min-w-0 rounded-xl border border-line bg-card/55 p-2.5" aria-label={t("studio.productionWorkflow.title", "제작 단계")} data-studio-production-workflow="true">
      <nav aria-label={t("studio.productionWorkflow.navigation", "작업할 제작 단계 선택")}>
        <ol className="m-0 grid list-none grid-cols-5 gap-1 p-0">
          {STEPS.map(({ id, icon: Icon, label }, index) => (
            <li key={id} className="min-w-0">
              <button
                type="button"
                aria-pressed={step === id}
                onClick={() => { setStep(id); setNotice(null); }}
                className={cn("flex min-h-16 w-full min-w-11 flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2 text-xs font-semibold [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent", step === id ? "border-accent bg-accent-soft text-fg" : "border-transparent text-fg-2 hover:bg-raised")}
              >
                <Icon size={18} aria-hidden="true" />
                <span><span aria-hidden="true" className="mr-1 opacity-70">{index + 1}</span>{t("studio.productionWorkflow.step." + id, label)}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <p className="mb-2 mt-3 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{t("studio.productionWorkflow.hint." + current.id, current.hint)}</p>
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {step === "planning" ? <button type="button" className={ACTION} disabled={planningDisabled} onClick={onOpenScenario}>{t("studio.productionWorkflow.scenario", "스토리·각색 열기")}</button> : null}
        {step === "storyboard" ? <>
          <button type="button" className={ACTION} disabled={planningDisabled} onClick={onOpenComposition}>{t("studio.productionWorkflow.composition", "컷 구성 열기")}</button>
          <button type="button" className={ACTION} disabled={planningDisabled} onClick={onOpenPose}>{t("studio.productionWorkflow.pose", "3D 포즈·카메라 열기")}</button>
        </> : null}
        {step === "lineart" ? <>
          <button type="button" className={ACTION} onClick={() => openFill("line-cleanup")}>{t("studio.productionWorkflow.cleanup", "선화 정리 열기")}</button>
          <button type="button" className={ACTION} onClick={() => openDrawingLayer("lineart")}>{t("studio.aiDrawingLayer.openLineart", "AI 선따기 열기")}</button>
        </> : null}
        {step === "color" ? <>
          <button type="button" className={ACTION} onClick={() => openFill("auto-color")}>{t("studio.productionWorkflow.hints", "색상 힌트로 채우기")}</button>
          <button type="button" className={ACTION} onClick={() => openFill("reference-palette")}>{t("studio.productionWorkflow.palette", "참조 팔레트로 채색")}</button>
        </> : null}
        {step === "effects" ? <>
          <button type="button" className={ACTION} onClick={onOpenShadingDepth} data-studio-ai-shading-depth-launcher="true">{t("studio.productionWorkflow.depth", "입체 명암 만들기")}</button>
          <button type="button" className={ACTION} onClick={openNormalLighting}>{t("studio.productionWorkflow.lighting", "광원·노멀맵 편집")}</button>
          <button type="button" className={ACTION} onClick={openRelighting}>{t("studio.aiRelighting.open", "AI로 조명 보정")}</button>
          <button type="button" className={ACTION} onClick={() => openDrawingLayer("shadow")}>{t("studio.aiDrawingLayer.openShadow", "AI 그림자 열기")}</button>
          <button type="button" className={ACTION} onClick={onOpenLayerEdit} data-studio-ai-layer-edit-launcher="true">{t("studio.productionWorkflow.retouch", "영역 지우기·보완")}</button>
        </> : null}
      </div>
      {notice ? <p role="status" className="mb-0 mt-2 text-xs leading-relaxed text-fg [word-break:keep-all]">{notice}</p> : null}
      {planningDisabled && (step === "planning" || step === "storyboard") ? <p role="status" className="mt-2 text-xs leading-relaxed text-fg-2">{t("studio.productionWorkflow.masterEdit", "마스터 편집을 끝내면 사용할 수 있어요.")}</p> : null}
    </section>
  );
}
