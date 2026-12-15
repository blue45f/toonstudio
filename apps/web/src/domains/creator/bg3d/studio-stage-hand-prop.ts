import type { Object3D } from "three";

import type { BgCustomModelInstance } from "../studio-background-3d-model";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import { isFiniteVec3, isWithinWorldBounds } from "./studio-bg3d-inference-math";
import {
  readStudioBg3dModelCacheEntry, type StudioBg3dMaterialBackend, type StudioBg3dModelCacheEntryIdentity,
} from "./studio-bg3d-model-material-variant";
import { resolveStudioBg3dMetricInstanceScale } from "./studio-bg3d-model-metric-policy";
import { planStageHandPropPose } from "./studio-stage-hand-prop-pose";
import { STUDIO_STAGE_MESHY_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { stageLiveSelectionIssue } from "./studio-stage-selection";
import { WEBTOON_STAGE_CAST, webtoonStageModel } from "./studio-stage-webtoon-scenes";

export interface StageHandPropRequest {
  readonly actorId: string;
  readonly actorModelId: string;
  readonly propId: string;
  readonly propModelId: string;
  readonly assetId: string;
  readonly hand: "left" | "right";
}

type CacheEntry = StudioBg3dModelCacheEntryIdentity & {
  readonly record: { readonly id: string; readonly contentHash: string };
  readonly root: Object3D;
  readonly normalizationScale?: number;
};

interface HandPropHost extends Pick<StudioBg3dModelImportActionsContext, "physicsRuntimeSourceRef" | "commitImmediateHistoryTransition"> {
  readonly replaceCanonicalDocumentState: (mutation: { customModels: BgCustomModelInstance[] }) => void;
  readonly modelRootCacheRef: { readonly current: ReadonlyMap<string, CacheEntry> };
  readonly backend?: StudioBg3dMaterialBackend | "webgl2";
  readonly readyCloneIds?: ReadonlySet<string>;
  readonly failedCloneIds?: ReadonlySet<string>;
  readonly effectivelyVisibleLayerIds?: ReadonlySet<string>;
  readonly blocked: boolean;
}

const characters = new Set(WEBTOON_STAGE_CAST.flatMap(name =>
  (["desktop", "mobile"] as const).map(profile => "sha256:" + webtoonStageModel(name, profile).sha256)));

function editable(h: HandPropHost, model: BgCustomModelInstance, storageId: string) {
  const { id, constraints } = model;
  if (model.modelId !== storageId || !storageId.trim() || model.parentId != null || model.linkedSourceId
    || model.animation || constraints?.enabled && (constraints.aims.length || constraints.twoBoneIks.length)
    || h.readyCloneIds?.has(id) === false || h.failedCloneIds?.has(id) || h.effectivelyVisibleLayerIds?.has(id) === false
    || !isWithinWorldBounds(model.position) || !isFiniteVec3(model.rotation) || !isFiniteVec3(model.scale)
    || !model.scale.every(value => value > 0 && value === model.scale[0])) return null;
  const entry = readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, storageId, h.backend);
  const root = entry?.root;
  if (!root || !(root.scale.x >= 0.001 && root.scale.x <= 1000) || root.scale.x !== root.scale.y || root.scale.x !== root.scale.z
    || entry.normalizationScale !== undefined && entry.normalizationScale !== root.scale.x
    || root.position.lengthSq() > 1e-12 || Math.abs(root.quaternion.w) < 1 - 1e-8) return null;
  return entry;
}

function samePlacement(before: BgCustomModelInstance, after: BgCustomModelInstance) {
  const near = (a: readonly number[], b: readonly number[]) => a.every((value, i) => Math.abs(value - b[i]) < 1e-7);
  return near(before.position, after.position) && near(before.rotation, after.rotation) && near(before.scale, after.scale)
    && before.pose?.joints.length === after.pose?.joints.length && (before.pose?.joints.every((joint, i) => {
      const changed = after.pose?.joints[i];
      return changed?.jointKey === joint.jointKey && near(joint.rotationOffset, changed.rotationOffset);
    }) ?? true);
}

/** 한 컷의 팔·손가락·소품을 같은 정본에 기록한다. 원고를 다시 열 때 임시 소켓은 필요 없다. */
export function commitStageHandProp(h: HandPropHost, request: StageHandPropRequest): boolean {
  const { actorId, actorModelId, propId, propModelId, assetId, hand } = request;
  const kind = assetId === "meshy-prop-handheld-smartphone" ? "phone" : assetId === "meshy-prop-iced-coffee-cup" ? "cup" : null;
  if (h.blocked || !kind || actorId === propId || (hand !== "left" && hand !== "right")
    || !h.modelRootCacheRef?.current || !h.commitImmediateHistoryTransition || !h.replaceCanonicalDocumentState) return false;
  const live = h.physicsRuntimeSourceRef.current;
  const ids = new Set([actorId, propId]);
  if (stageLiveSelectionIssue(live, ids)
    || [...live.customModels, ...live.primitives].some(model => model.parentId && ids.has(model.parentId))) return false;
  const actor = live.customModels.find(model => model.id === actorId);
  const prop = live.customModels.find(model => model.id === propId);
  if (!actor || !prop || actor.rotation[0] !== 0 || actor.rotation[2] !== 0
    || actor.pose && (!actor.pose.enabled || actor.pose.weight !== 1)) return false;
  const person = editable(h, actor, actorModelId);
  const object = editable(h, prop, propModelId);
  const entry = STUDIO_STAGE_MESHY_PROP_PACK.find(asset => asset.id === assetId);
  if (!person || !object || !entry || !characters.has(person.record.contentHash)
    || "sha256:" + entry.sha256 !== object.record.contentHash) return false;
  // 단독 반입 시 2m로 자동 확대된 소품만 원래 크기로 되돌린다. 사용자의 조절값은 보존한다.
  const placed = prop.scale[0] === 1 && object.root.scale.x > 5
    ? { ...prop, scale: resolveStudioBg3dMetricInstanceScale("authored-metres", object) } : prop;
  const pair = planStageHandPropPose(person.root, actor, placed, kind, hand, object.root.scale.x);
  if (!pair || !isWithinWorldBounds(pair[1].position) || h.physicsRuntimeSourceRef.current !== live) return false;
  if (samePlacement(actor, pair[0]) && samePlacement(prop, pair[1])) return true;
  const next = live.customModels.map(model => model === actor ? pair[0] : model === prop ? pair[1] : model);
  h.commitImmediateHistoryTransition(live.primitives, next, live.document, createStudioBg3dHistorySnapshot(live), {
    commandId: "studio.bg3d.hand.prop", label: kind === "phone" ? "휴대폰 쥐기" : "아이스 커피 들기",
  });
  h.replaceCanonicalDocumentState({ customModels: next });
  return true;
}
