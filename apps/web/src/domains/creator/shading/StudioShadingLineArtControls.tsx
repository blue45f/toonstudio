/**
 * 자동 명암 "형태 읽기" 아래의 "선화 참조" 줄(REA 10회차).
 *
 * 고른 선화 이름·[바꾸기](겹치는 그림 레이어 목록)·[끄기], 참조가 없을 때의 안내, 읽는 중(role=status)·실패(role=alert),
 * "부위 나누기 세기" 슬라이더와 "선 벽 보기" 토글, 평면 모드 안내를 그린다. 상태와 동작은 useStudioShadingLineArt가 맡는다.
 * 쓸 수 없는 후보(기울임·마스크·클리핑·읽을 수 없는 원본)는 목록에 이유와 함께 보이지만 고를 수 없다. 대상이 기울었거나 대상
 * 픽셀을 읽지 못하면 그 이유를 알린다(막지 않음). 선화 레이어의 필터·효과는 반영하지 않는다고 밝힌다.
 */
import { ScanLine } from "lucide-react";
import { useId } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import type { StudioShadingDepthControlsProps } from "./StudioShadingDepthControls";
import type { StudioShadingLineArtCandidate } from "./studio-shading-lineart-reference";
import type { StudioShadingLineArtState } from "./useStudioShadingLineArt";
import type { ReactElement, RefObject } from "react";

import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import "./studio-shading-lineart-i18n";

export interface StudioShadingLineArtControlsProps {
  readonly state: StudioShadingLineArtState;
  readonly mode: StudioShadingDepthControlsProps["mode"];
  readonly disabled?: boolean;
  /** 열기 요청(확장 도구 카드)이 초점을 옮길 줄. */
  readonly groupRef?: RefObject<HTMLDivElement | null>;
}

const CHIP =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-45";

