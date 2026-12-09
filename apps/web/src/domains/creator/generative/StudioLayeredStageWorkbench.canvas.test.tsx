// @vitest-environment jsdom
import { resetLayeredStagePersistence, restoreLayeredStagePersistenceLocks } from "../../../../../../tests/fixtures/layered-stage-persistence";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioLayeredStageWorkbench } from "./StudioLayeredStageWorkbench";

vi.mock("../studio-local-database-runtime", async () => ({
  acquireStudioLocalDatabase: (await import("../../../../../../tests/fixtures/layered-stage-persistence")).acquireLayeredStageTestDatabase,
  retryFailedStudioLocalDatabaseOpen: async () => false,
}));
vi.mock("../studio-asset-library-sqlite-opfs-repository", async () => ({
  acquireProductStudioAssetCasStore: (await import("../../../../../../tests/fixtures/layered-stage-persistence")).acquireLayeredStageTestAssets,
}));

const observed = vi.hoisted(() => ({ paint: vi.fn(), composite: vi.fn() }));
vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({ useAuthActorId: () => null }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./layered-stage-canvas-engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./layered-stage-canvas-engine")>();
  return {
    ...actual,
    createInitialWorkbenchState: () => actual.createInitialWorkbenchState(64, 64),
    paintStrokeOnLayer: (...args: Parameters<typeof actual.paintStrokeOnLayer>) => {
      observed.paint(...args);
      return actual.paintStrokeOnLayer(...args);
    },
  };
});
vi.mock("./layered-stage-storage-and-psd", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./layered-stage-storage-and-psd")>();
  return { ...actual, renderWorkbenchCompositeRgba: (...args: Parameters<typeof actual.renderWorkbenchCompositeRgba>) => {
    observed.composite(...args);
    return actual.renderWorkbenchCompositeRgba(...args);
  } };
});

const canvasMethods = ["getContext", "setPointerCapture", "hasPointerCapture", "releasePointerCapture"] as const;
const originalDescriptors = new Map(canvasMethods.map((name) => [name, Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, name)]));
const captures = new WeakMap<HTMLCanvasElement, Set<number>>();
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("ImageData", class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
  vi.stubGlobal("PointerEvent", class extends MouseEvent {
    readonly pointerId: number;
    readonly pointerType: string;
    readonly pressure: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
      this.pointerType = init.pointerType ?? "touch";
      this.pressure = init.pressure ?? 0.5;
    }
  });
  Object.defineProperties(HTMLCanvasElement.prototype, {
    getContext: { configurable: true, value: () => ({
      putImageData: vi.fn(), save: vi.fn(), restore: vi.fn(), setLineDash: vi.fn(), strokeRect: vi.fn(),
      clearRect: vi.fn(), scale: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
    }) },
    setPointerCapture: { configurable: true, value: function(this: HTMLCanvasElement, id: number) {
      const ids = captures.get(this) ?? new Set<number>(); ids.add(id); captures.set(this, ids);
    } },
    hasPointerCapture: { configurable: true, value: function(this: HTMLCanvasElement, id: number) { return captures.get(this)?.has(id) ?? false; } },
    releasePointerCapture: { configurable: true, value: function(this: HTMLCanvasElement, id: number) { captures.get(this)?.delete(id); } },
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const name of canvasMethods) {
    const descriptor = originalDescriptors.get(name);
    if (descriptor) Object.defineProperty(HTMLCanvasElement.prototype, name, descriptor);
    else Reflect.deleteProperty(HTMLCanvasElement.prototype, name);
  }
});
async function ready() {
  render(<StudioLayeredStageWorkbench />);
  await waitFor(() => expect(screen.getByRole("button", { name: "새 레이어" }).hasAttribute("disabled")).toBe(false));
  const canvas = screen.getByLabelText("4단계 웹툰 레이어 작화 캔버스") as HTMLCanvasElement;
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, width: 64, height: 64, right: 64, bottom: 64, toJSON: () => ({}),
  });
  return canvas;
}
const event = (pointerId: number, x: number, y = x) => ({
  pointerId, pointerType: "touch", button: 0, buttons: 1, clientX: x, clientY: y,
});

