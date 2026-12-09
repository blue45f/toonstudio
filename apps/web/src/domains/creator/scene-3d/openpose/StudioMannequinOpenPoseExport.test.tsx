// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StudioMannequinSceneHandle } from "../studio-mannequin-scene";
import { StudioMannequinOpenPoseExport } from "./StudioMannequinOpenPoseExport";

const state = vi.hoisted(() => ({ lang: "ko" }));
vi.mock("@/shared/lib/i18n", () => ({ useI18n: (selector: (value: { lang: string }) => unknown) => selector(state) }));
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const RESULT = { pngDataUrl: PNG, width: 1, height: 1 };

function setup(capture: StudioMannequinSceneHandle["captureOpenPoseDataUrl"] = async () => RESULT) {
  const scene = { captureOpenPoseDataUrl: vi.fn(capture) };
  const onBusyChange = vi.fn();
  const props = { getScene: () => scene, scale: 2, contextKey: "doc:a", disabled: false, onBusyChange };
  const view = render(<StudioMannequinOpenPoseExport {...props} />);
  return { ...view, props, scene, onBusyChange };
}

describe("OpenPose PNG 다운로드 버튼과 수명", () => {
  beforeEach(() => { state.lang = "ko"; vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it("열기만으로 캡처하지 않고 명시 클릭으로 실제 PNG 링크 하나만 저장한다", async () => {
    let downloaded: { href: string; filename: string } | undefined;
    const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloaded = { href: this.href, filename: this.download };
    });
    const s = setup();
    expect(s.scene.captureOpenPoseDataUrl).not.toHaveBeenCalled();
    const button = screen.getByRole("button", { name: "OpenPose PNG 저장" });
    fireEvent.click(button); fireEvent.click(button);
    await waitFor(() => expect(download).toHaveBeenCalledOnce());
    expect(downloaded).toEqual({ href: PNG, filename: expect.stringMatching(/^toonstudio-openpose-\d+\.png$/) });
    expect(s.scene.captureOpenPoseDataUrl).toHaveBeenCalledWith(2, { signal: expect.any(AbortSignal) });
    expect(screen.getByRole("status").textContent).toContain("1×1");
    expect(s.onBusyChange.mock.calls.map((c) => c[0])).toEqual([true, false]);
  });

  it.each(["cancel", "context", "unmount"])("%s 뒤 늦은 캡처는 저장하지 않고 signal을 중단한다", async (action) => {
    let complete: ((value: typeof RESULT) => void) | undefined;
    const s = setup(() => new Promise((resolve) => { complete = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: "OpenPose PNG 저장" }));
    const signal = s.scene.captureOpenPoseDataUrl.mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(false);
    if (action === "cancel") fireEvent.click(screen.getByRole("button", { name: "PNG 저장 취소" }));
    if (action === "context") s.rerender(<StudioMannequinOpenPoseExport {...s.props} contextKey="doc:b" />);
    if (action === "unmount") s.unmount();
    expect(signal?.aborted).toBe(true);
    const resolve = complete;
    if (!resolve) throw new Error("Capture was not started");
    await act(async () => { resolve(RESULT); });
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(s.onBusyChange).toHaveBeenLastCalledWith(false);
  });

  it("실패는 설명하고 준비되지 않은 상태에서는 캡처를 호출하지 않는다", async () => {
    const s = setup(async () => { throw new Error("Encoder failed"); });
    fireEvent.click(screen.getByRole("button", { name: "OpenPose PNG 저장" }));
    expect((await screen.findByRole("alert")).textContent).toContain("다시 저장");
    s.scene.captureOpenPoseDataUrl.mockClear();
    s.rerender(<StudioMannequinOpenPoseExport {...s.props} disabled />);
    fireEvent.click(screen.getByRole("button", { name: "OpenPose PNG 저장" }));
    expect(s.scene.captureOpenPoseDataUrl).not.toHaveBeenCalled();
  });

  it("영어 모드에서 다운로드와 주 카메라 설명을 번역한다", () => {
    state.lang = "en";
    setup();
    expect(screen.getByRole("button", { name: "Save OpenPose PNG" })).toBeTruthy();
    expect(screen.getByText(/main camera.*18/i)).toBeTruthy();
  });
});
