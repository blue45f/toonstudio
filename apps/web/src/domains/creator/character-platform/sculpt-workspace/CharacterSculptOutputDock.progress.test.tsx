// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CharacterShaperOutputDock } from "./CharacterSculptOutputDock";

import type { ExportCharacterSemanticPsdInput } from "./character-sculpt-semantic-psd";
import type { CharacterTurnaroundExportInput } from "./character-sculpt-turnaround-export";
import type { CharacterShaperBinding, CharacterShaperOutputDockProps } from "./character-sculpt-ui-contract";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

const exportPsd = vi.hoisted(() => vi.fn());
const exportTurnaround = vi.hoisted(() => vi.fn());
vi.mock("./character-sculpt-semantic-psd", () => ({
  exportCharacterSemanticPsd: exportPsd,
  boundCharacterSemanticCaptureSize: (width: number, height: number) => ({ width, height }),
}));
vi.mock("../../vrm/studio-vrm-raster-capture", () => ({
  captureStudioVrmRgbaCooperatively: vi.fn(),
  encodeStudioVrmCapturePngBlob: vi.fn(),
}));
vi.mock("../../vrm/studio-vrm-poser-helpers", () => ({
  roundExportSize: () => ({ width: 512, height: 640 }),
}));
vi.mock("./character-sculpt-turnaround-export", () => ({
  exportCharacterTurnaround: exportTurnaround,
}));

function fixture(previewEntryId: string | null = null) {
  const operation = { current: null as string | null };
  const releaseHelpers = vi.fn();
  const host = {
    captureOperationRef: operation,
    acquireVrmCaptureOperation: vi.fn((kind: string) => {
      if (operation.current !== null) return false;
      operation.current = kind;
      return true;
    }),
    releaseVrmCaptureOperation: vi.fn(() => { operation.current = null; }),
    setIsCapturing: vi.fn(),
    texturePaintMutationBlockedRef: { current: false },
    wardrobeMutationBlockedRef: { current: false },
    status: "ready", vrm: { scene: {} }, activeModelId: "sample", isCapturing: false,
    libraryEntries: [{ id: "sample", name: "샘플 캐릭터" }],
    transparentBackground: true, setTransparentBackground: vi.fn(),
    insertBackgroundColor: "#ffffff", setInsertBackgroundColor: vi.fn(),
    handleInsert: vi.fn(), acquireVrmCaptureHelperLease: vi.fn(() => releaseHelpers),
    texturePaintDisabledReason: "",
    captureRef: { current: { gl: { domElement: document.createElement("canvas") }, scene: {}, camera: {} } },
  } as unknown as StudioVrmPoserHost;
  const binding = { busyReason: null, previewEntryId } as unknown as CharacterShaperBinding;
  const element = (h: CharacterShaperOutputDockProps["h"] = host, compact = false, collapsedSettings = false) =>
    <CharacterShaperOutputDock h={h} binding={binding} drawer={null}
      onOpenDrawer={vi.fn()} paintActive={false} onTogglePaint={vi.fn()} compact={compact} collapsedSettings={collapsedSettings} />;
  return { host, operation, releaseHelpers, element };
}

function deferredExport() {
  let input: ExportCharacterSemanticPsdInput | undefined;
  let resolve!: (value: unknown) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<unknown>((accept, fail) => { resolve = accept; reject = fail; });
  exportPsd.mockImplementationOnce((value: ExportCharacterSemanticPsdInput) => { input = value; return promise; });
  return { promise, resolve, reject, getInput: () => {
    if (!input) throw new Error("export has not started");
    return input;
  } };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:psd") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function start() {
  const state = fixture();
  const deferred = deferredExport();
  const view = render(state.element());
  fireEvent.click(screen.getByRole("button", { name: "PSD 내보내기" }));
  await waitFor(() => expect(exportPsd).toHaveBeenCalledTimes(1));
  return { ...state, ...deferred, view, input: deferred.getInput() };
}

