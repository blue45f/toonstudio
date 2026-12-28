import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { BgPrimitive } from "../studio-background-3d-primitives";
import { CERAMIC_SHELVES, matchesAttributedPropRights } from "../contracts/studio-bg3d-attributed-props";
import { usesStudioBg3dSurfaceMaterialEditing } from "../contracts/studio-bg3d-material-dependencies";
import { parseStudioGeneric3dWorkflowMetadata } from "../workspace/generic-3d-workflow-metadata";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { studioBg3dAssistantLocationId } from "./studio-bg3d-assistant-location";
import { getStudioBg3dBundledAssetKind, getStudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-catalog";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { planStudioBg3dSceneEntityRemoval, type StudioBg3dLiveSceneSnapshot } from "./studio-bg3d-scene-removal";
import { protectedStageReplacementIds, type StudioStageTemplateSwitch } from "./studio-bg3d-selected-model-replacement";
import { collectStudioBg3dTemplateInstances, parseStudioBg3dTemplateInstanceNodeId } from "./studio-bg3d-template-instance";
import { captureStageTemplateMembers, matchesStagePlacement, type StageTemplateMemberSources } from "./studio-stage-template-members";
import { fillStudioStageTemplateBackdrop, fitStudioStageBackdrop, studioLocationSky, type StudioStageSettingSky } from "./studio-stage-setting-backdrop";
import { WEBTOON_STAGE_SCENES, webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { CERAMIC_WORKSHOP, WORKSHOP_SCENE } from "./studio-stage-workshop";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";

export type StudioBg3dTemplateSources = Partial<Pick<StudioBg3dEditorHostBag,
  "attachmentByStorageModelIdRef" | "storageModelIdByAttachmentIdRef" | "genericModelClassifications"
  | "modelLibrary" | "sharedCharacters" | "failedCloneIds" | "readyCloneIds"
>>;

// 장면의 첫 모델만 장소다. 같은 묶음의 의자·자판기·반려동물은 함께 지우지 않는다.
// 같은 GLB를 공유하는 장면도 소품 구성·하늘·카메라는 다를 수 있다.
type StudioSetting = { entry: ReturnType<typeof webtoonStageModel>; scene: typeof WEBTOON_STAGE_SCENES[number] };
const settings = new Map<string, StudioSetting[]>();
for (const scene of WEBTOON_STAGE_SCENES) {
  for (const profile of ["desktop", "mobile"] as const) {
    const entry = webtoonStageModel(scene.members[0].model, profile);
    const hash = "sha256:" + entry.sha256;
    const candidates = settings.get(hash) ?? [];
    if (!candidates.some(candidate => candidate.scene.id === scene.id)) settings.set(hash, [...candidates, { entry, scene }]);
  }
}

// 공방 첫인사는 빈 장면 전용이다. 교체할 원래 장소로만 인정하고 새 장소 후보에는 넣지 않는다.
function placedSettings(hash: string) {
  return hash === CERAMIC_SHELVES.sha256 ? [{ entry: CERAMIC_WORKSHOP, scene: WORKSHOP_SCENE }] : settings.get(hash);
}

/** 별칭이나 파일명으로 배경을 추측하지 않는다. 검증된 장소가 둘 이상이면 선택을 대신하지 않는다. */
function currentSetting(live: StudioBg3dLiveSceneSnapshot, host: StudioBg3dTemplateSources, onAdjusted?: (name: string) => void) {
  let target: { id: string; sky?: StudioStageSettingSky } | undefined;
  const nodes = new Map(live.document.nodes.map(node => [node.id, node]));
  const attachments = new Map(live.document.attachments.map(item => [item.id, item]));
  for (const model of live.customModels) {
    const { id, modelId } = model;
    const node = nodes.get(id);
    const saved = node?.kind === "model" ? attachments.get(node.attachmentId) : undefined;
    const file = host.attachmentByStorageModelIdRef?.current.get(modelId);
    const candidates = file && placedSettings(file.hash);
    const stage = candidates?.find(item => item.scene.id === model.stagePlacement?.sceneId);
    const asset = file?.source === "bundled" || saved?.source === "bundled" ? getStudioBg3dEnvironmentAsset(modelId) : null;
    const room = asset && asset.id === modelId && getStudioBg3dBundledAssetKind(modelId) === "environment"
      ? studioLocationSky(asset) : undefined;
    if (saved && (candidates || room || placedSettings(saved.hash))
      && (!file || saved.hash !== file.hash || saved.byteSize !== file.byteSize || saved.source !== file.source)) return null;
    if (candidates) {
      // 같은 장소 파일도 소품으로 직접 넣을 수 있다. 자동으로 배치한 원본만 교체한다.
      if (!model.stagePlacement && !(node?.kind === "model" && node.stagePlacement)) continue;
      if (!stage || model.stagePlacement?.ownerId !== id) return null;
    }
    if (!stage && !room) continue;
    if (!file) return null;
    const row = host.modelLibrary?.filter(item => item.id === modelId) ?? [];
    if (target || model.handGrip || parseStudioBg3dTemplateInstanceNodeId(id)
      || host.sharedCharacters?.some(actor => actor.elementId === id)
      || host.storageModelIdByAttachmentIdRef?.current.get(file.id) !== modelId
      || host.failedCloneIds?.has(id) || host.readyCloneIds?.has(id) === false
      || row.length > 1 || row[0] && (!row[0].canUse || row[0].byteSize !== file.byteSize
        || row[0].contentHash && row[0].contentHash !== file.hash)
      || node && (node.kind !== "model" || node.attachmentId !== file.id)
      || protectedStageReplacementIds(live, true).has(id)
      || usesStudioBg3dSurfaceMaterialEditing(live.document.materialEditing, model, file.hash)) return null;
    if (stage) {
      const sourceMatches = stage.scene.id === WORKSHOP_SCENE.id
        ? file.source === "bundled" && modelId === CERAMIC_SHELVES.id && matchesAttributedPropRights(file.rights, CERAMIC_SHELVES)
          && (!saved || matchesAttributedPropRights(saved.rights, CERAMIC_SHELVES))
        : file.source === "local-library";
      if (stage.entry.kind !== "stage-prop" || !sourceMatches
        || file.rights.status !== (stage.entry.rightsLicenseTier === "CC0-1.0" ? "public-domain" : "licensed")
        || file.byteSize !== stage.entry.byteLength || file.rights.licenseName !== stage.entry.rightsLicenseTier
        || host.genericModelClassifications?.get(modelId) !== "prop"
        || parseStudioGeneric3dWorkflowMetadata(file)?.classification !== "prop") return null;
      if (!matchesStagePlacement(model, stage.scene.id)) {
        onAdjusted?.(model.name?.trim() || file.name);
        return null;
      }
      if (node && (node.kind !== "model" || !matchesStagePlacement(node, stage.scene.id))) return null;
    } else if (!asset || file.hash !== asset.sha256 || file.byteSize !== asset.byteSize) return null;
    target = { id, sky: stage?.scene ?? room };
  }
  return target;
}

export interface StudioBg3dCatalogTemplateSwitchPlan {
  readonly insertionOffset: number;
  readonly removedNodeIds: ReadonlySet<string>;
  readonly occupiedNodeIds: ReadonlySet<string>;
  readonly retainedPrimitives: readonly BgPrimitive[];
  readonly retainedCustomModels: readonly BgCustomModelInstance[];
  readonly document?: StudioBg3dSceneDocument;
}

type TemplateImportHost = StageTemplateMemberSources & Pick<StudioBg3dEditorHostBag,
  "physicsRuntimeSourceRef" | "selectedIdsRef" | "sharedStageUpdateBlockedReason"
>;

/** 도형으로 만든 장소 한 곳만 교체한다. 다운로드·저장 중 원고나 선택이 바뀌면 추가로 전환하지 않는다. */
export function captureStageTemplateSwitch(
  readHost: () => TemplateImportHost | null, instanceId: string, models: readonly StageSpawnSpec[],
): StudioStageTemplateSwitch | null {
  const host = readHost();
  const first = models[0];
  const candidates = first && settings.get("sha256:" + first.entry.sha256);
  if (!host || !first?.initialCamera || !candidates) return null;
  const live = host.physicsRuntimeSourceRef.current;
  const groups = collectStudioBg3dTemplateInstances(live.primitives, live.customModels).filter(item => item.sourceKind === "catalog");
  const group = groups[0];
  if (groups.length !== 1 || !group || group.id !== instanceId || group.hasDuplicateOrdinals
    || !studioBg3dAssistantLocationId(live.primitives)) return null;
  const match = candidates.flatMap(destination => {
    const { entry, scene } = destination;
    if (entry.kind !== "stage-prop" || first.entry.id !== entry.id || first.entry.byteLength !== entry.byteLength) return [];
    const members = captureStageTemplateMembers(live, host, scene, models);
    return members ? [{ destination, members }] : [];
  });
  if (match.length !== 1) return null;
  const [{ destination, members }] = match;
  const selected = [...host.selectedIdsRef.current];
  const castKeys = (source: TemplateImportHost) => JSON.stringify(source.sharedCharacters?.map(actor => [actor.elementId, actor.stageTransform]));
  const cast = castKeys(host);
  const templateScene = (snapshot: object) => {
    const current = readHost();
    if (!current || snapshot !== live || current.physicsRuntimeSourceRef.current !== live || current.sharedStageUpdateBlockedReason
      || current.selectedIdsRef.current.size !== selected.length || selected.some(id => !current.selectedIdsRef.current.has(id))
      || castKeys(current) !== cast || !members.isCurrent(current)) return null;
    const plan = planStudioBg3dCatalogTemplateSwitch({ ...live, sources: current });
    if (!plan?.document || plan.retainedCustomModels.length !== live.customModels.length
      || plan.removedNodeIds.size !== group.nodes.length || group.nodes.some(node => !plan.removedNodeIds.has(node.id))) return null;
    return { ...live, primitives: [...plan.retainedPrimitives], document: fillStudioStageTemplateBackdrop(plan.document, destination.scene) };
  };
  if (!templateScene(live)) return null;
  return {
    destination: { hash: "sha256:" + destination.entry.sha256, byteSize: destination.entry.byteLength },
    imports: members.imports,
    targets: group.nodes.map(node => ({ instanceId: node.id })), templateScene,
    isCurrent: (snapshot = live) => Boolean(templateScene(snapshot)),
  };
}

/** 교체할 공간만 한 번에 제거한다. 저장 원본과 모델 연결표는 되돌리기에 계속 사용한다. */
export function planStudioBg3dCatalogTemplateSwitch(input: {
  readonly primitives: readonly BgPrimitive[];
  readonly customModels: readonly BgCustomModelInstance[];
  readonly document?: StudioBg3dSceneDocument;
  readonly sources?: StudioBg3dTemplateSources;
  readonly onAdjustedSetting?: (name: string) => void;
}): StudioBg3dCatalogTemplateSwitchPlan | null {
  const instances = collectStudioBg3dTemplateInstances(input.primitives, input.customModels)
    .filter((instance) => instance.sourceKind === "catalog");
  const removedNodeIds = new Set(instances.flatMap((instance) =>
    instance.nodes.map((node) => node.id),
  ));

  if (instances.some(instance => instance.nodes.some(node => node.locked))
    || input.customModels.some(model => removedNodeIds.has(model.id))) return null;
  const live = input.document && { primitives: input.primitives, customModels: input.customModels, document: input.document };
  // 명시된 장소가 있으면 별도로 배치한 같은 카탈로그의 GLB도 작가의 소품이다.
  const setting = !instances.length && live && input.sources ? currentSetting(live, input.sources, input.onAdjustedSetting) : undefined;
  if (setting === null) return null;
  if (setting) removedNodeIds.add(setting.id);

  const retainedPrimitives = input.primitives.filter((primitive) => !removedNodeIds.has(primitive.id));
  const retainedCustomModels = input.customModels.filter((model) => !removedNodeIds.has(model.id));
  const retainedEntities = [...retainedPrimitives, ...retainedCustomModels];
  if (retainedEntities.some(entity => entity.parentId && removedNodeIds.has(entity.parentId)
    || entity.linkedSourceId && removedNodeIds.has(entity.linkedSourceId))) {
    return null;
  }
  let document: StudioBg3dSceneDocument | undefined;
  if (live && removedNodeIds.size) {
    const base = live.document;
    if (base.nodes.some(node => removedNodeIds.has(node.id) && node.locked)
      || base.output.objectScope?.nodeIds.some(id => removedNodeIds.has(id))
      || base.shots?.some(shot => shot.nodeVisibility?.some(item => removedNodeIds.has(item.nodeId))
        || shot.output?.objectScope?.nodeIds.some(id => removedNodeIds.has(id)))) return null;
    const removal = planStudioBg3dSceneEntityRemoval({ snapshot: live, entityIds: removedNodeIds });
    if (!removal.ok || removal.detachedEntityIds.size
      || removal.snapshot.document.materialEditing?.definitions.length !== base.materialEditing?.definitions.length) return null;
    document = {
      ...removal.snapshot.document,
      background: fitStudioStageBackdrop(base, setting?.sky, undefined),
    };
  }

  const occupiedNodeIds = new Set(retainedEntities.map((entity) => entity.id));
  const insertionOffset = instances.length > 0
    ? Math.min(...instances.map((instance) => instance.insertionOffset))
    : 0;

  return Object.freeze({
    document,
    insertionOffset,
    removedNodeIds,
    occupiedNodeIds,
    retainedPrimitives: Object.freeze(retainedPrimitives),
    retainedCustomModels: Object.freeze(retainedCustomModels),
  });
}
