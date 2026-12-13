import { readFileSync } from "node:fs";
import { join } from "node:path";

import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import {
  Bone, BufferGeometry, Euler, Float32BufferAttribute, Group, MathUtils, MeshBasicMaterial,
  PerspectiveCamera, Quaternion, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { STUDIO_VRM_HAIR_CLIPS } from "./studio-vrm-hair-clips";
import { studioVrmTempleReference } from "./studio-vrm-temple-contact";
import { measureStudioVrmHeadSurface, studioVrmHeadwearSurfaceSocket } from "./studio-vrm-head-surface";
import { CAMERA_PRESETS } from "./studio-vrm-poser-catalogs";
import { measureVrmPropRigMetrics, resolvePropAttachment, sanitizeVrmPropRigMetrics, scaleVrmPropRigMetrics } from "./studio-vrm-prop-rig";
import { createPropInstance, propDefById } from "./studio-vrm-props";

(globalThis as unknown as { self: typeof globalThis }).self = globalThis;
const fixtures = new Map<string, Promise<VRM>>();
function fixture(name: string): Promise<VRM> {
  const existing = fixtures.get(name);
  if (existing) return existing;
  const pending = (async () => {
    const bytes = readFileSync(join(process.cwd(), "apps/web/public/vrm", name));
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, "");
    const vrm = gltf.userData.vrm as VRM;
    if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
    vrm.update(0);
    vrm.scene.updateMatrixWorld(true);
    return vrm;
  })();
  fixtures.set(name, pending);
  return pending;
}

/**
 * AvatarSample_B.vrm 은 권리 사유(VRoidPreset 약관은 CC0 아님)로 저장소에서 제거됐다 — apps/web/public/vrm/LICENSES.md.
 * B 는 "눈 본이 있고 머리카락이 정수리 위로 솟은" VRM0 모델 하나로 두 분기를 함께 덮고 있었다.
 * 저장소의 CC0 모델 중에는 그 두 성질을 함께 가진 것이 없어 성질별로 나눠 대체한다(분기마다 커버리지는 그대로다).
 * - sample.vrm(VRM1)·Sendagaya_Shibu.vrm(VRM0, VRoid 베타 CC0): 눈 본이 있어 실제 눈 높이 경로를 덮는다.
 * - Anna.vrm(VRM0, 100Avatars R3 CC0): 눈 본이 없어 눈 높이 유도 경로를, 머리카락이 정수리보다 높이 솟아
 *   hairClearanceRequired 분기를 덮는다.
 */
const FIXTURES = [
  { filename: "sample.vrm", eyeBones: true, hairClearance: false },
  { filename: "Sendagaya_Shibu.vrm", eyeBones: true, hairClearance: false },
  { filename: "Anna.vrm", eyeBones: false, hairClearance: true },
] as const;

