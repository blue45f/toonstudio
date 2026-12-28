// @vitest-environment jsdom

import { poserTestHost } from "./studio-vrm-poser-host.test-fixture";
import type { VRM } from "@pixiv/three-vrm";
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { pendingStudioVrmGripSettlement } from "./studio-vrm-grip-settlement";
import { acquireStudioVrmPropAsset } from "./studio-vrm-prop-asset-runtime";
import { useStudioVrmIdleGripClearance } from "./use-studio-vrm-idle-grip-clearance";
import { createPropInstance, type PropInstance } from "./studio-vrm-props";
import { useStudioVrmPoserBroadcast } from "./useStudioVrmPoserBroadcast";
import { useStudioVrmPoserState } from "./useStudioVrmPoserState";

const invalidate = vi.hoisted(() => vi.fn());
vi.mock("@react-three/fiber", async (importOriginal) => ({
  ...await importOriginal<typeof import("@react-three/fiber")>(),
  useThree: () => invalidate,
  useFrame: vi.fn(),
}));
// GLB가 아직 준비되지 않은 구간만 재현한다. 로더와 3D 렌더링은 별도 통합 검증이 담당한다.
vi.mock("./studio-vrm-idle-grip-body-clearance", () => ({
  idleGripClearanceItems: (items: readonly PropInstance[]) => items,
}));
vi.mock("./studio-vrm-prop-asset-runtime", () => ({
  acquireStudioVrmPropAsset: vi.fn(() => new Promise(() => {})),
}));

it("같은 리그에서 책과 머그를 장착하고 캡처 상태를 갱신해도 진행 중인 파지의 리그 측정값을 보존한다", () => {
  const props = { open: false, onClose: vi.fn(), onInsert: vi.fn() };
  const { result, unmount } = renderHook(() => useStudioVrmPoserState(props));
  const book = createPropInstance("book", "left-book");
  const mug = createPropInstance("mug", "right-mug");
  if (!book || !mug) throw new Error("책과 머그를 장착하지 못했습니다.");
  expect(book?.bone).toBe("leftHand");
  expect(mug?.bone).toBe("rightHand");

  act(() => { result.current.setVrmPropItems([book]); });
  const before = result.current.effectivePropRigMetrics;
  act(() => { result.current.setVrmPropItems([book, mug]); });
  expect(result.current.effectivePropRigMetrics).toBe(before);
  act(() => { result.current.setIsCapturing(true); });
  expect(result.current.effectivePropRigMetrics).toBe(before);

  act(() => { result.current.setBodyScale({ height: 1.2, width: 1 }); });
  expect(result.current.effectivePropRigMetrics).not.toBe(before);
  expect(result.current.effectivePropRigMetrics.avatarHeight).toBeCloseTo(before.avatarHeight * 1.2);
  unmount();
});

it("소품 준비 중 캡처 상태 갱신은 같은 요청을 유지하고 사용자의 체형 수정은 이전 요청을 취소한다", async () => {
  // 자산 로딩이 보류되어 본을 읽기 전이다. 이 모델은 대기 요청의 키로만 쓰인다.
  const model = {} as VRM;
  const props = { open: false, onClose: vi.fn(), onInsert: vi.fn() };
  const { result, unmount } = renderHook(() => {
    const host = useStudioVrmPoserState(props);
    useStudioVrmIdleGripClearance(model, host.vrmPropItems, host.effectivePropRigMetrics,
      host.lockedPoseBones, host.activePoseId, host.proportionRigRevision, false);
    return host;
  });
  const book = createPropInstance("book", "left-book");
  const mug = createPropInstance("mug", "right-mug");
  if (!book || !mug) throw new Error("책과 머그를 장착하지 못했습니다.");
  act(() => {
    result.current.setActivePoseId("ni_weight_left");
    result.current.setVrmPropItems([book]);
  });
  act(() => { result.current.setVrmPropItems([book, mug]); });
  const capture = pendingStudioVrmGripSettlement(model);
  if (!capture) throw new Error("소품을 장착하면 캡처가 파지를 기다려야 합니다.");
  const lastLoad = () => vi.mocked(acquireStudioVrmPropAsset).mock.calls.at(-1)?.[2]?.signal;
  const initial = lastLoad();
  const cancelled = vi.fn();
  const observed = capture.catch(cancelled);
  await act(async () => { result.current.setError("캡처 상태 갱신"); });
  expect(cancelled).not.toHaveBeenCalled();
  expect(initial?.aborted).toBe(false);
  await act(async () => { result.current.setBodyScale({ height: 1.2, width: 1 }); });
  await observed;
  expect(cancelled).toHaveBeenCalledWith(expect.objectContaining({ name: "AbortError" }));
  expect(initial?.aborted).toBe(true);
  const resized = lastLoad();
  expect(resized?.aborted).toBe(false);
  unmount();
  expect(resized?.aborted).toBe(true);
});

it("캡처 상태 변경에도 양손 소품의 그립 입력을 유지하고 실제 손가락 편집은 반영한다", () => {
  const props = { open: false, onClose: vi.fn(), onInsert: vi.fn() };
  const { result, unmount } = renderHook(() => {
    const host = useStudioVrmPoserState(props);
    return useStudioVrmPoserBroadcast(poserTestHost(host));
  });
  const book = createPropInstance("book", "left-book");
  const mug = createPropInstance("mug", "right-mug");
  if (!book || !mug) throw new Error("책과 머그를 장착하지 못했습니다.");
  act(() => { result.current.setVrmPropItems([book, mug]); });
  const equipped = result.current.effectiveFingerEdits;
  act(() => { result.current.setIsCapturing(true); });
  expect(result.current.effectiveFingerEdits).toBe(equipped);
  act(() => { result.current.setIsCapturing(false); });
  expect(result.current.effectiveFingerEdits).toBe(equipped);
  act(() => { result.current.setVrmPropItems([]); });
  expect(result.current.effectiveFingerEdits).not.toBe(equipped);
  const fingers = { rightIndexProximal: [0, 0, 0.65] as const };
  act(() => { result.current.setFingerEdits(fingers); });
  expect(result.current.effectiveFingerEdits).toEqual(fingers);
  unmount();
});
