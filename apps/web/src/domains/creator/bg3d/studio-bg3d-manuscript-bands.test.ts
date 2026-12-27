import { afterEach, expect, it, vi } from "vitest";
import { captureSoftwareManuscript, softwareManuscriptBands } from "./studio-bg3d-manuscript-bands";
import {
  STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1, type StudioBg3dCaptureAdapter,
  type StudioBg3dCaptureRequest, type StudioBg3dCapturedRaster, type StudioBg3dBandProgress,
} from "./studio-bg3d-capture-adapter";
import { captureStudioBg3dRasterSettled } from "./studio-bg3d-capture-submission";
import { deferredCapture, installCaptureSubmissionEnvironment } from "./studio-bg3d-capture-submission.test-fixture";
import { STUDIO_BG3D_TILE_PROFILE, type StudioBg3dRasterWindow } from "./studio-bg3d-tile-plan";
import type { StudioBg3dTiledCaptureSession } from "./studio-bg3d-tiled-session";

const print = {
  width: 3840, height: 2160, includeDepth: false, manuscriptCastInk: true,
  background: { color: "#ffffff", alpha: 0 },
} satisfies StudioBg3dCaptureRequest;

function fixture() {
  const windows: StudioBg3dRasterWindow[] = [];
  const capture = vi.fn<StudioBg3dTiledCaptureSession["capture"]>(async (request, area) => {
    const { width, height } = request;
    expect(request.background).toEqual(print.background);
    expect(request.manuscriptCastInk).toBe(true);
    expect(width).toBe(area.fullWidth);
    expect(height).toBe(area.height);
    // 아래쪽이 원점인 WebGL에서 띠의 시작과 끝을 같은 2×2 묶음에 맞춘다.
    expect((area.fullHeight - area.y - height) % 2).toBe(0);
    if (area.y) expect((area.fullHeight - area.y) % 2).toBe(0);
    windows.push(area);
    const rgba = new Uint8Array(width * height * 4);
    for (let line = 0; line < height; line++) {
      const value = (area.y + line) % 251;
      rgba.fill(value, line * width * 4, (line + 1) * width * 4);
    }
    return { width, height, rgba };
  });
  const dispose = vi.fn();
  const open = vi.fn<() => StudioBg3dTiledCaptureSession | null>(() => ({ profile: STUDIO_BG3D_TILE_PROFILE, capture, dispose }));
  const original = vi.fn<StudioBg3dCaptureAdapter["capture"]>(async ({ width, height }) =>
    ({ width, height, rgba: new Uint8Array(width * height * 4) }));
  const render = vi.fn((request: StudioBg3dCaptureRequest, checkpoint: () => void, report?: StudioBg3dBandProgress) =>
    captureSoftwareManuscript(request, checkpoint, open, () => original(request), report));
  const adapter: StudioBg3dCaptureAdapter = {
    backend: "three-webgl", engineId: "three", engineVersion: "184", implementationRevision: "software-test",
    graphicsApi: "webgl2", profileId: STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1,
    getSourceSize: () => ({ width: 960, height: 540 }), capture: original, captureSoftwareManuscript: render,
  };
  return { adapter, render, original, open, windows, capture, dispose };
}
afterEach(() => vi.useRealTimers());

it.each([[3840, 2160, 4], [2840, 2161, 3], [1080, 3841, 3]])(
  "원고 %d×%d의 위아래 여백을 잘라 각 행을 한 번씩만 합친다", async (width, height, count) => {
    const f = fixture();
    const request = { ...print, width, height };
    expect(softwareManuscriptBands(request)).toBe(count);
    const report = vi.fn();
    const result = await f.render(request, vi.fn(), report);
    expect(report.mock.calls).toEqual(Array.from({ length: count + 1 }, (_, idx) => [idx, count]));
    expect(result).toMatchObject({ width, height });
    expect(f.windows).toHaveLength(count);
    expect(f.windows.every(area => area.width * area.height < 2_200_000)).toBe(true);
    expect(f.windows[0].y + f.windows[0].height).toBe(height);
    expect(f.windows[count - 1].y).toBe(0);
    expect(result.rgba).toHaveLength(width * height * 4);
    for (let row = 0; row < height; row++) {
      const start = row * width * 4;
      if (result.rgba[start] !== row % 251 || result.rgba[start + width * 4 - 1] !== row % 251) {
        throw new Error("원고 행이 바뀌었습니다. " + row);
      }
    }
    expect(f.original).not.toHaveBeenCalled();
    expect(f.dispose).toHaveBeenCalledOnce();
  },
);

