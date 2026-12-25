/**
 * 숏폼 플랫폼 화면비 프리셋(`9:16` 릴스·쇼츠·틱톡, `3:4` 네이버 컷츠, `1:1` 피드 카드) 선택 바,
 * 말풍선 안전영역 × 플랫폼 네이티브 UI 가림(`IoB`) 교차 검증·원클릭 리플로우 및
 * 플레이어 스테이지 위 플랫폼 네이티브 UI 가림 영역(Safe-Zone) 가이드 오버레이.
 */

import { RotateCcw, Scan, Smartphone, Wand2 } from "lucide-react";
import type { JSX } from "react";
import { useMemo, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  auditEpisodeBalloonAspectCollisions,
  reflowEpisodeBalloonSafeZonesForAspect,
} from "./motion-balloon-aspect-collision";
import {
  MOTION_ASPECT_RATIO_IDS,
  getMotionAspectRatioPreset,
  type MotionAspectRatioId,
} from "./motion-webtoon-aspect-safezone";
import type { MotionCut, MotionEpisode } from "./motion-webtoon-model";

export interface MotionWebtoonAspectSafeZoneBarProps {
  readonly aspectRatio: MotionAspectRatioId;
  readonly onAspectRatioChange: (next: MotionAspectRatioId) => void;
  readonly showSafeZone: boolean;
  readonly onShowSafeZoneChange: (next: boolean) => void;
  readonly episode?: MotionEpisode;
  readonly onEpisodeChange?: (next: MotionEpisode) => void;
}

