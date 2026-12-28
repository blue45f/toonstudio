import assert from "node:assert/strict";

import {
  compareStudioPortraits, PORTRAIT_EDGE, selectStudioPortraitGallery,
} from "../apps/web/tools/browser-harnesses/studio-portrait-illustrations";
import {
  inspectStudioPoseTile, POSE_TILE_HEIGHT, POSE_TILE_WIDTH, selectStudioPoseGallery,
} from "../apps/web/tools/browser-harnesses/studio-pose-illustrations";

// 촬영 도구만 점검할 때와 전체 회귀 검사에서 같은 항목을 실행한다.
const test: (name: string, run: () => void) => void = process.env.VITEST
  ? (await import("vitest")).test
  : (await import("node:test")).test;

test("포즈 촬영은 웹툰 배역 22명과 공방 인물 3명을 편집기의 8칸 순서로 다룬다", () => {
  const all = selectStudioPoseGallery("all");
  const workshop = selectStudioPoseGallery("workshop");
  assert.deepEqual(workshop.actors.map(({ model }) => model), ["pottery-mentor", "gallery-runner", "heroine-scribe"]);
  assert.deepEqual(selectStudioPoseGallery("workshop", "mobile"), workshop);
  assert.equal(all.actors.length, 25);
  assert.equal(new Set(all.actors.map(({ model }) => model)).size, 25);
  assert.equal(all.actors.filter(({ entry }) => entry.rightsLicenseTier === "paid-api-commercial").length, 22);
  assert.equal(all.poses.length * POSE_TILE_WIDTH, 960);
  assert.equal(POSE_TILE_HEIGHT, 162);
  assert.equal(all.poses[7].poseId, "dramatic-point");
  for (const actor of all.actors) {
    const one = selectStudioPoseGallery(actor.model);
    assert.deepEqual(one.actors, [actor]);
    assert.deepEqual(one.poses, all.poses);
    if (workshop.actors.some(item => item.model === actor.model)) {
      assert.equal(actor.entry.rightsLicenseTier, "CC BY 4.0");
      assert.ok(actor.entry.attribution);
      assert.equal(actor.entry.assetUrl, "/assets/3d/toonstudio-props/workshop/" + actor.model + ".glb");
    } else assert.equal(actor.entry.rightsLicenseTier, "paid-api-commercial");
    assert.match(actor.entry.sha256, /^[a-f0-9]{64}$/u);
  }
  for (const input of ["", "station", "seoyun.webp", "../seoyun", "../pottery-mentor", "ceramic-workshop", "pottery-wheel"]) assert.throws(() => selectStudioPoseGallery(input));
});

test("투명 여백, 가려진 손끝, 화면에서 짧아진 지목, 잘린 얼굴을 각각 거부한다", () => {
  const data = new Uint8ClampedArray(120 * 162 * 4);
  const alpha = (x: number, y: number) => (y * 120 + x) * 4 + 3;
  const anchors = {
    face: { x: 55, y: 17 }, LeftFoot: { x: 58, y: 151 },
    RightHandIndex4: { x: 19, y: 68 }, RightHandMiddle4: { x: 28, y: 68 },
  };
  const check = (points = anchors) => inspectStudioPoseTile("seoyun", { poseId: "dramatic-point", anchors: points }, data);
  assert.throws(() => check(), /전신 크기/u);
  for (let y = 7; y < 155; y++) for (let x = 35; x < 74; x++) data[alpha(x, y)] = 255;
  assert.throws(() => check(), /RightHandIndex4/u);
  for (let x = 19; x < 35; x++) data[alpha(x, 68)] = 255;
  assert.equal(check().indexReach, 9);
  assert.equal(check().margin, 7);
  assert.throws(() => check({ ...anchors, face: { x: 55, y: 4 } }), /face/u);
  assert.throws(() => check({ ...anchors, RightHandMiddle4: { x: 22, y: 68 } }), /지목/u);
  data[alpha(1, 80)] = 8;
  assert.throws(() => check(), /투명 여백/u);
});

test("실제 지원하는 표정만 그림 순서에 넣고 선택한 한 배역도 같은 표정으로 촬영한다", () => {
  const actors = selectStudioPortraitGallery("all").actors;
  assert.throws(() => selectStudioPortraitGallery("pottery-mentor"));
  assert.equal(actors.length, 22);
  assert.equal(actors.flatMap(actor => actor.expressions).length, 84);
  for (const actor of actors) {
    assert.deepEqual(selectStudioPortraitGallery(actor.model).actors, [actor]);
    const ids = actor.expressions.map(shot => shot.id);
    assert.deepEqual(ids, ids.length === 4 ? ["neutral", "joy", "angry", "sorrow"] : ["neutral", "joy", "sorrow"]);
    assert.deepEqual(actor.expressions[0].weights, []);
    for (const shot of actor.expressions.slice(1)) assert.ok(shot.weights.length > 0);
  }
  assert.throws(() => selectStudioPortraitGallery("unknown"));
});

test("표정 검수는 같은 이미지와 미세한 압축 차이를 걸러내고 잘못 자른 그림을 거부한다", () => {
  const base = new Uint8ClampedArray(PORTRAIT_EDGE ** 2 * 4);
  const after = base.slice();
  after.fill(6);
  assert.equal(compareStudioPortraits(base, after), 0);
  after.fill(55, 0, 40);
  assert.equal(compareStudioPortraits(base, after), 10);
  assert.throws(() => compareStudioPortraits(base, after.slice(1)));
});
