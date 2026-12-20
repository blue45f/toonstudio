/**
 * 대본 2단계(간결·정밀 글콘티) 분석 및 다중 손그림 콘티 페이지 통합 분석 엔진.
 *
 * - 손그림 콘티 이미지(1~12쪽)의 회색조 Otsu + XY-cut 여백 분할을 기기 안에서 수행하고,
 *   각 컷의 종횡비·잉크 밀도·좌우 잉크 무게중심으로 컷 유형·카메라 방향·구도를 추론한다.
 * - 명시적 `[컷 N]` 번호 고정(Anchor) 매칭과 순차 매칭을 결합해 대본과 손그림 컷을 합성한다.
 */
import {
  detectSketchCuts,
  mergeSketchCuts,
  moveSketchCut,
  removeSketchCut,
  splitSketchCut,
  type SketchCutCandidate,
  type SketchGrayGrid,
} from "../studio-sketch-storyboard";
import { createConsistencyAsset } from "./story-beat-consistency-and-batch";
import { extractConsistencyAssetsFromScript } from "./story-beat-genre-templates";
import { parseScriptToPlotrCuts, retimeStoryCuts } from "./story-beat-script-cut-engine";
import { composeConcreteSceneVisualPrompt } from "./story-scene-visual-prompt";
import { storyDocumentContentKey } from "./story-document-validation";
import { isStoryRasterDataUrl } from "./story-image-model";
import { storyImageFingerprint } from "./story-image-generation";
import type {
  PlotrCameraFramingId,
  PlotrCameraSide,
  PlotrConsistencyAsset,
  PlotrCutCard,
  PlotrCutDialogue,
  PlotrDocumentState,
  StoryCutPanelType,
  StoryScriptAnalysisDepth,
} from "./story-beat-types";

export interface HandDrawnContiPageDraft {
  readonly pageId: string;
  readonly fileName: string;
  readonly pageDataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly grid: SketchGrayGrid;
  readonly sensitivity: number;
  readonly cuts: readonly SketchCutCandidate[];
}

export interface CharacterSheetAttachment {
  readonly id: string;
  readonly name: string;
  readonly dataUrl: string;
}

export interface SynthesizedContiResult {
  readonly cuts: readonly PlotrCutCard[];
  readonly assets: readonly PlotrConsistencyAsset[];
  readonly compiledScript: string;
  readonly companionScript: string;
  readonly sourceContentKey: string;
  readonly summaryKo: string;
}

export interface HandDrawnContiCrop {
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
}

export function classifySketchCutGeometry(
  cut: SketchCutCandidate,
  pageWidth: number,
  pageHeight: number,
): {
  readonly panelType: StoryCutPanelType;
  readonly framingPreset: PlotrCameraFramingId;
  readonly cameraShot: string;
  readonly panelHeightWeight: number;
} {
  const aspect = Math.max(1, cut.rect.width * pageWidth) / Math.max(1, cut.rect.height * pageHeight);
  const ink = cut.inkRatio ?? 0.14;
  if (aspect >= 1.55) {
    return { panelType: "establishing", framingPreset: "full", cameraShot: "와이드 풀샷 · 공간 설정", panelHeightWeight: 0.85 };
  }
  if (aspect <= 0.62) {
    return { panelType: "scroll-action", framingPreset: "high-angle", cameraShot: "세로 스크롤 부감 · 다이내믹 28mm", panelHeightWeight: 1.75 };
  }
  if (ink >= 0.24) {
    return { panelType: "eye-closeup", framingPreset: "closeup", cameraShot: "익스트림 클로즈업 85mm", panelHeightWeight: 1.15 };
  }
  return { panelType: "normal", framingPreset: "bust", cameraShot: "바스트 샷 · 아이레벨 50mm", panelHeightWeight: 1.0 };
}

