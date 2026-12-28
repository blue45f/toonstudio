import { Lock } from "lucide-react";
import { useEffect, useId, useRef, type KeyboardEvent, type MouseEvent, type ReactElement } from "react";
import { createPortal } from "react-dom";

import {
  registerEmptyCutGuideOwner,
  setEmptyCutGuideState,
  useActiveEmptyCutGuide,
  useEmptyCutGuideOverlayOwner,
  type StudioEmptyCutGuideKind,
} from "./studio-empty-cut-guide-state";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const CUT_GUIDE_PRESETS: readonly {
  readonly kind: StudioEmptyCutGuideKind;
  readonly ko: string;
  readonly en: string;
}[] = [
  { kind: "closeup", ko: "클로즈업", en: "Close-up" },
  { kind: "twoshot", ko: "투샷", en: "Two-shot" },
  { kind: "longshot", ko: "배경 롱샷", en: "Long shot" },
];

/** 클로즈업 · 투샷 · 배경 롱샷 3종 SVG 구도 가이드선을 그린다. */
export function StudioEmptyCutGuideSvg({
  kind,
  snapped = false,
  className,
}: {
  readonly kind: StudioEmptyCutGuideKind;
  readonly snapped?: boolean;
  readonly className?: string;
}): ReactElement {
  const dash = snapped ? undefined : "4 3";
  const strokeWidth = snapped ? 1.8 : 1.15;
  const strokeColor = snapped ? "var(--color-accent)" : "var(--color-line-strong)";

  return (
    <svg
      viewBox="0 0 96 64"
      aria-hidden="true"
      focusable="false"
      className={cn("block h-full w-full", className)}
      data-cut-guide-svg={kind}
      data-cut-guide-snapped={snapped ? "true" : "false"}
    >
      {kind === "closeup" ? (
        <>
          <line x1="6" y1="22" x2="90" y2="22" stroke={strokeColor} strokeWidth={strokeWidth} strokeDasharray={dash} />
          <line x1="48" y1="4" x2="48" y2="60" stroke={strokeColor} strokeWidth={strokeWidth * 0.8} strokeDasharray="3 3" opacity={0.75} />
          <ellipse cx="48" cy="28" rx="15" ry="18" fill="none" stroke={strokeColor} strokeWidth={strokeWidth} strokeDasharray={dash} />
          <path d="M22 60 C26 44 70 44 74 60" fill="none" stroke={strokeColor} strokeWidth={strokeWidth} strokeDasharray={dash} opacity={0.85} />
        </>
      ) : null}
      {kind === "twoshot" ? (
        <>
          <line x1="6" y1="24" x2="90" y2="24" stroke={strokeColor} strokeWidth={strokeWidth} strokeDasharray={dash} />
          <line x1="48" y1="6" x2="48" y2="58" stroke={strokeColor} strokeWidth={strokeWidth * 0.75} strokeDasharray="2 3" opacity={0.7} />
          <circle cx="31" cy="24" r="9" fill="none" stroke={strokeColor} strokeWidth={strokeWidth} strokeDasharray={dash} />
          <path d="M16 58 C18 39 44 39 46 58" fill="none" stroke={strokeColor} strokeWidth={strokeWidth} strokeDasharray={dash} opacity={0.85} />
          <circle cx="65" cy="26" r="8.5" fill="none" stroke={strokeColor} strokeWidth={strokeWidth} strokeDasharray={dash} />
          <path d="M51 58 C53 41 77 41 79 58" fill="none" stroke={strokeColor} strokeWidth={strokeWidth} strokeDasharray={dash} opacity={0.85} />
        </>
      ) : null}
      {kind === "longshot" ? (
        <>
          <line x1="4" y1="38" x2="92" y2="38" stroke={strokeColor} strokeWidth={strokeWidth} strokeDasharray={dash} />
          <circle cx="48" cy="38" r="2.2" fill={strokeColor} />
          <line x1="48" y1="38" x2="6" y2="60" stroke={strokeColor} strokeWidth={strokeWidth * 0.85} strokeDasharray={dash} opacity={0.8} />
          <line x1="48" y1="38" x2="90" y2="60" stroke={strokeColor} strokeWidth={strokeWidth * 0.85} strokeDasharray={dash} opacity={0.8} />
          <line x1="48" y1="38" x2="10" y2="10" stroke={strokeColor} strokeWidth={strokeWidth * 0.65} strokeDasharray="2 3" opacity={0.65} />
          <line x1="48" y1="38" x2="86" y2="10" stroke={strokeColor} strokeWidth={strokeWidth * 0.65} strokeDasharray="2 3" opacity={0.65} />
          <rect x="64" y="34" width="6" height="14" rx="2" fill="none" stroke={strokeColor} strokeWidth={strokeWidth} opacity={0.9} />
        </>
      ) : null}
    </svg>
  );
}

