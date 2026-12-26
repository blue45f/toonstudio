import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { Box3, BoxGeometry, Group, Mesh, Vector3 } from "three";
import { expect, it } from "vitest";

import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { createStageContactFloor } from "./studio-stage-contact-floor";
import { readStageFloorSurface, stageSurfaceRise } from "./studio-stage-floor-surface";
import { illustratedStageEntry } from "./studio-stage-illustrated-models";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";
import {
  isStageSupportModel, stageFloorAt, stageLocationRooms, stageSupportRooms, stageSupportYAt,
} from "./studio-stage-support-surface";
import { WEBTOON_STAGE_SCENES } from "./studio-stage-webtoon-scenes";

const floors = [
  { model: "riverside-promenade", level: 0.04 },
  { model: "comic-loft", level: 0.16345 },
  { model: "spring-metro", level: 0.0002441 },
] as const;

for (const profile of ["desktop", "mobile"] as const) {
  it.each(floors)(profile + " $model 실제 원본에서 배역 위치·드래그·발 그림자가 같은 면을 쓴다", async ({ model, level }) => {
    const entry = illustratedStageEntry(model, profile);
    const bytes = readFileSync(new URL("../../../../public" + entry.assetUrl, import.meta.url));
    const hash = "sha256:" + createHash("sha256").update(bytes).digest("hex");
    expect(hash).toBe("sha256:" + entry.sha256);
    const { root } = await loadStageMesh(entry.assetUrl);
    // 가져올 때의 정규화와 원고에서 다시 적용하는 배율을 분리한다.
    root.scale.setScalar(0.2);
    const group = new Group().add(root);
    group.scale.setScalar(5);
    group.updateMatrixWorld(true);
    rememberStageModelFootprint(group, new Box3().setFromObject(root, true), root);
    const models = [{ id: "place", modelId: "stored-model" }];
    const objects = { current: new Map([["place", group]]) };
    const attachments = { current: new Map([["stored-model", { hash }]]) };
    const host = { customModels: models, primitiveObjectsRef: objects, attachmentByStorageModelIdRef: attachments };
    const contacts = createStageContactFloor();
    const scene = { models, objects, attachments, stagePlane: false };
    const shots = WEBTOON_STAGE_SCENES.filter(s => s.members[0].model === model);
    expect(shots.length).toBeGreaterThan(0);
    for (const { members: [place, ...cast] } of shots) {
      group.position.set(...place.positionOffset);
      group.rotation.y = place.rotationYRadians;
      const [room] = stageSupportRooms(host);
      expect(room.asset.sha256).toBe(hash);
      expect(stageLocationRooms(host)).toHaveLength(0);
      contacts.begin(scene);
      for (const { positionOffset: point } of cast) {
        const [x, y, z] = point;
        expect(stageSupportYAt([room], point)).toBeCloseTo(level, 6);
        expect(contacts.read(x, y, z)).toBeCloseTo(level, 6);
        const surface = readStageFloorSurface(host, point);
        if (!surface) throw new Error("배역의 발밑을 찾을 수 없습니다.");
        expect(surface.level).toBeCloseTo(level, 6);
        expect(stageSurfaceRise(surface, x + 0.1, z)).toBeCloseTo(0, 5);
        expect(readStageFloorSurface(host, [x, y + 0.1, z])).toBeNull();
      }
    }
    group.position.set(2, 0.7, -1);
    group.scale.set(6, 7, 8);
    group.rotation.y = 0.6;
    const [moved] = stageSupportRooms(host);
    const at = (z: number) => new Vector3(0, level, z).applyMatrix4(moved.sourceToWorld);
    const p = at(model === "riverside-promenade" ? 4 : 0);
    contacts.begin(scene);
    expect(contacts.read(p.x, p.y, p.z)).toBeCloseTo(p.y, 6);
    expect(readStageFloorSurface(host, p.toArray())?.level).toBeCloseTo(p.y, 6);
    if (model === "riverside-promenade") {
      const water = at(0);
      expect(stageFloorAt(moved, water.x, water.z)).toBeNull();
      expect(contacts.read(water.x, water.y, water.z)).toBeNull();
    }
    attachments.current.set("stored-model", { hash: "sha256:" + illustratedStageEntry("patisserie", profile).sha256 });
    contacts.begin(scene);
    expect(contacts.read(p.x, p.y, p.z)).toBeNull();
    expect(readStageFloorSurface(host, p.toArray())).toBeNull();
  });
}

it("원고의 이름·모델 ID만으로 소품을 바닥으로 바꾸지 않고 장소와 함께 있을 때 지정석을 보존한다", () => {
  const location = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(item => item.fileName === "seoul_subway_platform.glb");
  if (!location) throw new Error("승강장 배경 누락");
  const floor = illustratedStageEntry("spring-metro", "desktop");
  const model = { id: "floor", modelId: floor.id };
  const room = { id: "room", modelId: location.id };
  const objects = new Map([model, room].map(({ id }) => [id, new Group().add(new Mesh(new BoxGeometry()))]));
  const attachments = new Map<string, { hash: string }>();
  const host = {
    customModels: [model, room], primitiveObjectsRef: { current: objects }, attachmentByStorageModelIdRef: { current: attachments },
  };
  expect(isStageSupportModel(host, model)).toBe(false);
  for (const hash of [floor.sha256, "sha256:" + floor.sha256.toUpperCase(),
    "sha256:" + illustratedStageEntry("station-rain", "desktop").sha256,
    "sha256:" + illustratedStageEntry("linden-tea", "desktop").sha256]) {
    attachments.set(model.modelId, { hash });
    expect(isStageSupportModel(host, model)).toBe(false);
  }
  attachments.set(model.modelId, { hash: "sha256:" + floor.sha256 });
  expect(stageSupportRooms(host).map(r => r.id)).toEqual(["floor", "room"]);
  expect(stageLocationRooms(host).map(r => r.id)).toEqual(["room"]);
});
