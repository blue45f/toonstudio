import * as openSkp from "openskp";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { convertStudioBg3dSkpBytes, isOpenSkpModuleLike } from "./studio-bg3d-skp-conversion-core";
import { readStudioBg3dSkpInstancedScene, STUDIO_BG3D_SKP_IDENTITY_MATRIX } from "./studio-bg3d-skp-instanced-scene";
import { mergeStudioBg3dSkpGlbNodeExtras } from "./studio-bg3d-skp-glb-scale";
import { parseStudioBg3dSkpNodeSource, restoreStudioBg3dSkpNodeVisibility, STUDIO_BG3D_SKP_NODE_SOURCE_KEY } from "./studio-bg3d-skp-node-source";
import { createStudioBg3dGltfLoader } from "./studio-bg3d-gltf-loader";
import { parseStudioBg3dSkpImportReport } from "./studio-bg3d-skp-import-report";
import { parseStudioBg3dSkpSceneSource, STUDIO_BG3D_SKP_INSTANCED_GEOMETRY_AUTHORITY } from "./studio-bg3d-skp-scene-source";
import { createBoxPrimitive, createSyntheticGlb } from "./studio-bg3d-skp.test-fixture";
import { createStudioBg3dEditableThreeClone, measureBg3dObjectSize } from "../workspace/background-3d-model";

async function convert(bytes: Uint8Array, groundToFloorY0 = false) {
  return convertStudioBg3dSkpBytes(bytes, { execution: "worker", maxBytes: 32 * 1024 * 1024, groundToFloorY0,
    loadModule: async () => {
      if (!isOpenSkpModuleLike(openSkp)) throw new Error("설치 OpenSKP API가 예상과 다릅니다.");
      return openSkp;
    } });
}

function nestedSource(hidden = false): Uint8Array {
  const builder = openSkp.create();
  const hiddenLayer = builder.addLayer("숨긴 태그", { hidden: true });
  const handle = builder.addComponentDefinition("손잡이", (definition) => {
    definition.addFace([[0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0]]);
  });
  const door = builder.addComponentDefinition("문", (definition) => {
    definition.addFace([[0, 0, 0], [20, 0, 0], [20, 0, 30], [0, 0, 30]]);
    definition.addInstance(handle, { name: "같은 이름", translation: [15, -2, 15] });
  });
  builder.addInstance(door, { name: "같은 이름", translation: [100, 20, 30],
    attributes: { onclick: 'ANIMATE("RotZ",0,90)', rotz: 0 }, attributeDictName: "dynamic_attributes" });
  builder.addInstance(door, { name: "같은 이름", translation: [-30, 10, 20], matrix3x3: [-2, 0, 0, 0, 1, 0, 0, 0, 0.5] });
  if (hidden) {
    builder.addInstance(door, { name: "숨긴 문", translation: [10000, 0, 0], hidden: true });
    builder.addInstance(door, { name: "숨긴 태그의 문", translation: [-10000, 0, 0], layer: hiddenLayer });
  }
  return builder.toBytes();
}

function meshes(root: THREE.Object3D, visibleOnly = false): THREE.Mesh[] {
  const result: THREE.Mesh[] = [];
  const visit = (node: THREE.Object3D) => { if (node instanceof THREE.Mesh) result.push(node); };
  if (visibleOnly) root.traverseVisible(visit); else root.traverse(visit);
  return result;
}

function visibleBounds(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3(), point = new THREE.Vector3();
  for (const mesh of meshes(root, true)) {
    const position = mesh.geometry.getAttribute("position");
    for (let index = 0; index < position.count; index += 1) box.expandByPoint(point.fromBufferAttribute(position, index).applyMatrix4(mesh.matrixWorld));
  }
  return box;
}