export function inferSketchCutCameraSideFromGrid(
  grid: SketchGrayGrid,
  rect: SketchCutCandidate["rect"],
  fallbackIndex: number,
): PlotrCameraSide {
  if (grid.width < 2 || grid.height < 2 || grid.data.length < grid.width * grid.height) {
    return fallbackIndex % 2 === 0 ? "left" : "right";
  }
  const x0 = Math.max(0, Math.floor(rect.x * grid.width));
  const y0 = Math.max(0, Math.floor(rect.y * grid.height));
  const x1 = Math.min(grid.width, Math.max(x0 + 1, Math.ceil((rect.x + rect.width) * grid.width)));
  const y1 = Math.min(grid.height, Math.max(y0 + 1, Math.ceil((rect.y + rect.height) * grid.height)));
  let inkWeightSum = 0;
  let weightedNormX = 0;
  const spanW = Math.max(1, x1 - x0);
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const darkness = Math.max(0, 232 - (grid.data[y * grid.width + x] ?? 255));
      if (darkness <= 0) continue;
      inkWeightSum += darkness;
      weightedNormX += darkness * ((x - x0 + 0.5) / spanW);
    }
  }
  if (inkWeightSum < 400) return fallbackIndex % 2 === 0 ? "left" : "right";
  const comX = weightedNormX / inkWeightSum;
  return comX <= 0.43 ? "left" : comX >= 0.57 ? "right" : "center";
}

export function alignScriptBeatsToDetectedPanels(
  panelCount: number,
  scriptBeats: readonly PlotrCutCard[],
): {
  readonly paired: readonly (PlotrCutCard | undefined)[];
  readonly uncovered: readonly PlotrCutCard[];
} {
  const paired: (PlotrCutCard | undefined)[] = Array.from({ length: panelCount }, () => undefined);
  const used = new Set<number>();
  scriptBeats.forEach((beat, idx) => {
    if (beat.scriptNumber !== undefined) {
      const slot = beat.scriptNumber - 1;
      if (slot >= 0 && slot < panelCount && !paired[slot]) {
        paired[slot] = beat;
        used.add(idx);
      }
    }
  });
  let cursor = 0;
  for (let slot = 0; slot < panelCount; slot += 1) {
    if (paired[slot]) continue;
    while (cursor < scriptBeats.length && (used.has(cursor) || scriptBeats[cursor]?.scriptNumber !== undefined)) {
      cursor += 1;
    }
    if (cursor < scriptBeats.length) {
      paired[slot] = scriptBeats[cursor];
      used.add(cursor);
      cursor += 1;
    }
  }
  return { paired, uncovered: scriptBeats.filter((_, idx) => !used.has(idx)) };
}

