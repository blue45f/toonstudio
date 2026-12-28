// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { StudioEpisodeStoryPage, type StudioEpisodeStoryPageProps } from "./StudioEpisodeStoryPage";
import type { EpisodePlanWithSynopsis } from "./studio-episode-synopsis";
import {
  createInitialStudioProjectPlanning,
  readStudioProjectPlanning,
  saveStudioEpisodePlan,
  studioPlanningStorageKey,
  writeStudioProjectPlanning,
} from "./studio-planning-store";

beforeEach(() => { localStorage.clear(); useI18n.getState().setLang("ko"); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); useI18n.getState().setLang("ko"); });

function fixture(projectId = "opening-project") {
  const initial = createInitialStudioProjectPlanning(projectId, "2026-12-09T00:00:00.000Z");
  const first = initial.plans[0];
  if (!first) throw new Error("첫 회차 기획이 필요합니다.");
  const previous: EpisodePlanWithSynopsis = {
    ...first, title: "닫힌 문", cliffhanger: "  문 너머에서 이름이 불린다.  ",
  };
  const current: EpisodePlanWithSynopsis = {
    ...first, id: "plan-2", episodeId: "episode-2", episodeNumber: 2, title: "문을 열다",
    goal: "저장된 목표", synopsis: "저장된 줄거리", emotionalArc: { from: "불안", to: "결심" },
    turningPoints: ["문 앞에 서다"], cliffhanger: "저장된 마무리",
  };
  return {
    previous,
    current,
    state: {
      ...initial,
      season: { ...initial.season, episodeOrder: [previous.episodeId, current.episodeId] },
      plans: [previous, current],
    },
  };
}

function page(props: StudioEpisodeStoryPageProps) {
  return <MemoryRouter><StudioEpisodeStoryPage {...props} showVisualHeaderStrip={false} /></MemoryRouter>;
}

function opening() {
  return screen.getByRole<HTMLTextAreaElement>("textbox", { name: "도입부 훅" });
}

function importButton() {
  return screen.getByRole<HTMLButtonElement>("button", { name: "이전 회차 도입부 가져오기" });
}

