import { Euler, Vector3, type Object3D } from "three";

import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import { readDrawingFigure, type DrawingFigure, type DrawingPalmContact } from "../scene-3d/studio-mannequin-stage-descriptor";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { parseStudioGeneric3dWorkflowMetadata } from "../workspace/generic-3d-workflow-metadata";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import type { StudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";
import { matchDrawingPalms, type DrawingContactActor } from "./studio-stage-drawing-contact";
import { transferDrawingPose } from "./studio-stage-drawing-pose";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { readStageRecastRoot, type StageRecastCache } from "./studio-stage-recast-target";
import { stageLiveSelectionIssue } from "./studio-stage-selection";

type Model = BgCustomModelInstance;
type Attachments = ReadonlyMap<string, StudioBg3dModelAttachment>;
export type DrawingHistoryHost = StageRecastCache & Pick<StudioBg3dModelImportActionsContext,
  "physicsRuntimeSourceRef" | "historyRef" | "historyCommandTimelineRef" | "canRecastStageFamily">;

function unchanged(before: Model, after?: Model): after is Model {
  return !!after && before.id === after.id && before.modelId === after.modelId
    && !after.parentId && !after.linkedSourceId && !after.handGrip && !after.animation && !after.constraints
    && !after.locked && after.visible !== false && !after.billboard
    && jsonStructuresEqual(before.pose, after.pose) && jsonStructuresEqual(before.morph, after.morph)
    && jsonStructuresEqual(before.position, after.position) && jsonStructuresEqual(before.rotation, after.rotation)
    && jsonStructuresEqual(before.scale, after.scale);
}

function actor(scene: StudioBg3dHistorySnapshot, id: string) {
  const matches = scene.customModels.filter(model => model.id === id);
  return matches.length === 1 ? matches[0] : undefined;
}

// 첫 교체 명령은 두 자리의 파일 연결을 원고에 함께 기록한다. 같은 저장소 ID라도 원본이 바뀌면 적용하지 않는다.
function sameAttachment(scene: StudioBg3dHistorySnapshot, model: Model, files: Attachments) {
  const node = scene.document.nodes.find(item => item.id === model.id);
  const file = files.get(model.modelId);
  return node?.kind === "model" && file && node.attachmentId === file.id && scene.document.attachments.some(item =>
    item.id === file.id && item.hash === file.hash && item.byteSize === file.byteSize);
}

// 같은 인형 파일을 여러 번 배치할 수 있다. 실제로 한 번에 추가된 두 자리와 첫 교체 명령을 찾는다.
// 맨 앞은 체크포인트이고 states[i]는 history[i - 1]을 적용한 결과다. 실행 취소 뒤의 미래 이력은 제외한다.
function previousDrawing(ctx: DrawingHistoryHost, id: string, files: Attachments) {
  const states = ctx.historyRef?.current;
  const timeline = ctx.historyCommandTimelineRef?.current;
  if (!states || !timeline || timeline.cursor < 2) return null;
  const { cursor, history, state } = timeline.readSnapshot();
  if (states.length !== history.length + 1 || !states[cursor]) return null;
  const start = states.findIndex((scene, i) => i <= cursor && scene.customModels.some(model => model.id === id));
  if (start < 1 || history[start - 1].commandId !== "studio.bg3d.model.import") return null;
  const earlier = new Set(states[start - 1].customModels.map(model => model.id));
  const added = states[start].customModels.filter(model => !earlier.has(model.id));
  const drawing = added.find(model => model.id !== id);
  const second = added.find(model => model.id === id);
  if (added.length !== 2 || !drawing || !second || drawing.modelId === second.modelId
    || drawing.pose || second.pose || drawing.morph || second.morph) return null;

  let dressed: Model | undefined;
  for (let i = start; i <= cursor; i++) {
    const first = actor(states[i], drawing.id);
    if (!first || !unchanged(second, actor(states[i], id))) return null;
    if (!dressed && first.modelId !== drawing.modelId) {
      if (history[i - 1].commandId !== "studio.bg3d.model.recast" || !first.pose?.enabled || first.pose.weight !== 1
        || !sameAttachment(states[i], first, files) || !sameAttachment(states[i], second, files)) return null;
      dressed = first;
    }
    if (!unchanged(dressed ?? drawing, first)) return null;
  }
  // 뷰포트의 편집이 아직 다음 이력으로 기록되지 않았을 수도 있다.
  const live = ctx.physicsRuntimeSourceRef.current;
  const first = actor(live, drawing.id);
  if (!dressed || !unchanged(dressed, actor(state, drawing.id)) || !unchanged(second, actor(state, id))
    || !unchanged(dressed, first) || !unchanged(second, actor(live, id))) return null;
  const ids = new Set([drawing.id, id]);
  if (!ctx.canRecastStageFamily?.([...ids]) || stageLiveSelectionIssue(live, ids)
    || [...live.customModels, ...live.primitives].some(node =>
      (node.parentId && ids.has(node.parentId)) || (node.linkedSourceId && ids.has(node.linkedSourceId)))) return null;
  return { drawing, first, second };
}

function contactActor(
  source: Model, from: Object3D, model: Model, root: Object3D, palm: DrawingPalmContact,
): DrawingContactActor | null {
  if (from.parent || root.parent || from.position.lengthSq() || Math.abs(from.quaternion.w) !== 1
    || source.rotation[0] || source.rotation[2]) return null;
  const scale = new Vector3(...source.scale).multiply(from.scale);
  if (!(scale.x > 0) || scale.x !== scale.y || scale.x !== scale.z) return null;
  // 인형의 원래 방향은 이미 GLB 정점과 접점에 들어 있다. 장면에서 더한 회전만 적용한다.
  const rotation = new Euler(...source.rotation);
  const point = new Vector3(...palm.point).multiply(scale).applyEuler(rotation).add(new Vector3(...source.position));
  const normal = new Vector3(...palm.normal).applyEuler(rotation).normalize();
  return { model, root, side: palm.side, point, normal };
}

/** 첫 배역을 다시 건드릴 근거가 없으면 선택한 인형만 입힌다. */
export function matchPreviousDrawing(ctx: DrawingHistoryHost, input: {
  readonly next: Model;
  readonly drawing: DrawingFigure;
  readonly from: Object3D;
  readonly to: Object3D;
  readonly attachments: Attachments;
  readonly storageIds: ReadonlyMap<string, string>;
}) {
  const { next, drawing, from, to, attachments, storageIds } = input;
  if (!drawing.palm) return null;
  const previous = previousDrawing(ctx, next.id, attachments);
  if (!previous) return null;
  const original = (model: Model, signed: boolean) => {
    const file = attachments.get(model.modelId);
    if (!file || storageIds.get(file.id) !== model.modelId || !!stageWebtoonActorForHash(file.hash) !== signed
      || parseStudioGeneric3dWorkflowMetadata(file)?.classification !== "character") return null;
    return readStageRecastRoot(ctx, model.modelId, file);
  };
  const source = original(previous.drawing, false);
  const target = original(previous.first, true);
  if (!source || !target) return null;
  try {
    const partner = readDrawingFigure(source);
    if (!partner?.palm || partner.id === drawing.id || partner.palm.side === drawing.palm.side
      || !jsonStructuresEqual(previous.first.pose, transferDrawingPose(partner, target))) return null;
    const first = contactActor(previous.drawing, source, previous.first, target, partner.palm);
    const second = contactActor(previous.second, from, next, to, drawing.palm);
    return first && second ? matchDrawingPalms(first, second) : null;
  } catch {
    // 상대 배역의 스킨이나 바인드 행렬을 읽을 수 없어도 선택한 인형의 교체는 유효하다.
    return null;
  }
}
