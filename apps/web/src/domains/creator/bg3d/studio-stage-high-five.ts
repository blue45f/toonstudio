import type { Object3D } from "three";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import { isFiniteVec3, isWithinWorldBounds } from "./studio-bg3d-inference-math";
import {
  readStudioBg3dModelCacheEntry, type StudioBg3dMaterialBackend, type StudioBg3dModelCacheEntryIdentity,
} from "./studio-bg3d-model-material-variant";
import { stageBodyRig } from "./studio-stage-body-rig";
import type { StageHighFiveMotion } from "./studio-stage-high-five-motion";
import { planStagePairedPalms, type StagePalmActor, type StagePalmSide } from "./studio-stage-paired-palm";
import { stageLiveSelectionIssue } from "./studio-stage-selection";

interface Participant {
  readonly id: string;
  readonly modelId: string;
  readonly hand: StagePalmSide;
}

export interface StageHighFiveRequest {
  readonly actors: readonly [Participant, Participant];
  readonly center: readonly [number, number];
  /** 첫 배역에서 둘째 배역을 향하는 수평각. */
  readonly yaw: number;
  readonly motion?: StageHighFiveMotion;
}

interface HighFiveHost extends Pick<StudioBg3dModelImportActionsContext, "physicsRuntimeSourceRef" | "commitImmediateHistoryTransition"> {
  readonly replaceCanonicalDocumentState: (mutation: { customModels: BgCustomModelInstance[] }) => void;
  readonly modelRootCacheRef: {
    readonly current: ReadonlyMap<string, StudioBg3dModelCacheEntryIdentity & {
      readonly record: { readonly contentHash?: string | null };
      readonly root: Object3D;
    }>;
  };
  readonly backend?: StudioBg3dMaterialBackend | "webgl2";
  readonly readyCloneIds?: ReadonlySet<string>;
  readonly failedCloneIds?: ReadonlySet<string>;
  readonly effectivelyVisibleLayerIds?: ReadonlySet<string>;
  readonly blocked: boolean;
}

function readActor(h: HighFiveHost, models: readonly BgCustomModelInstance[], { id, modelId, hand }: Participant): StagePalmActor | null {
  const model = models.find(node => node.id === id);
  if (!model || !modelId?.trim() || modelId !== model.modelId || (hand !== "left" && hand !== "right")
    || model.parentId != null || model.linkedSourceId || model.animation || h.readyCloneIds?.has(id) === false
    || h.failedCloneIds?.has(id) || h.effectivelyVisibleLayerIds?.has(id) === false
    || !isFiniteVec3(model.position) || !isWithinWorldBounds(model.position) || !isFiniteVec3(model.rotation)
    || model.rotation[0] !== 0 || model.rotation[2] !== 0 || !isFiniteVec3(model.scale)) return null;
  const constraints = model.constraints;
  if (constraints?.enabled && (constraints.aims.length || constraints.twoBoneIks.length)) return null;
  const entry = readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, modelId, h.backend);
  if (!entry?.root) return null;
  const contentHash = entry.record.contentHash ?? undefined;
  const root = stageBodyRig(entry.root, contentHash, model.bodyProportions);
  return root ? { root, model, hand, contentHash } : null;
}

function samePlacement(before: BgCustomModelInstance, after: BgCustomModelInstance) {
  if (!before.pose?.enabled || !after.pose?.enabled || before.pose.weight !== after.pose.weight
    || Math.abs((before.pose.soleLift ?? 0) - (after.pose.soleLift ?? 0)) > 1e-7
    || before.pose.joints.length !== after.pose.joints.length) return false;
  const near = (a: readonly number[], b: readonly number[]) => a.every((n, i) => Math.abs(n - b[i]) < 1e-7);
  const joints = new Map(before.pose.joints.map(j => [j.jointKey, j.rotationOffset]));
  return near(before.position, after.position) && near(before.rotation, after.rotation)
    && after.pose.joints.every(j => {
      const previous = joints.get(j.jointKey);
      return previous && near(previous, j.rotationOffset);
    });
}

/** 한 명이라도 바뀌거나 잠기면 두 사람 모두 원래 위치에 남긴다. */
export function commitStageHighFive(h: HighFiveHost, { actors, center, yaw, motion }: StageHighFiveRequest): boolean {
  if (motion !== undefined && motion !== "jump" && motion !== "kneel") return false;
  if (h.blocked || !Number.isFinite(yaw) || actors.length !== 2 || center.length !== 2 || !center.every(Number.isFinite)
    || !h.modelRootCacheRef?.current || !h.commitImmediateHistoryTransition || !h.replaceCanonicalDocumentState) return false;
  const live = h.physicsRuntimeSourceRef.current;
  const ids = new Set(actors.map(actor => actor.id));
  if (ids.size !== 2 || stageLiveSelectionIssue(live, ids)
    || live.customModels.some(model => model.handGrip && model.parentId && ids.has(model.parentId))) return false;
  const first = readActor(h, live.customModels, actors[0]), second = readActor(h, live.customModels, actors[1]);
  if (!first || !second) return false;
  const pair = planStagePairedPalms([first, second], center, yaw, motion);
  if (!pair || !pair.every(model => isWithinWorldBounds(model.position)) || h.physicsRuntimeSourceRef.current !== live) return false;
  const [a, b] = pair;
  if (samePlacement(first.model, a) && samePlacement(second.model, b)) return true;
  const next = live.customModels.map(model => model === first.model ? a : model === second.model ? b : model);
  h.commitImmediateHistoryTransition(live.primitives, next, live.document, createStudioBg3dHistorySnapshot(live), {
    commandId: "studio.bg3d.pair.high-five", label: "하이파이브",
  });
  h.replaceCanonicalDocumentState({ customModels: next });
  return true;
}