export function MotionWebtoonAspectSafeZoneBar(
  props: MotionWebtoonAspectSafeZoneBarProps,
): JSX.Element {
  const {
    aspectRatio,
    onAspectRatioChange,
    showSafeZone,
    onShowSafeZoneChange,
    episode,
    onEpisodeChange,
  } = props;
  const t = useBilingual("motion-webtoon");
  const activePreset = getMotionAspectRatioPreset(aspectRatio);
  const [undoEpisode, setUndoEpisode] = useState<MotionEpisode | null>(null);

  const collisionReport = useMemo(
    () =>
      episode ? auditEpisodeBalloonAspectCollisions(episode, aspectRatio) : null,
    [episode, aspectRatio],
  );

  const handleReflowBalloons = () => {
    if (!episode || !onEpisodeChange) return;
    const outcome = reflowEpisodeBalloonSafeZonesForAspect(episode, aspectRatio);
    if (outcome.reflowedCutCount === 0) return;
    setUndoEpisode(episode);
    onEpisodeChange(outcome.episode);
  };

  const handleUndoReflow = () => {
    if (!undoEpisode || !onEpisodeChange) return;
    onEpisodeChange(undoEpisode);
    setUndoEpisode(null);
  };

  return (
    <div
      data-testid="mw-aspect-safezone-bar"
      className="flex flex-col gap-2 rounded-lg border border-line bg-panel p-2.5 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2">
          <Smartphone size={14} aria-hidden="true" />
          {t("숏폼 화면비·플랫폼 규격", "Short-form aspect & platform spec")}
        </span>
        <span
          data-testid="mw-aspect-active-resolution"
          className="font-mono text-xs font-semibold tabular-nums text-accent"
        >
          {activePreset.videoWidth}×{activePreset.videoHeight}
        </span>
      </div>

      <div
        role="group"
        aria-label={t("화면비 프리셋", "Aspect ratio presets")}
        className="grid grid-cols-3 gap-1.5"
      >
        {MOTION_ASPECT_RATIO_IDS.map((id) => {
          const preset = getMotionAspectRatioPreset(id);
          const active = id === aspectRatio;
          return (
            <button
              key={id}
              type="button"
              data-testid={`mw-aspect-preset-${preset.slug}`}
              aria-pressed={active}
              onClick={() => onAspectRatioChange(id)}
              className={`mw-btn min-h-11! min-w-11 flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 text-center text-xs transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                active ? "border-accent bg-accent-soft font-bold text-accent" : "text-fg-2"
              }`}
            >
              <span className="font-mono text-xs font-bold tabular-nums">{preset.id}</span>
              <span className="text-xs leading-tight">
                {t(preset.shortBadgeKo, preset.shortBadgeEn)}
              </span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        data-testid="mw-safezone-guide-toggle"
        aria-pressed={showSafeZone}
        onClick={() => onShowSafeZoneChange(!showSafeZone)}
        className={`mw-btn min-h-11! inline-flex w-full items-center justify-center gap-1.5 text-xs font-semibold transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
          showSafeZone ? "border-accent bg-accent-soft text-accent" : "text-fg-2"
        }`}
      >
        <Scan size={14} aria-hidden="true" />
        <span>
          {showSafeZone
            ? t(
                "플랫폼 UI 세이프존 가이드 켜짐 (가림 영역 표시 중)",
                "Platform UI safe-zone guide ON",
              )
            : t(
                "플랫폼 UI 세이프존 가이드 보기 (버튼·캡션 가림 확인)",
                "Show platform UI safe-zone guide",
              )}
        </span>
      </button>

      {collisionReport && collisionReport.checkedBalloonCutCount > 0 && (
        <div
          data-testid="mw-aspect-balloon-collision-card"
          className="flex flex-col gap-1.5 rounded-lg border border-line bg-card p-2 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span
              data-testid="mw-aspect-balloon-collision-badge"
              className={`font-mono text-xs font-semibold tabular-nums ${
                collisionReport.readyForShortFormAspect ? "text-good" : "text-warn"
              }`}
            >
              {collisionReport.readyForShortFormAspect
                ? t(
                    `말풍선 가림 0컷 (${aspectRatio} 안전 프레임 통과)`,
                    `0 balloon collisions (${aspectRatio} safe)`,
                  )
                : t(
                    `말풍선 가림 위험 ${collisionReport.collidingCuts.length}컷 (최대 IoB ${Math.round(collisionReport.maxEpisodeIoB * 100)}%)`,
                    `${collisionReport.collidingCuts.length} cut(s) collide with UI (max IoB ${Math.round(collisionReport.maxEpisodeIoB * 100)}%)`,
                  )}
            </span>
          </div>
          {!collisionReport.readyForShortFormAspect && (
            <p className="m-0 text-xs leading-5 tabular-nums text-fg-2">
              {collisionReport.collidingCuts
                .map((c) =>
                  t(
                    `컷 ${c.cutIndex + 1}(${c.obstructedBandsLabelKo})`,
                    `Cut ${c.cutIndex + 1} (${c.obstructedBands.join(", ") || "UI"})`,
                  ),
                )
                .join(" · ")}
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {!collisionReport.readyForShortFormAspect && onEpisodeChange && (
              <button
                type="button"
                data-testid="mw-aspect-reflow-balloon-btn"
                onClick={handleReflowBalloons}
                className="mw-btn mw-btn-primary min-h-11! min-w-11 inline-flex flex-1 items-center justify-center gap-1 px-2.5 text-xs font-semibold transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <Wand2 size={13} aria-hidden="true" />
                <span>
                  {t(
                    "말풍선·포커스 안전 프레임 리플로우",
                    "Reflow balloons & focus into safe frame",
                  )}
                </span>
              </button>
            )}
            {undoEpisode && onEpisodeChange && (
              <button
                type="button"
                data-testid="mw-aspect-reflow-undo-btn"
                onClick={handleUndoReflow}
                className="mw-btn min-h-11! min-w-11 inline-flex items-center justify-center gap-1 px-2.5 text-xs font-semibold text-accent border-accent transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span>{t("되돌리기", "Undo")}</span>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex items-center gap-2">
        <svg viewBox="0 0 28 40" fill="none" aria-hidden="true" className="h-9 w-7 shrink-0 text-fg">
          <rect x="1" y="1" width="26" height="38" rx="3" fill="currentColor" fillOpacity="0.04" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1" />
          <rect
            x="3"
            y="6"
            width="17"
            height="23"
            rx="1.5"
            fill="var(--color-accent)"
            fillOpacity="0.16"
            stroke="var(--color-accent)"
            strokeDasharray="2 1.5"
            strokeWidth="1.1"
          />
          <circle cx="23.5" cy="21" r="1.4" fill="currentColor" fillOpacity="0.45" />
          <circle cx="23.5" cy="25" r="1.4" fill="currentColor" fillOpacity="0.45" />
          <line x1="4" y1="33" x2="18" y2="33" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        <p data-testid="mw-aspect-active-hint" className="m-0 min-w-0 flex-1 text-xs leading-snug text-fg-3 [word-break:keep-all]">
          {t(activePreset.platformHintKo, activePreset.platformHintEn)}
        </p>
      </div>
    </div>
  );
}

export interface MotionWebtoonSafeZoneOverlayProps {
  readonly aspectRatio: MotionAspectRatioId;
  readonly activeCut?: MotionCut;
}

export function MotionWebtoonSafeZoneOverlay(
  props: MotionWebtoonSafeZoneOverlayProps,
): JSX.Element {
  const t = useBilingual("motion-webtoon");
  const preset = getMotionAspectRatioPreset(props.aspectRatio);
  const topPct = Math.round(preset.safeInsetsRatio.top * 100);
  const bottomPct = Math.round(preset.safeInsetsRatio.bottom * 100);
  const leftPct = Math.round(preset.safeInsetsRatio.left * 100);
  const rightPct = Math.round(preset.safeInsetsRatio.right * 100);
  const balloonBoxes = props.activeCut?.balloonSafeZone?.boxes ?? [];

  return (
    <div
      data-testid="mw-player-safezone-overlay"
      data-aspect-ratio={preset.id}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 select-none [word-break:keep-all]"
    >
      <div
        style={{ height: `${topPct}%` }}
        className="mw-safezone-band absolute inset-x-0 top-0 flex items-center justify-center border-b border-dashed px-2 text-xs font-semibold tabular-nums"
      >
        <span>{t(`상단 헤더 ${topPct}%`, `Top UI ${topPct}%`)}</span>
      </div>

      {rightPct >= 10 && (
        <div
          style={{
            top: `${topPct}%`,
            bottom: `${bottomPct}%`,
            width: `${rightPct}%`,
          }}
          className="mw-safezone-band absolute right-0 flex items-center justify-center border-l border-dashed px-1 text-center text-xs font-semibold leading-tight tabular-nums"
        >
          <span>{t(`우측 버튼 ${rightPct}%`, `Right rail ${rightPct}%`)}</span>
        </div>
      )}

      <div
        style={{ height: `${bottomPct}%` }}
        className="mw-safezone-band absolute inset-x-0 bottom-0 flex items-center justify-center border-t border-dashed px-2 text-xs font-semibold tabular-nums"
      >
        <span>{t(`하단 캡션·음원 바 ${bottomPct}%`, `Bottom UI ${bottomPct}%`)}</span>
      </div>

      {balloonBoxes.map((box, idx) => (
        <div
          key={`balloon-${idx}`}
          data-testid={`mw-overlay-balloon-box-${idx}`}
          style={{
            left: `${Math.round(box.xNorm * 1000) / 10}%`,
            top: `${Math.round(box.yNorm * 1000) / 10}%`,
            width: `${Math.round(box.widthNorm * 1000) / 10}%`,
            height: `${Math.round(box.heightNorm * 1000) / 10}%`,
          }}
          className="absolute rounded border border-dashed border-accent bg-accent/10"
        />
      ))}

      <div
        data-testid="mw-player-safezone-inner-box"
        style={{
          top: `${topPct}%`,
          bottom: `${bottomPct}%`,
          left: `${leftPct}%`,
          right: `${rightPct}%`,
        }}
        className="mw-safezone-frame absolute flex items-start justify-start rounded-md p-1.5"
      >
        <span className="mw-safezone-pill rounded px-1.5 py-0.5 font-mono text-xs font-bold tabular-nums">
          SAFE {preset.id} · {preset.videoWidth}×{preset.videoHeight}
        </span>
      </div>
    </div>
  );
}