async function rejectCancelled(state: Awaited<ReturnType<typeof start>>) {
  await act(async () => {
    state.reject(new DOMException("cancelled", "AbortError"));
    await state.promise.catch(() => undefined);
  });
}

describe("CharacterShaperOutputDock cooperative progress", () => {
  it.each([false, true])("헤어 가이드의 자체 안내만 남기고 적용 전까지 출력은 잠근다 (모바일 %s)", compact => {
    const groom = fixture("groom-preview/salon/strand");
    const view = render(groom.element(groom.host, compact));
    expect(screen.queryByText(/후보 미리보기 중/u)).toBeNull();
    expect(screen.getByRole("button", { name: "캔버스에 추가" })).toHaveProperty("disabled", true);
    if (compact) fireEvent.click(screen.getByRole("button", { name: "내보내기 더 보기" }));
    expect(screen.getByRole("button", { name: "PSD 내보내기" })).toHaveProperty("disabled", true);
    if (compact) fireEvent.click(screen.getByRole("button", { name: "패널 닫기" }));
    const preset = fixture("hair:bob");
    view.rerender(preset.element(preset.host, compact));
    expect(screen.getByText(/후보 미리보기 중/u)).toBeTruthy();
    const applied = fixture();
    view.rerender(applied.element(applied.host, compact));
    expect(screen.getByRole("button", { name: "캔버스에 추가" })).toHaveProperty("disabled", false);
  });

  it.each([
    [true, false, "내보내기 더 보기"],
    [false, true, "출력 설정"],
  ] as const)("설정화가 시작되면 출력 설정을 접고 취소를 가리지 않는다 (%s, %s)", async (compact, collapsedSettings, label) => {
    const state = fixture();
    exportTurnaround.mockImplementationOnce(({ signal }: CharacterTurnaroundExportInput) =>
      new Promise((_, reject) => signal.addEventListener(
        "abort", () => reject(new DOMException("cancelled", "AbortError")), { once: true },
      )),
    );
    render(state.element(state.host, compact, collapsedSettings));
    const toggle = screen.getByRole("button", { name: label });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "8방향 설정화" }));
    expect(screen.queryByRole("group", { name: /^내보내기$/u })).toBeNull();
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(toggle);
    expect(screen.queryByRole("group", { name: /^내보내기$/u })).toBeNull();
    await waitFor(() => expect(exportTurnaround).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "내보내기 취소" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("내보내기를 취소했어요."));
    expect(toggle.getAttribute("aria-disabled")).toBeNull();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    expect(screen.getByRole("group", { name: /^내보내기$/u })).toBeTruthy();
  });

  it("설정화 캡처를 받을 수 없으면 설정을 그대로 둔다", () => {
    const state = fixture();
    state.operation.current = "other";
    render(state.element(state.host, true));
    fireEvent.click(screen.getByRole("button", { name: "내보내기 더 보기" }));
    fireEvent.click(screen.getByRole("button", { name: "4방향 설정화" }));

    expect(screen.getByRole("group", { name: /^내보내기$/u })).toBeTruthy();
    expect(exportTurnaround).not.toHaveBeenCalled();
  });

  it("renders per-pass progress without resizing the viewport and transitions to encoding", async () => {
    const state = await start();
    act(() => state.input.onProgress?.({ pass: "flat", phase: "render", completed: 1, total: 4 }));
    expect(screen.getByRole("status").textContent).toContain("PSD 밑색 렌더링 중 · 25%");
    expect(screen.getByRole("status").parentElement?.className).toContain("absolute");
    act(() => state.input.onProgress?.({ pass: "line-outer", phase: "derive", completed: 12, total: 16 }));
    expect(screen.getByRole("status").textContent).toContain("PSD 외곽선 계산 중 · 75%");
    act(() => state.input.onProgress?.({ pass: "line-ink", phase: "render", completed: 1, total: 2 }));
    expect(screen.getByRole("status").textContent).toContain("PSD 3D 펜선 렌더링 중 · 50%");
    act(() => state.input.onProgress?.({ pass: "mask-eyes", phase: "render", completed: 2, total: 2 }));
    expect(screen.getByRole("status").textContent).toContain("눈 마스크 렌더링 중 · 100%");
    act(() => state.input.onCaptured?.());
    expect(screen.getByRole("status").textContent).toContain("PSD 파일 만드는 중");
    expect(state.releaseHelpers).toHaveBeenCalledTimes(1);
    await act(async () => {
      state.resolve({ blob: new Blob(["psd"]), receipt: { layerNames: ["밑색"], skipped: [] } });
      await state.promise;
    });
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("PSD 레이어 1개 저장"));
    expect(state.operation.current).toBeNull();
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
  });

  it("ignores late progress and prevents downloads after explicit cancellation", async () => {
    const state = await start();
    act(() => state.input.onProgress?.({ pass: "flat", phase: "render", completed: 1, total: 4 }));
    const before = screen.getByRole("status").textContent;
    fireEvent.click(screen.getByRole("button", { name: "내보내기 취소" }));
    expect(state.input.signal?.aborted).toBe(true);
    act(() => state.input.onProgress?.({ pass: "line-inner", phase: "derive", completed: 1, total: 1 }));
    expect(screen.getByRole("status").textContent).toBe(before);
    await rejectCancelled(state);
    expect(screen.getByRole("status").textContent).toContain("내보내기를 취소했어요.");
    expect(state.operation.current).toBeNull();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });

  it("aborts when the model changes and does not display stale progress", async () => {
    const state = await start();
    const nextHost = { ...state.host, activeModelId: "another" };
    state.view.rerender(state.element(nextHost));
    expect(state.input.signal?.aborted).toBe(true);
    const before = screen.getByRole("status").textContent;
    act(() => state.input.onProgress?.({ pass: "mask-face", phase: "render", completed: 1, total: 1 }));
    expect(screen.getByRole("status").textContent).toBe(before);
    await rejectCancelled(state);
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });

  it("releases capture authority after unmount without publishing late progress or a file", async () => {
    const state = await start();
    state.view.unmount();
    expect(state.input.signal?.aborted).toBe(true);
    act(() => state.input.onProgress?.({ pass: "flat", phase: "render", completed: 1, total: 1 }));
    await rejectCancelled(state);
    expect(screen.queryByRole("status")).toBeNull();
    expect(state.operation.current).toBeNull();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });
});

