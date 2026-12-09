// @vitest-environment jsdom
import { useLayoutEffect, useRef } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GeneratedVideoTimelinePreview, type GeneratedVideoTimelinePreviewProps } from "./GeneratedVideoTimelinePreview";
import { defaultGeneratedVideoEdit, type EditableGeneratedClip } from "./generated-video-edit";
import { createGeneratedVideoCompositionRenderer } from "./generated-video-composition";

// jsdom은 미디어를 해독하지 않는다. 시간표는 실제 구현을 쓰고 프레임 합성·Audio 디코딩만 제어한다.
// 실제 픽셀·PCM 출력은 브라우저 하네스가 검증하며 이 파일은 React commit 경계의 버튼 상태를 검증한다.
vi.mock("./generated-video-composition", async (importOriginal) => ({
  ...await importOriginal<typeof import("./generated-video-composition")>(),
  createGeneratedVideoCompositionRenderer: vi.fn(),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => {
  const translate = (ko: string) => ko;
  return { useBilingual: () => translate };
});

const audioElements: HTMLAudioElement[] = [];
const playedAudioElements: HTMLMediaElement[] = [];

beforeEach(() => {
  audioElements.length = 0; playedAudioElements.length = 0;
  vi.mocked(createGeneratedVideoCompositionRenderer).mockReset().mockImplementation(() => ({
    render: async (timeSec) => ({ timeSec, layers: [], clipCaption: "", timedCaption: "" }),
    dispose: vi.fn(),
  }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(function (this: HTMLMediaElement) {
    if (this instanceof HTMLAudioElement && this.hasAttribute("src") && !audioElements.includes(this)) audioElements.push(this);
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    playedAudioElements.push(this); return Promise.resolve();
  });
  let nextUrl = 0;
  vi.stubGlobal("URL", class extends URL {
    static override createObjectURL = vi.fn(() => `blob:timeline-audio-${++nextUrl}`);
    static override revokeObjectURL = vi.fn<(url: string) => void>();
  });
  vi.stubGlobal("requestAnimationFrame", vi.fn((_callback: FrameRequestCallback) => 1));
  vi.stubGlobal("cancelAnimationFrame", vi.fn((_handle: number) => undefined));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function sourceClip(): EditableGeneratedClip {
  return {
    id: "original", name: "원본.webm", caption: "", blob: new Blob(["mock-decoder-video"], { type: "video/webm" }),
    source: { durationSec: 4, width: 320, height: 180, mimeType: "video/webm" }, edit: defaultGeneratedVideoEdit(4),
  };
}
function mixedAudio(label: string): Blob { return new Blob([label], { type: "audio/wav" }); }
function audioAt(index: number): HTMLAudioElement {
  const audio = audioElements[index]; if (!audio) throw new Error("대기 중인 Audio fixture가 필요해요."); return audio;
}
async function finishMetadata(audio: HTMLAudioElement, durationSec: number): Promise<void> {
  Object.defineProperty(audio, "duration", { configurable: true, value: durationSec });
  await act(async () => { audio.dispatchEvent(new Event("loadedmetadata")); });
}
interface ControlState { readonly playDisabled: boolean; readonly startDisabled: boolean; readonly scrubberDisabled: boolean }
function controlsIn(node: HTMLElement): ControlState {
  const queries = within(node);
  return {
    playDisabled: queries.getByRole("button", { name: "재생" }).hasAttribute("disabled"),
    startDisabled: queries.getByRole("button", { name: "처음으로" }).hasAttribute("disabled"),
    scrubberDisabled: queries.getByRole("slider", { name: "재생 위치" }).hasAttribute("disabled"),
  };
}
function controls(): ControlState { return controlsIn(screen.getByTestId("generated-video-timeline-preview")); }
const DISABLED: ControlState = { playDisabled: true, startDisabled: true, scrubberDisabled: true };
const ENABLED: ControlState = { playDisabled: false, startDisabled: false, scrubberDisabled: false };

function LayoutObservedPreview({ observations, ...props }: GeneratedVideoTimelinePreviewProps & { readonly observations: ControlState[] }) {
  const host = useRef<HTMLDivElement>(null);
  // 새 props가 DOM에 커밋된 직후, 자식의 passive cleanup/setup 이전 상태를 읽는다.
  // effect가 지난 뒤의 render() 반환값만 검사하면 직전 ready 상태가 노출되는 경합을 놓친다.
  useLayoutEffect(() => {
    const node = host.current; if (!node) throw new Error("미리보기 관찰 DOM이 필요해요.");
    observations.push(controlsIn(node));
  }, [props.clips, props.audio, props.captions, props.outputSettings, observations]);
  return <div ref={host}><GeneratedVideoTimelinePreview {...props} /></div>;
}

describe("합성 미리보기의 새 입력 commit 경계", () => {
  it("속도와 혼합 오디오가 바뀐 layout 단계부터 재생을 잠그고 새 metadata 뒤에만 연다", async () => {
    const clip = sourceClip(); const observations: ControlState[] = [];
    const view = render(<LayoutObservedPreview clips={[clip]} audio={mixedAudio("원래 4초 혼합")} observations={observations} />);
    expect(controls()).toEqual(DISABLED);
    const previousAudio = audioAt(0); await finishMetadata(previousAudio, 4);
    await waitFor(() => expect(controls()).toEqual(ENABLED));

    observations.length = 0;
    const faster = { ...clip, edit: { ...clip.edit, speed: 2 } };
    view.rerender(<LayoutObservedPreview clips={[faster]} audio={mixedAudio("2배속의 새 2초 혼합")} observations={observations} />);
    expect(observations).toEqual([DISABLED]);
    const currentAudio = audioAt(1);
    expect(controls()).toEqual(DISABLED);
    fireEvent.click(screen.getByRole("button", { name: "재생" })); expect(playedAudioElements).toEqual([]);
    await act(async () => { await Promise.resolve(); });
    expect(controls()).toEqual(DISABLED);

    await finishMetadata(currentAudio, 2);
    await waitFor(() => expect(controls()).toEqual(ENABLED));
    expect(screen.getByLabelText("재생 시간").textContent).toBe("0.000 / 2.000s");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "재생" })); });
    expect(playedAudioElements).toEqual([currentAudio]);
  });

  it("영상 배열이 같아도 오디오 교체를 즉시 잠그고 이전 Audio의 늦은 metadata로 열지 않는다", async () => {
    const clips = [sourceClip()]; const observations: ControlState[] = [];
    const view = render(<LayoutObservedPreview clips={clips} audio={mixedAudio("첫 혼합")} observations={observations} />);
    await finishMetadata(audioAt(0), 4); await waitFor(() => expect(controls()).toEqual(ENABLED));

    observations.length = 0;
    view.rerender(<LayoutObservedPreview clips={clips} audio={mixedAudio("이미 대체된 두 번째 혼합")} observations={observations} />);
    expect(observations).toEqual([DISABLED]); const obsoleteAudio = audioAt(1);
    observations.length = 0;
    view.rerender(<LayoutObservedPreview clips={clips} audio={mixedAudio("현재 세 번째 혼합")} observations={observations} />);
    expect(observations).toEqual([DISABLED]); const currentAudio = audioAt(2);

    await finishMetadata(obsoleteAudio, 4);
    expect(controls()).toEqual(DISABLED); expect(playedAudioElements).toEqual([]);
    await finishMetadata(currentAudio, 4); await waitFor(() => expect(controls()).toEqual(ENABLED));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "재생" })); });
    expect(playedAudioElements).toEqual([currentAudio]);
  });

  it("해상도·비율만 바뀌어도 layout 단계부터 잠그고 새 크기의 첫 프레임 뒤에만 재생한다", async () => {
    const clips = [sourceClip()]; const observations: ControlState[] = [];
    const view = render(<LayoutObservedPreview clips={clips} outputSettings={{ mode: "preset", aspectRatio: "16:9", resolution: "720p" }} observations={observations} />);
    await waitFor(() => expect(controls()).toEqual(ENABLED));
    const previous = vi.mocked(createGeneratedVideoCompositionRenderer).mock.results[0]?.value;
    const frame = Promise.withResolvers<Awaited<ReturnType<ReturnType<typeof createGeneratedVideoCompositionRenderer>["render"]>>>();
    vi.mocked(createGeneratedVideoCompositionRenderer).mockImplementationOnce(() => ({ render: () => frame.promise, dispose: vi.fn() }));
    observations.length = 0;
    view.rerender(<LayoutObservedPreview clips={clips} outputSettings={{ mode: "preset", aspectRatio: "9:16", resolution: "1080p" }} observations={observations} />);
    expect(observations).toEqual([DISABLED]); expect(controls()).toEqual(DISABLED);
    expect(previous?.dispose).toHaveBeenCalledOnce();
    const canvas = screen.getByRole("img", { name: "현재 편집의 실제 합성 영상" });
    expect(canvas.getAttribute("width")).toBe("1080"); expect(canvas.getAttribute("height")).toBe("1920");
    expect(vi.mocked(createGeneratedVideoCompositionRenderer).mock.calls.at(-1)?.[1].outputSettings).toEqual({ mode: "preset", aspectRatio: "9:16", resolution: "1080p" });
    await act(async () => { frame.resolve({ timeSec: 0, layers: [], clipCaption: "", timedCaption: "" }); });
    await waitFor(() => expect(controls()).toEqual(ENABLED));
  });

});
