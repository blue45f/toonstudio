// @vitest-environment jsdom
import { createElement } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultGeneratedVideoEdit, type EditableGeneratedClip, type GeneratedVideoEdit } from "./generated-video-edit";
import {
  createGeneratedVideoComposition, createGeneratedVideoCompositionRenderer,
  generatedVideoCompositionGain, generatedVideoCompositionLayersAt,
} from "./generated-video-composition";
import { GeneratedVideoTimeline } from "./GeneratedVideoTimeline";
import { GeneratedVideoTimelinePreview } from "./GeneratedVideoTimelinePreview";

const media = vi.hoisted(() => ({ open: vi.fn(), seek: vi.fn() }));
vi.mock("./generated-video-media", () => ({
  openGeneratedVideo: media.open, seekGeneratedVideoFrame: media.seek,
  assertGeneratedVideoActive: (signal?: AbortSignal) => { if (signal?.aborted) throw new DOMException("Aborted", "AbortError"); },
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => {
  const translate = (ko: string) => ko;
  return { useBilingual: () => translate, translateBilingualPair: (_scope: string, ko: string) => ko };
});

function clip(id = "a", duration = 4, edit: Partial<GeneratedVideoEdit> = {}): EditableGeneratedClip {
  return { id, name: id, caption: id, blob: new Blob([id]), source: { durationSec: 12, width: 320, height: 180, mimeType: "video/webm" }, edit: { ...defaultGeneratedVideoEdit(duration), ...edit } };
}
function contextStub() {
  const draws: { source: CanvasImageSource; alpha: number; mode: string }[] = [];
  const context = {
    globalAlpha: 1, globalCompositeOperation: "source-over", fillStyle: "", font: "", textBaseline: "top",
    clearRect: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(), save: vi.fn(), restore: vi.fn(), scale: vi.fn(), isContextLost: vi.fn(() => false),
    measureText: (text: string) => ({ width: text.length * 10 }),
    drawImage: vi.fn((source: CanvasImageSource) => { draws.push({ source, alpha: context.globalAlpha, mode: context.globalCompositeOperation }); }),
  };
  return { context, draws };
}
const originalContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext");
let canvases: { canvas: HTMLCanvasElement; stub: ReturnType<typeof contextStub> }[] = [];
let sources: { video: HTMLVideoElement; dispose: ReturnType<typeof vi.fn> }[] = [];
beforeEach(() => {
  canvases = []; sources = []; media.open.mockReset(); media.seek.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: function (this: HTMLCanvasElement) {
    let record = canvases.find((entry) => entry.canvas === this);
    if (!record) { record = { canvas: this, stub: contextStub() }; canvases.push(record); }
    return record.stub.context;
  } });
  media.open.mockImplementation(async () => {
    const video = document.createElement("video");
    Object.defineProperties(video, { videoWidth: { value: 320 }, videoHeight: { value: 180 }, duration: { value: 12 } });
    const dispose = vi.fn(); sources.push({ video, dispose });
    return { video, dispose, source: { durationSec: 12, width: 320, height: 180, mimeType: "video/webm" } };
  });
  vi.stubGlobal("PointerEvent", class extends MouseEvent {
    readonly pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 1; }
  });
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals();
  if (originalContext) Object.defineProperty(HTMLCanvasElement.prototype, "getContext", originalContext);
});

