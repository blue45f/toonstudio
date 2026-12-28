import { SkinnedMesh, Vector3 } from "three";
import { expect, it } from "vitest";

import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { buildStageActingHandOverrides } from "./studio-stage-acting-hand";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { prepareStageHandSurface } from "./studio-stage-hand-surface";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

async function loadCoat(profile: "desktop" | "mobile") {
  const { root, entry } = await loadStageActor("taekyung", profile);
  const mesh = root.getObjectByProperty("isSkinnedMesh", true);
  if (!(mesh instanceof SkinnedMesh)) throw new Error("외투가 있는 배역의 스킨이 필요합니다.");
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  if (!(skinIndex.array instanceof Uint8Array) || !(skinWeight.array instanceof Uint8Array)) {
    throw new Error("검수한 예복의 8비트 스킨이 필요합니다.");
  }
  return { root, mesh, indices: skinIndex.array, weights: skinWeight.array, hash: "sha256:" + entry.sha256 };
}

it.each(["desktop", "mobile"] as const)("%s 예복의 옷자락은 손을 뻗어도 허벅지를 따라간다", async profile => {
  const { root, mesh, indices, weights, hash } = await loadCoat(profile);
  const original = weights.slice(), slots = indices.slice();
  const { bones, boneInverses } = mesh.skeleton;
  const thigh = bones.map(bone => bone.name.endsWith("UpLeg"));
  const hand = bones.map(bone => bone.name.includes("Hand"));
  prepareStageHandSurface(root, hash);
  expect(Buffer.from(indices).equals(slots)).toBe(true);
  const hem: number[] = [];
  let outside = 0, sumErrors = 0, ratioError = 0, anchor = -1;
  for (let base = 0; base < weights.length; base += 4) {
    let fingers = 0, legs = 0, total = 0, changed = false;
    for (let k = base; k < base + 4; k++) {
      if (hand[indices[k]]) fingers += original[k];
      if (thigh[indices[k]]) legs += original[k];
      total += weights[k];
      if (original[k] !== weights[k]) changed = true;
    }
    if (!fingers || !legs) {
      if (changed) outside++;
      continue;
    }
    hem.push(base / 4);
    if (total !== 255) sumErrors++;
    // 가장 크게 들리던 지점은 허벅지 186, 손 69로 나뉘어 있었다.
    if (anchor < 0 && fingers === 69 && original[base] === 186 && thigh[indices[base]]) anchor = base / 4;
    for (let k = base; k < base + 4; k++) {
      const ideal = hand[indices[k]] ? 0 : 255 * original[k] / (255 - fingers);
      ratioError = Math.max(ratioError, Math.abs(weights[k] - ideal));
    }
  }
  expect(hem).toHaveLength(2673);
  expect({ outside, sumErrors }).toEqual({ outside: 0, sumErrors: 0 });
  expect(ratioError).toBeLessThan(1);
  expect(anchor).toBeGreaterThanOrEqual(0);
  const once = weights.slice();
  prepareStageHandSurface(root, hash);
  expect(Buffer.from(weights).equals(once)).toBe(true);

  const controls = createStudioBg3dThreePoseController(root);
  const { joints } = controls;
  const arms = new Set(joints.filter(joint => /Shoulder|Arm|Hand/u.test(joint.name)).map(joint => joint.key));
  const leg = indices[anchor * 4];
  const bound = new Vector3().fromBufferAttribute(mesh.geometry.attributes.position, anchor)
    .applyMatrix4(mesh.bindMatrix).applyMatrix4(boneInverses[leg]);
  const point = new Vector3();
  for (const preset of STUDIO_STAGE_ACTING_POSE_PRESETS) {
    const body = buildStagePoseJointOverrides(joints, preset);
    const fingers = buildStageActingHandOverrides(joints, preset.id);
    const turns = [...body, ...fingers].map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
    controls.applyFromRestPose({ enabled: true, weight: 1, joints: turns });
    root.updateMatrixWorld(true);
    const expected = bound.clone().applyMatrix4(bones[leg].matrixWorld);
    const actual = mesh.getVertexPosition(anchor, point).applyMatrix4(mesh.matrixWorld);
    expect(actual.distanceTo(expected), preset.id).toBeLessThan(1e-5);

    const full = hem.map(i => mesh.getVertexPosition(i, new Vector3()));
    controls.applyFromRestPose({ enabled: true, weight: 1, joints: turns.filter(turn => !arms.has(turn.jointKey)) });
    root.updateMatrixWorld(true);
    let drift = 0;
    for (const [index, i] of hem.entries()) {
      drift = Math.max(drift, full[index].distanceTo(mesh.getVertexPosition(i, point)));
    }
    expect(drift, preset.id).toBeLessThan(1e-6);
  }
});

it("모델 이름이 같아도 검증받은 예복의 해시가 아니면 스킨을 보존한다", async () => {
  const { root, weights } = await loadCoat("mobile");
  const before = weights.slice();
  prepareStageHandSurface(root, "sha256:" + "0".repeat(64));
  expect(Buffer.from(weights).equals(before)).toBe(true);
  prepareStageHandSurface(root, "sha256:" + webtoonStageModel("kyohan-ink", "mobile").sha256);
  expect(Buffer.from(weights).equals(before)).toBe(true);
});
