// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_VRM_PROP_RIG_METRICS,
  type VrmPropMetricBone,
  type VrmPropRigMetrics,
} from "./studio-vrm-prop-rig";
import {
  createPropInstance,
  type PropInstance,
  type Vec3,
} from "./studio-vrm-props";
import { StudioVrmPropPanel } from "./StudioVrmPropPanel";

afterEach(cleanup);

const RIGHT_GRIP_BONES = [
  "rightHand",
  "rightThumbMetacarpal",
  "rightThumbProximal",
  "rightThumbDistal",
  "rightIndexProximal",
  "rightIndexIntermediate",
  "rightIndexDistal",
  "rightMiddleProximal",
  "rightMiddleIntermediate",
  "rightMiddleDistal",
  "rightRingProximal",
  "rightRingIntermediate",
  "rightRingDistal",
  "rightLittleProximal",
  "rightLittleIntermediate",
  "rightLittleDistal",
] as const satisfies readonly VrmPropMetricBone[];

function completeRightGripMetrics(): VrmPropRigMetrics {
  const boneWorldPositions: Partial<Record<VrmPropMetricBone, Vec3>> = {};
  RIGHT_GRIP_BONES.forEach((bone, index) => {
    boneWorldPositions[bone] = [index * 0.003, 1.2, index * 0.012];
  });
  return {
    ...DEFAULT_VRM_PROP_RIG_METRICS,
    boneWorldPositions,
    rightHand: 0.085,
    hand: 0.085,
    handSockets: {
      ...DEFAULT_VRM_PROP_RIG_METRICS.handSockets,
      rightHand: {
        ...DEFAULT_VRM_PROP_RIG_METRICS.handSockets.rightHand,
        source: "measured",
      },
    },
    missingBones: [],
  };
}

function renderPanel(
  rigMetrics: VrmPropRigMetrics,
  onUpdate = vi.fn(),
  suppliedItems?: PropInstance[],
  onInspect?: (item: PropInstance) => void,
) {
  const items = suppliedItems ?? [createPropInstance("mug", "panel-mug")!];
  const item = items[0]!;
  render(
    <StudioVrmPropPanel
      vrmReady
      rigMetrics={rigMetrics}
      items={items}
      selectedUid={item.uid}
      onSelect={vi.fn()}
      onAdd={vi.fn()}
      onUpdate={onUpdate}
      onRemove={vi.fn()}
      onClear={vi.fn()}
      onInspect={onInspect}
    />,
  );
  return { item, onUpdate };
}