for (const { filename, eyeBones, hairClearance } of FIXTURES) {
  describe(`surface-derived wearable fit: ${filename}`, () => {
    it("measures the skull surface instead of the neck-to-head pivot gap", async () => {
      const vrm = await fixture(filename);
      const surface = measureStudioVrmHeadSurface(vrm)!;
      expect(surface).not.toBeNull();
      expect(surface.head).toBeGreaterThan(0.18);
      expect(surface.head).toBeLessThan(0.27);
      expect(surface.eyeDistance).toBeGreaterThan(0.06);
      expect(surface.eyeDistance).toBeLessThan(0.10);
      expect(["derived", "measured"]).toContain(surface.eyeDistanceSource);
      expect(Boolean(surface.faceSocket.hairClearanceRequired)).toBe(hairClearance);
      expect(surface.faceSocket.surfaceCrownHeight).toBeGreaterThan(0.18);
      expect(surface.faceSocket.surfaceCrownHeight).toBeLessThan(0.28);
      expect(measureVrmPropRigMetrics(vrm).head).toBeCloseTo(surface.head, 5);
    });

    it("places eyewear at the actual eye height and on the visible front in VRM0 and VRM1", async () => {
      const vrm = await fixture(filename);
      const metrics = measureVrmPropRigMetrics(vrm);
      const head = vrm.humanoid.getNormalizedBoneNode("head")!;
      const eyes = ["leftEye", "rightEye"] as const;
      const eyeNodes = eyes.flatMap((name) => {
        const node = vrm.humanoid.getNormalizedBoneNode(name);
        return node ? [node] : [];
      });
      // 픽스처의 성질을 명시해, 모델이 바뀌어도 조용히 다른 경로를 타며 통과하지 않게 한다.
      expect(eyeNodes.length === eyes.length).toBe(eyeBones);
      if (eyeBones) {
        const eyeY = eyeNodes.map((node) => head.worldToLocal(node.getWorldPosition(new Vector3())).y);
        expect(metrics.faceSocket.position[1]).toBeCloseTo(eyeY.reduce((sum, y) => sum + y, 0) / eyeY.length, 5);
      } else {
        // 눈 본이 없으면 정수리 높이에서 눈 높이를 유도한다 — 목 피벗이 아니라 얼굴 한가운데쯤이어야 한다.
        const crown = metrics.faceSocket.surfaceCrownHeight ?? 0;
        expect(crown).toBeGreaterThan(0.18);
        expect(metrics.faceSocket.position[1]).toBeGreaterThan(crown * 0.45);
        expect(metrics.faceSocket.position[1]).toBeLessThan(crown * 0.65);
      }
      const world = head.localToWorld(new Vector3(...metrics.faceSocket.position));
      expect(world.z - head.getWorldPosition(new Vector3()).z).toBeGreaterThan(0.05);
      const expectedYaw = vrm.meta.metaVersion === "0" ? Math.PI : 0;
      const expected = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), expectedYaw);
      expect(new Quaternion(...metrics.faceSocket.rotationQuaternion).angleTo(expected)).toBeLessThan(0.00001);
      const item = createPropInstance("sunglasses", "head-surface-test")!;
      const attached = resolvePropAttachment(propDefById("sunglasses")!, item, metrics);
      expect(attached.socketPosition).toEqual(metrics.faceSocket.position);
      expect(attached.scale).toBeGreaterThan(1);
    });

    it("uses reviewed crown contacts, preserves local sockets under body scaling and respects explicit bones", async () => {
      const metrics = measureVrmPropRigMetrics(await fixture(filename));
      const crown = metrics.faceSocket.surfaceCrownHeight!;
      for (const id of [
        "cap",
        "beret",
        "beanie",
        "headphones",
        "earmuffs",
        "elfEars",
        "ribbon",
        "hairpin",
        "crown",
        "surgicalCap",
        "headband",
        "flowerCrown",
        "catEars",
        "horns",
        "halo",
        "blender_tactical_helmet",
        "blender_wizard_hat",
      ]) {
        const socket = studioVrmHeadwearSurfaceSocket(id, "head", metrics.faceSocket)!;
        expect(socket).not.toBeNull();
        expect(socket.position[1]).toBeGreaterThan(0.04);
        expect(socket.position[1]).toBeLessThan(crown + 0.02);
        const instance = createPropInstance(id, `surface-${id}`)!;
        expect(resolvePropAttachment(propDefById(id)!, instance, metrics).socketPosition).toEqual(socket.position);
        expect(studioVrmHeadwearSurfaceSocket(id, "neck", metrics.faceSocket)).toBeNull();
        expect(studioVrmHeadwearSurfaceSocket(id, "rightHand", metrics.faceSocket)).toBeNull();
      }
      const scaled = scaleVrmPropRigMetrics(metrics, { height: 1.3, width: 1.1 });
      expect(scaled.faceSocket).toEqual(metrics.faceSocket);
      expect(scaled.head).toBeCloseTo(metrics.head * 1.1, 5);
      expect(scaled.eyeDistance).toBeCloseTo(metrics.eyeDistance * 1.1, 5);
    });

    it("does not rewrite legacy placement or apply a new headwear socket in manual mode", async () => {
      const metrics = measureVrmPropRigMetrics(await fixture(filename));
      const definition = propDefById("cap")!;
      const item = createPropInstance("cap", "saved-cap")!;
      item.position = [0.02, 0.13, 0.03];
      item.rotationDeg = [10, 20, 30];
      delete item.rig;
      const attached = resolvePropAttachment(definition, item, metrics);
      expect(attached.position).toEqual(item.position);
      expect(attached.rotationDeg).toEqual(item.rotationDeg);
      expect(attached.usesSmartRig).toBe(false);
      const manual = createPropInstance("cap", "manual-cap")!;
      manual.rig = { ...manual.rig!, mode: "custom" };
      expect(resolvePropAttachment(definition, manual, metrics).socketPosition).toEqual(definition.defaultPosition);
    });
  });
}

