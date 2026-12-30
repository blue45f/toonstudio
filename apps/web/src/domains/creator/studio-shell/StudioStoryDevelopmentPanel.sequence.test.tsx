// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as auth from "@/domains/auth/public/session/auth-session-state";
import { useI18n } from "@/shared/lib/i18n";
import * as clipboard from "@/shared/lib/copy-text";
import { createStudioStoryDevelopmentDocument, storyDevelopmentStorageKey, type StudioStoryDevelopmentDocument } from "../planning/story-adaptation";
import { appendStudioEpisodeDraft } from "../planning/studio-episode-continuation";
import { ensureStudioProjectPlanning, studioPlanningStorageKey, writeStudioProjectPlanning } from "../planning/studio-planning-store";
import { ensureStudioProjectFeatureSuite, readStudioProjectFeatureSuite, studioProjectFeatureSuiteStorageKey } from "../project/project-feature-suite-store";
import { StudioStoryDevelopmentPanel } from "./StudioStoryDevelopmentPanel";
import { StudioProjectFeatureSuitePanel } from "./StudioProjectFeatureSuitePanel";

const projectId = "script-sequence";
const key = storyDevelopmentStorageKey(projectId);
const panelKey = studioProjectFeatureSuiteStorageKey(projectId);
const original = {
  id: "chapter-1", title: "1화 · 첫차", status: "locked" as const, memo: "손글씨",
  body: "장면 1 — 승강장\n지우: “열차가 멈췄어.”",
};
const initial = { ...createStudioStoryDevelopmentDocument(), chapters: [original], authorNotes: { color: "blue" } };
const ai = vi.hoisted(() => vi.fn());
vi.mock("../workspace/server-ai-client", () => ({ completeAutomaticFreeText: ai }));
const show = () => render(<StudioStoryDevelopmentPanel projectId={projectId} focused onApplyBeats={vi.fn()} />);
const showSuite = () => render(<StudioProjectFeatureSuitePanel projectId={projectId} section="story" view="script" locale="ko" focusedStory />);
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const fill = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const read = () => readStudioProjectFeatureSuite(localStorage, projectId)?.storyBeats ?? [];
const stored = (): StudioStoryDevelopmentDocument => JSON.parse(localStorage.getItem(key) ?? "null");
const script = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "회차별 대본" });
const open = async () => {
  fireEvent.click(button("여러 화 미리 짜기"));
  return screen.findByRole("region", { name: "여러 화 미리 짜기" });
};
const preview = () => fireEvent.click(button("전개와 대본 미리보기"));
const failWrites = (storageKey: string) => {
  const write = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k, value) {
    if (k === storageKey) throw new DOMException("quota", "QuotaExceededError");
    write.call(this, k, value);
  });
};

