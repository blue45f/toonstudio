import * as openSkp from "openskp";
import { Mesh } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { encodeStudioBg3dSceneGlbRgbaPng } from "./studio-bg3d-scene-glb-exact-images";
import { convertStudioBg3dSkpBytes, isOpenSkpModuleLike } from "./studio-bg3d-skp-conversion-core";
import { STUDIO_BG3D_SKP_DUPLICATE_TRIANGLE_LIMIT } from "./studio-bg3d-skp-duplicate-triangles";
import { parseStudioBg3dSkpImportReport } from "./studio-bg3d-skp-import-report";
import { parseStudioBg3dSkpNodeSource, STUDIO_BG3D_SKP_NODE_SOURCE_KEY } from "./studio-bg3d-skp-node-source";
import { readGlbJson } from "./studio-bg3d-skp.test-fixture";

const FACE: openSkp.Point3[] = [[0, 0, 0], [10, 0, 0], [0, 10, 0]];
const OPTIONS = { respectEdgeVisibility: true, unpaintedFaces: "tag" } as const;
type BakedScene = ReturnType<typeof openSkp.buildScene>;
type SharedScene = ReturnType<typeof openSkp.buildInstancedScene>;

function sharedFaces() {
  const builder = openSkp.create();
  const left = builder.addLayer("창문"), right = builder.addLayer("장식");
  const definition = builder.addComponentDefinition("삼각판", (part) => {
    part.addFace(FACE);
    part.addFace(FACE);
  });
  // 위치까지 일치해도 두 배치는 각자 태그로 표시 여부를 바꿀 수 있다.
  builder.addInstance(definition, { name: "첫째", layer: left });
  builder.addInstance(definition, { name: "둘째", layer: right });
  return builder.toBytes();
}

function repeatedTriangleIndices(count: number) {
  const indices = new Uint32Array(count * 3);
  for (let i = 0; i < indices.length; i += 1) indices[i] = i % 3;
  return indices;
}

/** 실제 파서와 GLB writer 사이에서 입력 장면을 보관해 변환 전후를 비교한다. */
async function convert(bytes: Uint8Array, scene: BakedScene | SharedScene) {
  const original = bytes.slice();
  const module = {
    parseSkp: openSkp.parseSkp,
    buildScene: () => scene,
    toGLB: openSkp.toGLB,
    ...("meshResources" in scene ? { buildInstancedScene: () => scene, toInstancedGLB: openSkp.toInstancedGLB } : {}),
  };
  const output = await convertStudioBg3dSkpBytes(bytes, {
    execution: "worker", maxBytes: 32 * 1024 * 1024,
    loadModule: async () => {
      if (!isOpenSkpModuleLike(module)) throw new Error("설치한 OpenSKP의 변환 경로를 확인할 수 없습니다.");
      return module;
    },
  });
  expect(bytes).toEqual(original);
  expect(parseStudioBg3dSkpImportReport(output.report)).toEqual(output.report);
  const warnings = output.report.warnings.filter((warning) => warning.code.startsWith("duplicate-"));
  return { ...output, warnings };
}

async function readMeshes(glb: Uint8Array) {
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(glb).buffer, "");
  const meshes: Mesh[] = [], tags: string[] = [];
  scene.traverse((object) => {
    if (object instanceof Mesh) meshes.push(object);
    const source = parseStudioBg3dSkpNodeSource(object.userData[STUDIO_BG3D_SKP_NODE_SOURCE_KEY]);
    if (source?.definitionName === "삼각판") tags.push(source.tag);
  });
  const triangles = meshes.reduce((total, { geometry }) =>
    total + (geometry.index?.count ?? geometry.getAttribute("position").count) / 3, 0);
  return { meshes, tags, triangles };
}

