// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createStudioAiComicDirectorSession } from "../ai/studio-ai-comic-director-session";
import { appendScenarioImageCandidate, approveScenarioImageCandidate,
  scenarioImageInputFingerprint, scenarioImageReferenceSignature } from "../ai/studio-scenario-candidate-workflow";
import type { WebCodecsVideoExportDeps } from "../export/studio-webcodecs-video-export";
import { layoutScenarioPanels } from "../workspace/scenario-layout";
import { drawComicPanel } from "./comic-chapter-render";
import { exportComicChapterVideo } from "./comic-chapter-video";

vi.mock("./comic-chapter-render", () => ({ drawComicPanel: vi.fn() }));
const drawn = vi.mocked(drawComicPanel);

function episode() {
  const scenes = layoutScenarioPanels([], 800, 1000, ["첫째", "둘째", "셋째"].map((line, i) => ({
    imagePrompt: line, dialogue: "주인공: " + line,
    sourceScript: { version: 1 as const, page: i < 2 ? 1 : 2, panel: i + 1, text: line },
  }))).panels.map((scene, i) => {
    const id = "art-" + i;
    return approveScenarioImageCandidate(appendScenarioImageCandidate(scene, {
      id, imageDataUrl: "data:image/png;base64,aQ==",
      inputFingerprint: scenarioImageInputFingerprint(scene, scenarioImageReferenceSignature([])),
    }), id);
  });
  return createStudioAiComicDirectorSession({ id: "video", title: "별/3화", scenes });
}

const close = vi.fn();
const times: number[] = [];
class Frame {
  constructor(readonly surface: HTMLCanvasElement, readonly init: VideoFrameInit) {}
  close() { close(); }
}
class Encoder {
  static async isConfigSupported() { return { supported: true }; }
  readonly encodeQueueSize = 0;
  state = "unconfigured";
  constructor(readonly handlers: Parameters<WebCodecsVideoExportDeps["createEncoder"]>[0]) {}
  configure() { this.state = "configured"; }
  encode(frame: Frame, options: { keyFrame: boolean }) {
    const timestamp = frame.init.timestamp;
    if (timestamp === undefined) throw Error("시각 누락");
    times.push(timestamp);
    this.handlers.output({ timestamp, duration: null, type: options.keyFrame ? "key" : "delta", byteLength: 3,
      copyTo: target => { if (target instanceof Uint8Array) target.fill(8); } });
  }
  async flush() {}
  close() { this.state = "closed"; }
}
beforeEach(() => {
  vi.stubGlobal("VideoFrame", Frame);
  vi.stubGlobal("VideoEncoder", Encoder);
  vi.spyOn(document, "createElement").mockImplementation(() => Object.assign(document.createElementNS("http://www.w3.org/1999/xhtml", "canvas"), {
    getContext: () => ({ fillRect: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn() }),
  }));
  times.length = 0;
  close.mockClear();
  drawn.mockReset();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("두 페이지에 걸친 세 컷과 현재 대사를 순서대로 한 번씩 그리고 WebM을 저장한다", async () => {
  const session = episode();
  session.scenes[1].dialogue = "주인공: 고친 말";
  const file = await exportComicChapterVideo(session, 2, new AbortController().signal, vi.fn());
  expect(drawn.mock.calls.map(([, panel]) => panel.bubbles[0].text)).toEqual(["첫째", "고친 말", "셋째"]);
  expect(file.fileName).toBe("별-3화.webm");
  expect(file.blob.type).toBe("video/webm");
  expect(file.blob.size).toBeGreaterThan(36);
  expect(times).toEqual(Array.from({ length: 12 }, (_, index) => index * 500_000));
  expect(close).toHaveBeenCalledTimes(12);
});

it("미승인·잘못된 시간·인코더 미지원은 그림을 읽기 전에 중단한다", async () => {
  const session = episode();
  const run = (seconds: number) => exportComicChapterVideo(session, seconds, new AbortController().signal, vi.fn());
  await expect(run(1)).rejects.toThrow(RangeError);
  vi.stubGlobal("VideoEncoder", undefined);
  await expect(run(3)).rejects.toMatchObject({ name: "NotSupportedError" });
  session.scenes[2].imagePrompt = "다른 장면";
  await expect(run(3)).rejects.toThrow(/검토/);
  expect(drawn).not.toHaveBeenCalled();
});

it("프레임 유실이나 인코딩 도중 대사 변경 시 파일을 주지 않는다", async () => {
  const session = episode();
  const run = () => exportComicChapterVideo(session, 3, new AbortController().signal, vi.fn());
  const encode = vi.spyOn(Encoder.prototype, "encode").mockImplementationOnce(() => undefined);
  await expect(run()).rejects.toThrow();
  encode.mockRestore();
  drawn.mockImplementationOnce(async () => { session.scenes[1].dialogue = "다른 대사"; });
  await expect(run()).rejects.toThrow(/다시 확인/);
});

it("취소는 멈춰 있는 인코더도 닫고 결과를 버린다", async () => {
  const controller = new AbortController();
  const closed = vi.spyOn(Encoder.prototype, "close");
  vi.spyOn(Encoder.prototype, "flush").mockImplementation(() => {
    controller.abort();
    return new Promise<void>(() => undefined);
  });
  await expect(exportComicChapterVideo(episode(), 5, controller.signal, vi.fn())).rejects.toMatchObject({ name: "AbortError" });
  expect(closed).toHaveBeenCalledOnce();
});
