import { readFileSync } from "node:fs";

import { VRMUtils, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import { Box3, Euler, MathUtils, Matrix4, Mesh, Quaternion, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterAll, describe, expect, it, vi } from "vitest";

import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { studioVrmGarmentPartMatrix } from "./studio-vrm-garment-part-frame";
import {
  getPropFitStatus, measureVrmPropRigMetrics, resolvePropAttachment, sanitizeVrmPropRigMetrics, scaleVrmPropRigMetrics,
} from "./studio-vrm-prop-rig";
import { createPropInstance, parseVrmProps, propDefById, serializeVrmProps, type PropInstance, type Vec3 } from "./studio-vrm-props";
import { buildStudioVrmGarmentGeometry } from "./studio-vrm-skinned-garment";
import { buildGarmentParts } from "./studio-vrm-wardrobe";
import { measureStudioVrmWardrobeMetrics } from "./StudioVrmWardrobePropsProjection";

afterAll(() => {
  vi.unstubAllGlobals();
});

function backpack() {
  const def = propDefById("backpack"), item = createPropInstance("backpack", "travel");
  if (!def || !item?.rig || def.geometrySource.kind !== "gltf") throw new Error("백팩 또는 접점 누락");
  return { def, item, rig: item.rig, url: def.geometrySource.url };
}

function localRotation(angles: Vec3) {
  return new Quaternion().setFromEuler(new Euler(...angles.map(MathUtils.degToRad)));
}

/** 렌더러처럼 실제 가슴 본에서 앵커를 월드 좌표로 옮긴다. 가방의 모양은 변형하지 않는다. */
function shoulderView(vrm: VRM) {
  const point = (name: VRMHumanBoneName) => {
    const node = vrm.humanoid.getNormalizedBoneNode(name);
    if (!node) throw new Error("어깨 기준 관절 누락 " + name);
    return node.getWorldPosition(new Vector3());
  };
  const origin = point("leftShoulder").lerp(point("rightShoulder"), 0.5);
  const across = point("leftUpperArm").sub(point("rightUpperArm")).normalize();
  const front = across.clone().cross(point("neck").sub(point("hips"))).normalize();
  const up = front.clone().cross(across);
  return new Matrix4().makeBasis(across, up, front).setPosition(origin).invert();
}

/** 몸통 한가운데의 후드집업 외곽을 실제 재단용 정점에서 독립적으로 확인한다. */
function jacketBack(vrm: VRM, view: Matrix4, centerY: number) {
  const part = buildGarmentParts("hoodie", measureStudioVrmWardrobeMetrics(vrm))
    .find(piece => piece.bone === "spine" && piece.colorRegion === "body");
  const spine = vrm.humanoid.getRawBoneNode("spine");
  if (!part || !spine) throw new Error("후드집업 등판 누락");
  const geometry = buildStudioVrmGarmentGeometry(part.shape);
  try {
    const transform = view.clone().multiply(spine.matrixWorld).multiply(studioVrmGarmentPartMatrix(part));
    const point = new Vector3(), attribute = geometry.getAttribute("position");
    let rear = Infinity;
    for (let i = 0; i < attribute.count; i++) {
      point.fromBufferAttribute(attribute, i).applyMatrix4(transform);
      if (Math.abs(point.y - centerY) < 0.055 && Math.abs(point.x) < 0.05) rear = Math.min(rear, point.z);
    }
    if (!Number.isFinite(rear)) throw new Error("등판 단면 누락");
    return rear;
  } finally {
    geometry.dispose();
  }
}

describe("여행자 백팩의 등판과 어깨끈", () => {
  it.each(["sample.vrm", "Sendagaya_Shibu.vrm"])("%s 실제 가방 본체가 후드집업 밖에 있고 양쪽 끈이 어깨 높이에 온다", async file => {
    const vrm = await loadBundledCharacter(file);
    const { def, item, url } = backpack();
    const bytes = Uint8Array.from(readFileSync("apps/web/public" + url));
    const bag = (await new GLTFLoader().parseAsync(bytes.buffer, "")).scene;
    try {
      vrm.update(0);
      vrm.scene.updateMatrixWorld(true);
      const metrics = measureVrmPropRigMetrics(vrm);
      const fit = resolvePropAttachment(def, item, metrics);
      const chest = vrm.humanoid.getNormalizedBoneNode("chest");
      if (!chest) throw new Error("가슴 본 누락");
      expect(fit.socketSource).toBe("measured");
      expect(fit.fit).toEqual(getPropFitStatus(def, item, metrics));
      expect(fit.fit.measured).toBeGreaterThan(metrics.shoulder);
      bag.quaternion.copy(chest.getWorldQuaternion(new Quaternion())).multiply(localRotation(fit.rotationDeg));
      bag.scale.setScalar(fit.scale);
      bag.position.copy(chest.localToWorld(new Vector3(...fit.socketPosition)))
        .sub(new Vector3(...fit.anchor.position).multiplyScalar(fit.scale).applyQuaternion(bag.quaternion));
      bag.updateMatrixWorld(true);
      const view = shoulderView(vrm);
      const bounds = (name: string, side = 0) => {
        const mesh = bag.getObjectByName("Backpack_" + name);
        if (!(mesh instanceof Mesh)) throw new Error("가방 조각 누락 " + name);
        const transform = view.clone().multiply(mesh.matrixWorld);
        const box = new Box3(), point = new Vector3(), attr = mesh.geometry.getAttribute("position");
        for (let i = 0; i < attr.count; i++) {
          if (side && attr.getX(i) * side <= 0) continue;
          box.expandByPoint(point.fromBufferAttribute(attr, i).applyMatrix4(transform));
        }
        return box;
      };
      const shell = bounds("MainShell"), center = shell.getCenter(new Vector3());
      const rear = jacketBack(vrm, view, center.y);
      expect(center.z).toBeLessThan(rear);
      expect(shell.min.z).toBeLessThan(rear - 0.08);
      expect(Math.abs(shell.max.z - rear)).toBeLessThan(0.055);
      expect(bounds("FrontPocket").min.z).toBeLessThan(shell.min.z);
      // 양쪽 패드와 끈을 한 번에 그리므로 가방 원점의 좌우를 나누어 각각 검사한다.
      for (const side of [-1, 1]) {
        expect(Math.abs(bounds("LeftShoulderStrap", side).max.y)).toBeLessThan(0.008);
      }
    } finally {
      VRMUtils.deepDispose(bag);
      VRMUtils.deepDispose(vrm.scene);
    }
  });

  const metrics = sanitizeVrmPropRigMetrics({
    shoulder: 0.12,
    backpack: {
      source: "measured", position: [0, 0.21, -0.14], rotationQuaternion: [0, 0, 0, 1],
      metresPerUnit: [1, 1, 1], armSpanM: 0.24,
    },
  });

  it("자동 맞춤 후 저장한 위치·회전·크기 보정은 복원 후에도 한 번만 적용한다", () => {
    const { def, item, rig } = backpack();
    const edited: PropInstance = { ...item, rig: {
      ...rig, deltaPosition: [0.012, -0.032, 0.024], deltaRotationDeg: [6, -18, 12], deltaScale: 1.18,
    } };
    const [restored] = parseVrmProps(JSON.parse(JSON.stringify(serializeVrmProps([edited])))).items;
    expect(restored).toEqual(edited);
    const base = resolvePropAttachment(def, { ...item, rig: { ...rig, deltaScale: 1.18 } }, metrics);
    const actual = resolvePropAttachment(def, restored, metrics);
    expect(actual.socketPosition).toEqual(new Vector3(...base.socketPosition).add(new Vector3(0.012, -0.032, 0.024)).toArray());
    const turned = localRotation([6, -18, 12]).multiply(localRotation(base.rotationDeg));
    expect(localRotation(actual.rotationDeg).angleTo(turned)).toBeLessThan(1e-6);
    expect(actual.scale).toBeCloseTo(resolvePropAttachment(def, item, metrics).scale * 1.18, 6);
    expect(resolvePropAttachment(def, restored, metrics)).toEqual(actual);
  });

  it.each([[1.29, 0.385], [1.37, 0.41], [1.455, 0.365], [1.224, 0.479]])(
    "키 %sm에 팔뿌리 간격 %sm인 체형도 실측 키에 맞춰 한도를 적용한다",
    (avatarHeight, armSpanM) => {
      const { def, item, rig } = backpack();
      const body = sanitizeVrmPropRigMetrics({
        ...metrics, avatarHeight, sources: { ...metrics.sources, avatarHeight: "measured" },
        backpack: { ...metrics.backpack!, armSpanM },
      });
      const fit = resolvePropAttachment(def, item, body);
      expect(fit.fit.wasClamped).toBe(true);
      expect(fit.fit.measured).toBeCloseTo(armSpanM);
      expect(fit.scale).toBeGreaterThanOrEqual(def.fit.minScale);
      expect(fit.scale * 0.403).toBeLessThan(avatarHeight * 0.23);
      expect(resolvePropAttachment(def, { ...item, rig: { ...rig, deltaScale: 1.15 } }, body).scale)
        .toBeCloseTo(fit.scale * 1.15);
      expect(resolvePropAttachment(def, { ...item, rig: { ...rig, autoScale: false } }, body).scale).toBe(1);
    },
  );

  it("비균일 체형에서는 본 좌표와 가방의 월드 크기를 중복 환산하지 않는다", () => {
    const { def, item, rig } = backpack();
    const scaled = scaleVrmPropRigMetrics(metrics, { width: 0.8, height: 1.25 });
    const fit = resolvePropAttachment(def, item, scaled);
    expect(fit.scale).toBeCloseTo(0.8 * resolvePropAttachment(def, item, metrics).scale, 6);
    expect(fit.socketPosition[1] * 1.25 + 0.1509 * fit.scale).toBeCloseTo(0.21 * 1.25, 6);
    expect(fit.socketPosition[2] * 0.8 + 0.127 * fit.scale).toBeCloseTo(-0.14 * 0.8, 6);
    const manual = resolvePropAttachment(def, { ...item, rig: { ...rig, autoScale: false, deltaScale: 1.1 } }, scaled);
    expect(manual.scale).toBeCloseTo(1.1, 6);
  });

  it("수동 모드·가슴 이외의 본·절대 위치·다른 소품의 배치는 바꾸지 않는다", () => {
    const { def, item, rig } = backpack();
    const plain = sanitizeVrmPropRigMetrics({ ...metrics, backpack: undefined });
    const invalid = sanitizeVrmPropRigMetrics({ ...metrics, backpack: { ...metrics.backpack, metresPerUnit: [0, 1, 1] } });
    expect(invalid).toEqual(plain);
    const cases: PropInstance[] = [
      { ...item, bone: "spine" },
      { ...item, rig: { ...rig, mode: "custom", deltaPosition: [0.05, 0.02, 0.3] } },
      { ...item, rig: undefined, position: [0.1, -0.025, 0.13], rotationDeg: [2, 13, 0] },
    ];
    for (const candidate of cases) {
      expect(resolvePropAttachment(def, candidate, metrics)).toEqual(resolvePropAttachment(def, candidate, plain));
    }
    const bag = createPropInstance("shoulderbag", "satchel"), other = propDefById("shoulderbag");
    if (!bag || !other) throw new Error("숄더백 누락");
    expect(resolvePropAttachment(other, bag, metrics)).toEqual(resolvePropAttachment(other, bag, plain));
  });
});
