import { DoubleSide, Euler, Matrix4, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { STUDIO_ASSET3D_WEBTOON_PROP_ASSETS } from "../scene-3d/studio-asset3d-character-lab-diorama-catalog";
import { makeGeometry } from "../studio-background-3d-primitives";
import { buildAsset3dPropDetailedPrimitives } from "./studio-bg3d-prop-diorama-builders";
import type { Bg3dPrimitiveItem } from "./studio-bg3d-rea-primitives";
import { toBgPrimitives } from "./studio-bg3d-rea-webtoon-background-engine";
import { parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { detailStudioVehicleProp } from "./studio-bg3d-vehicle-props";

const origin = [-2.6, 0.7] as const;
const prefix = "varco3d_prop_121_3";
const variants = [
  ["prop_commuter_bicycle", 2], ["prop_delivery_scooter", 2], ["prop_city_bus", 4],
  ["prop_yellow_sedan_taxi", 4], ["prop_white_hatchback_car", 4],
] as const;

function compact(id: string) {
  const entry = STUDIO_ASSET3D_WEBTOON_PROP_ASSETS.find((p) => p.id === id);
  if (!entry) throw new Error(`카탈로그에 ${id} 소품이 없습니다.`);
  const parts = buildAsset3dPropDetailedPrimitives(entry, origin, prefix);
  return { entry, parts };
}

function measure(item: Bg3dPrimitiveItem) {
  const geometry = makeGeometry(item.shape);
  try {
    const matrix = new Matrix4().makeRotationFromEuler(new Euler(...item.rotation));
    matrix.scale(new Vector3(...item.scale)).setPosition(...item.position);
    geometry.applyMatrix4(matrix);
    geometry.computeBoundingBox();
    if (!geometry.boundingBox) throw new Error(`경계를 계산하지 못했습니다. ${item.id}`);
    return { ...item, bounds: geometry.boundingBox, matrix };
  } finally {
    geometry.dispose();
  }
}

function model(id: string) {
  const { entry, parts } = compact(id);
  const before = JSON.stringify(parts);
  const detailed = detailStudioVehicleProp(entry, parts, origin, prefix);
  expect(JSON.stringify(parts)).toBe(before);
  const measured = detailed.map(measure);
  const find = (suffix: string) => {
    const item = measured.find((p) => p.id === `${prefix}-${id}-${suffix}`);
    if (!item) throw new Error(`${id}의 ${suffix} 부품이 없습니다.`);
    return item;
  };
  return { entry, parts, detailed, measured, find };
}

describe("장면에 놓은 상세 탈것", () => {
  it("다른 소품과 잘못된 조립 기준에는 간략본 자체를 돌려준다", () => {
    const desk = compact("prop_school_desk_chair");
    expect(detailStudioVehicleProp(desk.entry, desk.parts, origin, prefix)).toBe(desk.parts);
    const bike = compact("prop_commuter_bicycle");
    expect(detailStudioVehicleProp(bike.entry, bike.parts, origin, "different")).toBe(bike.parts);
  });

  it.each(variants)("%s의 실제 타이어 %i개가 바닥에 닿고 부품이 규격 안에서 이어진다", (id, wheels) => {
    const { entry, parts, measured } = model(id);
    const [width, depth, height] = entry.footprintMeters;
    expect(measured.length).toBeLessThanOrEqual(56);
    expect(new Set(measured.map((p) => p.id)).size).toBe(measured.length);
    expect(measured.filter((p) => p.tags.includes("varco3d-prop")).map((p) => p.id)).toEqual([parts[0]?.id]);
    expect(measured.slice(1).every((p) => p.tags.includes("varco3d-prop-detail"))).toBe(true);
    const tires = measured.filter((p) => p.id.includes("-wheel-"));
    expect(tires).toHaveLength(wheels);
    for (const { bounds } of tires) {
      expect(bounds.min.y).toBeCloseTo(0, 4);
      const size = bounds.getSize(new Vector3());
      expect(size.x).toBeCloseTo(size.y, 4);
      expect(size.z).toBeLessThan(size.x / 2);
    }
    // 저장 좌표와 도형 배율의 반올림 오차만 허용한다.
    const joined = new Set(tires);
    for (const item of joined) {
      const contact = item.bounds.clone().expandByScalar(0.001);
      for (const p of measured) if (!joined.has(p) && contact.intersectsBox(p.bounds)) joined.add(p);
    }
    expect(measured.filter((p) => !joined.has(p)).map((p) => p.id)).toEqual([]);
    for (const { bounds, id: name } of measured) {
      expect(bounds.min.y, name).toBeGreaterThanOrEqual(-0.001);
      expect(bounds.max.y, name).toBeLessThanOrEqual(height + 0.001);
      expect(bounds.min.x, name).toBeGreaterThanOrEqual(origin[0] - width / 2 - 0.001);
      expect(bounds.max.x, name).toBeLessThanOrEqual(origin[0] + width / 2 + 0.001);
      expect(bounds.min.z, name).toBeGreaterThanOrEqual(origin[1] - depth / 2 - 0.001);
      expect(bounds.max.z, name).toBeLessThanOrEqual(origin[1] + depth / 2 + 0.001);
    }
  });

  it.each(variants)("%s를 원고에 저장하고 열어도 도형과 조립 정보가 남는다", (id) => {
    const { entry, detailed } = model(id);
    const primitives = toBgPrimitives(detailed);
    const { document, diagnostics } = adaptStudioBg3dRuntimeToDocument({
      primitives, customModels: [], attachmentByStorageModelId: new Map(),
    });
    expect(diagnostics).toEqual([]);
    const raw = serializeStudioBg3dSceneDocument(document);
    const saved = raw && parseStudioBg3dSceneDocument(raw);
    if (!saved) throw new Error(`${id} 원고를 다시 열지 못했습니다.`);
    const restored = hydrateStudioBg3dDocumentToRuntime({ document: saved, storageModelIdByAttachmentId: new Map() });
    expect(restored.ok).toBe(true);
    expect(restored.primitives).toHaveLength(primitives.length);
    for (const item of primitives) {
      const reopened = restored.primitives.find((p) => p.id === item.id);
      if (!reopened) throw new Error(`재개방 중 누락된 부품 ${item.id}`);
      expect(reopened.kind).toBe(item.kind);
      expect(reopened.position).toEqual(item.position);
      expect(reopened.scale).toEqual(item.scale);
      expect(reopened.componentRef).toEqual({ id, name: entry.labelKo });
      expect(new Set(reopened.tags)).toEqual(new Set(item.tags));
      for (const axis of [0, 1, 2] as const) {
        expect(Math.cos(reopened.rotation[axis] - item.rotation[axis])).toBeCloseTo(1, 8);
      }
    }
  });

  it("자전거의 두 바퀴에는 축과 스포크가 있고 옆에서 보면 그 사이로 배경이 보인다", () => {
    const { detailed, find } = model("prop_commuter_bicycle");
    const material = new MeshBasicMaterial({ side: DoubleSide });
    const meshes = detailed.map((p) => {
      const mesh = new Mesh(makeGeometry(p.shape), material);
      mesh.position.set(...p.position);
      mesh.rotation.set(...p.rotation);
      mesh.scale.set(...p.scale);
      mesh.updateMatrixWorld();
      return mesh;
    });
    try {
      const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1));
      function blocked(x: number, y: number) {
        ray.ray.origin.set(x, y, origin[1] + 1);
        return ray.intersectObjects(meshes, false).length > 0;
      }
      for (const end of ["front", "rear"]) {
        const [x, y] = find(`wheel-${end}`).position;
        expect(blocked(x, y)).toBe(true);
        expect(blocked(x + 0.304, y)).toBe(true);
        expect(find(`hub-${end}`).bounds.containsPoint(new Vector3(x, y, origin[1]))).toBe(true);
        const rim = find(`rim-${end}`);
        const spokes = detailed.filter((p) => p.id.includes(`-spoke-${end}-`));
        expect(spokes).toHaveLength(4);
        for (const spoke of spokes) expect(spoke.scale[1]).toBeGreaterThan(rim.bounds.max.x - rim.bounds.min.x);
        let open = 0;
        for (let i = 0; i < 48; i++) {
          const angle = i * Math.PI / 24;
          if (!blocked(x + 0.194 * Math.cos(angle), y + 0.194 * Math.sin(angle))) open++;
        }
        expect(open).toBeGreaterThan(26);
      }
    } finally {
      for (const mesh of meshes) mesh.geometry.dispose();
      material.dispose();
    }
  });

  it.each(["prop_yellow_sedan_taxi", "prop_white_hatchback_car"])("%s의 경사진 유리와 양쪽 기둥이 지붕까지 이어진다", (id) => {
    const { find } = model(id);
    const belt = find("belt");
    const roof = find(id === "prop_yellow_sedan_taxi" ? "cabin" : "hatch-cabin");
    for (const end of ["f", "r"]) {
      const pane = find(end === "f" ? "windshield" : "rear-glass");
      const top = new Vector3(0, 0, 0.5).applyMatrix4(pane.matrix);
      const base = new Vector3((end === "f" ? 1 : -1) * Math.sqrt(3) / 4, 0, -0.25).applyMatrix4(pane.matrix);
      expect(Math.abs(top.x - base.x)).toBeGreaterThan(0.3);
      expect(Math.abs(top.y - roof.bounds.min.y)).toBeLessThan(0.001);
      expect(Math.abs(base.y - belt.bounds.max.y)).toBeLessThan(0.001);
      for (const side of ["l", "r"]) {
        const pillar = find(`pillar-${end}${side}`);
        const upper = new Vector3(0, 0.5, 0).applyMatrix4(pillar.matrix);
        const lower = new Vector3(0, -0.5, 0).applyMatrix4(pillar.matrix);
        expect(Math.hypot(upper.x - top.x, upper.y - top.y)).toBeLessThan(0.0015);
        expect(Math.hypot(lower.x - base.x, lower.y - base.y)).toBeLessThan(0.0015);
        expect(find(`handle-${end}${side}`).bounds.intersectsBox(belt.bounds)).toBe(true);
      }
      const arch = find(`arch-${end}`);
      const tire = find(`wheel-${end}`);
      expect(arch.bounds.max.y).toBeGreaterThan(tire.bounds.max.y);
      expect(arch.bounds.max.z).toBeLessThan(tire.bounds.max.z);
    }
  });

  it("버스 앞문은 앞바퀴 앞, 뒷문은 양쪽 바퀴 사이에 놓인다", () => {
    const { find } = model("prop_city_bus");
    const front = find("wheel-fr").bounds;
    const back = find("wheel-rr").bounds;
    const entry = find("door-f").bounds;
    const exit = find("door-r").bounds;
    expect(entry.min.x).toBeGreaterThan(front.max.x);
    expect(exit.min.x).toBeGreaterThan(back.max.x);
    expect(exit.max.x).toBeLessThan(front.min.x);
    expect(entry.max.z).toBeGreaterThan(find("window-band").bounds.max.z);
    for (const end of ["f", "r"]) {
      expect(find(`step-${end}`).bounds.intersectsBox(find(`door-${end}`).bounds)).toBe(true);
    }
  });

  it("배달통은 짐받이에 고정되고 양쪽 포크와 뒷바퀴 암이 차축에 닿는다", () => {
    const { find } = model("prop_delivery_scooter");
    expect(find("delivery-box").bounds.min.y).toBeCloseTo(find("rack").bounds.max.y, 4);
    expect(find("seat").bounds.min.y).toBeLessThan(find("fairing").bounds.max.y);
    for (const side of ["l", "r"]) {
      expect(find(`fork-${side}`).bounds.intersectsBox(find("hub-f").bounds)).toBe(true);
      expect(find(`swingarm-${side}`).bounds.intersectsBox(find("hub-r").bounds)).toBe(true);
      expect(find(`mirror-arm-${side}`).bounds.intersectsBox(find(`mirror-${side}`).bounds)).toBe(true);
    }
  });
});
