/**
 * 캐릭터 토크 팬 페이지 테스트 — 키 없음 안내, 캐릭터 전환, 전송 흐름 및 스토리월드 브리지.
 */

// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CharacterChatPage } from "./CharacterChatPage";
import { useCharacterChatStore } from "./character-chat-store";
import { useToastStore } from "@/shared/lib/toast-store";
import { useI18n } from "@/shared/lib/i18n";
import type {
  CharacterChatEngineInput,
  CharacterChatEngineResult,
} from "./character-chat-engine";

const engineState = vi.hoisted(() => ({
  ready: false,
  generateReply:
    vi.fn<(input: CharacterChatEngineInput) => Promise<CharacterChatEngineResult>>(
      async () => ({ ok: true, text: "" }),
    ),
}));

vi.mock("./use-character-chat-engine", () => {
  const engine = { id: "test-engine", generateReply: engineState.generateReply };
  return { useCharacterChatEngine: () => ({ ready: engineState.ready, engine }) };
});

function renderPage(route = "/character-chat") {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <CharacterChatPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  useCharacterChatStore.getState().resetForTests();
  engineState.ready = false;
  engineState.generateReply.mockReset();
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("CharacterChatPage", () => {
  it("키가 없으면 등록 안내와 캐릭터 인사말 및 스토리월드 설정 브리지를 보여준다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    renderPage();
    expect(screen.getByText("파일럿")).toBeTruthy();
    expect(screen.getByRole("link", { name: "AI 키 등록" }).getAttribute("href")).toBe("/settings/ai");
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "3D 캐릭터 작업실 열기" }).getAttribute("href")).toBe("/studio/assets/characters/new");
    expect(screen.getByRole("menuitem", { name: "공식 캐릭터 설정표 열기" }).getAttribute("href")).toBe("/studio/storyworld?view=settings");
    expect(screen.getByRole("menuitem", { name: "내 캐릭터 챗 관리" }).getAttribute("href")).toBe("/character-chat/manage");
    fireEvent.click(screen.getByRole("menuitem", { name: "캐릭터 설정 요약 복사" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(writeText.mock.calls[0]?.[0]).toContain("[공식 캐릭터 설정표] 레이나");
    await waitFor(() => expect(useToastStore.getState().toasts.map((item) => item.message)).toContain("설정 요약 복사됨"));

    expect(screen.getByText(/내 이름은 레이나/)).toBeTruthy();
    expect((screen.getByLabelText("캐릭터에게 보낼 메시지") as HTMLTextAreaElement).disabled).toBe(true);
  });

  it("캐릭터를 바꾸면 그 캐릭터의 인사말로 스레드가 바뀐다", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /하루/ }));
    expect(screen.getByText(/단팥빵 나왔는데/)).toBeTruthy();
  });

  it("키가 있으면 메시지를 보내고 캐릭터 답변이 붙는다", async () => {
    engineState.ready = true;
    engineState.generateReply.mockResolvedValue({ ok: true, text: "…볼일이 뭔데." });
    renderPage();
    const input = screen.getByLabelText("캐릭터에게 보낼 메시지");
    fireEvent.change(input, { target: { value: "안녕, 레이나" } });
    fireEvent.click(screen.getByRole("button", { name: /보내기/ }));
    await waitFor(() => {
      expect(screen.getByText("…볼일이 뭔데.")).toBeTruthy();
    });
    expect(screen.getByText("안녕, 레이나")).toBeTruthy();
    const profile = useCharacterChatStore
      .getState()
      .profiles.find((item) => item.characterName === "레이나");
    expect(profile).toBeTruthy();
    const summary = useCharacterChatStore.getState().activitySummary(profile!.id);
    expect(summary.fanMessageCount).toBe(1);
    expect(summary.characterMessageCount).toBe(1);
  });

  it("금지 주제를 입력하면 엔진 없이 안내만 뜬다", async () => {
    engineState.ready = true;
    engineState.generateReply.mockResolvedValue({ ok: true, text: "답변" });
    renderPage();
    const input = screen.getByLabelText("캐릭터에게 보낼 메시지");
    fireEvent.change(input, { target: { value: "왕의 죽음에 대해 알려줘" } });
    fireEvent.click(screen.getByRole("button", { name: /보내기/ }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("금지 주제");
    });
    expect(engineState.generateReply).not.toHaveBeenCalled();
  });

  it("작품 파라미터에 맞는 캐릭터가 없으면 상태를 알린다", () => {
    renderPage("/character-chat?work=no-such-work");
    expect(screen.getByText(/아직 캐릭터 챗을 열지 않았어요/)).toBeTruthy();
  });

  it("추천 첫마디 칩을 누르면 입력창에 문구가 채워지고 캐릭터 검색으로 목록을 좁힌다", () => {
    engineState.ready = true;
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "오늘 기분은 어때?" }));
    const input = screen.getByLabelText("캐릭터에게 보낼 메시지") as HTMLTextAreaElement;
    expect(input.value).toBe("오늘 기분은 어때?");

    // 캐릭터가 몇 없을 때는 검색 칸이 없고, 검색 주소로 들어오면 보인다.
    expect(screen.queryByRole("searchbox", { name: "대화할 캐릭터 검색" })).toBeNull();
    cleanup();
    renderPage(`/character-chat?q=${encodeURIComponent("레이나")}`);
    expect(screen.queryByRole("button", { name: /하루/ })).toBeNull();
    const searchInput = screen.getByRole("searchbox", { name: "대화할 캐릭터 검색" });
    expect(searchInput.closest("label")?.className).toContain("min-h-11");
    fireEvent.change(searchInput, { target: { value: "하루" } });
    expect(screen.getByRole("button", { name: /하루/ })).toBeTruthy();
  });

  it("작품 설정 안전선·말투 온도 워크벤치를 44px 규격으로 렌더링하고 양방향 상태를 전환한다", () => {
    renderPage();

    const bar = screen.getByTestId("character-chat-rea-lorebook-bar");
    expect(bar.textContent).toContain("작가 승인 설정 기준 · 대화에 바로 반영");
    expect(bar.textContent).not.toContain("REA 로어북");
    expect(bar.textContent).not.toContain("SillyTavern");

    const fenceEp10 = screen.getByTestId("char-chat-rea-fence-ep10-canon-lock");
    const fenceS1 = screen.getByTestId("char-chat-rea-fence-season1-finale-sync");
    const fenceAu = screen.getByTestId("char-chat-rea-fence-au-whatif-sandbox");
    expect(fenceEp10.className).toContain("min-h-11");
    expect(fenceS1.className).toContain("min-h-11");
    expect(fenceAu.className).toContain("min-h-11");

    expect(fenceEp10.getAttribute("aria-pressed")).toBe("true");
    expect(fenceS1.getAttribute("aria-pressed")).toBe("false");
    expect(fenceAu.getAttribute("aria-pressed")).toBe("false");

    const toneStrict = screen.getByTestId("char-chat-rea-tone-canon-dialogue-strict");
    const toneAffection = screen.getByTestId("char-chat-rea-tone-affection-stage-reactive");
    const toneTts = screen.getByTestId("char-chat-rea-tone-voice-tts-prosody");
    expect(toneStrict.className).toContain("min-h-11");
    expect(toneAffection.className).toContain("min-h-11");
    expect(toneTts.className).toContain("min-h-11");

    expect(toneStrict.getAttribute("aria-pressed")).toBe("true");
    expect(toneAffection.getAttribute("aria-pressed")).toBe("false");
    expect(toneTts.getAttribute("aria-pressed")).toBe("false");

    const status = screen.getByTestId("character-chat-rea-status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.className).not.toContain("border-line");
    expect(status.textContent).toContain("10화 정사 스포일러 잠금");
    expect(status.textContent).toContain("원작 대사 말투 고정");

    fireEvent.click(fenceS1);
    expect(fenceS1.getAttribute("aria-pressed")).toBe("true");
    expect(fenceEp10.getAttribute("aria-pressed")).toBe("false");
    expect(status.textContent).toContain("시즌1 완결 기억 동기화");

    fireEvent.click(toneAffection);
    expect(toneAffection.getAttribute("aria-pressed")).toBe("true");
    expect(toneStrict.getAttribute("aria-pressed")).toBe("false");
    expect(status.textContent).toContain("호감도 단계별 반응");

    fireEvent.click(fenceAu);
    fireEvent.click(toneTts);
    expect(fenceAu.getAttribute("aria-pressed")).toBe("true");
    expect(toneTts.getAttribute("aria-pressed")).toBe("true");
    expect(status.textContent).toContain("IF 외전 멀티버스 샌드박스");
    expect(status.textContent).toContain("보이스 TTS 감정 운율");
  });

  it("영어 로케일(en)에서 워크벤치 및 브리지 버튼에 한글이 섞이지 않는다", () => {
    useI18n.setState({ lang: "en" });
    renderPage();

    const bar = screen.getByTestId("character-chat-rea-lorebook-bar");
    expect(bar.textContent).not.toMatch(/[가-힣]/u);
    fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
    for (const name of ["Open 3D Character Studio", "Open Official Character Sheet", "Copy Canon Summary"]) {
      expect(screen.getByRole("menuitem", { name })).toBeTruthy();
    }
    expect(screen.getByRole("menu").textContent).not.toMatch(/[가-힣]/u);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    fireEvent.click(screen.getByTestId("char-chat-rea-fence-au-whatif-sandbox"));
    fireEvent.click(screen.getByTestId("char-chat-rea-tone-voice-tts-prosody"));
    expect(bar.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("character-chat-rea-status").textContent).toContain("AU What-If Sandbox");
    expect(screen.getByTestId("character-chat-rea-status").textContent).toContain("Voice TTS Prosody");
  });
});

it("대화 입력을 설정 예시보다 먼저 보여 주고 예시 조작으로 AI 키 경계를 바꾸지 않는다", () => {
  renderPage();
  const message = screen.getByLabelText("캐릭터에게 보낼 메시지") as HTMLTextAreaElement;
  const examples = screen.getByTestId("character-chat-rea-lorebook-bar");
  const details = examples.closest("details");
  expect(message.closest("details")).toBeNull();
  expect(message.compareDocumentPosition(examples) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(details?.open).toBe(false);
  const summary = details?.querySelector("summary");
  if (!summary) throw new Error("대화 설정 예시 누락");
  fireEvent.click(summary);
  expect(details?.open).toBe(true);
  fireEvent.click(screen.getByTestId("char-chat-rea-fence-ep10-canon-lock"));
  expect(message.disabled).toBe(true);
  expect(engineState.generateReply).not.toHaveBeenCalled();
});
