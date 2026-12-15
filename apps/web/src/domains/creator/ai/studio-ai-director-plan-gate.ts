/**
 * AI 코믹 디렉터 사전 콘티·레이아웃 검증 게이트 & 화자-캐논 자동 매칭 & 인접 컷 연속성 앵커 순수 모델.
 *
 * - Dashtoon/GenToon 식 사전 레이아웃 플랜 게이트: `StudioAiStoryboardDirector` +
 *   `analyzeStudioAiComicDirectorQuality`를 통합해 생성 전 컷별 비율·세로 여백·말풍선 점유율을 결정론적으로 검증한다.
 * - `CharacterCanonSheet`와 대본 화자명을 자동 매칭해 수동 프롬프트 복사 없이 외형·의상·특징 가드를 바인딩한다.
 * - Google Flow/LTX 식 직전 승인 컷의 후보 이미지를 다음 컷 시각 연속성 앵커로 참조할 수 있게 정규화한다.
 */
import type { ScenarioPreviewItem } from "../workspace/scenario-layout";
import type { CharacterCanonSheet } from "./canon/studio-character-canon";
import { compileCanonScenePrompt } from "./canon/studio-character-canon-prompt";
import { analyzeStudioAiComicDirectorQuality } from "./studio-ai-comic-director";
import {
  buildPreviousCutVisualAnchorReference,
  normalizeStudioAiImageReferences,
  type StudioAiImageReference,
  type StudioAiImageReferenceDocument,
} from "./studio-ai-image-reference-roles";
import { StudioAiStoryboardDirector } from "./studio-ai-storyboard-director";

export interface DirectorPreRenderCutMetrics {
  readonly panelIndex: number;
  readonly panelHeightRatio: number;
  readonly scrollGapAfterPx: number;
  readonly reserveDialogueAreaRatio: number;
  readonly speaker: string | null;
  readonly matchedCanonId: string | null;
  readonly matchedCanonName: string | null;
  readonly canonAlreadyInjected: boolean;
  readonly dialogueOverflowBlocked: boolean;
}

export interface DirectorPreRenderPlanReport {
  readonly planDigest: string;
  readonly blockCount: number;
  readonly reviewCount: number;
  readonly blockingReasons: readonly string[];
  readonly cutMetrics: readonly DirectorPreRenderCutMetrics[];
  readonly unboundMatchedCanons: readonly {
    readonly panelIndex: number;
    readonly sheet: CharacterCanonSheet;
  }[];
  readonly averageReserveDialogueRatio: number;
  readonly averageScrollGapPx: number;
}

export interface PreviousCutVisualAnchor {
  readonly sourceCutIndex: number;
  readonly candidateId: string;
  readonly summary: string;
  readonly imageDataUrl: string;
  readonly reference: StudioAiImageReference | null;
}

const SPEAKER_PREFIX_PATTERN = /^\s*([^\s:：[\]()]{1,20})\s*[:：]/u;
const MAX_SAFE_DIALOGUE_AREA_CHARS = 180;

function fnv1aHex(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function normalizeNameToken(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/gu, "");
}

function extractPanelSpeaker(item: ScenarioPreviewItem): string | null {
  const firstLine = item.dialogue.split(/\r?\n/u).find((line) => line.trim().length > 0);
  if (!firstLine) return null;
  const match = SPEAKER_PREFIX_PATTERN.exec(firstLine);
  return match?.[1]?.trim() || null;
}

function matchCanonForSpeaker(
  speaker: string | null,
  imagePrompt: string,
  canonSheets: readonly CharacterCanonSheet[],
): CharacterCanonSheet | null {
  if (canonSheets.length === 0) return null;
  if (speaker) {
    const speakerKey = normalizeNameToken(speaker);
    const exact = canonSheets.find((sheet) => normalizeNameToken(sheet.name) === speakerKey);
    if (exact) return exact;
  }
  const normalizedPrompt = normalizeNameToken(imagePrompt);
  return (
    canonSheets.find((sheet) => {
      const key = normalizeNameToken(sheet.name);
      return key.length >= 2 && normalizedPrompt.includes(key);
    }) ?? null
  );
}

