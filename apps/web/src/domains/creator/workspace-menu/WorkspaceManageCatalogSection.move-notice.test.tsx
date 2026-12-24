// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioWorkspaceMenu } from "../StudioWorkspaceMenu";
import { DEFAULT_STUDIO_WORKSPACE_STATE, saveStudioWorkspace } from "../studio-workspaces";

const persisted = { status: "persisted", failure: null } as const;

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("작업공간 순서를 바꿨다는 안내", () => {
  it.each([["채색 보기", "“채색 보기”를 위로 옮겼어요"], ["선화 작업", "“선화 작업”을 위로 옮겼어요"]])(
    "작가가 지은 이름 «%s»에 맞는 조사를 쓴다",
    (name, notice) => {
      const first = saveStudioWorkspace(DEFAULT_STUDIO_WORKSPACE_STATE, "첫 배치", DEFAULT_STUDIO_WORKSPACE_STATE.liveLayout);
      const state = saveStudioWorkspace(first, name, DEFAULT_STUDIO_WORKSPACE_STATE.liveLayout);
      render(<StudioWorkspaceMenu initialOpen state={state} liveLayout={state.liveLayout} persistence={persisted}
        onStateChange={() => persisted} onApplyLayout={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: /^작업공간 관리$/ }));
      fireEvent.click(screen.getByRole("button", { name: `${name} 관리` }));
      fireEvent.click(screen.getByRole("button", { name: `${name} 위로 이동` }));
      expect(screen.getAllByRole("status").map((status) => status.textContent).join("\n")).toContain(notice);
    },
  );
});
