import { describe, expect, it } from "vitest";

import { quickActionDisabledReason, resolveStudioQuickActionGate } from "./studio-layer-quick-action-gate";

import type { El } from "../studio-element-model";

// 퀵 액션 사용 조건 계약: 실행 취소 한 번으로 되돌릴 수 없거나(마스터 편집), 바꿀 픽셀이 없거나(조정 레이어),
// 원본을 바꿀 수 없는(보호 원본) 경우를 실행 전에 막는다. 배경 제거는 마스크만 쓰므로 보호 원본에서도 쓸 수 있다.

function image(patch: Readonly<Record<string, unknown>> = {}): El {
  return {
    id: "layer-1",
    type: "image",
    src: "data:image/png;base64,AAAA",
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    ...patch,
  } as El;
}

describe("퀵 액션 사용 조건", () => {
  it("평범한 그림 레이어는 모두 쓸 수 있고 원본 주소로 읽는다", () => {
    const gate = resolveStudioQuickActionGate({ selected: image() });
    expect(gate).toMatchObject({ common: null, pixel: null, remove: null, readSrc: "data:image/png;base64,AAAA", existingMaskSrc: null });
    expect(quickActionDisabledReason(gate, "lighten")).toBeNull();
    expect(quickActionDisabledReason(gate, "remove_background")).toBeNull();
  });

  it("레이어가 없거나 그림이 아니면 공통으로 막는다", () => {
    expect(resolveStudioQuickActionGate({ selected: null }).common).toBe("no-layer");
    const text = { id: "t", type: "text" } as unknown as El;
    expect(resolveStudioQuickActionGate({ selected: text }).common).toBe("no-layer");
  });

  it("마스터 편집·숨김·잠금·조정 레이어·애니메이션은 순서대로 막는다", () => {
    expect(resolveStudioQuickActionGate({ selected: image({ hidden: true }), masterEditMode: true }).common).toBe("master-edit");
    expect(resolveStudioQuickActionGate({ selected: image({ hidden: true }) }).common).toBe("hidden");
    expect(resolveStudioQuickActionGate({ selected: image({ locked: true }) }).common).toBe("locked");
    expect(
      resolveStudioQuickActionGate({ selected: image({ adjustmentLayer: { kind: "levels" } }) }).common,
    ).toBe("adjustment-layer");
    expect(resolveStudioQuickActionGate({ selected: image({ isAnimatedGif: true }) }).common).toBe("animated");
    expect(
      resolveStudioQuickActionGate({ selected: image({ frames: [{}, {}] }) }).common,
    ).toBe("animated");
  });

  it("예약 원본은 읽기용 주소가 있어야 하고, 픽셀 동작은 막고 배경 제거(마스크)만 허용한다", () => {
    const reserved = image({ src: "studio-opfs-cas:sha256-abc" });
    expect(resolveStudioQuickActionGate({ selected: reserved }).common).toBe("unreadable");
    const gate = resolveStudioQuickActionGate({ selected: reserved, readableImageSrc: "blob:readable" });
    expect(gate).toMatchObject({ common: null, pixel: "protected-source", remove: null, readSrc: "blob:readable" });
    expect(quickActionDisabledReason(gate, "blur_background")).toBe("protected-source");
    expect(quickActionDisabledReason(gate, "remove_background")).toBeNull();
  });

  it("작업 자산 보호 이유가 있으면 픽셀 동작만 막는다", () => {
    const gate = resolveStudioQuickActionGate({ selected: image(), protectedSourceReason: "보호된 원본" });
    expect([gate.pixel, gate.remove]).toEqual(["protected-source", null]);
  });

  it("켜진 기존 마스크는 곱할 대상으로 넘기고, 꺼 둔 마스크가 있으면 배경 제거를 막는다", () => {
    const enabled = resolveStudioQuickActionGate({ selected: image({ maskSrc: "data:mask" }) });
    expect([enabled.remove, enabled.existingMaskSrc]).toEqual([null, "data:mask"]);
    const disabled = resolveStudioQuickActionGate({
      selected: image({ maskSrc: "data:mask", maskEnabled: false }),
    });
    expect([disabled.remove, disabled.existingMaskSrc, disabled.pixel]).toEqual(["mask-disabled", null, null]);
    const reservedMask = resolveStudioQuickActionGate({
      selected: image({ maskSrc: "studio-opfs-cas:mask" }),
    });
    expect(reservedMask.remove).toBe("unreadable");
  });
});
