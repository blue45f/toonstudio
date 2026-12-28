// @vitest-environment jsdom

import { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import {
  applySelectedCharacterHeightMeters, arrangeCharactersFaceToFaceOnHost, measureStageActorHeight, type StudioStageSpawnerHostLike,
} from "./studio-stage-actor-spawner";
import { forgetStageModelFootprint, rememberStageModelFootprint } from "./studio-stage-model-contact";

function floorCenter(bounds: Box3) {
  const center = bounds.getCenter(new Vector3());
  center.y = bounds.min.y;
  return center;
}

describe("외부 배역 키 조절", () => {
  it.each([
    { cached: false, pose: undefined },
    { cached: true, pose: undefined },
    { cached: true, pose: { enabled: true, weight: 0.5, soleLift: 0.24, joints: [] } },
    { cached: false, pose: { enabled: true, weight: 1, soleLift: 0.24, joints: [] } },
    { cached: true, pose: { enabled: false, weight: 1, soleLift: 0.24, joints: [] } },
  ])("원점이 발에서 멀어도 연속 입력에서 기준 바닥을 보존한다 (접지 캐시 $cached, 자세 $pose)", ({ cached, pose }) => {
    const parent = new Group();
    parent.position.set(4, 0.45, -2);
    parent.rotation.y = 0.38;
    parent.scale.set(1.3, 1.25, 0.8);
    const actor = new Group();
    actor.position.set(-2, 1.2, 3);
    actor.rotation.y = -Math.PI / 2;
    actor.scale.set(1.25, 0.75, 1.1);
    const body = new Mesh(new BoxGeometry(0.45, 1.6, 0.35), new MeshBasicMaterial());
    body.position.set(1, 0.2, -0.6);
    actor.add(body);
    parent.add(actor);
    parent.updateMatrixWorld(true);
    const initial = new Box3().setFromObject(actor, true);
    const lift = pose?.enabled ? pose.soleLift * pose.weight : 0;
    const contact = floorCenter(initial);
    contact.y -= lift * actor.scale.y;
    if (cached) rememberStageModelFootprint(actor, initial);
    const selected: BgCustomModelInstance = {
      id: "guest", modelId: "personal-glb", position: actor.position.toArray(),
      rotation: [0, actor.rotation.y, 0], scale: actor.scale.toArray(), pose,
    };
    const transforms: BgCustomModelInstance[] = [];
    const host: StudioStageSpawnerHostLike = {
      genericModelClassifications: new Map([[selected.modelId, "character"]]),
      primitiveObjectsRef: { current: new Map([[selected.id, actor]]) },
      getSelectedCustomModel: () => selected,
      updateCustomModelTransform(id, patch, options) {
        if (typeof patch === "string") throw new Error("위치와 배율은 함께 변경해야 합니다.");
        expect(id).toBe(selected.id);
        expect(options).toEqual({ snap: false });
        Object.assign(selected, patch);
        transforms.push({ ...selected });
      },
    };
    try {
      expect(measureStageActorHeight(host, selected)?.height).toBeCloseTo(1.5);
      // 아직 첫 렌더가 끝나지 않았다. 두 번째 입력도 원고에 반영한 최신 배율과 위치를 기준으로 한다.
      expect(applySelectedCharacterHeightMeters(host, 1.8)).toBe(true);
      expect(measureStageActorHeight(host, selected)?.height).toBeCloseTo(1.8);
      expect(applySelectedCharacterHeightMeters(host, 1.65)).toBe(true);
      expect(actor.position.toArray()).toEqual([-2, 1.2, 3]);
      expect(transforms).toHaveLength(2);
      for (const [index, model] of transforms.entries()) {
        actor.position.set(...model.position);
        actor.scale.set(...model.scale);
        parent.updateMatrixWorld(true);
        const bounds = new Box3().setFromObject(actor, true);
        expect(bounds.max.y - bounds.min.y).toBeCloseTo([1.8, 1.65][index], 5);
        const foot = floorCenter(bounds);
        expect(model.pose).toEqual(pose);
        expect(foot.y - contact.y).toBeCloseTo(lift * model.scale[1], 6);
        foot.y -= lift * model.scale[1];
        expect(foot.distanceTo(contact)).toBeLessThan(1e-6);
      }
    } finally {
      forgetStageModelFootprint(actor);
      body.geometry.dispose();
      body.material.dispose();
    }
  });

  it("마주 보기 정렬에서 두 사람의 지면을 맞춰도 점프한 사람의 발만 공중에 둔다", () => {
    const body = new Mesh(new BoxGeometry(0.4, 1.5, 0.4), new MeshBasicMaterial());
    const peer = body.clone();
    body.position.set(-1, 1.1, 0);
    peer.position.set(1, 0.9, 0);
    const models = [body, peer].map((mesh, i): BgCustomModelInstance => ({
      id: String(i), modelId: "cast", position: mesh.position.toArray(), rotation: [0, 0, 0], scale: [1, 1, 1],
      pose: i === 0 ? { enabled: true, weight: 1, soleLift: 0.2, joints: [] } : undefined,
    }));
    const heights = new Map<string, number>();
    try {
      expect(arrangeCharactersFaceToFaceOnHost({
        customModels: models, genericModelClassifications: new Map([["cast", "character"]]),
        primitiveObjectsRef: { current: new Map([["0", body], ["1", peer]]) },
        commitStageFormation: formation => {
          for (const item of formation.models) heights.set(item.id, item.after.position[1]);
          return true;
        },
      })).toBe(true);
      expect(heights.get("0")).toBeCloseTo(0.95);
      expect(heights.get("1")).toBeCloseTo(0.75);
    } finally {
      body.geometry.dispose();
      body.material.dispose();
    }
  });
});
