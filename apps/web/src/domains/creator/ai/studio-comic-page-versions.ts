import { isAllowedImageDataUrl } from "@toonstudio/contracts/image-attach";

import { groupStudioComicSourcePages, type StudioComicSourcePage } from "./studio-comic-native-pages";
import {
  isStudioScenarioGenerationBatchId,
  scenarioImageInputFingerprint,
  scenarioImageReferenceSignature,
  STUDIO_SCENARIO_IMAGE_MAX_RETAINED_CANDIDATES,
} from "./studio-scenario-candidate-workflow";

import type { ScenarioImageCandidate, ScenarioPreviewItem } from "../workspace/scenario-layout";
import type { StudioAiComicDirectorSessionDocument } from "./studio-ai-comic-director-session";

type Session = StudioAiComicDirectorSessionDocument;

export interface StudioComicPageVersion {
  readonly generationBatchId: string;
  readonly createdAt: string;
  readonly panels: readonly { readonly index: number; readonly candidate: ScenarioImageCandidate }[];
  readonly selected: boolean;
}

export interface StudioComicPageVersionGroup extends StudioComicSourcePage {
  readonly pageIndex: number;
  readonly versions: readonly StudioComicPageVersion[];
}

export class StudioComicPageVersionError extends Error {
  constructor(message: string, readonly englishMessage: string) { super(message); }
}

function pageCandidates(scene: ScenarioPreviewItem, referenceSignature: string): Map<string, ScenarioImageCandidate> {
  const candidates = scene.imageCandidates;
  const byBatch = new Map<string, ScenarioImageCandidate>();
  if (!Array.isArray(candidates) || candidates.length > STUDIO_SCENARIO_IMAGE_MAX_RETAINED_CANDIDATES) return byBatch;
  const fingerprint = scenarioImageInputFingerprint(scene, referenceSignature);
  for (const candidate of candidates) {
    if (!candidate || !isStudioScenarioGenerationBatchId(candidate.generationBatchId)
      || typeof candidate.id !== "string" || !candidate.id.trim() || candidate.id.length > 160
      || candidate.inputFingerprint !== fingerprint || !isAllowedImageDataUrl(candidate.imageDataUrl)
      || typeof candidate.createdAt !== "string" || candidate.createdAt.length > 64 || !Number.isFinite(Date.parse(candidate.createdAt))) continue;
    // 중복 식별자는 어떤 그림을 복귀할지 추측하지 않고 그 묶음 전체를 제외한다.
    if (candidates.filter(other => other?.generationBatchId === candidate.generationBatchId).length !== 1
      || candidates.filter(other => other?.id === candidate.id).length !== 1) continue;
    byBatch.set(candidate.generationBatchId, candidate);
  }
  return byBatch;
}

/** 페이지의 모든 컷에 같은 실행·변형이 있어야 완성 버전이다. 개별 성공을 페이지 성공으로 합성하지 않는다. */
export function inspectStudioComicPageVersions(session: Session): StudioComicPageVersionGroup[] {
  const signature = scenarioImageReferenceSignature(session.imageReferences?.references ?? []);
  return groupStudioComicSourcePages(session.scenes).map((group, pageIndex) => {
    const maps = group.indexes.map(index => {
      const scene = session.scenes[index];
      return scene ? pageCandidates(scene, signature) : new Map<string, ScenarioImageCandidate>();
    });
    const first = maps[0];
    const versions: StudioComicPageVersion[] = [];
    for (const generationBatchId of first?.keys() ?? []) {
      const panels: { index: number; candidate: ScenarioImageCandidate }[] = [];
      for (const [position, index] of group.indexes.entries()) {
        const candidate = maps[position]?.get(generationBatchId);
        if (candidate) panels.push({ index, candidate });
      }
      if (panels.length !== group.indexes.length) continue;
      versions.push({ generationBatchId, panels,
        createdAt: new Date(Math.max(...panels.map(panel => Date.parse(panel.candidate.createdAt)))).toISOString(),
        selected: panels.every(({ index, candidate }) => session.scenes[index]?.selectedImageCandidateId === candidate.id
          && session.scenes[index]?.imageDataUrl === candidate.imageDataUrl),
      });
    }
    versions.sort((left, right) => right.createdAt.localeCompare(left.createdAt) || left.generationBatchId.localeCompare(right.generationBatchId));
    return { ...group, pageIndex, versions };
  });
}

/** 모든 후보를 다시 확인한 뒤 한 번에 반영할 scenes를 반환한다. 원문·대사·다른 페이지는 그대로 둔다. */
export function restoreStudioComicPageVersion(current: Session, issued: Session, pageIndex: number, generationBatchId: string): ScenarioPreviewItem[] {
  if (current !== issued) throw new StudioComicPageVersionError("검토한 뒤 원고나 제작 기준이 바뀌었어요. 현재 페이지에서 버전을 다시 확인해 주세요.",
    "The manuscript or production settings changed after review. Review a version from the current page again.");
  const version = inspectStudioComicPageVersions(current)[pageIndex]?.versions.find(item => item.generationBatchId === generationBatchId);
  if (!version) throw new StudioComicPageVersionError("이 페이지의 모든 컷에 같은 제작 버전이 없거나 제작 기준이 바뀌었어요. 기존 그림은 보존했어요.",
    "Not every panel has the same production version, or the production settings changed. The existing artwork is preserved.");
  const candidates = new Map(version.panels.map(panel => [panel.index, panel.candidate]));
  return current.scenes.map((scene, index) => {
    const candidate = candidates.get(index);
    if (!candidate) return scene;
    const next = { ...scene, selectedImageCandidateId: candidate.id, imageDataUrl: candidate.imageDataUrl };
    delete next.imageError;
    delete next.imageProvenance;
    delete next.qualityReport;
    delete next.layerManifest;
    delete next.approvedImageCandidateId;
    delete next.approvalRevision;
    if (candidate.imageProvenance) next.imageProvenance = candidate.imageProvenance;
    if (candidate.qualityReport) next.qualityReport = candidate.qualityReport;
    if (candidate.layerManifest?.sourceCandidateId === candidate.id
      && Array.isArray(candidate.layerManifest.layers)
      && candidate.layerManifest.layers.every(layer => layer?.sourceCandidateId === candidate.id)) next.layerManifest = candidate.layerManifest;
    return next;
  });
}
