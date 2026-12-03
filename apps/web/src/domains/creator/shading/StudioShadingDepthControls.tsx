/**
 * 자동 명암 패널 맨 위의 "형태 읽기 [평면] [실루엣] [AI 입체]"와 AI 입체 카드(REA 9회차).
 *
 * AI 입체 카드: 설명·모델 크기·[형태 읽기]·"AI 없이 실루엣 입체로 보기", 메모리가 적은 기기의 확인, 진행(role=status)·
 * [취소], 오류(role=alert)·[다시 읽기], 형태 슬라이더 셋(둥글기·입체감·매끄럽게), 한계 문구. 상태와 동작은
 * useStudioShadingDepth가 맡고 이 컴포넌트는 그리기만 한다.
 */
import { Box, Circle, Square, Sparkles, X } from "lucide-react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { STUDIO_SHADING_SHAPE_RANGES, type StudioShadingShape } from "./studio-shading-depth-geometry";
import { STUDIO_SHADING_DEPTH_ERROR_COPY, STUDIO_SHADING_DEPTH_MODEL_MB, type StudioShadingDepthState } from "./useStudioShadingDepth";

import type { ReactElement, Ref } from "react";

import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import "./studio-shading-depth-i18n";

export type StudioShadingGeometryMode = "flat" | "silhouette" | "ai";

export interface StudioShadingDepthControlsProps {
  readonly mode: StudioShadingGeometryMode;
  readonly onModeChange: (mode: StudioShadingGeometryMode) => void;
  readonly depth: StudioShadingDepthState;
  readonly shape: StudioShadingShape;
  readonly onShapeChange: (patch: Partial<StudioShadingShape>) => void;
  readonly disabled?: boolean;
  /** 열기 요청으로 왔을 때 초점을 둘 "형태 읽기" 묶음. */
  readonly groupRef?: Ref<HTMLDivElement>;
}

const CHIP =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-45";