beforeEach(() => {
  useI18n.getState().setLang("ko");
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(key, JSON.stringify(initial));
});
afterEach(() => {
  cleanup();
  window.dispatchEvent(new Event("pagehide"));
  expect(ai).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("여러 화 미리 짜기", () => {
  const chooseThrough = (throughEpisode: number) => render(
    <StudioProjectFeatureSuitePanel projectId={projectId} section="story" view="script" locale="ko" focusedStory throughEpisode={throughEpisode} />,
  );
  const quantityField = () => screen.findByLabelText<HTMLInputElement>("추가할 회차 수");

  it("시즌의 끝 번호를 대본의 다음 번호와 맞추고 선택한 기획만 원문으로 가져온다", async () => {
    const state = ensureStudioProjectPlanning(localStorage, projectId);
    const first = state.plans[0];
    if (!first) throw new Error("첫 기획이 필요합니다.");
    const drafts = [2, 3, 4, 5, 6, 7, 8, 9].map(episodeNumber => ({
      episodeNumber, title: `열차 ${episodeNumber}`, body: `${episodeNumber}호차에 편지가 있다.`, targetCutCount: episodeNumber,
    }));
    const plans = appendStudioEpisodeDraft(localStorage, state, first, drafts)?.planning;
    expect(plans?.plans).toHaveLength(9);
    const saved = JSON.stringify({ ...initial, chapters: [{ ...original, episodeNumber: 4 }] });
    localStorage.setItem(key, saved);
    const existing = ensureStudioProjectFeatureSuite(localStorage, projectId);
    const writes = vi.spyOn(Storage.prototype, "setItem");
    chooseThrough(9);
    expect((await quantityField()).value).toBe("5");
    expect(screen.queryByLabelText("4화 기획")).toBeNull();
    expect(screen.getByLabelText<HTMLSelectElement>("5화 기획").value).toBe("");
    expect(screen.getByLabelText<HTMLSelectElement>("9화 기획").value).toBe("");
    expect(screen.getByText("5~9화 · 기획 0편 선택 · 새로 쓸 대본 5편")).toBeTruthy();
    fireEvent.click(button("기획이 하나인 회차 모두 선택"));
    expect(screen.getByText("5~9화 · 기획 5편 선택 · 새로 쓸 대본 0편")).toBeTruthy();
    preview();
    expect(script().value).toBe("5호차에 편지가 있다.");
    expect(writes.mock.calls.some(([k]) => k === key)).toBe(false);
    expect(localStorage.getItem(key)).toBe(saved);
    fireEvent.click(button("대본 5편 추가"));
    expect(stored().chapters.slice(1).map(c => [c.episodeNumber, c.body, c.targetCutCount]))
      .toEqual(drafts.slice(3).map(c => [c.episodeNumber, c.body, c.targetCutCount]));
    expect(stored().chapters[0]).toEqual({ ...original, episodeNumber: 4 });
    expect(readStudioProjectFeatureSuite(localStorage, projectId)).toEqual(existing);
    expect(writes.mock.calls.some(([k]) => k === panelKey)).toBe(false);
    expect(JSON.parse(localStorage.getItem(studioPlanningStorageKey(projectId)) ?? "null")).toEqual(plans);
    fireEvent.click(button("여러 화 미리 짜기"));
    expect((await quantityField()).value).toBe("3");
  });

  it("시즌 링크보다 이 탭의 편수와 메모를 먼저 복구하고 취소 후에는 기본 편수로 연다", async () => {
    const page = showSuite();
    await open();
    fill("추가할 회차 수", "7");
    fill("회차별 사건", "첫차가 출발한다.");
    page.unmount();
    chooseThrough(6);
    expect((await quantityField()).value).toBe("7");
    expect(screen.getByDisplayValue("첫차가 출발한다.")).toBeTruthy();
    expect(screen.queryByText(/6화 기획을 찾지 못했어요/u)).toBeNull();
    fireEvent.click(button("취소"));
    fireEvent.click(button("버리고 닫기"));
    await open();
    expect((await quantityField()).value).toBe("3");
    expect(stored()).toEqual(initial);
  });

  it("대본이 이미 해당 회차를 지났다면 앞 회차의 대본을 덮어쓰지 않는다", async () => {
    localStorage.setItem(key, JSON.stringify({ ...initial, chapters: [{ ...original, episodeNumber: 9 }] }));
    const before = localStorage.getItem(key);
    chooseThrough(6);
    expect(await screen.findByText(/내 대본은 10화부터 이어져요/u)).toBeTruthy();
    expect(screen.queryByLabelText("추가할 회차 수")).toBeNull();
    expect(localStorage.getItem(key)).toBe(before);
  });

  it("남은 자리를 넘는 기획은 가져올 수 있는 마지막 번호를 밝히고 선택을 기다린다", async () => {
    chooseThrough(104);
    expect((await quantityField()).value).toBe("99");
    expect(screen.getByText(/100화까지만 추가할 수 있어요/u)).toBeTruthy();
    expect(stored()).toEqual(initial);
  });

  it("이야기 짜기의 접힌 대본과 기획 고르기를 거쳐도 첫 대본은 추가를 누를 때까지 생기지 않는다", async () => {
    localStorage.removeItem(key);
    const previous = render(<StudioProjectFeatureSuitePanel projectId={projectId} section="story" view="episodes" locale="ko" />);
    expect(await screen.findByRole("region", { name: "내 대본" })).toBeTruthy();
    expect(localStorage.getItem(key)).toBeNull();
    previous.unmount();
    chooseThrough(6);
    expect((await quantityField()).value).toBe("5");
    expect(screen.getByText("새 대본 · 아직 저장 전")).toBeTruthy();
    fill("회차별 사건", "막차가 떠났다.");
    preview();
    expect(localStorage.getItem(key)).toBeNull();
    fireEvent.click(button("대본 5편 추가"));
    expect(stored().chapters).toHaveLength(6);
    expect(screen.getByText("이 기기에 대본 저장됨")).toBeTruthy();
  });

  it("기획을 고르는 동안 다른 탭에서 만든 대본과 지금 쓰는 초안을 모두 지킨다", async () => {
    localStorage.removeItem(key);
    chooseThrough(6);
    await quantityField();
    fill("회차별 사건", "고장 난 시계가 움직인다.");
    preview();
    fill("회차별 대본", "막차에 오르던 지우가 뒤를 돌아본다.");
    localStorage.setItem(key, JSON.stringify(initial));
    fireEvent.click(button("대본 5편 추가"));
    expect(screen.getByText(/이 초안은 남아 있어요/u)).toBeTruthy();
    expect(stored()).toEqual(initial);
    expect(script().value).toBe("막차에 오르던 지우가 뒤를 돌아본다.");
  });

  it("3·5화와 직접 입력을 오가며 제목, 사건, 대본, 마지막 장면과 목표 컷 수를 따로 고친다", async () => {
    const page = show();
    const region = await open();
    const quantity = within(region).getByLabelText<HTMLInputElement>("추가할 회차 수");
    expect(quantity.value).toBe("3");
    fireEvent.click(button("5화"));
    expect(quantity.value).toBe("5");
    for (const n of ["", "0", "3.5", "100"]) {
      fill("추가할 회차 수", n);
      expect(button("전개와 대본 미리보기").disabled).toBe(true);
    }
    fill("추가할 회차 수", "4");
    fill("한 화 기본 컷 수", "8");
    fill("회차별 사건", "첫차가 도착한다.\n\n기차가 멈춘다.\n\n한 화 더");
    expect(button("전개와 대본 미리보기").disabled).toBe(true);
    fill("회차별 사건", "첫차가 도착한다.\n\n기차가 멈춘다.");
    fill("마지막 화의 끝 장면", "지우: “타자!”");
    preview();
    expect(screen.getByText("4편 · 총 32컷")).toBeTruthy();
    expect(script().value).toContain("첫차가 도착한다.");
    fill("이 화의 핵심 사건", "");
    fill("이 화의 핵심 사건", "승강장이 흔들린다.");
    expect(script().value).toContain("승강장이 흔들린다.");
    expect(button("2화 편집").textContent).toContain("승강장이 흔들린다.");
    fill("초안 제목", "사라진 시간");
    fill("이 화의 목표 컷 수", "12");
    const body = script().value + "\n지우: “뒤를 돌아봐.”";
    fill("회차별 대본", body);
    fireEvent.click(button("3화 편집"));
    expect(script().value.split("\n")[1]).toBe("지우: “뒤를 돌아봐.”");
    fill("이 화의 목표 컷 수", "3");
    fireEvent.click(button("4화 편집"));
    expect(script().value).toContain("기차가 멈춘다.");
    fireEvent.click(button("5화 편집"));
    const last = script().value;
    expect(last.endsWith("지우: “타자!”")).toBe(true);
    expect(screen.getByText("4편 · 총 31컷")).toBeTruthy();
    expect(stored()).toEqual(initial);
    const save = vi.spyOn(Storage.prototype, "setItem");
    fireEvent.click(button("대본 4편 추가"));
    expect(save.mock.calls.filter(([k]) => k === key)).toHaveLength(1);
    const doc = stored();
    expect(doc).toMatchObject({ authorNotes: initial.authorNotes });
    expect(doc.chapters[0]).toEqual(original);
    expect(doc.chapters[1]).toMatchObject({ title: "사라진 시간", body, status: "draft" });
    expect(doc.chapters.slice(1).map(item => item.targetCutCount)).toEqual([12, 3, 8, 8]);
    expect(new Set(doc.chapters.slice(1).map(item => item.sequenceId)).size).toBe(1);
    expect(doc.lastEditedChapterId).toBe(doc.chapters.at(-1)?.id);
    page.unmount();
    show();
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "대본" }).value).toBe(last);
    fireEvent.click(button(/사라진 시간/u));
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "대본" }).value).toBe(body);
    expect(screen.getByLabelText<HTMLInputElement>("이 대본으로 만들 컷 수").value).toBe("12");
    fill("이 대본으로 만들 컷 수", "9");
    fireEvent.click(button("목표 컷 수 저장"));
    expect(stored().chapters[1]?.targetCutCount).toBe(9);
    expect((await open()).textContent).toContain("6~8화");
  });

  it("입력 중 기준 번호를 바꾸면 다시 열어도 사건을 보존하고 새 시작 번호를 확인받는다", async () => {
    const page = show();
    fill("회차 상태", "draft");
    await open();
    const events = "첫차를 놓쳤다.\n달려오는 사람.\n다시 멈추는 열차.";
    fill("회차별 사건", events);
    fill("회차 제목", "8화 · 첫차");
    expect(button("전개와 대본 미리보기").disabled).toBe(true);
    expect(screen.getByText(/입력할 때는 2화부터/u)).toBeTruthy();
    page.unmount();
    show();
    await open();
    expect(button("전개와 대본 미리보기").disabled).toBe(true);
    expect(screen.getByLabelText<HTMLTextAreaElement>("회차별 사건").value).toBe(events);
    fireEvent.click(button("9화부터 시작"));
    preview();
    expect(script().value).toContain("첫차를 놓쳤다.");
    fireEvent.click(button("대본 3편 추가"));
    expect(stored().chapters.slice(1).map(item => item.episodeNumber)).toEqual([9, 10, 11]);
    expect(stored().chapters[0]).toMatchObject({ ...original, title: "8화 · 첫차", status: "draft" });
  });

  it("기준 번호가 바뀌어도 예전 번호의 기획을 새 화로 옮기지 않는다", async () => {
    const state = ensureStudioProjectPlanning(localStorage, projectId);
    const source = state.plans[0];
    if (!source) throw new Error("첫 기획이 필요합니다.");
    const second = { ...source, id: "two", episodeId: "episode-two", episodeNumber: 2, synopsis: "2화에서만 쓸 사건" };
    writeStudioProjectPlanning(localStorage, { ...state, plans: [source, second] });
    show();
    fill("회차 상태", "draft");
    await open();
    fireEvent.click(button("기획이 하나인 회차 모두 선택"));
    fill("회차 제목", "7화");
    expect(button("전개와 대본 미리보기").disabled).toBe(true);
    fill("회차 제목", original.title);
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "2화 기획" }).value).toBe(second.episodeId);
    fill("회차 제목", "7화");
    fireEvent.click(button("기획 선택을 풀고 8화부터 시작"));
    preview();
    expect(script().value).not.toContain(second.synopsis);
    fireEvent.click(button("대본 3편 추가"));
    expect(stored().chapters[1]?.episodeNumber).toBe(8);
    expect(stored().chapters[1]?.episodeId).toBeUndefined();
  });

  it("3→5→2편으로 바꿔도 수정한 화를 복원하고 새로 늘린 대본만 결말 뒤에 붙인다", async () => {
    const view = show();
    await open();
    fill("한 화 기본 컷 수", "6");
    const finale = "지우: “우리의 첫 출발이야.”";
    fill("마지막 화의 끝 장면", finale);
    preview();
    fill("초안 제목", "바닷가 역");
    const adjust = (count: number) => {
      fireEvent.click(screen.getByText("편수 조절"));
      fill("전체 편수", String(count));
      fireEvent.click(button("편수 적용"));
    };
    fireEvent.click(button("4화 편집"));
    const last = script().value;
    adjust(5);
    expect(script().value).toBe(last);
    expect(screen.getByText("5편 · 총 30컷")).toBeTruthy();
    fireEvent.click(button("5화 편집"));
    expect(script().value.split("\n")[1]).toBe(finale);
    fireEvent.click(button("6화 편집"));
    fill("회차별 대본", "긴급 신호가 들어온다.");
    fill("이 화의 목표 컷 수", "1");
    adjust(2);
    expect(screen.queryByRole("button", { name: "6화 편집" })).toBeNull();
    expect(button("3화 편집").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("2편 · 총 12컷")).toBeTruthy();
    expect(screen.getByText(/지금 저장하거나 복사하면 제외돼요/u)).toBeTruthy();
    fireEvent.click(button("초안 2개 모아 보기"));
    expect(screen.getByLabelText<HTMLTextAreaElement>("모아 둔 초안").value).not.toContain("긴급 신호");
    fireEvent.click(button("대본 2편 추가"));
    expect(stored()).toEqual(initial);
    fireEvent.click(button("계속 쓰기"));
    view.unmount();
    show();
    await open();
    fireEvent.click(button("5편으로 복원"));
    expect(screen.getByText("5편 · 총 25컷")).toBeTruthy();
    fireEvent.click(button("6화 편집"));
    expect(script().value).toBe("긴급 신호가 들어온다.");
    fireEvent.click(button("대본 5편 추가"));
    const saved = stored().chapters;
    expect(saved[1]?.title).toBe("바닷가 역");
    expect(saved[3]?.body).toBe(last);
    expect(saved[4]?.body.split("\n")[1]).toBe(finale);
    expect(saved[5]).toMatchObject({ body: "긴급 신호가 들어온다.", targetCutCount: 1 });
  });

  it("편수를 줄인 채 결말을 바꾸면 복원한 화 중 직접 쓰지 않은 도입만 이어 준다", async () => {
    show();
    await open();
    preview();
    const shrink = () => {
      fireEvent.click(screen.getByText("편수 조절"));
      fill("전체 편수", "1");
      fireEvent.click(button("편수 적용"));
    };
    shrink();
    fill("회차별 대본", "기차가 멈췄다.");
    fireEvent.click(button("3편으로 복원"));
    fireEvent.click(button("3화 편집"));
    expect(script().value.split("\n")[1]).toBe("기차가 멈췄다.");
    fill("회차별 대본", "다른 길로 가자.");
    fill("이 화의 목표 컷 수", "7");
    shrink();
    fill("회차별 대본", "기차가 출발했다.");
    fireEvent.click(button("3편으로 복원"));
    fireEvent.click(button("3화 편집"));
    expect(script().value).toBe("다른 길로 가자.");
    expect(screen.getByLabelText<HTMLInputElement>("이 화의 목표 컷 수").value).toBe("7");
    expect(stored()).toEqual(initial);
  });

  it("두 컷짜리 초안의 편수를 늘려도 사건 제목이 실제 장소로 바뀌지 않는다", async () => {
    show();
    await open();
    fill("한 화 기본 컷 수", "2");
    preview();
    fireEvent.click(button("4화 편집"));
    const previous = script().value;
    const previousTitle = screen.getByLabelText<HTMLInputElement>("초안 제목").value;
    fireEvent.click(screen.getByText("편수 조절"));
    fill("전체 편수", "5");
    fireEvent.click(button("편수 적용"));
    expect(script().value).toBe(previous);
    expect(screen.getByLabelText<HTMLInputElement>("초안 제목").value).toBe(previousTitle);
    fireEvent.click(button("5화 편집"));
    expect(script().value).toMatch(/^장면 1 — 승강장\n/u);
    expect(script().value).toContain("장면 2 — 승강장");
    expect(screen.getByText("5편 · 총 10컷")).toBeTruthy();
    expect(stored()).toEqual(initial);
  });

  it("편수를 줄인 뒤 결말을 수정하면 숨겨 둔 미편집 도입만 갱신하고 손댄 대본은 지킨다", async () => {
    show();
    await open();
    fill("한 화 기본 컷 수", "6");
    preview();
    fireEvent.click(button("4화 편집"));
    const manual = "장면 1 — 작가가 고른 장소\n지우: “직접 고친 도입이야.”";
    fill("회차별 대본", manual);
    fireEvent.click(button("2화 편집"));
    fireEvent.click(screen.getByText("편수 조절"));
    fill("전체 편수", "1");
    fireEvent.click(button("편수 적용"));
    const newEnding = "지우: “숨겨 둔 회차도 이어 가자.”";
    fill("회차별 대본", script().value + "\n" + newEnding);
    fireEvent.click(button("3편으로 복원"));
    fireEvent.click(button("3화 편집"));
    expect(script().value.split("\n")[1]).toBe(newEnding);
    fireEvent.click(button("4화 편집"));
    expect(script().value).toBe(manual);
    expect(stored()).toEqual(initial);
  });

  it("줄여서 저장할 때 잠시 뺀 화의 변경은 무시하고 저장에 실패하면 다시 복원할 수 있다", async () => {
    const state = ensureStudioProjectPlanning(localStorage, projectId);
    const source = state.plans[0];
    if (!source) throw new Error("첫 기획이 필요합니다.");
    const plan = { ...source, id: "last", episodeId: "episode-last", episodeNumber: 4, synopsis: "아직 만나기 전." };
    writeStudioProjectPlanning(localStorage, { ...state, plans: [source, plan] });
    show();
    await open();
    fireEvent.click(button("기획이 하나인 회차 모두 선택"));
    preview();
    fireEvent.click(screen.getByText("편수 조절"));
    fill("전체 편수", "1");
    fireEvent.click(button("편수 적용"));
    writeStudioProjectPlanning(localStorage, state);
    fireEvent.click(button("대본 1편 추가"));
    const write = failWrites(key);
    fireEvent.click(button("앞 1편만 저장하고 2편 버리기"));
    write.mockRestore();
    expect(stored()).toEqual(initial);
    fireEvent.click(button("3편으로 복원"));
    fireEvent.click(button("4화 편집"));
    expect(script().value).toContain(plan.synopsis);
    fireEvent.click(button("대본 3편 추가"));
    expect(screen.getByText(/가져온 기획이 바뀌었어요/u)).toBeTruthy();
    fireEvent.click(screen.getByText("편수 조절"));
    fill("전체 편수", "1");
    fireEvent.click(button("편수 적용"));
    fireEvent.click(button("대본 1편 추가"));
    fireEvent.click(button("앞 1편만 저장하고 2편 버리기"));
    expect(stored().chapters).toHaveLength(2);
    expect(stored().chapters[1]?.episodeNumber).toBe(2);
  });

  it("오류가 있는 화로 돌아가 수정하고 여러 번 취소해도 직접 버리기 전까지 글을 지킨다", async () => {
    show();
    const region = await open();
    fill("회차별 사건", "직접 쓴 도입");
    fireEvent.click(button("취소"));
    fireEvent.click(button("취소"));
    expect(screen.getByDisplayValue("직접 쓴 도입")).toBeTruthy();
    fireEvent.click(button("계속 쓰기"));
    preview();
    fill("이 화의 목표 컷 수", "1");
    fireEvent.click(button("4화 편집"));
    expect(button("대본 3편 추가").disabled).toBe(true);
    fireEvent.click(button("해당 화로 이동"));
    expect(script().value).toContain("직접 쓴 도입");
    fill("이 화의 목표 컷 수", "10");
    fill("회차별 대본", "다시 쓴 장면");
    fireEvent.click(button("다시 설정"));
    fireEvent.click(button("다시 설정"));
    expect(script().value).toBe("다시 쓴 장면");
    fireEvent.click(button("버리고 다시 설정"));
    expect(screen.getByDisplayValue("직접 쓴 도입")).toBeTruthy();
    preview();
    fireEvent.click(button("취소"));
    fireEvent.click(button("버리고 닫기"));
    expect(region.isConnected).toBe(false);
    expect(stored()).toEqual(initial);
  });

  it("목차에서 다른 화의 컷 수만 바꾸고 긴 기획을 줄인 뒤 다시 열어도 번호와 목표를 지킨다", async () => {
    localStorage.setItem(key, JSON.stringify({ ...initial, chapters: [{ ...original, title: "8화" }] }));
    show();
    const region = await open();
    fill("추가할 회차 수", "7");
    fill("한 화 기본 컷 수", "10");
    preview();
    const first = script().value;
    const select = () => within(region).getByRole<HTMLSelectElement>("combobox", { name: "편집할 회차" });
    const target = (n: number) => screen.getByLabelText<HTMLInputElement>(n + "화 목표 컷 수");
    expect(select().value).toBe("9");
    fireEvent.change(target(15), { target: { value: "1" } });
    expect(button("대본 7편 추가").disabled).toBe(true);
    expect(target(15).getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(target(15), { target: { value: "16" } });
    expect(screen.getByText("7편 · 총 76컷")).toBeTruthy();
    expect(script().value).toBe(first);
    expect(target(9).value).toBe("10");
    expect(target(14).value).toBe("10");
    fireEvent.change(select(), { target: { value: "15" } });
    expect(button("15화 편집").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("대본 보기"));
    expect(document.activeElement?.textContent).toBe("15화 대본 편집");
    expect(screen.getByLabelText<HTMLInputElement>("이 화의 목표 컷 수").value).toBe("16");
    fill("이 화의 목표 컷 수", "18");
    expect(target(15).value).toBe("18");
    fireEvent.click(screen.getByText("편수 조절"));
    fill("전체 편수", "5");
    fireEvent.click(button("편수 적용"));
    expect(screen.queryByLabelText("편집할 회차")).toBeNull();
    expect(screen.queryByLabelText("15화 목표 컷 수")).toBeNull();
    fireEvent.click(button("7편으로 복원"));
    expect(select().value).toBe("13");
    expect(target(15).value).toBe("18");
    fireEvent.click(button("대본 7편 추가"));
    expect(stored().chapters.slice(1).map(c => c.targetCutCount)).toEqual([10, 10, 10, 10, 10, 10, 18]);
  });

  it("기존 회차와 합해 100편까지만 저장하고 꽉 찬 목록은 유지한다", async () => {
    const chapters = Array.from({ length: 97 }, (_, i) => ({ ...original, id: `chapter-${i + 1}`, title: `${i + 1}화` }));
    localStorage.setItem(key, JSON.stringify({ ...initial, chapters }));
    show();
    const planner = await open();
    expect(within(planner).queryByRole("button", { name: "5화" })).toBeNull();
    fill("추가할 회차 수", "4");
    expect(button("전개와 대본 미리보기").disabled).toBe(true);
    fireEvent.click(within(planner).getByRole("button", { name: "3화" }));
    preview();
    expect(button("100화 편집")).toBeTruthy();
    fireEvent.click(button("대본 3편 추가"));
    expect(stored().chapters.slice(0, 97)).toEqual(chapters);
    expect(stored().chapters.at(-1)?.episodeNumber).toBe(100);
    expect(button("여러 화 미리 짜기").disabled).toBe(true);
    expect(button("회차 추가").disabled).toBe(true);
  });

  it("기획을 원문과 목표 컷 수 그대로 가져오고 내가 고친 부분은 새 대본에만 남긴다", async () => {
    const state = ensureStudioProjectPlanning(localStorage, projectId);
    const source = state.plans[0];
    if (!source) throw new Error("첫 기획이 필요합니다.");
    const drafts = [2, 3, 4].map(episodeNumber => ({
      episodeNumber, targetCutCount: episodeNumber === 2 ? 1 : episodeNumber * 2,
      title: `${episodeNumber}번째 편지`, body: `편지가 왔다. 새로 쓴다. ${episodeNumber}번째 우체통이 닫힌다.`,
    }));
    const plans = appendStudioEpisodeDraft(localStorage, state, source, drafts)?.planning;
    if (!plans) throw new Error("기획을 저장하지 못했어요.");
    const before = localStorage.getItem(studioPlanningStorageKey(projectId));
    showSuite();
    await open();
    fireEvent.click(button("기획이 하나인 회차 모두 선택"));
    fill("한 화 기본 컷 수", "10");
    fill("회차별 사건", "\n두 번째 화와 충돌");
    expect(button("전개와 대본 미리보기").disabled).toBe(true);
    fill("회차별 사건", "");
    preview();
    expect(script().value).toBe(drafts[0]?.body);
    expect(screen.getByLabelText<HTMLInputElement>("이 화의 목표 컷 수").value).toBe("1");
    fireEvent.click(button("3화 편집"));
    fill("회차별 대본", "작가가 다시 쓴 장면.");
    fireEvent.click(button("대본 3편 추가"));
    const chapters = stored().chapters.slice(1);
    expect(chapters.map(item => item.episodeId)).toEqual(plans.plans.slice(1).map(plan => plan.episodeId));
    expect(chapters.map(item => item.body)).toEqual([drafts[0]?.body, "작가가 다시 쓴 장면.", drafts[2]?.body]);
    expect(chapters.map(item => item.targetCutCount)).toEqual([1, 6, 8]);
    fireEvent.click(button("3편 · 15컷을 계획에 추가"));
    for (const item of chapters) {
      const linked = read().filter(beat => beat.sourceChapterId === item.id);
      expect(linked).toHaveLength(item.targetCutCount ?? 0);
      expect(linked.every(beat => beat.episodeId === item.episodeId)).toBe(true);
    }
    expect(localStorage.getItem(studioPlanningStorageKey(projectId))).toBe(before);
  });

  it("한 번호의 기획이 더 생기면 자동 선택을 그대로 저장하지 않는다", async () => {
    const state = ensureStudioProjectPlanning(localStorage, projectId);
    const source = state.plans[0];
    if (!source) throw new Error("첫 기획이 필요합니다.");
    const draft = { ...source, id: "two", episodeId: "episode-two", episodeNumber: 2, synopsis: "첫 후보" };
    const second = { ...draft, id: "peer", episodeId: "episode-peer", synopsis: "두 번째 후보" };
    writeStudioProjectPlanning(localStorage, { ...state, plans: [source, draft] });
    show();
    await open();
    fireEvent.click(button("기획이 하나인 회차 모두 선택"));
    preview();
    writeStudioProjectPlanning(localStorage, { ...state, plans: [source, draft, second] });
    fireEvent.click(button("대본 3편 추가"));
    expect(screen.getByText(/가져온 기획이 바뀌었어요/u)).toBeTruthy();
    expect(stored()).toEqual(initial);
    fireEvent.click(button("다시 설정"));
    const choices = screen.getByRole<HTMLSelectElement>("combobox", { name: "2화 기획" });
    expect(choices.options.length).toBe(3);
    fireEvent.change(choices, { target: { value: second.episodeId } });
    preview();
    expect(script().value).toContain("두 번째 후보");
    fireEvent.click(button("대본 3편 추가"));
    expect(stored().chapters[1]?.episodeId).toBe(second.episodeId);
    expect(stored().chapters[0]).toEqual(original);
  });

  it("다른 탭에서 원고가 바뀌어도 미리보기와 전체 복사 대상은 남긴다", async () => {
    show();
    await open();
    preview();
    fill("회차별 대본", "보존할 대본");
    const newer = { ...initial, synopsis: "다른 창의 수정" };
    localStorage.setItem(key, JSON.stringify(newer));
    fireEvent.click(button("대본 3편 추가"));
    expect(screen.getByText(/이 초안은 남아 있어요/u)).toBeTruthy();
    expect(stored()).toEqual(newer);
    const copy = vi.spyOn(clipboard, "copyText").mockResolvedValue(false);
    fireEvent.click(button("초안 3개 모아 보기"));
    fireEvent.click(button("초안 모두 복사"));
    expect(await screen.findByText(/전체를 선택했어요/u)).toBeTruthy();
    const area = screen.getByLabelText<HTMLTextAreaElement>("모아 둔 초안");
    expect(copy).toHaveBeenCalledWith(area.value, expect.any(AbortSignal));
    expect(area.value).toContain("보존할 대본");
    expect(area.selectionEnd - area.selectionStart).toBe(area.value.length);
  });

  it("대본 저장 공간을 확보한 뒤 같은 초안으로 한 번만 저장한다", async () => {
    show();
    await open();
    preview();
    fill("회차별 대본", "저장에 실패해도 지키는 장면.");
    const write = failWrites(key);
    fireEvent.click(button("대본 3편 추가"));
    expect(stored()).toEqual(initial);
    expect(script().value).toContain("저장에 실패해도");
    write.mockRestore();
    fireEvent.click(button("대본 3편 추가"));
    expect(stored().chapters).toHaveLength(4);
  });

  it("다섯 편의 300컷을 추가하고 페이지와 회차를 옮긴 뒤 새 컷만 취소한다", async () => {
    showSuite();
    await open();
    const before = read();
    expect(before).toHaveLength(3);
    fireEvent.click(button("5화"));
    fill("한 화 기본 컷 수", "60");
    preview();
    expect(screen.getByText("5편 · 총 300컷")).toBeTruthy();
    fireEvent.click(button("대본 5편 추가"));
    const scripts = stored();
    const added = scripts.chapters.slice(1);
    expect(added.map(item => item.episodeNumber)).toEqual([2, 3, 4, 5, 6]);
    expect(added.map(item => item.targetCutCount)).toEqual([60, 60, 60, 60, 60]);
    expect(read()).toEqual(before);
    fireEvent.click(button("5편 · 300컷을 계획에 추가"));
    const beats = read();
    expect(beats).toHaveLength(303);
    expect(beats.slice(0, 3)).toEqual(before);
    expect(new Set(beats.map(beat => beat.id)).size).toBe(303);
    expect(beats.every((beat, index) => beat.order === index)).toBe(true);
    expect(beats.slice(3).map(beat => beat.sourceChapterId)).toEqual(
      added.flatMap(item => Array.from({ length: 60 }, () => item.id)),
    );
    const scenes = added.map(item => new Set(beats.filter(beat => beat.sourceChapterId === item.id).map(beat => beat.sceneId)));
    expect(new Set(scenes.flatMap(ids => [...ids])).size).toBe(scenes.reduce((total, ids) => total + ids.size, 0));
    fireEvent.click(screen.getByText("현재 컷 계획 303컷 · 내용 확인과 수정"));
    expect(screen.getByText("전체 303컷 중 201~300컷")).toBeTruthy();
    expect(screen.getAllByLabelText(/^\d+컷 삭제$/u)).toHaveLength(100);
    fireEvent.click(button("다음 컷 보기"));
    expect(screen.getByText("전체 303컷 중 301~303컷")).toBeTruthy();
    expect(screen.getAllByLabelText(/^\d+컷 삭제$/u)).toHaveLength(3);
    expect(button("다음 컷 보기").disabled).toBe(true);
    fireEvent.click(button("이 회차 첫 컷으로"));
    expect(screen.getByLabelText("244컷 삭제")).toBeTruthy();
    fireEvent.click(button(/^2화 .*컷 계획 60컷$/u));
    expect(screen.getByText("전체 303컷 중 1~100컷")).toBeTruthy();
    fireEvent.click(button("여러 화 컷 추가 취소"));
    expect(read()).toEqual(before);
    expect(stored()).toEqual(scripts);
    expect(screen.queryByText("다음 컷 보기")).toBeNull();
    expect(button("5편 · 300컷을 계획에 추가")).toBeTruthy();
  });

  it("컷 저장 공간이 부족하면 대본과 이전 계획을 유지하고 재시도 때 한 번만 추가한다", async () => {
    showSuite();
    await open();
    fill("한 화 기본 컷 수", "12");
    preview();
    fireEvent.click(button("대본 3편 추가"));
    const scripts = stored();
    const before = read();
    const apply = "3편 · 36컷을 계획에 추가";
    const write = failWrites(panelKey);
    fireEvent.click(button(apply));
    write.mockRestore();
    expect(screen.getByText(/컷 계획을 저장하지 못했어요\. 대본은 남아 있어요/u)).toBeTruthy();
    expect(screen.getByText(/목표 컷 수를 줄이거나 한 화씩/u)).toBeTruthy();
    expect(screen.queryByText("여러 화 컷 추가 취소")).toBeNull();
    expect(read()).toEqual(before);
    expect(stored()).toEqual(scripts);
    fireEvent.click(button(apply));
    expect(read()).toHaveLength(before.length + 36);
    expect(read().slice(0, before.length)).toEqual(before);
    expect(stored()).toEqual(scripts);
    expect(screen.queryByText(apply)).toBeNull();
    expect(screen.queryByText(/컷 계획을 저장하지 못했어요/u)).toBeNull();
    expect(button("여러 화 컷 추가 취소")).toBeTruthy();
  });

  it.each(["삭제", "손상", "변경", "로그인 변경"])("%s 후 이미 열린 화면에서 컷을 추가해도 새 상태를 지킨다", async reason => {
    showSuite();
    await open();
    fill("한 화 기본 컷 수", "12");
    preview();
    fireEvent.click(button("대본 3편 추가"));
    const scripts = stored();
    if (reason === "삭제") localStorage.removeItem(panelKey);
    if (reason === "손상") localStorage.setItem(panelKey, "{");
    if (reason === "변경") {
      const state = readStudioProjectFeatureSuite(localStorage, projectId);
      if (!state) throw new Error("기존 컷이 필요해요.");
      localStorage.setItem(panelKey, JSON.stringify({ ...state, storyBeats: state.storyBeats.slice(0, 1) }));
    }
    if (reason === "로그인 변경") vi.spyOn(auth, "getAuthSessionRevision").mockReturnValue(auth.getAuthSessionRevision() + 1);
    const now = localStorage.getItem(panelKey);
    fireEvent.click(button("3편 · 36컷을 계획에 추가"));
    expect(screen.getByText(/컷 계획을 저장하지 못했어요/u)).toBeTruthy();
    expect(localStorage.getItem(panelKey)).toBe(now);
    expect(stored()).toEqual(scripts);
  });

  it("손상된 컷 계획은 그대로 두고 원래 대본을 계속 읽을 수 있다", () => {
    localStorage.setItem(panelKey, "{");
    showSuite();
    expect(screen.getByText(/기존 컷 계획을 읽지 못했어요/u)).toBeTruthy();
    expect(localStorage.getItem(panelKey)).toBe("{");
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "대본" }).value).toBe(original.body);
  });

  it("한 편만 가져와도 시즌에서 정한 컷 수와 회차 번호가 남는다", async () => {
    const state = ensureStudioProjectPlanning(localStorage, projectId);
    const first = state.plans[0];
    if (!first) throw new Error("첫 기획이 필요해요.");
    const draft = { episodeNumber: 2, targetCutCount: 60, title: "무전기", body: "해나가 고개를 든다." };
    appendStudioEpisodeDraft(localStorage, state, first, [draft]);
    show();
    fireEvent.click(button("다음 화 초안 만들기"));
    fireEvent.click(await screen.findByRole("button", { name: "이 기획으로 대본 만들기" }));
    fireEvent.click(button("새 회차로 추가"));
    expect(stored().chapters[1]).toMatchObject({ targetCutCount: 60, episodeNumber: 2 });
    expect(screen.getByLabelText<HTMLInputElement>("이 대본으로 만들 컷 수").value).toBe("60");
  });

  it("일부만 분석한 긴 대본은 기존 컷 교체와 내보내기를 막는다", () => {
    showSuite();
    const before = read();
    fill("회차 상태", "draft");
    fill("대본", "불빛이 깜빡인다. ".repeat(180) + "지우: “마지막 대사.”");
    expect(screen.getByText(/대본 뒷부분이 컷 계획에서 빠져요/u)).toBeTruthy();
    expect(screen.getByText("새 컷 계획으로 교체").closest("button")?.disabled).toBe(true);
    expect(screen.getByText("Writer Room JSON").closest("button")?.disabled).toBe(true);
    expect(read()).toEqual(before);
    expect(stored().chapters[0]?.body).toContain("마지막 대사.");
  });

  it("다른 화면에서 돌아오면 쓰던 회차와 입력을 복원하되 취소 후에는 지운다", async () => {
    const view = show();
    await open();
    fill("회차별 사건", "승강장이 흔들린다.");
    preview();
    fireEvent.click(button("3화 편집"));
    fill("회차별 대본", "다시 만나자.");
    fill("이 화의 목표 컷 수", "27");
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
    view.unmount();
    expect(stored()).toEqual(initial);
    const other = render(<StudioStoryDevelopmentPanel projectId="separate" focused onApplyBeats={vi.fn()} />);
    await open();
    expect(screen.queryByDisplayValue("다시 만나자.")).toBeNull();
    other.unmount();
    show();
    await open();
    expect(button("3화 편집").getAttribute("aria-pressed")).toBe("true");
    expect(script().value).toBe("다시 만나자.");
    expect(screen.getByLabelText<HTMLInputElement>("이 화의 목표 컷 수").value).toBe("27");
    fireEvent.click(button("취소"));
    fireEvent.click(button("버리고 닫기"));
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
    await open();
    expect(screen.queryByDisplayValue("다시 만나자.")).toBeNull();
    expect(stored()).toEqual(initial);
  });

  it("두 작품을 번갈아 써도 다른 작품의 미저장 초안과 이탈 경고를 유지한다", async () => {
    const warn = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    const first = show();
    await open();
    preview();
    fill("회차별 대본", "A 작품에만 쓴 문장");
    first.unmount();
    expect(warn()).toBe(true);
    const other = () => render(<StudioStoryDevelopmentPanel projectId="other" focused onApplyBeats={vi.fn()} />);
    const second = other();
    await open();
    fill("회차별 사건", "B 작품의 세 번째 사건");
    second.unmount();
    const restored = show();
    await open();
    expect(script().value).toBe("A 작품에만 쓴 문장");
    fireEvent.click(button("다시 설정"));
    fireEvent.click(button("버리고 다시 설정"));
    restored.unmount();
    const reset = show();
    await open();
    expect(screen.queryByDisplayValue("A 작품에만 쓴 문장")).toBeNull();
    expect(screen.queryByDisplayValue("B 작품의 세 번째 사건")).toBeNull();
    expect(warn()).toBe(true);
    reset.unmount();
    other();
    await open();
    expect(screen.getByDisplayValue("B 작품의 세 번째 사건")).toBeTruthy();
    fireEvent.click(button("취소"));
    fireEvent.click(button("버리고 닫기"));
    expect(warn()).toBe(false);
    expect(stored()).toEqual(initial);
  });

  it("다른 탭에서 100편을 채워도 내 초안을 다시 열어 읽고 버릴 수 있다", async () => {
    const chapters = Array.from({ length: 99 }, (_, i) => ({ ...original, id: `ch-${i}`, title: `${i + 1}화` }));
    localStorage.setItem(key, JSON.stringify({ ...initial, chapters }));
    const page = show();
    await open();
    preview();
    fill("회차별 대본", "다른 탭과 겹친 100화");
    page.unmount();
    const latest = { ...initial, chapters: [...chapters, { ...original, id: "other", title: "100화" }] };
    localStorage.setItem(key, JSON.stringify(latest));
    show();
    fireEvent.click(button("작성 중인 초안 보기"));
    expect((await screen.findByLabelText<HTMLTextAreaElement>("회차별 대본")).value).toBe("다른 탭과 겹친 100화");
    expect(button("대본 1편 추가").disabled).toBe(true);
    fireEvent.click(button("취소"));
    fireEvent.click(button("버리고 닫기"));
    expect(button("여러 화 미리 짜기").disabled).toBe(true);
    expect(stored()).toEqual(latest);
  });

  it("기준 대본이 바뀌어도 잠시 뺀 회차를 포함해 모두 복사할 수 있다", async () => {
    const page = show();
    await open();
    preview();
    fireEvent.click(button("4화 편집"));
    fill("회차별 대본", "보관해 둔 마지막 대사.");
    fireEvent.click(screen.getByText("편수 조절"));
    fill("전체 편수", "1");
    fireEvent.click(button("편수 적용"));
    page.unmount();
    const latest = { ...initial, chapters: [{ ...original, title: "제목 수정" }] };
    localStorage.setItem(key, JSON.stringify(latest));
    show();
    await open();
    expect(button("대본 1편 추가").disabled).toBe(true);
    expect(screen.getByText(/빼 둔 2편도 함께 복사/u)).toBeTruthy();
    fireEvent.click(button("초안 3개 모아 보기"));
    expect(screen.getByLabelText<HTMLTextAreaElement>("모아 둔 초안").value).toContain("보관해 둔 마지막 대사.");
    expect(stored()).toEqual(latest);
  });

  it("복원한 선택에 해당하는 기획이 사라지면 확인 전에는 자동 대본으로 바꾸지 않는다", async () => {
    const state = ensureStudioProjectPlanning(localStorage, projectId);
    const source = state.plans[0];
    if (!source) throw new Error("첫 기획이 필요합니다.");
    const second = { ...source, id: "plan-b", episodeId: "episode-b", episodeNumber: 2, synopsis: "먼저 고른 기획" };
    writeStudioProjectPlanning(localStorage, { ...state, plans: [source, second] });
    const page = show();
    await open();
    fireEvent.click(button("기획이 하나인 회차 모두 선택"));
    page.unmount();
    writeStudioProjectPlanning(localStorage, state);
    show();
    await open();
    expect(button("전개와 대본 미리보기").disabled).toBe(true);
    expect(screen.getByText(/2화에 선택한 기획을 찾을 수 없어요/u)).toBeTruthy();
    fireEvent.click(button("2화 기획 선택 해제"));
    preview();
    expect(script().value).not.toContain(second.synopsis);
    expect(stored()).toEqual(initial);
  });

  it("같은 제목을 구별하고 확정한 회차에서 컷 수를 되돌려 묶음을 추가하고 취소한다", async () => {
    showSuite();
    const before = read();
    await open();
    fill("추가할 회차 수", "2");
    fill("한 화 기본 컷 수", "1");
    preview();
    fill("초안 제목", "귀환");
    fireEvent.click(button("3화 편집"));
    fill("초안 제목", "귀환");
    fill("이 화의 목표 컷 수", "2");
    fireEvent.click(button("대본 2편 추가"));
    expect(stored().chapters.slice(1).map(item => item.title)).toEqual(["귀환", "귀환"]);
    expect(button(/^3화 · 귀환 /u)).toBeTruthy();
    fireEvent.click(button(/^2화 · 귀환 /u));
    const body = screen.getByLabelText<HTMLTextAreaElement>("대본").value;
    const apply = "2편 · 3컷을 계획에 추가";
    fill("대본", body + "\n장면 2 — 대합실\n비가 내린다.");
    fireEvent.click(button(apply));
    expect(screen.getByText(/‘2화 · 귀환’의 장면 수/u)).toBeTruthy();
    expect(read()).toEqual(before);
    fill("대본", body);
    fill("회차 상태", "locked");
    fill("이 대본으로 만들 컷 수", "2");
    expect(button(apply).disabled).toBe(true);
    expect(screen.queryByText(/바뀐 목표 컷 수를 먼저 저장/u)).toBeNull();
    fireEvent.click(button("저장한 1컷으로 되돌리기"));
    expect(button(apply).disabled).toBe(false);
    fireEvent.click(button(apply));
    expect(read()).toHaveLength(before.length + 3);
    fireEvent.click(button("여러 화 컷 추가 취소"));
    expect(read()).toEqual(before);
    expect(stored().chapters[1]).toMatchObject({ title: "귀환", status: "locked", targetCutCount: 1, body });
  });

  it("다시 로그인한 계정으로 이전 세션의 대본을 저장하지 않는다", async () => {
    const revision = auth.getAuthSessionRevision();
    const session = vi.spyOn(auth, "getAuthSessionRevision").mockReturnValue(revision);
    show();
    await open();
    preview();
    session.mockReturnValue(revision + 1);
    act(() => { for (const notify of auth.listeners) notify(null); });
    expect(screen.getByText(/로그인 상태가 바뀌었어요/u)).toBeTruthy();
    expect(screen.queryByText("대본 3편 추가")).toBeNull();
    expect(stored()).toEqual(initial);
  });
});
