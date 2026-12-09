import { Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { STUDIO_MANNEQUIN_CHAIN_IDS } from "../studio-mannequin-model";
import { normalizeStudioMannequinPose } from "../studio-mannequin-poses";
import { buildStudioMannequinImportedControlSpec, createStudioMannequinImportedControls } from "./studio-mannequin-imported-controls";
import { importedRigControlFixture } from "./studio-mannequin-imported-rig-test-fixture";

describe("외부 관절의 실제 치수를 기존 포저 제어 그래프에 연결", () => {
  it("부모 기준 위치와 팔·다리 두 분절 길이에 실제 측정을 사용한다", () => {
    const original = importedRigControlFixture();
    const measured = new Map([...original.joints].map(([id, node]) => [id, node.getWorldPosition(new Vector3()).multiply(new Vector3(1.4, 0.9, 1.1))]));
    const spec = buildStudioMannequinImportedControlSpec(original.spec, measured), controls = createStudioMannequinImportedControls(spec);
    for (const [id, expected] of measured) {
      expect(controls.joints.get(id)?.getWorldPosition(new Vector3()).distanceTo(expected)).toBeLessThan(1e-7);
    }
    for (const id of STUDIO_MANNEQUIN_CHAIN_IDS) {
      const chain = spec.chains[id];
      const root = measured.get(chain.rootJointId), mid = measured.get(chain.midJointId), end = measured.get(chain.effectorJointId);
      if (!root || !mid || !end) throw new Error("Missing measured chain");
      expect(chain.upperLength).toBeCloseTo(root.distanceTo(mid), 8);
      expect(chain.lowerLength).toBeCloseTo(mid.distanceTo(end), 8);
    }
    expect(spec.chains.leftArm.upperLength).not.toBe(original.spec.chains.leftArm.upperLength);
    expect(spec.primitives).toEqual([]);
  });

  it("선택적 쇄골은 가상 제어점만 만들고 pose 및 골반 이동을 정본 형식으로 읽는다", () => {
    const original = importedRigControlFixture();
    const measured = new Map([...original.joints].map(([id, node]) => [id, node.getWorldPosition(new Vector3())]));
    measured.delete("leftShoulder"); measured.delete("rightShoulder");
    const controls = createStudioMannequinImportedControls(buildStudioMannequinImportedControlSpec(original.spec, measured));
    const shoulder = controls.joints.get("leftShoulder"), arm = controls.joints.get("leftUpperArm");
    if (!shoulder || !arm) throw new Error("Missing control");
    expect(shoulder.getWorldPosition(new Vector3()).distanceTo(arm.getWorldPosition(new Vector3()))).toBeLessThan(1e-8);
    const pose = normalizeStudioMannequinPose({ joints: { head: [0, 0.25, 0] }, pelvisOffset: [0.1, 0.2, -0.1] });
    controls.applyPose(pose);
    expect(controls.readPose()).toEqual(pose);
  });
});
