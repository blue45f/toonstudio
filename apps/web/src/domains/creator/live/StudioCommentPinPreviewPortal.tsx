import {
  CloudOff,
  LoaderCircle,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { planStudioCommentPinPreviewPosition } from "./studio-live-canvas-overlay-model";
import type { StudioLiveSyncPhase } from "./studio-live-sync-safety";

export function StudioSyncStatusIcon({ phase }: { phase: StudioLiveSyncPhase }) {
  if (phase === "synced") return <ShieldCheck size={14} aria-hidden />;
  if (phase === "read-only-follower") return <ShieldAlert size={14} aria-hidden />;
  if (phase === "offline-queued") return <CloudOff size={14} aria-hidden />;
  if (phase === "repairing") return <Wrench size={14} aria-hidden />;
  if (phase === "durability-risk" || phase === "revoked" || phase === "recovery-required") {
    return <ShieldAlert size={14} aria-hidden />;
  }
  if (phase === "retrying") {
    return (
      <RefreshCw
        className="animate-spin [animation-duration:1.4s] motion-reduce:animate-none"
        size={14}
        aria-hidden
      />
    );
  }
  if (phase === "syncing" || phase === "initializing") {
    return (
      <LoaderCircle
        className="animate-spin [animation-duration:1.2s] motion-reduce:animate-none"
        size={14}
        aria-hidden
      />
    );
  }
  return <Radio size={14} aria-hidden />;
}

export function StudioCommentPinPreviewPortal({
  anchor,
  author,
  body,
  reanchorable,
}: {
  anchor: HTMLButtonElement;
  author: string;
  body: string;
  reanchorable: boolean;
}) {
  const tooltipRef = useRef<HTMLSpanElement>(null);
  const [position, setPosition] = useState<ReturnType<
    typeof planStudioCommentPinPreviewPosition
  > | null>(null);

  useLayoutEffect(() => {
    let measureFrame: number | null = null;
    const measure = () => {
      const anchorRect = anchor.getBoundingClientRect();
      const tooltipRect = tooltipRef.current?.getBoundingClientRect();
      const visualViewport = globalThis.visualViewport;
      setPosition(planStudioCommentPinPreviewPosition({
        anchor: anchorRect,
        viewport: {
          left: visualViewport?.offsetLeft ?? 0,
          top: visualViewport?.offsetTop ?? 0,
          width: visualViewport?.width ?? globalThis.innerWidth,
          height: visualViewport?.height ?? globalThis.innerHeight,
        },
        measured: tooltipRect && tooltipRect.width > 0 && tooltipRect.height > 0
          ? { width: tooltipRect.width, height: tooltipRect.height }
          : undefined,
      }));
    };
    const scheduleMeasure = () => {
      if (measureFrame !== null) return;
      measureFrame = globalThis.requestAnimationFrame(() => {
        measureFrame = null;
        measure();
      });
    };
    measure();
    const observer = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(scheduleMeasure);
    observer?.observe(anchor);
    if (tooltipRef.current) observer?.observe(tooltipRef.current);
    globalThis.addEventListener("resize", scheduleMeasure);
    globalThis.addEventListener("scroll", scheduleMeasure, true);
    globalThis.visualViewport?.addEventListener("resize", scheduleMeasure);
    globalThis.visualViewport?.addEventListener("scroll", scheduleMeasure);
    return () => {
      if (measureFrame !== null) globalThis.cancelAnimationFrame(measureFrame);
      observer?.disconnect();
      globalThis.removeEventListener("resize", scheduleMeasure);
      globalThis.removeEventListener("scroll", scheduleMeasure, true);
      globalThis.visualViewport?.removeEventListener("resize", scheduleMeasure);
      globalThis.visualViewport?.removeEventListener("scroll", scheduleMeasure);
    };
  }, [anchor, author, body]);

  if (typeof globalThis.document === "undefined") return null;
  return createPortal(
    <span
      ref={tooltipRef}
      aria-hidden
      data-studio-comment-pin-preview="true"
      data-placement={position?.placement}
      className="pointer-events-none fixed z-[89] max-h-28 overflow-hidden rounded-xl border border-line-strong bg-panel/98 p-2.5 text-left normal-case tracking-normal text-fg shadow-[0_14px_40px_oklch(0.06_0.02_70/0.52)] backdrop-blur-xl"
      style={{
        left: position?.left ?? 0,
        top: position?.top ?? 0,
        width: position?.width ?? 224,
        visibility: position ? "visible" : "hidden",
      }}
    >
      <span className="block truncate text-[0.68rem] font-bold text-fg">{author}</span>
      <span className="mt-1 block line-clamp-3 text-[0.68rem] font-medium leading-relaxed text-fg-2">
        {body}
      </span>
      <span className="mt-1.5 block text-[0.62rem] font-semibold text-accent">
        {reanchorable
          ? "드래그·Alt+방향키로 위치 이동 · 클릭·Enter로 열기"
          : "클릭·Enter로 열기 · ←/→ 핀 이동"}
      </span>
    </span>,
    globalThis.document.body,
  );
}