export function analyzeScriptToCutsWithDepth(options: {
  readonly doc: PlotrDocumentState;
  readonly depth: StoryScriptAnalysisDepth;
}): {
  readonly assets: readonly PlotrConsistencyAsset[];
  readonly cuts: readonly PlotrCutCard[];
  readonly summaryKo: string;
} {
  const { doc, depth } = options;
  const enrichedAssets = extractConsistencyAssetsFromScript(doc.rawScript, doc.assets);
  const baseCuts = parseScriptToPlotrCuts({
    script: doc.rawScript,
    format: doc.format,
    inputMode: doc.inputMode,
    worldSettingNote: doc.helper.worldSettingNote,
    assets: enrichedAssets,
    panelBorderEnabled: doc.panelBorderEnabled,
    panelBorderWidthPx: doc.panelBorderWidthPx,
  });

  if (baseCuts.length === 0) {
    return { assets: enrichedAssets, cuts: Object.freeze([]), summaryKo: "분석할 대본 문장이 비어 있어요." };
  }

  const hasExplicitMarkers = baseCuts.some((c) => c.scriptNumber !== undefined);
  let workingCuts: PlotrCutCard[] = [...baseCuts];
  if (depth === "concise" && !hasExplicitMarkers && workingCuts.length > 4) {
    const compacted: PlotrCutCard[] = [];
    for (let i = 0; i < workingCuts.length; i += 1) {
      const curr = workingCuts[i]!;
      const next = workingCuts[i + 1];
      if (next && curr.dialogues.length === 0 && next.dialogues.length <= 1 && curr.locationName === next.locationName) {
        compacted.push({
          ...curr,
          actionSummary: `${curr.actionSummary} ${next.actionSummary}`.trim(),
          dialogues: Object.freeze([...curr.dialogues, ...next.dialogues]),
          referencedAssetIds: Object.freeze([...new Set([...curr.referencedAssetIds, ...next.referencedAssetIds])]),
          tensionScore: Math.max(curr.tensionScore, next.tensionScore),
        });
        i += 1;
      } else {
        compacted.push(curr);
      }
    }
    workingCuts = [...retimeStoryCuts(compacted)];
  }

  const envByLocation = new Map<string, string>();
  const finalized = workingCuts.map((cut, idx) => {
    const isOpening = idx === 0 || workingCuts[idx - 1]?.locationName !== cut.locationName;
    const detailedShot =
      depth === "detailed" && isOpening && !/클로즈업/u.test(cut.cameraShot) ? `공간 진입 설정 · ${cut.cameraShot}` : cut.cameraShot;
    const detailedWeight =
      depth === "detailed" ? (idx === workingCuts.length - 1 ? 1.55 : isOpening ? 1.25 : 1.0) : (cut.panelHeightWeight ?? 1.0);
    const seededCut: PlotrCutCard = {
      ...cut,
      cameraShot: detailedShot,
      panelHeightWeight: detailedWeight,
      ...(depth === "detailed" && isOpening && !cut.panelType ? { panelType: "establishing" as const } : {}),
    };
    const locKey = seededCut.locationName.trim() || seededCut.id;
    const lockedEnv = envByLocation.get(locKey);
    const promptPack = composeConcreteSceneVisualPrompt({
      cut: lockedEnv ? { ...seededCut, sceneEnvironment: lockedEnv } : seededCut,
      assets: enrichedAssets,
      worldSettingNote: doc.helper.worldSettingNote,
      docMood: doc.helper.mood,
    });
    if (!lockedEnv) envByLocation.set(locKey, promptPack.sceneEnvironment);
    return Object.freeze({
      ...seededCut,
      scenePrompt: promptPack.scenePrompt,
      originalScenePrompt: promptPack.scenePrompt,
      sceneEnvironment: promptPack.sceneEnvironment,
      panelType: seededCut.panelType ?? promptPack.panelType,
      isFlashback: promptPack.isFlashback,
    });
  });

  const tierLabel = depth === "detailed" ? "정밀 글콘티" : "간결 핵심 컷";
  const charCount = enrichedAssets.filter((a) => a.category === "character").length;
  const locCount = enrichedAssets.filter((a) => a.category === "location").length;
  return {
    assets: enrichedAssets,
    cuts: Object.freeze(finalized),
    summaryKo: `${tierLabel} 분석으로 ${finalized.length}컷과 장면별 시각 프롬프트를 생성했어요 (인물 ${charCount}명 · 장소 ${locCount}곳).`,
  };
}

export function updateContiPageSensitivity(page: HandDrawnContiPageDraft, sensitivity: number): HandDrawnContiPageDraft {
  const clamped = Math.max(0, Math.min(100, Math.round(sensitivity)));
  return { ...page, sensitivity: clamped, cuts: detectSketchCuts(page.grid, { sensitivity: clamped }).cuts };
}

export function editContiPageCut(
  page: HandDrawnContiPageDraft,
  cutId: string,
  operation: "split-h" | "split-v" | "merge-next" | "move-up" | "move-down" | "delete",
): HandDrawnContiPageDraft {
  let nextCuts = page.cuts;
  if (operation === "split-h") nextCuts = splitSketchCut(page.cuts, cutId, "horizontal");
  else if (operation === "split-v") nextCuts = splitSketchCut(page.cuts, cutId, "vertical");
  else if (operation === "move-up") nextCuts = moveSketchCut(page.cuts, cutId, -1);
  else if (operation === "move-down") nextCuts = moveSketchCut(page.cuts, cutId, 1);
  else if (operation === "delete") nextCuts = removeSketchCut(page.cuts, cutId);
  else if (operation === "merge-next") {
    const idx = page.cuts.findIndex((c) => c.id === cutId);
    const next = idx >= 0 ? page.cuts[idx + 1] : undefined;
    if (next) nextCuts = mergeSketchCuts(page.cuts, [cutId, next.id]);
  }
  return { ...page, cuts: nextCuts };
}

