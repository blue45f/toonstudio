// @vitest-environment jsdom
/** 웹캠이 관절을 놓쳤을 때 실제 캐릭터 액터가 그 관절을 어디로 돌려보내는지 프레임을 넘겨 가며 잰다. */
import { act, advance, createRoot } from "@react-three/fiber";
import { Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";

import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "./studio-vrm-pose-translations";
import { applyPoserVisualState, DEFAULT_VRM_MATERIAL_FX, type PoseBoneMap } from "./studio-vrm-poser-utils";
import { VrmActor } from "./StudioVrmActor";
import { DEFAULT_STUDIO_VRM_TEXTURE_PAINT_SETTINGS } from "./StudioVrmPoserTypes";

import type { VrmTrackingData } from "./studio-vrm-webcam-tracking";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";

const noop = () => undefined;
const BODY = { yOffset: 0, poseTranslations: EMPTY_STUDIO_VRM_POSE_TRANSLATIONS, fingerEdits: {}, bodyScale: { height: 1, width: 1 } };
const teardown: (() => Promise<void>)[] = [];
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterEach(async () => {
  for (const run of teardown.splice(0)) await run();
  vi.unstubAllGlobals();
});

/** 포즈를 입힌 캐릭터에 웹캠을 켠 상태. */
async function openWebcam(pose: PoseBoneMap, version: "0" | "1" = "1") {
  const [vrm, still] = [createAuthoringPoseVrm(version), createAuthoringPoseVrm(version)];
  applyPoserVisualState(still, { bones: pose, ...BODY });
  const tracking: { current: VrmTrackingData } = { current: { bones: {}, expressions: {} } };
  const canvas = document.createElement("canvas");
  const root = createRoot(canvas);
  await root.configure({
    gl: {
      domElement: canvas, render: noop, setSize: noop, setPixelRatio: noop, getPixelRatio: () => 1,
      xr: { enabled: false, isPresenting: false, addEventListener: noop, removeEventListener: noop, setAnimationLoop: noop },
    } as never,
    frameloop: "never", dpr: 1, size: { width: 10, height: 10, top: 0, left: 0 },
  });
  await act(async () => {
    root.render(<VrmActor
      vrm={vrm} bodyRotation={0} customBones={pose} customYOffset={0} poseTranslations={BODY.poseTranslations}
      expressionWeights={{}} customColors={{}} materialFx={DEFAULT_VRM_MATERIAL_FX} webcamActive trackingDataRef={tracking}
      idleAnimation={false} fingerEdits={BODY.fingerEdits} bodyScale={BODY.bodyScale} rigRevision={0}
      texturePaintEnabled={false} texturePaintMutationBlockedRef={{ current: false }} texturePaintRuntime={null}
      texturePaintSettings={DEFAULT_STUDIO_VRM_TEXTURE_PAINT_SETTINGS} texturePaintEyedropperActive={false}
      onTexturePaintColorSampled={noop} onTexturePaintEyedropperComplete={noop} onTexturePaintSurfaceStateChange={noop}
    />);
  });
  teardown.push(async () => { await act(async () => { root.unmount(); }); });
  let seconds = 0;
  const node = (name: string, source = vrm) => source.humanoid.getNormalizedBoneNode(name as VRMHumanBoneName)!;
  return {
    /** 웹캠이 이 관절만 본 채로 시간이 흐른다. */
    see: (bones: VrmTrackingData["bones"], during: number) => act(async () => {
      tracking.current = { bones, expressions: {} };
      for (let frame = 0; frame < Math.round(during * 30); frame += 1) advance(seconds += 1 / 30);
    }),
    /** 웹캠을 켜기 전 자세에서 벗어난 각도(도). */
    away: (name: string) => node(name).quaternion.angleTo(node(name, still).quaternion) * 180 / Math.PI,
    /** 화면에 보이는 관절 자리(m). */
    at: (name: string) => {
      vrm.scene.updateMatrixWorld(true);
      return node(name).getWorldPosition(new Vector3()).toArray().map((value) => Number(value.toFixed(3)) + 0);
    },
  };
}

it("VRM 0.x 캐릭터도 웹캠 앞의 사람과 같은 쪽으로 움직인다", async () => {
  const seen = { hips: [0, 0.3, 0.1], spine: [0.3, 0.1, 0], head: [0.4, 0.2, 0.1], leftUpperArm: [-0.2, -0.6, 0.7], leftLowerArm: [0, -1.2, 0], rightUpperArm: [0.1, 0.3, 1.1], leftUpperLeg: [-1.1, 0.1, 0.1], leftLowerLeg: [1.2, 0, 0] } as const;
  const [older, newer] = [await openWebcam({}, "0"), await openWebcam({}, "1")];
  expect(older.at("leftHand")).toEqual(newer.at("leftHand"));
  for (const webcam of [older, newer]) await webcam.see(seen, 2);
  for (const name of ["head", "leftHand", "rightHand", "leftFoot"]) expect(older.at(name), name).toEqual(newer.at(name));
  expect(newer.at("leftFoot")[2]).toBeGreaterThan(0.1);
});

describe("웹캠이 놓친 관절", () => {
  it("두 축이 함께 굽은 팔은 포즈에 적힌 각도로 돌아간다", async () => {
    const webcam = await openWebcam({ leftUpperArm: { rotation: [-0.9, -0.4, -0.8] } });
    await webcam.see({ leftUpperArm: [0.2, 0.1, 0.5] }, 1);
    expect(webcam.away("leftUpperArm")).toBeGreaterThan(30);
    await webcam.see({}, 6);
    expect(webcam.away("leftUpperArm")).toBeLessThan(1);
  });

  it("조준 방향으로 적힌 팔은 T자로 벌어지지 않고 보이던 자세로 돌아간다", async () => {
    const webcam = await openWebcam({ leftUpperArm: { direction: [0.2, -1, 0.1] }, leftLowerArm: { direction: [0.1, -1, 0.2] } });
    await webcam.see({ leftUpperArm: [0, 0, 0.9], leftLowerArm: [0, -0.8, 0] }, 1);
    await webcam.see({}, 6);
    expect(webcam.away("leftUpperArm")).toBeLessThan(1);
    expect(webcam.away("leftLowerArm")).toBeLessThan(1);
  });

  it("손목과 몸통도 마지막 각도로 굳지 않는다", async () => {
    const webcam = await openWebcam({ hips: { rotation: [0, 0.2, 0] }, spine: { rotation: [0.1, 0, 0.1] }, leftHand: { rotation: [0.3, 0.6, 0.1] } });
    const seen = { hips: [0, -0.5, 0], spine: [0.4, 0.3, 0], leftHand: [0, -0.4, 0.5], rightHand: [0, 0.4, 0.5] } as const;
    await webcam.see(seen, 1);
    for (const name of Object.keys(seen)) expect(webcam.away(name), name).toBeGreaterThan(10);
    await webcam.see({}, 6);
    for (const name of Object.keys(seen)) expect(webcam.away(name), name).toBeLessThan(1);
  });

  it("골반도 다른 관절처럼 떨림을 줄여 따라간다", async () => {
    const webcam = await openWebcam({});
    await webcam.see({ hips: [0, 0.3, 0], spine: [0, 0.3, 0] }, 1);
    // 보이는 동안에는 켜기 전 자세 쪽으로 끌려가지 않는다.
    expect(webcam.away("hips")).toBeCloseTo(0.3 * 180 / Math.PI, 1);
    await webcam.see({ hips: [0, 0.4, 0], spine: [0, 0.4, 0] }, 1 / 30);
    expect(webcam.away("hips")).toBeCloseTo(webcam.away("spine"), 3);
    expect(webcam.away("hips")).toBeLessThan(0.38 * 180 / Math.PI);
  });
});