describe("공유 영상 합성 시간표", () => {
  it("기존 컷·24fps 올림을 보존하고 전환 구간만 겹쳐 배치한다", () => {
    const old = createGeneratedVideoComposition([clip("a", 1.01), clip("b", 1)]);
    expect(old.durationSec).toBeCloseTo(2.01); expect(old.frameCount).toBe(49); expect(old.outputDurationSec).toBeCloseTo(2.041667);
    const plan = createGeneratedVideoComposition([clip("a", 2), clip("b", 2, { transitionIn: "crossfade", transitionSec: 1 })]);
    expect(plan.segments.map((part) => [part.startSec, part.endSec, part.transitionInSec, part.transitionOutSec])).toEqual([[0, 2, 0, 1], [1, 3, 1, 0]]);
    expect(plan.durationSec).toBe(3); expect(plan.frameCount).toBe(72); expect(plan.outputDurationSec).toBe(3);
  });

  it("겹친 두 구간의 source time·linear gain과 전체 자막 시간을 같은 기준으로 반환한다", () => {
    const plan = createGeneratedVideoComposition([clip("a", 4, { startSec: 2, endSec: 6, speed: 2 }), clip("b", 4, { reverse: true, transitionIn: "crossfade", transitionSec: 1 })]);
    const layers = generatedVideoCompositionLayersAt(plan, 1.5);
    expect(layers).toHaveLength(2);
    expect(layers.map((layer) => layer.weight)).toEqual([0.5, 0.5]);
    expect(layers[0]?.sourceSec).toBe(5); expect(layers[1]?.sourceSec).toBeCloseTo(3.4999);
    expect(layers[0]?.gain).toBe(0.5); expect(layers[1]?.gain).toBe(0.5);
    expect(generatedVideoCompositionLayersAt(plan, 2).map((layer) => layer.segment.clip.id)).toEqual(["b"]);
    expect(() => generatedVideoCompositionLayersAt(plan, Number.NaN)).toThrow("정상 숫자");
  });

  it("최대 길이 전환이 이어져도 동시에 세 구간을 합성하지 않고 PCM 범위 밖은 무음이다", () => {
    const plan = createGeneratedVideoComposition([clip("a", 2), clip("b", 2, { transitionIn: "crossfade", transitionSec: 1 }), clip("c", 2, { transitionIn: "crossfade", transitionSec: 1 })]);
    expect(plan.durationSec).toBe(4);
    for (let i = 0; i <= 96; i += 1) {
      const layers = generatedVideoCompositionLayersAt(plan, i / 24);
      expect(layers.length).toBeLessThanOrEqual(2); expect(layers.reduce((sum, entry) => sum + entry.weight, 0)).toBeCloseTo(1);
    }
    const middle = plan.segments[1]; if (!middle) throw new Error("중간 구간 없음");
    expect(generatedVideoCompositionGain(middle, 0)).toBe(0); expect(generatedVideoCompositionGain(middle, 4)).toBe(0);
    expect(generatedVideoCompositionGain(middle, 1.5)).toBe(0.5);
  });

  it("시간표는 편집 값 스냅샷이고 Blob 원본은 복제하거나 바꾸지 않는다", () => {
    const source = clip("a"); const plan = createGeneratedVideoComposition([source]);
    expect(plan.segments[0]?.clip.blob).toBe(source.blob);
    expect(plan.segments[0]?.clip.edit).not.toBe(source.edit);
    expect(plan.segments[0]?.clip.source).not.toBe(source.source);
    expect(generatedVideoCompositionLayersAt(plan, 10)[0]?.sourceSec).toBeLessThan(4);
  });
});

describe("공유 실제 프레임 합성", () => {
  it("두 원본을 실제 seek한 후 가중합 한 프레임과 전체 시각 자막을 반영한다", async () => {
    const plan = createGeneratedVideoComposition([clip("a", 2), clip("b", 2, { transitionIn: "crossfade", transitionSec: 1 })]);
    const target = document.createElement("canvas");
    const renderer = createGeneratedVideoCompositionRenderer(target, plan, { captions: [{ id: "cue", startSec: 1.25, endSec: 1.75, text: "전체 시각" }] });
    const frame = await renderer.render(1.5);
    expect(media.open).toHaveBeenCalledTimes(2); expect(media.seek.mock.calls.map((call) => call[1])).toEqual([1.5, 0.5]);
    expect(frame.clipCaption).toBe("b"); expect(frame.timedCaption).toBe("전체 시각");
    expect(canvases[1]?.stub.draws.map((draw) => [draw.alpha, draw.mode])).toEqual([[0.5, "lighter"], [0.5, "lighter"]]);
    expect(canvases[0]?.stub.draws).toHaveLength(1); expect(canvases[0]?.stub.draws[0]?.mode).toBe("copy");
    await renderer.render(2.5); expect(sources[0]?.dispose).toHaveBeenCalledTimes(1);
    renderer.dispose(); renderer.dispose(); expect(sources[1]?.dispose).toHaveBeenCalledTimes(1);
    await expect(renderer.render(0)).rejects.toMatchObject({ name: "AbortError" });
  });

  it("취소된 seek는 미완성 캔버스를 반영하지 않고 다음 seek가 최신 프레임을 그린다", async () => {
    let complete: () => void = () => undefined;
    media.seek.mockImplementationOnce(() => new Promise<void>((resolve) => { complete = resolve; }));
    const target = document.createElement("canvas"); const renderer = createGeneratedVideoCompositionRenderer(target, createGeneratedVideoComposition([clip()]));
    const controller = new AbortController(); const first = renderer.render(1, controller.signal);
    await waitFor(() => expect(media.seek).toHaveBeenCalledTimes(1)); controller.abort(); complete();
    await expect(first).rejects.toMatchObject({ name: "AbortError" }); expect(canvases[0]?.stub.draws).toHaveLength(0);
    const next = await renderer.render(2); expect(next.timeSec).toBe(2); expect(canvases[0]?.stub.draws).toHaveLength(1); renderer.dispose();
  });

  it("겹침으로 짧아진 실제 출력 범위 밖 자막을 성공으로 자르지 않는다", () => {
    const plan = createGeneratedVideoComposition([clip("a", 2), clip("b", 2, { transitionIn: "crossfade", transitionSec: 1 })]);
    expect(() => createGeneratedVideoCompositionRenderer(document.createElement("canvas"), plan, { captions: [{ id: "outside", startSec: 2, endSec: 3.1, text: "범위 밖" }] })).toThrow("영상 안");
  });
});

