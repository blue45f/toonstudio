// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { useCharacterDetailView } from "./useCharacterDetailView";
import { CharacterShaperCameraControls } from "./CharacterSculptCameraControls";
import { CharacterShaperCategoryRail } from "./CharacterSculptCategoryRail";

import type { CharacterSlotKind } from "./character-sculpt-contract";
import type { StudioVrmDetailAngle } from "../../vrm/studio-vrm-camera-fit";
import type { StudioVrmDetailPreset } from "../../vrm/studio-vrm-detail-camera";

afterEach(cleanup);

function setup(initial: CharacterSlotKind = "hair", returningToStage?: boolean) {
  let onReturn: (() => void) | undefined;
  const inspect = vi.fn((_id: StudioVrmDetailPreset, returned: () => void, _angle?: StudioVrmDetailAngle) => {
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
    setHandSide: vi.fn(),
    handSide: "both", compareActive: false, busyReason: null, previewEntryId: null,
  };
  function Camera({ slot, suspended }: { slot: CharacterSlotKind; suspended: boolean }) {
    const host = vrmPoserHostFixture(h);
    const detail = useCharacterDetailView(host, binding, slot, suspended, onError);
    const select = (next: CharacterSlotKind, inspecting = false) => {
      detail.openForSlot(next, inspecting);
      panel.rerender(view(next, suspended));
    };
    return <>
      <CharacterShaperCategoryRail activeSlot={slot} onSelectSlot={select} mobile />
      <button type="button" onClick={() => select("irises", true)}>눈동자 정밀 조절</button>
      <button type="button" onClick={detail.openIrisInspector}>세부 도구 열기</button>
      {slot === "pose" && <button type="button" onClick={() => select("hand-pose")}>손 포즈</button>}
      <CharacterShaperCameraControls h={host} detail={detail} slot={slot} compact />
    </>;
  }
  const view = (slot = initial, suspended = false) => <Camera slot={slot} suspended={suspended} />;
  const panel = render(view());
  return {
    h, inspect, restore, onError, setHandSide: binding.setHandSide,
    refresh: (slot = initial, patch: Partial<typeof binding> = {}, suspended = false) => {
      Object.assign(binding, patch);
      panel.rerender(view(slot, suspended));
    },
  };
}

const button = (name: string) => screen.getByRole("button", { name });
const back = () => button("원래 구도로 돌아가기");

describe("캐릭터 작업실의 부위 임시 확대", () => {
  it("카메라 줄에서 접힌 사선과 상반신을 세부 설정에서 바로 고른다", () => {
    const { h } = setup("face-shape");
    const extras = button("세부 카메라 설정 펼치기");
    fireEvent.click(extras);
    const select = screen.getByLabelText("부위·방향 확대 검사");
    for (const [name, value] of [["사선", "threeQuarter"], ["상반신", "bust"]] as const) {
      expect(button(name).dataset.cameraSecondary).toBe("true");
      fireEvent.change(select, { target: { value } });
      expect(h.setActiveCameraId).toHaveBeenLastCalledWith(value);
    }
    fireEvent.click(extras);
    expect(extras.getAttribute("aria-expanded")).toBe("false");
  });

  it.each([false, true])("의상은 직접 확대하고 상의 앞뒤를 바꿔도 처음의 구도로 돌아간다 (장면 편집 %s)", returning => {
    const { inspect, restore, h } = setup("face-shape", returning);
    const presets = screen.getByRole("group", { name: "카메라 프리셋" });
    const row = presets.parentElement;
    if (!row) throw new Error("카메라 조작 줄을 찾지 못했습니다.");
    presets.scrollLeft = row.scrollLeft = 140;
    fireEvent.click(button("의상"));
    expect(inspect).not.toHaveBeenCalled();
    expect([row.scrollLeft, presets.scrollLeft]).toEqual([0, 0]);
    const toggle = button("상의·겉옷 잠깐 확대");
    expect(row.firstElementChild).toBe(toggle);
    const quick = within(presets).getAllByRole("button");
    expect(quick.map(control => control.textContent)).toEqual(["앞면", "뒷면", "전신"]);
    for (const control of [toggle, ...quick]) {
      expect(control.classList.contains("min-w-11") && control.classList.contains("min-h-11")).toBe(true);
    }
    fireEvent.click(toggle);
    expect(button("상의·겉옷 앞면 확대").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("상의·겉옷 뒷면 확대"));
    expect(button("상의·겉옷 뒷면 확대").getAttribute("aria-pressed")).toBe("true");
    expect(back()).toBe(toggle);
    expect(restore).not.toHaveBeenCalled();
    fireEvent.click(back());
    expect(restore).toHaveBeenCalledOnce();
    expect(inspect.mock.calls.map(([id]) => id)).toEqual(["inspectTorso", "inspectTorsoBack"]);
    expect(h.setActiveCameraId).not.toHaveBeenCalled();
    expect(h.handleViewReset).not.toHaveBeenCalled();
  });

  it("상의·하의·신발과 얼굴 사이에서 이전 확대를 정리하며 부위를 바꾸기만 해서는 확대하지 않는다", () => {
    const { inspect, restore, refresh, h } = setup("top", true);
    fireEvent.click(button("상의·겉옷 뒷면 확대"));
    expect(inspect).toHaveBeenCalledExactlyOnceWith("inspectTorsoBack", expect.any(Function), undefined);
    refresh("bottom");
    expect(restore).toHaveBeenCalledOnce();
    fireEvent.click(button("하의 잠깐 확대"));
    expect(button("하의 확대").getAttribute("aria-pressed")).toBe("true");
    refresh("shoes");
    expect(restore).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "하의 확대" })).toBeNull();
    fireEvent.click(button("신발 확대"));
    refresh("eyes");
    expect(restore).toHaveBeenCalledTimes(3);
    fireEvent.click(button("얼굴 잠깐 확대"));
    refresh("top");
    expect(restore).toHaveBeenCalledTimes(4);
    expect(inspect.mock.calls.map(([id]) => id)).toEqual(["inspectTorsoBack", "inspectLowerBody", "inspectFeet", "closeup"]);
    expect(h.setActiveCameraId).not.toHaveBeenCalled();
    expect(h.handleViewReset).not.toHaveBeenCalled();
  });

  it("캡처 중이거나 발 위치를 찾지 못했을 때 원고 카메라로 명령을 넘기지 않는다", () => {
    const { inspect, restore, refresh, onError, h } = setup("shoes");
    h.captureOperationRef.current = "insert";
    fireEvent.click(button("신발 확대"));
    fireEvent.click(button("신발 잠깐 확대"));
    h.captureOperationRef.current = null;
    refresh("shoes", { compareActive: true });
    expect(button("신발 확대")).toHaveProperty("disabled", true);
    refresh("shoes", { compareActive: false });
    expect(inspect).not.toHaveBeenCalled();
    inspect.mockReturnValueOnce(false);
    fireEvent.click(button("신발 확대"));
    expect(onError).toHaveBeenCalledOnce();
    expect(h.setActiveCameraId).not.toHaveBeenCalled();
    fireEvent.click(button("신발 잠깐 확대"));
    fireEvent.click(button("전신"));
    expect(restore).toHaveBeenCalledOnce();
    expect(h.setActiveCameraId).toHaveBeenCalledExactlyOnceWith("fullBody");
  });

  it("가이드 미리보기만 임시로 확대하며 세 방향과 원래 구도를 한 줄에서 고를 수 있다", () => {
    const { inspect, restore, refresh, h } = setup("face-shape");
    refresh("face-shape", { previewEntryId: "groom-preview/panel/1", busyReason: "헤어를 만드는 중" });
    expect(inspect).not.toHaveBeenCalled();
    expect(button("헤어 후면")).toHaveProperty("disabled", true);
    refresh("face-shape", { busyReason: null });
    expect(inspect).toHaveBeenCalledWith("hairFront", expect.any(Function), undefined, "if-wider");
    const angles = screen.getByRole("group", { name: "카메라 프리셋" });
    expect(within(angles).getAllByRole("button").map(entry => entry.getAttribute("aria-label")))
      .toEqual(["헤어 정면", "헤어 측면", "헤어 후면"]);
    expect(button("정면 조명 고정").textContent).toBe("");
    expect(button("세부 카메라 설정 펼치기").textContent).toBe("");
    fireEvent.click(button("헤어 측면"));
    expect(button("헤어 측면").getAttribute("aria-pressed")).toBe("true");
    refresh("face-shape", { previewEntryId: "groom-preview/panel/2" });
    expect(inspect.mock.calls.map(([id]) => id)).toEqual(["hairFront", "hairProfile"]);
    expect(restore).not.toHaveBeenCalled();
    refresh("face-shape", { previewEntryId: null });
    expect(restore).toHaveBeenCalledOnce();
    expect(h.setActiveCameraId).not.toHaveBeenCalled();
    expect(button("얼굴 잠깐 확대")).toBeTruthy();
  });

  it("직접 고른 헤어 방향으로 확대하고 다른 구도를 선택하면 그 선택을 유지한다", () => {
    const { inspect, restore, refresh, h } = setup();
    h.activeCameraId = "hairBack";
    refresh("hair", { previewEntryId: "groom-preview/panel/1" });
    expect(inspect).toHaveBeenCalledWith("hairBack", expect.any(Function), undefined, "if-wider");
    fireEvent.click(button("세부 카메라 설정 펼치기"));
    fireEvent.change(screen.getByLabelText("부위·방향 확대 검사"), { target: { value: "fullBody" } });
    expect(restore).toHaveBeenCalledOnce();
    expect(h.setActiveCameraId).toHaveBeenCalledExactlyOnceWith("fullBody");
    h.activeCameraId = "fullBody";
    refresh("hair", { previewEntryId: "groom-preview/panel/2" });
    refresh("hair", { previewEntryId: null });
    expect(inspect).toHaveBeenCalledOnce();
    expect(restore).toHaveBeenCalledOnce();
    expect(button("전신").getAttribute("aria-pressed")).toBe("true");
  });

  it("미리보기 전에 직접 고른 확대는 유지하고, 사용자가 복귀한 뒤에는 다시 확대하지 않는다", () => {
    const { inspect, restore, refresh } = setup();
    fireEvent.click(button("헤어 잠깐 확대"));
    fireEvent.click(button("헤어 후면"));
    refresh("hair", { previewEntryId: "groom-preview/panel/1" });
    expect(button("헤어 후면").getAttribute("aria-pressed")).toBe("true");
    refresh("hair", { previewEntryId: null });
    expect(restore).not.toHaveBeenCalled();
    fireEvent.click(back());
    refresh("hair", { previewEntryId: "groom-preview/panel/2" });
    fireEvent.click(back());
    refresh("hair", { previewEntryId: "groom-preview/panel/3" });
    expect(inspect.mock.calls.map(([id]) => id)).toEqual(["hairFront", "hairBack", "hairFront"]);
    expect(button("헤어 잠깐 확대")).toBeTruthy();
    refresh("hair", { previewEntryId: null });
    expect(restore).toHaveBeenCalledTimes(2);
  });

  it("이미 가까운 구도에서는 자동 확대를 건너뛰고 직접 고른 방향만 임시로 적용한다", () => {
    const { inspect, restore, refresh, h, onError } = setup("pose");
    inspect.mockReturnValueOnce(false);
    refresh("pose", { previewEntryId: "groom-preview/compact/1" });
    expect(inspect).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
    fireEvent.click(button("헤어 후면"));
    expect(h.setActiveCameraId).not.toHaveBeenCalled();
    expect(button("헤어 후면").getAttribute("aria-pressed")).toBe("true");
    refresh("pose", { previewEntryId: null });
    expect(restore).toHaveBeenCalledOnce();
  });

  it.each(["도구 먼저", "눈동자 먼저"])("%s 선택 후 눈동자를 볼 때만 가까이 보고 직접 복귀한 뒤에는 다시 확대하지 않는다", order => {
    const { inspect, restore, refresh } = setup(order === "도구 먼저" ? "eyes" : "irises");
    expect(inspect).not.toHaveBeenCalled();
    fireEvent.click(button(order === "도구 먼저" ? "눈동자 정밀 조절" : "세부 도구 열기"));
    expect(inspect).toHaveBeenCalledExactlyOnceWith("closeup", expect.any(Function), "front", "if-wider");
    fireEvent.click(back());
    refresh("irises");
    expect(restore).toHaveBeenCalledOnce();
    expect(inspect).toHaveBeenCalledOnce();
  });

  it("눈동자가 아닌 탭이나 이미 가까운 구도, 캡처 중에는 정밀 조절을 열어도 시점을 빼앗지 않는다", () => {
    const { inspect, h, refresh, onError } = setup("eyes");
    fireEvent.click(button("세부 도구 열기"));
    h.captureOperationRef.current = "still";
    fireEvent.click(button("눈동자 정밀 조절"));
    h.captureOperationRef.current = null;
    refresh("irises");
    expect(inspect).not.toHaveBeenCalled();
    inspect.mockReturnValueOnce(false);
    fireEvent.click(button("세부 도구 열기"));
    expect(inspect).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "원래 구도로 돌아가기" })).toBeNull();
    expect(onError).not.toHaveBeenCalled();
  });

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
    const hairViews = within(cameras).getAllByRole("button").slice(0, 3);
    expect(hairViews.map(item => item.textContent)).toEqual(["정면", "측면", "후면"]);
    expect(hairViews.map(item => item.getAttribute("aria-label"))).toEqual(["헤어 정면", "헤어 측면", "헤어 후면"]);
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

  it("손끝 보기의 노출이 바뀌어도 확대와 복귀는 같은 첫 버튼에 남는다", () => {
    setup("hand-pose");
    const toggle = button("손 잠깐 확대");
    const row = toggle.closest("[data-character-shaper-camera-pill-bar]");
    expect(row?.firstElementChild).toBe(toggle);
    fireEvent.click(toggle);
    expect(button("원래 구도로 돌아가기")).toBe(toggle);
    expect(row?.firstElementChild).toBe(toggle);
    expect(row?.querySelector("[data-character-grip-angle]")).toBeTruthy();
    fireEvent.click(toggle);
    expect(button("손 잠깐 확대")).toBe(toggle);
    expect(row?.firstElementChild).toBe(toggle);
    expect(row?.querySelector("[data-character-grip-angle]")).toBeNull();
  });

  it("일반 작업실의 손 포즈 진입은 편집 손만 한 번 비추고 양손과 수동 복귀를 존중한다", () => {
    const { inspect, restore, refresh, h } = setup("pose");
    refresh("pose", { handSide: "right" });
    expect(inspect).not.toHaveBeenCalled();
    fireEvent.click(button("손 포즈"));
    expect(inspect).toHaveBeenCalledWith("inspectRightHand", expect.any(Function), undefined, "if-wider");
    const quick = within(screen.getByRole("group", { name: "카메라 프리셋" })).getAllByRole("button");
    expect(quick.map(control => control.textContent)).toEqual(["왼손", "오른손", "전신", "손끝"]);
    expect(button("오른손 확대").getAttribute("aria-pressed")).toBe("true");
    refresh("hand-pose", { handSide: "both" });
    expect(inspect).toHaveBeenCalledOnce();
    refresh("hand-pose", { handSide: "left" });
    expect(button("왼손 확대").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(back());
    refresh("hand-pose", { handSide: "right" });
    expect(restore).toHaveBeenCalledOnce();
    expect(inspect.mock.calls.map(([id]) => id)).toEqual(["inspectRightHand", "inspectLeftHand"]);
    expect(h.setActiveCameraId).not.toHaveBeenCalled();
    expect(button("손 잠깐 확대")).toBeTruthy();
  });

  it("시점을 고르면 한 손 편집은 같은 손을 따라가고 양손 편집은 적용 대상을 유지한다", () => {
    const { inspect, h, refresh, setHandSide } = setup("hand-pose");
    refresh("hand-pose", { handSide: "left" });
    expect(button("오른손 확대").title).toContain("오른손을 확대하고 편집");
    fireEvent.click(button("오른손 확대"));
    expect(setHandSide).toHaveBeenCalledExactlyOnceWith("right");
    refresh("hand-pose", { handSide: "right" });
    expect(inspect).toHaveBeenCalledOnce();
    refresh("hand-pose", { handSide: "both" });
    fireEvent.click(button("왼손 확대"));
    const hint = button("왼손 확대").getAttribute("aria-describedby");
    expect(hint && document.getElementById(hint)?.textContent).toContain("양손에 적용");
    expect(button("왼손 확대").getAttribute("aria-pressed")).toBe("true");
    expect(setHandSide).toHaveBeenCalledOnce();
    fireEvent.click(back());
    expect(h.setActiveCameraId).not.toHaveBeenCalled();
  });

  it("확대할 수 없는 손이거나 비교 중이면 편집할 손도 바꾸지 않는다", () => {
    const { inspect, refresh, setHandSide, onError } = setup("hand-pose");
    refresh("hand-pose", { handSide: "right" });
    inspect.mockReturnValueOnce(false);
    fireEvent.click(button("왼손 확대"));
    expect(onError).toHaveBeenCalledOnce();
    refresh("hand-pose", { compareActive: true });
    fireEvent.click(button("왼손 확대"));
    expect(inspect).toHaveBeenCalledOnce();
    expect(setHandSide).not.toHaveBeenCalled();
  });

  it("이미 가까운 손은 그대로 두고 반대 손을 고르면 잠시만 확대한다", () => {
    const { inspect, restore, refresh, h, onError } = setup("pose");
    h.activeCameraId = "inspectRightHand";
    inspect.mockReturnValueOnce(false);
    fireEvent.click(button("손 포즈"));
    expect(inspect).toHaveBeenCalledWith("inspectRightHand", expect.any(Function), undefined, "if-wider");
    expect(onError).not.toHaveBeenCalled();
    expect(button("손 잠깐 확대")).toBeTruthy();
    fireEvent.click(button("왼손 확대"));
    expect(h.setActiveCameraId).not.toHaveBeenCalled();
    expect(button("왼손 확대").getAttribute("aria-pressed")).toBe("true");
    refresh("pose");
    expect(restore).toHaveBeenCalledOnce();
  });

  it("캡처·방송·회전·다른 조작 중 열어 둔 손 탭은 나중에 구도를 바꾸지 않는다", () => {
    const { h, inspect, refresh } = setup("pose");
    for (const lock of ["viewportCameraInteractionLocked", "broadcastPreviewActive", "turntable", "webcamActive",
      "isViewportHandIkDragging", "jointHandleInteracting", "isCapturing", "isThumbnailCapturing"]) {
      Object.assign(h, { [lock]: true });
      refresh("pose");
      fireEvent.click(button("손 포즈"));
      Object.assign(h, { [lock]: false });
      refresh("hand-pose");
      expect(inspect).not.toHaveBeenCalled();
    }
    refresh("pose");
    fireEvent.click(button("손 포즈"));
    expect(inspect).toHaveBeenCalledOnce();
    refresh("hand-pose", {}, true);
    refresh("hand-pose");
    expect(button("손 잠깐 확대")).toBeTruthy();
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

  it("양손에서 소품을 쥔 손을 따라가며 엄지 쪽 시점과 적용 범위를 유지한다", () => {
    const { inspect, setHandSide, h, refresh } = setup("pose");
    fireEvent.click(button("손 포즈"));
    const fingers = () => button("엄지 쪽에서 손끝 보기");
    expect(fingers().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(fingers());
    expect(inspect).toHaveBeenLastCalledWith("inspectLeftHand", expect.any(Function), "grip");
    Object.assign(h, { selectedVrmPropUid: "phone", vrmPropItems: [{ uid: "phone", bone: "rightHand" }] });
    refresh("hand-pose");
    expect(inspect).toHaveBeenLastCalledWith("inspectRightHand", expect.any(Function), "grip");
    expect(fingers().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("왼손 확대"));
    refresh("hand-pose");
    expect(inspect).toHaveBeenLastCalledWith("inspectLeftHand", expect.any(Function), "grip");
    expect(setHandSide).not.toHaveBeenCalled();
    refresh("hand-pose", { handSide: "right" });
    expect(inspect).toHaveBeenLastCalledWith("inspectRightHand", expect.any(Function), "grip");
    fireEvent.click(fingers());
    expect(inspect).toHaveBeenLastCalledWith("inspectRightHand", expect.any(Function), undefined);
    fireEvent.click(button("원래 구도로 돌아가기"));
    expect(screen.queryByRole("button", { name: "엄지 쪽에서 손끝 보기" })).toBeNull();
  });

  it("캡처 중이나 확대를 끝낸 뒤의 소품 선택으로 나중에 시점이 튀지 않는다", () => {
    const { inspect, h, refresh } = setup("hand-pose");
    fireEvent.click(button("손 잠깐 확대"));
    h.captureOperationRef.current = "insert";
    Object.assign(h, { selectedVrmPropUid: "phone", vrmPropItems: [{ uid: "phone", bone: "rightHand" }] });
    refresh("hand-pose");
    h.captureOperationRef.current = null;
    refresh("hand-pose");
    expect(inspect).toHaveBeenCalledOnce();
    fireEvent.click(button("원래 구도로 돌아가기"));
    Object.assign(h, { selectedVrmPropUid: "pencil", vrmPropItems: [{ uid: "pencil", bone: "leftHand" }] });
    refresh("hand-pose");
    expect(inspect).toHaveBeenCalledOnce();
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
