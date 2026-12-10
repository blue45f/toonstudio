import { useSyncExternalStore, type CSSProperties } from "react";

import { PrintLabels } from "../core/PrintLabels";
import { usePrintCopy } from "../core/use-print-copy";
import { usePrintReveal } from "../core/use-print-reveal";
import { MANUSCRIPT_ART, type ManuscriptArtId } from "./manuscript-art-catalog.generated";
import { MANUSCRIPT_ART_LABELS } from "./manuscript-art-labels.generated";
import { manuscriptArtFile, type ManuscriptArtRequest } from "./manuscript-art-source";

import "../core/ms-core.css";
import "../core/print-motion.css";
import "./manuscript-art.css";

export interface ManuscriptArtProps {
  readonly art: ManuscriptArtId;
  /** auto = 폰 세로 화면이면 세로형, 아니면 가로형. 기본 wide. */
  readonly orientation?: "wide" | "tall" | "auto";
  /** none = 이름표 층을 그리지 않는다(작은 미리보기). */
  readonly labels?: "default" | "none";
  /** true = 옆 글이 같은 말을 하므로 대체 글을 비운다. */
  readonly decorative?: boolean;
  /** 첫 화면 주인공 그림이면 true(먼저 받아 온다). */
  readonly priority?: boolean;
  /** place = 세션에 한 번 "컷이 놓임"(220ms). 모션 감소·차분 모드·데이터 절약이면 끝 그림. */
  readonly enter?: "place" | "none";
  readonly className?: string;
  /** 그림을 못 불러왔을 때(부모가 대체 화면으로 바꾼다). */
  readonly onError?: () => void;
}

const PORTRAIT_QUERY = "(max-width: 767px) and (orientation: portrait)";

function subscribePortrait(onChange: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const media = window.matchMedia(PORTRAIT_QUERY);
  media.addEventListener?.("change", onChange);
  return () => media.removeEventListener?.("change", onChange);
}

function readPortrait() {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(PORTRAIT_QUERY).matches;
}

/**
 * 별색 인쇄 원고 정적 그림 한 장 + 이름표 층.
 * 이름표가 있는 그림의 대체 글은 장면 요약만 읽는다(이름표 말을 두 번 읽지 않게).
 */
export function ManuscriptArt({
  art,
  orientation = "wide",
  labels = "default",
  decorative = false,
  priority = false,
  enter = "none",
  className,
  onError,
}: ManuscriptArtProps) {
  const { text } = usePrintCopy();
  const portrait = useSyncExternalStore(subscribePortrait, readPortrait, () => false);
  const requested: ManuscriptArtRequest = orientation === "auto" ? (portrait ? "tall" : "wide") : orientation;
  const file = manuscriptArtFile(art, requested);
  const layer = labels === "none" ? undefined : MANUSCRIPT_ART_LABELS[art]?.[file.orientation];
  const reveal = usePrintReveal({ trigger: "session", sessionKey: `manuscript-art:${art}`, budget: enter === "place" ? "auto" : "none" });
  const placing = enter === "place";
  return (
    <span
      ref={placing ? reveal.ref : undefined}
      className={["ms-art", placing ? "pm-host" : "", className ?? ""].filter(Boolean).join(" ")}
      data-manuscript-art={art}
      data-manuscript-orientation={file.orientation}
      data-pm-state={placing ? reveal.state : undefined}
      style={{ "--ms-art-aspect": `${file.width} / ${file.height}`, "--ms-art-ratio": String(file.width / file.height) } as CSSProperties}
    >
      <img
        src={file.src}
        width={file.width}
        height={file.height}
        alt={decorative ? "" : text(MANUSCRIPT_ART[art].alt)}
        className={placing ? "pm-place" : undefined}
        style={placing ? ({ "--dur": "220ms" } as CSSProperties) : undefined}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        onError={onError}
      />
      {layer ? (
        <PrintLabels viewBox={layer.viewBox} slots={layer.slots} transform={layer.rotate ? { rotate: layer.rotate, origin: layer.origin } : undefined} />
      ) : null}
    </span>
  );
}
