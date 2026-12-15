/** pnpm exec tsx --test scripts/verify-studio-cast-framing.test.mts */
import assert from "node:assert/strict";

import { Matrix4 } from "three";

import { verifyStudioCastFraming } from "./verify-studio-cast-framing.mts";

import type { StudioWebtoonScene, WebtoonStageActor } from "../apps/web/src/domains/creator/bg3d/studio-stage-webtoon-scenes";

const test: (name: string, body: () => void | Promise<void>) => unknown = process.env.VITEST
  ? (await import("vitest")).test
  : (await import("node:test")).test;

const cast = ["dojin", "hajun", "eunha"] as const;

// 깊이 4m, 폭 40cm, 키 80cm인 두 실루엣. 배열 순서와 화면의 좌우 순서가 다르다.
function scene(offset = 0.7): StudioWebtoonScene {
  const camera = { position: [0, 0, 4], target: [0, 0, 0], fovDegrees: 60 } as const;
  return {
    id: "test-room", labelKo: "작업실", labelEn: "Studio", atmosphere: "linen", scenery: "room",
    withCast: { ...camera, castGuide: [-0.9, 0.9, 2.3241, -2.3241, 1.6553, -1.6553] },
    setOnly: camera,
    members: [
      { model: "hajun", positionOffset: [offset, -0.4, 0], rotationYRadians: 0, poseId: "relaxed-stand" },
      { model: "dojin", positionOffset: [-offset, -0.4, 0], rotationYRadians: 0, poseId: "dialogue-explain" },
    ],
  };
}

function fixture(placement = new Matrix4()) {
  const disposed: WebtoonStageActor[] = [];
  const load = async (actor: WebtoonStageActor) => ({
    vertices: () => ({
      points: new Float64Array([-0.2, 0, 0, 0.2, 0, 0, 0.2, 0.8, 0, -0.2, 0.8, 0]), floor: 0, placement,
    }),
    dispose: () => { disposed.push(actor); },
  });
  return { disposed, load };
}

test("배열 순서와 관계없이 양쪽 기기와 일곱 비율을 검사하고 같은 배우를 중복 배정하지 않는다", async () => {
  const { load, disposed } = fixture();
  const report = await verifyStudioCastFraming([scene()], cast, load);
  assert.deepEqual(report.issues, []);
  assert.equal(report.guideValues, 6);
  assert.equal(report.views, 2 * 3 * 2 * 7);
  assert.equal(report.pairs, 3 * 2 * 2 * 7);
  assert.equal(report.overlaps, 0);
  assert.equal(report.minimumMargin?.ratio, "375×812");
  assert.ok(report.minimumGap && report.minimumGap.value > 0.13 && report.minimumGap.value < 0.15);
  assert.deepEqual(disposed, [...cast, ...cast]);
});

test("카드 원점과 편집기 중심 보정을 함께 감싸는 castGuide 제안값을 표시한다", async () => {
  const { load } = fixture(new Matrix4().makeTranslation(0.125, 0, 0));
  const report = await verifyStudioCastFraming([scene()], cast, load);
  const issue = report.issues.find(message => message.includes("castGuide"));
  assert.match(issue ?? "", /test-room.*\[-0.9, 1.025, 2.3241, -2.1991, 1.6553, -1.6553\]/u);
});

test("전신이 잘리는 위치와 원인이 된 장면·배역·촬영 비율을 안내한다", async () => {
  const { load } = fixture(new Matrix4().makeTranslation(0, -2, 0));
  const report = await verifyStudioCastFraming([scene()], cast, load);
  assert.ok(report.belowMargin > 0);
  assert.ok(report.issues.some(message => /test-room.*desktop.*960×612.*dojin.*아래 여백/u.test(message)));
});

test("겹침과 맞닿은 경계 모두 양의 가로 간격을 확보하도록 경고한다", async () => {
  for (const offset of [0.1, 0.2]) {
    const report = await verifyStudioCastFraming([scene(offset)], cast, fixture().load);
    assert.equal(report.overlaps, 84);
    assert.ok(report.issues.some(message => /test-room.*dojin·hajun.*가로 간격/u.test(message)));
  }
});

test("카메라 뒤의 배역은 실패시키고 사용한 모델을 해제한다", async () => {
  const { load, disposed } = fixture(new Matrix4().makeTranslation(0, 0, 6));
  await assert.rejects(verifyStudioCastFraming([scene()], cast, load), /test-room.*dojin.*촬영 범위/u);
  assert.deepEqual(disposed, ["dojin"]);
});

test("빈 목록이나 중복 배역으로 검사 횟수를 부풀리지 않는다", async () => {
  await assert.rejects(verifyStudioCastFraming([], cast, fixture().load), /목록/u);
  await assert.rejects(verifyStudioCastFraming([scene()], ["dojin", "dojin"], fixture().load), /중복/u);
});
