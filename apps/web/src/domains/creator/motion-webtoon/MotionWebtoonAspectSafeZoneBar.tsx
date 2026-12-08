/**
 * 숏폼 플랫폼 화면비 프리셋(`9:16` 릴스·쇼츠·틱톡, `3:4` 네이버 컷츠, `1:1` 피드 카드) 선택 바 및
 * 플레이어 스테이지 위 플랫폼 네이티브 UI 가림 영역(Safe-Zone) 가이드 오버레이.
 */

import { Scan, Smartphone } from "lucide-react";
import type { JSX } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  MOTION_ASPECT_RATIO_IDS,
  getMotionAspectRatioPreset,
  type MotionAspectRatioId,
} from "./motion-webtoon-aspect-safezone";

export interface MotionWebtoonAspectSafeZoneBarProps {
  readonly aspectRatio: MotionAspectRatioId;
  readonly onAspectRatioChange: (next: MotionAspectRatioId) => void;
  readonly showSafeZone: boolean;
  readonly onShowSafeZoneChange: (next: boolean) => void;
}

export function MotionWebtoonAspectSafeZoneBar(
  props: MotionWebtoonAspectSafeZoneBarProps,
): JSX.Element {
  const { aspectRatio, onAspectRatioChange, showSafeZone, onShowSafeZoneChange } = props;
  const t = useBilingual("motion-webtoon");
  const activePreset = getMotionAspectRatioPreset(aspectRatio);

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
              className={`mw-btn min-h-11! flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 text-center text-xs ${
                active ? "border-accent bg-accent-soft font-bold text-accent" : "text-fg-2"
              }`}
            >
              <span className="font-mono text-xs font-bold tabular-nums">{preset.id}</span>
              <span className="text-[11px] leading-tight">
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
        className={`mw-btn min-h-11! inline-flex w-full items-center justify-center gap-1.5 text-xs font-semibold ${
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
        <p data-testid="mw-aspect-active-hint" className="m-0 min-w-0 flex-1 text-[11px] leading-snug text-fg-3 [word-break:keep-all]">
          {t(activePreset.platformHintKo, activePreset.platformHintEn)}
        </p>
      </div>
    </div>
  );
}

export interface MotionWebtoonSafeZoneOverlayProps {
  readonly aspectRatio: MotionAspectRatioId;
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

  return (
    <div
      data-testid="mw-player-safezone-overlay"
      data-aspect-ratio={preset.id}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 select-none [word-break:keep-all]"
    >
      {/* 상단 상태바·스토리 헤더 가림 영역 */}
      <div
        style={{ height: `${topPct}%` }}
        className="mw-safezone-band absolute inset-x-0 top-0 flex items-center justify-center border-b border-dashed px-2 text-[10px] font-semibold"
      >
        <span>{t(`상단 헤더 ${topPct}%`, `Top UI ${topPct}%`)}</span>
      </div>

      {/* 우측 좋아요·댓글·공유 액션 레일 가림 영역 */}
      {rightPct >= 10 && (
        <div
          style={{
            top: `${topPct}%`,
            bottom: `${bottomPct}%`,
            width: `${rightPct}%`,
          }}
          className="mw-safezone-band absolute right-0 flex items-center justify-center border-l border-dashed px-1 text-center text-[10px] font-semibold leading-tight"
        >
          <span>{t(`우측 버튼 ${rightPct}%`, `Right rail ${rightPct}%`)}</span>
        </div>
      )}

      {/* 하단 크리에이터 핸들·캡션·음원 티커 가림 영역 */}
      <div
        style={{ height: `${bottomPct}%` }}
        className="mw-safezone-band absolute inset-x-0 bottom-0 flex items-center justify-center border-t border-dashed px-2 text-[10px] font-semibold"
      >
        <span>{t(`하단 캡션·음원 바 ${bottomPct}%`, `Bottom UI ${bottomPct}%`)}</span>
      </div>

      {/* 안전 노출 프레임 (자막 번인이 이 영역 내부로 자동 클램핑됨) */}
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
        <span className="mw-safezone-pill rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums">
          SAFE {preset.id} · {preset.videoWidth}×{preset.videoHeight}
        </span>
      </div>
    </div>
  );
}