describe("앞머리가 있는 통합 메시의 안경 피팅", () => {
  it("앞머리를 길게 돌출해도 안경 접촉 깊이는 얼굴 표면을 따른다", () => {
    const scene = new Group();
    const head = new Bone();
    const geometry = new BufferGeometry();
    const positions: number[] = [];
    for (const depth of [0.07, 0.15]) {
      for (let row = 0; row < 18; row++) {
        for (let column = 0; column < 24; column++) {
          positions.push((column / 23 - 0.5) * 0.18, 0.01 + row / 17 * 0.2, depth);
        }
      }
    }
    const count = positions.length / 3;
    const faceCount = count / 2;
    const weights = new Float32Array(count * 4);
    for (let vertex = 0; vertex < count; vertex++) weights[vertex * 4] = 1;
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(count * 4), 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute(weights, 4));
    geometry.addGroup(0, faceCount, 0);
    geometry.addGroup(faceCount, faceCount, 1);
    const skin = new MeshBasicMaterial();
    const bangs = new MeshBasicMaterial();
    skin.name = "Face";
    bangs.name = "Hair";
    const mesh = new SkinnedMesh(geometry, [skin, bangs]);
    scene.add(head, mesh);
    mesh.bind(new Skeleton([head]));
    const bone = (name: string) => name === "head" ? head : null;
    const vrm = { scene, humanoid: { getRawBoneNode: bone, getNormalizedBoneNode: bone } } as unknown as VRM;

    const metrics = measureVrmPropRigMetrics(vrm);
    expect(metrics.faceSocket.surfaceMeasured).toBe(true);
    expect(metrics.faceSocket.position[2]).toBeCloseTo(0.074, 5);
    const glasses = createPropInstance("glasses", "glasses-with-bangs")!;
    const equipped = resolvePropAttachment(propDefById("glasses")!, glasses, metrics);
    expect(equipped.socketPosition[2]).toBeCloseTo(0.068, 5);
  });
});

describe("surface fitting fallback", () => {
  it("keeps partial rigs and old metrics on the existing fallback path", () => {
    const partial = { scene: new Group(), humanoid: { getNormalizedBoneNode: () => null } } as unknown as VRM;
    expect(measureStudioVrmHeadSurface(partial)).toBeNull();
    const metrics = sanitizeVrmPropRigMetrics(null);
    expect(metrics.faceSocket.surfaceMeasured).toBeUndefined();
    expect(studioVrmHeadwearSurfaceSocket("cap", "head", metrics.faceSocket)).toBeNull();
    expect(studioVrmHeadwearSurfaceSocket("unknown", "head", metrics.faceSocket)).toBeNull();
  });
});

describe("reviewed hanging-handle orientation", () => {
  it("keeps the medical bag below its handle without moving the serialized contact", () => {
    const primary = propDefById("medicalBag")!.anchors.find((anchor) => anchor.role === "primary")!;
    expect(primary.position).toEqual([0, 0.155, 0]);
    expect(primary.forward).toEqual([0, -1, 0]);
    expect(primary.up).toEqual([0, 0, 1]);
  });
});