describe("타임라인 실제 조작", () => {
  function layout() {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, this.getAttribute("data-timeline-row") === "b" ? 250 : 0, 600, this.hasAttribute("data-timeline-row") ? 200 : 44);
    });
  }

  it("키보드로 실제 원본 경계와 순서를 바꾸고 첫 구간은 전환 입력을 노출하지 않는다", () => {
    const clips = [clip("a"), clip("b")]; const onChange = vi.fn();
    render(createElement(GeneratedVideoTimeline, { clips, onChange, onSeek: vi.fn() }));
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    fireEvent.keyDown(screen.getByRole("button", { name: "a: 시작 트림 손잡이" }), { key: "ArrowRight", shiftKey: true });
    expect(onChange.mock.calls[0]?.[0][0].edit.startSec).toBeCloseTo(10 / 24);
    fireEvent.keyDown(screen.getByRole("button", { name: "b: 순서 이동 손잡이" }), { key: "ArrowUp" });
    expect(onChange.mock.calls[1]?.[0].map((item: EditableGeneratedClip) => item.id)).toEqual(["b", "a"]);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "crossfade" } });
    expect(onChange.mock.calls[2]?.[0][1].edit).toMatchObject({ transitionIn: "crossfade", transitionSec: 0.4 });
  });

  it("포인터 트림은 놓을 때 한 번 적용하고 pointercancel은 이전 편집을 유지한다", () => {
    layout(); const clips = [clip("a"), clip("b")]; const onChange = vi.fn();
    render(createElement(GeneratedVideoTimeline, { clips, onChange }));
    const handle = screen.getByRole("button", { name: "a: 시작 트림 손잡이" });
    fireEvent.pointerDown(handle, { pointerId: 7, button: 0, clientX: 100 }); fireEvent.pointerMove(handle, { pointerId: 7, clientX: 160 });
    expect(onChange).not.toHaveBeenCalled(); fireEvent.pointerCancel(handle, { pointerId: 7 }); expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerDown(handle, { pointerId: 8, button: 0, clientX: 100 }); fireEvent.pointerMove(handle, { pointerId: 8, clientX: 160 }); fireEvent.pointerUp(handle, { pointerId: 8, clientX: 160 });
    expect(onChange).toHaveBeenCalledTimes(1); expect(onChange.mock.calls[0]?.[0][0].edit.startSec).toBeCloseTo(0.8);
    expect(clips[0]?.edit.startSec).toBe(0);
  });

  it("포인터 재배치를 적용하고 드래그 중 다른 입력으로 바뀐 배열은 덮지 않는다", () => {
    layout(); const clips = [clip("a"), clip("b")]; const onChange = vi.fn();
    const view = render(createElement(GeneratedVideoTimeline, { clips, onChange }));
    const handle = screen.getByRole("button", { name: "a: 순서 이동 손잡이" });
    fireEvent.pointerDown(handle, { pointerId: 3, button: 0, clientY: 100 }); fireEvent.pointerMove(handle, { pointerId: 3, clientY: 350 }); fireEvent.pointerUp(handle, { pointerId: 3, clientY: 350 });
    expect(onChange.mock.calls[0]?.[0].map((item: EditableGeneratedClip) => item.id)).toEqual(["b", "a"]);
    onChange.mockClear(); fireEvent.pointerDown(handle, { pointerId: 4, button: 0, clientY: 100 }); fireEvent.pointerMove(handle, { pointerId: 4, clientY: 350 });
    view.rerender(createElement(GeneratedVideoTimeline, { clips: clips.map((item) => ({ ...item, caption: "최신 내용" })), onChange }));
    fireEvent.pointerUp(handle, { pointerId: 4, clientY: 350 }); expect(onChange).not.toHaveBeenCalled();
  });
});

