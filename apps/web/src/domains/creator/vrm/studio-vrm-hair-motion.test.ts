import { readFileSync } from "node:fs";
import { join } from "node:path";
import { VRM, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  applyAvatarForgeHairStyleRecipe, createAvatarForgeState, parseAvatarForgeState, serializeAvatarForgeState,
} from "./studio-vrm-avatar-forge";
import { carryAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { sanitizeHairMotion } from "./studio-vrm-hair-motion";
import { buildStudioVrmHairGeometryIdentity } from "./studio-vrm-hair-transition";
import {
  applyVrmSpringBonePhysics, DEFAULT_VRM_PHYSICS, hasVrmHairJoints, settleVrmPhysics, WIND_GRAVITY_POWER,
} from "./studio-vrm-physics";

afterEach(() => { vi.unstubAllGlobals(); });

describe("캐릭터 작업실 머리 움직임", () => {
  it("서연의 실제 관절에서 저항만 조절하고 재정착해도 옆머리·뒷머리의 고유한 힘과 충돌 반경을 보존한다", async () => {
    vi.stubGlobal("self", globalThis);
    const loader = new GLTFLoader().register((parser) => new VRMLoaderPlugin(parser));
    loader.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
    const file = join(process.cwd(), "apps/web/public/vrm/toonstudio-hero-v1/romance-female.vrm");
    const gltf = await loader.parseAsync(Uint8Array.from(readFileSync(file)).buffer, "");
    const vrm: unknown = gltf.userData.vrm;
    if (!(vrm instanceof VRM) || !vrm.springBoneManager) throw new Error("서연의 머리 관절을 불러오지 못했습니다.");
    try {
      expect(hasVrmHairJoints(vrm)).toBe(true);
      const joints = [...vrm.springBoneManager.joints].filter((joint) => joint.bone.name.startsWith("SB_Hair"));
      const original = joints.map(({ settings: { stiffness, gravityPower, dragForce, hitRadius } }) => ({
        stiffness, gravityPower, dragForce, hitRadius,
      }));
      expect(new Set(original.map(({ stiffness }) => stiffness)).size).toBeGreaterThan(1);
      expect(new Set(original.map(({ gravityPower }) => gravityPower)).size).toBeGreaterThan(1);
      const motion = { motionDrag: 1.5 };
      applyVrmSpringBonePhysics(vrm, DEFAULT_VRM_PHYSICS);
      expect(applyVrmSpringBonePhysics(vrm, DEFAULT_VRM_PHYSICS, motion, "changed-hair")).toBe(joints.length);
      settleVrmPhysics(vrm);
      expect(applyVrmSpringBonePhysics(vrm, DEFAULT_VRM_PHYSICS, motion, "changed-hair")).toBe(0);
      applyVrmSpringBonePhysics(vrm, DEFAULT_VRM_PHYSICS, motion);
      joints.forEach(({ settings }, index) => {
        const base = original[index];
        if (!base) throw new Error("검사할 원본 관절이 없습니다.");
        expect(settings).toMatchObject({ ...base, dragForce: base.dragForce * 1.5 });
      });
      applyVrmSpringBonePhysics(vrm, DEFAULT_VRM_PHYSICS, {}, "changed-hair");
      joints.forEach(({ settings }, index) => expect(settings).toMatchObject(original[index]));
      for (const scale of [0, 2]) {
        applyVrmSpringBonePhysics(vrm, DEFAULT_VRM_PHYSICS,
          { motionDrag: scale, motionGravity: scale, motionStiffness: scale });
        settleVrmPhysics(vrm);
        expect(joints.every(({ bone }) => bone.quaternion.toArray().every(Number.isFinite))).toBe(true);
      }
    } finally {
      VRMUtils.deepDispose(vrm.scene);
    }
  });

  it("전체 설정과 곱하고 바람은 유지한다. 의상·이름 없는 뼈에는 머리 배율이 적용되지 않는다", () => {
    const makeJoint = (name: string) => ({ bone: { name }, settings: {
      stiffness: 0.6, gravityDir: new Vector3(0, -1, 0), gravityPower: 0.4, dragForce: 0.7,
    } });
    const other = [makeJoint("Skirt"), makeJoint("Chair"), makeJoint("HairPin_01"), makeJoint("Bangle"), makeJoint("")];
    const vrm = { springBoneManager: { joints: [...other], reset: vi.fn() }, update: vi.fn() };
    expect(hasVrmHairJoints(vrm)).toBe(false);
    const hair = makeJoint("SideHair");
    vrm.springBoneManager.joints.push(hair);
    const scene = { ...DEFAULT_VRM_PHYSICS, stiffnessScale: 1.5, gravityScale: 0.5, windStrength: 1 };
    const motion = { motionStiffness: 0.5, motionGravity: 2, motionDrag: 2 };
    applyVrmSpringBonePhysics(vrm, scene, motion);
    expect(hair.settings.stiffness).toBeCloseTo(0.45);
    expect(hair.settings.gravityPower).toBeCloseTo(Math.hypot(0.4, WIND_GRAVITY_POWER));
    expect(hair.settings.dragForce).toBe(1);
    applyVrmSpringBonePhysics(vrm, scene, { motionGravity: 0, motionDrag: 0 }, "changed-hair");
    expect(hair.settings.gravityPower).toBeCloseTo(WIND_GRAVITY_POWER);
    expect(hair.settings.dragForce).toBe(0);
    for (const { settings } of other) {
      expect(settings.stiffness).toBeCloseTo(0.9);
      expect(settings.gravityPower).toBeCloseTo(Math.hypot(0.2, WIND_GRAVITY_POWER));
      expect(settings.dragForce).toBe(0.7);
    }
  });

  it("얼굴과 머리 모양을 달리해도 배율을 유지하고 움직임만 바꿀 때 메시를 다시 만들지 않는다", () => {
    const base = createAvatarForgeState("hime-noble");
    const motion = { motionStiffness: 0, motionGravity: 1.4, motionDrag: 0.6 };
    const edited = serializeAvatarForgeState({ ...base, hair: { ...base.hair, ...motion } });
    expect(buildStudioVrmHairGeometryIdentity(edited.hair)).toBe(buildStudioVrmHairGeometryIdentity(base.hair));
    const reopened = parseAvatarForgeState(JSON.parse(JSON.stringify(edited)));
    expect(reopened.hair).toMatchObject(motion);
    expect(applyAvatarForgeHairStyleRecipe(reopened, "bob").hair).toMatchObject(motion);
    expect(carryAvatarForgeVrmAuthoring(createAvatarForgeState("modern-drama"), reopened).hair).toMatchObject(motion);
    expect(serializeAvatarForgeState({ ...base, hair: {
      ...edited.hair, motionStiffness: 1, motionGravity: 1, motionDrag: 1,
    } })).toEqual(serializeAvatarForgeState(base));
    expect(sanitizeHairMotion({ motionDrag: Number.NaN, motionStiffness: "1.5", motionGravity: Infinity })).toEqual({});
    expect(sanitizeHairMotion({ motionDrag: 3, motionStiffness: -1 })).toEqual({ motionDrag: 2, motionStiffness: 0 });
  });
});
