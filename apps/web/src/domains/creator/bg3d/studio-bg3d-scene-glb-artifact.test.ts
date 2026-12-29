import {
  Box3, BoxGeometry, DirectionalLight, Group, Matrix4, Mesh, MeshStandardMaterial, Object3D,
  OrthographicCamera, PerspectiveCamera, PointLight, Scene, Vector3,
} from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioScene3dDocument } from "../scene-3d/core-runtime/studio-scene3d-document";
import { createStudioScene3dVersionedCut } from "../scene-3d/core-runtime/studio-scene3d-shot-versions";
import { readStudioVrmExportGlb, writeStudioVrmExportGlb } from "../vrm/studio-vrm-export-glb-container";
import { MATERIAL_TEST_PNG } from "./studio-bg3d-material-editing.test-fixture";
import { collectStudioBg3dMaterialRows } from "./studio-bg3d-material-editing-plan";
import { normalizeStudioBg3dTexturePaintPayload, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { createStudioBg3dSceneGlbArtifact } from "./studio-bg3d-scene-glb-artifact";
import { sceneGlbDisplayDocument } from "./studio-bg3d-scene-glb-display-document";
import { assertStudioBg3dSceneGlbSourceCurrent, captureStudioBg3dSceneGlbSource } from "./studio-bg3d-scene-glb-source";
import { createSceneGlbFixture, disposeSceneGlbFixtures, emptySceneGlbFixtureBundleCatalog } from "./studio-bg3d-scene-glb.test-fixture";
import { calculateStudioBg3dThreeWorldMatrix } from "./studio-bg3d-three-hierarchy";
import { validateStudioBg3dGlb } from "./studio-bg3d-glb-validation";
import { resetStudioBg3dBundleThemePacksCache } from "./studio-bg3d-bundle-theme-packs";

class ExportFileReader {
  result: ArrayBuffer | null = null;
  onloadend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readAsArrayBuffer(blob: Blob) { void blob.arrayBuffer().then((value) => { this.result = value; this.onloadend?.(); }, () => this.onerror?.()); }
}
beforeEach(() => {
  resetStudioBg3dBundleThemePacksCache(); vi.stubGlobal("FileReader", ExportFileReader);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(emptySceneGlbFixtureBundleCatalog()))));
});
afterEach(() => { disposeSceneGlbFixtures(); resetStudioBg3dBundleThemePacksCache(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function record(value: unknown): Record<string, unknown> { if (!isRecord(value)) throw Error("JSON 객체 필요"); return value; }
function sceneExtras(json: Record<string, unknown>) {
  if (!Array.isArray(json.scenes)) throw Error("장면 목록 필요");
  return record(record(json.scenes[0]).extras);
}
function exportedNode(scene: Object3D, id: string): Object3D {
  let found: Object3D | undefined;
  scene.traverse((object) => { const marker: unknown = object.userData.toonstudioSceneNode; if (typeof marker === "object" && marker !== null && "id" in marker && marker.id === id) found = object; });
  if (!found) throw Error(`실제 출력 노드 ${id} 필요`); return found;
}
function sameMatrix(actual: Matrix4, expected: Matrix4) { actual.elements.forEach((value, index) => expect(value).toBeCloseTo(expected.elements[index], 11)); }
function sameBounds(actual: Box3, expected: Box3) { for (const key of ["min", "max"] as const) actual[key].toArray().forEach((value, index) => expect(value).toBeCloseTo(expected[key].toArray()[index], 6)); }

async function userModelWithCameraAndLight() {
  const scene = new Scene(), box = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
  const lens = new PerspectiveCamera(47, 1.5, 0.1, 90), lamp = new PointLight(0xffbb55, 3.5, 7);
  lens.position.set(1, 2, 3);
  lamp.position.set(-2, 1, 0);
  scene.add(box, lens, lamp);
  try {
    const bytes = await new GLTFExporter().parseAsync(scene, { binary: true });
    if (!(bytes instanceof ArrayBuffer)) throw Error("사용자 모델 GLB 필요");
    return new Uint8Array(bytes);
  } finally {
    box.geometry.dispose();
    box.material.dispose();
  }
}

describe("현재 사용자 장면의 실제 GLB artifact 왕복", () => {
  it.each([
    { label: "도형 한 개", userModel: false },
    { label: "사용자 원근 카메라와 점광원이 있는 모델", userModel: true },
  ])("$label 장면을 두 번 다시 가져와도 카메라와 조명이 중복되지 않고 원본이 유지된다", async ({ userModel }) => {
    let file: Uint8Array | false = userModel ? await userModelWithCameraAndLight() : false;
    let previousHash: string | undefined;
    const signal = new AbortController().signal;
    for (const zoom of [1, 2, 4]) {
      const original = file && Uint8Array.from(file);
      const f = await createSceneGlbFixture(file);
      if (!f.framing.current) throw Error("장면 카메라 필요");
      f.framing.current = { ...f.framing.current, view: { ...f.framing.current.view, zoom } };
      if (original) {
        if (!f.entry || !f.record) throw Error("검증 후 다시 불러온 모델 필요");
        if (previousHash) expect(f.record.contentHash).toBe(previousHash);
        // 원본 파일의 검증 기록은 저장 당시의 조명까지 포함한다.
        expect(f.record.validatorMetrics.lights).toBe((userModel ? 1 : 0) + (previousHash ? 2 : 0));
        const cameras = f.entry.root.getObjectsByProperty("isCamera", true);
        const lights = f.entry.root.getObjectsByProperty("isLight", true);
        expect(cameras).toHaveLength(userModel ? 1 : 0);
        expect(lights).toHaveLength(userModel ? 1 : 0);
        if (userModel) {
          const [lens] = cameras, [lamp] = lights;
          if (!(lens instanceof PerspectiveCamera) || !(lamp instanceof PointLight)) throw Error("사용자 카메라와 점광원 필요");
          expect(lens.fov).toBeCloseTo(47);
          expect(lens.position.toArray()).toEqual([1, 2, 3]);
          expect(lamp.position.toArray()).toEqual([-2, 1, 0]);
          expect(lamp.intensity).toBe(3.5);
        }
      }
      const source = captureStudioBg3dSceneGlbSource(f.host, signal);
      const artifact = await createStudioBg3dSceneGlbArtifact(source, {
        name: "다시 연 장면", signal, validationBackend: "direct", provenanceAuthority: f.authority,
        assertCurrent: () => assertStudioBg3dSceneGlbSourceCurrent(f.host, source, signal),
      });
      const json = readStudioVrmExportGlb(artifact.bytes).json;
      expect(json.meshes).toHaveLength(1);
      expect(json.cameras).toHaveLength(userModel ? 2 : 1);
      expect(json.cameras).toContainEqual(expect.objectContaining({
        type: "orthographic", orthographic: expect.objectContaining({ ymag: 4 / zoom }),
      }));
      const lights = record(record(json.extensions).KHR_lights_punctual).lights;
      expect(lights).toHaveLength(userModel ? 3 : 2);
      for (const { intensity } of [source.document.lighting.key, source.document.lighting.fill]) {
        expect(lights).toContainEqual(expect.objectContaining({ type: "directional", intensity }));
      }
      if (userModel) {
        expect(json.cameras).toContainEqual(expect.objectContaining({ type: "perspective" }));
        expect(lights).toContainEqual(expect.objectContaining({ type: "point", intensity: 3.5, range: 7 }));
      }
      if (original && f.record) {
        expect(file).toEqual(original);
        expect(await f.record.blob.arrayBuffer()).toEqual(original.buffer);
        expect(f.mutationAttempts).not.toHaveBeenCalled();
      }
      file = artifact.bytes;
      previousHash = artifact.contentHash;
    }
  });

  it("평면 125개와 촬영 장비를 기본 256노드 한도에서 저장한 뒤 같은 예산으로 다시 연다", async () => {
    const f = await createSceneGlbFixture(false);
    // 평면마다 그룹과 메시가 있고, 장면 루트와 카메라, 두 방향광과 각각의 목표점을 더하면 256개다.
    const primitives = Array.from({ length: 125 }, (_, index) => ({
      ...f.primitive, id: `plane-${index}`, kind: "plane" as const,
    }));
    f.runtime.current = { ...f.runtime.current, primitives };
    f.refresh();
    const signal = new AbortController().signal;
    const source = captureStudioBg3dSceneGlbSource(f.host, signal);
    expect(source.policy.budgets[source.policy.profile].complexity.maxNodes).toBe(256);
    const artifact = await createStudioBg3dSceneGlbArtifact(source, {
      name: "평면과 조명", signal, validationBackend: "direct", provenanceAuthority: f.authority,
      assertCurrent: () => assertStudioBg3dSceneGlbSourceCurrent(f.host, source, signal),
    });
    expect(artifact.exportedNodeCount).toBe(125);
    const imported = await createSceneGlbFixture(artifact.bytes);
    if (!imported.entry || !imported.record) throw Error("검증 후 다시 불러온 모델 필요");
    expect(imported.record.validatorMetrics).toMatchObject({ nodes: 253, lights: 2 });
    expect(imported.entry.metrics).toMatchObject({ nodes: 256, lights: 2 });
    expect(imported.entry.root.getObjectsByProperty("isMesh", true)).toHaveLength(125);
    expect(imported.entry.root.getObjectsByProperty("isLight", true)).toHaveLength(0);
    expect(imported.entry.root.getObjectsByProperty("isCamera", true)).toHaveLength(0);

    // 파일에 -Z 목표점이 이미 있으면 로딩 직후 258개다. 촬영 장비를 빼기 전에 원본 한도를 검사한다.
    const embedded = readStudioVrmExportGlb(artifact.bytes);
    const nodes = embedded.json.nodes;
    if (!Array.isArray(nodes)) throw Error("장면 노드 필요");
    const lamps = nodes.filter(node => isRecord(node) && isRecord(node.extensions) && node.extensions.KHR_lights_punctual);
    expect(lamps).toHaveLength(2);
    for (const lamp of lamps) {
      record(lamp).children = [nodes.length];
      nodes.push({ translation: [0, 0, -1] });
    }
    await expect(createSceneGlbFixture(writeStudioVrmExportGlb(embedded))).rejects.toThrow("node-budget-exceeded");
  });

  it("부모의 비균일 TRS·자식 모델의 캐시 k·재질·권리·현재 직교 구도를 실제 파일에 보존한다", async () => {
    const f = await createSceneGlbFixture();
    const model = f.models[0], entry = f.entry;
    if (!model || !entry || !f.record) throw Error("실제 모델 fixture 필요");
    model.parentId = f.primitive.id; model.position = [1.25, 0.4, -2]; model.rotation = [0.13, -0.4, 0.22]; f.refresh();
    const signal = new AbortController().signal;
    const source = captureStudioBg3dSceneGlbSource(f.host, signal);
    const originalDocument = JSON.stringify(f.runtime.current.document), originalBlob = await f.record.blob.arrayBuffer();
    const originalRoot = entry.root.matrixWorld.toArray(), geometryDisposals: ReturnType<typeof vi.fn>[] = [];
    entry.root.traverse((node) => { if (node instanceof Mesh) geometryDisposals.push(vi.spyOn(node.geometry, "dispose")); });
    const artifact = await createStudioBg3dSceneGlbArtifact(source, { name: "학원/복도", signal, validationBackend: "direct", provenanceAuthority: f.authority,
      assertCurrent: () => assertStudioBg3dSceneGlbSourceCurrent(f.host, source, signal) });
    expect(artifact.fileName).toBe("학원 복도.glb"); expect(artifact.exportedNodeCount).toBe(2); expect(artifact.hiddenNodeCount).toBe(0);
    const actualHash = await crypto.subtle.digest("SHA-256", Uint8Array.from(artifact.bytes));
    expect(artifact.contentHash).toBe(`sha256:${Array.from(new Uint8Array(actualHash), (value) => value.toString(16).padStart(2, "0")).join("")}`);
    const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(artifact.bytes).buffer, ""); gltf.scene.updateMatrixWorld(true);
    const modelNode = exportedNode(gltf.scene, model.id), primitiveNode = exportedNode(gltf.scene, f.primitive.id);
    expect(modelNode.parent).toBe(primitiveNode);
    const expectedWorld = calculateStudioBg3dThreeWorldMatrix([...f.runtime.current.primitives, ...f.runtime.current.customModels], model.id);
    if (!expectedWorld) throw Error("실제 계층 행렬 필요"); sameMatrix(modelNode.matrixWorld, expectedWorld);
    const expected = new Group(); expected.matrix.copy(expectedWorld); expected.matrixAutoUpdate = false;
    expected.add(entry.root.clone(true)); expected.updateMatrixWorld(true);
    sameBounds(new Box3().setFromObject(modelNode), new Box3().setFromObject(expected));
    let meshCount = 0;
    modelNode.traverse((node) => { if (!(node instanceof Mesh)) return; meshCount++; const material = Array.isArray(node.material) ? node.material[0] : node.material;
      expect(material).toMatchObject({ roughness: 1, metalness: 0 }); if (!("color" in material)) throw Error("실제 PBR 색 필요"); });
    expect(meshCount).toBeGreaterThan(0);
    const camera = gltf.cameras[0]; if (!(camera instanceof OrthographicCamera)) throw Error("직교 카메라 필요");
    expect(camera.top - camera.bottom).toBe(4); expect(camera.right - camera.left).toBeCloseTo(64 / 9, 12);
    for (const role of ["key", "fill"] as const) {
      const light = gltf.scene.children.find(node => node.userData.toonstudioScenePresentation === role);
      if (!(light instanceof DirectionalLight)) throw Error(`${role} 방향광 필요`);
      const lighting = source.document.lighting[role];
      expect(light.children).toHaveLength(1);
      expect(light.children[0]).toBe(light.target);
      expect(light.intensity).toBeCloseTo(lighting.intensity, 10);
      expect(`#${light.color.getHexString()}`).toBe(lighting.color.toLowerCase());
      const ray = light.target.getWorldPosition(new Vector3()).sub(light.getWorldPosition(new Vector3())).normalize();
      expect(ray.distanceTo(new Vector3(...lighting.direction).normalize().negate())).toBeLessThan(1e-6);
    }
    const json = readStudioVrmExportGlb(artifact.bytes).json;
    expect(record(json.asset).copyright).toBe("시험 원저작자");
    const scenes = json.scenes; if (!Array.isArray(scenes)) throw Error("실제 scene JSON 필요");
    const metadata = record(record(record(scenes[0]).extras).toonstudioSceneExport);
    expect(metadata).toMatchObject({ geometryScope: "effectively-visible", version: 1, units: "meters", upAxis: "Y" });
    expect(record(metadata.sceneDocument)).toMatchObject({ attachments: [{ rights: f.record.rights }] });
    expect(new TextDecoder().decode(artifact.bytes)).not.toContain(f.record.id);
    expect(JSON.stringify(f.runtime.current.document)).toBe(originalDocument); expect(await f.record.blob.arrayBuffer()).toEqual(originalBlob);
    expect(entry.root.matrixWorld.toArray()).toEqual(originalRoot); expect(entry.dispose).not.toHaveBeenCalled();
    for (const dispose of geometryDisposals) expect(dispose).not.toHaveBeenCalled();
    expect(f.replace).not.toHaveBeenCalled(); expect(f.commit).not.toHaveBeenCalled();
  });
  it("숨긴 부모의 자식은 표시 장면에서 함께 제외하고 정본의 숨김 정보는 metadata에 보존한다", async () => {
    const f = await createSceneGlbFixture(), model = f.models[0]; if (!model) throw Error("모델 필요");
    const hidden = { ...f.primitive, id: "hidden-parent", visible: false, locked: false };
    const primitives = [...f.runtime.current.primitives, hidden]; model.parentId = hidden.id;
    f.runtime.current = { ...f.runtime.current, primitives }; f.refresh();
    const signal = new AbortController().signal, source = captureStudioBg3dSceneGlbSource(f.host, signal);
    expect(source.assets.size).toBe(0);
    const artifact = await createStudioBg3dSceneGlbArtifact(source, { name: "숨김 경계", signal, validationBackend: "direct", provenanceAuthority: f.authority, assertCurrent: () => assertStudioBg3dSceneGlbSourceCurrent(f.host, source, signal) });
    expect(artifact.exportedNodeCount).toBe(1); expect(artifact.hiddenNodeCount).toBe(2);
    const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(artifact.bytes).buffer, "");
    expect(() => exportedNode(gltf.scene, model.id)).toThrow(); expect(() => exportedNode(gltf.scene, hidden.id)).toThrow();
    const metadata = record(gltf.scene.userData.toonstudioSceneExport);
    expect(metadata.hiddenNodeIds).toEqual(expect.arrayContaining([hidden.id, model.id]));
    expect(record(metadata.sceneDocument).nodes).toHaveLength(3);
  });
  it("태그로 숨긴 부모와 자식의 획·교체 이미지·고정 컷 원본은 내보내거나 다시 담지 않는다", async () => {
    const f = await createSceneGlbFixture(), model = f.models[0];
    if (!model || !f.entry || !f.record) throw Error("검증된 원본 필요");
    const [row] = collectStudioBg3dMaterialRows(f.runtime.current.document, new Map([[f.record.contentHash, f.entry.root]]));
    if (!row) throw Error("실제 재질 표면 필요");
    const paint = { version: 1, strokes: [{ color: "#a185c3", size: 0.2, opacity: 1, points: [[0.25, 0.5]] }] } as const;
    const parent = { ...f.primitive, id: "private-parent", tags: ["비공개"], texturePaint: paint };
    f.runtime.current = { ...f.runtime.current, primitives: [f.primitive, parent],
      customModels: [{ ...model, parentId: parent.id, modelTexturePaint: { version: 1, targets: [{ targetKey: "mesh-0", paint }] } }] };
    f.refresh();
    const document = { ...f.runtime.current.document, meta: { hiddenTags: ["비공개"] },
      materialEditing: { version: 1, definitions: [{ ...row.definition, image: MATERIAL_TEST_PNG }] } } as const;
    const pinnedVersionedCut = createStudioScene3dVersionedCut({ id: "cut:paint", name: "고정 그림",
      scene: createStudioScene3dDocument("fixture", "2026-11-19T00:00:00Z"), characters: {}, legacyBg3d: document });
    f.runtime.current = { ...f.runtime.current, document: { ...document, pinnedVersionedCut } };
    const before = serializeStudioBg3dSceneDocument(f.runtime.current.document);
    expect(before).toContain(MATERIAL_TEST_PNG.dataUrl);
    expect(before).toContain("modelTexturePaint");
    expect(before).toContain("texturePaint");
    const signal = new AbortController().signal;
    const source = captureStudioBg3dSceneGlbSource(f.host, signal);
    const artifact = await createStudioBg3dSceneGlbArtifact(source, { name: "표시한 도형만", signal, validationBackend: "direct",
      provenanceAuthority: f.authority, assertCurrent: () => assertStudioBg3dSceneGlbSourceCurrent(f.host, source, signal) });
    const original = readStudioVrmExportGlb(artifact.bytes);
    const extras = sceneExtras(original.json), meta = record(extras.toonstudioSceneExport);
    expect(artifact.hiddenNodeCount).toBe(2);
    expect(meta.hiddenNodeIds).toEqual(expect.arrayContaining([parent.id, model.id]));
    expect(meta.sceneDocument).toMatchObject({ attachments: [{ rights: f.record.rights }] });
    expect(meta.sceneDocument).not.toHaveProperty("pinnedVersionedCut");
    expect(serializeStudioBg3dSceneDocument(meta.sceneDocument)).not.toBeNull();
    expect(JSON.stringify(original.json)).not.toContain(MATERIAL_TEST_PNG.dataUrl);
    expect(JSON.stringify(original.json)).not.toContain(paint.strokes[0].color);
    expect(serializeStudioBg3dSceneDocument(f.runtime.current.document)).toBe(before);
    expect(source.document.pinnedVersionedCut?.sourceHash).toBe(pinnedVersionedCut.sourceHash);

    // 편집 정본을 통째로 기록했던 파일도 다시 열어 본다. 사용자 고유 속성은 같은 키를 써도 그대로 둔다.
    meta.sceneDocument = source.document;
    extras.custom = { image: "내 이미지", texturePaint: "내 기록", toonstudioSceneExport: { format: "사용자 형식" } };
    const bytes = writeStudioVrmExportGlb(original);
    const imported = await createSceneGlbFixture(bytes);
    const reloaded = captureStudioBg3dSceneGlbSource(imported.host, signal);
    const repeated = await createStudioBg3dSceneGlbArtifact(reloaded, { name: "다시 저장", signal, validationBackend: "direct",
      provenanceAuthority: imported.authority, assertCurrent: () => assertStudioBg3dSceneGlbSourceCurrent(imported.host, reloaded, signal) });
    const output = readStudioVrmExportGlb(repeated.bytes).json;
    expect(JSON.stringify(output)).not.toContain(MATERIAL_TEST_PNG.dataUrl);
    expect(JSON.stringify(output)).not.toContain(paint.strokes[0].color);
    const history = record(sceneExtras(output).toonstudioSceneExport).sourceMetadata;
    expect(history).toMatchObject([{ metadata: { indexed: { scenes: [{ extras: {
      custom: extras.custom, toonstudioSceneExport: { sceneDocument: { attachments: [{ rights: f.record.rights }] } },
    } }] } } }]);
    expect(await imported.record?.blob.arrayBuffer()).toEqual(Uint8Array.from(bytes).buffer);
  });

  it("같은 모델에서 표시된 실제 표면의 공유·고유 재질 이미지와 획, 공개 고정 컷을 보존한다", async () => {
    const f = await createSceneGlbFixture();
    if (!f.record || !f.entry) throw Error("검증된 원본 필요");
    const source = captureStudioBg3dSceneGlbSource(f.host, new AbortController().signal);
    const [row] = collectStudioBg3dMaterialRows(source.document, new Map([[f.record.contentHash, f.entry.root]]));
    if (!row) throw Error("실제 재질 표면 필요");
    const shared = { ...row.definition, image: MATERIAL_TEST_PNG };
    const unique = { ...shared, id: "local:1" };
    const binding = [{ surfaceId: row.surfaceId, materialId: unique.id }];
    // 실제 그리기와 같이 UV를 1/4096 단위로 기록한 획부터 보존 여부를 비교한다.
    const paint = normalizeStudioBg3dTexturePaintPayload({
      version: 1, strokes: [{ color: "#123456", size: 0.1, opacity: 1, points: [[0.1, 0.2]] }],
    });
    if (!paint) throw Error("표시할 정본 페인트 획 필요");
    const visible = { ...row.node, modelTexturePaint: { version: 1, targets: [{ targetKey: "mesh-0", paint }] } } as const;
    const hidden = { ...row.node, id: "private", visible: false, materialSlots: binding };
    const pinnedVersionedCut = createStudioScene3dVersionedCut({ id: "cut:public", name: "공개 컷",
      scene: createStudioScene3dDocument("fixture", "2026-11-19T00:00:00Z"), characters: {}, legacyBg3d: source.document });
    const document = { ...source.document, nodes: [visible, hidden], pinnedVersionedCut,
      materialEditing: { version: 1, definitions: [shared, unique] } } as const;
    expect(serializeStudioBg3dSceneDocument(document)).not.toBeNull();
    const implicit = sceneGlbDisplayDocument(document, source.assets);
    expect(implicit.materialEditing?.definitions[0]?.image).toEqual(MATERIAL_TEST_PNG);
    expect(implicit.materialEditing?.definitions[1]).not.toHaveProperty("image");
    expect(implicit.nodes[0]).toEqual(visible);
    expect(implicit.pinnedVersionedCut).toBe(pinnedVersionedCut);
    expect(serializeStudioBg3dSceneDocument(implicit)).not.toBeNull();
    const bound = { ...document, nodes: [{ ...visible, materialSlots: binding }, hidden] };
    expect(serializeStudioBg3dSceneDocument(bound)).not.toBeNull();
    const explicit = sceneGlbDisplayDocument(bound, source.assets);
    expect(explicit.materialEditing?.definitions[1]?.image).toEqual(MATERIAL_TEST_PNG);
    expect(explicit.nodes[0]).toMatchObject({ materialSlots: binding, modelTexturePaint: visible.modelTexturePaint });
    expect(serializeStudioBg3dSceneDocument(explicit)).not.toBeNull();
  });
  it("실제 원본 바이트 손상과 비영 렌즈 이동은 성공 파일을 반환하지 않는다", async () => {
    const f = await createSceneGlbFixture(); if (!f.framing.current || !f.entry || !f.record) throw Error("모델·카메라 필요");
    const signal = new AbortController().signal;
    f.framing.current = { ...f.framing.current, view: { ...f.framing.current.view, lensShift: [0.15, 0] } };
    const unsupported = captureStudioBg3dSceneGlbSource(f.host, signal);
    await expect(createStudioBg3dSceneGlbArtifact(unsupported, { name: "예외", signal, validationBackend: "direct", provenanceAuthority: f.authority, assertCurrent: () => undefined })).rejects.toMatchObject({ code: "unsupported-scene" });
    f.framing.current = { ...f.framing.current, view: { ...f.framing.current.view, lensShift: [0, 0] } };
    const source = captureStudioBg3dSceneGlbSource(f.host, signal), corrupted = new Uint8Array(await f.record.blob.arrayBuffer()); corrupted[corrupted.length - 1] ^= 1;
    const brokenEntry = { ...f.entry, record: { ...f.record, blob: new Blob([corrupted], { type: "model/gltf-binary" }) } };
    const changed = { ...source, assets: new Map([...source.assets].map(([key, value]) => [key, { ...value, entry: brokenEntry }])) };
    await expect(createStudioBg3dSceneGlbArtifact(changed, { name: "손상", signal, validationBackend: "direct", provenanceAuthority: f.authority, assertCurrent: () => undefined })).rejects.toBeDefined();
    expect(f.replace).not.toHaveBeenCalled(); expect(f.commit).not.toHaveBeenCalled();
  });
  it("실제 원근 export에서도 zoom을 유효 화각으로 보존한다", async () => {
    const f = await createSceneGlbFixture(false); if (!f.framing.current) throw Error("카메라 필요");
    f.framing.current = { ...f.framing.current, view: { ...f.framing.current.view, projection: "perspective", zoom: 2.5, fovDegrees: 60 } };
    const signal = new AbortController().signal, source = captureStudioBg3dSceneGlbSource(f.host, signal);
    const artifact = await createStudioBg3dSceneGlbArtifact(source, { name: "원근", signal, validationBackend: "direct", provenanceAuthority: f.authority, assertCurrent: () => assertStudioBg3dSceneGlbSourceCurrent(f.host, source, signal) });
    const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(artifact.bytes).buffer, "");
    const camera = gltf.cameras[0]; if (!(camera instanceof PerspectiveCamera)) throw Error("원근 카메라 필요");
    expect(camera.fov * Math.PI / 180).toBeCloseTo(2 * Math.atan(Math.tan(Math.PI / 6) / 2.5), 13);
  });
  it("연결 캐릭터를 조용히 누락하지 않고 단면은 자르기 전 형상과 설정을 구분한다", async () => {
    const f = await createSceneGlbFixture(false), signal = new AbortController().signal;
    f.host.sharedCharacters = [{ id: "linked-character" }];
    expect(() => captureStudioBg3dSceneGlbSource(f.host, signal)).toThrow("캐릭터");
    f.host.sharedCharacters = [];
    f.host.sectionPlane = { enabled: true, axis: "y", offset: 0.3, flip: false };
    const source = captureStudioBg3dSceneGlbSource(f.host, signal);
    const artifact = await createStudioBg3dSceneGlbArtifact(source, { name: "단면 경계", signal, validationBackend: "direct", provenanceAuthority: f.authority, assertCurrent: () => assertStudioBg3dSceneGlbSourceCurrent(f.host, source, signal) });
    const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(artifact.bytes).buffer, "");
    expect(record(gltf.scene.userData.toonstudioSceneExport).sectionPlaneMetadataOnly).toEqual(f.host.sectionPlane);
    expect(new Box3().setFromObject(exportedNode(gltf.scene, f.primitive.id)).max.y).toBeGreaterThan(0.3);
    f.host.sectionPlane = { ...f.host.sectionPlane, offset: 0.8 };
    expect(() => assertStudioBg3dSceneGlbSourceCurrent(f.host, source, signal)).toThrow("상태가 바뀌었어요");
    expect(f.replace).not.toHaveBeenCalled(); expect(f.commit).not.toHaveBeenCalled();
  });

  it("원본 extras의 __proto__ 데이터 키를 카메라·attribution 재기록 뒤에도 보존한다", async () => {
    const f = await createSceneGlbFixture(), signal = new AbortController().signal;
    const source = captureStudioBg3dSceneGlbSource(f.host, signal);
    const asset = [...source.assets.values()][0]; if (!asset) throw Error("실제 검증 원본 필요");
    const extra: unknown = JSON.parse('{"__proto__":{"author":"원본 데이터"},"constructor":{"keep":true}}');
    const original = readStudioVrmExportGlb(new Uint8Array(await asset.entry.record.blob.arrayBuffer()));
    const originalScenes = original.json.scenes; if (!Array.isArray(originalScenes)) throw Error("원본 장면 필요");
    record(originalScenes[0]).extras = extra;
    const input = writeStudioVrmExportGlb(original), digest = await crypto.subtle.digest("SHA-256", Uint8Array.from(input));
    const hash: `sha256:${string}` = `sha256:${Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("")}`;
    const verified = await validateStudioBg3dGlb(input, { profile: source.policy.profile, budgets: source.policy.budgets,
      declared: { byteSize: input.byteLength, sha256: hash, mimeType: "model/gltf-binary" },
      cumulative: { usedBytes: 0, maximumBytes: source.policy.budgets[source.policy.profile].complexity.maxModelBytes } });
    if (!verified.ok) throw Error(verified.code);
    const attachment = { ...asset.attachment, hash, byteSize: input.byteLength };
    const entry = { ...asset.entry, record: { ...asset.entry.record, contentHash: hash, byteSize: input.byteLength,
      validatorMetrics: verified.metrics,
      blob: new Blob([Uint8Array.from(input)], { type: "model/gltf-binary" }) } };
    f.setStoredRecord(entry.record);
    const artifact = await createStudioBg3dSceneGlbArtifact({ ...source,
      document: { ...source.document, attachments: [attachment] },
      assets: new Map([[attachment.id, { ...asset, attachment, entry }]]) },
    { name: "원본 키 보존", signal, validationBackend: "direct", provenanceAuthority: f.authority, assertCurrent: () => undefined });
    const json = readStudioVrmExportGlb(artifact.bytes).json;
    const scenes = json.scenes; if (!Array.isArray(scenes)) throw Error("실제 장면 JSON 필요");
    const metadata = record(record(record(scenes[0]).extras).toonstudioSceneExport);
    const originals = metadata.sourceMetadata; if (!Array.isArray(originals)) throw Error("원본 metadata 필요");
    const indexed = record(record(record(originals[0]).metadata).indexed).scenes;
    if (!Array.isArray(indexed)) throw Error("원본 장면 metadata 필요");
    const restored = record(indexed[0]).extras;
    expect(JSON.stringify(restored)).toBe('{"__proto__":{"author":"원본 데이터"},"constructor":{"keep":true}}');
    expect(record(json.asset).copyright).toBe("시험 원저작자");
    expect(Object.hasOwn(Object.prototype, "author")).toBe(false);
  });

});
