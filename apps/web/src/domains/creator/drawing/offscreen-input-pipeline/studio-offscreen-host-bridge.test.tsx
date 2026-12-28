// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import StudioExtremeInputPipelineSection from "./StudioInputPipelineSection";
import {
  EXTREME_WORKER_DISPOSE_TIMEOUT_MS,
  StudioExtremeOffscreenHostBridge,
} from "./studio-offscreen-host-bridge";

import type { BrowserOffscreenBackendDiagnostics } from "./studio-browser-webgpu-offscreen-backend";
import type { ExtremeWorkerCommand } from "./studio-canvas.worker";

const gpu: BrowserOffscreenBackendDiagnostics = {
  backendKind: "webgpu", deviceId: "test-device", adapterVendor: "test", adapterArchitecture: "test",
  canvasFormat: "rgba16float", colorSpace: "srgb", uncapturedErrors: [],
  totalGpuComputeDispatches: 0, totalSwapchainPresents: 0,
};

class ControlledWorker {
  static instances: ControlledWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  readonly commands: ExtremeWorkerCommand[] = [];
  readonly postMessage = vi.fn((command: ExtremeWorkerCommand) => { this.commands.push(command); });
  readonly terminate = vi.fn();

  constructor() { ControlledWorker.instances.push(this); }

  reply(data: Record<string, unknown>): void {
    this.onmessage?.(new MessageEvent("message", { data }));
  }

  requestId(type: ExtremeWorkerCommand["type"]): number {
    const command = this.commands.findLast((candidate) => candidate.type === type);
    if (!command || !("requestId" in command)) throw new Error(`요청 없음: ${type}`);
    return command.requestId;
  }

  ready(): void {
    this.reply({ type: "ready", requestId: this.requestId("init"), gpu, opfsBackendKind: "memory-extent", sharedZeroCopy: true });
  }

  static latest(): ControlledWorker {
    const worker = ControlledWorker.instances.at(-1);
    if (!worker) throw new Error("워커가 생성되지 않았습니다.");
    return worker;
  }
}

const transferDescriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "transferControlToOffscreen");
const bridges: StudioExtremeOffscreenHostBridge[] = [];
const requestFrame = vi.fn<(callback: FrameRequestCallback) => number>(() => 7);
const cancelFrame = vi.fn();

function createBridge(canvas = document.createElement("canvas")) {
  canvas.width = 16;
  canvas.height = 16;
  const bridge = new StudioExtremeOffscreenHostBridge({ canvas });
  bridges.push(bridge);
  return { bridge, worker: ControlledWorker.latest(), canvas };
}

beforeEach(() => {
  vi.useFakeTimers();
  ControlledWorker.instances = [];
  bridges.length = 0;
  requestFrame.mockClear();
  cancelFrame.mockClear();
  vi.stubGlobal("Worker", ControlledWorker);
  vi.stubGlobal("requestAnimationFrame", requestFrame);
  vi.stubGlobal("cancelAnimationFrame", cancelFrame);
  vi.stubGlobal("navigator", { userAgent: "test-browser", webdriver: false });
  Object.defineProperty(HTMLCanvasElement.prototype, "transferControlToOffscreen", {
    configurable: true,
    value: () => ({ width: 16, height: 16 }),
  });
});

afterEach(async () => {
  cleanup();
  const disposing = Promise.all(bridges.map((bridge) => bridge.dispose()));
  await vi.runAllTimersAsync();
  await disposing;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (transferDescriptor) Object.defineProperty(HTMLCanvasElement.prototype, "transferControlToOffscreen", transferDescriptor);
  else Reflect.deleteProperty(HTMLCanvasElement.prototype, "transferControlToOffscreen");
});

