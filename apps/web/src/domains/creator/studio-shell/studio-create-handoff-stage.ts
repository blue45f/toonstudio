import {
  clearMaterialDrop,
  parseMaterialDrop,
  readMaterialDrop,
  type MaterialDropPayload,
} from "@/domains/creator-resources/public/material-drop";
import type { ThreeCutRemixBlueprint } from "@/shared/lib/title-to-three-cut-remix-bridge";

import { consumeEasyComicProHandoff } from "../easy-comic/easy-comic-director";
import { PENDING_EASY_COMIC_HANDOFF_KEY } from "../easy-comic/easy-comic-handoff";
import { publishSparkHandoffToFreshIdeas } from "../editorial-remix/pacing/spark-pace-motion-bridge";
import {
  peekPendingStudioScriptSeed,
  stagePendingStudioScriptSeed,
  type PendingStudioScriptSeedPayload,
} from "../lettering/studio-pending-script-seed";

export { clearMaterialDrop, parseMaterialDrop, readMaterialDrop, type MaterialDropPayload };

export type StudioCreateHandoffKind = "story-lab" | "three-cut-remix" | "easy-comic";

export interface EasyComicHandoffPreview {
  readonly title: string;
  readonly cutCount: number;
}

/** 세션에 대기 중인 쉬운 웹툰 인계 정보를 소비하지 않고 미리 읽는다. */
export function peekEasyComicHandoffPreview(): EasyComicHandoffPreview | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.sessionStorage.getItem(PENDING_EASY_COMIC_HANDOFF_KEY);
    if (!raw || raw.length > 65536) return null;
    const parsed = JSON.parse(raw) as { readonly title?: unknown; readonly cutCount?: unknown };
    if (typeof parsed?.cutCount !== "number" || parsed.cutCount < 1) return null;
    return {
      title: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim() : "쉬운 웹툰 초안",
      cutCount: Math.max(1, Math.floor(parsed.cutCount)),
    };
  } catch {
    return null;
  }
}

export function resolveStudioCreateHandoffBannerState(input: {
  readonly handoffParam: string;
  readonly isThreeCutRemix: boolean;
  readonly threeCutRemixBlueprint: ThreeCutRemixBlueprint | null;
  readonly requestedTitle: string | null;
  readonly storyLabSeed: PendingStudioScriptSeedPayload | null;
  readonly easyComicPreview: EasyComicHandoffPreview | null;
  readonly bt: (ko: string, en: string) => string;
}): {
  readonly kind: StudioCreateHandoffKind | null;
  readonly title: string | null;
  readonly summary: string | null;
} {
  const { handoffParam, isThreeCutRemix, threeCutRemixBlueprint, requestedTitle, storyLabSeed, easyComicPreview, bt } = input;
  const kind: StudioCreateHandoffKind | null = isThreeCutRemix
    ? "three-cut-remix"
    : handoffParam === "story-lab"
      ? "story-lab"
      : handoffParam === "easy-comic"
        ? "easy-comic"
        : null;
  const title = isThreeCutRemix
    ? (threeCutRemixBlueprint?.templateNameKo ?? null)
    : handoffParam === "story-lab"
      ? (requestedTitle ?? storyLabSeed?.sourceLabelKo ?? null)
      : easyComicPreview?.title ?? requestedTitle ?? null;
  const summary = isThreeCutRemix && threeCutRemixBlueprint
    ? `${threeCutRemixBlueprint.primaryGenre} 3컷(${threeCutRemixBlueprint.panels.map((p) => `${p.index}. ${p.roleKo}`).join(" → ")})`
    : handoffParam === "easy-comic" && easyComicPreview
      ? bt(`${easyComicPreview.cutCount}컷 구성과 대사를 바로 프로 캔버스에 열어요.`, `Opens ${easyComicPreview.cutCount} cuts and dialogue straight on the studio canvas.`)
      : null;
  return { kind, title, summary };
}

export function formatMaterialDropDescription(materialDrop: MaterialDropPayload | null): string | undefined {
  if (!materialDrop) return undefined;
  return `참고 자료: ${materialDrop.title} (${materialDrop.provider})${materialDrop.sourceUrl ? ` · ${materialDrop.sourceUrl}` : ""}`;
}

export function peekStoryLabHandoffSeed(handoffParam: string): PendingStudioScriptSeedPayload | null {
  return handoffParam === "story-lab" ? peekPendingStudioScriptSeed() : null;
}