describe("실제 합성 미리보기 수명", () => {
  it("실제 renderer로 초기 프레임·스크럽을 읽고 unmount에서 디코더를 닫는다", async () => {
    const onTimeChange = vi.fn(); const view = render(createElement(GeneratedVideoTimelinePreview, { clips: [clip()], onTimeChange }));
    await waitFor(() => expect(screen.getByRole("button", { name: "재생" }).hasAttribute("disabled")).toBe(false));
    fireEvent.change(screen.getByTestId("generated-video-preview-scrubber"), { target: { value: "1.5" } });
    await waitFor(() => expect(onTimeChange).toHaveBeenLastCalledWith(1.5));
    expect(media.seek.mock.calls.at(-1)?.[1]).toBe(1.5); view.unmount(); expect(sources[0]?.dispose).toHaveBeenCalledTimes(1);
  });

  it("입력 변경 전의 느린 프레임은 새 구간의 화면·재생 위치를 덮지 않는다", async () => {
    const first = clip("a"); const view = render(createElement(GeneratedVideoTimelinePreview, { clips: [first] }));
    await waitFor(() => expect(screen.getByRole("button", { name: "재생" }).hasAttribute("disabled")).toBe(false));
    let complete: () => void = () => undefined;
    media.seek.mockImplementationOnce(() => new Promise<void>((resolve) => { complete = resolve; }));
    fireEvent.change(screen.getByTestId("generated-video-preview-scrubber"), { target: { value: "1.5" } });
    await waitFor(() => expect(media.seek.mock.calls.at(-1)?.[1]).toBe(1.5));
    view.rerender(createElement(GeneratedVideoTimelinePreview, { clips: [clip("b", 4, { startSec: 3, endSec: 5 })] }));
    await waitFor(() => expect(screen.getByText("b", { exact: true })).toBeTruthy());
    await act(async () => { complete(); });
    expect(screen.getByText("b", { exact: true })).toBeTruthy(); expect(screen.getByLabelText("재생 시간").textContent).toBe("0.000 / 2.000s");
    expect(sources[0]?.dispose).toHaveBeenCalledTimes(1);
  });
});


describe("선택한 출력 크기의 공통 실제 합성 경로", () => {
  it.each([
    { mode: "preset", aspectRatio: "16:9", resolution: "720p", width: 1280, height: 720 },
    { mode: "preset", aspectRatio: "9:16", resolution: "720p", width: 720, height: 1280 },
    { mode: "preset", aspectRatio: "1:1", resolution: "720p", width: 720, height: 720 },
    { mode: "preset", aspectRatio: "16:9", resolution: "1080p", width: 1920, height: 1080 },
    { mode: "preset", aspectRatio: "9:16", resolution: "1080p", width: 1080, height: 1920 },
    { mode: "preset", aspectRatio: "1:1", resolution: "1080p", width: 1080, height: 1080 },
  ] as const)("$width×$height의 미리보기·export 합성기는 같은 여백과 자막 배율을 쓴다", async ({ width, height, ...outputSettings }) => {
    const target = document.createElement("canvas");
    const renderer = createGeneratedVideoCompositionRenderer(target, createGeneratedVideoComposition([clip()], outputSettings));
    await renderer.render(0.5);
    expect([target.width, target.height]).toEqual([width, height]);
    expect(canvases.map(({ canvas }) => [canvas.width, canvas.height])).toEqual([[width, height], [width, height], [width, height]]);
    const source = sources[0]; const buffer = canvases[1]; const layer = canvases[2];
    if (!source || !buffer || !layer) throw new Error("합성 Canvas fixture 누락");
    const scale = Math.min(width / 320, height / 180);
    expect(layer.stub.context.drawImage).toHaveBeenLastCalledWith(source.video, (width - 320 * scale) / 2, (height - 180 * scale) / 2, 320 * scale, 180 * scale);
    expect(buffer.stub.context.scale).toHaveBeenCalledWith(Math.min(width, height) / 480, Math.min(width, height) / 480);
    renderer.dispose(); expect(canvases.every(({ canvas }) => canvas.width === 0 && canvas.height === 0)).toBe(true);
  });

  it("실제 Canvas 컨텍스트 유실을 빈 프레임 성공으로 바꾸지 않는다", async () => {
    const target = document.createElement("canvas"); const renderer = createGeneratedVideoCompositionRenderer(target, createGeneratedVideoComposition([clip()]));
    const buffer = canvases[1]; if (!buffer) throw new Error("합성 버퍼 누락");
    buffer.stub.context.isContextLost.mockReturnValue(true);
    await expect(renderer.render(0)).rejects.toThrow("Canvas 메모리");
    expect(media.open).not.toHaveBeenCalled(); renderer.dispose();
  });
});
