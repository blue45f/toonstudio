// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { defaultStudioShortcuts } from "../studio-app-settings";
import type { StudioDrawingErgonomicsSession } from "../studio-cuttoon-editor/StudioDrawingQuickErgonomicsBar";
import { StudioRadialQuickDialTriggerAndHost } from "./StudioRadialQuickDialTriggerAndHost";
import { StudioShortcutProfileManagerSection } from "./StudioShortcutProfileManagerSection";
import { STUDIO_QUICK_DIAL_STORAGE_KEY, readStudioQuickDialProfile } from "./studio-quick-dial-settings";

vi.mock("../studio-cuttoon-editor/StudioDrawingClarityContext", () => ({ useStudioDrawingClarity: () => ({ open: vi.fn() }) }));

const session = { tool: "draw", drawMode: "pen", stabilizer: 3, groups: [] } as unknown as StudioDrawingErgonomicsSession;
const editor = () => render(<StudioRadialQuickDialTriggerAndHost session={session} blocked={false} onPushCue={vi.fn()} onRunAction={vi.fn()} />);
const settings = (shortcuts = defaultStudioShortcuts()) => render(<StudioShortcutProfileManagerSection defaultOpen shortcuts={shortcuts} />);

/** 다이얼을 열어 «선화» 상황의 셋째 칸을 지우개로 바꾼다. */
function putEraserInThirdInkingSlot(): void {
  fireEvent.click(screen.getByRole("button", { name: /8방향 다이얼/u }));
  fireEvent.click(screen.getByRole("button", { name: "선화" }));
  fireEvent.click(screen.getByRole("button", { name: "8방향 슬롯 편집" }));
  fireEvent.click(screen.getByRole("menuitem", { name: /^3\./u }));
  fireEvent.click(screen.getByRole("button", { name: "지우개" }));
}
const thirdInkingSlot = () => readStudioQuickDialProfile().dialContexts.inking[2];

beforeEach(() => window.localStorage.clear());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("8방향 다이얼 설정을 이 브라우저에 기억한다", () => {
  it("다이얼에서 바꾼 칸이 새로고침한 뒤에도 남는다", () => {
    editor();
    putEraserInThirdInkingSlot();
    cleanup();

    editor();
    fireEvent.click(screen.getByRole("button", { name: /8방향 다이얼/u }));
    fireEvent.click(screen.getByRole("button", { name: "선화" }));
    expect(screen.getByRole("menuitem", { name: /^3\. 지우개/u })).toBeTruthy();
  });

  it("설정 창에서 다른 값을 바꿔도 다이얼에서 바꾼 칸을 처음 값으로 덮지 않는다", () => {
    editor();
    putEraserInThirdInkingSlot();
    settings();
    fireEvent.change(screen.getByRole("slider", { name: /데드존/u }), { target: { value: "30" } });

    expect(readStudioQuickDialProfile().dialDeadzonePx).toBe(30);
    expect(thirdInkingSlot()).toBe("tool-eraser");
  });

  it("다이얼이 없는 화면에서 바꾼 설정도 다음에 편집기를 열면 쓴다", () => {
    settings();
    fireEvent.change(screen.getByRole("slider", { name: /떨림/u }), { target: { value: "9" } });
    cleanup();
    settings();
    expect((screen.getByRole("slider", { name: /떨림/u }) as HTMLInputElement).value).toBe("9");
  });

  it("단축키는 작가 설정이 정본이라 함께 기억하지 않는다", () => {
    settings({ ...defaultStudioShortcuts(), "tool-fill": "Shift+9" });
    fireEvent.change(screen.getByRole("slider", { name: /데드존/u }), { target: { value: "24" } });
    expect(JSON.parse(window.localStorage.getItem(STUDIO_QUICK_DIAL_STORAGE_KEY) ?? "{}")).not.toHaveProperty("shortcuts");
  });

  it("깨진 내용이 남아 있으면 처음 설정으로 연다", () => {
    window.localStorage.setItem(STUDIO_QUICK_DIAL_STORAGE_KEY, "{깨짐");
    expect(thirdInkingSlot()).toBe("correct-current-stroke");
  });
});

describe("프로필 JSON 복사", () => {
  it("클립보드를 쓸 수 없는 브라우저에서는 복사했다고 말하지 않는다", async () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: undefined });
    settings();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /JSON 복사/u })); });
    await waitFor(() => expect(screen.getByText(/직접 복사해 주세요/u)).toBeTruthy());
    expect(screen.queryByText(/클립보드에 복사했어요/u)).toBeNull();
  });
});
