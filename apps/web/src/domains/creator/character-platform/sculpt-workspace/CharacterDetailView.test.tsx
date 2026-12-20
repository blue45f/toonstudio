// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { useCharacterDetailView } from "./useCharacterDetailView";
import { CharacterShaperCameraControls } from "./CharacterSculptCameraControls";
import { CharacterShaperCategoryRail } from "./CharacterSculptCategoryRail";

import type { CharacterSlotKind } from "./character-sculpt-contract";
import type { StudioVrmFaceAngle } from "../../vrm/studio-vrm-camera-fit";
import type { StudioVrmDetailPreset } from "../../vrm/studio-vrm-detail-camera";

afterEach(cleanup);

function setup(initial: CharacterSlotKind = "hair", returningToStage?: boolean) {
  let onReturn: (() => void) | undefined;
  const inspect = vi.fn((_id: StudioVrmDetailPreset, returned: () => void, _angle?: StudioVrmFaceAngle) => {
    onReturn ??= returned;
    return true;
  });
  const restore = vi.fn(() => {
    if (!onReturn) return false;
    const returned = onReturn;
    onReturn = undefined;
    returned();
    return true;
  });
  const detailView = { inspect, restore, get active() { return Boolean(onReturn); } };
  const captureOperationRef: { current: string | null } = { current: null };
  const h = {
    vrm: {}, status: "ready", activeCameraId: "custom", viewportApiRef: { current: { detailView } },
    returningToStage, captureOperationRef, setActiveCameraId: vi.fn(), handleViewReset: vi.fn(),
  };
  const onError = vi.fn();
  const binding: Parameters<typeof useCharacterDetailView>[1] = {
    handSide: "both", compareActive: false, busyReason: null, previewEntryId: null,
  };
  function Camera({ slot, suspended }: { slot: CharacterSlotKind; suspended: boolean }) {
    const host = vrmPoserHostFixture(h);
    const detail = useCharacterDetailView(host, binding, slot, suspended, onError);
    const select = (next: CharacterSlotKind) => {
      detail.openForSlot(next);
      panel.rerender(view(next, suspended));
    };
    return <>
      <CharacterShaperCategoryRail activeSlot={slot} onSelectSlot={select} mobile />
      {slot === "pose" && <button type="button" onClick={() => select("hand-pose")}>손 포즈</button>}
      <CharacterShaperCameraControls h={host} detail={detail} slot={slot} compact />
    </>;
  }
  const view = (slot = initial, suspended = false) => <Camera slot={slot} suspended={suspended} />;
  const panel = render(view());
  return {
    h, inspect, restore, onError,
    refresh: (slot = initial, patch: Partial<typeof binding> = {}, suspended = false) => {
      Object.assign(binding, patch);
      panel.rerender(view(slot, suspended));
    },
  };
}

const button = (name: string) => screen.getByRole("button", { name });
const back = () => button("원래 구도로 돌아가기");

