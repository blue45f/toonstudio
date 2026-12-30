import { Group, type Object3D } from "three";
import { describe, expect, it } from "vitest";

import { DEFAULT_STAGE_BODY_PROPORTIONS as original } from "../contracts/studio-stage-body-proportions";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { stageBodyOutline } from "./studio-stage-body-outline";
import { findStageWebtoonSkin } from "./studio-stage-seat-support";

function snapshot(root: Object3D) {
  const skin = findStageWebtoonSkin(root);
  if (!skin) throw new Error("스킨이 없는 배역입니다.");
  const { body } = skin;
  return {
    bones: body.skeleton.bones.map(bone => [
      ...bone.position.toArray(), ...bone.quaternion.toArray(), ...bone.scale.toArray(),
    ]),
    bind: body.skeleton.boneInverses.map(matrix => matrix.toArray()),
    geometry: body.geometry.uuid,
    texture: body.skeleton.boneTexture,
  };
}

describe("배역의 기준 자세에서 비교하는 체형 윤곽", () => {
  it.each([["seoyun", "desktop"], ["dojin", "mobile"]] as const)(
    "%s의 옷까지 투영하되 골격과 역바인드·텍스처는 그대로 둔다 (%s)", async (name, profile) => {
      const { root, entry } = await loadStageActor(name, profile);
      const hash = "sha256:" + entry.sha256;
      const before = snapshot(root);
      const paths = [
        stageBodyOutline(root, hash),
        stageBodyOutline(root, hash, { ...original, headScale: 1.28, legRatio: 0.86 }),
        stageBodyOutline(root, hash, { ...original, shoulderRatio: 1.12, armRatio: 1.12 }),
      ];
      expect(new Set(paths).size).toBe(3);
      for (const path of paths) {
        if (!path) throw new Error("배역의 윤곽을 얻지 못했습니다.");
        const rows = [...path.matchAll(/M(\d+) (\d+)h(\d+)v1H(\d+)Z/gu)];
        expect(rows.map(([run]) => run).join("")).toBe(path);
        expect(new Set(rows.map(row => row[2])).size).toBeGreaterThan(270);
        expect(rows.every(([, x, y, run, start]) => x === start && Number(x) >= 0 && Number(x) + Number(run) <= 224
          && Number(y) >= 0 && Number(y) < 280)).toBe(true);
      }
      expect(stageBodyOutline(root, hash, original)).toBe(paths[0]);
      expect(snapshot(root)).toEqual(before);
    },
  );

  it("미등록 파일, 장면에 놓인 모델과 잘못된 입력은 비교에 사용하지 않는다", async () => {
    const { root, entry } = await loadStageActor("seoyun", "mobile");
    const hash = "sha256:" + entry.sha256;
    expect(stageBodyOutline(root, "sha256:" + "0".repeat(64))).toBeNull();
    expect(stageBodyOutline(new Group(), hash)).toBeNull();
    expect(stageBodyOutline(root, hash, { ...original, legRatio: NaN })).toBeNull();
    expect(stageBodyOutline(root, hash)).toMatch(/^M/);
    new Group().add(root);
    expect(stageBodyOutline(root, hash)).toBeNull();
  });
});