describe("회차 이야기 화면의 이전 회차 도입부 인계", () => {
  it("확정 회차에 공백과 줄바꿈을 포함한 사건이 있어도 원문 그대로 다음 화를 시작한다", async () => {
    const { state, previous } = fixture();
    const locked = { ...previous, status: "locked" as const, turningPoints: ["  문이 열린다.  ", "해나가 묻는다.\n누구세요?"] };
    const onAppendEpisode = vi.fn<NonNullable<StudioEpisodeStoryPageProps["onAppendEpisode"]>>(() => true);
    const onSavePlan = vi.fn();
    render(page({ season: state.season, plans: [locked], selectedEpisodeId: locked.episodeId, onSavePlan, onAppendEpisode }));
    const start = screen.getByRole<HTMLButtonElement>("button", { name: "다음 화 초안 만들기" });
    expect(start.disabled).toBe(false);
    fireEvent.click(start);
    fireEvent.click(await screen.findByRole("button", { name: "초안 미리보기" }));
    const body = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "초안 줄거리" }).value;
    expect(body.trim()).not.toBe("");
    fireEvent.click(screen.getByRole("button", { name: "새 회차로 추가" }));
    expect(onAppendEpisode).toHaveBeenCalledExactlyOnceWith(locked, expect.objectContaining({ body }));
    expect(onSavePlan).not.toHaveBeenCalled();
  });

  it("줄거리만 고치면 기존 사건의 줄바꿈과 비어 있던 선택 항목을 그대로 둔다", () => {
    const { state, previous } = fixture();
    const source = { ...previous, turningPoints: ["  불이 꺼진다.\n이름이 들린다.  "] };
    const onSavePlan = vi.fn();
    render(page({ season: state.season, plans: [source], selectedEpisodeId: source.episodeId, onSavePlan }));
    fireEvent.change(screen.getByRole("textbox", { name: "줄거리" }), { target: { value: "수정한 한 문장" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(onSavePlan).toHaveBeenCalledExactlyOnceWith({ ...source, synopsis: "수정한 한 문장" });
  });

  it("작품 제목 아래에 이야기와 회차 제목을 순서대로 배치한다", () => {
    const { state, current } = fixture();
    render(<><h1>작품 기획</h1>{page({ season: state.season, plans: state.plans, selectedEpisodeId: current.episodeId, onSavePlan: vi.fn() })}</>);
    expect(screen.getAllByRole("heading", { level: 1 }).map((heading) => heading.textContent)).toEqual(["작품 기획"]);
    expect(screen.getByRole("heading", { level: 2, name: "이야기 짜기" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "2화 줄거리" })).toBeTruthy();
  });

  it("명시 클릭으로 도입부만 채우고 다른 미저장 필드와 함께 저장한다", () => {
    const { state, current, previous } = fixture();
    const onSavePlan = vi.fn((_plan: EpisodePlanWithSynopsis) => true);
    render(page({ season: state.season, plans: state.plans, selectedEpisodeId: current.episodeId, onSavePlan }));
    expect(opening().value).toBe("");
    expect(onSavePlan).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox", { name: "이번 화의 목표" }), { target: { value: "아직 저장하지 않은 목표" } });
    fireEvent.change(screen.getByRole("textbox", { name: "줄거리" }), { target: { value: "바꾸지 말아야 할 줄거리" } });
    fireEvent.change(screen.getByRole("textbox", { name: "시작할 때" }), { target: { value: "호기심" } });
    fireEvent.change(screen.getByRole("textbox", { name: "끝날 때" }), { target: { value: "용기" } });
    fireEvent.change(screen.getByRole("textbox", { name: "핵심 사건 (한 줄에 하나씩)" }), { target: { value: "첫 사건\n두 번째 사건" } });
    fireEvent.change(screen.getByRole("textbox", { name: "마무리 훅" }), { target: { value: "직접 쓴 마무리" } });
    fireEvent.click(importButton());
    expect(opening().value).toBe(previous.cliffhanger.trim());
    expect(onSavePlan).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(onSavePlan).toHaveBeenCalledExactlyOnceWith({
      ...current,
      openingHook: previous.cliffhanger.trim(),
      goal: "아직 저장하지 않은 목표",
      synopsis: "바꾸지 말아야 할 줄거리",
      emotionalArc: { from: "호기심", to: "용기" },
      turningPoints: ["첫 사건", "두 번째 사건"],
      cliffhanger: "직접 쓴 마무리",
    });
    expect(screen.getByTestId("episode-story-save-status").textContent).toContain("저장했어요");
    expect(current.openingHook).toBe("");
    const suggestionButton = screen.getAllByRole("button", { name: "이 전개로 넣기" })[0];
    if (!suggestionButton) throw new Error("전개 제안이 필요합니다.");
    fireEvent.click(suggestionButton);
    expect(screen.queryByTestId("episode-story-save-status")).toBeNull();
  });

  it("같은 작품·시즌에서 앞선 회차만 읽고 계획된 다음 도입부를 우선한다", () => {
    const { state, current, previous } = fixture();
    const valid = { ...previous, hookDesign: { lastSceneQuestion: "누가 있을까?", nextOpening: "  문이 열리며 손님이 들어온다.  " } };
    const foreign = { ...previous, episodeId: "foreign", projectId: "other-project", cliffhanger: "다른 작품의 비밀" };
    const otherSeason = { ...previous, episodeId: "other-season", seasonId: "other-season", cliffhanger: "다른 시즌의 비밀" };
    const future = { ...previous, episodeId: "future", episodeNumber: 1, cliffhanger: "뒤에 연재될 내용" };
    render(page({
      season: { ...state.season, episodeOrder: [foreign.episodeId, valid.episodeId, otherSeason.episodeId, current.episodeId, future.episodeId] },
      plans: [foreign, valid, otherSeason, current, future], selectedEpisodeId: current.episodeId, onSavePlan: vi.fn(),
    }));
    const panel = within(screen.getByRole("region", { name: "이전 회차에서 이어가기" }));
    expect(panel.getByText("문이 열리며 손님이 들어온다.")).toBeTruthy();
    expect(panel.queryByText("다른 작품의 비밀")).toBeNull();
    expect(panel.queryByText("다른 시즌의 비밀")).toBeNull();
    expect(panel.queryByText("뒤에 연재될 내용")).toBeNull();
    fireEvent.click(importButton());
    expect(opening().value).toBe("문이 열리며 손님이 들어온다.");
  });

  it("시즌 순서표의 첫 회차에는 번호가 작은 후속 회차가 있어도 인계하지 않는다", () => {
    const { state, current, previous } = fixture();
    render(page({
      season: { ...state.season, episodeOrder: [current.episodeId, previous.episodeId] },
      plans: state.plans, selectedEpisodeId: current.episodeId, onSavePlan: vi.fn(),
    }));
    expect(importButton().disabled).toBe(true);
    expect(screen.getByText(/같은 작품·시즌에 이전 회차가 없어요/)).toBeTruthy();
    fireEvent.click(importButton());
    expect(opening().value).toBe("");
  });

  it("앞선 회차가 다른 작품·시즌뿐이면 인계할 회차가 없음을 표시한다", () => {
    const { state, current, previous } = fixture();
    const foreign = { ...previous, projectId: "other-project" };
    const otherSeason = { ...previous, seasonId: "other-season" };
    render(page({ season: state.season, plans: [foreign, otherSeason, current], selectedEpisodeId: current.episodeId, onSavePlan: vi.fn() }));
    expect(importButton().disabled).toBe(true);
    expect(screen.getByText(/같은 작품·시즌에 이전 회차가 없어요/)).toBeTruthy();
  });

  it("이전 회차에 인용할 문장이 없으면 비활성 사유를 표시한다", () => {
    const { state, current, previous } = fixture();
    render(page({ season: state.season, plans: [{ ...previous, cliffhanger: "  " }, current], selectedEpisodeId: current.episodeId, onSavePlan: vi.fn() }));
    expect(importButton().disabled).toBe(true);
    expect(screen.getByText(/이어받을 마무리 훅이나 다음 도입부가 없어요/)).toBeTruthy();
  });

  it("이미 저장되었거나 직접 작성한 도입부는 가져오기로 덮지 않는다", () => {
    const { state, current, previous } = fixture();
    const filled = { ...current, openingHook: "이미 작성한 도입부" };
    render(page({ season: state.season, plans: [previous, filled], selectedEpisodeId: current.episodeId, onSavePlan: vi.fn() }));
    expect(importButton().disabled).toBe(true);
    expect(screen.getByText(/도입부가 이미 입력되어 있어/)).toBeTruthy();
    fireEvent.click(importButton());
    expect(opening().value).toBe("이미 작성한 도입부");
    fireEvent.change(opening(), { target: { value: "다시 직접 쓴 도입부" } });
    fireEvent.click(importButton());
    expect(opening().value).toBe("다시 직접 쓴 도입부");
  });

  it("실제 저장소 오류 뒤에도 이전 저장본과 편집 내용을 보존하고 다시 저장할 수 있다", () => {
    const { state, current, previous } = fixture();
    writeStudioProjectPlanning(localStorage, state);
    const key = studioPlanningStorageKey(state.projectId);
    const savedBefore = localStorage.getItem(key);
    const onSavePlan = (draft: EpisodePlanWithSynopsis) => { saveStudioEpisodePlan(localStorage, state.projectId, draft); };
    render(page({ season: state.season, plans: state.plans, selectedEpisodeId: current.episodeId, onSavePlan }));
    fireEvent.change(screen.getByRole("textbox", { name: "줄거리" }), { target: { value: "저장 실패에도 남길 줄거리" } });
    fireEvent.click(importButton());
    const originalSetItem = Storage.prototype.setItem;
    const storageFailure = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, targetKey: string, value: string) {
      if (targetKey === key) throw new DOMException("저장 공간 부족", "QuotaExceededError");
      originalSetItem.call(this, targetKey, value);
    });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(screen.getByTestId("episode-story-save-status").textContent).toContain("저장하지 못했어요");
    expect(localStorage.getItem(key)).toBe(savedBefore);
    expect(opening().value).toBe(previous.cliffhanger.trim());
    expect(screen.getByDisplayValue("저장 실패에도 남길 줄거리")).toBeTruthy();
    storageFailure.mockRestore();
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    const saved = readStudioProjectPlanning(localStorage, state.projectId)?.plans.find((plan) => plan.episodeId === current.episodeId);
    expect(saved?.openingHook).toBe(previous.cliffhanger.trim());
    expect(saved?.synopsis).toBe("저장 실패에도 남길 줄거리");
    expect(screen.getByTestId("episode-story-save-status").textContent).toContain("저장했어요");
  });

  it("호스트가 저장 실패를 반환해도 실패 안내를 보이고 도입부를 유지한다", () => {
    const { state, current, previous } = fixture();
    render(page({ season: state.season, plans: state.plans, selectedEpisodeId: current.episodeId, onSavePlan: () => false }));
    fireEvent.click(importButton());
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(screen.getByTestId("episode-story-save-status").textContent).toContain("저장하지 못했어요");
    expect(opening().value).toBe(previous.cliffhanger.trim());
  });

  it("다른 작품으로 바뀌면 동일한 회차 ID여도 이전 작품의 폼 입력을 넘기지 않는다", () => {
    const first = fixture("first-project");
    const second = fixture("second-project");
    const view = render(page({ season: first.state.season, plans: first.state.plans, selectedEpisodeId: first.current.episodeId, onSavePlan: vi.fn() }));
    fireEvent.change(opening(), { target: { value: "첫 작품에서만 편집한 도입부" } });
    view.rerender(page({ season: second.state.season, plans: second.state.plans, selectedEpisodeId: second.current.episodeId, onSavePlan: vi.fn() }));
    expect(opening().value).toBe("");
    expect(importButton().disabled).toBe(false);
  });

  it("영어에서도 도입부와 가져오기 동작을 번역된 이름으로 사용할 수 있다", () => {
    useI18n.getState().setLang("en");
    const { state, current, previous } = fixture();
    render(page({ season: state.season, plans: state.plans, selectedEpisodeId: current.episodeId, onSavePlan: vi.fn() }));
    fireEvent.click(screen.getByRole("button", { name: "Import the previous episode opening" }));
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Opening hook" }).value).toBe(previous.cliffhanger.trim());
    expect(screen.getByText("The opening already has text and will not be replaced by an import.")).toBeTruthy();
  });
});