describe("베레모·비니의 원본 헤어 맞춤과 안경의 콧대 접촉", () => {
  it("원래 머리 둘레에 닿는 높이에서 베레모 기울기와 비니 크기를 유지한다", async () => {
    const metrics = measureVrmPropRigMetrics(await fixture("sample.vrm"));
    const crown = metrics.faceSocket.surfaceCrownHeight!;
    const beretSocket = studioVrmHeadwearSurfaceSocket("beret", "head", metrics.faceSocket)!;
    expect(beretSocket.position[0]).toBeLessThan(-0.015);
    expect(beretSocket.position[2]).toBeLessThan(-0.01);
    expect(Math.abs(beretSocket.rotationDeg[2])).toBeCloseTo(14, 1);

    const beretInstance = createPropInstance("beret", "beret-curve-fit")!;
    const attached = resolvePropAttachment(propDefById("beret")!, beretInstance, metrics);
    expect(attached.socketPosition).toEqual(beretSocket.position);
    expect(Math.abs(attached.rotationDeg[2])).toBeCloseTo(14, 1);
    expect(attached.scale).toBeLessThan(1.06);
    const legacy = { ...metrics.faceSocket, beretRimLift: undefined, beanieRimLift: undefined, beanieRimDepth: undefined };
    for (const [id, fraction] of [["beret", 0.74], ["beanie", 0.70]] as const) {
      const seated = studioVrmHeadwearSurfaceSocket(id, "head", metrics.faceSocket)!;
      const original = studioVrmHeadwearSurfaceSocket(id, "head", legacy)!;
      expect(original.position[1]).toBeCloseTo(crown * fraction, 5);
      const lift = seated.position[1] - original.position[1];
      expect(lift).toBeGreaterThan(0.012);
      expect(lift).toBeLessThanOrEqual(id === "beanie" ? 0.027 : 0.025);
      if (id === "beanie") {
        expect(seated.position[2]).toBeLessThan(-0.003);
        expect(seated.position[2]).toBeGreaterThan(-0.01);
      }
      const item = createPropInstance(id)!;
      const definition = propDefById(id)!;
      const previousMetrics = { ...metrics, faceSocket: legacy };
      expect(resolvePropAttachment(definition, item, metrics).scale).toBe(resolvePropAttachment(definition, item, previousMetrics).scale);
      item.rig = { ...item.rig!, mode: "custom" };
      expect(resolvePropAttachment(definition, item, metrics)).toEqual(resolvePropAttachment(definition, item, previousMetrics));
    }
    for (const id of ["cap", "glasses", "headphones"]) {
      expect(studioVrmHeadwearSurfaceSocket(id, "head", metrics.faceSocket)?.position)
        .toEqual(studioVrmHeadwearSurfaceSocket(id, "head", legacy)?.position);
    }
    expect(sanitizeVrmPropRigMetrics(metrics).faceSocket).toEqual(metrics.faceSocket);
    const invalid = { ...metrics, faceSocket: { ...metrics.faceSocket, beretRimLift: -0.02, beanieRimLift: 1.5 } };
    expect(sanitizeVrmPropRigMetrics(invalid).faceSocket).toMatchObject({ surfaceCrownHeight: crown });
    expect(sanitizeVrmPropRigMetrics(invalid).faceSocket.beretRimLift).toBeUndefined();
    expect(sanitizeVrmPropRigMetrics(invalid).faceSocket.beanieRimLift).toBeUndefined();
  });

  it("안경은 콧대 표면 접촉으로 6mm 밀착되고 eyeDistance 기반 광학 스케일·전경각을 적용한다", async () => {
    const metrics = measureVrmPropRigMetrics(await fixture("sample.vrm"));
    const glassesSocket = studioVrmHeadwearSurfaceSocket("glasses", "head", metrics.faceSocket)!;
    expect(glassesSocket.position[2]).toBeCloseTo(metrics.faceSocket.position[2] - 0.006, 5);
    expect(glassesSocket.position[1]).toBeLessThan(metrics.faceSocket.position[1]);

    const glassesInstance = createPropInstance("glasses", "glasses-bridge-fit")!;
    const attached = resolvePropAttachment(propDefById("glasses")!, glassesInstance, metrics);
    expect(attached.socketPosition).toEqual(glassesSocket.position);
    expect(attached.rotationDeg[0]).toBeCloseTo(4, 1);
    expect(attached.scale).toBeGreaterThan(0.95);
    expect(attached.scale).toBeLessThan(1.08);
  });
});

