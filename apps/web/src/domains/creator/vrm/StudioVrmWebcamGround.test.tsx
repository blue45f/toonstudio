// @vitest-environment jsdom
/** 웹캠 앞에서 무릎을 굽혀도 캐릭터가 바닥에서 뜨지 않는지, 실제 캐릭터의 프레임을 넘겨 가며 잰다. */
import { useFrame } from "@react-three/fiber";
import { Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { lowestStudioVrmBodyHeight, sampleStudioVrmBodySurface } from "./studio-vrm-body-surface";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { openWebcamView } from "./studio-vrm-webcam-view.test-fixture";

import type { VrmTrackingData } from "./studio-vrm-webcam-frame";
import type { VRM } from "@pixiv/three-vrm";

const legs = (thigh: number, shin: number): VrmTrackingData["bones"] => ({
  hips: [0, 0, 0], leftUpperLeg: [thigh, 0, 0], leftLowerLeg: [shin, 0, 0], rightUpperLeg: [thigh, 0, 0], rightLowerLeg: [shin, 0, 0],
});
const UPRIGHT = { bones: legs(0, 0), standing: true };
const CROUCHED = { bones: legs(-1.3, 2), standing: true };

const leftHandOf = (vrm: VRM, at = new Vector3()) => vrm.humanoid.getNormalizedBoneNode("leftHand")!.getWorldPosition(at);
/** 왼손에 든 소품. 뼈의 자식이 아니라, 소품 차례(-2)에 손이 있던 자리에 놓인다. */
function HeldProp({ vrm, at }: { readonly vrm: VRM; readonly at: Vector3 }) {
  useFrame(() => { leftHandOf(vrm, at); }, -2);
  return null;
}

const teardown: (() => Promise<void>)[] = [];
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterEach(async () => {
  for (const run of teardown.splice(0)) await run();
  vi.unstubAllGlobals();
});

describe.each([["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"]])("웹캠을 켠 %s 캐릭터", (_kind, model) => {
  async function open(options: { yOffset?: number; floorHeight?: number } = {}) {
    const vrm = await loadBundledCharacter(model), prop = new Vector3();
    const view = await openWebcamView({ vrm, ...options, children: <HeldProp vrm={vrm} at={prop} /> });
    teardown.push(view.close);
    /** 방금 그린 프레임에서 몸의 가장 낮은 곳(m). */
    const lowest = () => {
      vrm.scene.updateMatrixWorld(true);
      return lowestStudioVrmBodyHeight(sampleStudioVrmBodySurface(vrm))!;
    };
    return { ...view, lowest, height: () => vrm.scene.position.y, propFromHand: () => leftHandOf(vrm).distanceTo(prop) };
  }

  it("앉았다 일어나는 동안 내내 발이 바닥에 닿아 있다", async () => {
    const view = await open();
    await view.see(UPRIGHT, 6);
    const standing = view.height();
    let worst = 0;
    const measure = () => { worst = Math.max(worst, Math.abs(view.lowest())); };
    await view.see(CROUCHED, 1, measure);
    expect(view.height()).toBeLessThan(standing - 0.2);
    await view.see(UPRIGHT, 1, measure);
    expect(view.height()).toBeCloseTo(standing, 2);
    expect(worst).toBeLessThan(0.001);
  });

  it("앉은 채로 켜면 떠 있던 만큼 부드럽게 내려앉고, 다리가 안 보이면 켜기 전 높이로 돌아간다", async () => {
    const view = await open({ yOffset: 0.1 });
    const heights: number[] = [];
    await view.see(CROUCHED, 6, () => { heights.push(view.height()); });
    expect(Math.abs(view.lowest())).toBeLessThan(0.001);
    // 한 프레임에 뚝 떨어지지 않는다.
    expect(heights[0]!).toBeGreaterThan(0.07);
    await view.see({ bones: {} }, 8);
    expect(view.height()).toBeCloseTo(0.1, 3);
  });

  it("몸이 내려가고 올라오는 동안에도 손에 든 소품이 손에서 떨어지지 않는다", async () => {
    const view = await open();
    let worst = 0;
    const measure = () => { worst = Math.max(worst, view.propFromHand()); };
    await view.see(CROUCHED, 1, measure);
    await view.see(UPRIGHT, 1, measure);
    expect(worst).toBeLessThan(0.0001);
  });

  it("책상 앞에서는 다리를 짐작해 움직여도 높이를 그대로 둔다", async () => {
    const view = await open({ yOffset: 0.1 });
    const heights = new Set<number>();
    await view.see({ bones: CROUCHED.bones }, 2, () => { heights.add(view.height()); });
    expect([...heights]).toEqual([0.1]);
  });

  it("리그에서 옮긴 바닥에 서고, 웹캠을 끄면 바로 원래 높이로 돌아왔다가 다시 켜면 거기서부터 내려앉는다", async () => {
    const view = await open({ yOffset: 0.1, floorHeight: 0.3 });
    await view.see(CROUCHED, 6);
    expect(view.lowest()).toBeCloseTo(0.3, 3);
    await view.show({ webcamActive: false });
    expect(view.height()).toBe(0.1);
    await view.show();
    await view.see(CROUCHED, 1 / 30);
    expect(Math.abs(view.height() - 0.1)).toBeLessThan(0.02);
  });

  it("그림을 찍는 동안과 인식이 끊긴 동안에는 멈춰 있다", async () => {
    const view = await open();
    await view.see(CROUCHED, 0.5);
    const paused = view.height();
    expect(paused).toBeLessThan(-0.05);
    await view.show({ capturePaused: true });
    await view.see(CROUCHED, 1);
    expect(view.height()).toBe(paused);
    await view.show();
    await view.see(null, 1);
    expect(view.height()).toBe(paused);
  });
});
