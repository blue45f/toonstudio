import { Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useStudioDialogFocus } from "../workspace/useStudioDialogFocus";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import { StudioAnimaticWorkspacePanel, type StudioAnimaticWorkspacePanelProps } from "../animatic/StudioAnimaticWorkspacePanel";
import { addAnimaticReviewPin, type AnimaticReviewPinNote } from "../animatic/studio-animatic-mp4-pin-bridge";
import { StudioAnimaticTimelinePanel } from "../StudioAnimaticTimelinePanel";
import { StudioFloatingSurface } from "../inspector/StudioFloatingSurface";
import { useStudioFloatingSurfaceLayout } from "../inspector/use-studio-floating-surface-layout";

import type { StudioAnimaticPageLike } from "./animatic-timeline";

import { useIsMobile } from "@/shared/hooks/use-media-query";

const LazyAnimaticPreviewPinOverlay = lazyRetry(
  () => import("../animatic/StudioAnimaticReviewAndMp4Bridge").then((m) => ({
    default: m.StudioAnimaticPreviewPinOverlay,
  })),
  "StudioAnimaticPreviewPinOverlay",
);
const LazyAnimaticMp4AndPinControls = lazyRetry(
  () => import("../animatic/StudioAnimaticReviewAndMp4Bridge").then((m) => ({
    default: m.StudioAnimaticMp4AndPinControls,
  })),
  "StudioAnimaticMp4AndPinControls",
);

export interface StudioAnimaticTimelineDialogProps {
  readonly open: boolean;
  readonly workScope: string;
  readonly pages: readonly StudioAnimaticPageLike[];
  readonly reducedMotion?: boolean;
  /** Deterministic responsive seam; product callers normally omit it. */
  readonly isMobile?: boolean;
  readonly onClose: () => void;
  readonly workspaceIntegration?: Pick<StudioAnimaticWorkspacePanelProps, "workspace" | "persistenceStatus" | "onHydrate" | "onCommit" | "capturePages">;
}

const DEFAULT_STUDIO_ANIMATIC_FLOATING_LAYOUT = Object.freeze({
  version: 2 as const,
  xRatio: 0.5,
  yRatio: 1,
  width: 1_100,
  height: 480,
  dock: "bottom" as const,
  positionLocked: false,
  sizeLocked: false,
});

function scopeHash(value: string): string {
  let hash = 2_166_136_261;
  for (const character of value) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(36);
}

function studioAnimaticFloatingSurfaceId(workScope: string): string {
  const readable = workScope
    .normalize("NFKC")
    .replace(/[^A-Za-z0-9._~-]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 72);
  return `animatic-${readable || "work"}-${scopeHash(workScope)}`;
}