function chip(active: boolean): string {
  return cn(CHIP, STUDIO_FOCUS_RING, active ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg");
}

export function StudioShadingLineArtControls({ state, mode, disabled = false, groupRef }: StudioShadingLineArtControlsProps): ReactElement {
  const t = useT();
  const selectId = useId();
  const label = t("studio.shadingLineArt.label", "선화 참조");
  const roles = (candidate: StudioShadingLineArtCandidate) =>
    [
      candidate.above ? t("studio.shadingLineArt.role.above", "위") : t("studio.shadingLineArt.role.below", "아래"),
      candidate.reference ? t("studio.shadingLineArt.role.reference", "참조") : null,
      candidate.lineartRole ? t("studio.shadingLineArt.role.lineart", "선화 역할") : null,
      candidate.unavailable === "skewed" ? t("studio.shadingLineArt.unavailable.skewed", "기울임 — 쓸 수 없음") : null,
      candidate.unavailable === "masked" ? t("studio.shadingLineArt.unavailable.masked", "레이어 마스크 켜짐 — 쓸 수 없음") : null,
      candidate.unavailable === "clipped" ? t("studio.shadingLineArt.unavailable.clipped", "아래로 클리핑 — 쓸 수 없음") : null,
      candidate.unavailable === "unreadable" ? t("studio.shadingLineArt.unavailable.unreadable", "팀 소재·3D 원본 — 읽을 수 없음") : null,
    ].filter(Boolean).join(" · ");
  const failure = state.failure;
  const failureText = !failure
    ? null
    : failure.code === "notLineArt"
      ? t("studio.shadingLineArt.error.notLineArt", { percent: failure.percent }, "고른 레이어가 선화가 아닌 것 같아요(칠한 곳의 {percent}%가 선으로 읽혀요). 선화 레이어를 골라 주세요.")
      : failure.code === "noOverlap"
        ? t("studio.shadingLineArt.error.noOverlap", "고른 레이어가 이 그림과 겹치지 않아요. 겹치는 선화를 골라 주세요.")
        : t("studio.shadingLineArt.error.read", "선화를 읽지 못했어요. 다시 골라 주세요.");
  const strengthText = t("studio.shadingLineArt.strengthValue", { percent: state.partStrength }, "부위 나누기 {percent}%");

  return (
    <div ref={groupRef} tabIndex={-1} role="group" aria-label={label} data-studio-shading-lineart="true" className="flex flex-col gap-1.5 rounded-xl border border-line/75 bg-card/70 p-2.5 text-[0.72rem] leading-relaxed text-fg-2">
      <span className="inline-flex items-center gap-1.5 font-semibold text-fg-2">
        <ScanLine size={13} aria-hidden />
        {label}
      </span>
      {mode === "flat" ? (
        <p className="text-fg-3">{t("studio.shadingLineArt.flatNote", "평면에서는 선화를 쓰지 않아요.")}</p>
      ) : (
        <>
          {state.targetBlock === "skewed" ? (
            <p role="status">{t("studio.shadingLineArt.targetSkewed", "기울인 그림에는 선화를 맞춰 읽을 수 없어요. 기울임을 풀면 쓸 수 있어요.")}</p>
          ) : state.selectedName ? (
            <>
              <p className="font-semibold text-fg">{t("studio.shadingLineArt.selected", { name: state.selectedName }, "선화: {name}")}</p>
              <p className="text-fg-3">{t("studio.shadingLineArt.rawNote", "선화 레이어의 필터·효과는 빼고 원래 선으로 읽어요.")}</p>
            </>
          ) : (
            <p>{t("studio.shadingLineArt.hint", "선화 레이어를 '참조'로 두면 선으로 나뉜 부위를 따로 둥글게 읽어요.")}</p>
          )}
          {state.candidates.length > 0 ? (
            <div className="grid grid-cols-[1fr_auto] items-center gap-1.5">
              <label htmlFor={selectId} className="sr-only">
                {state.selectedName ? t("studio.shadingLineArt.change", "바꾸기") : t("studio.shadingLineArt.pick", "겹치는 레이어에서 고르기")}
              </label>
              <select
                id={selectId}
                value={state.selectedId ?? ""}
                disabled={disabled}
                onChange={(event) => state.select(event.target.value || null)}
                className={cn("min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-2 text-xs text-fg", STUDIO_FOCUS_RING)}
              >
                <option value="">{t("studio.shadingLineArt.none", "선화 없음")}</option>
                {state.candidates.map((candidate) => (
                  <option key={candidate.id} value={candidate.id} disabled={candidate.unavailable !== null}>{`${candidate.name} (${roles(candidate)})`}</option>
                ))}
              </select>
              <button
                type="button"
                disabled={disabled || (!state.selectedId && !state.disabled)}
                aria-pressed={state.disabled}
                onClick={() => (state.disabled ? state.restoreDefault() : state.select(null))}
                className={chip(state.disabled)}
              >
                {t("studio.shadingLineArt.off", "끄기")}
              </button>
            </div>
          ) : null}
          {state.gone ? <p role="status" className="text-fg">{t("studio.shadingLineArt.error.gone", "참조한 선화가 사라져 선화 없이 계산해요.")}</p> : null}
          {state.phase === "loading" ? <p role="status" className="font-semibold text-fg">{t("studio.shadingLineArt.loading", "선화를 읽는 중…")}</p> : null}
          {state.phase === "unavailable" ? <p role="status" className="text-fg">{t("studio.shadingLineArt.unavailableTarget", "그림 픽셀을 읽지 못해 선화 없이 계산해요. 그림 레이어를 다시 선택해 보세요.")}</p> : null}
          {state.phase === "ready" ? <p role="status" className="text-fg">{t("studio.shadingLineArt.ready", { count: state.partCount }, "선화로 부위 {count}곳을 나눴어요.")}</p> : null}
          {failureText && state.phase === "failed" ? <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-2 py-1.5 text-fg">{failureText}</p> : null}
          {state.phase === "ready" ? (
            <>
              <label className="flex flex-col gap-0.5">
                <span className="flex justify-between tabular-nums">
                  <span>{t("studio.shadingLineArt.strength", "부위 나누기 세기")}</span>
                  <span className="font-semibold text-fg">{state.partStrength}%</span>
                </span>
                <input
                  type="range"
                  aria-label={t("studio.shadingLineArt.strength", "부위 나누기 세기")}
                  aria-valuetext={strengthText}
                  min={0}
                  max={100}
                  step={1}
                  disabled={disabled}
                  value={state.partStrength}
                  onChange={(event) => state.setPartStrength(Number(event.target.value))}
                  className="min-h-11 w-full cursor-pointer accent-accent"
                />
              </label>
              <button type="button" disabled={disabled} aria-pressed={state.showWalls} onClick={() => state.setShowWalls(!state.showWalls)} className={chip(state.showWalls)}>
                {t("studio.shadingLineArt.showWalls", "선 벽 보기")}
              </button>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
