import { Euler, Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS, STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1_MOBILE } from "./studio-bg3d-environment-catalog";
import { placeChangedStudioLocation, planChangedStudioLocation } from "./studio-bg3d-location-layout";
import { measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { getStageLocationMarks } from "./studio-stage-actor-marks";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { dialogueActor } from "./studio-stage-dialogue.test-fixture";

const locations = STUDIO_BG3D_ENVIRONMENT_ASSETS.filter(item => item.kind !== "prop");
const view = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera;
type Actor = Awaited<ReturnType<typeof dialogueActor>>;
type Point = readonly [number, number, number];
const actors: Actor[] = [];
let previous: Awaited<ReturnType<typeof loadStageMesh>>;
const original = createBgCustomModelInstance("previous", 0, [2.5, 2.5, 2.5]);
original.rotation[1] = Math.PI / 3;
original.position = [-4, 2, 8];
original.name = "기억 속 정류장";

function world(model: BgCustomModelInstance, point: Point) {
  return new Vector3(...point).multiply(new Vector3(...model.scale)).applyEuler(new Euler(...model.rotation))
    .add(new Vector3(...model.position));
}

beforeAll(async () => {
  actors.push(await dialogueActor("romance-female", 0), await dialogueActor("romance-male", 1));
  previous = await loadStageMesh(locations[0].url);
  previous.root.scale.setScalar(0.5);
  previous.root.position.set(-0.5, 0.8, 0.35);
});

describe("검수 장소의 실제 지지면과 원고 좌표", () => {
  it.each([...locations, ...STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1_MOBILE])(
    "$fileName 교체 시 원래 바닥 중심과 수동 배율을 유지하고 검수한 1인·2인 자리에 세운다", async asset => {
      const { root } = await loadStageMesh(asset.url);
      root.scale.setScalar(0.25);
      root.position.set(0.12, -0.07, 0.24);
      const marks = getStageLocationMarks(asset.fileName)?.wide;
      const room = placeChangedStudioLocation(original, { ...previous, normalizationScale: 0.5 },
        { root, normalizationScale: 0.25 }, asset, [], []);
      if (!room || !marks?.duo) throw new Error(asset.fileName);
      expect(room).toMatchObject({ id: original.id, name: original.name, rotation: original.rotation, scale: [5, 5, 5] });
      const anchor = world(original, measureStudioBg3dPlacementAsset(previous.root).localInsertionPoint);
      expect(world(room, measureStudioBg3dPlacementAsset(root).localInsertionPoint).distanceTo(anchor)).toBeLessThan(1e-6);
      const stage = (p: Point) => world(room, new Vector3(...p).applyMatrix4(root.matrix).toArray());
      const h = { readyCloneIds: new Set(actors.map(a => a.model.id)), failedCloneIds: new Set<string>(), modelLibrary: [] };
      for (const points of [[marks.solo], marks.duo]) {
        const models = [original, ...actors.slice(0, points.length).map(a => a.model)];
        const layout = planChangedStudioLocation(h, models, room, asset, root, model => actors.find(a => a.model === model)?.root, view, false);
        if (!layout) throw new Error(asset.fileName + " " + points.length);
        expect(new Vector3(...layout.camera.position).distanceTo(stage(asset.camera.position))).toBeLessThan(1e-6);
        expect(new Vector3(...layout.camera.target).distanceTo(stage(asset.camera.target))).toBeLessThan(1e-6);
        for (const [i, point] of points.entries()) {
          const model = layout.customModels[i + 1];
          const foot = world(model, measureStudioBg3dPlacementAsset(actors[i].root).localInsertionPoint);
          const expected = stage(point);
          expect(foot.x).toBeCloseTo(expected.x, 5);
          expect(foot.z).toBeCloseTo(expected.z, 5);
          expect(Math.abs(foot.y - expected.y)).toBeLessThanOrEqual(0.12);
          expect(model.pose).toBe(actors[i].model.pose);
          expect(model.scale).toEqual(actors[i].model.scale);
        }
        expect(root.parent).toBeNull();
      }
      const hidden = root.children.map(child => { child.visible = false; return child; });
      expect(planChangedStudioLocation(h, [original, actors[0].model], room, asset, root, () => actors[0].root, view, false)).toBeFalsy();
      for (const child of hidden) child.visible = true;
    },
  );
});