function chip(active: boolean): string {
  return cn(CHIP, STUDIO_FOCUS_RING, active ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg");
}

export function StudioShadingDepthControls({
  mode,
  onModeChange,
  depth,
  shape,
  onShapeChange,
  disabled = false,
  groupRef,
}: StudioShadingDepthControlsProps): ReactElement {
  const t = useT();
  const busy = depth.phase === "download" || depth.phase === "session" || depth.phase === "infer";
  const modes = [
    { id: "flat" as const, icon: Square, label: t("studio.shadingDepth.geometry.flat", "평면") },
    { id: "silhouette" as const, icon: Circle, label: t("studio.shadingDepth.geometry.silhouette", "실루엣") },
    { id: "ai" as const, icon: Box, label: t("studio.shadingDepth.geometry.ai", "AI 입체") },
  ];
  const sliders = [
    { key: "roundness" as const, label: t("studio.shadingDepth.shape.roundness", "둥글기"), scale: 100 },
    { key: "relief" as const, label: t("studio.shadingDepth.shape.relief", "입체감"), scale: 100 },
    { key: "smoothing" as const, label: t("studio.shadingDepth.shape.smooth", "매끄럽게"), scale: 25 },
  ];
  const stageText =
    depth.phase === "download"
      ? t("studio.shadingDepth.ai.stage.download", { percent: Math.round((depth.fraction ?? 0) * 100) }, "모델을 내려받는 중… {percent}%")
      : depth.phase === "session"
        ? t("studio.shadingDepth.ai.stage.session", "AI를 준비하는 중…")
        : t("studio.shadingDepth.ai.stage.infer", "그림의 형태를 읽는 중… (보통 5~20초)");
  const failureCopy = depth.failure
    ? depth.failure.code === "modelLoad" && depth.failure.status !== undefined
      ? STUDIO_SHADING_DEPTH_ERROR_COPY.modelLoadStatus
      : STUDIO_SHADING_DEPTH_ERROR_COPY[depth.failure.code]
    : null;
  const readLabel = depth.depthReady || depth.stale || depth.phase === "failed"
    ? t("studio.shadingDepth.ai.rerun", "다시 읽기")
    : t("studio.shadingDepth.ai.run", "형태 읽기");

  return (
    <div className="flex flex-col gap-2" data-studio-shading-depth-controls="true">
      <div ref={groupRef} tabIndex={-1} role="group" aria-label={t("studio.shadingDepth.geometry.label", "형태 읽기")} className={cn("flex flex-col gap-1.5 rounded-lg", STUDIO_FOCUS_RING)}>
        <span className="text-[0.72rem] font-semibold text-fg-2">{t("studio.shadingDepth.geometry.label", "형태 읽기")}</span>
        <div className="grid grid-cols-3 gap-1.5">
          {modes.map(({ id, icon: Icon, label }) => (
            <button key={id} type="button" disabled={disabled} aria-pressed={mode === id} onClick={() => onModeChange(id)} className={chip(mode === id)}>
              <Icon size={13} aria-hidden />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {mode === "ai" ? (
        <div className="flex flex-col gap-2 rounded-xl border border-line/75 bg-card/70 p-2.5 text-[0.72rem] leading-relaxed text-fg-2">
          <p>
            {t("studio.shadingDepth.geometry.aiHint", "기기 안 AI가 부위의 앞뒤와 둥근 정도를 읽어요. 그림은 기기를 떠나지 않아요.")}{" "}
            {t("studio.shadingDepth.ai.download", { mb: STUDIO_SHADING_DEPTH_MODEL_MB }, "처음 한 번 모델 약 {mb}MB를 내려받아요.")}
          </p>

          {depth.phase === "confirm" ? (
            <div className="flex flex-col gap-1.5 rounded-lg border border-warn/40 bg-warn/10 p-2">
              <p>{t("studio.shadingDepth.ai.constrained", "이 기기에서는 메모리를 1GB 가까이 쓸 수 있어 느리거나 탭이 다시 열릴 수 있어요. 계속할까요?")}</p>
              <div className="grid grid-cols-2 gap-1.5">
                <button type="button" onClick={depth.confirm} className={chip(true)}>{t("studio.shadingDepth.ai.continue", "계속")}</button>
                <button type="button" onClick={depth.cancel} className={chip(false)}>{t("studio.shadingDepth.ai.cancel", "취소")}</button>
              </div>
            </div>
          ) : busy ? (
            <div className="flex flex-col gap-1.5">
              <p role="status" aria-live="polite" className="font-semibold text-fg">{stageText}</p>
              <div className="h-1.5 overflow-hidden rounded-full bg-raised" aria-hidden="true">
                <div
                  className={cn("h-full rounded-full bg-accent", depth.phase === "download" ? "" : "w-1/3 opacity-75 transition-opacity")}
                  style={depth.phase === "download" ? { width: `${Math.round((depth.fraction ?? 0) * 100)}%` } : undefined}
                />
              </div>
              <button type="button" onClick={depth.cancel} className={chip(false)}>
                <X size={13} aria-hidden />
                <span>{t("studio.shadingDepth.ai.cancel", "취소")}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-1.5">
              <button type="button" disabled={disabled} onClick={depth.start} className={cn(chip(false), "border-accent bg-accent text-on-accent hover:bg-accent-2 hover:text-on-accent")}>
                <Sparkles size={13} aria-hidden />
                <span>{readLabel}</span>
              </button>
              <button type="button" disabled={disabled} aria-pressed={depth.noAi} onClick={depth.showWithoutAi} className={chip(depth.noAi)}>
                {t("studio.shadingDepth.ai.noAi", "AI 없이 실루엣 입체로 보기")}
              </button>
            </div>
          )}

          {failureCopy && depth.phase === "failed" ? (
            <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-2 py-1.5 text-fg">
              {t(failureCopy[0], { status: depth.failure?.status ?? "" }, failureCopy[1])}
            </p>
          ) : null}
          {depth.phase === "ready" && depth.seconds !== null ? (
            <p role="status" className="text-fg">{t("studio.shadingDepth.ai.ready", { seconds: depth.seconds }, "형태를 읽었어요({seconds}초). 광원을 움직이면 바로 바뀌어요.")}</p>
          ) : null}
          {depth.phase === "cancelled" ? <p role="status">{t("studio.shadingDepth.ai.cancelled", "취소했어요.")}</p> : null}
          {depth.stale ? <p role="status" className="text-fg">{t("studio.shadingDepth.status.changed", "형태를 읽은 뒤 그림이 바뀌었어요. 다시 읽어 주세요.")}</p> : null}
          {depth.noAi ? <p role="status">{t("studio.shadingDepth.ai.noAiActive", "AI 없이 실루엣으로 만든 입체를 보고 있어요. 형태 읽기를 누르면 AI가 앞뒤를 읽어요.")}</p> : null}

          <div className="flex flex-col gap-1">
            {sliders.map(({ key, label, scale }) => {
              const range = STUDIO_SHADING_SHAPE_RANGES[key];
              const value = Math.round(shape[key] * scale);
              const shown = key === "smoothing" ? `${shape[key].toFixed(1)}` : `${value}%`;
              return (
                <label key={key} className="flex flex-col gap-0.5">
                  <span className="flex justify-between tabular-nums">
                    <span>{label}</span>
                    <span className="font-semibold text-fg">{shown}</span>
                  </span>
                  <input
                    type="range"
                    aria-label={label}
                    aria-valuetext={`${label} ${shown}`}
                    min={Math.round(range.min * scale)}
                    max={Math.round(range.max * scale)}
                    step={1}
                    disabled={disabled}
                    value={value}
                    onChange={(event) => onShapeChange({ [key]: Number(event.target.value) / scale })}
                    className="min-h-11 w-full cursor-pointer accent-accent"
                  />
                </label>
              );
            })}
          </div>

          <p className="text-[0.68rem] text-fg-3">
            {t("studio.shadingDepth.ai.limits", "AI 입체는 앞뒤와 둥근 정도를 짐작할 뿐이라 눈·머리카락 같은 세부는 틀릴 수 있어요. 결과는 새 레이어라 지우개로 고칠 수 있어요. 이미 칠한 그림자는 지우지 않아요. 밑색만 칠한 레이어에서 가장 잘 맞아요.")}{" "}
            {t("studio.shadingDepth.ai.lineartTip", "선화가 다른 그림 레이어에 있으면 아래 '선화 참조'에서 골라 주세요. 합칠 필요는 없어요. 펜으로 그린 벡터 선은 아직 쓸 수 없어요.")}
          </p>
        </div>
      ) : null}
    </div>
  );
}