describe("Tripo 머리 소품의 눈높이 비율 자리와 비녀의 뒤통수 접촉", () => {
  // 머리 본 높이가 모델마다 달라 눈높이에서 정수리까지 거리의 비율로 앉힌다(비녀는 실측한 뒤통수 표면).
  const TRIPO_HEADWEAR = { gat: 0.71, tiara: 0.57, strawHat: 0.51, gradCap: 0.72, bunnyEars: 0.955 } as const;
  for (const { filename } of FIXTURES) {
    it(`${filename}: 실측한 뒤통수에 비녀 핀 중심을 4mm 묻고 모자류는 눈~정수리 비율 높이에 앉힌다`, async () => {
      const metrics = measureVrmPropRigMetrics(await fixture(filename));
      const face = metrics.faceSocket;
      const crown = face.surfaceCrownHeight!;
      const toFacing = new Quaternion(...face.rotationQuaternion).invert();
      const local = (position: readonly number[]) => new Vector3(position[0], position[1], position[2]).applyQuaternion(toFacing);
      const eye = local(face.position).y;
      const rear = face.rearSurfaceDepth!;
      // 뒤통수 표면(헤어 포함)은 얼굴 반대편에 있고 머리 크기를 넘지 않는다.
      expect(rear).toBeLessThan(-0.05);
      expect(rear).toBeGreaterThan(-crown);

      const binyeo = studioVrmHeadwearSurfaceSocket("binyeo", "head", face)!;
      expect(binyeo.rotationQuaternion).toEqual(face.rotationQuaternion);
      expect(local(binyeo.position).y).toBeCloseTo(eye + (crown - eye) * 0.05, 5);
      expect(local(binyeo.position).z).toBeCloseTo(rear + 0.004, 5);
      const fallback = studioVrmHeadwearSurfaceSocket("binyeo", "head", { ...face, rearSurfaceDepth: undefined })!;
      expect(local(fallback.position).z).toBeCloseTo(-(crown - eye) * 0.72 + 0.004, 5);

      for (const [id, ratio] of Object.entries(TRIPO_HEADWEAR)) {
        const seat = studioVrmHeadwearSurfaceSocket(id, "head", face)!;
        expect(local(seat.position).y, id).toBeCloseTo(eye + (crown - eye) * ratio, 5);
        expect(local(seat.position).z, id).toBeCloseTo(face.beanieRimDepth ?? 0, 5);
        expect(seat.rotationQuaternion, id).toEqual(face.rotationQuaternion);
      }
      for (const id of ["binyeo", ...Object.keys(TRIPO_HEADWEAR)]) {
        const attached = resolvePropAttachment(propDefById(id)!, createPropInstance(id, `tripo-${id}`)!, metrics);
        expect(attached.socketPosition, id).toEqual(studioVrmHeadwearSurfaceSocket(id, "head", face)!.position);
      }
    });
  }

  it("뒤통수 깊이는 다른 소품 자리를 바꾸지 않고, 범위를 벗어난 값은 정리 단계에서 버린다", async () => {
    const metrics = measureVrmPropRigMetrics(await fixture("sample.vrm"));
    const face = metrics.faceSocket;
    const crown = face.surfaceCrownHeight!;
    const without = { ...face, rearSurfaceDepth: undefined };
    for (const id of ["cap", "beret", "glasses", "beanie", "hairpin", "ribbon", "crown", "catEars", "halo", ...Object.keys(TRIPO_HEADWEAR)]) {
      const seated = studioVrmHeadwearSurfaceSocket(id, "head", face)!;
      const unmeasured = studioVrmHeadwearSurfaceSocket(id, "head", without)!;
      expect(seated.position, id).toEqual(unmeasured.position);
      expect(seated.rotationQuaternion, id).toEqual(unmeasured.rotationQuaternion);
    }
    expect(sanitizeVrmPropRigMetrics(metrics).faceSocket.rearSurfaceDepth).toBe(face.rearSurfaceDepth);
    for (const rearSurfaceDepth of [0.05, 0, -crown * 1.3, Number.NaN]) {
      const invalid = { ...metrics, faceSocket: { ...face, rearSurfaceDepth } };
      expect(sanitizeVrmPropRigMetrics(invalid).faceSocket.rearSurfaceDepth, String(rearSurfaceDepth)).toBeUndefined();
      expect(sanitizeVrmPropRigMetrics(invalid).faceSocket).toMatchObject({ surfaceCrownHeight: crown });
    }
  });
});

