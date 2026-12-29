// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dEssentialPosePropPanel } from "./StudioBg3dEssentialPosePropPanel";

describe("포즈와 소품 선택", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("가져오는 도중 부모가 다시 그려져도 요청을 유지하고 창을 닫을 때만 취소한다", async () => {
    const bytes = readFileSync(resolve(import.meta.dirname, "../../../../public/assets/3d/mailbox.glb"));
    const ready = Promise.withResolvers<Response>();
    const read = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() => ready.promise);
    const onFile = vi.fn();
    const completed = Promise.withResolvers<void>();
    const onBusy = vi.fn((busy: boolean) => { if (!busy) completed.resolve(); });
    vi.stubGlobal("fetch", read);
    const panel = (disabled: boolean) => (
      <StudioBg3dEssentialPosePropPanel
        defaultExpanded
        disabled={disabled}
        onBusyChange={(busy) => onBusy(busy)}
        onFile={onFile}
      />
    );
    const view = render(panel(false));
    fireEvent.change(screen.getByTestId("bg3d-essential-search-input"), { target: { value: "우편함" } });
    const add = screen.getByTestId("bg3d-essential-import-original-3d-mailbox");
    fireEvent.click(add);
    view.rerender(panel(true));
    const signal = read.mock.calls[0]?.[1].signal;
    expect(signal?.aborted).toBe(false);
    expect(onBusy.mock.calls).toEqual([[true]]);
    await act(async () => {
      ready.resolve(new Response(new Uint8Array(bytes)));
      await completed.promise;
    });
    expect(onFile).toHaveBeenCalledOnce();
    expect(onFile.mock.calls[0]?.[2]).toBe(signal);
    expect(onBusy.mock.calls).toEqual([[true], [false]]);
    view.rerender(panel(false));
    expect(add.hasAttribute("disabled")).toBe(false);
    fireEvent.click(add);
    const lastSignal = read.mock.calls[1]?.[1].signal;
    view.unmount();
    expect(lastSignal?.aborted).toBe(true);
    expect(onBusy.mock.calls).toEqual([[true], [false], [true], [false]]);
    await act(async () => { await ready.promise; });
    expect(onFile).toHaveBeenCalledOnce();
  });

  it("같은 항목을 유지한 채 가져오기와 직접 배치를 오가도 최신 동작을 표시한다", () => {
    const onFile = vi.fn();
    const view = render(<StudioBg3dEssentialPosePropPanel defaultExpanded onFile={onFile} />);
    fireEvent.change(screen.getByTestId("bg3d-essential-search-input"), { target: { value: "우편함" } });
    const add = screen.getByTestId("bg3d-essential-import-original-3d-mailbox");
    const alternate = screen.getByTestId("bg3d-essential-upgrade-v8-original-3d-mailbox");
    expect(add.textContent).toBe("바닥에 배치");
    view.rerender(<StudioBg3dEssentialPosePropPanel defaultExpanded directPlacement={false} onFile={onFile} />);
    expect(add.textContent).toBe("파일 가져오기");
    expect(alternate.getAttribute("aria-label")).toBe("거리 우체통 · 정밀형 · 파일 가져오기");
    expect(onFile).not.toHaveBeenCalled();
  });
});