export function StudioAnimaticTimelineDialog({
  open,
  workScope,
  pages,
  reducedMotion,
  isMobile: isMobileOverride,
  onClose,
  workspaceIntegration,
}: StudioAnimaticTimelineDialogProps) {
  const responsiveMobile = useIsMobile();
  const dialogRef = useRef<HTMLDivElement>(null);
  const isMobile = isMobileOverride ?? responsiveMobile;
  const surfaceId = studioAnimaticFloatingSurfaceId(workScope);
  const {
    layout,
    authority,
    failure,
    setLayout,
  } = useStudioFloatingSurfaceLayout({
    surfaceId,
    defaultLayout: DEFAULT_STUDIO_ANIMATIC_FLOATING_LAYOUT,
    enabled: open && !isMobile,
  });

  useStudioDialogFocus({ open: open && isMobile, dialogRef, onDismiss: onClose });

  useEffect(() => {
    if (!open || isMobile || typeof document === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isMobile, onClose, open]);

  const [pins, setPins] = useState<readonly AnimaticReviewPinNote[]>([]);
  const [currentPlayheadMs, setCurrentPlayheadMs] = useState(0);
  const [seekRequest, setSeekRequest] = useState<{ readonly timeMs: number; readonly token: number } | undefined>(undefined);

  const handleAddPreviewPin = (xPct: number, yPct: number, timeMs: number) => {
    setPins((prev) => addAnimaticReviewPin(prev, { timeMs, xPct, yPct }));
  };

  if (!open || typeof document === "undefined") return null;

  const pinOverlay = (ctx: { readonly timeMs: number }) => (
    <Suspense fallback={null}>
      <LazyAnimaticPreviewPinOverlay
        timeMs={ctx.timeMs}
        pins={pins}
        onAddPin={handleAddPreviewPin}
        onSelectPin={(pin) => setSeekRequest({ timeMs: pin.timeMs, token: Date.now() })}
      />
    </Suspense>
  );

  const mp4AndPinBridge = (
    <Suspense fallback={null}>
      <LazyAnimaticMp4AndPinControls
        workScope={workScope}
        pages={pages}
        currentTimeMs={currentPlayheadMs}
        pins={pins}
        onPinsChange={setPins}
        onSeekToTime={(timeMs) => setSeekRequest({ timeMs, token: Date.now() })}
      />
    </Suspense>
  );

  const panel = (className: string, withClose = false) => workspaceIntegration
    ? <StudioAnimaticWorkspacePanel key={workScope} {...workspaceIntegration} workScope={workScope} pages={pages}
      reducedMotion={reducedMotion} className={className} onClose={withClose ? onClose : undefined}
      previewOverlay={pinOverlay} bridgeExtras={mp4AndPinBridge} externalSeekRequest={seekRequest}
      onPlayheadSample={(sample) => setCurrentPlayheadMs(sample.timeMs)} />
    : <StudioAnimaticTimelinePanel key={workScope} workScope={workScope} pages={pages}
      reducedMotion={reducedMotion} className={className} onClose={withClose ? onClose : undefined}
      previewOverlay={pinOverlay} timelineExtras={mp4AndPinBridge} seekRequest={seekRequest}
      onPreviewSample={(sample) => setCurrentPlayheadMs(sample.timeMs)} />;

  if (!isMobile) {
    return createPortal(
      <StudioFloatingSurface
        surfaceId={surfaceId}
        label="웹툰 애니매틱"
        layout={layout}
        defaultLayout={DEFAULT_STUDIO_ANIMATIC_FLOATING_LAYOUT}
        minWidth={640}
        minHeight={360}
        maxWidth={1_600}
        maxHeight={1_000}
        insetTop={76}
        insetRight={12}
        insetBottom={12}
        insetLeft={12}
        allowedDockEdges={["left", "right", "bottom"]}
        onLayoutChange={setLayout}
        onClose={onClose}
        rootDataAttributes={{
          "data-studio-animatic-dialog": "true",
          "data-studio-animatic-presentation": "desktop",
          "data-dock-edge": layout.dock,
          "data-studio-shortcut-boundary": "true",
          "data-layout-authority": authority,
          "data-layout-failure": failure ?? undefined,
        }}
        contentClassName={[
          "min-h-0 overflow-hidden",
          "[&>section]:h-full [&>section]:rounded-none",
          "[&>section]:border-0 [&>section]:shadow-none",
          "[&>section>header]:hidden",
        ].join(" ")}
      >
        {panel("h-full max-h-none")}
      </StudioFloatingSurface>,
      document.body,
    );
  }

  return createPortal(
    <div
      data-studio-animatic-dialog="true"
      data-studio-animatic-presentation="mobile"
      className="fixed inset-0 z-[120] flex items-end justify-center p-0 sm:items-center sm:p-4"
    >
      <button
        type="button"
        aria-label="애니매틱 배경 닫기"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-canvas/80"
      />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="웹툰 애니매틱"
        className="relative z-10 flex max-h-[100dvh] w-full max-w-6xl"
      >
        {panel("max-h-[100dvh] rounded-b-none sm:max-h-[calc(100dvh-2rem)] sm:rounded-b-2xl", true)}
      </div>
    </div>,
    document.body,
  );
}