describe("머리핀의 관자놀이 접촉", () => {
  it.each([
    ["sample.vrm", "1"], ["Sendagaya_Shibu.vrm", "0"],
  ])("%s에서 좌우 집게는 각각의 표면에 닿고 정면 카메라에서 같은 쪽 눈 바깥을 향한다", async (name, version) => {
    const vrm = await fixture(name);
    expect(vrm.meta.metaVersion).toBe(version);
    const metrics = measureVrmPropRigMetrics(vrm);
    const face = metrics.faceSocket;
    const definition = propDefById("petalHairClip");
    const instance = createPropInstance("petalHairClip");
    const head = vrm.humanoid.getNormalizedBoneNode("head");
    const preset = CAMERA_PRESETS.find(camera => camera.id === "closeup");
    if (!definition || !instance?.rig || !head || !preset || !face.surfaceCrownHeight) throw new Error("머리핀 측정 기준 누락");
    const camera = new PerspectiveCamera(preset.fov, 1);
    camera.position.set(...preset.position);
    camera.lookAt(...preset.target);
    camera.updateMatrixWorld();
    const toFacing = new Quaternion(...face.rotationQuaternion).invert();
    const eye = new Vector3(...face.position).applyQuaternion(toFacing);
    const scaled = scaleVrmPropRigMetrics(metrics, { height: 1.12, width: 1.05 });
    for (const [anchorId, sign, bone, radius] of [
      ["surface", 1, "leftEye", face.templeSurfaceRadius],
      ["right-temple", -1, "rightEye", face.rightTempleSurfaceRadius],
    ] as const) {
      const eyeBone = vrm.humanoid.getNormalizedBoneNode(bone);
      if (!eyeBone || !radius) throw new Error(`${bone} 관자놀이 측정 누락`);
      expect(radius).toBeGreaterThan(metrics.head * 0.16);
      const item = { ...instance, rig: { ...instance.rig, anchorId } };
      const attachment = resolvePropAttachment(definition, item, metrics);
      for (const clip of STUDIO_VRM_HAIR_CLIPS) {
        const other = createPropInstance(clip.id);
        const def = propDefById(clip.id);
        if (!other?.rig || !def) throw new Error(`${clip.label} 착용 정보 누락`);
        const worn = { ...other, rig: { ...other.rig, anchorId } };
        const attached = resolvePropAttachment(def, worn, metrics);
        const reference = studioVrmTempleReference(def, worn, metrics);
        expect(reference?.position.toArray()).toEqual(attached.socketPosition);
        const turn = clip.id === "lunarHairClip" && sign < 0 ? -8 : 0;
        const local = reference?.ornamentTurn ?? new Quaternion();
        expect(local.angleTo(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), MathUtils.degToRad(turn)))).toBeLessThan(1e-6);
        expect(attached.socketPosition).toEqual(attachment.socketPosition);
        expect(attached.rotationDeg).toEqual(attachment.rotationDeg);
        expect(attached.scale).toEqual(attachment.scale);
      }
      const point = new Vector3(...attachment.position).applyQuaternion(toFacing);
      expect(point.x * sign).toBeCloseTo(point.z, 5);
      expect(point.z).toBeGreaterThan(0);
      expect(Math.hypot(point.x, point.z)).toBeCloseTo(radius - 0.001, 5);
      expect(point.y).toBeCloseTo(eye.y + (face.surfaceCrownHeight - eye.y) * 0.48, 5);
      const screenX = head.localToWorld(new Vector3(...attachment.position)).project(camera).x;
      const eyeX = eyeBone.getWorldPosition(new Vector3()).project(camera).x;
      expect(eyeX * sign).toBeGreaterThan(0);
      expect(screenX * sign).toBeGreaterThan(eyeX * sign);
      const [x, y, z] = attachment.rotationDeg;
      const orientation = new Euler(MathUtils.degToRad(x), MathUtils.degToRad(y), MathUtils.degToRad(z));
      const outward = new Vector3(0, 0, 1).applyEuler(orientation).applyQuaternion(toFacing);
      expect(outward.dot(new Vector3(sign * Math.SQRT1_2, 0, Math.SQRT1_2))).toBeCloseTo(1, 5);
      expect(new Vector3(0, 1, 0).applyEuler(orientation).y).toBeGreaterThan(0.95);
      expect(resolvePropAttachment(definition, item, scaled).socketPosition).toEqual(attachment.socketPosition);
    }
    expect(studioVrmHeadwearSurfaceSocket(definition.id, "neck", face)).toBeNull();
  });

  it("오른쪽 앞머리가 더 두꺼우면 해당 쪽 실측에만 보정값을 대칭 적용하고 저장값은 유지한다", async () => {
    const original = measureVrmPropRigMetrics(await fixture("sample.vrm"));
    const faceSocket = { ...original.faceSocket, templeSurfaceRadius: 0.093, rightTempleSurfaceRadius: 0.121 };
    const metrics = { ...original, faceSocket };
    const definition = propDefById("petalHairClip");
    const item = createPropInstance("petalHairClip");
    if (!definition || !item?.rig) throw new Error("동백 머리핀 누락");
    item.rig.deltaPosition = [0.003, 0.001, -0.002];
    item.rig.deltaRotationDeg = [4, -5, 6];
    const left = resolvePropAttachment(definition, item, metrics);
    item.rig.anchorId = "right-temple";
    const right = resolvePropAttachment(definition, item, metrics);
    expect(left.position[0]).toBeCloseTo(0.092 * Math.SQRT1_2 + 0.003, 5);
    expect(right.position[0]).toBeCloseTo(-0.12 * Math.SQRT1_2 - 0.003, 5);
    expect(right.position[1]).toBeCloseTo(left.position[1], 5);
    expect(right.position[2]).toBeCloseTo(0.12 * Math.SQRT1_2 - 0.002, 5);
    expect(right.rotationDeg[0]).toBeCloseTo(left.rotationDeg[0], 5);
    expect(right.rotationDeg[1]).toBeCloseTo(-left.rotationDeg[1], 5);
    expect(right.rotationDeg[2]).toBeCloseTo(-left.rotationDeg[2], 5);
    expect(item.rig.deltaPosition).toEqual([0.003, 0.001, -0.002]);
    expect(item.rig.deltaRotationDeg).toEqual([4, -5, 6]);
  });

  it("VRM0에서 표면이 없거나 수동 보정일 때에도 카탈로그 위치와 방향을 얼굴 기준으로 맞춘다", async () => {
    const metrics = measureVrmPropRigMetrics(await fixture("Sendagaya_Shibu.vrm"));
    const definition = propDefById("petalHairClip");
    const item = createPropInstance("petalHairClip");
    if (!definition || !item?.rig) throw new Error("동백 머리핀 누락");
    for (const mode of ["auto", "custom"] as const) {
      for (const [anchorId, sign] of [["surface", -1], ["right-temple", 1]] as const) {
        const fallback = { ...metrics, faceSocket: { ...metrics.faceSocket, surfaceMeasured: false } };
        const result = resolvePropAttachment(definition, { ...item, rig: { ...item.rig, mode, anchorId } }, mode === "auto" ? fallback : metrics);
        expect(result.position[0]).toBeCloseTo(sign * definition.defaultPosition[0], 5);
        expect(result.position[2]).toBeCloseTo(-definition.defaultPosition[2], 5);
        const [x, y, z] = result.rotationDeg;
        const normal = new Vector3(0, 0, 1).applyEuler(new Euler(MathUtils.degToRad(x), MathUtils.degToRad(y), MathUtils.degToRad(z)));
        expect(normal.x * sign).toBeCloseTo(Math.SQRT1_2, 5);
        expect(normal.z).toBeCloseTo(-Math.SQRT1_2, 5);
      }
    }
  });

  it("관자놀이 실측이 없거나 손상되면 얼굴 깊이를 사용한다", async () => {
    const metrics = measureVrmPropRigMetrics(await fixture("sample.vrm"));
    for (const templeSurfaceRadius of [undefined, Number.NaN, -0.03, 0.0005, 0.8]) {
      const { faceSocket } = sanitizeVrmPropRigMetrics({ ...metrics, faceSocket: { ...metrics.faceSocket, templeSurfaceRadius } });
      expect(faceSocket.templeSurfaceRadius).toBeUndefined();
      expect(faceSocket.rightTempleSurfaceRadius).toBe(metrics.faceSocket.rightTempleSurfaceRadius);
      const position = studioVrmHeadwearSurfaceSocket("petalHairClip", "head", faceSocket)!.position;
      expect(Math.hypot(position[0], position[2])).toBeCloseTo(Math.abs(faceSocket.position[2]) - 0.001, 5);
      const right = sanitizeVrmPropRigMetrics({ ...metrics, faceSocket: { ...metrics.faceSocket, rightTempleSurfaceRadius: templeSurfaceRadius } });
      expect(right.faceSocket.rightTempleSurfaceRadius).toBeUndefined();
      expect(right.faceSocket.templeSurfaceRadius).toBe(metrics.faceSocket.templeSurfaceRadius);
      const clip = studioVrmHeadwearSurfaceSocket("petalHairClip", "head", right.faceSocket, { mode: "auto", anchorId: "right-temple" });
      expect(clip?.position[0]).toBeCloseTo(-position[0], 5);
    }
  });
});