describe("StudioVrmPropPanel 정밀 검수", () => {
  it("연필 위치를 직접 입력하거나 슬라이더로 바꿔도 같은 밀리미터 단위로 적용한다", () => {
    const item = createPropInstance("pencil", "writing");
    if (!item?.rig) throw new Error("연필 리그 누락");
    const rig = { ...item.rig, deltaPosition: [0.003, -0.00245, 0] as const };
    const { onUpdate } = renderPanel(completeRightGripMetrics(), vi.fn(), [{ ...item, rig }]);
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: "미세 위치 X축 직접 입력" });
    const slider = screen.getByRole<HTMLInputElement>("slider", { name: "미세 위치 X축" });
    expect(input.value).toBe("0.003");
    expect(slider.value).toBe(input.value);
    expect(slider.step).toBe("0.001");
    expect(slider.getAttribute("aria-valuetext")).toBe("0.003 m");

    for (const field of [input, screen.getByRole("textbox", { name: "미세 위치 Y축 직접 입력" })]) {
      fireEvent.focus(field);
      fireEvent.blur(field);
      fireEvent.focus(field);
      fireEvent.keyDown(field, { key: "Enter" });
      fireEvent.blur(field);
    }
    expect(onUpdate).not.toHaveBeenCalled();

    const patch = { rig: { ...rig, deltaPosition: [-0.004, -0.00245, 0] } };
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "-0,004" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith(item.uid, patch);
    onUpdate.mockClear();
    fireEvent.change(slider, { target: { value: "-0.004" } });
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith(item.uid, patch);
  });

  it("취소하거나 불완전한 숫자를 입력하면 기존 위치를 유지하고 범위를 넘으면 경계값을 적용한다", () => {
    const { item, onUpdate } = renderPanel(completeRightGripMetrics());
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: "미세 위치 Z축 직접 입력" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "0.003" } });
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.blur(input);
    expect(input.value).toBe("0");
    for (const value of ["", "-", ",", "1.2.3", "9".repeat(310)]) {
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
      expect(input.value).toBe("0");
    }
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "-2" } });
    fireEvent.blur(input);
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith(item.uid, {
      rig: { ...item.rig, deltaPosition: [0, 0, -1] },
    });
  });

  it("맞춤 강도와 회전, 배율의 단위를 유지하고 편집한 경우에만 반영한다", () => {
    const { item, onUpdate } = renderPanel(completeRightGripMetrics());
    for (const [tab, label, step, value, change] of [
      [null, "손가락 맞춤 강도", "5", "115", { gripFit: 1.15 }],
      ["회전", "미세 회전 Y축", "1", "-23", { deltaRotationDeg: [0, -23, 0] }],
      ["모양", "자동 맞춤 추가 배율", "0.05", "1,25", { deltaScale: 1.25 }],
    ] as const) {
      if (tab) fireEvent.click(screen.getByRole("tab", { name: tab }));
      const input = screen.getByRole("textbox", { name: `${label} 직접 입력` });
      expect(input.getAttribute("data-step")).toBe(step);
      fireEvent.focus(input);
      fireEvent.keyDown(input, { key: "Enter" });
      fireEvent.blur(input);
      expect(onUpdate).not.toHaveBeenCalled();
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
      expect(onUpdate).toHaveBeenCalledExactlyOnceWith(item.uid, { rig: { ...item.rig, ...change } });
      onUpdate.mockClear();
    }
  });

  it("동백 머리핀의 부착 방향만 바꾸고 이미 고른 쪽을 눌러도 보정값을 다시 쓰지 않는다", () => {
    const item = createPropInstance("petalHairClip", "clip");
    if (!item?.rig) throw new Error("동백 머리핀 누락");
    const rig = { ...item.rig, deltaPosition: [0.002, 0.01, -0.004] as const, deltaScale: 1.1 };
    const { onUpdate } = renderPanel(DEFAULT_VRM_PROP_RIG_METRICS, vi.fn(), [{ ...item, rig }]);
    const left = screen.getByRole("button", { name: "동백 머리핀 왼쪽 관자놀이", pressed: true });
    fireEvent.click(left);
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "동백 머리핀 오른쪽 관자놀이", pressed: false }));
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith(item.uid, { rig: { ...rig, anchorId: "right-temple" } });
  });

  it.each(["목에 부착한", "리그가 없는"])("%s 머리핀에 관자놀이 선택을 노출하지 않는다", kind => {
    const item = createPropInstance("petalHairClip", "clip");
    if (!item) throw new Error("동백 머리핀 누락");
    if (kind === "목에 부착한") item.bone = "neck";
    else delete item.rig;
    renderPanel(DEFAULT_VRM_PROP_RIG_METRICS, vi.fn(), [item]);
    expect(screen.queryByRole("button", { name: /관자놀이/u })).toBeNull();
  });

  it("선택한 실제 소품을 확대 검수 콜백에 전달하고 편집값은 바꾸지 않는다", () => {
    const onInspect = vi.fn();
    const onUpdate = vi.fn();
    const { item } = renderPanel(
      completeRightGripMetrics(),
      onUpdate,
      undefined,
      onInspect,
    );

    fireEvent.click(screen.getByRole("button", { name: /부착부 확대 확인/ }));

    expect(onInspect).toHaveBeenCalledExactlyOnceWith(item);
    expect(onUpdate).not.toHaveBeenCalled();
  });
});

