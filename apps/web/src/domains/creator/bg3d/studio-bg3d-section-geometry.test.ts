import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createStudioBg3dSectionPlane } from "../contracts/studio-bg3d-section-planes";
import { createStudioBg3dSectionLoops, triangulateStudioBg3dSectionLoops, type SectionPoint } from "./studio-bg3d-section-contours";
import { collectStudioBg3dSectionGeometry, studioBg3dSectionGeometrySignature } from "./studio-bg3d-section-geometry";
import { buildStudioBg3dSectionSurfaces } from "./studio-bg3d-section-mesh";
import { registerStudioBg3dCaptureExcludedObject, registerStudioBg3dDepthExcludedObject } from "./studio-bg3d-capture-exclusion";

const horizontal = createStudioBg3dSectionPlane("horizontal", "수평", [0, 0, 0], [0, -1, 0]);
function fixture(geometry: THREE.BufferGeometry = new THREE.BoxGeometry(2, 2, 2)) {
  const scene = new THREE.Scene(), mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()); scene.add(mesh); return { scene, mesh };
}
const segments = (loop: readonly SectionPoint[]) => loop.map((a, index) => ({ a, b: loop[(index + 1) % loop.length] }));

describe("실제 월드 기하의 단면 채움", () => {
  it("실제 부모 이동·회전·비균등 스케일의 indexed/non-indexed 메시를 같은 면적으로 자른다", () => {
    for (const indexed of [true, false]) {
      const geometry = new THREE.BoxGeometry(2, 2, 2), { scene, mesh } = fixture(indexed ? geometry : geometry.toNonIndexed());
      const parent = new THREE.Group(); parent.position.set(10, 0, -6); parent.rotation.y = Math.PI / 4; parent.scale.set(2, 3, 1); parent.add(mesh); scene.add(parent);
      const build = buildStudioBg3dSectionSurfaces(collectStudioBg3dSectionGeometry(scene).sources, [{ ...horizontal, origin: [10, 0, -6] }]);
      expect(build.warnings).toEqual([]); expect(build.sourceTriangles).toBe(12); expect(build.surfaces[0]?.area).toBeCloseTo(8, 6);
      expect(build.surfaces[0]?.loops).toBe(1);
      const position = build.surfaces[0]?.positions; if (!position) throw Error("단면 없음");
      for (let i = 0; i < position.length; i += 3) { expect(position[i]).toBeGreaterThan(7); expect(position[i + 2]).toBeLessThan(-3); expect(Math.abs(position[i + 1])).toBeLessThan(1e-4); }
    }
  });
  it("실제 ExtrudeGeometry의 구멍을 보존하고 내부에 삼각형을 만들지 않는다", () => {
    const shape = new THREE.Shape().moveTo(-2, -2).lineTo(2, -2).lineTo(2, 2).lineTo(-2, 2).closePath();
    const hole = new THREE.Path().moveTo(-1, -1).lineTo(-1, 1).lineTo(1, 1).lineTo(1, -1).closePath(); shape.holes.push(hole);
    const { scene } = fixture(new THREE.ExtrudeGeometry(shape, { depth: 2, bevelEnabled: false, steps: 1 }));
    const plane = createStudioBg3dSectionPlane("tube", "중공 벽", [0, 0, 1], [0, 0, -1]);
    const output = buildStudioBg3dSectionSurfaces(collectStudioBg3dSectionGeometry(scene).sources, [plane]);
    expect(output.warnings).toEqual([]); expect(output.surfaces[0]?.loops).toBe(2); expect(output.surfaces[0]?.area).toBeCloseTo(12, 6);
    const positions = output.surfaces[0]?.positions; if (!positions) throw Error("채움 없음");
    for (let i = 0; i < positions.length; i += 9) {
      const x = (positions[i] + positions[i + 3] + positions[i + 6]) / 3, y = (positions[i + 1] + positions[i + 4] + positions[i + 7]) / 3;
      expect(Math.abs(x) >= 1 - 1e-6 || Math.abs(y) >= 1 - 1e-6).toBe(true);
      const a = new THREE.Vector3().fromArray(positions, i), b = new THREE.Vector3().fromArray(positions, i + 3), c = new THREE.Vector3().fromArray(positions, i + 6);
      expect(b.sub(a).cross(c.sub(a)).z).toBeGreaterThan(0);
    }
  });
  it("3개 반공간을 교차 적용하며 각 캡도 나머지 두 평면에 맞춰 자른다", () => {
    const { scene } = fixture();
    const planes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((n, index) => createStudioBg3dSectionPlane(`p${index}`, `평면 ${index}`, [0, 0, 0], [n[0], n[1], n[2]]));
    const result = buildStudioBg3dSectionSurfaces(collectStudioBg3dSectionGeometry(scene).sources, planes);
    expect(result.warnings).toEqual([]); expect(result.surfaces).toHaveLength(3);
    for (const surface of result.surfaces) { expect(surface.area).toBeCloseTo(1, 6); expect([...surface.positions].every((v) => v >= -1e-6 && v <= 1.00001)).toBe(true); }
  });
  it("정점·모서리를 통과하는 절단은 닫고, 기존 면에 접할 뿐인 평면은 가짜 채움을 만들지 않는다", () => {
    const { scene } = fixture(), sources = collectStudioBg3dSectionGeometry(scene).sources;
    const edge = createStudioBg3dSectionPlane("edge", "모서리", [0, 0, 0], [1, 1, 0]);
    const result = buildStudioBg3dSectionSurfaces(sources, [edge]); expect(result.warnings).toEqual([]); expect(result.surfaces[0]?.area).toBeCloseTo(4 * Math.SQRT2, 6);
    const tangent = buildStudioBg3dSectionSurfaces(sources, [{ ...horizontal, origin: [0, 1, 0] }]); expect(tangent.surfaces[0]?.positions).toHaveLength(0);
  });
  it("숨긴 부모·재질 그룹·drawRange·등록 helper를 실제 그리기 범위대로 처리한다", () => {
    const { scene, mesh } = fixture(), hidden = new THREE.Group(), copy = mesh.clone(); hidden.visible = false; hidden.add(copy); scene.add(hidden);
    const helper = mesh.clone(), sky = mesh.clone(); scene.add(helper, sky); registerStudioBg3dCaptureExcludedObject(helper); registerStudioBg3dDepthExcludedObject(sky);
    mesh.userData.studioBg3dCaptureExcluded = true;
    expect(collectStudioBg3dSectionGeometry(scene).sources).toHaveLength(1);
    const before = studioBg3dSectionGeometrySignature(scene); mesh.material.colorWrite = false;
    expect(collectStudioBg3dSectionGeometry(scene).sources).toHaveLength(0); expect(studioBg3dSectionGeometrySignature(scene)).not.toBe(before); mesh.material.colorWrite = true;
    mesh.geometry.setDrawRange(0, 6); expect(collectStudioBg3dSectionGeometry(scene).sources[0]?.triangles).toHaveLength(18);
    mesh.geometry.setDrawRange(0, Infinity);
    const materials = Array.from({ length: 6 }, () => new THREE.MeshStandardMaterial()); materials[4].visible = false;
    const grouped = new THREE.Mesh(mesh.geometry, materials); scene.remove(mesh); scene.add(grouped);
    const result = buildStudioBg3dSectionSurfaces(collectStudioBg3dSectionGeometry(scene).sources, [horizontal]);
    expect(result.skippedMeshes).toBe(1); expect(result.surfaces[0]?.positions).toHaveLength(0); expect(result.warnings[0]).toContain("닫히지");
  });
  it("실제 instancing·morph 현재 좌표를 읽고 변경 시 캐시 지문이 달라진다", () => {
    const scene = new THREE.Scene(), geometry = new THREE.BoxGeometry(2, 2, 2);
    const instance = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial(), 2);
    instance.setMatrixAt(0, new THREE.Matrix4().makeTranslation(3, 0, 0)); instance.setMatrixAt(1, new THREE.Matrix4().makeScale(2, 1, 1)); instance.instanceMatrix.needsUpdate = true; scene.add(instance);
    expect(buildStudioBg3dSectionSurfaces(collectStudioBg3dSectionGeometry(scene).sources, [horizontal]).surfaces[0]?.area).toBeCloseTo(12);
    const before = studioBg3dSectionGeometrySignature(scene); instance.setMatrixAt(1, new THREE.Matrix4().makeTranslation(10, 0, 0)); instance.instanceMatrix.needsUpdate = true;
    expect(studioBg3dSectionGeometrySignature(scene)).not.toBe(before);
    scene.remove(instance);
    const position = geometry.getAttribute("position"), morph = position.clone(); for (let i = 0; i < morph.count; i += 1) morph.setX(i, morph.getX(i) * 3);
    geometry.morphAttributes.position = [morph]; const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()); scene.add(mesh);
    if (!mesh.morphTargetInfluences) throw Error("morph 초기화 없음"); mesh.morphTargetInfluences[0] = 1;
    expect(buildStudioBg3dSectionSurfaces(collectStudioBg3dSectionGeometry(scene).sources, [horizontal]).surfaces[0]?.area).toBeCloseTo(12);
  });
  it("카메라 레이어에서 보이는 메시만 채우되 부모 레이어를 자식에 잘못 상속하지 않는다", () => {
    const { scene, mesh } = fixture(), parent = new THREE.Group(), other = mesh.clone(), camera = new THREE.PerspectiveCamera();
    other.position.x = 10; other.layers.set(1); parent.add(other); scene.add(parent);
    const before = studioBg3dSectionGeometrySignature(scene, camera); camera.layers.set(1);
    expect(studioBg3dSectionGeometrySignature(scene, camera)).not.toBe(before);
    const sources = collectStudioBg3dSectionGeometry(scene, camera).sources; expect(sources).toHaveLength(1);
    const cap = buildStudioBg3dSectionSurfaces(sources, [horizontal]).surfaces[0]; expect(cap?.area).toBeCloseTo(4);
    if (!cap) throw Error("레이어 단면 없음");
    for (let i = 0; i < cap.positions.length; i += 3) expect(cap.positions[i]).toBeGreaterThanOrEqual(9);
  });
  it("스킨 바인드 포즈가 아닌 현재 뼈 변환의 월드 정점을 사용한다", () => {
    const scene = new THREE.Scene(), geometry = new THREE.BoxGeometry(2, 2, 2), count = geometry.getAttribute("position").count;
    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
    const weights = new Float32Array(count * 4); for (let i = 0; i < count; i += 1) weights[i * 4] = 1;
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
    const bone = new THREE.Bone(), mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial()); mesh.add(bone); scene.add(mesh); mesh.bind(new THREE.Skeleton([bone])); bone.position.x = 5;
    const sources = collectStudioBg3dSectionGeometry(scene).sources, positions = sources[0]?.triangles; if (!positions) throw Error("정점 없음");
    for (let i = 0; i < positions.length; i += 3) expect(positions[i]).toBeGreaterThanOrEqual(4);
    expect(buildStudioBg3dSectionSurfaces(sources, [horizontal]).surfaces[0]?.area).toBeCloseTo(4);
  });
  it("전체 장면 삼각형·3평면 교차선 예산을 개별 메시마다 초기화하지 않는다", () => {
    const large = { name: "large", triangles: new Float64Array(60_000 * 9) };
    expect(() => buildStudioBg3dSectionSurfaces([large, large], [horizontal])).toThrow(/100,000/u);
    const triangle = [-1, -1, -1, 1, 1, -1, 1, -1, 1], triangles = new Float64Array(4001 * 9);
    for (let i = 0; i < 4001; i += 1) triangles.set(triangle, i * 9);
    const planes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((n, i) => createStudioBg3dSectionPlane(`p${i}`, `평면 ${i}`, [0, 0, 0], [n[0], n[1], n[2]]));
    expect(() => buildStudioBg3dSectionSurfaces([{ name: "many", triangles }], planes)).toThrow(/12,000/u);
  });
  it("잘못된 인덱스·비유한 좌표를 거부하고 알파 구멍·사용자 변형은 채움으로 덮지 않는다", () => {
    const { scene, mesh } = fixture(); mesh.geometry.setIndex([9999, 0, 1]); expect(() => collectStudioBg3dSectionGeometry(scene)).toThrow(/인덱스/u);
    const transparent = fixture(); transparent.mesh.material.transparent = true; transparent.mesh.material.opacity = 0.5;
    expect(collectStudioBg3dSectionGeometry(transparent.scene)).toMatchObject({ sources: [], skipped: 1 });
    transparent.mesh.material.opacity = 1; transparent.mesh.material.map = new THREE.Texture();
    expect(collectStudioBg3dSectionGeometry(transparent.scene)).toMatchObject({ sources: [], skipped: 1 });
    transparent.mesh.material.transparent = false; transparent.mesh.material.map = null; transparent.mesh.material.clippingPlanes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), 0)];
    expect(collectStudioBg3dSectionGeometry(transparent.scene)).toMatchObject({ sources: [], skipped: 1 });
    expect(() => buildStudioBg3dSectionSurfaces([{ name: "bad", triangles: new Float64Array([NaN, 0, 0, 1, 0, 0, 0, 1, 0]) }], [horizontal])).toThrow(/좌표/u);
  });
});

