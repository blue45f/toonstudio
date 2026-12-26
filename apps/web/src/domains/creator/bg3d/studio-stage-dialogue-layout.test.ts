import { describe, expect, it, vi } from "vitest";

import { arrangeStageDialogueOnHost, canArrangeStudioStageCharacters } from "./studio-stage-actor-spawner";
import { planStageDialogueLayout, STAGE_DIALOGUE_LAYOUTS } from "./studio-stage-dialogue-layout";
import { resolveStageCast, type StageDialogueActor } from "./studio-stage-dialogue-pair";

type Point = StageDialogueActor["position"];
const castAt = (first: Point, second: Point, extra?: Point) => resolveStageCast({
  customModels: [
    { id: "a", modelId: "stage-vrm-lumi", position: first },
    { id: "b", modelId: "stage-vrm-shion", position: second },
    ...(extra ? [{ id: "c", modelId: "ts-vrm-hero-v1-romance-male", position: extra }] : []),
  ],
});

const view = { position: [4, 3, 2], target: [0, 1, 2] } as const;
describe("바닥에서 두 사람의 대화 방향과 간격 정하기", () => {
  it("대화 상대가 잠긴 그룹에 들어가거나 레이어에서 숨겨지면 다른 사람으로 바꾸지 않는다", () => {
    const a = { id: "a", modelId: "stage-vrm-lumi", position: [0, 0, 0] as const };
    const b = { id: "b", modelId: "stage-vrm-shion", position: [3.6, 0, 0] as const };
    const parent = { id: "platform", modelId: "platform", position: [3, 0, 0] as const, locked: true };
    const c = { ...b, id: "c" };
    const commitStageFormation = vi.fn(() => true);
    const host = { customModels: [a, b, c, parent], commitStageFormation };
    const [first, second] = resolveStageCast(host).pair;
    const chosen = [first.key, second.key] as const;
    for (const changed of [
      { ...host, getCustomModels: () => [{ ...a, parentId: parent.id }, b, c, parent] },
      { ...host, getCustomModels: () => host.customModels, effectivelyVisibleLayerIds: new Set([b.id, c.id, parent.id]) },
    ]) {
      const cast = resolveStageCast(changed, chosen, changed.getCustomModels());
      expect(canArrangeStudioStageCharacters(changed, cast)).toBe(false);
      for (const spacing of Object.values(STAGE_DIALOGUE_LAYOUTS)) {
        expect(planStageDialogueLayout(cast, spacing)).toBeNull();
        expect(arrangeStageDialogueOnHost(changed, spacing, chosen)).toBe(false);
      }
    }
    expect(commitStageFormation).not.toHaveBeenCalled();
  });

  it("손에 소품을 든 인물을 정렬할 때 숨긴 배역과 다른 그룹의 로컬 좌표는 무시한다", () => {
    const a = { id: "a", modelId: "stage-vrm-lumi", position: [-1, 0, 0] as const };
    const b = { id: "b", modelId: "stage-vrm-shion", position: [1, 0, 0] as const };
    const cup = { id: "cup", modelId: "glass", parentId: a.id, handGrip: { side: "left" as const } };
    const extra = { ...b, id: "c", position: [0, 0, 0] as const };
    const host = {
      customModels: [a, b, cup, extra, { ...extra, id: "d", parentId: "platform" }],
      effectivelyVisibleLayerIds: new Set([a.id, b.id, cup.id, "d"]),
      commitStageFormation: vi.fn(() => true),
    };
    const cast = resolveStageCast(host);
    expect(canArrangeStudioStageCharacters(host, cast)).toBe(true);
    const result = planStageDialogueLayout(cast, STAGE_DIALOGUE_LAYOUTS.facing);
    expect(result?.map(({ x }) => x)).toEqual([-0.65, 0.65]);
  });

  it("옆에서 촬영해도 화면 좌우가 유지되고 함께 카메라를 본다", () => {
    const cast = castAt([1, 0, 1], [1, 0, 3]);
    const layout = planStageDialogueLayout(cast, { ...STAGE_DIALOGUE_LAYOUTS.together, view });
    expect(layout?.map(({ subject, x, z }) => [subject.id, x, z]))
      .toEqual([["model:a", 1, 1.54], ["model:b", 1, 2.46]]);
    for (const entry of layout ?? []) expect(entry.rotationY).toBeCloseTo(Math.PI / 2);
  });

  it("화면을 기준으로 살짝 마주 보고 기존 두 사람의 중심과 간격을 재현한다", () => {
    const front = { position: [2, 2, 10], target: [2, 0, 0] } as const;
    const layout = planStageDialogueLayout(castAt([1, 0, 1], [3, 0, 1]), { ...STAGE_DIALOGUE_LAYOUTS.talking, view: front });
    expect(layout?.map(({ x, z }) => [x, z])).toEqual([[1.475, 1], [2.525, 1]]);
    expect(layout?.[0]?.rotationY).toBeCloseTo(52 * Math.PI / 180);
    expect(layout?.[1]?.rotationY).toBeCloseTo(-52 * Math.PI / 180);
  });

  it("대각선으로 촬영할 때도 다른 배역과의 간격을 확보하고 고른 두 사람만 돌린다", () => {
    const camera = { position: [2, 2, 2], target: [0, 0, 0] } as const;
    const cast = castAt([-2, 0, 2], [2, 0, -2], [0, 0, 0]);
    const layout = planStageDialogueLayout(cast, { ...STAGE_DIALOGUE_LAYOUTS.facing, view: camera });
    expect(layout?.map(entry => entry.subject.id)).toEqual(["model:a", "model:b"]);
    if (!layout) throw new Error("두 사람의 배치가 없습니다.");
    const [a, b] = layout;
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(1.3, 2);
    for (const entry of layout) {
      expect(Math.hypot(entry.x, entry.z)).toBeGreaterThanOrEqual(0.679);
      expect(entry.x + entry.z).toBeCloseTo(0);
    }
    expect(Math.sign(a.x)).toBe(Math.sign(b.x));
  });

  it("수직 시점과 같은 위치도 안정적으로 처리하고 잘못된 값은 적용하지 않는다", () => {
    const cast = castAt([0, 0, 0], [0, 0, 0]);
    const vertical = { position: [0, 3, 0], target: [0, 0, 0] } as const;
    const spacing = STAGE_DIALOGUE_LAYOUTS.facing;
    expect(planStageDialogueLayout(cast, { ...spacing, view: vertical })?.map(({ x }) => x)).toEqual([-0.65, 0.65]);
    expect(planStageDialogueLayout(cast, { ...spacing, view: { ...view, position: [NaN, 0, 0] } })).toBeNull();
    expect(planStageDialogueLayout(cast, { ...spacing, turn: Infinity })).toBeNull();
    expect(planStageDialogueLayout(cast, { ...spacing, metres: NaN })).toBeNull();
    expect(planStageDialogueLayout(resolveStageCast({}), spacing)).toBeNull();
  });
});
