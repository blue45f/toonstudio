// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { createElement, StrictMode, type ContextType, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioCutBackplateStageContext } from "../studio-cuttoon-editor/studio-cut-backplate-stage-port";
import { flattenCutBackplate } from "./backplate-cut-flatten";
import { useCharacterBackplate } from "./useCharacterBackplate";

vi.mock("../studio-cuttoon-editor/studio-cut-backplate-stage-port", async () => ({
  StudioCutBackplateStageContext: (await import("react")).createContext(null),
}));
vi.mock("../vrm/studio-vrm-linked-cut-frame", () => ({
  readEditableCutFrame: (scene: unknown) => scene ? { source: { render: { width: 20, height: 10 } } } : null,
}));
vi.mock("./backplate-cut-flatten", () => ({ flattenCutBackplate: vi.fn() }));

const image = () => new Blob(["fixture"], { type: "image/png" });
const host = { initialScene: undefined };
const linkedHost = { initialScene: {} as NonNullable<Parameters<typeof useCharacterBackplate>[0]["initialScene"]> };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function bitmap(width: number): ImageBitmap {
  return { width, height: 10, close: vi.fn() } as unknown as ImageBitmap;
}

function trackStream() {
  const video = Object.assign(new EventTarget(), { stop: vi.fn() });
  const tracks = [video];
  return {
    stream: { getTracks: () => tracks, getVideoTracks: () => tracks, getAudioTracks: () => [] } as unknown as MediaStream,
    video,
  };
}

const display = vi.fn<(constraints: DisplayMediaStreamOptions) => Promise<MediaStream>>();
const decode = vi.fn<(file: Blob) => Promise<ImageBitmap>>();
const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
const fakeCtx = { drawImage: vi.fn() } as unknown as CanvasRenderingContext2D;
const port = { targetElement: () => ({}) } as unknown as NonNullable<ContextType<typeof StudioCutBackplateStageContext>>;
const cutWrapper = ({ children }: { children: ReactNode }) =>
  createElement(StrictMode, null, createElement(StudioCutBackplateStageContext.Provider, { value: port }, children));

beforeEach(() => {
  vi.mocked(flattenCutBackplate).mockReset();
  display.mockReset();
  decode.mockReset();
  vi.stubGlobal("createImageBitmap", decode);
  const canvas2d: { getContext(id: "2d"): CanvasRenderingContext2D | null } = HTMLCanvasElement.prototype;
  vi.spyOn(canvas2d, "getContext").mockImplementation((id) => id === "2d" ? fakeCtx : null);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getDisplayMedia: display } });
});

afterEach(() => {
  cleanup();
  if (originalMediaDevices) Object.defineProperty(navigator, "mediaDevices", originalMediaDevices);
  else Reflect.deleteProperty(navigator, "mediaDevices");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Character Shaper backdrop source ordering", () => {
  it("keeps Clear after an older image succeeds or fails later", async () => {
    const loaded = deferred<ImageBitmap>();
    const failed = deferred<ImageBitmap>();
    decode.mockReturnValueOnce(loaded.promise).mockReturnValueOnce(failed.promise);
    const { result } = renderHook(() => useCharacterBackplate(host));
    let pending!: Promise<void>;
    act(() => { pending = result.current.loadImage(image(), "late"); });
    act(() => result.current.clear());
    await act(async () => { loaded.resolve(bitmap(40)); await pending; });
    expect(result.current.source).toBeNull();
    act(() => { pending = result.current.loadImage(image(), "bad"); });
    act(() => result.current.clear());
    await act(async () => { failed.reject(new Error("old decoding failure")); await pending; });
    expect(result.current.notice).toBeNull();
  });

  it("keeps the newest image when decodes finish in reverse order", async () => {
    const old = deferred<ImageBitmap>();
    const latest = deferred<ImageBitmap>();
    decode.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
    const { result } = renderHook(() => useCharacterBackplate(host));
    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = result.current.loadImage(image(), "A");
      second = result.current.loadImage(image(), "B");
    });
    await act(async () => { latest.resolve(bitmap(20)); await second; });
    await act(async () => { old.resolve(bitmap(10)); await first; });
    expect(result.current.source).toMatchObject({ kind: "image", name: "B", width: 20 });
  });

  it("stops a late picker stream without replacing the more recent file", async () => {
    const picker = deferred<MediaStream>();
    const file = deferred<ImageBitmap>();
    display.mockReturnValue(picker.promise);
    decode.mockReturnValue(file.promise);
    const { result } = renderHook(() => useCharacterBackplate(host));
    const { stream, video } = trackStream();
    let windowRequest!: Promise<void>;
    let fileRequest!: Promise<void>;
    act(() => { windowRequest = result.current.startWindow(); });
    act(() => { fileRequest = result.current.loadImage(image(), "selected"); });
    await act(async () => { picker.resolve(stream); await windowRequest; });
    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(result.current.source).toBeNull();
    await act(async () => { file.resolve(bitmap(20)); await fileRequest; });
    expect(result.current.source).toMatchObject({ kind: "image", name: "selected" });
  });

  it("keeps the newer window when an older file finishes and stops sharing on unmount", async () => {
    const file = deferred<ImageBitmap>();
    decode.mockReturnValue(file.promise);
    const { stream, video } = trackStream();
    display.mockResolvedValue(stream);
    const { result, unmount } = renderHook(() => useCharacterBackplate(host));
    let request!: Promise<void>;
    act(() => { request = result.current.loadImage(image(), "old"); });
    await act(async () => { await result.current.startWindow(); });
    await act(async () => { file.resolve(bitmap(20)); await request; });
    expect(result.current.source).toMatchObject({ kind: "window", stream });
    expect(video.stop).not.toHaveBeenCalled();
    unmount();
    expect(video.stop).toHaveBeenCalledTimes(1);
  });

  it("does not auto-load a late-hydrated cut after Clear", async () => {
    const { result, rerender } = renderHook((props) => useCharacterBackplate(props), { initialProps: host as Parameters<typeof useCharacterBackplate>[0], wrapper: cutWrapper });
    act(() => result.current.clear());
    rerender(linkedHost);
    await act(async () => { await Promise.resolve(); });
    expect(result.current.source).toBeNull();
    expect(flattenCutBackplate).not.toHaveBeenCalled();
  });

  it("still auto-loads the connected cut in StrictMode if there was no manual choice", async () => {
    vi.mocked(flattenCutBackplate).mockReturnValue({ ok: true, canvas: document.createElement("canvas"), width: 20, height: 10, elementId: "cut-fixture", characterExcluded: true });
    const { result } = renderHook(() => useCharacterBackplate(linkedHost), { wrapper: cutWrapper });
    await waitFor(() => expect(result.current.source).toMatchObject({ kind: "cut", width: 20 }));
    expect(flattenCutBackplate).toHaveBeenCalledTimes(1);
  });
});
