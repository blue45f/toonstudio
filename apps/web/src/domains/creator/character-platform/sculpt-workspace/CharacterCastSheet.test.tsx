// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { CharacterCastSheet } from "./CharacterCastSheet";
import {
  buildCharacterStageCast, castForPosePack, changeCastSize, CHARACTER_SHAPER_DUO_POSE_PACKS,
  createDefaultDuoSceneState, DUO_PARTNER_MODEL_OPTIONS, getDuoPosePackById, resolveDuoSceneActors,
  type CharacterShaperDuoSceneState,
} from "./character-sculpt-duo-scene";

import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";

afterEach(cleanup);

const jihu = "ts-vrm-hero-v1-academy-male";
const doyun = "ts-vrm-hero-v1-romance-male";

function sheet(state = createDefaultDuoSceneState()) {
  const update = vi.fn<(next: CharacterShaperDuoSceneState) => void>();
  const commit = vi.fn<CharacterShaperBinding["commit"]>();
  const onDismiss = vi.fn();
  const props = {
    setup: { state, update }, onDismiss,
    binding: { commit, compareActive: false, busyReason: null },
    trigger: createRef<HTMLButtonElement>(),
  };
  const view = render(<div data-character-shaper="true"><CharacterCastSheet {...props} locked={false} /></div>);
  const dialog = screen.getByRole("dialog", { name: "출연진과 배치" });
  const find = (label: string | RegExp) => within(dialog).getByRole("button", { name: label });
  return { update, commit, onDismiss, find, props, view };
}

