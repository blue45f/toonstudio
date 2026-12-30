import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  Bone, Box3, BoxGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial,
  Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { liftStudioImageTo3dGlb } from "../lift3d/studio-lift3d-pipeline";
import { discImage } from "../lift3d/studio-lift3d.test-fixture";
import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { readStudioBg3dArtworkPropMesh } from "./studio-bg3d-artwork-prop";
import { computeStudioBg3dAutoFitScale } from "./studio-bg3d-model-scale-contract";
import {
  hasStudioBg3dArtworkPropSize,
  loadStudioBg3dMetricAttachment,
  measureStudioBg3dPlacementAsset,
  resolveStudioBg3dMetricPlacementScale,
  scaleStudioBg3dMetricPlacementAsset,
} from "./studio-bg3d-model-metric-placement";
import { resolveStudioBg3dMetricInstanceScale, StudioBg3dModelMetricPolicyError } from "./studio-bg3d-model-metric-policy";
import { markStudioBg3dSkpMetricImport, readStudioBg3dSkpMetricImport } from "./studio-bg3d-skp-metric-provenance";
import { restoreStudioBg3dSkpNodeVisibility, STUDIO_BG3D_SKP_NODE_SOURCE_KEY } from "./studio-bg3d-skp-node-source";
import {
  normalizeStudioBg3dGlbAttachment,
  parseStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument,
  STUDIO_BG3D_GLB_MIME,
} from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";

import type { BgPrimitive } from "../studio-background-3d-primitives";

const metadata = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("./studio-bg3d-asset-metadata-store", () => ({ getStudioBg3dAssetMetadata: metadata.get }));

function attachment(metricPolicy?: "authored-metres") {
  const result = normalizeStudioBg3dGlbAttachment({
    id: "metric-model", name: "방.glb", mime: STUDIO_BG3D_GLB_MIME,
    hash: `sha256:${"a".repeat(64)}`, byteSize: 1024, source: "upload", metricPolicy,
    rights: { status: "owned", commercialUse: true, attributionRequired: false },
  });
  if (!result) throw new Error("치수 테스트 연결 정보가 올바르지 않습니다.");
  return result;
}

function cachedModel(normalizationScale = computeStudioBg3dAutoFitScale([20, 12, 8])) {
  const root = new Group();
  const mesh = new Mesh(new BoxGeometry(20, 12, 8), new MeshBasicMaterial());
  mesh.position.set(3, 4, 5);
  root.add(mesh);
  root.scale.setScalar(normalizationScale);
  root.updateWorldMatrix(true, true);
  return { root, normalizationScale };
}

beforeEach(() => { metadata.get.mockReset(); });