describe("닫힌 윤곽·중첩 구멍의 유효성", () => {
  const outer: SectionPoint[] = [[-3, -3], [3, -3], [3, 3], [-3, 3]], hole: SectionPoint[] = [[-2, -2], [2, -2], [2, 2], [-2, 2]], island: SectionPoint[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  it("순서·방향이 뒤섞인 교차선을 닫고 2중 구멍 속 섬을 다시 채운다", () => {
    const edges = [...segments(hole), ...segments(outer), ...segments(island)].reverse().map((edge, i) => i % 2 ? { a: edge.b, b: edge.a } : edge);
    const loops = createStudioBg3dSectionLoops(edges, 1e-6), result = triangulateStudioBg3dSectionLoops(loops, 1e-6);
    expect(loops).toHaveLength(3); expect(result.area).toBe(24);
  });
  it("열린 3점 체인·분기·중복 면을 닫힌 면으로 추측하지 않는다", () => {
    expect(() => createStudioBg3dSectionLoops(segments(outer).slice(0, 3), 1e-6)).toThrow(/닫히지/u);
    expect(() => createStudioBg3dSectionLoops([...segments(outer), { a: outer[0], b: [0, 0] }], 1e-6)).toThrow();
    expect(() => createStudioBg3dSectionLoops([...segments(outer), ...segments(outer)], 1e-6)).toThrow(/중복/u);
  });
  it("자기 교차와 외곽에 닿는 구멍을 fail closed 처리한다", () => {
    expect(() => triangulateStudioBg3dSectionLoops([[[0, 0], [3, 2], [0, 3], [2, 0]]], 1e-6)).toThrow(/교차/u);
    expect(() => triangulateStudioBg3dSectionLoops([outer, [[-3, -1], [0, -1], [0, 1], [-3, 1]]], 1e-6)).toThrow(/맞닿아/u);
  });
});
