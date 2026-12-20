import { Box3, Group, PerspectiveCamera, BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { createStudioStageAlleyView, isStudioStageAlleyViewVisible, stageAlleyFrame } from "./studio-stage-alley-view";

import { rememberStageModelFootprint } from "./studio-stage-model-contact";
import { findStageAlley, studioStageLocationLight } from "./studio-stage-location-light";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as base } from "./studio-bg3d-scene-document";

function withAlley(check: (mesh: Mesh) => void) {
  const { positions, colors, indices } = createStudioStageAlleyView();
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  const mesh = new Mesh(geometry, new MeshBasicMaterial({
    vertexColors: true, fog: false, toneMapped: false, transparent: true, opacity: 1, depthWrite: true,
  }));
  try {
    check(mesh);
  } finally {
    geometry.dispose();
    mesh.material.dispose();
  }
}

describe("야간 골목 원경", () => {
  it("카탈로그의 골목 한 곳과 야간 배경을 함께 쓸 때만 원경을 제공한다", () => {
    const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(item => item.fileName === "urban_neon_alley.glb")!;
    const background = studioStageLocationLight(asset.id, [0, 0, 0], base)!.background;
    expect(background.stageScenery).toBe("street");
    const alley = { id: "lane", modelId: "storage" };
    const host = { customModels: [alley], attachmentByStorageModelIdRef: { current: new Map([["storage", { hash: asset.sha256 }]]) } };
    expect(findStageAlley(host, background)).toBe("lane");
    expect(findStageAlley({ ...host, customModels: [alley, { ...alley, id: "copy" }] }, background)).toBeUndefined();
    expect(findStageAlley({ ...host, effectivelyVisibleLayerIds: new Set() }, background)).toBeUndefined();
    expect(findStageAlley({ customModels: [alley] }, background)).toBeUndefined();
    expect(findStageAlley(host, { ...background, mode: "transparent" })).toBeUndefined();
    expect(findStageAlley(host, { ...background, color: "#123456" })).toBeUndefined();
  });

  it("회전·이동·축척을 따라가고 카메라마다 뒤쪽과 숨긴 배경을 제외한다", () => withAlley(mesh => {
    const room = new Group(), anchor = new Group(), root = new Group();
    room.add(anchor);
    anchor.add(root);
    root.scale.setScalar(0.25);
    room.scale.setScalar(5);
    room.position.set(4, 1, 6);
    room.rotation.y = Math.PI / 3;
    room.updateMatrixWorld(true);
    rememberStageModelFootprint(anchor, new Box3(new Vector3(-2, 0, -3), new Vector3(2, 8, 3)), root);
    const update = stageAlleyFrame();
    const aim = (z: number) => {
      const camera = new PerspectiveCamera();
      camera.position.copy(root.localToWorld(new Vector3(0, 1.3, z)));
      camera.lookAt(root.localToWorld(new Vector3(0, 1.3, 0)));
      camera.updateMatrixWorld(true);
      update(mesh, camera, anchor);
    };
    aim(4);
    expect(mesh.matrixWorld.equals(root.matrixWorld)).toBe(true);
    expect(mesh.geometry.drawRange.count).toBe(Infinity);
    aim(-11);
    expect(mesh.geometry.drawRange.count).toBe(0);
    room.position.z -= 8;
    aim(7);
    expect(mesh.matrixWorld.equals(root.matrixWorld)).toBe(true);
    expect(mesh.geometry.drawRange.count).toBe(Infinity);
    room.visible = false;
    aim(7);
    expect(mesh.geometry.drawRange.count).toBe(0);
  }));

  it("세트 끝에서만 이어지며 같은 원고를 다시 열면 정점·색·면이 일치한다", () => {
    const data = createStudioStageAlleyView();
    const copy = createStudioStageAlleyView();
    const { positions, colors, indices } = data;
    for (const key of ["positions", "colors", "indices"] as const) {
      expect(Buffer.from(data[key].buffer).equals(Buffer.from(copy[key].buffer))).toBe(true);
    }
    expect(positions.length).toBe(colors.length);
    expect(positions.length % 3).toBe(0);
    expect(indices.length % 3).toBe(0);
    expect(indices).toBeInstanceOf(Uint16Array);
    expect(indices.length / 3).toBeLessThan(2048);
    expect(positions.byteLength + colors.byteLength + indices.byteLength).toBeLessThan(96 * 1024);
    expect(positions.every((v, i) => Number.isFinite(v) && (i % 3 !== 2 || v <= -7))).toBe(true);
    expect(colors.every(v => v >= 0 && v <= 1)).toBe(true);
    expect(indices.every(index => index < positions.length / 3)).toBe(true);
    const a = new Vector3(), b = new Vector3(), c = new Vector3();
    let smallest = Infinity;
    for (let i = 0; i < indices.length; i += 3) {
      a.fromArray(positions, indices[i] * 3);
      b.fromArray(positions, indices[i + 1] * 3).sub(a);
      c.fromArray(positions, indices[i + 2] * 3).sub(a);
      smallest = Math.min(smallest, b.cross(c).lengthSq());
    }
    expect(smallest).toBeGreaterThan(1e-10);
  });

  it("도로와 건물이 입구 전체를 채우되 카메라와 배우 사이로 나오지 않는다", () => {
    withAlley(mesh => {
      const ray = new Raycaster();
      for (const eye of [new Vector3(0, 5.7, 19), new Vector3(-1.3, 1.58, 6)]) {
        for (const x of [-2.95, -1.7, 0, 1.7, 2.95]) {
          for (const y of [0.16, 0.63, 1.62, 2.85, 3.9]) {
            const end = new Vector3(x, y, -7);
            ray.set(eye, end.clone().sub(eye).normalize());
            expect(ray.intersectObject(mesh)[0]?.distance).toBeGreaterThanOrEqual(eye.distanceTo(end) - 0.001);
          }
        }
        for (const x of [-1.83, -0.94, 0.18, 1.12, 1.84]) {
          for (const y of [0.16, 1.45, 2.06]) {
            const actor = new Vector3(x, y, 0.7);
            ray.set(eye, actor.clone().sub(eye).normalize());
            expect(ray.intersectObject(mesh).every(hit => hit.distance > eye.distanceTo(actor))).toBe(true);
          }
        }
      }
    });
  });

  it("가게와 뒤편의 아파트, 하늘을 떨어뜨려 시점마다 겹치는 위치가 바뀐다", () => {
    withAlley(mesh => {
      const hits = new Raycaster(new Vector3(0.1, 1.61, 2), new Vector3(0, 0, -1)).intersectObject(mesh);
      expect(hits.some(hit => hit.point.z > -15)).toBe(true);
      expect(hits.some(hit => hit.point.z < -19 && hit.point.z > -30)).toBe(true);
      expect(hits.some(hit => hit.point.z < -30)).toBe(true);
    });
  });

  it("반대 방향으로 돌아선 카메라 앞에 연장 도로가 튀어나오지 않는다", () => {
    expect(isStudioStageAlleyViewVisible(19, -1)).toBe(true);
    expect(isStudioStageAlleyViewVisible(-7, 1)).toBe(true);
    expect(isStudioStageAlleyViewVisible(-9, -1)).toBe(true);
    expect(isStudioStageAlleyViewVisible(-9, 0)).toBe(false);
    expect(isStudioStageAlleyViewVisible(-19, 1)).toBe(false);
    expect(isStudioStageAlleyViewVisible(Number.NaN, -1)).toBe(false);
    expect(isStudioStageAlleyViewVisible(0, Infinity)).toBe(false);
  });
});