describe("원화로 만든 소품의 치수", () => {
  it.each([0.05, 0.37, 3])("높이 %sm GLB를 새 장면에 꺼내고 다시 열어도 실측 크기와 바닥을 유지한다", async height => {
    const built = liftStudioImageTo3dGlb(discImage(32), { subject: "prop", targetHeight: height, resolution: 32 }, { name: "단추" });
    if (!built.ok) throw new Error(built.detail);
    const { scene: root } = await new GLTFLoader().parseAsync(built.value.glb.bytes.buffer, "");
    expect(readStudioBg3dArtworkPropMesh(root, "source")).toBe(root.children[0]);
    expect(hasStudioBg3dArtworkPropSize({ root })).toBe(false);
    const raw = measureStudioBg3dPlacementAsset(root);
    const normalizationScale = computeStudioBg3dAutoFitScale(raw.size);
    root.scale.setScalar(normalizationScale);
    expect(readStudioBg3dArtworkPropMesh(root, "source")).toBeNull();
    const cached = { root, normalizationScale };
    const initial = attachment();
    const source = await loadStudioBg3dMetricAttachment(initial, undefined, initial.hash, cached);
    expect(source.metricPolicy).toBe("authored-metres");
    expect(metadata.get).not.toHaveBeenCalled();
    expect(await loadStudioBg3dMetricAttachment(initial, initial, initial.hash, cached)).toBe(initial);
    const preview = scaleStudioBg3dMetricPlacementAsset({
      modelId: "button", name: "단추", ...measureStudioBg3dPlacementAsset(root),
    }, source, cached);
    expect(preview.size[1]).toBeCloseTo(height, 6);
    expect(preview.localInsertionPoint[1]).toBeCloseTo(0, 6);
    const model = createBgCustomModelInstance("button", 0, [...preview.instanceScale]);
    const saved = adaptStudioBg3dRuntimeToDocument({
      primitives: [], customModels: [model], attachmentByStorageModelId: new Map([["button", source]]),
    });
    const restored = hydrateStudioBg3dDocumentToRuntime({
      document: saved.document, storageModelIdByAttachmentId: new Map([[source.id, "button"]]),
    });
    const instance = restored.customModels[0];
    if (!instance) throw new Error("소품을 복원하지 못했어요.");
    const holder = new Group().add(root);
    holder.scale.fromArray(instance.scale);
    const measured = measureStudioBg3dPlacementAsset(holder);
    expect(measured.size[1]).toBeCloseTo(height, 6);
    expect(measured.localInsertionPoint[1]).toBeCloseTo(0, 6);
    expect(root.scale.x).toBe(normalizationScale);
  });

  it("손 도구는 정적 원본 경계만 재사용하고 표식·행렬·정점이 바뀌면 다시 확인한다", () => {
    const root = new Group();
    const mesh = new Mesh(new BoxGeometry(0.2, 0.4, 0.1).translate(0, 0.2, 0), new MeshBasicMaterial());
    root.add(mesh);
    root.scale.setScalar(5);
    const marker = { version: 1, metricPolicy: "authored-metres", heightMetres: 0.4 };
    root.userData.toonstudioArtworkProp = marker;
    const position = vi.spyOn(mesh, "getVertexPosition");
    const read = () => readStudioBg3dArtworkPropMesh(root, { normalizationScale: 5, cacheOriginalBounds: true });
    expect(read()).toBe(mesh);
    expect(position).toHaveBeenCalled();
    position.mockClear();
    expect(read()).toBe(mesh);
    expect(position).not.toHaveBeenCalled();
    marker.heightMetres = 0.5;
    expect(read()).toBeNull();
    marker.heightMetres = 0.4;
    mesh.position.y = 0.2;
    expect(read()).toBeNull();
    mesh.position.y = 0;
    expect(read()).toBe(mesh);
    position.mockClear();
    mesh.geometry.translate(0, 0.1, 0);
    expect(read()).toBeNull();
    expect(position).toHaveBeenCalled();
    position.mockRestore();
    mesh.geometry.dispose();
    mesh.material.dispose();
  });

  it("높이 범위와 실제 형상, 단일 메시가 일치하지 않으면 단위 표식을 적용하지 않는다", () => {
    const root = new Group();
    const mesh = new Mesh(new BoxGeometry(0.2, 0.4, 0.1).translate(0, 0.2, 0), new MeshBasicMaterial());
    root.add(mesh);
    root.scale.setScalar(5);
    const cached = { root, normalizationScale: 5 };
    const marker = { version: 1, metricPolicy: "authored-metres", heightMetres: 0.4 };
    expect(hasStudioBg3dArtworkPropSize(cached)).toBe(false);
    for (const heightMetres of [0.1, 0.049, 3.01, NaN, Infinity, "0.4"]) {
      root.userData.toonstudioArtworkProp = { ...marker, heightMetres };
      expect(hasStudioBg3dArtworkPropSize(cached)).toBe(false);
    }
    root.userData.toonstudioArtworkProp = marker;
    expect(hasStudioBg3dArtworkPropSize(cached)).toBe(true);
    expect(hasStudioBg3dArtworkPropSize({ root, normalizationScale: NaN })).toBe(false);
    mesh.position.y = 1;
    expect(hasStudioBg3dArtworkPropSize(cached)).toBe(false);
    mesh.position.y = 0;
    root.add(mesh.clone());
    expect(hasStudioBg3dArtworkPropSize(cached)).toBe(false);
    mesh.geometry.dispose();
    mesh.material.dispose();
  });
});