export function synthesizeHandDrawnContiToStory(options: {
  readonly doc: PlotrDocumentState;
  readonly pages: readonly HandDrawnContiPageDraft[];
  readonly companionScript: string;
  readonly characterSheets: readonly CharacterSheetAttachment[];
  readonly cropCutImageDataUrl: (page: HandDrawnContiPageDraft, cut: SketchCutCandidate) => HandDrawnContiCrop | string | null;
  readonly attachSketchAsCutImage?: boolean;
}): SynthesizedContiResult {
  const { doc, pages, companionScript, characterSheets, cropCutImageDataUrl, attachSketchAsCutImage = true } = options;

  let workingAssets: readonly PlotrConsistencyAsset[] = doc.assets;
  if (companionScript.trim()) workingAssets = extractConsistencyAssetsFromScript(companionScript, workingAssets);
  for (const sheet of characterSheets) {
    if (!sheet.name.trim() || !isStoryRasterDataUrl(sheet.dataUrl)) continue;
    const existing = workingAssets.find((a) => a.category === "character" && a.name.trim() === sheet.name.trim());
    if (existing) {
      workingAssets = Object.freeze(
        workingAssets.map((a) => (a.id === existing.id ? Object.freeze({ ...a, referenceImageDataUrl: sheet.dataUrl }) : a)),
      );
    } else {
      workingAssets = createConsistencyAsset(workingAssets, {
        category: "character",
        name: sheet.name.trim(),
        visualNote: "손그림 콘티 캐릭터 시트 참조 고정",
        costumeOrMaterial: "캐릭터 시트 원본",
        referenceImageDataUrl: sheet.dataUrl,
      });
    }
  }

  const scriptBeats = companionScript.trim()
    ? parseScriptToPlotrCuts({
        script: companionScript,
        format: doc.format,
        inputMode: /\[컷\s*\d+\]/u.test(companionScript) ? "script" : "webnovel-story",
        worldSettingNote: doc.helper.worldSettingNote,
        assets: workingAssets,
        panelBorderEnabled: doc.panelBorderEnabled,
        panelBorderWidthPx: doc.panelBorderWidthPx,
      })
    : [];

  const flatDetected: { readonly pageIndex: number; readonly page: HandDrawnContiPageDraft; readonly candidate: SketchCutCandidate }[] = [];
  pages.forEach((page, pageIndex) => {
    for (const candidate of page.cuts) flatDetected.push({ pageIndex, page, candidate });
  });

  const { paired: alignedBeats, uncovered: uncoveredBeats } = alignScriptBeatsToDetectedPanels(flatDetected.length, scriptBeats);
  const defaultLocation =
    workingAssets.find((a) => a.category === "location")?.name ?? (doc.helper.worldSettingNote.trim().slice(0, 18) || "주요 무대");

  const synthesizedCuts: PlotrCutCard[] = flatDetected.map((entry, globalIdx) => {
    const geom = classifySketchCutGeometry(entry.candidate, entry.page.width, entry.page.height);
    const pairedBeat = alignedBeats[globalIdx];
    const croppedRaw = cropCutImageDataUrl(entry.page, entry.candidate);
    const croppedUrl = typeof croppedRaw === "string" ? croppedRaw : croppedRaw?.dataUrl;
    const validCropped = croppedUrl && isStoryRasterDataUrl(croppedUrl) ? croppedUrl : undefined;
    const actionSummary =
      pairedBeat?.actionSummary ??
      `${entry.pageIndex + 1}쪽 ${entry.candidate.order + 1}번 손그림 콘티 구도 (${STORY_CUT_LABEL_BY_TYPE(geom.panelType)})`;
    const dialogues: readonly PlotrCutDialogue[] = pairedBeat?.dialogues ?? Object.freeze([]);
    const charIds = workingAssets.filter((a) => a.category === "character").map((a) => a.id);
    const referencedAssetIds =
      pairedBeat && pairedBeat.referencedAssetIds.length > 0 ? pairedBeat.referencedAssetIds : Object.freeze(charIds.slice(0, 2));
    const cropPixelW =
      typeof croppedRaw === "object" && croppedRaw ? croppedRaw.width : Math.max(1, Math.round(entry.candidate.rect.width * entry.page.width));
    const cropPixelH =
      typeof croppedRaw === "object" && croppedRaw ? croppedRaw.height : Math.max(1, Math.round(entry.candidate.rect.height * entry.page.height));
    const sketchSide = inferSketchCutCameraSideFromGrid(entry.page.grid, entry.candidate.rect, globalIdx);

    return {
      id: `conti-cut-${entry.pageIndex + 1}-${globalIdx + 1}`,
      orderIndex: globalIdx,
      sceneTitle: `${globalIdx + 1}컷`,
      actionSummary,
      dialogues,
      cameraShot: pairedBeat?.cameraShot ?? geom.cameraShot,
      cameraSide: pairedBeat?.cameraSide ?? sketchSide,
      locationName: pairedBeat?.locationName ?? defaultLocation,
      emotionBeat: pairedBeat?.emotionBeat ?? (geom.panelType === "eye-closeup" ? "긴장 · 포착" : "구도 연출"),
      tensionScore: pairedBeat?.tensionScore ?? Math.min(96, 44 + globalIdx * 8),
      effectLine: pairedBeat?.effectLine ?? (geom.panelType === "scroll-action" ? "speed" : "none"),
      sfxText: pairedBeat?.sfxText ?? "",
      referencedAssetIds,
      bubblesApplied: dialogues.length > 0,
      panelBorderEnabled: doc.panelBorderEnabled,
      panelBorderWidthPx: doc.panelBorderWidthPx,
      renderReady: Boolean(validCropped && attachSketchAsCutImage),
      compositionBrief: `[손그림 콘티 ${entry.pageIndex + 1}쪽] ${geom.cameraShot} · ${actionSummary}`,
      framingPreset: geom.framingPreset,
      panelType: geom.panelType,
      panelHeightWeight: geom.panelHeightWeight,
      ...(validCropped ? { contiSketchDataUrl: validCropped } : {}),
      ...(validCropped && attachSketchAsCutImage
        ? {
            generatedImage: {
              origin: "imported" as const,
              dataUrl: validCropped,
              width: cropPixelW,
              height: cropPixelH,
              model: "hand-drawn-conti-crop",
              provider: "local-device",
              prompt: actionSummary,
              createdAtIso: new Date().toISOString(),
              inputFingerprint: storyImageFingerprint(validCropped),
            },
          }
        : {}),
    };
  });

  const allCuts = synthesizedCuts
    .concat(uncoveredBeats.map((beat, index) => ({ ...beat, id: `conti-script-only-${flatDetected.length + index + 1}`, orderIndex: flatDetected.length + index, renderReady: false })))
    .map((cut) => {
      const { scenePrompt, sceneEnvironment, isFlashback } = composeConcreteSceneVisualPrompt({
        cut,
        assets: workingAssets,
        worldSettingNote: doc.helper.worldSettingNote,
        docMood: doc.helper.mood,
      });
      return Object.freeze({ ...cut, scenePrompt, originalScenePrompt: scenePrompt, sceneEnvironment, isFlashback });
    });

  const compiledScript = allCuts
    .map((cut) => {
      const dlgLines = cut.dialogues.map((d) => (d.kind === "narration" ? `(나레이션) ${d.text}` : `${d.speaker || "화자"}: "${d.text}"`));
      return [`[${cut.sceneTitle}] ${cut.actionSummary}`, ...dlgLines].join("\n");
    })
    .join("\n\n");

  return {
    cuts: retimeStoryCuts(allCuts, false),
    assets: workingAssets,
    compiledScript,
    companionScript,
    sourceContentKey: storyDocumentContentKey(doc),
    summaryKo: `손그림 콘티 ${pages.length}쪽에서 ${flatDetected.length}컷을 추출했고, 그림 없는 대본 컷 ${uncoveredBeats.length}건도 보존했어요.`,
  };
}

function STORY_CUT_LABEL_BY_TYPE(panelType: StoryCutPanelType): string {
  if (panelType === "establishing") return "와이드 공간 설정";
  if (panelType === "scroll-action") return "세로 스크롤 액션";
  if (panelType === "eye-closeup") return "고밀도 클로즈업";
  if (panelType === "sd") return "SD 데포르메";
  if (panelType === "gag-face") return "표정 강조";
  if (panelType === "montage") return "몽타주";
  return "표준 구도";
}
