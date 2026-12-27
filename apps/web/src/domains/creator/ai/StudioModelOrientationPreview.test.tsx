// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioModelOrientationPreview } from "./StudioModelOrientationPreview";

const capture = vi.hoisted(() => vi.fn<(file: File, signal: AbortSignal, profile: string) => Promise<Blob[]>>());
vi.mock("./studio-model-orientation-renderer", () => ({ renderModelOrientations: capture }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));

const previewFile = () => new File([new Uint8Array(24)], "책상.glb");
const snapshots = [0, 90, 180, 270].map(angle => new Blob([String(angle)], { type: "image/png" }));
const create = vi.fn((blob: Blob | MediaSource) => "blob:turn-" + snapshots.findIndex(item => item === blob));
const revoke = vi.fn();
const open = () => fireEvent.click(screen.getByRole("button", { name: "모델 미리보기" }));
const panel = (file: File, yawOffsetDegrees = 0, disabled = false) =>
  <StudioModelOrientationPreview file={file} profile="mobile" yawOffsetDegrees={yawOffsetDegrees} disabled={disabled} />;

beforeEach(() => {
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = create;
    static revokeObjectURL = revoke;
  });
  capture.mockResolvedValue(snapshots);
});

afterEach(() => {
  cleanup();
  capture.mockReset();
  create.mockClear();
  revoke.mockClear();
  vi.unstubAllGlobals();
});

describe("기기 GLB 방향 미리보기", () => {
  it("요청할 때만 읽고 네 방향을 다시 그리지 않으며 닫으면 사진을 전부 해제한다", async () => {
    const file = previewFile();
    const ui = render(panel(file));
    expect(capture).not.toHaveBeenCalled();
    open();
    expect(screen.getByRole("status").textContent).toContain("이 기기");
    await screen.findByRole("img", { name: "모델 배치 방향 0°" });
    for (const [angle, index] of [[0, 0], [90, 1], [180, 2], [-90, 3], [360, 0]]) {
      ui.rerender(panel(file, angle));
      const image = screen.getByRole("img", { name: "모델 배치 방향 " + index * 90 + "°" });
      expect(image.getAttribute("src")).toBe("blob:turn-" + index);
    }
    expect(capture).toHaveBeenCalledExactlyOnceWith(file, expect.any(AbortSignal), "mobile");
    expect(create).toHaveBeenCalledTimes(4);
    fireEvent.click(screen.getByRole("button", { name: "미리보기 닫기" }));
    expect(screen.queryByRole("img")).toBeNull();
    expect(revoke.mock.calls.map(([url]) => url)).toEqual(snapshots.map((_, i) => "blob:turn-" + i));
  });

  it("같은 이름의 파일로 교체하거나 배치를 시작하면 늦게 도착한 결과를 버린다", async () => {
    const pending = Promise.withResolvers<Blob[]>();
    capture.mockReturnValueOnce(pending.promise);
    const ui = render(panel(previewFile()));
    open();
    await waitFor(() => expect(capture).toHaveBeenCalledOnce());
    const next = previewFile();
    ui.rerender(panel(next));
    expect(capture.mock.calls[0][1].aborted).toBe(true);
    await act(async () => { pending.resolve(snapshots); });
    expect(create).not.toHaveBeenCalled();
    open();
    await screen.findByRole("img");
    ui.rerender(panel(next, 90, true));
    expect(capture.mock.calls[1][1].aborted).toBe(true);
    expect(revoke).toHaveBeenCalledTimes(4);
    ui.rerender(panel(next, 90));
    expect(screen.queryByRole("img")).toBeNull();
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it("그래픽 기능이나 이미지 표시가 실패해도 수동 배치를 안내하고 다시 시도한다", async () => {
    capture.mockRejectedValueOnce(new Error("preview-webgl"));
    const ui = render(panel(previewFile(), -90));
    open();
    const retry = await screen.findByRole("button", { name: "미리보기 다시 시도" });
    expect(screen.getByRole("status").textContent).toContain("바로 배치");
    fireEvent.click(retry);
    fireEvent.error(await screen.findByRole("img", { name: "모델 배치 방향 270°" }));
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByRole("button", { name: "미리보기 다시 시도" })).toBeTruthy();
    ui.unmount();
    expect(revoke).toHaveBeenCalledTimes(4);
  });
});