describe("스킨이 있는 상대역과 원고 인물의 축척", () => {
  it.each([1.25, 0.8])("캐시 정규화 %s배를 한 번만 반영하고 회전한 발 중앙을 바닥에 맞춘다", normalizationScale => {
    const body = new BoxGeometry(0.5, 1.6, 0.3).translate(0.06, 0.7, 0.04);
    const count = body.getAttribute("position").count;
    body.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(4 * count), 4));
    body.setAttribute("skinWeight", new Float32BufferAttribute(
      Array.from({ length: count * 4 }, (_, index) => index % 4 === 0 ? 1 : 0), 4,
    ));
    const hips = new Bone();
    const model = new SkinnedMesh(body, new MeshBasicMaterial());
    const root = new Group().add(hips, model);
    model.bind(new Skeleton([hips]));
    // 최초 로딩 후 미터 단위 모델을 편집기 캐시에 맞춘 시점, 아직 첫 렌더 이전이다.
    root.scale.setScalar(normalizationScale);
    const source = createBgCustomModelInstance("cast", 0, [1, 1, 1]);
    const cache = { root, normalizationScale, joints: [] };
    const place = () => placeStudioBg3dImportedModel(source, cache, undefined, {
      classification: "character", heightMeters: 1.72, position: [-0.95, 0, -0.25], rotationYRadians: 0.22,
    });
    const first = place();
    expect(first.scale[1] * normalizationScale * 1.6).toBeCloseTo(1.72, 6);
    const foot = new Vector3(0.06, -0.1, 0.04).multiplyScalar(first.scale[1] * normalizationScale)
      .applyAxisAngle(new Vector3(0, 1, 0), first.rotation[1]).add(new Vector3(...first.position));
    expect(foot.distanceTo(new Vector3(-0.95, 0, -0.25))).toBeLessThan(1e-6);
    root.updateMatrixWorld(true);
    expect(place()).toEqual(first);
    expect(root.scale.toArray()).toEqual([normalizationScale, normalizationScale, normalizationScale]);
    const parent = new Group().add(root);
    parent.position.set(4, 0, 2);
    hips.position.set(0.1, 0.05, 0);
    const next = measureStudioBg3dPlacementAsset(root);
    expect(next.size[1]).toBeCloseTo(1.6 * normalizationScale, 6);
    expect(next.localInsertionPoint[0]).toBeCloseTo(4 + 0.16 * normalizationScale, 6);
    expect(next.localInsertionPoint[1]).toBeCloseTo(-0.05 * normalizationScale, 6);
    model.skeleton.dispose();
    model.material.dispose();
    body.dispose();
  });
});

