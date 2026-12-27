import { canonicalProductionProcessKey } from "@toonstudio/contracts/production-workflow";
import type { CSSProperties } from "react";

export type AtelierProcessStageKey = "storyboard" | "line-art" | "color" | "finish";

export interface AtelierProcessStageSummary {
  readonly key: AtelierProcessStageKey;
  readonly count: number;
}

interface AtelierStageMeta {
  readonly key: AtelierProcessStageKey;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly pigmentVar: string;
}

/** 4대 공정 색띠 정본(콘티 · 선화 · 채색 · 마감) — Zero-Violet 스펙트럼 안료 토큰만 사용한다. */
export const ATELIER_PROCESS_STAGES: readonly AtelierStageMeta[] = Object.freeze([
  { key: "storyboard", labelKo: "콘티", labelEn: "Storyboard", pigmentVar: "var(--spectrum-pigment-character)" },
  { key: "line-art", labelKo: "선화", labelEn: "Line art", pigmentVar: "var(--spectrum-pigment-draw)" },
  { key: "color", labelKo: "채색", labelEn: "Color", pigmentVar: "var(--spectrum-pigment-collab)" },
  { key: "finish", labelKo: "마감", labelEn: "Finish", pigmentVar: "var(--spectrum-pigment-market)" },
]);

/** 기존 public/brand/atelier-editorial 자산 메타(실측 크기 고정). */
export const ATELIER_EDITORIAL_ASSETS = Object.freeze({
  inkStage: { src: "/brand/atelier-editorial/production-ink-stage.webp", width: 960, height: 540 },
  colorStage: { src: "/brand/atelier-editorial/production-color-stage.webp", width: 960, height: 540 },
  teamDrawing: { src: "/brand/atelier-editorial/flow-team-01-drawing.webp", width: 1280, height: 720 },
  teamReview: { src: "/brand/atelier-editorial/flow-team-02-review.webp", width: 1280, height: 720 },
  teamHandoff: { src: "/brand/atelier-editorial/flow-team-03-handoff.webp", width: 1280, height: 720 },
});

/** 따뜻한 종이·먹 톤 표면 스타일 — 차가운 1px 회색 사각형 상자를 대체한다. */
export const ATELIER_WARM_STYLES: Readonly<Record<
  "heroPaper" | "cardPaper" | "subtlePaper" | "hairlineRibbon" | "storyBand" | "drawBand" | "colorBand" | "finishBand" | "badBand",
  CSSProperties
>> = Object.freeze({
  heroPaper: {
    backgroundColor: "color-mix(in oklch, var(--color-card) 92%, var(--spectrum-pigment-character) 8%)",
  },
  cardPaper: {
    backgroundColor: "color-mix(in oklch, var(--color-panel) 93%, var(--spectrum-pigment-character) 7%)",
  },
  subtlePaper: {
    backgroundColor: "color-mix(in oklch, var(--color-card) 95%, var(--spectrum-pigment-character) 5%)",
  },
  hairlineRibbon: {
    backgroundImage:
      "linear-gradient(90deg, var(--spectrum-pigment-character) 0% 25%, var(--spectrum-pigment-draw) 25% 50%, var(--spectrum-pigment-collab) 50% 75%, var(--spectrum-pigment-market) 75% 100%)",
  },
  storyBand: { backgroundColor: "var(--spectrum-pigment-character)" },
  drawBand: { backgroundColor: "var(--spectrum-pigment-draw)" },
  colorBand: { backgroundColor: "var(--spectrum-pigment-collab)" },
  finishBand: { backgroundColor: "var(--spectrum-pigment-market)" },
  badBand: { backgroundColor: "var(--color-bad)" },
});

export function resolveAtelierStageFromProcessKey(processKey: string | null | undefined): AtelierProcessStageKey | null {
  if (!processKey) return null;
  const canonical = canonicalProductionProcessKey(processKey.trim().toLowerCase());
  if (/(story|script|outline|brief|thumbnail|rough|plan)/u.test(canonical)) return "storyboard";
  if (/(line|ink|sketch|background|bg|layout|pencil)/u.test(canonical)) return "line-art";
  if (/(color|colour|shade|shading|light|effect|paint|tone|flat)/u.test(canonical)) return "color";
  if (/(letter|proof|publish|publication|rights|review|deliver|export|qa|finish|final)/u.test(canonical)) return "finish";
  return null;
}

export function summarizeAtelierStages(processKeys: readonly string[]): readonly AtelierProcessStageSummary[] {
  const counts: Record<AtelierProcessStageKey, number> = {
    storyboard: 0,
    "line-art": 0,
    color: 0,
    finish: 0,
  };
  for (const key of processKeys) {
    const resolved = resolveAtelierStageFromProcessKey(key);
    if (resolved) counts[resolved] += 1;
  }
  return ATELIER_PROCESS_STAGES.map((stage) => ({ key: stage.key, count: counts[stage.key] }));
}

export function atelierEditorialAssetForStage(stage: AtelierProcessStageKey | null) {
  return stage === "color" || stage === "finish"
    ? ATELIER_EDITORIAL_ASSETS.colorStage
    : ATELIER_EDITORIAL_ASSETS.inkStage;
}