describe("StudioVrmPropPanel 자동 그립", () => {
  it.each([["primary", "writing-grip"], ["writing-grip", "primary"]])("연필의 %s 접점을 %s로 바꿔도 손과 보정값을 유지한다", (previous, next) => {
    const item = createPropInstance("pencil", "saved-pencil")!;
    const rig = {
      ...item.rig!, anchorId: previous, autoFingerPose: false, deltaScale: 1.5,
      deltaPosition: [0.003, 0, 0] as Vec3, deltaRotationDeg: [4, -12, 6] as Vec3,
    };
    const { onUpdate } = renderPanel(completeRightGripMetrics(), vi.fn(), [{ ...item, rig }]);
    const end = screen.getByRole("switch", { name: "연필심 쪽 잡기" });
    expect(end.getAttribute("aria-checked")).toBe(String(previous === "writing-grip"));
    fireEvent.click(end);
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith(item.uid, { rig: { ...rig, anchorId: next } });
  });

  it.each([["primary", "palm-grip"], ["palm-grip", "primary"]])("마이크의 %s 장착점만 %s로 바꾼다", (previous, next) => {
    const item = createPropInstance("mic", "saved-mic")!;
    const rig = { ...item.rig!, anchorId: previous, autoFingerPose: false, deltaPosition: [0.01, 0.02, 0] as Vec3 };
    const { onUpdate } = renderPanel(completeRightGripMetrics(), vi.fn(), [{ ...item, rig }]);
    fireEvent.click(screen.getByRole("switch", { name: "마이크 손바닥 맞춤" }));
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith(item.uid, { rig: { ...rig, anchorId: next } });
  });

  it("실측 리그에서는 ON 권한을 설명하고 70–130% 맞춤값을 저장한다", () => {
    const { item, onUpdate } = renderPanel(completeRightGripMetrics());
    const toggle = screen.getByRole("switch", { name: "손가락 자동 그립" });
    const slider = screen.getByRole("slider", { name: "손가락 맞춤 강도" });

    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect((toggle as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(/소품 그립이 현재 포즈보다 우선해요/)).not.toBeNull();
    expect(slider.getAttribute("min")).toBe("70");
    expect(slider.getAttribute("max")).toBe("130");
    expect((slider as HTMLInputElement).value).toBe("100");

    fireEvent.change(slider, { target: { value: "120" } });
    expect(onUpdate).toHaveBeenLastCalledWith(item.uid, {
      rig: expect.objectContaining({ gripFit: 1.2 }),
    });

    fireEvent.click(toggle);
    expect(onUpdate).toHaveBeenLastCalledWith(item.uid, {
      rig: expect.objectContaining({ autoFingerPose: false }),
    });
  });

  it("손가락 본이 불완전해도 이미 켜진 자동 그립은 끌 수 있다", () => {
    const { item, onUpdate } = renderPanel(DEFAULT_VRM_PROP_RIG_METRICS);
    const toggle = screen.getByRole("switch", { name: "손가락 자동 그립" });

    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect((toggle as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(/필요한 손가락 관절을 모두 찾지 못해/)).not.toBeNull();
    expect(screen.queryByText(/현재 손 포즈는 그대로 유지돼요/)).not.toBeNull();
    expect(
      (screen.getByRole("slider", { name: "손가락 맞춤 강도" }) as HTMLInputElement).disabled
    ).toBe(true);

    fireEvent.click(toggle);
    expect(onUpdate).toHaveBeenLastCalledWith(item.uid, {
      rig: expect.objectContaining({ autoFingerPose: false }),
    });
  });

  it("같은 손 접촉이 충돌해도 이미 켜진 자동 그립은 끌 수 있다", () => {
    const selected = createPropInstance("mug", "panel-conflict-mug")!;
    const competing = createPropInstance("sword", "panel-conflict-sword")!;
    const onUpdate = vi.fn();
    renderPanel(
      completeRightGripMetrics(),
      onUpdate,
      [selected, competing],
    );
    const toggle = screen.getByRole("switch", { name: "손가락 자동 그립" });

    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect((toggle as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(/같은 손에 자동 그립 소품이 둘 이상/)).not.toBeNull();

    fireEvent.click(toggle);
    expect(onUpdate).toHaveBeenLastCalledWith(selected.uid, {
      rig: expect.objectContaining({ autoFingerPose: false }),
    });
  });
});
