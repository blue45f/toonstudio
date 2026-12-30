import { Box3, Euler, Group, Matrix4, Quaternion, SkinnedMesh, Vector3, type Object3D } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { expect, vi } from "vitest";

import { computeAutoFitScale, createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { commitStudioBg3dHistoryTransition, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dGlbAttachment, STUDIO_BG3D_GLB_MIME } from "./studio-bg3d-scene-document";
import { calculateStudioBg3dThreeReparentTransform } from "./studio-bg3d-three-hierarchy";
import type { StageHandPropRequest } from "./studio-stage-hand-prop";
import { STUDIO_STAGE_VERIFIED_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

export const phone = "meshy-prop-handheld-smartphone", cup = "meshy-prop-iced-coffee-cup";
export const bouquet = "webtoon-peony-bouquet";

// Node에서는 텍스처만 비워 두고 실제 좌표·바인드 행렬과 런타임의 2m 정규화를 재현한다.
export async function asset(source: { assetUrl: string; sha256: string } | string, id: string) {
  const entry = typeof source === "string" ? STUDIO_STAGE_VERIFIED_PROP_PACK.find(e => e.id === source) : source;
  if (!entry) throw new Error("손에 들 소품을 찾지 못했어요.");
  const { root, byteLength } = await loadStageMesh(entry.assetUrl);
  const size = new Box3().setFromObject(root, true).getSize(new Vector3());
  const normalizationScale = computeAutoFitScale(size.toArray());
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const contentHash = `sha256:${entry.sha256}` as const;
  const model = createBgCustomModelInstance(id, 0);
  model.scale.fill(1 / normalizationScale);
  const attachment = normalizeStudioBg3dGlbAttachment({
    id: "attachment-" + id, name: id + ".glb", source: "local-library", byteSize: byteLength, hash: contentHash,
    mime: STUDIO_BG3D_GLB_MIME, rights: { status: "owned", commercialUse: true, attributionRequired: false },
  });
  if (!attachment) throw new Error("소품 첨부를 만들 수 없어요.");
  return { model, attachment, root, record: { id, contentHash, byteSize: byteLength }, normalizationScale, runtimeVariant: studioBg3dModelRuntimeVariant("webgl") };
}

export async function setup(assetId: string, profile: "desktop" | "mobile") {
  const actor = await asset(webtoonStageModel(profile === "desktop" ? "hajun" : "miryeo", profile), "actor");
  const prop = await asset(assetId, "item");
  actor.model.position = [2.1, 0.45, -1.4];
  actor.model.rotation = [0, 0.83, 0];
  prop.model.position = [1.2, 0.85, -1.9];
  if (assetId === phone || assetId === bouquet) prop.model.scale.fill(1);
  const original = { customModels: [actor.model, prop.model], primitives: [], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT };
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  const commit = vi.fn<StudioBg3dEditorHostBag["commitImmediateHistoryTransition"]>(
    (primitives, customModels, document, before, options) => {
      if (!before) throw new Error("장면 변경 이전 상태가 필요해요.");
      commitStudioBg3dHistoryTransition(refs, {
        before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }), commandId: options?.commandId,
      });
    });
  const cache = new Map([actor, prop].map(item => [studioBg3dModelCacheKey(item.model.modelId, "webgl"), item]));
  const physicsRuntimeSourceRef = { current: original };
  const host = {
    blocked: false, physicsRuntimeSourceRef, modelRootCacheRef: { current: cache }, commitImmediateHistoryTransition: commit,
    replaceCanonicalDocumentState: vi.fn(({ customModels }: { customModels: BgCustomModelInstance[] }) => {
      physicsRuntimeSourceRef.current = { ...original, customModels };
    }),
  };
  const request: StageHandPropRequest = {
    actorId: actor.model.id, actorModelId: actor.model.modelId, propId: prop.model.id, propModelId: prop.model.modelId, assetId, hand: "left",
  };
  return { actor, prop, original, refs, host, request };
}

export function inspect(root: Object3D, actor: BgCustomModelInstance, attached: BgCustomModelInstance, hand: string, assetId: string) {
  expect(attached.parentId).toBe(actor.id);
  expect(attached.handGrip?.side).toBe(hand);
  const prop = calculateStudioBg3dThreeReparentTransform([actor, attached], attached.id, null);
  if (!prop) throw new Error("손 소품의 공간 좌표가 없어요.");
  const copy = clone(root), group = new Group();
  group.rotation.set(...actor.rotation);
  group.position.fromArray(actor.position);
  group.scale.fromArray(actor.scale);
  createStudioBg3dThreePoseController(copy).applyFromRestPose(actor.pose);
  group.add(copy);
  group.updateMatrixWorld(true);
  const meshes: SkinnedMesh[] = [];
  copy.traverse(node => { if (node instanceof SkinnedMesh) meshes.push(node); });
  const [mesh] = meshes;
  const rotation = new Quaternion().setFromEuler(new Euler(...prop.rotation));
  const local = new Matrix4().makeRotationFromQuaternion(rotation).setPosition(...prop.position).invert();
  if (assetId === phone) {
    const front = new Vector3(0, 0, 1).applyQuaternion(rotation);
    const body = new Vector3(...actor.position).sub(new Vector3(...prop.position)).setY(0).normalize();
    expect(front.dot(body)).toBeGreaterThan(0.48);
    expect(front.y).toBeGreaterThan(0.3);
  } else if (assetId === bouquet) {
    const facing = rotation.clone().premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -actor.rotation[1]));
    const axis = new Vector3(0, 1, 0).applyQuaternion(facing);
    expect(axis.y).toBeGreaterThan(0.9);
    expect(axis.z).toBeGreaterThan(0.1);
    expect(axis.x * (hand === "left" ? 1 : -1)).toBeGreaterThan(0);
    expect(new Vector3(0, 0, 1).applyQuaternion(facing).z).toBeGreaterThan(0.9);
  } else {
    expect(new Vector3(0, 1, 0).applyQuaternion(rotation).y).toBeCloseTo(1);
  }
  const prefix = hand === "left" ? "LeftHand" : "RightHand";
  const names = mesh.skeleton.bones.map(b => b.name.split(prefix)[1]);
  const indices = mesh.geometry.getAttribute("skinIndex"), weights = mesh.geometry.getAttribute("skinWeight");
  const v = new Vector3(), contacts = new Set<string>();
  for (let i = 0; i < indices.count; i++) {
    let strongest = 0, digit: string | undefined;
    for (let j = 0; j < 4; j++) {
      const value = weights.getComponent(i, j);
      if (value <= strongest) continue;
      strongest = value;
      digit = names[indices.getComponent(i, j)]?.replace(/\d/u, "");
    }
    if (!digit) continue;
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).applyMatrix4(local);
    if (assetId === bouquet ? v.y < 0.035 || v.y > 0.14 : v.y < 0 || v.y > (assetId === phone ? 0.155 : 0.13)) continue;
    const distance = assetId === phone ? Math.max(Math.abs(v.x) - 0.036, Math.abs(v.z) - 0.004)
      : Math.hypot(v.x, v.z) - (assetId === bouquet ? 0.03 : 0.031 + 0.098 * v.y);
    if (Math.abs(distance) < 0.008) contacts.add(digit);
  }
  expect(contacts.has("Thumb")).toBe(true);
  expect(contacts.size).toBeGreaterThanOrEqual(4);
}