describe("실제 OpenSKP 계층 가져오기", () => {
  it("중첩·미러·비균일 배치가 평탄화 변환과 같은 월드 형상을 가지며 반복 geometry를 공유한다", async () => {
    const bytes = nestedSource();
    const output = await convert(bytes);
    const loaded = await new GLTFLoader().parseAsync(new Uint8Array(output.glb).buffer, "");
    const actual = visibleBounds(loaded.scene);
    const reference = openSkp.buildScene(new Uint8Array(bytes).buffer, { respectEdgeVisibility: true, unpaintedFaces: "tag" });
    const expected = new THREE.Box3(), point = new THREE.Vector3();
    for (const primitive of reference.glbPrimitives) {
      for (let offset = 0; offset < primitive.positions.length; offset += 3) expected.expandByPoint(point.fromArray(primitive.positions, offset));
    }
    expect(actual.min.distanceTo(expected.min)).toBeLessThan(1e-5);
    expect(actual.max.distanceTo(expected.max)).toBeLessThan(1e-5);
    const allMeshes = meshes(loaded.scene);
    expect(allMeshes.length).toBeGreaterThan(new Set(allMeshes.map((mesh) => mesh.geometry)).size);
    const sources: NonNullable<ReturnType<typeof parseStudioBg3dSkpNodeSource>>[] = [];
    loaded.scene.traverse((node) => {
      const source = parseStudioBg3dSkpNodeSource(node.userData[STUDIO_BG3D_SKP_NODE_SOURCE_KEY]);
      if (source) sources.push(source);
    });
    expect(sources.some((source) => source.path.split(".").length >= 3)).toBe(true);
    expect(new Set(sources.map((source) => source.path)).size).toBe(sources.length);
    expect(sources.some((source) => Object.values(source.properties).includes('ANIMATE("RotZ",0,90)'))).toBe(true);
    expect(output.sceneSource.geometryTransform).toMatchObject({ authority: STUDIO_BG3D_SKP_INSTANCED_GEOMETRY_AUTHORITY });
    expect(parseStudioBg3dSkpSceneSource(output.sceneSource)).toEqual({ ok: true, value: output.sceneSource });
    expect(parseStudioBg3dSkpImportReport(output.report)).toEqual(output.report);
    expect(output.report.warnings.map((warning) => warning.code)).toContain("hierarchy-preserved");
  });

  it("숨긴 배치·태그를 보존하되 초기 표시와 크기 측정에서 제외하고 접지를 부모 래퍼로 적용한다", async () => {
    const output = await convert(nestedSource(true), true);
    const loader = await createStudioBg3dGltfLoader({ materialBackend: "webgl" });
    const loaded = await loader.parseAsync(new Uint8Array(output.glb).buffer, "");
    expect(meshes(loaded.scene).length).toBeGreaterThan(meshes(loaded.scene, true).length);
    const bounds = visibleBounds(loaded.scene);
    const expectedSize = bounds.getSize(new THREE.Vector3()).toArray();
    expect(measureBg3dObjectSize(loaded.scene)).toEqual(expectedSize);
    expect(bounds.min.y).toBeCloseTo(0, 5);
    expect(bounds.max.x).toBeLessThan(10);
    expect(bounds.min.x).toBeGreaterThan(-10);
    expect(output.report.warnings.map((warning) => warning.code)).toContain("hidden-visibility-preserved");
  });
});

function node(children: unknown[] = []): Record<string, unknown> {
  return { name: "root", definitionName: "test", matrix: [...STUDIO_BG3D_SKP_IDENTITY_MATRIX],
    layer: "Untagged", children, meshResourceId: "mesh" };
}

function fixture(root: unknown) {
  return { sceneHierarchy: root, layerHidden: {}, meshResources: [{ id: "mesh", definitionName: "test", primitives: [createBoxPrimitive()] }] };
}