export function evaluateComicDirectorPreRenderPlan(input: {
  readonly items: readonly ScenarioPreviewItem[];
  readonly selectedIndexes: readonly number[];
  readonly canonSheets: readonly CharacterCanonSheet[];
  readonly referenceSignature: string;
  readonly referencesLoading: boolean;
  readonly missingReferenceCount: number;
  readonly referenceCount: number;
  readonly referenceLimit?: number;
}): DirectorPreRenderPlanReport {
  const {
    items,
    selectedIndexes,
    canonSheets,
    referenceSignature,
    referencesLoading,
    missingReferenceCount,
    referenceCount,
    referenceLimit = 18,
  } = input;
  if (items.length === 0) {
    return Object.freeze({
      planDigest: "00000000",
      blockCount: 0,
      reviewCount: 0,
      blockingReasons: Object.freeze([]),
      cutMetrics: Object.freeze([]),
      unboundMatchedCanons: Object.freeze([]),
      averageReserveDialogueRatio: 0,
      averageScrollGapPx: 0,
    });
  }

  const scriptLines = items.map((item) => {
    const trimmed = item.dialogue.trim() || item.summary.trim();
    return trimmed.replace(/\s*\n+\s*/gu, " / ");
  });
  const storyboard = new StudioAiStoryboardDirector();
  const directed = storyboard.direct(scriptLines.join("\n"));
  const qualityFindings = analyzeStudioAiComicDirectorQuality({
    items,
    referenceSignature,
    referencesLoading,
    missingReferenceCount,
    referenceCount,
    referenceLimit,
  });
  const selectedSet = new Set(selectedIndexes);

  const blockingReasons: string[] = [];
  let reviewCount = 0;
  for (const finding of qualityFindings) {
    const targeted = finding.panelIndex === undefined || selectedSet.has(finding.panelIndex);
    if (!targeted) continue;
    if (finding.severity === "block") {
      blockingReasons.push(`${finding.title}: ${finding.description}`);
    } else if (finding.severity === "review") {
      reviewCount += 1;
    }
  }

  const cutMetrics: DirectorPreRenderCutMetrics[] = [];
  const unboundMatchedCanons: { readonly panelIndex: number; readonly sheet: CharacterCanonSheet }[] = [];

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    const cutPlan = directed.cuts[index];
    const panelHeightRatio = cutPlan?.panelHeightRatio ?? 1.0;
    const scrollGapAfterPx = cutPlan?.scrollGapAfterPx ?? 160;
    const dialogueTextLen = item.dialogue.trim().length;
    const reserveDialogueAreaRatio = Math.min(
      0.48,
      Math.max(0.18, Math.round((0.18 + dialogueTextLen * 0.0022) * 100) / 100),
    );
    const speaker = cutPlan?.speaker ?? extractPanelSpeaker(item);
    const matchedCanon = matchCanonForSpeaker(speaker, item.imagePrompt, canonSheets);
    const canonAlreadyInjected = matchedCanon
      ? item.imagePrompt.includes(`[캐릭터: ${matchedCanon.name}`) ||
        item.imagePrompt.includes(matchedCanon.appearance)
      : false;
    const isLandscape = item.frame.width > item.frame.height;
    const dialogueOverflowBlocked =
      selectedSet.has(index) &&
      isLandscape &&
      dialogueTextLen > MAX_SAFE_DIALOGUE_AREA_CHARS &&
      reserveDialogueAreaRatio >= 0.45;

    if (dialogueOverflowBlocked) {
      blockingReasons.push(
        `컷 ${index + 1} 대사 밀도 초과(${dialogueTextLen}자): 가로형 컷에서 말풍선이 그림을 가릴 수 있어 컷 분할이나 대사 축소가 필요해요.`,
      );
    }
    if (matchedCanon && !canonAlreadyInjected && selectedSet.has(index)) {
      unboundMatchedCanons.push({ panelIndex: index, sheet: matchedCanon });
    }
    cutMetrics.push(
      Object.freeze({
        panelIndex: index,
        panelHeightRatio,
        scrollGapAfterPx,
        reserveDialogueAreaRatio,
        speaker,
        matchedCanonId: matchedCanon?.id ?? null,
        matchedCanonName: matchedCanon?.name ?? null,
        canonAlreadyInjected,
        dialogueOverflowBlocked,
      }),
    );
  }

  const avgReserve =
    cutMetrics.reduce((sum, m) => sum + m.reserveDialogueAreaRatio, 0) / cutMetrics.length;
  const avgGap =
    cutMetrics.reduce((sum, m) => sum + m.scrollGapAfterPx, 0) / cutMetrics.length;
  const planDigest = fnv1aHex(
    cutMetrics
      .map(
        (m) =>
          `${m.panelIndex}:${m.panelHeightRatio.toFixed(2)}:${m.scrollGapAfterPx}:${m.reserveDialogueAreaRatio.toFixed(2)}:${m.matchedCanonId ?? "-"}`,
      )
      .join("|"),
  );

  return Object.freeze({
    planDigest,
    blockCount: blockingReasons.length,
    reviewCount,
    blockingReasons: Object.freeze(blockingReasons),
    cutMetrics: Object.freeze(cutMetrics),
    unboundMatchedCanons: Object.freeze(unboundMatchedCanons),
    averageReserveDialogueRatio: Math.round(avgReserve * 100),
    averageScrollGapPx: Math.round(avgGap),
  });
}