it("화면 효과는 첫 구간 제출 전에만 원래 해상도로 전환하고 작은 화면·깊이 패스는 분할하지 않는다", async () => {
  const f = fixture();
  await f.render({ ...print, width: 1920, height: 1080 }, vi.fn());
  await f.render({ ...print, includeDepth: true }, vi.fn());
  expect(f.open).not.toHaveBeenCalled();
  f.open.mockReturnValueOnce(null);
  await f.render(print, vi.fn());
  expect(f.original).toHaveBeenCalledTimes(3);
  expect(f.original).toHaveBeenLastCalledWith(print);
  expect(f.capture).not.toHaveBeenCalled();
});

it("앞 구간을 그린 뒤 오류가 나거나 결과 크기가 다르면 버리고 촬영을 종료한다", async () => {
  const f = fixture();
  const failure = new Error("카메라 준비 실패");
  f.open.mockImplementationOnce(() => { throw failure; });
  await expect(f.render(print, vi.fn())).rejects.toMatchObject({ name: "StudioBg3dManuscriptCaptureError", cause: failure });
  f.capture.mockResolvedValueOnce({ width: 1, height: 2, rgba: new Uint8Array(8) });
  await expect(f.render(print, vi.fn())).rejects.toThrow("크기");
  f.capture.mockRejectedValueOnce(new Error("재질 변경"));
  await expect(f.render(print, vi.fn())).rejects.toThrow("재질 변경");
  expect(f.original).not.toHaveBeenCalled();
  expect(f.dispose).toHaveBeenCalledTimes(2);
});

it.each(["cancel", "timeout"])("원고 촬영 도중 %s이면 GPU가 끝날 때까지 기다리고 다음 구간을 제출하지 않는다", async reason => {
  vi.useFakeTimers();
  const f = fixture();
  const authority = installCaptureSubmissionEnvironment(f.adapter);
  const gate = deferredCapture<StudioBg3dCapturedRaster>();
  f.capture.mockReturnValueOnce(gate.promise);
  const controller = new AbortController();
  const release = vi.fn(), onBand = vi.fn();
  const result = captureStudioBg3dRasterSettled(f.adapter, print, {
    signal: controller.signal, timeoutMs: 30_000, expectedEnvironmentFingerprint: authority.fingerprint, manuscript: true, onBand,
  }).finally(release);
  const failure = expect(result).rejects.toMatchObject({ name: reason === "cancel" ? "AbortError" : "TimeoutError" });
  await vi.advanceTimersByTimeAsync(0);
  expect(f.capture).toHaveBeenCalledOnce();
  if (reason === "cancel") controller.abort();
  await vi.advanceTimersByTimeAsync(120_001);
  expect(release).not.toHaveBeenCalled();
  expect(f.dispose).not.toHaveBeenCalled();
  gate.resolve({ width: 1, height: 1, rgba: new Uint8Array(4) });
  await failure;
  expect(onBand.mock.calls).toEqual([[0, 4]]);
  expect(f.capture).toHaveBeenCalledOnce();
  expect(f.dispose).toHaveBeenCalledOnce();
  expect(release).toHaveBeenCalledOnce();
  authority.dispose();
});

it("원고만 해상도에 비례한 시간을 쓰고, 구도 미리보기에는 기존 예산을 적용한다", async () => {
  vi.useFakeTimers();
  const f = fixture();
  const authority = installCaptureSubmissionEnvironment(f.adapter);
  const request = { ...print, width: 2048, height: 1080 };
  const delay = async () => {
    await new Promise<void>(resolve => setTimeout(resolve, 31_000));
    return { width: request.width, height: request.height, rgba: new Uint8Array(request.width * request.height * 4) };
  };
  f.render.mockImplementationOnce(delay);
  f.original.mockImplementationOnce(delay);
  const options = { timeoutMs: 30_000, expectedEnvironmentFingerprint: authority.fingerprint };
  const result = captureStudioBg3dRasterSettled(f.adapter, request, { ...options, manuscript: true });
  await vi.advanceTimersByTimeAsync(31_100);
  await expect(result).resolves.toHaveProperty("height", 1080);
  const preview = captureStudioBg3dRasterSettled(f.adapter, request, options);
  const timeout = expect(preview).rejects.toMatchObject({ name: "TimeoutError" });
  await vi.advanceTimersByTimeAsync(31_100);
  await timeout;
  expect(f.render).toHaveBeenCalledOnce();
  expect(f.original).toHaveBeenCalledOnce();
  authority.dispose();
});