describe("레이어 캔버스 합성과 포인터 소유권", () => {
  it.each([false, true])("선택 영역 이동은 기존 원고와 비교 합성을 재실행하지 않는다 (compare=%s)", async (compare) => {
    const canvas = await ready();
    if (compare) fireEvent.click(screen.getByRole("button", { name: "전후 비교" }));
    const before = observed.composite.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "영역 지정" }));
    fireEvent.pointerDown(canvas, event(1, 3));
    fireEvent.pointerMove(canvas, event(1, 18));
    fireEvent.pointerMove(canvas, event(1, 30));
    fireEvent.pointerUp(canvas, event(1, 30));
    expect(observed.composite).toHaveBeenCalledTimes(before);
  });

  it("비교 분할 위치 변경은 캐시된 두 캔버스의 표시 범위만 바꾼다", async () => {
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "전후 비교" }));
    const before = observed.composite.mock.calls.length;
    fireEvent.change(screen.getByLabelText(/스케치 전후 비교 분할/u), { target: { value: "75" } });
    expect(observed.composite).toHaveBeenCalledTimes(before);
  });

  it("다른 포인터의 시작·이동·종료가 진행 중인 획을 대체하거나 확정하지 않는다", async () => {
    const canvas = await ready();
    fireEvent.pointerDown(canvas, event(1, 3));
    fireEvent.pointerDown(canvas, event(2, 45));
    fireEvent.pointerMove(canvas, event(2, 52));
    fireEvent.pointerUp(canvas, event(2, 52));
    expect(observed.paint).not.toHaveBeenCalled();
    fireEvent.pointerMove(canvas, event(1, 15));
    fireEvent.pointerUp(canvas, event(1, 20));
    expect(observed.paint).toHaveBeenCalledTimes(1);
  });

  it("다른 포인터의 취소는 원래 포인터의 획을 지우지 않는다", async () => {
    const canvas = await ready();
    fireEvent.pointerDown(canvas, event(1, 3));
    fireEvent.pointerCancel(canvas, event(2, 45));
    fireEvent.pointerUp(canvas, event(1, 20));
    expect(observed.paint).toHaveBeenCalledTimes(1);
  });

  it("획 도중 레이어와 도구를 바꿔도 시작한 레이어에 시작한 펜으로 그린다", async () => {
    const canvas = await ready();
    const layerId = "layer-sketch";
    fireEvent.pointerDown(canvas, event(1, 3));
    fireEvent.click(screen.getByRole("button", { name: "새 레이어" }));
    fireEvent.click(screen.getByRole("button", { name: "지우개" }));
    fireEvent.pointerUp(canvas, event(1, 20));
    expect(observed.paint).toHaveBeenCalledTimes(1);
    expect(observed.paint.mock.calls[0]?.[0].id).toBe(layerId);
    expect(observed.paint.mock.calls[0]?.[2].tool).toBe("ink-pen");
  });

  it("포인터 캡처를 잃으면 미완료 획을 확정하지 않는다", async () => {
    const canvas = await ready();
    fireEvent.pointerDown(canvas, event(1, 3));
    fireEvent.lostPointerCapture(canvas, event(1, 5));
    fireEvent.pointerUp(canvas, event(1, 20));
    expect(observed.paint).not.toHaveBeenCalled();
  });

  it.each([[1.75, 2.25], [2.25, 1.75]])("소수점 영역 드래그 %s→%s의 양쪽 끝 픽셀을 포함한다", async (start, end) => {
    const canvas = await ready();
    fireEvent.click(screen.getByRole("button", { name: "영역 지정" }));
    fireEvent.pointerDown(canvas, event(1, start));
    fireEvent.pointerMove(canvas, event(1, end));
    fireEvent.pointerUp(canvas, event(1, end));
    expect(screen.getByText(/2×2px/u)).toBeTruthy();
  });

  it("원래 포인터를 취소하면 다음 포인터가 새 획을 시작할 수 있다", async () => {
    const canvas = await ready();
    fireEvent.pointerDown(canvas, event(1, 3));
    fireEvent.pointerCancel(canvas, event(1, 5));
    fireEvent.pointerDown(canvas, event(2, 10));
    fireEvent.pointerUp(canvas, event(2, 20));
    expect(observed.paint).toHaveBeenCalledTimes(1);
  });
});

beforeEach(() => resetLayeredStagePersistence());
afterEach(() => restoreLayeredStagePersistenceLocks());
