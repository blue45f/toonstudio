// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioInspectorBrushEssentials } from "./StudioInspectorBrushEssentials";
import { StudioMobileBrushTuning } from "../studio-cuttoon-editor/StudioMobileBrushTuning";
import { StudioFocusQuickPalette } from "../studio-shell/StudioFocusQuickPalette";
import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { persistSession } from "@/platform/auth-session-bridge";

const db = vi.hoisted(() => {
  const rows = new Map<string, string>();
  return {
    rows,
    kvGet: vi.fn(async (_namespace: string, key: string) => rows.get(key) ?? null),
    kvCompareAndSet: vi.fn(async (_namespace: string, key: string, before: string | null, after: string | null) => {
      if ((rows.get(key) ?? null) !== before) return false;
      if (after === null) rows.delete(key);
      else rows.set(key, after);
      return true;
    }),
  };
});
vi.mock("../workspace/local-database-runtime", () => ({ acquireStudioLocalDatabase: async () => db }));

const commit = vi.fn(), change = vi.fn();
function controls(width = 13, recent: number[] = [], showSize = true) {
  return <StudioInspectorBrushEssentials showSize={showSize} strokeWidth={width}
    recentSizes={recent} color="var(--color-accent)" opacity={0.6}
    onPresetCommit={commit} onSizeChange={change} onSizeInteractionEnd={change} onOpacityChange={change} />;
}

beforeEach(() => {
  db.rows.clear();
  vi.clearAllMocks();
  showStudioIn("ko");
});
afterEach(() => {
  cleanup();
  persistSession(null);
  showStudioIn("ko");
});

