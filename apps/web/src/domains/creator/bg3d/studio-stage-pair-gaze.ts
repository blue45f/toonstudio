import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { parseStudioShared3dCharacterStageTransform, studioShared3dCharacterStageTransformHash } from "../workspace/shared-3d-scene-runtime";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import { mountedLinkedStageActor } from "./studio-bg3d-location-linked-actor";
import { readStudioBg3dModelCacheEntry, type StudioBg3dMaterialBackend } from "./studio-bg3d-model-material-variant";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import { readStageEyeAnchor } from "./studio-bg3d-portrait-framing";
import { planStageDialogueActing } from "./studio-stage-dialogue-acting";
import { planStageGuestGaze, planStagePairGaze } from "./studio-stage-guest-gaze";
import { stageLiveSelectionIssue } from "./studio-stage-selection";

interface Participant {
  readonly id: string;
  readonly modelId: string;
  readonly contentHash: string;
}

interface LinkedTarget {
  readonly elementId: string;
  readonly sourceHash: string;
  readonly placementHash: string;
}

export type StagePairGazeRequest = {
  readonly mode?: "dialogue" | "gaze";
  readonly actors: readonly [Participant, Participant];
} | {
  readonly mode: "linked";
  readonly actors: readonly [Participant];
  readonly target: LinkedTarget;
};

export type StagePairGazeResult = "applied" | "unchanged" | "turn" | "distance" | "pose" | "blocked";
export type StagePairGazeCommand = (request: StagePairGazeRequest) => StagePairGazeResult;

type CacheEntry = Pick<StudioBg3dModelRootCacheEntry, "root" | "runtimeVariant" | "joints"> & {
  readonly record: Pick<StudioBg3dModelRootCacheEntry["record"], "id" | "contentHash">;
};

interface Host extends Pick<StudioBg3dModelImportActionsContext, "physicsRuntimeSourceRef" | "commitImmediateHistoryTransition"> {
  readonly replaceCanonicalDocumentState: (mutation: { customModels: BgCustomModelInstance[] }) => void;
  readonly modelRootCacheRef: { readonly current: ReadonlyMap<string, CacheEntry> };
  readonly backend?: StudioBg3dMaterialBackend | "webgl2";
  readonly readyCloneIds?: ReadonlySet<string>;
  readonly failedCloneIds?: ReadonlySet<string>;
  readonly effectivelyVisibleLayerIds?: ReadonlySet<string>;
  readonly linkedHost?: Pick<StudioBg3dEditorHostBag, "captureRef" | "sharedCharacters" | "sharedCharacterStatuses"
    | "sharedCharacterCaptureStatusFenceRef" | "sharedCharacterCaptureElementIds">;
  readonly blocked: boolean;
}

function readSubject(h: Host, models: readonly BgCustomModelInstance[], { id, modelId, contentHash }: Participant) {
  const model = models.find(node => node.id === id);
  if (!model || !modelId?.trim() || modelId !== model.modelId
    || h.readyCloneIds?.has(id) === false || h.failedCloneIds?.has(id) || h.effectivelyVisibleLayerIds?.has(id) === false) return null;
  const entry = readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, modelId, h.backend);
  if (!entry || entry.record.id !== modelId || entry.record.contentHash !== contentHash) return null;
  const { root, joints } = entry;
  return { model, root, joints, contentHash };
}

/** 연결 원고의 눈은 클릭할 때만 읽는다. 이전 배치의 복제본이나 촬영 제외 인물로 대체하지 않는다. */
function linkedEyes(host: Host["linkedHost"], target: LinkedTarget) {
  if (!host?.sharedCharacters || !target?.elementId?.trim() || !target.sourceHash || !target.placementHash) return;
  const matches = host.sharedCharacters.filter(actor => actor.elementId === target.elementId);
  const [source] = matches;
  if (matches.length !== 1 || !source || source.locked || source.compatibility?.previewOmissions?.length !== 0
    || source.sourceHash !== target.sourceHash || source.placementHash !== target.placementHash
    || source.runtimeKey !== source.elementId + ":" + source.sourceHash
    || host.sharedCharacterStatuses?.[source.runtimeKey] !== "ready"
    || host.sharedCharacterCaptureStatusFenceRef?.current[source.runtimeKey] !== "ready"
    || !host.sharedCharacterCaptureElementIds?.includes(source.elementId)) return;
  const placement = parseStudioShared3dCharacterStageTransform(source.stageTransform);
  if (!placement || studioShared3dCharacterStageTransformHash(placement) !== source.placementHash) return;
  const root = mountedLinkedStageActor(host, source);
  return root && readStageEyeAnchor(root);
}

/** 원고 인물은 시선의 목표로만 쓰고 로컬 인물의 변경을 한 번의 실행 취소 단위로 저장한다. */
export function commitStagePairGaze(h: Host, request: StagePairGazeRequest): StagePairGazeResult {
  const { actors, mode } = request;
  if (h.blocked || actors.length !== (mode === "linked" ? 1 : 2) || !h.modelRootCacheRef?.current
    || !h.commitImmediateHistoryTransition || !h.replaceCanonicalDocumentState) return "blocked";
  const live = h.physicsRuntimeSourceRef.current;
  const ids = new Set(actors.map(a => a.id));
  if (ids.size !== actors.length || stageLiveSelectionIssue(live, ids)) return "blocked";
  const a = readSubject(h, live.customModels, actors[0]);
  if (!a) return "blocked";
  const changes = new Map<BgCustomModelInstance, BgCustomModelInstance>();
  if (mode === "linked") {
    if (!h.readyCloneIds?.has(a.model.id)) return "blocked";
    const eyes = linkedEyes(h.linkedHost, request.target);
    if (!eyes) return "blocked";
    const turned = planStageGuestGaze(a, eyes);
    if (typeof turned === "string") return turned;
    changes.set(a.model, turned);
  } else {
    const b = readSubject(h, live.customModels, actors[1]);
    if (!b) return "blocked";
    const plan = mode === "dialogue" ? planStageDialogueActing(a, b) : planStagePairGaze(a, b, mode);
    if (typeof plan === "string") return plan;
    changes.set(a.model, plan[0]);
    changes.set(b.model, plan[1]);
  }
  if (live !== h.physicsRuntimeSourceRef.current) return "blocked";
  const next = live.customModels.map(model => changes.get(model) ?? model);
  if (next.every((model, i) => model === live.customModels[i])) return "unchanged";
  const command = mode === "linked" ? { commandId: "studio.bg3d.guest.gaze", label: "원고 인물 바라보기" }
    : mode === "dialogue" ? { commandId: "studio.bg3d.pair.dialogue", label: "두 사람 대화 연기" }
      : { commandId: "studio.bg3d.pair.gaze", label: "두 사람 시선 맞추기" };
  h.commitImmediateHistoryTransition(live.primitives, next, live.document, createStudioBg3dHistorySnapshot(live), command);
  h.replaceCanonicalDocumentState({ customModels: next });
  return "applied";
}