it("장면에서 연 원본에 후보를 미리 보는 동안 저장할 수 없는 이유를 알린다", () => {
  const { element, host } = fixture("face-shape:soft-volume");
  render(element({ ...host, returningToStage: true }, false));
  const save = screen.getByRole("button", { name: "저장하고 장면으로 돌아가기" });
  expect(save).toHaveProperty("disabled", true);
  expect(save.title).toContain("미리보기");
  expect(save.getAttribute("aria-describedby")).toBe(screen.getByText(/후보 미리보기 중/u).id);
  fireEvent.click(save);
  expect(host.handleInsert).not.toHaveBeenCalled();
});

it.each([true, false])("원본 편집에서는 새 삽입 대신 장면 복귀로 저장한다 (좁은 도크 %s)", compact => {
  const { element, host } = fixture();
  const returning = { ...host, returningToStage: true };
  render(element(returning, compact));
  expect(screen.queryByRole("button", { name: "캔버스에 추가" })).toBeNull();
  expect(screen.queryByRole("button", { name: "3D 배경에 배치" })).toBeNull();
  const save = screen.getByRole("button", { name: "저장하고 장면으로 돌아가기" });
  if (compact) {
    expect(save.textContent).toBe("저장");
    expect(save.classList.contains("hover:text-on-accent")).toBe(true);
    expect(save.classList.contains("hover:text-fg")).toBe(false);
  }
  fireEvent.click(save);
  expect(host.handleInsert).toHaveBeenCalledTimes(1);
});
