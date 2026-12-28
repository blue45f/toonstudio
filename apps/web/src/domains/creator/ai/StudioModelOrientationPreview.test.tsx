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
  it("열고 닫아도 토글에 초점이 남고 왼쪽 회전은 네 번째 이미지와 -90°로 표시한다", async () => {
    const file = previewFile();
    const ui = render(panel(file));
    expect(capture).not.toHaveBeenCalled();
    const toggle = screen.getByRole("button", { name: "모델 미리보기" });
    toggle.focus();
    open();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(toggle);
    expect(screen.getByRole("status").textContent).toContain("이 기기");
    await screen.findByRole("img", { name: "모델 배치 방향 0°" });
    for (const [angle, index] of [[0, 0], [90, 1], [180, 2], [-90, 3], [360, 0]]) {
      ui.rerender(panel(file, angle));
      const image = screen.getByRole("img", { name: "모델 배치 방향 " + (angle === 360 ? 0 : angle) + "°" });
      expect(image.getAttribute("src")).toBe("blob:turn-" + index);
      expect(document.activeElement).toBe(toggle);
    }
    expect(capture).toHaveBeenCalledExactlyOnceWith(file, expect.any(AbortSignal), "mobile");
    expect(create).toHaveBeenCalledTimes(4);
    fireEvent.click(screen.getByRole("button", { name: "미리보기 닫기" }));
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
    expect(screen.queryByRole("img")).toBeNull();
    expect(revoke.mock.calls.map(([url]) => url)).toEqual(snapshots.map((_, i) => "blob:turn-" + i));
  });

  it("같은 이름의 파일로 교체하거나 배치를 시작하면 늦게 도착한 결과를 버린다", async () => {
    const pending = Promise.withResolvers<Blob[]>();
    capture.mockReturnValueOnce(pending.promise);
    const ui = render(panel(previewFile()));
    const toggle = screen.getByRole("button", { name: "모델 미리보기" });
    toggle.focus();
    open();
    await waitFor(() => expect(capture).toHaveBeenCalledOnce());
    const next = previewFile();
    ui.rerender(panel(next));
    expect(capture.mock.calls[0][1].aborted).toBe(true);
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("status")).toBeNull();
    expect(create).not.toHaveBeenCalled();
    open();
    const current = await screen.findByRole("img");
    expect(capture.mock.calls[1][0]).toBe(next);
    await act(async () => { pending.resolve(snapshots); });
    expect(screen.getByRole("img")).toBe(current);
    expect(create).toHaveBeenCalledTimes(4);
    expect(revoke).not.toHaveBeenCalled();
    ui.rerender(panel(next, 90, true));
    expect(capture.mock.calls[1][1].aborted).toBe(true);
    expect(revoke).toHaveBeenCalledTimes(4);
    ui.rerender(panel(next, 90));
    expect(screen.queryByRole("img")).toBeNull();
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it("그래픽 기능이나 이미지 표시 실패 후 다시 시도하면 사라지는 버튼에서 토글로 초점을 돌린다", async () => {
    capture.mockRejectedValueOnce(new Error("preview-webgl"));
    const ui = render(panel(previewFile(), -90));
    open();
    const retry = await screen.findByRole("button", { name: "미리보기 다시 시도" });
    expect(screen.getByRole("status").textContent).toContain("바로 배치");
    const toggle = screen.getByRole("button", { name: "미리보기 닫기" });
    retry.focus();
    fireEvent.click(retry);
    expect(document.activeElement).toBe(toggle);
    expect(screen.getByRole("status").textContent).toContain("이 기기");
    const image = await screen.findByRole("img", { name: "모델 배치 방향 -90°" });
    expect(document.activeElement).toBe(toggle);
    fireEvent.error(image);
    expect(screen.queryByRole("img")).toBeNull();
    const again = screen.getByRole("button", { name: "미리보기 다시 시도" });
    again.focus();
    fireEvent.click(again);
    expect(document.activeElement).toBe(toggle);
    expect(revoke).toHaveBeenCalledTimes(4);
    await screen.findByRole("img", { name: "모델 배치 방향 -90°" });
    expect(capture).toHaveBeenCalledTimes(3);
    ui.unmount();
    expect(revoke).toHaveBeenCalledTimes(8);
  });
});