describe("오프스크린 워커 종료 수명주기", () => {
  it("무응답 워커를 1초 뒤 종료하며 확인하지 못한 GPU 자원 수는 null로 반환한다", async () => {
    const { bridge, worker } = createBridge();
    worker.ready();
    await bridge.waitReady();
    const settled = vi.fn();
    const disposing = bridge.dispose();
    void disposing.then(settled);

    expect(EXTREME_WORKER_DISPOSE_TIMEOUT_MS).toBe(1_000);
    expect(worker.requestId("dispose")).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(999);
    expect(worker.terminate).not.toHaveBeenCalled();
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(disposing).resolves.toBeNull();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    expect(worker.onmessage).toBeNull();
    expect(worker.onerror).toBeNull();
    expect(worker.onmessageerror).toBeNull();
  });

  it.each([0, 3])("정상 종료 응답의 GPU 자원 수 %i를 유지하고 타이머를 취소한다", async (count) => {
    const { bridge, worker } = createBridge();
    worker.ready();
    const disposing = bridge.dispose();
    worker.reply({ type: "disposed", requestId: worker.requestId("dispose"), activeGpuResourceCount: count });
    await expect(disposing).resolves.toBe(count);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, -1, Number.NaN])("잘못된 GPU 자원 수 %s를 누수 0건으로 처리하지 않는다", async (count) => {
    const { bridge, worker } = createBridge();
    const disposing = bridge.dispose();
    worker.reply({ type: "disposed", requestId: worker.requestId("dispose"), activeGpuResourceCount: count });
    await expect(disposing).resolves.toBeNull();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it("중복 종료 호출은 진행 중과 완료 후 모두 같은 Promise를 반환한다", async () => {
    const { bridge, worker } = createBridge();
    const first = bridge.dispose();
    const second = bridge.dispose();
    expect(second).toBe(first);
    expect(worker.commands.filter((command) => command.type === "dispose")).toHaveLength(1);
    worker.reply({ type: "disposed", requestId: worker.requestId("dispose"), activeGpuResourceCount: 2 });
    await expect(first).resolves.toBe(2);
    await expect(second).resolves.toBe(2);
    expect(bridge.dispose()).toBe(first);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it("종료 시작 시 초기화와 기존 RPC를 거부하고 늦은 응답은 무시한다", async () => {
    const { bridge, worker } = createBridge();
    const readyRejected = expect(bridge.waitReady()).rejects.toThrow("offscreen-worker-disposed");
    const clearRejected = expect(bridge.clearCanvas()).rejects.toThrow("offscreen-worker-disposed");
    const drillRejected = expect(bridge.runDeviceLossDrill()).rejects.toThrow("offscreen-worker-disposed");
    const disposing = bridge.dispose();
    await Promise.all([readyRejected, clearRejected, drillRejected]);
    worker.ready();
    worker.reply({ type: "rpc-result", requestId: worker.requestId("clear-canvas"), payload: true });
    await vi.advanceTimersByTimeAsync(EXTREME_WORKER_DISPOSE_TIMEOUT_MS);
    await expect(disposing).resolves.toBeNull();
    await expect(bridge.waitReady()).rejects.toThrow("offscreen-worker-disposed");
  });

  it("종료 중·종료 후 새 RPC와 도구 변경을 워커로 전송하지 않는다", async () => {
    const { bridge, worker } = createBridge();
    const disposing = bridge.dispose();
    const sent = worker.postMessage.mock.calls.length;
    for (const completed of [false, true]) {
      if (completed) {
        await vi.advanceTimersByTimeAsync(EXTREME_WORKER_DISPOSE_TIMEOUT_MS);
        await disposing;
      }
      await expect(bridge.setViewport({ x: 0, y: 0, width: 16, height: 16 })).rejects.toThrow("offscreen-worker-disposed");
      await expect(bridge.setTargetRefreshHz(120)).rejects.toThrow("offscreen-worker-disposed");
      await expect(bridge.clearCanvas()).rejects.toThrow("offscreen-worker-disposed");
      await expect(bridge.queryDiagnostics()).rejects.toThrow("offscreen-worker-disposed");
      await expect(bridge.runDeviceLossDrill()).rejects.toThrow("offscreen-worker-disposed");
      bridge.setActiveToolParams(2, 1, 0xff00ffff);
      expect(worker.postMessage).toHaveBeenCalledTimes(sent);
    }
  });

  it.each(["rpc-error", "error", "messageerror", "postMessage"])("종료 중 %s에도 즉시 종료하고 타이머를 남기지 않는다", async (failure) => {
    const { bridge, worker } = createBridge();
    if (failure === "postMessage") worker.postMessage.mockImplementationOnce(() => { throw new Error("send-failed"); });
    const disposing = bridge.dispose();
    if (failure === "rpc-error") worker.reply({ type: "rpc-error", requestId: worker.requestId("dispose"), error: "checkpoint-failed" });
    if (failure === "error") worker.onerror?.(new ErrorEvent("error", { message: "gpu-crashed" }));
    if (failure === "messageerror") worker.onmessageerror?.(new MessageEvent("messageerror"));
    await expect(disposing).resolves.toBeNull();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["error", "messageerror"])("초기화 중 %s는 대기 중인 요청을 실패시키고 자동으로 종료한다", async (failure) => {
    const { bridge, worker } = createBridge();
    const readyRejected = expect(bridge.waitReady()).rejects.toThrow(failure === "error" ? "gpu-crashed" : "offscreen-worker-message-error");
    if (failure === "error") worker.onerror?.(new ErrorEvent("error", { message: "gpu-crashed" }));
    else worker.onmessageerror?.(new MessageEvent("messageerror"));
    await readyRejected;
    await expect(bridge.dispose()).resolves.toBeNull();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(worker.commands.filter((command) => command.type === "dispose")).toHaveLength(0);
    expect(cancelFrame).toHaveBeenCalledWith(7);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("입력 리스너·포인터 캡처·RAF를 종료 시작에 해제한다", async () => {
    const { bridge, worker, canvas } = createBridge();
    const removeListener = vi.spyOn(canvas, "removeEventListener");
    const releasePointer = vi.fn();
    Object.defineProperties(canvas, {
      setPointerCapture: { value: vi.fn() },
      hasPointerCapture: { value: (pointerId: number) => pointerId === 42 },
      releasePointerCapture: { value: releasePointer },
    });
    const down = new MouseEvent("pointerdown", { button: 0, clientX: 4, clientY: 5 });
    Object.defineProperties(down, { pointerId: { value: 42 }, pointerType: { value: "pen" }, pressure: { value: 0.5 } });
    canvas.dispatchEvent(down);
    const queuedFrame = requestFrame.mock.calls[0]?.[0];
    const disposing = bridge.dispose();
    expect(removeListener.mock.calls.map(([type]) => type)).toEqual(["pointerdown", "pointermove", "pointerup", "pointercancel"]);
    expect(releasePointer).toHaveBeenCalledWith(42);
    expect(cancelFrame).toHaveBeenCalledWith(7);
    queuedFrame?.(0);
    expect(requestFrame).toHaveBeenCalledTimes(1);
    const sent = worker.postMessage.mock.calls.length;
    canvas.dispatchEvent(down);
    expect(worker.postMessage).toHaveBeenCalledTimes(sent);
    await vi.advanceTimersByTimeAsync(EXTREME_WORKER_DISPOSE_TIMEOUT_MS);
    await disposing;
  });

  it.each(["hasPointerCapture", "releasePointerCapture"])("%s 예외가 발생해도 워커 종료 제한 시간을 지킨다", async (failingMethod) => {
    const { bridge, worker, canvas } = createBridge();
    Object.defineProperties(canvas, {
      setPointerCapture: { value: vi.fn() },
      hasPointerCapture: { configurable: true, value: () => true },
      releasePointerCapture: { configurable: true, value: vi.fn() },
    });
    Object.defineProperty(canvas, failingMethod, {
      value: () => { throw new DOMException("이미 제거된 포인터", "NotFoundError"); },
    });
    const down = new MouseEvent("pointerdown", { button: 0 });
    Object.defineProperty(down, "pointerId", { value: 42 });
    canvas.dispatchEvent(down);
    const disposing = bridge.dispose();
    expect(bridge.dispose()).toBe(disposing);
    await vi.advanceTimersByTimeAsync(EXTREME_WORKER_DISPOSE_TIMEOUT_MS);
    await expect(disposing).resolves.toBeNull();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it("송신에 실패한 RPC의 늦은 응답으로 프레임을 그리지 않고 종료 시 프레임 참조를 해제한다", async () => {
    vi.stubGlobal("navigator", { userAgent: "HeadlessChrome", webdriver: true });
    const canvas = document.createElement("canvas");
    const putImageData = vi.fn();
    Object.defineProperty(canvas, "getContext", {
      value: () => ({ createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }), putImageData }),
    });
    const { bridge, worker } = createBridge(canvas);
    const init = worker.commands.find((command) => command.type === "init");
    if (!init?.sharedPresentBuffer) throw new Error("공유 프레임 버퍼가 필요합니다.");
    worker.ready();
    await bridge.waitReady();
    const sequence = new Int32Array(init.sharedPresentBuffer, 0, 1);
    Atomics.store(sequence, 0, 1);
    let failedRequestId = 0;
    worker.postMessage.mockImplementationOnce((command) => {
      if ("requestId" in command) failedRequestId = command.requestId;
      throw new Error("send-failed");
    });
    await expect(bridge.clearCanvas()).rejects.toThrow("send-failed");
    worker.reply({ type: "rpc-result", requestId: failedRequestId, payload: true });
    expect(putImageData).not.toHaveBeenCalled();

    const diagnostics = bridge.queryDiagnostics().catch((error: unknown) => error);
    const lateMessage = worker.onmessage;
    const disposing = bridge.dispose();
    await diagnostics;
    lateMessage?.(new MessageEvent("message", { data: { type: "rpc-result", requestId: worker.requestId("query-diagnostics"), payload: {} } }));
    expect(putImageData).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(EXTREME_WORKER_DISPOSE_TIMEOUT_MS);
    await disposing;
    for (const reference of ["host2dCtx", "host2dImageData", "sharedPresentSeq", "sharedPresentBytes"]) {
      expect(Reflect.get(bridge, reference)).toBeNull();
    }
  });

  it("새 획 시작·종료마다 DOMRect 캐시를 갱신하고 이동 중에는 스크롤·리사이즈 때만 다시 측정한다", () => {
    vi.stubGlobal("SharedArrayBuffer", undefined);
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 200;
    let rectTop = 20;
    let rectReads = 0;
    Object.defineProperty(canvas, "getBoundingClientRect", {
      value: () => {
        rectReads += 1;
        return { left: 10, top: rectTop, width: 200, height: 200 };
      },
    });
    const bridge = new StudioExtremeOffscreenHostBridge({ canvas });
    bridges.push(bridge);
    const worker = ControlledWorker.latest();

    const dispatchPointer = (type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel", clientX: number, clientY: number) => {
      const event = new MouseEvent(type, { button: 0, clientX, clientY });
      Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: "pen" }, pressure: { value: 0.6 } });
      canvas.dispatchEvent(event);
    };
    const lastPointer = () => {
      const command = worker.commands.findLast((item) => item.type === "fallback-pointer");
      if (!command || command.type !== "fallback-pointer") throw new Error("포인터 명령이 없습니다.");
      return command;
    };
    const lastSample = () => lastPointer().sample;

    // 첫 획: move 동안 캐시된 DOMRect를 재사용한다.
    dispatchPointer("pointerdown", 30, 40);
    expect(lastSample()).toMatchObject({ offsetX: 20, offsetY: 20 });
    dispatchPointer("pointermove", 32, 45);
    expect(lastSample()).toMatchObject({ offsetX: 22, offsetY: 25 });
    expect(rectReads).toBe(1);

    // 크기나 스크롤 변화 없이 위치만 바뀌어도 마지막 좌표를 새 위치로 변환한다.
    rectTop = 40;
    dispatchPointer("pointerup", 32, 70);
    expect(lastPointer()).toMatchObject({ phase: "up", sample: { offsetX: 22, offsetY: 30 } });
    expect(rectReads).toBe(2);

    // 캔버스 크기·스크롤·window resize 변화 없이 위치만 80px 내려가도 다음 획 시작 좌표가 정확해야 한다.
    rectTop = 120;
    dispatchPointer("pointerdown", 30, 140);
    expect(lastSample()).toMatchObject({ offsetX: 20, offsetY: 20 });
    expect(rectReads).toBe(3);
    dispatchPointer("pointermove", 34, 145);
    expect(lastSample()).toMatchObject({ offsetX: 24, offsetY: 25 });
    expect(rectReads).toBe(3);

    // 획 도중 스크롤이 발생하면 캐시가 무효화되어 다음 이동에서 새 위치를 반영한다.
    rectTop = 160;
    window.dispatchEvent(new Event("scroll"));
    dispatchPointer("pointermove", 34, 185);
    expect(lastSample()).toMatchObject({ offsetX: 24, offsetY: 25 });
    expect(rectReads).toBe(4);

    // 획 도중 캔버스 해상도가 바뀌면 스케일 비율도 갱신한다.
    canvas.width = 400;
    dispatchPointer("pointermove", 30, 185);
    expect(lastSample()).toMatchObject({ offsetX: 40, offsetY: 25 });
    expect(rectReads).toBe(5);

    // 취소 직전의 위치 변화도 크기 변경이나 스크롤 없이 정확히 반영한다.
    rectTop = 200;
    dispatchPointer("pointercancel", 30, 225);
    expect(lastPointer()).toMatchObject({ phase: "cancel", sample: { offsetX: 40, offsetY: 25 } });
    expect(rectReads).toBe(6);
  });
});

describe("진단 패널의 워커 취소 처리", () => {
  it.each(["120Hz", "캔버스 비우기"])("%s 요청 직후 화면을 닫아도 거부된 요청을 처리한다", async (label) => {
    const { unmount } = render(<StudioExtremeInputPipelineSection />);
    const worker = ControlledWorker.latest();
    await act(async () => { worker.ready(); });
    fireEvent.click(screen.getByRole("button", { name: label }));
    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(EXTREME_WORKER_DISPOSE_TIMEOUT_MS); });
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ["120Hz", "set-refresh-hz"],
    ["캔버스 비우기", "clear-canvas"],
  ] as const)("%s 요청 실패를 기존 오류 안내에 표시한다", async (label, command) => {
    render(<StudioExtremeInputPipelineSection />);
    const worker = ControlledWorker.latest();
    await act(async () => { worker.ready(); });
    fireEvent.click(screen.getByRole("button", { name: label }));
    await act(async () => {
      worker.reply({ type: "rpc-error", requestId: worker.requestId(command), error: "gpu-command-failed" });
    });
    expect(screen.getByRole("alert").textContent).toContain("gpu-command-failed");
  });

  it("초기화 실패 시 재시도를 기다리는 동안에도 워커를 정리한다", async () => {
    render(<StudioExtremeInputPipelineSection />);
    const worker = ControlledWorker.latest();
    await act(async () => {
      worker.reply({ type: "rpc-error", requestId: worker.requestId("init"), error: "gpu-init-failed" });
    });
    expect(screen.getByRole("alert").textContent).toContain("gpu-init-failed");
    expect(worker.requestId("dispose")).toBeGreaterThan(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(EXTREME_WORKER_DISPOSE_TIMEOUT_MS); });
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it("GPU 복구 시험 중 재시도해도 이전 취소 결과가 새 패널에 표시되지 않는다", async () => {
    render(<StudioExtremeInputPipelineSection />);
    const previousWorker = ControlledWorker.latest();
    await act(async () => { previousWorker.ready(); });
    fireEvent.click(screen.getByRole("button", { name: "GPU 복구 자가 검증" }));
    fireEvent.click(screen.getByRole("button", { name: "120Hz" }));
    await act(async () => {
      previousWorker.reply({ type: "rpc-error", requestId: previousWorker.requestId("set-refresh-hz"), error: "gpu-command-failed" });
    });
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    const currentWorker = ControlledWorker.latest();
    expect(currentWorker).not.toBe(previousWorker);
    await act(async () => { currentWorker.ready(); });
    expect(screen.queryByText("offscreen-worker-disposed")).toBeNull();
    expect(screen.getByRole("button", { name: "GPU 복구 자가 검증" }).hasAttribute("disabled")).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(EXTREME_WORKER_DISPOSE_TIMEOUT_MS); });
    expect(previousWorker.terminate).toHaveBeenCalledTimes(1);
    expect(currentWorker.terminate).not.toHaveBeenCalled();
  });

  it("되돌리기·다시 실행(Cmd+Z/Cmd+Shift+Z), 20,000px 스크롤 오프셋 및 HLC 피어 합류 액션을 워커 RPC와 직결한다", async () => {
    render(<StudioExtremeInputPipelineSection />);
    const worker = ControlledWorker.latest();
    await act(async () => { worker.ready(); });

    fireEvent.click(screen.getByRole("button", { name: "중단 4,096px" }));
    const vpCmd = worker.commands.findLast((c) => c.type === "set-viewport");
    expect(vpCmd && "viewport" in vpCmd ? vpCmd.viewport.y : -1).toBe(4_096);
    await act(async () => {
      worker.reply({ type: "ack", requestId: worker.requestId("set-viewport") });
    });

    const section = document.querySelector("section[data-studio-extreme-input-pipeline-section='true']")!;
    fireEvent.keyDown(section, { key: "z", metaKey: true });
    await act(async () => {
      worker.reply({
        type: "history-result",
        requestId: worker.requestId("undo"),
        payload: { applied: true, activeCanvasBranchId: 2, dirtyTilesMarked: 1, undoDepth: 0, redoDepth: 1 },
      });
    });
    expect(screen.getByText(/CoW 되돌리기 완료/)).toBeTruthy();

    fireEvent.keyDown(section, { key: "Z", metaKey: true, shiftKey: true });
    await act(async () => {
      worker.reply({
        type: "history-result",
        requestId: worker.requestId("redo"),
        payload: { applied: true, activeCanvasBranchId: 3, dirtyTilesMarked: 1, undoDepth: 1, redoDepth: 0 },
      });
    });
    expect(screen.getByText(/CoW 다시 실행 완료/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "HLC 피어 합류" }));
    const peerCmd = worker.commands.findLast((c) => c.type === "simulate-peer-stroke");
    expect(peerCmd && "y" in peerCmd ? peerCmd.y : -1).toBe(4_160);
    await act(async () => {
      worker.reply({
        type: "peer-merge-result",
        requestId: worker.requestId("simulate-peer-stroke"),
        payload: {
          strokeId: "peer-busan-1", pointsApplied: 24, remoteStrokesApplied: 1,
          mergedHlc: { wallMs: 1000, logical: 1, nodeId: "worker" },
          undoDepthPreserved: 1, redoDepthPreserved: 0, wireBytes: 98,
        },
      });
    });
    expect(screen.getByText(/98B 평면형 코덱/)).toBeTruthy();
  });
});