it("얼굴로 선택한 조연은 배치와 좌우를 바꾼 뒤 적용할 때까지 원고에 전달하지 않는다", () => {
  const { update, commit, onDismiss, find } = sheet();
  fireEvent.click(find("세 사람"));
  const portraits = screen.getByRole("group", { name: "3. 조연 고르기" });
  expect(within(portraits).getAllByRole("button")).toHaveLength(8);
  expect(within(portraits).getByRole("button", { name: /서연/ }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(within(portraits).getByRole("button", { name: /지후/ }));
  fireEvent.change(screen.getByRole("combobox", { name: /상대역/ }), { target: { value: doyun } });
  fireEvent.click(find("배치 맞추기"));
  fireEvent.click(find("복도에서"));
  expect(screen.getByRole("img", { name: "왼쪽부터 주연, 상대역, 조연" })).toBeDefined();
  fireEvent.click(find("자리 바꾸기"));
  expect(screen.getByRole("img", { name: "왼쪽부터 조연, 상대역, 주연" })).toBeDefined();
  expect(update).not.toHaveBeenCalled();
  fireEvent.click(find("3인 구성 적용"));
  expect(update).toHaveBeenCalledOnce();
  expect(commit).not.toHaveBeenCalled();
  expect(onDismiss).toHaveBeenCalledOnce();
  const [next] = update.mock.calls[0]!;
  expect(next).toMatchObject({ actorCount: 3, activePackId: "duo:school-hallway-walk", swapped: true });
  expect(buildCharacterStageCast(next)?.guests.map(actor => actor.modelId)).toEqual([doyun, jihu]);
});

it("주연 보기에서는 양쪽 인물만 돌리고 삼각 배치로 돌아가도 고른 인물과 간격을 지킨다", () => {
  const { find, update, commit } = sheet();
  fireEvent.click(find("세 사람"));
  fireEvent.change(screen.getByRole("combobox", { name: /상대역/ }), { target: { value: doyun } });
  fireEvent.change(screen.getByRole("combobox", { name: /조연/ }), { target: { value: jihu } });
  const slider = screen.getByRole("slider", { name: "인물 간격" });
  fireEvent.change(slider, { target: { value: "1.21" } });
  fireEvent.click(find("주연 보기"));
  expect(find("3인 삼각").getAttribute("aria-pressed")).toBe("false");
  fireEvent.change(slider, { target: { value: "0.4" } });
  expect(screen.getByText(/정면에서 얼굴이 가려질 수 있어요/)).toBeDefined();
  expect(slider.getAttribute("aria-valuetext")).toBe("0.40 m");
  fireEvent.change(slider, { target: { value: "1.21" } });
  expect(screen.queryByText(/정면에서 얼굴이 가려질 수 있어요/)).toBeNull();
  fireEvent.click(find("3인 삼각"));
  expect(slider.getAttribute("aria-valuetext")).toBe("1.21 m");
  expect(find("주연 보기").getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(find("주연 보기"));
  fireEvent.click(find("자리 바꾸기"));
  expect(update).not.toHaveBeenCalled();
  fireEvent.click(find("3인 구성 적용"));
  expect(commit).not.toHaveBeenCalled();
  const [next] = update.mock.calls[0]!;
  const cast = buildCharacterStageCast(next);
  expect(cast).toMatchObject({
    lead: { position: [0, 0, 0.25], rotationY: 0 }, guestFocus: "lead",
    guests: [
      { modelId: doyun, poseId: "relaxed-stand", position: [1.21, 0, -0.25] },
      { modelId: jihu, poseId: "relaxed-stand", position: [-1.21, 0, -0.25] },
    ],
  });
  expect(buildCharacterStageCast(changeCastSize(next, 2))?.guestFocus).toBeUndefined();
});

it("추천 배역으로 바꿔도 간격은 유지하고 취소와 Esc는 기존 배역과 포즈를 지킨다", () => {
  const current = { ...createDefaultDuoSceneState(), enabled: true, keepCast: true, partnerModelId: doyun, spacingMeters: 1.24 };
  const { update, onDismiss, commit, find } = sheet(current);
  fireEvent.click(find("추천 배역"));
  expect(screen.getByRole("slider", { name: "인물 간격" }).getAttribute("aria-valuetext")).toBe("1.24 m");
  expect(screen.getByRole("combobox", { name: /상대역/ })).not.toHaveProperty("value", doyun);
  fireEvent.click(screen.getByRole("checkbox", { name: "주연에게도 추천 자세 적용" }));
  fireEvent.keyDown(window, { key: "Escape" });
  expect(onDismiss).toHaveBeenCalledOnce();
  expect(commit).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it("선택 중 캡처가 시작되면 배치와 자세를 모두 잠근다", () => {
  const { view, find, update, commit, props } = sheet();
  view.rerender(<div data-character-shaper="true"><CharacterCastSheet {...props} locked /></div>);
  for (const name of ["세 사람", "자리 바꾸기", "2인 구성 적용"]) {
    expect(find(name).hasAttribute("disabled")).toBe(true);
    fireEvent.click(find(name));
  }
  expect(commit).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it("한 명으로 돌아오면 다음 장면에 상대역을 넣지 않고 기존 인물 선택을 보관한다", () => {
  const { update, find } = sheet({ ...createDefaultDuoSceneState(), partnerModelId: jihu, enabled: true, keepCast: true });
  fireEvent.click(find("주연만 남기기"));
  const [next] = update.mock.calls[0]!;
  expect(next.partnerModelId).toBe(jihu);
  expect(buildCharacterStageCast(next)).toBeUndefined();
});

it("두 사람에서 숨겨진 조연과 같은 얼굴을 고른 뒤 세 사람으로 바꿔도 중복되지 않는다", () => {
  for (const option of DUO_PARTNER_MODEL_OPTIONS) {
    expect(option.thumbnailUrl).toContain("/thumbnails/manuscript-v1/");
    const initial = { ...createDefaultDuoSceneState(), enabled: true, keepCast: true,
      partnerModelId: option.id, supportModelId: option.id };
    const group = changeCastSize(initial, 3);
    for (const pack of CHARACTER_SHAPER_DUO_POSE_PACKS) {
      const next = castForPosePack(group, pack);
      const [, partner, support] = resolveDuoSceneActors(next);
      expect(support).toBeDefined();
      expect(partner?.modelId).toBe(option.id);
      expect(partner?.modelId).not.toBe(support?.modelId);
      const pair = changeCastSize(next, 2);
      expect(getDuoPosePackById(pair.activePackId).actors).toHaveLength(2);
      expect(resolveDuoSceneActors(pair)).toHaveLength(2);
    }
  }
});

it("추천 배역은 8명 중 누가 주연이든 겹치지 않으며 직접 고른 1인 2역은 지킨다", () => {
  for (const lead of DUO_PARTNER_MODEL_OPTIONS) {
    const initial = createDefaultDuoSceneState(lead.id);
    expect(initial.partnerModelId).not.toBe(lead.id);
    for (const pack of CHARACTER_SHAPER_DUO_POSE_PACKS) {
      const cast = castForPosePack(initial, pack, 3);
      const ids = resolveDuoSceneActors(cast).slice(1).map(person => person.modelId);
      expect(new Set([lead.id, ...ids]).size).toBe(3);
      const explicit = castForPosePack({ ...initial, keepCast: true, partnerModelId: lead.id }, pack);
      expect(explicit.partnerModelId).toBe(lead.id);
    }
  }
});

it("처음 마주 앉기를 고른 뒤 적용하면 두 의자와 찻상을 놓을 자리를 남긴다", () => {
  const { find, update, commit } = sheet();
  commit.mockImplementation(entry => ({
    ok: true, reason: null,
    plan: { entryId: entry.id, slot: entry.slot, label: entry.label, steps: [],
      availability: { status: "available", reason: null, missing: [] } },
  }));
  fireEvent.click(find("마주 앉기"));
  expect(screen.getByRole("checkbox", { name: "주연도 의자에 앉히기" })).toHaveProperty("checked", true);
  expect(commit).not.toHaveBeenCalled();
  fireEvent.click(find("2인 구성 적용"));
  expect(commit).toHaveBeenCalledOnce();
  expect(commit.mock.calls[0]![0].id).toBe("pose:xp_chair_sit");
  const [next] = update.mock.calls[0]!;
  const cast = buildCharacterStageCast(next);
  expect(cast?.lead.position).toEqual([-0.73, 0, 0]);
  expect(cast?.guests[0]).toMatchObject({ position: [0.73, 0, 0], poseId: "chair-seated" });
});

it("추천 자세 적용을 거절하면 배치를 보내지 않고 직접 주연 자세를 유지할 수 있다", () => {
  const { find, update, commit, onDismiss } = sheet();
  commit.mockImplementation(entry => ({
    ok: false, reason: "모델을 불러오는 중입니다",
    plan: { entryId: entry.id, slot: entry.slot, label: entry.label, steps: [],
      availability: { status: "unavailable", reason: "모델을 불러오는 중입니다", missing: [] } },
  }));
  fireEvent.click(find("마주 앉기"));
  fireEvent.click(find("2인 구성 적용"));
  expect(screen.getByRole("alert").textContent).toContain("모델을 불러오는 중입니다");
  expect(update).not.toHaveBeenCalled();
  expect(onDismiss).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox", { name: "주연도 의자에 앉히기" }));
  fireEvent.click(find("자리 바꾸기"));
  fireEvent.click(find("2인 구성 적용"));
  expect(commit).toHaveBeenCalledOnce();
  expect(update).toHaveBeenCalledOnce();
  expect(onDismiss).toHaveBeenCalledOnce();
});

it("이미 앉은 인물들의 간격만 바꿔도 다듬은 주연 자세를 덮어쓰지 않는다", () => {
  const state = castForPosePack({ ...createDefaultDuoSceneState(), enabled: true }, getDuoPosePackById("duo:rofan-tea-parlor"));
  const { update, commit, find } = sheet(state);
  fireEvent.change(screen.getByRole("slider", { name: "인물 간격" }), { target: { value: "1.32" } });
  expect(screen.getByRole("checkbox", { name: "주연도 의자에 앉히기" })).toHaveProperty("checked", false);
  fireEvent.click(find("2인 구성 적용"));
  expect(commit).not.toHaveBeenCalled();
  expect(update.mock.calls[0]![0].spacingMeters).toBe(1.32);
});
