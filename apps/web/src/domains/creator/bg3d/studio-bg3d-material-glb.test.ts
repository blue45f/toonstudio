import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioBg3dEditableThreeClone, loadVerifiedStudioBg3dGlbWithThree } from "../workspace/background-3d-model";
import { createSceneGlbFixture, disposeSceneGlbFixtures } from "./studio-bg3d-scene-glb.test-fixture";
import { collectStudioBg3dMaterialRows, planStudioBg3dMaterialEdit } from "./studio-bg3d-material-editing-plan";
import { applyStudioBg3dSurfaceMaterials } from "./studio-bg3d-material-application";
import { buildStudioBg3dSceneGlbGraph } from "./studio-bg3d-scene-glb-graph";
import { captureStudioBg3dSceneGlbSource } from "./studio-bg3d-scene-glb-source";
import { DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES, validateStudioBg3dGlb } from "./studio-bg3d-glb-validation";
import { DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE } from "./studio-bg3d-scene-document";

class ExportFileReader {
  result: ArrayBuffer | null = null;
  onloadend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readAsArrayBuffer(blob: Blob) { void blob.arrayBuffer().then((value) => { this.result = value; this.onloadend?.(); }, () => this.onerror?.()); }
}
const cleanups: (() => void)[] = [];
beforeEach(() => vi.stubGlobal("FileReader", ExportFileReader));
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); disposeSceneGlbFixtures(); vi.unstubAllGlobals(); });
function firstStandard(root: THREE.Object3D): THREE.MeshStandardMaterial {
  let result: THREE.MeshStandardMaterial | undefined;
  root.traverse((object) => { if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial && !result) result = object.material; });
  if (!result) throw new Error("실제 GLB PBR 재질 없음"); return result;
}
async function fixture() {
  const f = await createSceneGlbFixture();
  if (!f.entry || !f.record) throw new Error("검증된 모델 없음");
  const sourceRoot = f.entry.root, sources = new Map([[f.record.contentHash, sourceRoot]]);
  const document = { ...f.runtime.current.document, nodes: f.runtime.current.document.nodes.filter((node) => node.kind === "model") };
  const row = collectStudioBg3dMaterialRows(document, sources)[0];
  if (!row) throw new Error("실제 표면 없음");
  const source = { root: sourceRoot, animations: f.entry.animations, sourceBytes: new Uint8Array(await f.record.blob.arrayBuffer()) };
  return { ...f, document, row, sources, source, sourceRoot, hash: f.record.contentHash, modelRoots: new Map([[row.node.attachmentId, source]]) };
}
describe("편집 재질의 실제 GLB 내보내기", () => {
  it("기존 물체 override에서 고유화한 표면도 뷰포트와 GLB에 같은 색·PBR로 남긴다", async () => {
    const f = await fixture();
    const settings = { ...DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, colorMode: "replace", color: "#6688aa", colorStrength: 1,
      roughness: 0.7, metalness: 0.2 } satisfies typeof DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE;
    const document = { ...f.document, nodes: f.document.nodes.map((node) => ({ ...node, materialOverride: settings })) };
    const row = collectStudioBg3dMaterialRows(document, f.sources)[0]; if (!row) throw new Error("표면 없음");
    const plan = planStudioBg3dMaterialEdit(document, f.sources, { type: "unique", target: row });
    const node = plan.document.nodes[0]; if (!node || node.kind !== "model") throw new Error("모델 없음");
    const clone = await createStudioBg3dEditableThreeClone(f.sourceRoot); cleanups.push(clone.dispose); clone.applyMaterialOverride(settings);
    const application = applyStudioBg3dSurfaceMaterials({ root: clone.root, sourceRoot: f.sourceRoot, attachmentHash: f.hash, instance: node,
      bindings: node.materialSlots, editing: plan.document.materialEditing, sources: f.sources, images: new Map() }); cleanups.push(application.dispose);
    const graph = await buildStudioBg3dSceneGlbGraph({ document: plan.document, modelRoots: f.modelRoots });
    if (!graph.ok) throw new Error(`${graph.code}:${graph.reason}`); cleanups.push(graph.dispose);
    expect(firstStandard(clone.root).color.getHexString()).toBe("6688aa");
    expect(firstStandard(graph.scene).color.equals(firstStandard(clone.root).color)).toBe(true);
    expect(firstStandard(graph.scene)).toMatchObject({ roughness: 0.7, metalness: 0.2 });
  });
  it("뷰포트용 실제 Three 재질과 GLB 그래프·binary 재열기의 색상·PBR 값이 같다", async () => {
    const f = await fixture(), original = firstStandard(f.sourceRoot).color.clone();
    const plan = planStudioBg3dMaterialEdit(f.document, f.sources, { type: "edit", target: f.row,
      definition: { ...f.row.definition, settings: { ...f.row.definition.settings, colorMode: "replace", color: "#335577", colorStrength: 1, roughness: 0.3, metalness: 0.4 } } });
    const viewport = await createStudioBg3dEditableThreeClone(f.sourceRoot); cleanups.push(viewport.dispose);
    const applied = applyStudioBg3dSurfaceMaterials({ root: viewport.root, sourceRoot: f.sourceRoot, attachmentHash: f.hash,
      editing: plan.document.materialEditing, sources: f.sources, images: new Map() }); cleanups.push(applied.dispose);
    const graph = await buildStudioBg3dSceneGlbGraph({ document: plan.document, modelRoots: f.modelRoots });
    if (!graph.ok) throw new Error(`${graph.code}:${graph.reason}`); cleanups.push(graph.dispose);
    const visible = firstStandard(viewport.root), exported = firstStandard(graph.scene);
    expect(exported.color.equals(visible.color)).toBe(true); expect(exported.roughness).toBe(0.3); expect(exported.metalness).toBe(0.4);
    const bytes = await new GLTFExporter().parseAsync(graph.scene, { binary: true });
    if (!(bytes instanceof ArrayBuffer)) throw new Error("GLB binary 없음");
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hash = `sha256:${[...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
    const verified = await validateStudioBg3dGlb(bytes, { profile: "desktop", budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
      declared: { sha256: hash, byteSize: bytes.byteLength, mimeType: "model/gltf-binary" }, cumulative: { usedBytes: 0, maximumBytes: 100_000_000 } });
    if (!verified.ok) throw new Error(verified.code);
    const reopened = await loadVerifiedStudioBg3dGlbWithThree(verified, plan.document.budgets);
    if (!reopened.ok) throw new Error(reopened.code); cleanups.push(reopened.dispose);
    const material = firstStandard(reopened.root);
    expect(material.color.getHexString()).toBe("335577"); expect(material.roughness).toBe(0.3); expect(material.metalness).toBe(0.4);
    expect(firstStandard(f.sourceRoot).color.equals(original)).toBe(true);
  });
  it("GLB가 보존할 수 없는 wireframe과 blend+cutoff는 조용히 버리지 않고 내보내기를 실패시킨다", async () => {
    const f = await fixture();
    const wire = planStudioBg3dMaterialEdit(f.document, f.sources, { type: "edit", target: f.row,
      definition: { ...f.row.definition, settings: { ...f.row.definition.settings, wireframe: true } } });
    expect(await buildStudioBg3dSceneGlbGraph({ document: wire.document, modelRoots: f.modelRoots })).toMatchObject({ ok: false, reason: "wireframe-mesh-requires-edge-indices" });
    firstStandard(f.sourceRoot).transparent = true; firstStandard(f.sourceRoot).alphaTest = 0.2;
    const blend = planStudioBg3dMaterialEdit(f.document, f.sources, { type: "unique", target: f.row });
    expect(await buildStudioBg3dSceneGlbGraph({ document: blend.document, modelRoots: f.modelRoots })).toMatchObject({ ok: false, reason: "blend-with-alpha-cutoff-requires-bake" });
  });
  it("실제 슬롯 연결이 정본과 다르면 GLB source snapshot에서 이전 재질 내보내기를 거부한다", async () => {
    const f = await fixture(), plan = planStudioBg3dMaterialEdit(f.runtime.current.document, f.sources, { type: "unique", target: f.row });
    f.runtime.current = { ...f.runtime.current, document: plan.document };
    expect(() => captureStudioBg3dSceneGlbSource(f.host, new AbortController().signal)).toThrow(/재질/);
  });
});
