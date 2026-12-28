import { minimumPanelCount, previewStoryPanelCount, type PanelOrigin } from "../story-panel-count";
import type { StudioStoryBeat } from "../storyboard-planner";
import { mergePlotrCutWithNext, retimeStoryCuts } from "./story-beat-script-cut-engine";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import { STORY_EXPORT_LIMITS } from "./story-export-raster";
import { composeConcreteSceneVisualPrompt } from "./story-scene-visual-prompt";

/** 그림이나 별도 편집 정보가 있는 컷은 앞뒤 컷과 합치지 않는다. */
function hasOwnArtwork(cut: PlotrCutCard) {
  return Boolean(cut.generatedImage || cut.importSource || cut.imageCrop || cut.sourceImages?.length
    || cut.contiSketchDataUrl || cut.nativeStage || cut.blocking3d || cut.renderReady || cut.bubblesApplied
    || cut.continuationCutId || cut.referenceCutIds?.length || cut.scenePrompt !== cut.originalScenePrompt
    || cut.framingPreset || cut.lightingMood || cut.foreshadowTag || (cut.panelHeightWeight ?? 1) !== 1
    || (cut.panelType && cut.panelType !== "normal") || !/^\d+컷$/u.test(cut.sceneTitle)
    || (cut.parsedCamera && (cut.cameraSide !== cut.parsedCamera.cameraSide
      || cut.cameraMoveCue !== cut.parsedCamera.cameraMoveCue || !cut.cameraShot.endsWith(cut.parsedCamera.cameraShot))));
}

// 순서와 자동으로 매긴 컷 번호는 비교에서 뺀다.
function reactionBaseline(cut: PlotrCutCard) {
  return JSON.stringify([
    cut.productionSceneId, cut.actionSummary, cut.compositionBrief, cut.cameraShot, cut.cameraSide,
    cut.cameraMoveCue, cut.locationName, cut.emotionBeat, cut.tensionScore, cut.referencedAssetIds,
    cut.panelBorderEnabled, cut.panelBorderWidthPx, cut.sceneEnvironment, cut.isFlashback, cut.panelType, cut.panelHeightWeight,
  ]);
}

export function storyCutCountSource(cuts: readonly PlotrCutCard[]) {
  const joined = new Set<string>(), referenced = new Set<string>();
  for (const cut of cuts) {
    if (cut.continuationCutId) { joined.add(cut.id); referenced.add(cut.continuationCutId); }
    for (const id of cut.referenceCutIds ?? []) referenced.add(id);
  }
  const removable: number[] = [];
  let group: { scene: string; firstId: string; effect: PlotrCutCard["effectLine"] } | undefined;
  const beats: StudioStoryBeat[] = cuts.map((cut, order) => {
    const isolated = hasOwnArtwork(cut) || referenced.has(cut.id);
    const removableReaction = !isolated && Boolean(cut.reactionBaseline) && !cut.dialogues.length
      && !cut.sfxText && cut.durationSec === undefined && cut.effectLine === "none"
      && cut.reactionBaseline === reactionBaseline(cut);
    if (removableReaction) removable.push(order);
    // 한 컷에는 효과선 한 종류만 담긴다. 걷어낼 반응 컷은 경계로 세지 않는다.
    let sceneId = `isolated:${cut.id}`;
    if (!isolated && !cut.reactionBaseline) {
      const scene = JSON.stringify([cut.productionSceneId, cut.locationName, cut.sceneEnvironment, cut.isFlashback, cut.panelBorderEnabled, cut.panelBorderWidthPx]);
      const effect = cut.effectLine;
      if (!group || group.scene !== scene || (effect !== "none" && group.effect !== "none" && effect !== group.effect)) {
        group = { scene, firstId: cut.id, effect };
      } else if (effect !== "none") {
        group.effect = effect;
      }
      sceneId = `group:${group.firstId}`;
    } else if (!removableReaction) {
      group = undefined;
    }
    return {
      id: cut.id, order, summary: cut.actionSummary,
      dialogue: cut.dialogues.map(line => line.text).join("\n"), characterIds: cut.referencedAssetIds,
      kind: removableReaction ? "reaction" : cut.dialogues.length ? "dialogue" : "action",
      locationId: cut.locationName, sceneId,
    };
  });
  const retained = beats.filter(beat => beat.kind !== "reaction");
  const min = beats.length ? Math.max(1, minimumPanelCount(retained)) : 0;
  return { beats, min, max: Math.max(cuts.length, STORY_EXPORT_LIMITS.maxCuts), joined, removable };
}

