import * as THREE from "three";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createDefaultStudioBg3dSceneDocument, normalizeStudioBg3dGlbAttachment } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { collectStudioBg3dMaterialRows } from "./studio-bg3d-material-editing-plan";
import { stampStudioBg3dMaterialSources } from "./studio-bg3d-material-slots";

export function materialRoot() {
  const root = new THREE.Group(), group = new THREE.Group();
  const shared = new THREE.MeshStandardMaterial({ color: "#884422" }), distinct = new THREE.MeshStandardMaterial({ color: "#228844" });
  shared.name = distinct.name = "같은 이름";
  const multi = new THREE.Mesh(new THREE.BoxGeometry(), [shared, distinct]); multi.name = "표면";
  const single = new THREE.Mesh(new THREE.BoxGeometry(), shared); single.name = "표면";
  group.add(multi); root.add(group, single);
  stampStudioBg3dMaterialSources(root, new Map([[shared, { materials: 0 }], [distinct, { materials: 1 }]]));
  return { root, shared, distinct, multi, single };
}
export function materialFixture() {
  const a = materialRoot(), b = materialRoot();
  const makeAttachment = (id: string, hash: string) => {
    const attachment = normalizeStudioBg3dGlbAttachment({ id, name: "같은파일.glb", hash, byteSize: 1_024,
      mime: "model/gltf-binary", source: "local-library", rights: { status: "owned", commercialUse: true, attributionRequired: false } });
    if (!attachment) throw new Error("재질 시험 첨부 파일 오류");
    return attachment;
  };
  const attachmentA = makeAttachment("asset-a", `sha256:${"a".repeat(64)}`), attachmentB = makeAttachment("asset-b", `sha256:${"b".repeat(64)}`);
  const models: BgCustomModelInstance[] = ["first", "second", "different-asset"].map((id, index) => ({
    id, name: "같은 물체", modelId: index < 2 ? "stored-a" : "stored-b", position: [index, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
  }));
  const attachments = new Map([["stored-a", attachmentA], ["stored-b", attachmentB]]);
  const sources = new Map([[attachmentA.hash, a.root], [attachmentB.hash, b.root]]);
  const document = adaptStudioBg3dRuntimeToDocument({ primitives: [], customModels: models,
    baseDocument: createDefaultStudioBg3dSceneDocument(), attachmentByStorageModelId: attachments }).document;
  const rows = collectStudioBg3dMaterialRows(document, sources), target = rows[0];
  if (!target) throw new Error("재질 표면 시험 자료 없음");
  const dispose = () => { for (const source of [a, b]) { source.shared.dispose(); source.distinct.dispose(); source.multi.geometry.dispose(); source.single.geometry.dispose(); } };
  return { a, b, models, attachments, sources, document, rows, target, attachmentA, attachmentB, dispose };
}
export const MATERIAL_TEST_PNG = { dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", width: 1, height: 1 };