/**
 * 빈 컷 3구도(클로즈업 · 투샷 · 배경 롱샷) 가이드 스냅 스트립.
 * 1탭으로 가이드선을 켜고 끄며, 더블탭(또는 Shift+Enter)으로 스냅 고정을 전환한다.
 */
export function StudioEmptyCutGuideSnap(): ReactElement {
  const bt = useBilingual("studio.emptyCutGuideSnap");
  const ownerId = useId();
  const activeGuide = useActiveEmptyCutGuide();
  const currentOwnerId = useEmptyCutGuideOverlayOwner();

  const pendingSingleTapPrevRef = useRef<{
    readonly kind: StudioEmptyCutGuideKind;
    readonly guide: ReturnType<typeof useActiveEmptyCutGuide>;
    readonly timerId: number | null;
  } | null>(null);

  const clearPendingSingleTap = () => {
    if (pendingSingleTapPrevRef.current?.timerId !== null && pendingSingleTapPrevRef.current?.timerId !== undefined) {
      window.clearTimeout(pendingSingleTapPrevRef.current.timerId);
    }
    pendingSingleTapPrevRef.current = null;
  };

  useEffect(() => registerEmptyCutGuideOwner(ownerId), [ownerId]);
  useEffect(() => clearPendingSingleTap, []);

  const handleTap = (kind: StudioEmptyCutGuideKind, event: MouseEvent<HTMLButtonElement>) => {
    // 더블탭의 두 번째 click은 onDoubleClick 스냅 토글에 맡겨 깜박임을 막는다.
    if (event.detail >= 2) return;
    clearPendingSingleTap();
    if (activeGuide?.kind === kind) {
      const timerId = typeof window !== "undefined"
        ? window.setTimeout(() => {
          pendingSingleTapPrevRef.current = null;
        }, 650)
        : null;
      pendingSingleTapPrevRef.current = {
        kind,
        guide: activeGuide,
        timerId,
      };
      setEmptyCutGuideState(null);
      return;
    }
    setEmptyCutGuideState({ kind, snapped: false });
  };

  const handleDoubleTap = (kind: StudioEmptyCutGuideKind) => {
    const pending = pendingSingleTapPrevRef.current;
    clearPendingSingleTap();
    const prevGuide = pending && pending.kind === kind
      ? pending.guide
      : activeGuide;
    if (prevGuide?.kind === kind && prevGuide.snapped) {
      setEmptyCutGuideState({ kind, snapped: false });
      return;
    }
    setEmptyCutGuideState({ kind, snapped: true });
  };

  const handleKeyDown = (kind: StudioEmptyCutGuideKind, event: KeyboardEvent<HTMLButtonElement>) => {
    clearPendingSingleTap();
    if (event.key === "Enter" && event.shiftKey) {
      event.preventDefault();
      handleDoubleTap(kind);
    } else if (event.key === "Escape" && activeGuide !== null) {
      setEmptyCutGuideState(null);
    }
  };

  const activePreset = activeGuide
    ? CUT_GUIDE_PRESETS.find((preset) => preset.kind === activeGuide.kind) ?? null
    : null;
  const shouldRenderViewportOverlay =
    typeof document !== "undefined"
    && activeGuide !== null
    && activePreset !== null
    && currentOwnerId === ownerId;

  return (
    <div
      data-studio-empty-cut-guide-snap="true"
      className="border-t border-line/60 pt-1.5 [word-break:keep-all]"
    >
      <div
        role="group"
        aria-label={bt("빈 컷 3구도 가이드", "Three-cut composition guides")}
        className="grid grid-cols-3 gap-1"
      >
        {CUT_GUIDE_PRESETS.map((preset) => {
          const isActive = activeGuide?.kind === preset.kind;
          const isSnapped = isActive && activeGuide.snapped;
          const label = bt(preset.ko, preset.en);
          const ariaLabel = isSnapped
            ? bt(`${preset.ko} 스냅 고정됨 · 더블탭 해제`, `${preset.en} snap locked · double-tap to unlock`)
            : isActive
              ? bt(`${preset.ko} 가이드 표시 중 · 더블탭 스냅`, `${preset.en} guide active · double-tap to snap`)
              : bt(`${preset.ko} 가이드 · 1탭 표시 / 더블탭 스냅`, `${preset.en} guide · tap to show / double-tap to snap`);

          return (
            <button
              key={preset.kind}
              type="button"
              aria-pressed={isActive}
              aria-label={ariaLabel}
              title={ariaLabel}
              data-cut-guide-kind={preset.kind}
              data-cut-guide-state={isSnapped ? "snap" : isActive ? "guide" : "off"}
              onClick={(event) => handleTap(preset.kind, event)}
              onDoubleClick={() => handleDoubleTap(preset.kind)}
              onKeyDown={(event) => handleKeyDown(preset.kind, event)}
              className={cn(
                "flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                isSnapped
                  ? "bg-accent-soft text-accent ring-1 ring-inset ring-accent/70"
                  : isActive
                    ? "bg-raised text-fg ring-1 ring-inset ring-line-strong"
                    : "bg-raised/60 text-fg-2 hover:bg-raised hover:text-fg",
              )}
            >
              <span className="relative h-6 w-9 shrink-0">
                <StudioEmptyCutGuideSvg
                  kind={preset.kind}
                  snapped={isSnapped}
                />
                {isSnapped ? (
                  <Lock
                    size={10}
                    aria-hidden="true"
                    className="absolute -right-1 -top-0.5 text-accent"
                  />
                ) : null}
              </span>
              <span className="truncate text-[11px] leading-tight">{label}</span>
            </button>
          );
        })}
      </div>

      {shouldRenderViewportOverlay
        ? createPortal(
            <div
              aria-hidden="true"
              data-studio-cut-guide-viewport-overlay={activeGuide.snapped ? "snap" : "guide"}
              data-cut-guide-kind={activeGuide.kind}
              className="pointer-events-none fixed inset-0 z-[70] grid place-items-center p-6 transition-opacity duration-150 motion-reduce:transition-none"
            >
              <div className="relative aspect-[3/2] w-full max-w-[min(86vw,720px)] rounded-md ring-1 ring-inset ring-line-strong/50">
                <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded bg-card/95 px-2 py-0.5 text-[11px] font-semibold text-fg ring-1 ring-line [word-break:keep-all]">
                  {activeGuide.snapped ? (
                    <Lock size={11} aria-hidden="true" className="text-accent" />
                  ) : null}
                  <span>
                    {activeGuide.snapped
                      ? bt(`${activePreset.ko} 스냅`, `${activePreset.en} snap`)
                      : bt(`${activePreset.ko} 가이드`, `${activePreset.en} guide`)}
                  </span>
                </span>
                <StudioEmptyCutGuideSvg
                  kind={activeGuide.kind}
                  snapped={activeGuide.snapped}
                  className={activeGuide.snapped ? "opacity-80" : "opacity-50"}
                />
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
