// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";

import { StudioBodyRatioMatrixPad } from "./StudioBodyRatioMatrixPad";
import {
  BACK_HAIR_PART_OPTIONS,
  FRONT_HAIR_PART_OPTIONS,
  HAIR_COLOR_TOKEN_PRESETS,
  SIDE_HAIR_PART_OPTIONS,
  WEBTOON_21_BODY_SLIDER_SPECS,
  WEBTOON_BODY_GIRTH_SLIDER_IDS,
  WEBTOON_BODY_GIRTH_UNAVAILABLE_REASON,
  WEBTOON_BODY_RIG_SLIDER_IDS,
  applyBodyMatrixChangeToForge,
  createDefaultBodyAndHairState,
  reseedBodyAndHairState,
  resolveBodyMatrixTo21Sliders,
  resolveThreePartHairColors,
  switchThreePartHairStyle,
  syncBodyAndHairStateToBodyShape,
  toStudioVrmProportions,
} from "./studio-webtoon-21-body-and-3part-hair";

afterEach(() => {
  cleanup();
});

describe("studio-webtoon-21-body-and-3part-hair & StudioBodyRatioMatrixPad", () => {
  it("2D 패드의 표시점이 실제 클릭한 축 좌표에 놓인다", () => {
    const commit = vi.fn();
    render(<StudioBodyRatioMatrixPad state={createDefaultBodyAndHairState()} onChange={commit} />);
    const pad = screen.getByRole("slider", { name: "2D 체형 비율 매트릭스 패드" });
    vi.spyOn(pad, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 200));
    fireEvent.pointerDown(pad, { button: 0, clientX: 144, clientY: 12 });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(expect.objectContaining({
      matrix: { muscularityX: expect.closeTo(0.5), fullnessY: expect.closeTo(-1) },
    }));
  });

  it("연속 체형 드래그는 손을 놓을 때 한 번만 확정하며 취소 시 이전 값을 유지한다", () => {
    const commit = vi.fn();
    const preview = vi.fn();
    const cancel = vi.fn();
    const editor = render(<StudioBodyRatioMatrixPad state={createDefaultBodyAndHairState()} onPreview={preview} onCancel={cancel} onChange={commit} />);
    const slider = screen.getByRole("slider", { name: "목 길이" });
    fireEvent.pointerDown(slider, { pointerId: 1, button: 0 });
    fireEvent.change(slider, { target: { value: "0.2" } });
    fireEvent.change(slider, { target: { value: "0.4" } });
    expect(preview).toHaveBeenCalledTimes(2);
    expect(commit).not.toHaveBeenCalled();
    fireEvent.pointerUp(slider, { pointerId: 1 });
    fireEvent.lostPointerCapture(slider, { pointerId: 1 });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit.mock.calls[0]?.[0].sliderOffsets.neckLength).toBe(0.4);
    fireEvent.pointerDown(slider, { pointerId: 2, button: 0 });
    fireEvent.change(slider, { target: { value: "-0.3" } });
    fireEvent.pointerCancel(slider, { pointerId: 2 });
    expect(cancel).toHaveBeenCalledOnce();
    expect(commit).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(slider, { pointerId: 3, button: 0 });
    fireEvent.change(slider, { target: { value: "0.3" } });
    editor.unmount();
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("defines exactly 21 body sliders and maps 2D matrix coordinates into StudioVrmProportions", () => {
    expect(WEBTOON_21_BODY_SLIDER_SPECS).toHaveLength(21);

    const athletic = resolveBodyMatrixTo21Sliders({ muscularityX: 0.8, fullnessY: -0.2 });
    const slender = resolveBodyMatrixTo21Sliders({ muscularityX: -0.8, fullnessY: -0.2 });
    expect(athletic.shoulderWidth).toBeGreaterThan(slender.shoulderWidth);
    expect(athletic.upperArmThickness).toBeGreaterThan(slender.upperArmThickness);

    const props = toStudioVrmProportions(athletic);
    expect(props.shoulderWidth).toBeGreaterThan(1);
    expect(props.overallHeight).toBeGreaterThan(1);
  });

  it("marks exactly the sliders the joint rig reads; every other slider leaves the proportions untouched", () => {
    const neutral = resolveBodyMatrixTo21Sliders({ muscularityX: 0, fullnessY: 0 });
    const base = toStudioVrmProportions(neutral);
    for (const spec of WEBTOON_21_BODY_SLIDER_SPECS) {
      const moved = toStudioVrmProportions({ ...neutral, [spec.id]: 0.5 });
      // 슬라이더 하나가 비율을 바꾸는지가 곧 잠금 여부다. 표시 목록과 실제 변환이 어긋나면 이 시험이 잡는다.
      expect({ id: spec.id, changes: JSON.stringify(moved) !== JSON.stringify(base) })
        .toEqual({ id: spec.id, changes: WEBTOON_BODY_RIG_SLIDER_IDS.has(spec.id) });
    }
    // 관절 9개 + 둘레 12개. 둘레 12개는 비율의 `bodyShape` 로만 간다.
    expect(WEBTOON_BODY_RIG_SLIDER_IDS.size).toBe(21);
    expect(WEBTOON_BODY_GIRTH_SLIDER_IDS.size).toBe(12);
    for (const id of WEBTOON_BODY_GIRTH_SLIDER_IDS) {
      const moved = toStudioVrmProportions({ ...neutral, [id]: 0.5 });
      const { bodyShape, ...joints } = moved;
      expect({ id, bodyShape }).toEqual({ id, bodyShape: { [id]: 0.5 } });
      expect(joints).toEqual(base);
    }
    expect(base).not.toHaveProperty("bodyShape");
  });

  it("enables the girth sliders that used to be locked and sends them to the rig as body shape", () => {
    const onChange = vi.fn();
    render(<StudioBodyRatioMatrixPad state={createDefaultBodyAndHairState()} onChange={onChange} />);
    fireEvent.click(screen.getByRole("tab", { name: "하체" }));
    const thigh = screen.getByRole("slider", { name: "허벅지 굵기" }) as HTMLInputElement;
    expect(thigh.disabled).toBe(false);
    expect(thigh.getAttribute("aria-describedby")).toBeNull();
    expect(screen.queryByText(WEBTOON_BODY_GIRTH_UNAVAILABLE_REASON)).toBeNull();
    fireEvent.change(thigh, { target: { value: "0.4" } });
    const next = onChange.mock.lastCall?.[0] as ReturnType<typeof createDefaultBodyAndHairState>;
    expect(next.sliderOffsets).toEqual({ thighThickness: 0.4 });
    const proportions = toStudioVrmProportions(resolveBodyMatrixTo21Sliders(next.matrix, next.sliderOffsets));
    expect(proportions.bodyShape).toEqual({ thighThickness: 0.4 });
    fireEvent.click(screen.getByRole("tab", { name: "전체·목" }));
    expect((screen.getByRole("slider", { name: "목 굵기" }) as HTMLInputElement).disabled).toBe(false);
  });

  it("gives exactly neutral proportions after the pad returns to its centre with arrow keys", () => {
    const neutral = toStudioVrmProportions(resolveBodyMatrixTo21Sliders({ muscularityX: 0, fullnessY: 0 }));
    let x = 0;
    for (let step = 0; step < 3; step += 1) x += 0.05;
    for (let step = 0; step < 3; step += 1) x -= 0.05;
    const back = toStudioVrmProportions(resolveBodyMatrixTo21Sliders({ muscularityX: x, fullnessY: 0 }));
    expect(back.bodyShape).toBeUndefined();
    expect(JSON.stringify(back)).toBe(JSON.stringify(neutral));
  });

  it("commits only girth for a girth-only pad edit and rewrites the joints only when a joint value changed", () => {
    const base = createAvatarForgeState();
    const vroid = { ...base, presetId: "academy-6.5", proportions: { ...base.proportions, presetId: "academy-6.5", legLength: 1.12, headBodyRatio: 1.26 } };
    const pad = createDefaultBodyAndHairState();
    const girthOnly = applyBodyMatrixChangeToForge(vroid, pad, { ...pad, sliderOffsets: { thighThickness: 0.3 } });
    expect(girthOnly.presetId).toBe("academy-6.5");
    expect(girthOnly.proportions).toEqual({ ...vroid.proportions, bodyShape: { thighThickness: 0.3 } });
    // 초기화처럼 패드의 관절 값이 그대로인 편집도 저장된 관절 비율을 지우지 않는다.
    expect(applyBodyMatrixChangeToForge(girthOnly, { ...pad, sliderOffsets: { thighThickness: 0.3 } }, pad).proportions)
      .toEqual(vroid.proportions);
    // 2D 점 · 관절 슬라이더가 관절 값을 바꾸면 관절 9개를 패드 값으로 다시 쓰고 프리셋을 지운다(기존 동작).
    const moved = applyBodyMatrixChangeToForge(vroid, pad, { ...pad, matrix: { muscularityX: 0.5, fullnessY: 0 } });
    expect(moved.presetId).toBeUndefined();
    expect(moved.proportions).toEqual(toStudioVrmProportions(resolveBodyMatrixTo21Sliders({ muscularityX: 0.5, fullnessY: 0 })));
    expect(applyBodyMatrixChangeToForge(vroid, pad, { ...pad, sliderOffsets: { legLength: 0.2 } }).proportions.legLength)
      .toBeCloseTo(1.044, 9);
  });

  it("re-seeds the pad for another model from the centre, keeping the hair tab", () => {
    const moved = { ...createDefaultBodyAndHairState(), matrix: { muscularityX: 0.5, fullnessY: 0 }, sliderOffsets: { legLength: 0.2 } };
    const hair = { ...moved.hair, frontId: FRONT_HAIR_PART_OPTIONS[0]!.id };
    const reseeded = reseedBodyAndHairState({ ...moved, hair }, { thighThickness: -0.4 });
    expect(reseeded.matrix).toEqual({ muscularityX: 0, fullnessY: 0 });
    expect(reseeded.sliderOffsets).toEqual({ thighThickness: -0.4 });
    expect(reseeded.hair).toBe(hair);
    expect(toStudioVrmProportions(resolveBodyMatrixTo21Sliders(reseeded.matrix, reseeded.sliderOffsets)).bodyShape)
      .toEqual({ thighThickness: -0.4 });
  });

  it("seeds the pad's girth offsets from the persisted body shape without moving the 2D point", () => {
    const state = createDefaultBodyAndHairState();
    const seeded = syncBodyAndHairStateToBodyShape(state, { thighThickness: 0.6, chestDepth: -0.2 });
    expect(seeded.sliderOffsets).toEqual({ thighThickness: 0.6, chestDepth: -0.2 });
    // 이미 같은 둘레를 내는 상태는 그대로 돌려준다(패드 자신의 커밋은 다시 맞추지 않는다).
    expect(syncBodyAndHairStateToBodyShape(seeded, { chestDepth: -0.2, thighThickness: 0.6 })).toBe(seeded);

    const moved = { ...state, matrix: { muscularityX: 0.5, fullnessY: 0.5 }, sliderOffsets: { legLength: 0.3 } };
    const synced = syncBodyAndHairStateToBodyShape(moved, { thighThickness: 0.6 });
    expect(synced.matrix).toEqual(moved.matrix);
    expect(synced.sliderOffsets.legLength).toBe(0.3);
    const proportions = toStudioVrmProportions(resolveBodyMatrixTo21Sliders(synced.matrix, synced.sliderOffsets));
    expect(proportions.bodyShape).toEqual({ thighThickness: 0.6 });
    expect(proportions.legLength).toBe(toStudioVrmProportions(resolveBodyMatrixTo21Sliders(moved.matrix, moved.sliderOffsets)).legLength);
    // 저장된 둘레가 없으면 둘레 오프셋을 지워 중립 둘레를 낸다.
    const cleared = syncBodyAndHairStateToBodyShape({ ...state, sliderOffsets: { thighThickness: 0.4 } }, undefined);
    expect(cleared.sliderOffsets).toEqual({});
  });

  it("still locks only the girth sliders, with the reason, on a model that has no skinned body", () => {
    const onChange = vi.fn();
    render(
      <StudioBodyRatioMatrixPad
        state={createDefaultBodyAndHairState()}
        girthLockReason={WEBTOON_BODY_GIRTH_UNAVAILABLE_REASON}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole("tab", { name: "하체" }));
    const thigh = screen.getByRole("slider", { name: "허벅지 굵기" }) as HTMLInputElement;
    expect(thigh.disabled).toBe(true);
    expect(document.getElementById(thigh.getAttribute("aria-describedby") ?? "")?.textContent).toBe(WEBTOON_BODY_GIRTH_UNAVAILABLE_REASON);
    const legs = screen.getByRole("slider", { name: "다리 길이" }) as HTMLInputElement;
    expect(legs.disabled).toBe(false);
    expect(legs.getAttribute("aria-describedby")).toBeNull();
    fireEvent.change(legs, { target: { value: "0.4" } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ sliderOffsets: { legLength: 0.4 } }));
    // 전체·목 묶음에는 목 굵기만 잠긴다.
    fireEvent.click(screen.getByRole("tab", { name: "전체·목" }));
    expect((screen.getByRole("slider", { name: "목 굵기" }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("slider", { name: "목 길이" }) as HTMLInputElement).disabled).toBe(false);
  });

  it("keeps main hair color locked across front/side/back swaps when lockMainColor is enabled", () => {
    let state = createDefaultBodyAndHairState();
    state = {
      ...state,
      hair: {
        ...state.hair,
        mainColorId: HAIR_COLOR_TOKEN_PRESETS[2].id, // champagne-blonde
        lockMainColor: true,
        frontColorIdOverride: HAIR_COLOR_TOKEN_PRESETS[4].id,
      },
    };

    const afterSwap = switchThreePartHairStyle(state.hair, "front", FRONT_HAIR_PART_OPTIONS[4].id);
    const afterSide = switchThreePartHairStyle(afterSwap, "side", SIDE_HAIR_PART_OPTIONS[0].id);
    const afterBack = switchThreePartHairStyle(afterSide, "back", BACK_HAIR_PART_OPTIONS[5].id);

    const colors = resolveThreePartHairColors(afterBack);
    expect(colors.frontColorId).toBe(HAIR_COLOR_TOKEN_PRESETS[2].id);
    expect(colors.sideColorId).toBe(HAIR_COLOR_TOKEN_PRESETS[2].id);
    expect(colors.backColorId).toBe(HAIR_COLOR_TOKEN_PRESETS[2].id);
    expect(afterBack.frontId).toBe(FRONT_HAIR_PART_OPTIONS[4].id);
    expect(afterBack.sideId).toBe(SIDE_HAIR_PART_OPTIONS[0].id);
    expect(afterBack.backId).toBe(BACK_HAIR_PART_OPTIONS[5].id);
  });

  it("renders StudioBodyRatioMatrixPad and switches between 2D body matrix and 3-part hair tabs", () => {
    const onChange = vi.fn();
    render(
      <StudioBodyRatioMatrixPad
        state={createDefaultBodyAndHairState()}
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "액션 남주" }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        matrix: { muscularityX: 0.7, fullnessY: -0.15 },
      }),
    );

    fireEvent.click(screen.getByRole("tab", { name: /헤어 3분할/u }));
    expect(screen.getByRole("switch", { name: /메인 헤어 색 고정/u })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "히메컷" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        hair: expect.objectContaining({
          sideId: "side-hime",
          mainColorId: HAIR_COLOR_TOKEN_PRESETS[0].id,
        }),
      }),
    );
  });
});