/** 생성된 원고 문서에 리믹스·쉬운 웹툰·스토리 랩·리서치 참고 자료 시드를 바인딩한다. */
export function stageStudioCreateHandoffSeeds(input: {
  readonly documentId: string;
  readonly projectCreatedAt: string;
  readonly normalizedTitle: string;
  readonly locale: "ko" | "en";
  readonly rawPresetParam: string | null;
  readonly handoffParam: string;
  readonly threeCutRemixBlueprint: ThreeCutRemixBlueprint | null;
  readonly storyLabSeed: PendingStudioScriptSeedPayload | null;
  readonly materialDrop: MaterialDropPayload | null;
}): void {
  const { documentId, projectCreatedAt, normalizedTitle, locale, rawPresetParam, handoffParam, threeCutRemixBlueprint, storyLabSeed, materialDrop } = input;
  if (threeCutRemixBlueprint) {
    const presetId = rawPresetParam?.trim() || threeCutRemixBlueprint.templateId;
    const scriptText = threeCutRemixBlueprint.panels
      .map((p) => `[컷 ${p.index} - ${p.roleKo} · ${p.cameraHintKo}]\n주인공: ${normalizedTitle} ${p.roleKo} 대사 초안`)
      .join("\n\n");
    stagePendingStudioScriptSeed({
      targetWorkId: documentId,
      packetId: `remix-${threeCutRemixBlueprint.sourceSlug}-${presetId}`,
      sourceLabelKo: `${threeCutRemixBlueprint.templateNameKo} (${threeCutRemixBlueprint.sourceSlug})`,
      scriptText,
      cutCount: 3,
      dialogueCount: 3,
      locale: "ko",
      cutCountOption: 3,
    });
    const moodId = presetId === "romance-beat" ? "flutter" : presetId === "slice-of-life" ? "afterglow" : "tension";
    const lensCfg = presetId === "romance-beat"
      ? { id: "personal-story-hook" as const, index: 1 }
      : presetId === "mystery-reveal"
        ? { id: "what-they-missed" as const, index: 4 }
        : { id: "contrarian-take" as const, index: 0 };
    publishSparkHandoffToFreshIdeas({
      handoffId: `remix-${threeCutRemixBlueprint.sourceSlug}-${presetId}`,
      challengeId: `remix-${threeCutRemixBlueprint.sourceSlug}`,
      challengeTitle: normalizedTitle,
      challengeTheme: `${threeCutRemixBlueprint.primaryGenre} · ${threeCutRemixBlueprint.templateNameKo}`,
      moodId,
      moodLabelKo: threeCutRemixBlueprint.primaryGenre,
      moodLabelEn: presetId,
      cameraLabelKo: threeCutRemixBlueprint.panels[0].cameraHintKo,
      cameraLabelEn: presetId,
      ratioLabelKo: "800px 세로 3컷",
      seed: 3,
      sourceTitleKo: `[3컷 리믹스] ${normalizedTitle} (${threeCutRemixBlueprint.primaryGenre})`,
      sourceContentKo: threeCutRemixBlueprint.panels.map((p) => `${p.index}컷 ${p.roleKo} (${p.cameraHintKo})`).join("\n"),
      recommendedCoreLensId: lensCfg.id,
      recommendedLensIndex: lensCfg.index,
      recommendedCutCount: 3,
      createdAtIso: new Date().toISOString(),
    });
  } else if (handoffParam === "easy-comic") {
    const easyHandoff = consumeEasyComicProHandoff();
    if (easyHandoff) {
      stagePendingStudioScriptSeed({
        targetWorkId: documentId,
        packetId: `easy-comic-${documentId}-${easyHandoff.stagedAtIso || projectCreatedAt}`,
        sourceLabelKo: `쉬운 웹툰 인계 · ${easyHandoff.title}`,
        scriptText: easyHandoff.scriptText,
        cutCount: easyHandoff.cutCount,
        dialogueCount: easyHandoff.dialogueCount,
        locale: "ko",
        cutCountOption: easyHandoff.cutCount <= 3 ? 3 : 4,
      });
    }
  } else if (handoffParam === "story-lab" && storyLabSeed) {
    stagePendingStudioScriptSeed({ ...storyLabSeed, targetWorkId: documentId });
  } else if (materialDrop) {
    const tagLine = materialDrop.tags.length > 0 ? ` · ${materialDrop.tags.join(", ")}` : "";
    stagePendingStudioScriptSeed({
      targetWorkId: documentId,
      packetId: `material-drop-${materialDrop.id}`,
      sourceLabelKo: `리서치 참고 · ${materialDrop.title}`,
      scriptText: `[컷 1 - 참고 자료]\n참고: ${materialDrop.title} (${materialDrop.provider}${tagLine})`,
      cutCount: 1,
      dialogueCount: 0,
      locale,
    });
  }
}
