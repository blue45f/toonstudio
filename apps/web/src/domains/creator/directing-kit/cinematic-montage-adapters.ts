/**
 * 시네마틱 몽타주 SVG 직렬화기 · 애니매틱 타임라인 세그먼트 어댑터 · 페이지 메타 패치 빌더.
 */

import {
  withPageMeta,
  PAGE_NAME_MAX,
  PAGE_NOTE_MAX,
  type PageMetaCarrier,
  type PageMetaPatch,
} from "../studio-page-meta";
import type { StudioAnimaticSegment } from "../timeline/animatic-timeline";
import type { CinematicMontagePlan, MontageShotSize } from "./cinematic-montage-presets";

const CANVAS_WIDTH_PX = 720;

const SHOT_LABELS_KO: Readonly<Record<MontageShotSize, string>> = {
  "extreme-wide": "익스트림 와이드",
  wide: "광각 풀",
  bust: "바스트",
  medium: "미디엄",
  "close-up": "클로즈업",
  "extreme-close-up": "극클로즈업",
};

const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

const escXml = (v: string): string =>
  v.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** 모바일 390px 컷 배치와 Z자 시선 유도선을 순수 OKLCH 독립 SVG 문자열로 직렬화한다. */
export function renderCinematicMontageSvg(plan: CinematicMontagePlan): string {
  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${escXml(plan.viewBox)}" width="${plan.mobileViewportWidth}" height="${plan.totalHeightPx}" role="img" aria-label="${escXml(`${plan.preset.titleKo} 390px 세로스크롤 Z자 시선 프리뷰`)}">`,
    `  <title>${escXml(plan.preset.titleKo)}</title>`,
    `  <rect x="0" y="0" width="${plan.mobileViewportWidth}" height="${plan.totalHeightPx}" fill="oklch(0.975 0.008 85)" />`,
  ];

  for (const cut of plan.cuts) {
    const shotLabel = SHOT_LABELS_KO[cut.shotSize];
    lines.push(
      `  <g data-montage-cut="${escXml(cut.id)}">`,
      `    <rect x="${cut.x}" y="${cut.y}" width="${cut.width}" height="${cut.height}" rx="6" fill="oklch(0.94 0.012 82)" stroke="oklch(0.32 0.03 155)" stroke-width="2" />`,
      `    <text x="${cut.x + 12}" y="${cut.y + 24}" font-size="13" font-weight="700" fill="oklch(0.24 0.03 155)">${cut.cutOrder}컷 · ${escXml(shotLabel)} (${cut.focalLengthMm}mm)</text>`,
      `    <text x="${cut.x + 12}" y="${cut.y + cut.height - 14}" font-size="11" fill="oklch(0.45 0.02 80)">여백 +${cut.gutterAfterPx}px</text>`,
      `  </g>`,
    );
  }

  if (plan.sightlineCubicPathD) {
    lines.push(
      `  <path data-role="z-sightline-curve" d="${escXml(plan.sightlineCubicPathD)}" fill="none" stroke="oklch(0.58 0.17 36)" stroke-width="3" stroke-dasharray="8 5" stroke-linecap="round" />`,
    );
  }
  for (const [index, pt] of plan.sightlinePoints.entries()) {
    lines.push(
      `  <circle cx="${pt.x}" cy="${pt.y}" r="8" fill="oklch(0.58 0.17 36)" stroke="oklch(0.99 0 0)" stroke-width="2" />`,
      `  <text x="${pt.x}" y="${pt.y + 4}" text-anchor="middle" font-size="10" font-weight="700" fill="oklch(0.99 0 0)">${index + 1}</text>`,
    );
  }

  lines.push("</svg>");
  return lines.join("\n");
}

/**
 * 시네마틱 몽타주 계획을 `StudioAnimaticWorkspacePanel` 타임라인 세그먼트 배열로 변환한다.
 * 반환된 세그먼트는 `validateStudioAnimaticDocument` 계약을 모두 만족한다.
 */