describe("브러시 굵기 고정과 적용", () => {
  it("집중 캔버스에서 숫자를 확정하고 고정한 굵기를 중복 없이 적용한다", async () => {
    persistSession({ user: { id: "ink-pins" } });
    db.rows.set("user:ink-pins", "[17,6]");
    const ensurePen = vi.fn();
    const close = vi.fn();
    const ink = (width: number) => <StudioFocusQuickPalette
      id="ink" section="ink" activeColor="#123456" activeStrokeWidth={width} activeBubbleVariant="speech"
      onEnsurePen={ensurePen} onSelectStrokeWidth={change} onClose={close} />;
    const view = render(ink(6));
    await screen.findByRole("button", { name: "브러시 크기 6px 고정 해제" });
    expect(screen.getAllByRole("button", { name: /6px.*고정됨|고정한 브러시 크기 6px/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "고정한 브러시 크기 17px" }));
    expect(change).toHaveBeenCalledExactlyOnceWith(17);
    view.rerender(ink(17));
    const input = screen.getByRole("spinbutton", { name: "브러시 굵기 숫자" });
    fireEvent.change(input, { target: { value: "21" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(close).not.toHaveBeenCalled();
    expect(change).toHaveBeenCalledTimes(1);
    fireEvent.change(input, { target: { value: "20" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(change).toHaveBeenLastCalledWith(20);
    view.rerender(ink(20));
    fireEvent.click(screen.getByRole("button", { name: "브러시 크기 20px 고정" }));
    await waitFor(() => expect(db.rows.get("user:ink-pins")).toBe("[20,17,6]"));
    expect(change).toHaveBeenCalledTimes(2);
    expect(ensurePen).toHaveBeenCalledTimes(2);
  });

  it("같은 자리에 연달아 눌러도 굵기가 달라지면 각각 고정한다", async () => {
    persistSession({ user: { id: "quick-pins" } });
    const view = render(controls(7));
    fireEvent.click(screen.getByRole("button", { name: "브러시 크기 7px 고정" }), { detail: 1 });
    view.rerender(controls(9));
    fireEvent.click(screen.getByRole("button", { name: "브러시 크기 9px 고정" }), { detail: 2 });
    await waitFor(() => expect(db.rows.get("user:quick-pins")).toBe("[9,7]"));
    expect(commit).not.toHaveBeenCalled();
    expect(change).not.toHaveBeenCalled();
  });

  it("휴대폰의 펜에서 고정한 굵기를 지우개와 작업 패널에서 바로 쓰고 해제한다", async () => {
    persistSession({ user: { id: "phone-pins" } });
    const opacity = vi.fn();
    const mobile = (drawMode: "pen" | "pixel" | "eraser", strokeWidth: number, active = true) =>
      <StudioMobileBrushTuning active={active} drawMode={drawMode} color="#1c5244" strokeWidth={strokeWidth}
        brushOpacity={0.4} opacityAvailable onStrokeWidth={change} onOpacity={opacity} />;
    const view = render(mobile("pen", 7, false));
    expect(db.kvGet).not.toHaveBeenCalled();
    view.rerender(mobile("pen", 7));
    fireEvent.click(screen.getByRole("button", { name: "브러시 크기 7px 고정" }));
    await waitFor(() => expect(db.rows.get("user:phone-pins")).toBe("[7]"));
    expect(change).not.toHaveBeenCalled();
    view.rerender(mobile("pixel", 1));
    expect(screen.queryByRole("button", { name: /고정/ })).toBeNull();
    view.rerender(mobile("eraser", 17));
    fireEvent.click(screen.getByRole("button", { name: "고정한 브러시 크기 7px" }));
    expect(change).toHaveBeenCalledExactlyOnceWith(7);
    expect(opacity).not.toHaveBeenCalled();
    view.rerender(controls(7));
    fireEvent.click(screen.getByRole("button", { name: "브러시 크기 7px 고정 해제" }));
    await waitFor(() => expect(db.rows.has("user:phone-pins")).toBe(false));
    view.rerender(mobile("pen", 7));
    expect(screen.queryByRole("group", { name: "고정한 굵기" })).toBeNull();
    expect(commit).not.toHaveBeenCalled();
  });

  it("고정과 해제는 브러시를 바꾸지 않고 최근 목록에서 사라진 굵기도 다시 적용한다", async () => {
    persistSession({ user: { id: "writer" } });
    const view = render(controls(13, [13, 7]));
    const pin = screen.getByRole("button", { name: "브러시 크기 13px 고정" });
    expect(fireEvent.keyDown(pin, { key: "Enter", repeat: true })).toBe(false);
    fireEvent.click(pin, { detail: 1 });
    fireEvent.click(pin, { detail: 2 });
    expect(pin.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: "최근 브러시 크기 13px" })).toBeNull();
    expect(commit).not.toHaveBeenCalled();
    expect(change).not.toHaveBeenCalled();
    await waitFor(() => expect(db.rows.get("user:writer")).toBe("[13]"));
    view.unmount();
    const reopened = render(controls(5, [7, 12, 18, 22]));
    const pinned = screen.getByRole("button", { name: "고정한 브러시 크기 13px" });
    fireEvent.focus(pinned);
    expect(document.querySelector("[data-studio-live-ghost-preview]")?.getAttribute("data-preview-width")).toBe("13");
    fireEvent.keyDown(pinned, { key: "Escape" });
    expect(document.querySelector("[data-studio-live-ghost-preview]")).toBeNull();
    expect(commit).not.toHaveBeenCalled();
    fireEvent.click(pinned);
    expect(commit).toHaveBeenCalledExactlyOnceWith(13);
    reopened.rerender(controls(13));
    fireEvent.click(screen.getByRole("button", { name: "브러시 크기 13px 고정 해제" }));
    await waitFor(() => expect(db.rows.has("user:writer")).toBe(false));
    expect(screen.queryByRole("button", { name: "고정한 브러시 크기 13px" })).toBeNull();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(change).not.toHaveBeenCalled();
  });

  it("처음 네 칸을 유지하고 나머지 고정값과 밀린 기본값도 영어로 한 번씩 보여 준다", async () => {
    showStudioIn("en");
    db.rows.set("guest", "[13,7,15,20,77]");
    const { container } = render(controls(7, [13, 15, 77, 1, 26]));
    await screen.findByRole("button", { name: "Unpin brush size 7px" });
    const primary = container.querySelectorAll("[data-studio-brush-primary-sizes] button");
    expect(Array.from(primary, button => button.textContent)).toEqual(["13", "7", "15", "20"]);
    expect(container.querySelector("details")?.open).toBe(false);
    fireEvent.click(screen.getByText("More sizes"));
    expect(screen.getByRole("button", { name: "Brush size 50px" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Recent brush size 26px" })).toBeTruthy();
    const values = Array.from(container.querySelectorAll('[role="group"] button'), el => el.textContent);
    expect(new Set(values).size).toBe(values.length);
    fireEvent.click(screen.getByRole("button", { name: "Pinned brush size 77px" }));
    expect(commit).toHaveBeenCalledExactlyOnceWith(77);
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("저장할 수 없으면 탭에만 남기고 다른 사용자가 들어오면 이전 선택을 숨긴다", async () => {
    persistSession({ user: { id: "offline" } });
    db.kvCompareAndSet.mockRejectedValueOnce(new Error("storage unavailable"));
    render(controls());
    fireEvent.click(screen.getByRole("button", { name: "브러시 크기 13px 고정" }));
    await screen.findByText("고정한 크기는 이 탭에서만 유지돼요.");
    expect(screen.getByRole("button", { name: "고정한 브러시 크기 13px" })).toBeTruthy();
    db.rows.set("user:other", "[17]");
    act(() => persistSession({ user: { id: "other" } }));
    expect(screen.queryByRole("button", { name: "고정한 브러시 크기 13px" })).toBeNull();
    await screen.findByRole("button", { name: "고정한 브러시 크기 17px" });
    expect(screen.queryByText("고정한 크기는 이 탭에서만 유지돼요.")).toBeNull();
    expect(db.rows.has("user:offline")).toBe(false);
  });

  it("픽셀 모드에서는 고정값을 읽지 않으며 잠금 중에는 적용하거나 고정하지 않는다", async () => {
    persistSession({ user: { id: "locked" } });
    db.rows.set("user:locked", "[14]");
    const view = render(controls(13, [], false));
    expect(screen.queryByRole("button")).toBeNull();
    expect(db.kvGet).not.toHaveBeenCalled();
    view.rerender(<fieldset disabled>{controls()}</fieldset>);
    const saved = await screen.findByRole("button", { name: "고정한 브러시 크기 14px" });
    fireEvent.click(saved);
    fireEvent.click(screen.getByRole("button", { name: "브러시 크기 13px 고정" }));
    expect(commit).not.toHaveBeenCalled();
    expect(db.kvCompareAndSet).not.toHaveBeenCalled();
  });
});
