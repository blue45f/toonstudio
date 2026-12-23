// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CharacterChatManagePage } from "./CharacterChatManagePage";
import {
  buildCharacterChatManageCsv,
  parseCharacterChatVisibilityFilter,
} from "./character-chat-manage-csv";
import { useCharacterChatStore } from "./character-chat-store";

vi.mock("./use-character-chat-engine", () => ({
  useCharacterChatEngine: () => ({
    ready: false,
    engine: { id: "test-engine", generateReply: vi.fn(async () => ({ ok: true, text: "" })) },
  }),
}));

function ManageRouteProbe() {
  const location = useLocation();
  return <output data-testid="manage-location">{location.pathname}{location.search}</output>;
}

describe("CharacterChatManagePage search/visibility filter and summary CSV", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useCharacterChatStore.getState().resetForTests();
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("parses visibility filters and exports privacy-safe canon summary CSV", () => {
    expect(parseCharacterChatVisibilityFilter("open")).toBe("open");
    expect(parseCharacterChatVisibilityFilter("private")).toBe("private");
    expect(parseCharacterChatVisibilityFilter("unknown")).toBe("all");

    const demoProfile = {
      ...useCharacterChatStore.getState().profiles[0]!,
      characterName: "-수식차단 캐릭터",
    };
    const csv = buildCharacterChatManageCsv([demoProfile], () => ({
      sessionCount: 4,
      fanMessageCount: 12,
      characterMessageCount: 11,
      blockedCount: 1,
      lastActiveAt: "2026-12-01T00:00:00.000Z",
    }));
    expect(csv.startsWith("\uFEFFid,characterName,workTitle,")).toBe(true);
    expect(csv).toContain("'-수식차단 캐릭터");
    expect(csv).toContain(",4,12,11,1,2026-12-01T00:00:00.000Z");
  });

  it("filters created and demo profiles via URL query params and exports summary CSV", () => {
    useCharacterChatStore.getState().createProfile({
      characterName: "카일",
      workTitle: "북부 공작성",
      workSlug: "north-keep",
      authorName: "설원 작가",
      description: "비공개 검수 중인 기사 단장",
      personality: "과묵하고 신중하다",
      speechStyle: "격식 있는 존댓말",
      worldview: "북부 요새를 수호하는 기사단",
      greeting: "오셨습니까.",
      forbiddenTopics: ["진 최종 흑막"],
      appearanceHint: "검은 망토",
      avatarUrl: "",
      canonSheetId: "",
      chatEnabled: false,
    });

    render(
      <MemoryRouter initialEntries={["/character-chat/manage"]}>
        <CharacterChatManagePage />
        <ManageRouteProbe />
      </MemoryRouter>,
    );

    expect(screen.getByText("카일")).toBeTruthy();

    const visibilitySelect = screen.getByTestId("char-manage-visibility-filter");
    expect(visibilitySelect.className).toContain("min-h-11");
    fireEvent.change(visibilitySelect, { target: { value: "private" } });
    expect(screen.getByText("카일")).toBeTruthy();
    expect(screen.getByTestId("manage-location").textContent).toContain("visibility=private");

    const searchInput = screen.getByTestId("char-manage-search");
    fireEvent.change(searchInput, { target: { value: "존재하지않음" } });
    expect(screen.queryByText("카일")).toBeNull();

    fireEvent.click(screen.getByTestId("char-manage-filter-reset"));
    expect(screen.getByText("카일")).toBeTruthy();
    expect(screen.getByTestId("manage-location").textContent).toBe("/character-chat/manage");

    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:manage-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "캐논·반응 요약 CSV" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});