export function buildAnimaticSegmentsFromMontage(
  plan: CinematicMontagePlan,
  options: {
    readonly basePageId: string;
    readonly existingSegmentIds?: readonly string[];
    readonly idPrefix?: string;
  },
): StudioAnimaticSegment[] {
  const basePageId = options.basePageId.trim() || "page-1";
  const prefix = (options.idPrefix ?? "montage").trim() || "montage";
  const usedIds = new Set(options.existingSegmentIds ?? []);
  const scaleToStudio = CANVAS_WIDTH_PX / Math.max(1, plan.mobileViewportWidth);

  return plan.cuts.map((cut) => {
    const baseId = `${prefix}-${plan.preset.id}-${cut.cutOrder}`;
    let candidateId = baseId;
    let suffix = 2;
    while (usedIds.has(candidateId)) {
      candidateId = `${baseId}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(candidateId);

    const cutWidth = Math.max(1, Math.round(cut.width * scaleToStudio));
    const cutHeight = Math.max(1, Math.round(cut.height * scaleToStudio));
    const stripY = Math.round(cut.y * scaleToStudio);

    return {
      id: candidateId,
      pageId: basePageId,
      cutId: cut.id,
      label: `${plan.preset.titleKo} · ${cut.cutOrder}컷 (${cut.focalLengthMm}mm)`,
      holdMs: Math.round(clamp(cut.holdMs, 250, 30_000)),
      transition:
        cut.transitionKind === "cut"
          ? { kind: "cut", durationMs: 0 }
          : {
              kind: cut.transitionKind,
              durationMs: Math.round(clamp(cut.transitionDurationMs, 100, 5_000)),
            },
      cameraKeyframes: [
        {
          at: 0,
          panXPercent: clamp(cut.panXPercent, -100, 100),
          panYPercent: clamp(cut.panYPercent, -100, 100),
          zoom: clamp(cut.startZoom, 0.25, 4),
          opacity: 1,
          easing: "linear",
        },
        {
          at: 1,
          panXPercent: clamp(-cut.panXPercent * 0.5, -100, 100),
          panYPercent: clamp(-cut.panYPercent * 0.5, -100, 100),
          zoom: clamp(cut.endZoom, 0.25, 4),
          opacity: 1,
          easing: cut.easing === "custom" ? "ease-in-out" : cut.easing,
        },
      ],
      cues: [],
      sourceRect: {
        x: Math.round(cut.x * scaleToStudio),
        y: stripY,
        width: cutWidth,
        height: cutHeight,
        stripY,
      },
    };
  });
}

/** 몽타주 시퀀스 각 컷의 연출 메모를 `studio-page-meta.ts` 페이지 메타 패치 목록으로 만든다. */
export function buildMontagePageMetaPatches(plan: CinematicMontagePlan): readonly PageMetaPatch[] {
  return plan.cuts.map((cut) => ({
    name: `${plan.preset.titleKo} ${cut.cutOrder}컷`.slice(0, PAGE_NAME_MAX),
    note: `${cut.titleKo} · ${cut.cameraNoteKo} · 세로 여백 ${cut.gutterAfterPx}px`.slice(0, PAGE_NOTE_MAX),
  }));
}

/** 기존 페이지 배열에 몽타주 연출 메타(이름·콘티 메모)를 불변으로 적용한다(`studio-page-meta.withPageMeta` 합성). */
export function applyCinematicMontagePageMeta<P extends PageMetaCarrier>(
  pages: readonly P[],
  plan: CinematicMontagePlan,
  startIndex = 0,
): P[] {
  const patches = buildMontagePageMetaPatches(plan);
  let next = [...pages];
  const safeStart = Math.max(0, Math.floor(startIndex));
  for (let i = 0; i < patches.length; i += 1) {
    const target = next[safeStart + i];
    if (!target) break;
    next = withPageMeta(next, target.id, patches[i]!);
  }
  return next;
}