describe("손상되거나 과도한 계층 거부", () => {
  it("캐시와 실제 편집 클론 모두 숨긴 메시가 보이는 물체의 선택과 스냅을 가리지 않는다", async () => {
    const root = new THREE.Group(), hidden = new THREE.Group();
    hidden.userData[STUDIO_BG3D_SKP_NODE_SOURCE_KEY] = {
      version: 1, path: "0.1", definitionName: "hidden", guid: "", tag: "", hidden: true, properties: {},
    };
    const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
    const front = new THREE.Mesh(geometry, material), back = new THREE.Mesh(geometry, material);
    front.position.z = -3; back.position.z = -6; hidden.add(front); root.add(hidden, back);
    restoreStudioBg3dSkpNodeVisibility(root); root.updateMatrixWorld(true);
    const raycaster = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 0, -1));
    expect(new Set(raycaster.intersectObject(root, true).map((hit) => hit.object))).toEqual(new Set([back]));
    const editable = await createStudioBg3dEditableThreeClone(root);
    editable.root.updateMatrixWorld(true);
    const clonedBack = editable.root.children[1];
    if (!clonedBack) throw new Error("편집 클론의 보이는 메시가 없어요.");
    expect(new Set(raycaster.intersectObject(editable.root, true).map((hit) => hit.object))).toEqual(new Set([clonedBack]));
    editable.dispose();
    hidden.visible = true;
    expect(raycaster.intersectObject(root, true)[0]?.object).toBe(front);
    geometry.dispose(); material.dispose();
  });

  it("순환·없는 형상·유한하지 않은 행렬·오염 속성을 거부한다", () => {
    const cycle = node(); cycle.children = [cycle];
    expect(() => readStudioBg3dSkpInstancedScene(fixture(cycle))).toThrow(/순환/u);
    expect(() => readStudioBg3dSkpInstancedScene(fixture({ ...node(), meshResourceId: "missing" }))).toThrow(/없는 형상/u);
    const badMatrix = [...STUDIO_BG3D_SKP_IDENTITY_MATRIX]; badMatrix[12] = Infinity;
    expect(() => readStudioBg3dSkpInstancedScene(fixture({ ...node(), matrix: badMatrix }))).toThrow(/행렬/u);
    const shear = [...STUDIO_BG3D_SKP_IDENTITY_MATRIX]; shear[4] = 0.5;
    expect(() => readStudioBg3dSkpInstancedScene(fixture({ ...node(), matrix: shear }))).toThrow(/shear/u);
    const collapsed = [...STUDIO_BG3D_SKP_IDENTITY_MATRIX]; collapsed[0] = 0;
    expect(() => readStudioBg3dSkpInstancedScene(fixture({ ...node(), matrix: collapsed }))).toThrow(/0 배율/u);
    expect(() => readStudioBg3dSkpInstancedScene(fixture({ ...node(), properties: JSON.parse('{"__proto__":"bad"}') }))).toThrow(/속성 이름/u);
  });

  it("부모 비균일 배율과 자식 회전의 월드 shear는 로컬 TRS로 보존한다", () => {
    const parent = new THREE.Matrix4().makeScale(2, 1, 0.5).toArray();
    const child = new THREE.Matrix4().makeRotationZ(Math.PI / 4).toArray();
    const result = readStudioBg3dSkpInstancedScene(fixture({ ...node([{ ...node(), matrix: child }]), matrix: parent }));
    expect(result.nodes).toHaveLength(2);
    expect(result.nodes[1]?.matrix).toEqual(child);
  });

  it("큰 부모 위치에서도 얇은 형상 크기와 바닥·퇴화 통계의 정밀도를 유지한다", () => {
    const translated = [...STUDIO_BG3D_SKP_IDENTITY_MATRIX]; translated[12] = 100_000_000; translated[13] = 100_000_000;
    const primitive = createBoxPrimitive({ size: 0.01 });
    const result = readStudioBg3dSkpInstancedScene({ ...fixture({ ...node(), matrix: translated }),
      meshResources: [{ id: "mesh", definitionName: "얇은 부품", primitives: [primitive] }] });
    expect(result.stats.sizeMeters).toEqual([expect.closeTo(0.01, 6), expect.closeTo(0.01, 6), expect.closeTo(0.01, 6)]);
    expect(result.stats.integrity.floorMinYMeters).toBe(100_000_000);
    expect(result.stats.degenerateTriangles).toBe(0);
    expect(result.resources[0]?.primitives[0]?.positions).toBe(primitive.positions);
  });

  it.each([false, true])("미참조 또는 숨김 리소스도 writer 이전 인덱스 예산을 적용한다: %s", (hidden) => {
    const primitive = { ...createBoxPrimitive(), indices: new Uint32Array(24_003) };
    const resources = fixture(node()).meshResources;
    const oversized = { id: "oversized", definitionName: "공유 정의", primitives: Array.from({ length: 1_000 }, () => primitive) };
    const root = hidden ? node([{ ...node(), meshResourceId: "oversized", hidden: true }]) : node();
    expect(() => readStudioBg3dSkpInstancedScene({ ...fixture(root), meshResources: [...resources, oversized] })).toThrow(/공유 형상 정점·인덱스·용량/u);
  });

  it("writer의 노드 수·행렬·자식 순서가 바뀌면 다른 노드에 출처를 붙이지 않는다", () => {
    const bytes = createSyntheticGlb({ nodes: [{ children: [1] }, {}], scenes: [{ nodes: [0] }] });
    expect(() => mergeStudioBg3dSkpGlbNodeExtras(bytes, [{ matrix: STUDIO_BG3D_SKP_IDENTITY_MATRIX, children: [], extras: {} }])).toThrow(/노드 수/u);
    expect(() => mergeStudioBg3dSkpGlbNodeExtras(bytes, [
      { matrix: STUDIO_BG3D_SKP_IDENTITY_MATRIX, children: [], extras: {} },
      { matrix: STUDIO_BG3D_SKP_IDENTITY_MATRIX, children: [], extras: {} },
    ])).toThrow(/연결/u);
  });
});
