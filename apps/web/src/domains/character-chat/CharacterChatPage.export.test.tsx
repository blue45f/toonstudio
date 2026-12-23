// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CharacterChatPage } from "./CharacterChatPage";
import {
  buildCharacterChatDirectoryCsv,
  parseCharacterChatGuardParams,
} from "./character-chat-directory-csv";
import { useCharacterChatStore } from "./character-chat-store";

import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("./use-character-chat-engine", () => ({
  useCharacterChatEngine: () => ({
    ready: false,
    engine: { id: "test-engine", generateReply: vi.fn(async () => ({ ok: true, text: "" })) },
  }),
}));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: vi.fn(async () => true),
}));

function RouteProbe() {
  const location = useLocation();
  return <output data-testid="chat-location">{location.pathname}{location.search}</output>;
}

describe("CharacterChatPage query sync, deep-link copy, and directory CSV", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useI18n.setState({ lang: "ko" });
    useCharacterChatStore.getState().resetForTests();
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useI18n.setState({ lang: "ko" });
  });

  it("parses guard params and serializes formula-safe UTF-8 BOM directory CSV", () => {
    const parsed = parseCharacterChatGuardParams(
      new URLSearchParams("q=하루&fence=season1-finale-sync&tone=affection-stage-reactive"),
    );
    expect(parsed).toEqual({
      query: "하루",
      spoilerFence: "season1-finale-sync",
      personaTone: "affection-stage-reactive",
    });

    const sample = {
      ...useCharacterChatStore.getState().profiles[0]!,
      characterName: "=레이나",
    };
    const csv = buildCharacterChatDirectoryCsv(
      [sample],
      "ep10-canon-lock",
      "canon-dialogue-strict",
    );
    expect(csv.startsWith("\uFEFFid,characterName,workTitle,")).toBe(true);
    expect(csv).toContain("'=레이나");
  });

  it("syncs ?q= search with reset, copies deep link, exports CSV, and stays Hangul-free in en", async () => {
    render(
      <MemoryRouter
        initialEntries={[
          "/character-chat?q=하루&fence=season1-finale-sync&tone=affection-stage-reactive",
        ]}
      >
        <CharacterChatPage />
        <RouteProbe />
      </MemoryRouter>,
    );

    expect(
      screen.getByTestId("char-chat-rea-fence-season1-finale-sync").getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen.getByTestId("char-chat-rea-tone-affection-stage-reactive").getAttribute("aria-pressed"),
    ).toBe("true");

    const resetBtn = screen.getByTestId("character-chat-search-reset");
    fireEvent.click(resetBtn);
    expect(screen.getByTestId("chat-location").textContent).not.toContain("q=");

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "대화 주소 복사" }));
    await waitFor(() =>
      expect(copyText).toHaveBeenCalledWith(
        expect.stringContaining("/character-chat?"),
      ),
    );

    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:chat-dir-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "캐릭터 목록 CSV" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "Copy Chat Link" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Export Character CSV" })).toBeTruthy();
    expect(screen.getByRole("menu").textContent).not.toMatch(/[가-힣]/u);
  });
});
