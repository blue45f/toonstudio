import * as THREE from "three";
import { afterEach, describe, expect, it } from "vitest";
import { createStudioBg3dEditableThreeClone } from "../workspace/background-3d-model";
import { usesStudioBg3dSurfaceMaterialEditing } from "../contracts/studio-bg3d-material-dependencies";
import { DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { collectStudioBg3dMaterialRows, planStudioBg3dMaterialEdit } from "./studio-bg3d-material-editing-plan";
import { applyStudioBg3dSurfaceMaterials } from "./studio-bg3d-material-application";
import { hydrateStudioBg3dDocumentToRuntime, adaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { materialFixture } from "./studio-bg3d-material-editing.test-fixture";
import { resolveStudioBg3dMaterialMesh } from "./studio-bg3d-material-slots";
import { planStudioBg3dSceneEntityRemoval } from "./studio-bg3d-scene-removal";

const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); });
function fixture() {
  const f = materialFixture(); cleanups.push(f.dispose);
  const settings = { ...DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, colorMode: "replace", color: "#ff2255", colorStrength: 1,
    roughness: 0.25, metalness: 0.6 } satisfies typeof DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE;
  const document = { ...f.document, nodes: f.document.nodes.map((node) => node.id === "first" ? { ...node, materialOverride: settings } : node) };
  const rows = collectStudioBg3dMaterialRows(document, f.sources), target = rows.find((row) => row.key === f.target.key);
  if (!target) throw new Error("기존 인스턴스 재질 없음");
  return { ...f, document, rows, target, settings };
}
function firstMaterial(root: THREE.Object3D): THREE.MeshStandardMaterial {
  const mesh = resolveStudioBg3dMaterialMesh(root, [0, 0]);
  if (!mesh) throw new Error("표면 없음");
  const material: THREE.Material | undefined = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  if (!(material instanceof THREE.MeshStandardMaterial)) throw new Error("PBR 표면 없음");
  return material;
}
describe("기존 물체 재질과 표면 편집의 연결", () => {
  it("물체 재질을 인스턴스 ID로 추출하여 현재 색·PBR을 유지하고 같은 파일의 다른 물체와 공유를 추정하지 않는다", async () => {
    const f = fixture();
    expect(f.target.definition.id).toBe(`instance:${"a".repeat(64)}:first:gltf:0`);
    expect(f.target.definition.settings).toEqual(f.settings);
    const sibling = f.rows.find((row) => row.nodeId === "second"); if (!sibling) throw new Error("둘째 표면 없음");
    expect(sibling.definition.id).not.toBe(f.target.definition.id);
    const unique = planStudioBg3dMaterialEdit(f.document, f.sources, { type: "unique", target: f.target });
    const node = unique.document.nodes.find((value) => value.id === "first"); if (!node || node.kind !== "model") throw new Error("모델 없음");
    const clone = await createStudioBg3dEditableThreeClone(f.a.root); cleanups.push(clone.dispose); clone.applyMaterialOverride(f.settings);
    const before = firstMaterial(clone.root).color.clone();
    const applied = applyStudioBg3dSurfaceMaterials({ root: clone.root, sourceRoot: f.a.root, attachmentHash: f.attachmentA.hash, instance: node,
      bindings: node.materialSlots, editing: unique.document.materialEditing, sources: f.sources, images: new Map() }); cleanups.push(applied.dispose);
    expect(firstMaterial(clone.root).color.equals(before)).toBe(true);
    expect(firstMaterial(clone.root)).toMatchObject({ roughness: 0.25, metalness: 0.6 });
    expect(f.a.shared.color.getHexString()).toBe("884422");
  });
  it("칠한 인스턴스 재질을 공유 편집·저장하고 원래 물체를 지워도 칠한 표면과 원본 의존성을 보존한다", () => {
    const f = fixture(), destination = f.rows.find((row) => row.nodeId === "different-asset"); if (!destination) throw new Error("대상 없음");
    const painted = planStudioBg3dMaterialEdit(f.document, f.sources, { type: "paint", target: destination, material: f.target.definition });
    const edited = planStudioBg3dMaterialEdit(painted.document, f.sources, { type: "edit", target: f.target,
      definition: { ...f.target.definition, settings: { ...f.settings, color: "#112233" } } });
    expect(edited.affectedNodeIds).toEqual(["first", "different-asset"]);
    const runtime = hydrateStudioBg3dDocumentToRuntime({ document: edited.document, storageModelIdByAttachmentId: new Map([["asset-a", "stored-a"], ["asset-b", "stored-b"]]) });
    const saved = adaptStudioBg3dRuntimeToDocument({ ...runtime, baseDocument: edited.document, attachmentByStorageModelId: f.attachments });
    expect(saved.serialized).toBe(serializeStudioBg3dSceneDocument(edited.document));
    const removed = planStudioBg3dSceneEntityRemoval({ snapshot: { ...runtime, document: edited.document }, entityIds: new Set(["first", "second"]) });
    if (!removed.ok) throw new Error("삭제 계획 실패");
    expect(removed.snapshot.document.materialEditing?.definitions[0]?.id).toBe(f.target.definition.id);
    expect(removed.snapshot.document.attachments.map(({ hash }) => hash)).toContain(f.attachmentA.hash);
    expect(collectStudioBg3dMaterialRows(removed.snapshot.document, f.sources).find((row) => row.key === destination.key)?.definition.settings.color).toBe("#112233");
  });
  it("원본 공유 재질 편집은 독립 인스턴스 override를 덮지 않으며 렌더에도 같은 ID 규칙을 적용한다", async () => {
    const f = fixture(), raw = f.rows.find((row) => row.nodeId === "second"); if (!raw) throw new Error("원본 공유 표면 없음");
    const edited = planStudioBg3dMaterialEdit(f.document, f.sources, { type: "edit", target: raw,
      definition: { ...raw.definition, settings: { ...raw.definition.settings, roughness: 0.8 } } });
    expect(edited.affectedNodeIds).toEqual(["second"]);
    const clone = await createStudioBg3dEditableThreeClone(f.a.root); cleanups.push(clone.dispose); clone.applyMaterialOverride(f.settings);
    const applied = applyStudioBg3dSurfaceMaterials({ root: clone.root, sourceRoot: f.a.root, attachmentHash: f.attachmentA.hash, instance: f.target.node,
      editing: edited.document.materialEditing, sources: f.sources, images: new Map() }); cleanups.push(applied.dispose);
    expect(applied.appliedSlots).toBe(0); expect(firstMaterial(clone.root).roughness).toBe(0.25);
    expect(usesStudioBg3dSurfaceMaterialEditing(edited.document.materialEditing, f.target.node, f.attachmentA.hash)).toBe(false);
    expect(usesStudioBg3dSurfaceMaterialEditing(edited.document.materialEditing, raw.node, f.attachmentA.hash)).toBe(true);
  });
  it("기존 반투명 override의 고유화는 모양을 유지하고 인스턴스 ID의 다른 원본 위장은 strict parser에서 거부한다", () => {
    const f = fixture(), document = { ...f.document, nodes: f.document.nodes.map((node) => node.id === "first"
      ? { ...node, materialOverride: { ...f.settings, opacityMultiplier: 0.5 } } : node) };
    const row = collectStudioBg3dMaterialRows(document, f.sources).find((value) => value.key === f.target.key); if (!row) throw new Error("반투명 표면 없음");
    expect(row.supportsOpacity).toBe(true);
    const unique = planStudioBg3dMaterialEdit(document, f.sources, { type: "unique", target: row });
    expect(unique.document.materialEditing?.definitions[0]?.settings.opacityMultiplier).toBe(0.5);
    const edited = planStudioBg3dMaterialEdit(document, f.sources, { type: "edit", target: row, definition: row.definition });
    const wrongId = { ...row.definition, id: row.definition.id.replace("first:gltf:0", "first:gltf:1") };
    expect(parseStudioBg3dSceneDocument(JSON.stringify({ ...edited.document, materialEditing: { version: 1, definitions: [wrongId] } }))).toBeNull();
  });
});