describe("OpenSKP 중복 면 정리와 최종 GLB", () => {
  it("공유 형상은 한 번만 정리하고 두 배치의 태그와 공유 상태를 유지한다", async () => {
    const bytes = sharedFaces();
    const scene = openSkp.buildInstancedScene(new Uint8Array(bytes).buffer, OPTIONS);
    const original = structuredClone(scene.meshResources);
    expect(original[0].primitives[0].indices).toHaveLength(6);
    const output = await convert(bytes, scene);
    expect(scene.meshResources).toEqual(original);
    expect(output.warnings).toEqual([{ code: "duplicate-triangles-removed", severity: "info", count: 1, detail: null }]);
    const loaded = await readMeshes(output.glb);
    expect(loaded.tags.sort()).toEqual(["장식", "창문"]);
    expect(loaded.meshes).toHaveLength(2);
    expect(loaded.meshes[0].geometry).toBe(loaded.meshes[1].geometry);
    expect(loaded.triangles).toBe(2);
    expect(output.report.counts.triangles).toBe(loaded.triangles);
  });

  it("평탄화한 배치별로 정리하고 같은 위치·재질의 두 태그 사이에서는 삭제하거나 병합하지 않는다", async () => {
    const bytes = sharedFaces();
    const scene = openSkp.buildScene(new Uint8Array(bytes).buffer, OPTIONS);
    expect(scene.glbPrimitives).toHaveLength(2);
    const tagged = { ...scene, glbPrimitives: scene.glbPrimitives.map((primitive, i) => ({
      ...primitive, skpTag: i === 0 ? "창문" : "장식",
    })) };
    const original = structuredClone(tagged.glbPrimitives);
    const output = await convert(bytes, tagged);
    expect(tagged.glbPrimitives).toEqual(original);
    expect(output.warnings).toEqual([{ code: "duplicate-triangles-removed", severity: "info", count: 2, detail: null }]);
    expect(output.report.conversion.primitivesAfterMerge).toBe(2);
    expect(output.report.counts.triangles).toBe(2);
    expect((await readMeshes(output.glb)).triangles).toBe(2);
  });

  it.each(["반투명", "텍스처"] as const)("%s 재질이 있는 실제 면은 양쪽 변환 경로에서 두 장 모두 남긴다", async (kind) => {
    const builder = openSkp.create();
    const paint = kind === "반투명" ? builder.addMaterial("유리", [20, 50, 180, 255], 0.5)
      : builder.addTextureMaterial("벽지", encodeStudioBg3dSceneGlbRgbaPng({
        width: 1, height: 1, rgba: new Uint8Array([70, 120, 200, 255]),
        signal: new AbortController().signal, maximumBytes: 4096, maximumRgbaBytes: 4,
      }), "wall.png", 1, 1, 1);
    builder.addFace(FACE, { material: paint, backMaterial: paint });
    builder.addFace(FACE, { material: paint, backMaterial: paint });
    const bytes = builder.toBytes(), source = new Uint8Array(bytes).buffer;
    for (const scene of [openSkp.buildScene(source, OPTIONS), openSkp.buildInstancedScene(source, OPTIONS)]) {
      const { report, glb, warnings } = await convert(bytes, scene);
      expect(warnings).toEqual([]);
      expect(report.counts.triangles).toBe(2);
      if (kind === "반투명") {
        expect((await readMeshes(glb)).triangles).toBe(2);
        expect(readGlbJson(glb).materials).toMatchObject([{ alphaMode: "BLEND" }]);
      } else {
        expect(report.conversion.textures).toBe("embedded");
        const json = readGlbJson(glb);
        expect(json.images).toHaveLength(1);
        expect(json.accessors).toContainEqual(expect.objectContaining({ type: "SCALAR", count: 6 }));
      }
    }
  });

  it("앞면 인덱스를 정리해도 뒷면 삼각형 순번이 있는 별도 재질은 유지한다", async () => {
    const builder = openSkp.create();
    const material = builder.addMaterial("앞", [160, 20, 10, 255]);
    const backMaterial = builder.addMaterial("뒤", [10, 20, 160, 255]);
    builder.addFace(FACE, { material, backMaterial });
    builder.addFace(FACE, { material, backMaterial });
    const bytes = builder.toBytes();
    const scene = openSkp.buildInstancedScene(new Uint8Array(bytes).buffer, OPTIONS);
    const original = structuredClone(scene.meshResources);
    expect(original[0].primitives.some((p) => p.backTriangles?.length === 2)).toBe(true);
    const output = await convert(bytes, scene);
    expect(scene.meshResources).toEqual(original);
    expect(output.warnings).toMatchObject([{ code: "duplicate-triangles-removed", count: 1 }]);
    expect(output.report.counts.triangles).toBe(3);
    const loaded = await readMeshes(output.glb);
    expect(loaded.triangles).toBe(3);
    const back = loaded.meshes.find(({ material }) => !Array.isArray(material) && material.name === "뒤");
    expect(back?.geometry.index?.count).toBe(6);
  });

  it("각 형상이 한도 이내여도 파일 전체가 초과하면 첫 형상부터 원본을 유지한다", async () => {
    const bytes = sharedFaces();
    const scene = openSkp.buildScene(new Uint8Array(bytes).buffer, OPTIONS);
    const [first, second] = scene.glbPrimitives;
    const indices = repeatedTriangleIndices(STUDIO_BG3D_SKP_DUPLICATE_TRIANGLE_LIMIT - 1);
    const output = await convert(bytes, { ...scene, glbPrimitives: [first, { ...second, indices }] });
    expect(output.warnings).toMatchObject([{ code: "duplicate-cleanup-skipped", severity: "info" }]);
    expect(output.report.counts.triangles).toBe(STUDIO_BG3D_SKP_DUPLICATE_TRIANGLE_LIMIT + 1);
    expect((await readMeshes(output.glb)).triangles).toBe(output.report.counts.triangles);
    expect(first.indices).toHaveLength(6);
  });

  it("배치하지 않은 공유 정의도 파일 예산에 포함하고 화면에 보이는 두 배치를 모두 보존한다", async () => {
    const bytes = sharedFaces();
    const scene = openSkp.buildInstancedScene(new Uint8Array(bytes).buffer, OPTIONS);
    const resource = scene.meshResources[0];
    const indices = repeatedTriangleIndices(STUDIO_BG3D_SKP_DUPLICATE_TRIANGLE_LIMIT - 1);
    const unused = { ...resource, id: "unused", primitives: [{ ...resource.primitives[0], indices }] };
    const output = await convert(bytes, { ...scene, meshResources: [resource, unused] });
    expect(output.warnings).toMatchObject([{ code: "duplicate-cleanup-skipped", severity: "info" }]);
    expect(output.report.counts.triangles).toBe(4);
    const loaded = await readMeshes(output.glb);
    expect(loaded.triangles).toBe(4);
    expect(loaded.meshes).toHaveLength(2);
    expect(resource.primitives[0].indices).toHaveLength(6);
  });
});
