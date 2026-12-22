// @vitest-environment jsdom

/** 도움말 홈의 «단축키»가 편집기가 지금 받는 키를 보여 주고, 하지 않는 일을 했다고 말하지 않는지 지킨다. */

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { defaultStudioShortcuts } from "../studio-app-settings";
import { publishStudioShortcuts } from "../shortcuts/studio-command-shortcut";

import { StudioHelpHubDialog } from "./StudioHelpHubDialog";

const openShortcuts = vi.fn();
const onClose = vi.fn();
let unpublish = () => undefined as void;

beforeEach(() => {
  unpublish = publishStudioShortcuts({ ...defaultStudioShortcuts(), "tool-pen": "Shift+K", "tool-eraser": "", "tool-hand": "H" });
  render(
    <StudioHelpHubDialog
      open
      initialTab="shortcuts"
      initialQuery=""
      toolCommandId="tool.pen"
      actions={{ openShortcuts }}
      onOpenLegacySection={vi.fn()}
      onClose={onClose}
    />,
  );
});

afterEach(() => {
  cleanup();
  unpublish();
  vi.clearAllMocks();
});

const keyOf = (name: string) => within(screen.getByText(name, { selector: "span" }).parentElement!).getByText(/./u, { selector: "kbd" }).textContent;

describe("도움말 홈의 단축키", () => {
  it("작가가 바꾼 키와 비운 키를 그대로 보여 준다", () => {
    expect(keyOf("펜")).toBe("⇧·K");
    expect(keyOf("지우개")).toBe("없음");
    expect(keyOf("화면 이동")).toBe("H");
    expect(screen.queryByText(/기본값이에요/u)).toBeNull();
  });

  it("바꾼 키로도 찾는다", () => {
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Shift+K" } });
    expect(screen.getByText("펜", { selector: "span" })).not.toBeNull();
  });

  it("편집기에 닿지 않는 키 표를 두지 않고, 실제 설정으로 가는 단축키 표를 연다", async () => {
    expect(screen.queryByText("단축키 · 보조키 직접 바꾸기")).toBeNull();
    expect(document.querySelector("input[readonly]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "전체 단축키 · 사용자 설정 보기" }));
    expect(onClose).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(openShortcuts).toHaveBeenCalledOnce());
  });
});