describe("SKP 원본 미터 배치 정책", () => {
  it("숨긴 먼 SKP 부품은 실제 고스트·접지 크기와 미터 좌표 한도에 포함하지 않는다", () => {
    const root = new Group(), hidden = new Group();
    hidden.userData[STUDIO_BG3D_SKP_NODE_SOURCE_KEY] = {
      version: 1, path: "0.1", definitionName: "보관 부품", guid: "", tag: "", hidden: true, properties: {},
    };
    const geometry = new BoxGeometry(2, 4, 6), material = new MeshBasicMaterial();
    const visible = new Mesh(geometry, material), distant = new Mesh(geometry, material);
    visible.position.set(3, 2, 5); distant.position.set(100_000, -100_000, 100_000);
    hidden.add(distant); root.add(visible, hidden);
    restoreStudioBg3dSkpNodeVisibility(root);
    expect(measureStudioBg3dPlacementAsset(root)).toEqual({ size: [2, 4, 6], localInsertionPoint: [3, 0, 5] });
    expect(resolveStudioBg3dMetricPlacementScale(attachment("authored-metres"), { root, normalizationScale: 1 })).toEqual([1, 1, 1]);
    hidden.visible = true;
    expect(() => measureStudioBg3dPlacementAsset(root)).toThrow("model-bounds-unavailable");
    geometry.dispose(); material.dispose();
  });

  it("새로 기록된 SKP만 정책을 읽고 기존 SKP 자산과 기존 장면은 자동 맞춤을 유지한다", async () => {
    const original = attachment();
    metadata.get.mockResolvedValue({ format: "skp", skpImport: { metricPolicy: "authored-metres" } });
    const authored = await loadStudioBg3dMetricAttachment(original, undefined, original.hash);
    expect(authored.metricPolicy).toBe("authored-metres");
    expect(resolveStudioBg3dMetricPlacementScale(authored, cachedModel())).toEqual([10, 10, 10]);
    expect(await loadStudioBg3dMetricAttachment(original, original, original.hash)).toBe(original);
    expect(metadata.get).toHaveBeenCalledTimes(1);
    metadata.get.mockResolvedValue({ format: "skp", skpImport: { coordinates: { outputUnit: "meter" } } });
    expect(await loadStudioBg3dMetricAttachment(original, undefined, original.hash)).toBe(original);
    metadata.get.mockResolvedValue({ format: "glb", skpImport: { metricPolicy: "authored-metres" } });
    expect(await loadStudioBg3dMetricAttachment(original, undefined, original.hash)).toBe(original);
    expect(resolveStudioBg3dMetricPlacementScale(original, cachedModel())).toEqual([1, 1, 1]);
  });

  it("정책 저장소 오류를 원본 미터 정책 누락으로 바꾸지 않는다", async () => {
    metadata.get.mockRejectedValue(new Error("storage-unavailable"));
    await expect(loadStudioBg3dMetricAttachment(attachment(), undefined, attachment().hash)).rejects.toThrow("storage-unavailable");
  });

  it("GLB에 함께 등록된 SKP 출처는 메타데이터 오류와 독립이며 혼합 자식으로 전파하지 않는다", async () => {
    const cached = cachedModel();
    markStudioBg3dSkpMetricImport(cached);
    metadata.get.mockRejectedValue(new Error("storage-unavailable"));
    const base = attachment();
    expect((await loadStudioBg3dMetricAttachment(base, undefined, base.hash, cached)).metricPolicy).toBe("authored-metres");
    expect(metadata.get).not.toHaveBeenCalled();
    const mixed = new Group();
    mixed.add(cached.root, new Group());
    expect(readStudioBg3dSkpMetricImport(mixed)).toBeUndefined();
  });

  it("고스트 치수와 접지 기준점을 최종 인스턴스 배율과 함께 보정한다", () => {
    const cached = cachedModel();
    const bounds = new Box3().setFromObject(cached.root, true);
    const preview = scaleStudioBg3dMetricPlacementAsset({
      modelId: "storage-model", name: "방", size: [2, 1.2, 0.8],
      localInsertionPoint: [bounds.getCenter(new Vector3()).x, bounds.min.y, bounds.getCenter(new Vector3()).z],
    }, attachment("authored-metres"), cached);
    expect(preview.size).toEqual([20, 12, 8]);
    expect(preview.localInsertionPoint[0]).toBeCloseTo(3);
    expect(preview.localInsertionPoint[1]).toBeCloseTo(-2);
    expect(preview.localInsertionPoint[2]).toBeCloseTo(5);
    expect(preview.instanceScale).toEqual([10, 10, 10]);
  });

  it.each([0.001, 1000])("배율 경계 %s를 실제 문서 저장·복원에서 잘라내지 않는다", (inverse) => {
    const scale = resolveStudioBg3dMetricInstanceScale("authored-metres", cachedModel(1 / inverse));
    const source = attachment("authored-metres");
    const saved = adaptStudioBg3dRuntimeToDocument({
      primitives: [], customModels: [createBgCustomModelInstance("storage-model", 0, scale)],
      attachmentByStorageModelId: new Map([["storage-model", source]]),
    });
    const parsed = parseStudioBg3dSceneDocument(serializeStudioBg3dSceneDocument(saved.document) ?? "");
    if (!parsed) throw new Error("저장한 미터 배율 문서를 읽지 못했습니다.");
    expect(parsed?.attachments[0]?.metricPolicy).toBe("authored-metres");
    const restored = hydrateStudioBg3dDocumentToRuntime({ document: parsed, storageModelIdByAttachmentId: new Map([[source.id, "restored-model"]]) });
    expect(restored.ok).toBe(true);
    expect(restored.customModels[0]?.scale).toEqual([inverse, inverse, inverse]);
  });

  it.each([0.000999, 1000.001, 0, Number.NaN, Number.POSITIVE_INFINITY])("문서 범위 밖 역배율 %s를 조용히 보정하지 않고 거부한다", (inverse) => {
    expect(() => resolveStudioBg3dMetricInstanceScale("authored-metres", cachedModel(1 / inverse))).toThrow(StudioBg3dModelMetricPolicyError);
  });

  it("캐시 부재·비균일 정규화·좌표 한도 초과를 거부하고 기존 배치는 캐시 없이도 1배를 유지한다", () => {
    expect(resolveStudioBg3dMetricInstanceScale(undefined, undefined)).toEqual([1, 1, 1]);
    expect(() => resolveStudioBg3dMetricInstanceScale("authored-metres", undefined)).toThrow(StudioBg3dModelMetricPolicyError);
    const cached = cachedModel();
    cached.root.scale.y = 0.2;
    expect(() => resolveStudioBg3dMetricPlacementScale(attachment("authored-metres"), cached)).toThrow(StudioBg3dModelMetricPolicyError);
    cached.root.scale.y = 0.1;
    cached.root.position.x = 2000;
    expect(() => resolveStudioBg3dMetricPlacementScale(attachment("authored-metres"), cached)).toThrow(StudioBg3dModelMetricPolicyError);
  });

  const policies: readonly ("authored-metres" | undefined)[] = [undefined, "authored-metres"];
  it.each(policies)("정책 %s의 저장 후 부모·월드 변환과 실제 형상 크기를 유지한다", (policy) => {
    const cached = cachedModel();
    const scale = resolveStudioBg3dMetricPlacementScale(attachment(policy), cached);
    const parent: BgPrimitive = { id: "parent", kind: "box", color: "#aabbcc", position: [7, 8, 9], rotation: [0.2, 0.7, 0.1], scale: [2, 1.5, 0.75] };
    const model: BgCustomModelInstance = { ...createBgCustomModelInstance("storage-model", 0, scale), parentId: parent.id, position: [2, 3, 4], rotation: [0.4, -0.2, 0.3] };
    const source = attachment(policy);
    const saved = adaptStudioBg3dRuntimeToDocument({ primitives: [parent], customModels: [model], attachmentByStorageModelId: new Map([[model.modelId, source]]) });
    const parsed = parseStudioBg3dSceneDocument(serializeStudioBg3dSceneDocument(saved.document) ?? "");
    if (!parsed) throw new Error("저장한 부모 변환 문서를 읽지 못했습니다.");
    expect(parsed?.attachments[0]?.metricPolicy).toBe(policy);
    const restored = hydrateStudioBg3dDocumentToRuntime({ document: parsed, storageModelIdByAttachmentId: new Map([[source.id, model.modelId]]) });
    expect(restored.ok).toBe(true);
    const actualModel = restored.customModels[0];
    const actualParent = restored.primitives[0];
    if (!actualModel || !actualParent) throw new Error("복원한 부모와 모델이 없습니다.");
    expect(actualModel.scale).toEqual(scale);
    expect(actualModel.parentId).toBe(parent.id);
    const parentGroup = new Group();
    parentGroup.position.fromArray(actualParent.position);
    parentGroup.rotation.set(...actualParent.rotation);
    parentGroup.scale.fromArray(actualParent.scale);
    const instanceGroup = new Group();
    instanceGroup.position.fromArray(actualModel.position);
    instanceGroup.rotation.set(...actualModel.rotation);
    instanceGroup.scale.fromArray(actualModel.scale);
    instanceGroup.add(cached.root);
    parentGroup.add(instanceGroup);
    parentGroup.updateWorldMatrix(true, true);
    const expectedRoot = cached.root.clone();
    expectedRoot.scale.setScalar(policy ? 1 : cached.normalizationScale);
    instanceGroup.scale.setScalar(1);
    instanceGroup.add(expectedRoot);
    parentGroup.updateWorldMatrix(true, true);
    const expected = new Vector3(10, 6, 4).applyMatrix4(expectedRoot.children[0].matrixWorld);
    instanceGroup.scale.fromArray(actualModel.scale);
    parentGroup.updateWorldMatrix(true, true);
    const actual = new Vector3(10, 6, 4).applyMatrix4(cached.root.children[0].matrixWorld);
    expect(actual.distanceTo(expected)).toBeLessThan(1e-10);
  });
});