describe("캐릭터 작업실의 부위 임시 확대", () => {
  it.each([undefined, false])("일반 작업실에서는 헤어·얼굴을 직접 선택해도 구도가 그대로다 (%s)", (returningToStage) => {
    const { inspect } = setup("face-shape", returningToStage);
    fireEvent.click(button("헤어"));
    fireEvent.click(button("얼굴"));
    expect(inspect).not.toHaveBeenCalled();
  });

  it("장면 원본 편집에서 처음 직접 고른 헤어만 확대하고 원래 구도로 복귀한 뒤에는 다시 개입하지 않는다", () => {
    const { inspect, restore, refresh, h } = setup("face-shape", true);
    refresh("eyes");
    fireEvent.click(button("체형"));
    expect(inspect).not.toHaveBeenCalled();
    fireEvent.click(button("헤어"));
    expect(button("헤어 정면").getAttribute("aria-pressed")).toBe("true");
    const cameras = screen.getByRole("group", { name: "카메라 프리셋" });
    expect(within(cameras).getAllByRole("button").slice(0, 3).map(item => item.textContent))
      .toEqual(["헤어 정면", "헤어 측면", "헤어 후면"]);
    expect(within(cameras).getByRole("group", { name: "얼굴 방향 비교" })).toBeTruthy();
    fireEvent.click(button("헤어 후면"));
    fireEvent.click(button("얼굴"));
    fireEvent.click(button("헤어"));
    expect(button("헤어 후면").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(back());
    fireEvent.click(button("체형"));
    fireEvent.click(button("헤어"));
    expect(inspect.mock.calls.map(([id]) => id)).toEqual(["hairFront", "hairBack"]);
    expect(restore).toHaveBeenCalledOnce();
    expect(h.setActiveCameraId).not.toHaveBeenCalled();
    expect(h.handleViewReset).not.toHaveBeenCalled();
    fireEvent.click(button("헤어 잠깐 확대"));
    expect(inspect).toHaveBeenCalledTimes(3);
  });

  it("첫 얼굴 탭은 이미 선택됐어도 확대하며 배경 도구를 연 뒤에는 원래 구도를 유지한다", () => {
    const { inspect, restore, refresh } = setup("face-shape", true);
    fireEvent.click(button("얼굴"));
    expect(inspect).toHaveBeenCalledWith("closeup", expect.any(Function), "front");
    refresh("face-shape", {}, true);
    expect(restore).toHaveBeenCalledOnce();
    refresh();
    fireEvent.click(button("헤어"));
    expect(inspect).toHaveBeenCalledOnce();
  });

  it("포즈 탭에서는 기다렸다가 손 포즈를 고른 시점의 편집 손만 확대하고 저장 후 재진입하지 않는다", () => {
    const { inspect, restore, refresh, h } = setup("face-shape", true);
    fireEvent.click(button("포즈"));
    refresh("pose", { handSide: "right" });
    expect(inspect).not.toHaveBeenCalled();
    fireEvent.click(button("손 포즈"));
    expect(inspect.mock.calls.map(([id]) => id)).toEqual(["inspectRightHand"]);
    h.captureOperationRef.current = "insert";
    act(() => { restore(); });
    h.captureOperationRef.current = null;
    fireEvent.click(button("헤어"));
    expect(button("헤어 잠깐 확대")).toBeTruthy();
    expect(inspect).toHaveBeenCalledOnce();
  });

  it("캡처·미리보기 동안 누른 탭은 확대를 예약하지 않으며 수동 전신 명령을 존중한다", () => {
    const { inspect, refresh, h } = setup("body", true);
    h.captureOperationRef.current = "export";
    fireEvent.click(button("헤어"));
    h.captureOperationRef.current = null;
    refresh("hair", { previewEntryId: "hair:bob" });
    fireEvent.click(button("얼굴"));
    refresh("face-shape", { previewEntryId: null });
    fireEvent.click(button("전신"));
    fireEvent.click(button("헤어"));
    expect(h.setActiveCameraId).toHaveBeenCalledWith("fullBody");
    expect(inspect).not.toHaveBeenCalled();
  });

  it("일반 프리셋 다섯 개를 유지하고 임시 보기에서만 세 방향을 원고 변경 없이 확인한다", () => {
    const { inspect, restore, h, refresh } = setup();
    refresh("eyes");
    refresh("hair");
    expect(inspect).not.toHaveBeenCalled();
    const cameras = screen.getByRole("group", { name: "카메라 프리셋" });
    expect(within(cameras).getAllByRole("button")).toHaveLength(5);
    const toggle = button("헤어 잠깐 확대");
    fireEvent.click(toggle);
    expect(button("헤어 정면").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("헤어 측면"));
    fireEvent.click(button("헤어 후면"));
    expect(inspect.mock.calls.map(([id]) => id)).toEqual(["hairFront", "hairProfile", "hairBack"]);
    expect(button("헤어 후면").getAttribute("aria-pressed")).toBe("true");
    expect(back()).toBe(toggle);
    refresh("hair", { compareActive: true });
    expect(back()).toHaveProperty("disabled", true);
    expect(restore).not.toHaveBeenCalled();
    refresh("hair", { compareActive: false });
    fireEvent.click(back());
    expect(restore).toHaveBeenCalledOnce();
    expect(h.setActiveCameraId).not.toHaveBeenCalled();
    expect(h.handleViewReset).not.toHaveBeenCalled();
    fireEvent.click(button("헤어 후면"));
    expect(h.setActiveCameraId).toHaveBeenCalledWith("hairBack");
  });

  it("얼굴과 헤어·표정을 오갈 때 같은 사선을 유지하고 전신 명령에서 한 번만 복귀한다", () => {
    const { inspect, restore, h, refresh } = setup();
    const angles = () => screen.queryByRole("group", { name: "얼굴 방향 비교" });
    expect(angles()).toBeNull();
    fireEvent.click(button("헤어 잠깐 확대"));
    fireEvent.click(button("왼쪽 사선"));
    expect(button("왼쪽 사선").getAttribute("aria-pressed")).toBe("true");
    refresh("eyes");
    refresh("expression");
    expect(inspect).toHaveBeenCalledTimes(2);
    expect(button("왼쪽 사선").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("얼굴 줌"));
    expect(button("얼굴 줌").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("오른쪽 사선"));
    refresh("hair");
    expect(button("오른쪽 사선").getAttribute("aria-pressed")).toBe("true");
    expect(inspect.mock.calls.map(([id, , angle]) => [id, angle])).toEqual([
      ["hairFront", undefined], ["closeup", "left"], ["closeup", "front"], ["closeup", "right"],
    ]);
    expect(restore).not.toHaveBeenCalled();
    expect(h.setActiveCameraId).not.toHaveBeenCalled();
    expect(h.handleViewReset).not.toHaveBeenCalled();
    fireEvent.click(button("헤어 정면"));
    expect(button("헤어 정면").getAttribute("aria-pressed")).toBe("true");
    expect(button("오른쪽 사선").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button("전신"));
    expect(h.setActiveCameraId).toHaveBeenCalledWith("fullBody");
    expect(restore).toHaveBeenCalledOnce();
    expect(angles()).toBeNull();
  });

  it("미리보기·캡처 중 방향 전환을 막고 손이나 다른 모델로 이동할 때 이전 비교를 종료한다", () => {
    const { h, inspect, restore, refresh } = setup("expression");
    fireEvent.click(button("얼굴 잠깐 확대"));
    refresh("hair", { previewEntryId: "hair:comma" });
    expect(button("왼쪽 사선")).toHaveProperty("disabled", true);
    refresh("hair", { previewEntryId: null });
    h.captureOperationRef.current = "insert";
    fireEvent.click(button("왼쪽 사선"));
    expect(inspect).toHaveBeenCalledOnce();
    h.captureOperationRef.current = null;
    refresh("hand-pose");
    expect(restore).toHaveBeenCalledOnce();
    fireEvent.click(button("손 잠깐 확대"));
    expect(screen.queryByRole("button", { name: "왼쪽 사선" })).toBeNull();
    refresh("eyes");
    expect(restore).toHaveBeenCalledTimes(2);
    fireEvent.click(button("얼굴 잠깐 확대"));
    fireEvent.click(button("오른쪽 사선"));
    h.vrm = {};
    refresh("hair");
    expect(restore).toHaveBeenCalledTimes(3);
    expect(button("헤어 잠깐 확대")).toBeTruthy();
  });

  it("양손 선택은 그대로 두고 지정한 손만 따라가며 전신으로 바꾸면 복귀 상태를 끝낸다", () => {
    const { inspect, restore, h, refresh } = setup("hand-pose");
    fireEvent.click(button("손 잠깐 확대"));
    refresh("hand-pose", { handSide: "right" });
    refresh("hand-pose", { handSide: "both" });
    expect(inspect.mock.calls.map(([id]) => id)).toEqual(["inspectLeftHand", "inspectRightHand"]);
    expect(button("오른손 확대").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("전신"));
    expect(restore).toHaveBeenCalledOnce();
    expect(h.setActiveCameraId).toHaveBeenCalledWith("fullBody");
    expect(screen.queryByRole("button", { name: "원래 구도로 돌아가기" })).toBeNull();
  });

  it("얼굴 세부 편집은 확대 상태를 유지하고 체형·포즈로 나오면 한 번만 돌아간다", () => {
    const { inspect, restore, refresh } = setup("eyes");
    fireEvent.click(button("얼굴 잠깐 확대"));
    refresh("nose");
    expect(inspect.mock.calls.map(([id]) => id)).toEqual(["closeup"]);
    expect(restore).not.toHaveBeenCalled();
    refresh("body");
    refresh("pose");
    expect(restore).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: /잠깐 확대/u })).toBeNull();
  });

  it("저장·후보·캡처 중에는 진입하지 않고 캡처가 카메라를 회수하면 버튼도 복구한다", () => {
    const { inspect, restore, refresh, h } = setup();
    refresh("hair", { busyReason: "저장 중" });
    expect(button("헤어 잠깐 확대")).toHaveProperty("disabled", true);
    refresh("hair", { busyReason: null, previewEntryId: "hair:short" });
    expect(button("헤어 잠깐 확대")).toHaveProperty("disabled", true);
    refresh("hair", { previewEntryId: null });
    h.captureOperationRef.current = "insert";
    fireEvent.click(button("헤어 잠깐 확대"));
    expect(inspect).not.toHaveBeenCalled();
    h.captureOperationRef.current = null;
    fireEvent.click(button("헤어 잠깐 확대"));
    act(() => { restore(); });
    expect(button("헤어 잠깐 확대")).toBeTruthy();
  });

  it("부위 식별 실패와 같은 모델의 원고 전환 시 이전 복귀 버튼을 남기지 않는다", () => {
    const { inspect, onError, restore, h, refresh } = setup();
    inspect.mockReturnValueOnce(false);
    fireEvent.click(button("헤어 잠깐 확대"));
    expect(onError).toHaveBeenCalledOnce();
    fireEvent.click(button("헤어 잠깐 확대"));
    Object.assign(h, { initialScene: {} });
    refresh();
    expect(restore).toHaveBeenCalledOnce();
    expect(button("헤어 잠깐 확대")).toBeTruthy();
  });
});