export function resolvePreviousCutVisualAnchor(
  items: readonly ScenarioPreviewItem[],
  activeIndex: number,
): PreviousCutVisualAnchor | null {
  if (activeIndex <= 0) return null;
  for (let index = activeIndex - 1; index >= 0; index -= 1) {
    const prev = items[index];
    if (!prev) continue;
    const candidateId =
      prev.approvedImageCandidateId ??
      prev.selectedImageCandidateId ??
      prev.imageCandidates?.at(0)?.id;
    const imageUrl =
      prev.imageCandidates?.find((candidate) => candidate.id === candidateId)?.imageDataUrl ??
      prev.imageDataUrl;
    if (!candidateId || !imageUrl) continue;
    const reference = buildPreviousCutVisualAnchorReference({
      cutIndex: index,
      candidateId,
      role: "location",
      assetId: `cut-${index + 1}-${candidateId}`,
      summary: prev.summary,
    });
    return Object.freeze({
      sourceCutIndex: index,
      candidateId,
      summary: prev.summary,
      imageDataUrl: imageUrl,
      reference,
    });
  }
  return null;
}

export function buildAutoBoundCanonUpdates(input: {
  readonly items: readonly ScenarioPreviewItem[];
  readonly bindings: readonly { readonly panelIndex: number; readonly sheet: CharacterCanonSheet }[];
}): readonly { readonly index: number; readonly nextImagePrompt: string; readonly sheet: CharacterCanonSheet }[] {
  const byIndex = new Map<number, CharacterCanonSheet[]>();
  for (const entry of input.bindings) {
    const list = byIndex.get(entry.panelIndex) ?? [];
    if (!list.some((s) => s.id === entry.sheet.id)) list.push(entry.sheet);
    byIndex.set(entry.panelIndex, list);
  }
  const updates: { readonly index: number; readonly nextImagePrompt: string; readonly sheet: CharacterCanonSheet }[] = [];
  for (const [index, sheets] of byIndex.entries()) {
    const item = input.items[index];
    const primarySheet = sheets[0];
    if (!item || !primarySheet) continue;
    const nextImagePrompt = compileCanonScenePrompt(item.imagePrompt, sheets);
    if (nextImagePrompt !== item.imagePrompt) {
      updates.push({ index, nextImagePrompt, sheet: primarySheet });
    }
  }
  return updates;
}

export function appendPreviousCutAnchorToDocument(
  document: StudioAiImageReferenceDocument,
  anchor: PreviousCutVisualAnchor,
): StudioAiImageReferenceDocument {
  if (!anchor.reference) return document;
  return {
    version: document.version,
    references: normalizeStudioAiImageReferences([
      ...document.references,
      anchor.reference,
    ]),
  };
}

export function buildCanonApplicationUpdates(input: {
  readonly items: readonly ScenarioPreviewItem[];
  readonly indexes: readonly number[];
  readonly sheets: readonly CharacterCanonSheet[];
}): readonly { readonly index: number; readonly nextImagePrompt: string }[] {
  if (input.sheets.length === 0 || input.indexes.length === 0) return [];
  return [...new Set(input.indexes)]
    .sort((left, right) => left - right)
    .flatMap((index) => {
      const item = input.items[index];
      if (!item) return [];
      const nextImagePrompt = compileCanonScenePrompt(item.imagePrompt, input.sheets);
      return nextImagePrompt === item.imagePrompt ? [] : [{ index, nextImagePrompt }];
    });
}