function updateDirection(document: PlotrDocumentState, cut: PlotrCutCard): PlotrCutCard {
  const { scenePrompt } = composeConcreteSceneVisualPrompt({
    cut, assets: document.assets, worldSettingNote: document.helper.worldSettingNote, docMood: document.helper.mood,
  });
  return { ...cut, scenePrompt, originalScenePrompt: scenePrompt };
}

function reaction(document: PlotrDocumentState, source: PlotrCutCard, beat: StudioStoryBeat) {
  const cut = updateDirection(document, {
    id: beat.id, orderIndex: beat.order, sceneTitle: `${beat.order + 1}컷`,
    productionSceneId: source.productionSceneId, locationName: source.locationName,
    actionSummary: beat.summary, dialogues: [], cameraShot: "클로즈업", cameraSide: source.cameraSide,
    emotionBeat: source.emotionBeat, tensionScore: source.tensionScore, effectLine: "none", sfxText: "",
    referencedAssetIds: source.referencedAssetIds, panelBorderEnabled: source.panelBorderEnabled,
    panelBorderWidthPx: source.panelBorderWidthPx, renderReady: false, bubblesApplied: false,
    compositionBrief: beat.summary, sceneEnvironment: source.sceneEnvironment, isFlashback: source.isFlashback,
  });
  return { ...cut, reactionBaseline: reactionBaseline(cut) };
}

function combine(document: PlotrDocumentState, { first, last }: PanelOrigin, removed: ReadonlySet<number>) {
  const group = document.cuts.slice(first, last + 1).filter((_, i) => !removed.has(first + i));
  if (group.length <= 1) return group[0];
  const merged = group.reduce((a, b) => mergePlotrCutWithNext([a, b], a.id)[0]!);
  const dialogues = merged.dialogues;
  if (dialogues.length > 500 || (merged.durationSec ?? 0) > 3600) return null;
  return updateDirection(document, {
    ...merged, actionSummary: group.map(cut => cut.actionSummary).join("\n"),
    compositionBrief: group.map(cut => cut.compositionBrief).join("\n"),
    sfxText: group.map(cut => cut.sfxText).filter(Boolean).join(" "),
    effectLine: group.find(cut => cut.effectLine !== "none")?.effectLine ?? "none",
  });
}

export function planStoryCutCount(document: PlotrDocumentState, target: number, ko: boolean) {
  const source = storyCutCountSource(document.cuts);
  if (!Number.isSafeInteger(target) || target < source.min || target > source.max) return null;
  // 그림 컷 사이의 무대사 제안도 걷어낼 수 있도록, 합치기 전에 따로 처리한다.
  const removed = new Set(source.removable.slice(0, Math.max(0, document.cuts.length - target)));
  const retained = source.beats.filter(beat => !removed.has(beat.order));
  const preview = previewStoryPanelCount(retained, target, ko, source);
  if (!preview) return null;
  const origins = preview.origins.map(({ first, last, inserted }) => ({
    first: retained[first]!.order, last: retained[last]!.order, inserted,
  }));
  const cuts: PlotrCutCard[] = [];
  for (const [index, origin] of origins.entries()) {
    const original = document.cuts[origin.first];
    const beat = preview.beats[index];
    if (!original || !beat) return null;
    const cut = origin.inserted ? reaction(document, original, beat)
      : origin.first === origin.last ? original : combine(document, origin, removed);
    if (!cut) return null;
    cuts.push(/^\d+컷$/u.test(cut.sceneTitle) ? { ...cut, sceneTitle: `${index + 1}컷` } : cut);
  }
  return { origins, removed: [...removed], cuts: retimeStoryCuts(cuts, false) };
}
