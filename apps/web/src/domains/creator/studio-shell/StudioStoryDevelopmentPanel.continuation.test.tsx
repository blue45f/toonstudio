// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n";
import * as clipboard from "@/shared/lib/copy-text";
import { createStudioStoryDevelopmentDocument, storyDevelopmentStorageKey } from "../planning/story-adaptation";
import {
  ensureStudioProjectPlanning, studioPlanningStorageKey, writeStudioProjectPlanning,
} from "../planning/studio-planning-store";
import { readStudioProjectFeatureSuite, updateStudioProjectFeatureSuite } from "../project/project-feature-suite-store";
import { StudioStoryDevelopmentPanel } from "./StudioStoryDevelopmentPanel";
import { StudioProjectFeatureSuitePanel } from "./StudioProjectFeatureSuitePanel";

const projectId = "script-continuation";
const key = storyDevelopmentStorageKey(projectId);
const original = { id: "chapter-1", title: "1화 · 불빛", body: "안개가 걷힌다. 등대가 꺼진다.", status: "locked" };
const initial = { ...createStudioStoryDevelopmentDocument(), chapters: [original] };
const ai = vi.hoisted(() => vi.fn());
vi.mock("../workspace/server-ai-client", () => ({ completeAutomaticFreeText: ai }));
const button = (name: string) => screen.getByRole("button", { name });
const show = () => render(<StudioStoryDevelopmentPanel projectId={projectId} focused onApplyBeats={vi.fn()} />);
const script = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "대본" });
const open = async () => {
  fireEvent.click(button("다음 화 초안 만들기"));
  return screen.findByRole("region", { name: "다음 화 초안" });
};
async function preview() {
  const region = await open();
  fireEvent.change(within(region).getByRole("textbox", { name: /다음 화에 담을 일/u }), { target: { value: "해나가 신호를 보낸다." } });
  fireEvent.click(button("반전"));
  fireEvent.click(button("초안 미리보기"));
  return screen.findByRole<HTMLTextAreaElement>("textbox", { name: "초안 대본" });
}

function preparePlans() {
  const planning = ensureStudioProjectPlanning(localStorage, projectId);
  const first = planning.plans[0]!;
  const approved = { ...first, episodeNumber: 2, id: "plan-blue", episodeId: "blue", title: "불빛", synopsis: "등대가 꺼진다.", status: "approved" as const };
  const draft = { ...first, episodeNumber: 2, id: "plan-green", episodeId: "green", title: "불빛", synopsis: "등대가 켜진다.", status: "draft" as const };
  const save = (...plans: typeof first[]) => writeStudioProjectPlanning(localStorage, {
    ...planning, plans: [first, ...plans], season: { ...planning.season, episodeOrder: [first, ...plans].map(item => item.episodeId) },
  });
  return { approved, draft, save, read: () => localStorage.getItem(studioPlanningStorageKey(projectId)) };
}

beforeEach(() => {
  useI18n.getState().setLang("ko");
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem(key, JSON.stringify(initial));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); ai.mockReset(); window.localStorage.clear(); window.sessionStorage.clear(); });

describe("내 대본에서 이어 쓰기", () => {
  it("같은 번호와 제목의 여러 기획은 직접 선택하고 선택한 회차만 대본에 연결한다", async () => {
    const { approved, draft, save, read } = preparePlans();
    save(approved, { ...draft, id: "hidden", episodeId: "hidden", status: "archived" }, draft);
    const before = read();
    show();
    const region = await open();
    const select = within(region).getByRole<HTMLSelectElement>("combobox", { name: "가져올 기획" });
    expect(select.value).toBe("");
    expect(button("이 기획으로 대본 만들기").hasAttribute("disabled")).toBe(true);
    expect(Array.from(select.options).map(o => o.value)).toEqual(["", "blue", "green"]);
    expect(select.options[1]?.textContent).toContain("승인");
    expect(select.options[2]?.textContent).toContain("초안");
    fireEvent.change(select, { target: { value: draft.episodeId } });
    const selected = within(region).getByLabelText<HTMLTextAreaElement>("선택한 기획");
    expect(selected.readOnly).toBe(true);
    expect(selected.value).toBe(draft.synopsis);
    fireEvent.click(button("이 기획으로 대본 만들기"));
    const body = screen.getByLabelText<HTMLTextAreaElement>("초안 대본").value;
    expect(body).toContain(draft.synopsis);
    expect(body).not.toContain(approved.synopsis);
    fireEvent.click(button("새 회차로 추가"));
    expect(script().value).toBe(body);
    expect(JSON.parse(localStorage.getItem(key) ?? "null").chapters).toEqual([
      original, expect.objectContaining({ episodeId: draft.episodeId, body, status: "draft" }),
    ]);
    expect(read()).toBe(before);
    expect(ai).not.toHaveBeenCalled();
  });

  it.each(["후보 추가", "선택본 수정", "선택본 보관", "언어 왕복"])("기획을 가져온 뒤 %s 시 편집한 대본과 다른 탭의 기획을 함께 지킨다", async change => {
    const { approved, draft, save, read } = preparePlans();
    if (change === "후보 추가") save(draft);
    else save(approved, draft);
    show();
    const region = await open();
    if (change !== "후보 추가") fireEvent.change(within(region).getByLabelText("가져올 기획"), { target: { value: draft.episodeId } });
    else expect(within(region).queryByLabelText("가져올 기획")).toBeNull();
    fireEvent.click(button("이 기획으로 대본 만들기"));
    const edited = "도윤이 옥상 문을 연다.";
    fireEvent.change(screen.getByLabelText("초안 대본"), { target: { value: edited } });
    if (change === "후보 추가") save(draft, approved);
    else if (change === "선택본 보관") save(approved, { ...draft, status: "archived" });
    else save(approved, { ...draft, synopsis: "새벽이 온다." });
    if (change === "언어 왕복") {
      act(() => { useI18n.getState().setLang("en"); });
      act(() => { useI18n.getState().setLang("ko"); });
    }
    const storedPlan = read();
    fireEvent.click(button("새 회차로 추가"));
    expect(screen.getByRole("alert").textContent).toContain("기획이 바뀌었어요");
    expect(screen.getByLabelText<HTMLTextAreaElement>("초안 대본").value).toBe(edited);
    expect(read()).toBe(storedPlan);
    expect(JSON.parse(localStorage.getItem(key) ?? "null").chapters).toEqual([original]);
  });

  it("원하는 마지막 한 줄을 정해 세 전개를 비교하고 선택한 대본만 추가한다", async () => {
    show();
    const region = await open();
    const line = "도윤: “무전기를 끄지 마.”";
    fireEvent.change(within(region).getByRole("textbox", { name: /다음 화에 담을 일/u }), { target: { value: line } });
    const pin = within(region).getByRole("switch", { name: /마지막 줄로 이번 화 끝내기/u });
    expect(pin.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(pin);
    expect(pin.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(button("초안 미리보기"));
    const bodies = new Set<string>();
    for (const name of ["단서 추적", "반전", "마음의 변화"]) {
      fireEvent.click(button(name));
      const body = screen.getByLabelText<HTMLTextAreaElement>("초안 대본").value;
      expect(body.endsWith(line)).toBe(true);
      expect(body.split(line)).toHaveLength(2);
      bodies.add(body);
    }
    expect(bodies.size).toBe(3);
    fireEvent.click(button("새 회차로 추가"));
    expect(script().value.endsWith(line)).toBe(true);
    expect(JSON.parse(localStorage.getItem(key) ?? "null").chapters).toEqual([original, expect.objectContaining({ body: script().value })]);
    expect(ai).not.toHaveBeenCalled();
  });

  it("여러 사건의 기본 결말을 끈 뒤에는 글을 더 써도 작가의 선택을 지킨다", async () => {
    show();
    const region = await open();
    const typeEvents = (value: string) => fireEvent.change(
      within(region).getByRole("textbox", { name: /다음 화에 담을 일/u }), { target: { value } },
    );
    const first = "흰 봉투를 받는다.";
    const last = "안에서 열쇠가 떨어진다.";
    typeEvents(first + "\n\n" + last);
    const pin = within(region).getByRole("switch", { name: /마지막 줄로 이번 화 끝내기/u });
    expect(pin.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(pin);
    typeEvents(first + "\n봉투를 뒤집는다.\n" + last);
    expect(pin.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(button("초안 미리보기"));
    const draft = screen.getByLabelText<HTMLTextAreaElement>("초안 대본").value;
    expect(draft).toContain(last);
    expect(draft.endsWith(last)).toBe(false);
    fireEvent.click(button("초안 버리고 다시 설정"));
    typeEvents("");
    typeEvents(first + "\n" + last);
    expect(within(region).getByRole("switch").getAttribute("aria-checked")).toBe("true");
  });

  it("기준 대본이 바뀐 뒤에도 방향별 최신 초안을 모두 확인하고 복사한다", async () => {
    const copy = vi.spyOn(clipboard, "copyText").mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    localStorage.setItem(key, JSON.stringify({ ...initial, chapters: [{ ...original, status: "draft" }] }));
    show();
    const draft = await preview();
    fireEvent.change(draft, { target: { value: "덮어쓰기 전 문장" } });
    fireEvent.click(button("단서 추적"));
    fireEvent.change(screen.getByLabelText("새 회차 제목"), { target: { value: "사라진 등대" } });
    fireEvent.change(draft, { target: { value: "불빛이 꺼진다.\n\n세 번 울린다." } });
    fireEvent.click(button("반전"));
    fireEvent.change(draft, { target: { value: "등대 불빛의 주인은 나였다." } });
    fireEvent.change(script(), { target: { value: "파도가 거세진다." } });
    expect(button("새 회차로 추가").hasAttribute("disabled")).toBe(true);
    expect(copy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("초안 2개 모아 보기"));
    const all = screen.getByLabelText<HTMLTextAreaElement>("모아 둔 초안");
    expect(all.readOnly).toBe(true);
    expect(all.value).toContain("사라진 등대");
    expect(all.value).toContain("불빛이 꺼진다.\n\n세 번 울린다.");
    expect(all.value.match(/등대 불빛의 주인은 나였다\./gu)).toHaveLength(1);
    expect(all.value).not.toContain("덮어쓰기 전 문장");
    expect(all.value).not.toContain("파도가 거세진다.");
    fireEvent.click(button("초안 모두 복사"));
    expect(await screen.findByText(/직접 복사해 주세요/u)).toBeDefined();
    expect(all.selectionEnd - all.selectionStart).toBe(all.value.length);
    fireEvent.click(button("초안 모두 복사"));
    expect(await screen.findByText("초안 2개를 복사했어요.")).toBeDefined();
    expect(copy).toHaveBeenCalledWith(all.value, expect.any(AbortSignal));
    expect(JSON.parse(localStorage.getItem(key) ?? "null").chapters).toHaveLength(1);
    expect(ai).not.toHaveBeenCalled();
  });

  it("확정 회차를 보존하고 미리보기에서 고친 새 대본을 추가해 다시 연다", async () => {
    const view = show();
    expect(script().readOnly).toBe(true);
    const draft = await preview();
    expect(draft.value).toContain("등대가 꺼진다.");
    expect(draft.value).toContain("해나가 신호를 보낸다.");
    const body = draft.value + "\n바다에서 답신이 온다.";
    fireEvent.change(draft, { target: { value: body } });
    fireEvent.change(screen.getByLabelText("새 회차 제목"), { target: { value: "2화 · 답신" } });
    expect(JSON.parse(localStorage.getItem(key) ?? "null").chapters).toEqual([original]);
    expect(ai).not.toHaveBeenCalled();
    fireEvent.click(button("새 회차로 추가"));
    expect(script().value).toBe(body);
    expect(script().readOnly).toBe(false);
    view.unmount();
    show();
    expect(script().value).toBe(body);
    expect(JSON.parse(localStorage.getItem(key) ?? "null").chapters).toEqual([
      original, expect.objectContaining({ title: "2화 · 답신", status: "draft", body }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: /^1화 · 불빛/u }));
    expect(script().value).toBe(original.body);
  });

  it("다음 화를 취소하거나 저장에 실패해도 원문을 지키고 재시도 뒤 작품과 회차 메타데이터를 보존한다", async () => {
    const metadata = { authorNotes: ["등대 복선", "외전용"], cover: { crop: [0, 12, 64, 80] } };
    const first = { ...original, episodeId: "ep-1", annotations: [{ line: 1, text: "수정 금지" }] };
    const raw = JSON.stringify({ ...initial, metadata, chapters: [first] }, null, 2);
    localStorage.setItem(key, raw);
    const view = show();
    await preview();
    fireEvent.click(button("취소"));
    expect(localStorage.getItem(key)).toBe(raw);

    const draft = await preview();
    const body = draft.value + "\n해나: 여기는 등대야.";
    fireEvent.change(draft, { target: { value: body } });
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("quota"); });
    fireEvent.click(button("새 회차로 추가"));
    expect(localStorage.getItem(key)).toBe(raw);
    expect(draft.value).toBe(body);
    write.mockRestore();

    fireEvent.click(button("새 회차로 추가"));
    view.unmount();
    show();
    expect(script().value).toBe(body);
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    expect(saved.metadata).toEqual(metadata);
    expect(saved.chapters).toEqual([first, expect.objectContaining({ body, status: "draft" })]);
    expect(saved.chapters[1]).not.toHaveProperty("annotations");
    expect(ai).not.toHaveBeenCalled();
  });

  it("탭에서는 보던 회차를 유지하고 새로 열면 마지막으로 저장한 대본부터 보여 준다", async () => {
    const view = show();
    const body = (await preview()).value;
    fireEvent.click(button("새 회차로 추가"));
    const saved = localStorage.getItem(key);
    fireEvent.click(screen.getByRole("button", { name: /^1화 · 불빛/u }));
    view.unmount();
    const sameTab = show();
    expect(script().value).toBe(original.body);
    expect(localStorage.getItem(key)).toBe(saved);
    sameTab.unmount();
    sessionStorage.clear();
    show();
    expect(script().value).toBe(body);
    expect(localStorage.getItem(key)).toBe(saved);
  });

  it("탭에서 보던 회차가 없으면 마지막으로 고친 2화를 열고 삭제한 뒤에는 1화를 연다", () => {
    const second = { ...original, id: "light", title: "2화 · 답신", body: "무전기가 울린다.", status: "draft" };
    const third = { ...second, id: "boat", title: "3화 · 배", body: "배가 떠난다." };
    localStorage.setItem(key, JSON.stringify({ ...initial, chapters: [original, second, third], lastEditedChapterId: third.id }));
    const view = show();
    expect(script().value).toBe(third.body);
    fireEvent.click(screen.getByRole("button", { name: /^2화 · 답신/u }));
    fireEvent.change(script(), { target: { value: "파도 소리 뒤로 목소리가 들린다." } });
    view.unmount();
    sessionStorage.setItem(key + ":chapter", "missing");
    const reopened = show();
    expect(script().value).toBe("파도 소리 뒤로 목소리가 들린다.");
    fireEvent.click(button("회차 삭제"));
    fireEvent.click(button("대본만 삭제"));
    reopened.unmount();
    sessionStorage.clear();
    show();
    expect(script().value).toBe(original.body);
    expect(JSON.parse(localStorage.getItem(key) ?? "null")).not.toHaveProperty("lastEditedChapterId");
  });

  it("없는 회차를 가리키는 저장 기록은 무시하고 원래 대본을 그대로 연다", () => {
    const saved = JSON.stringify({ ...initial, lastEditedChapterId: "missing" });
    localStorage.setItem(key, saved);
    show();
    expect(script().value).toBe(original.body);
    expect(script().readOnly).toBe(true);
    expect(localStorage.getItem(key)).toBe(saved);
  });

  it("탭 저장소를 읽지 못해도 작품에 남아 있는 마지막 대본을 연다", () => {
    const second = { ...original, id: "light", title: "2화 · 답신", body: "두 번 깜빡인다." };
    localStorage.setItem(key, JSON.stringify({ ...initial, chapters: [original, second], lastEditedChapterId: second.id }));
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => { throw new Error("blocked"); });
    show();
    expect(script().value).toBe(second.body);
  });

  it("전개별로 고친 제목과 본문을 이 창에서만 보관하고 고른 한 편만 추가한다", async () => {
    show();
    const draft = await preview();
    const title = screen.getByLabelText<HTMLInputElement>("새 회차 제목");
    const first = draft.value + "\n등대 위에서 누군가 손을 흔든다.";
    fireEvent.change(draft, { target: { value: first } });
    fireEvent.change(title, { target: { value: "2화 · 불빛의 주인" } });
    fireEvent.click(button("단서 추적"));
    expect(draft.value).toContain("해나가 신호를 보낸다.");
    expect(draft.value).not.toContain("손을 흔든다.");
    fireEvent.change(draft, { target: { value: "바닥에 작은 발자국이 있다." } });
    fireEvent.click(button("마음의 변화"));
    expect(draft.value).toContain("해나가 신호를 보낸다.");
    fireEvent.click(button("반전"));
    expect(title.value).toBe("2화 · 불빛의 주인");
    expect(draft.value).toBe(first);
    fireEvent.click(button("단서 추적"));
    expect(draft.value).toBe("바닥에 작은 발자국이 있다.");
    expect(ai).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(key) ?? "null").chapters).toEqual([original]);
    fireEvent.click(button("새 회차로 추가"));
    expect(JSON.parse(localStorage.getItem(key) ?? "null").chapters).toEqual([
      original, expect.objectContaining({ body: "바닥에 작은 발자국이 있다." }),
    ]);
  });

  it.each(["other", undefined])("다른 회차나 미지정 컷(%s)을 건너뛰어 대사를 앞으로 옮기지 않는다", async other => {
    updateStudioProjectFeatureSuite(localStorage, projectId, current => {
      const first = { ...current.storyBeats[0]!, sourceChapterId: original.id, summary: "문을 연다.", dialogue: "", order: 0 };
      const middle = { ...first, id: "middle", order: 1, sourceChapterId: other, summary: "낯선 손", dialogue: "기다려." };
      const reaction = { ...first, id: "pause", order: 2, kind: "reaction" as const, suggestedReaction: "한숨", summary: "한숨" };
      const answer = { ...first, id: "answer", order: 3, summary: "멈춘다." };
      const last = { ...first, id: "end", order: 4, summary: "목소리", dialogue: "이 문을 열면 다시는 돌아올 수 없어." };
      return { ...current, storyBeats: [first, middle, reaction, answer, last] };
    });
    const read = () => readStudioProjectFeatureSuite(localStorage, projectId)!.storyBeats;
    const before = read();
    render(<StudioProjectFeatureSuitePanel projectId={projectId} section="story" view="script" locale="ko" focusedStory />);
    fireEvent.click(await screen.findByRole("button", { name: "컷 수 조절" }));
    const count = screen.getByLabelText<HTMLInputElement>("현재 계획의 목표 컷 수");
    expect(count.min).toBe("2");
    fireEvent.change(count, { target: { value: "1" } });
    expect(button("컷 수 적용").hasAttribute("disabled")).toBe(true);
    fireEvent.change(count, { target: { value: "2" } });
    fireEvent.click(button("컷 수 적용"));
    expect(read().map(beat => beat.summary)).toEqual(["문을 연다.", "낯선 손", "멈춘다.\n목소리"]);
    expect(read()[1]).toEqual(before[1]);
    expect(read().at(-1)?.dialogue).toBe(before.at(-1)?.dialogue);
    fireEvent.click(button("컷 수 조절 취소"));
    expect(read()).toEqual(before);
  });

  it("기준 대본이 바뀌면 다른 방향으로 옮겨도 오래된 초안을 저장할 수 없다", async () => {
    const editable = { ...original, status: "draft" };
    localStorage.setItem(key, JSON.stringify({ ...initial, chapters: [editable] }));
    show();
    const draft = await preview();
    const before = draft.value;
    fireEvent.change(script(), { target: { value: "파도가 거세진다." } });
    expect(button("단서 추적").hasAttribute("disabled")).toBe(true);
    fireEvent.click(button("단서 추적"));
    expect(draft.value).toBe(before);
    expect(button("새 회차로 추가").hasAttribute("disabled")).toBe(true);
    expect(JSON.parse(localStorage.getItem(key) ?? "null").chapters).toHaveLength(1);
  });

  it("다른 탭에서 원문을 바꾼 뒤에는 저장본과 편집 중인 초안을 모두 보존한다", async () => {
    show();
    const draft = await preview();
    const other = JSON.stringify({ ...initial, synopsis: "다른 탭의 줄거리" });
    localStorage.setItem(key, other);
    fireEvent.click(button("새 회차로 추가"));
    expect(screen.getByRole("alert").textContent).toContain("새 회차를 저장하지 못했어요");
    expect(localStorage.getItem(key)).toBe(other);
    expect(draft.isConnected).toBe(true);
    expect(script().value).toBe(original.body);
  });

  it("할당량 실패 후 선택을 유지하고 다시 눌러 한 회차만 저장한다", async () => {
    show();
    const draft = await preview();
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    fireEvent.click(button("새 회차로 추가"));
    expect(draft.isConnected).toBe(true);
    expect(script().value).toBe(original.body);
    write.mockRestore();
    fireEvent.click(button("새 회차로 추가"));
    expect(JSON.parse(localStorage.getItem(key) ?? "null").chapters).toHaveLength(2);
  });

  it("AI 요청 취소 후 도착한 초안은 무시하며 원고와 선택 회차를 유지한다", async () => {
    show();
    const response = Promise.withResolvers<{ ok: true; data: { content: string } }>();
    ai.mockReturnValueOnce(response.promise);
    await open();
    fireEvent.click(button("AI로 이어 쓰기"));
    await vi.waitFor(() => expect(ai).toHaveBeenCalledOnce());
    const signal: AbortSignal = ai.mock.calls[0]?.[2];
    fireEvent.click(button("AI 요청 중단"));
    expect(signal.aborted).toBe(true);
    response.resolve({ ok: true, data: { content: JSON.stringify({ title: "늦은 응답", body: "장면 1 — 밤\n밤이다.\n장면 2 — 낮\n낮이다." }) } });
    await response.promise;
    expect(screen.queryByLabelText("초안 대본")).toBeNull();
    expect(script().value).toBe(original.body);
    expect(JSON.parse(localStorage.getItem(key) ?? "null").chapters).toHaveLength(1);
  });

  it("화자가 없는 대본도 적어 둔 중심인물을 세 방향에 쓰고 다시 설정할 때 그 이름을 남긴다", async () => {
    show();
    const region = await open();
    const lead = () => within(region).getByRole<HTMLInputElement>("textbox", { name: /중심인물/u });
    fireEvent.change(lead(), { target: { value: "소연" } });
    fireEvent.click(button("초안 미리보기"));
    for (const name of ["단서 추적", "마음의 변화", "반전"]) {
      fireEvent.click(button(name));
      expect(screen.getByLabelText<HTMLTextAreaElement>("초안 대본").value).toContain("소연은 ");
    }
    fireEvent.click(button("초안 모두 버리고 다시 설정"));
    expect(lead().value).toBe("소연");
    expect(ai).not.toHaveBeenCalled();
    expect(script().value).toBe(original.body);
  });

  it("AI에 로그인이 필요해도 적어 둔 사건으로 기기에서 계속 쓴다", async () => {
    ai.mockResolvedValueOnce({ ok: false, code: "login_required", error: "sign in" });
    show();
    const region = await open();
    fireEvent.change(within(region).getByRole("textbox", { name: /다음 화에 담을 일/u }), { target: { value: "등대가 다시 켜진다." } });
    fireEvent.click(button("AI로 이어 쓰기"));
    expect((await screen.findByRole("alert")).textContent).toContain("로그인");
    fireEvent.click(button("초안 미리보기"));
    expect((await screen.findByLabelText<HTMLTextAreaElement>("초안 대본")).value).toContain("등대가 다시 켜진다.");
    expect(ai).toHaveBeenCalledOnce();
    expect(script().value).toBe(original.body);
  });

  it("AI가 준 대본도 직접 확인하기 전에는 추가하지 않는다", async () => {
    const body = "장면 1 — 바다\n달빛이 비친다.\n장면 2 — 해변\n발자국이 남았다.";
    ai.mockResolvedValueOnce({ ok: true, data: { content: JSON.stringify({ title: "2화", body }) } });
    show();
    await open();
    fireEvent.click(button("AI로 이어 쓰기"));
    expect((await screen.findByLabelText<HTMLTextAreaElement>("초안 대본")).value).toBe(body);
    expect(screen.queryByRole("group", { name: "전개 방향" })).toBeNull();
    expect(ai).toHaveBeenCalledOnce();
    expect(JSON.parse(localStorage.getItem(key) ?? "null").chapters).toHaveLength(1);
    fireEvent.click(button("취소"));
    expect(script().value).toBe(original.body);
  });

  it("회차 식별자가 겹친 저장본을 일부만 읽어 덮어쓰지 않는다", () => {
    const damaged = JSON.stringify({ ...initial, chapters: [original, { ...original, title: "두 번째 원고" }] });
    localStorage.setItem(key, damaged);
    show();
    expect(screen.getByRole("alert").textContent).toContain("대본을 저장하지 못했어요");
    fireEvent.change(script(), { target: { value: "새로 입력한 대본" } });
    fireEvent.click(button("저장 다시 시도"));
    expect(localStorage.getItem(key)).toBe(damaged);
  });

  it("계획이 없는 회차에서는 그 대본의 목표 컷 수로 이동하고 다른 화의 컷은 건드리지 않는다", async () => {
    render(<StudioProjectFeatureSuitePanel projectId={projectId} section="story" view="script" locale="ko" focusedStory />);
    await screen.findByRole("button", { name: "컷 수 조절" });
    const read = () => readStudioProjectFeatureSuite(localStorage, projectId)?.storyBeats ?? [];
    const before = read();
    await preview();
    fireEvent.click(button("새 회차로 추가"));
    expect(screen.queryByRole("button", { name: "컷 수 조절" })).toBeNull();
    expect(button("작품 전체 컷 수 조절")).toBeDefined();
    fireEvent.click(button("이 회차 컷 나누기"));
    const target = screen.getByLabelText("이 대본으로 만들 컷 수");
    expect(target.closest("details")?.open).toBe(true);
    expect(document.activeElement).toBe(target);
    fireEvent.change(target, { target: { value: "9" } });
    expect(read()).toEqual(before);
    fireEvent.click(button("기존 계획 뒤에 추가"));
    const after = read();
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after).toHaveLength(before.length + 9);
    expect(screen.queryByRole("button", { name: "이 회차 컷 나누기" })).toBeNull();
    fireEvent.click(button("컷 수 조절"));
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "조절할 범위" }).value).toBe("chapter");
    const current = screen.getByLabelText<HTMLInputElement>("현재 계획의 목표 컷 수");
    expect(current.value).toBe("9");
    fireEvent.change(current, { target: { value: "6" } });
    const changes = within(screen.getByRole("region", { name: "현재 컷 계획 조절" }));
    expect(changes.getByText(/컷 반응 정리/u)).toBeDefined();
    expect(read()).toEqual(after);
  });

  it("새 회차를 기존 계획 뒤에 붙인 다음 그 회차만 늘리고 창을 닫았다 열어도 되돌린다", async () => {
    render(<StudioProjectFeatureSuitePanel projectId={projectId} section="story" view="script" locale="ko" />);
    await screen.findByRole("button", { name: "컷 수 조절" });
    const read = () => readStudioProjectFeatureSuite(localStorage, projectId)?.storyBeats ?? [];
    const previous = read();
    await preview();
    fireEvent.click(button("새 회차로 추가"));
    fireEvent.click(screen.getByText("대본을 새 컷 계획으로 나누기 (선택)"));
    fireEvent.change(screen.getByLabelText("이 대본으로 만들 컷 수"), { target: { value: "8" } });
    fireEvent.click(button("기존 계획 뒤에 추가"));
    const appended = read();
    expect(appended).toHaveLength(previous.length + 8);
    fireEvent.click(button("컷 수 조절"));
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "조절할 범위" }).value).toBe("chapter");
    fireEvent.change(screen.getByLabelText("현재 계획의 목표 컷 수"), { target: { value: "12" } });
    fireEvent.click(button("컷 수 적용"));
    expect(read()).toHaveLength(previous.length + 12);
    expect(read().slice(0, previous.length)).toEqual(previous);
    fireEvent.click(button("컷 수 조절"));
    fireEvent.click(button("컷 수 조절"));
    fireEvent.click(button("컷 수 조절 취소"));
    expect(read()).toEqual(appended);
  });

  it("고친 대본은 그 회차만 확인 후 다시 나누고 중복 추가를 막으며 대본을 유지한 채 되돌린다", async () => {
    render(<StudioProjectFeatureSuitePanel projectId={projectId} section="story" view="script" locale="ko" focusedStory />);
    await screen.findByRole("button", { name: "컷 수 조절" });
    const read = () => readStudioProjectFeatureSuite(localStorage, projectId)?.storyBeats ?? [];
    const previous = read();
    await preview();
    fireEvent.click(button("새 회차로 추가"));
    fireEvent.click(button("이 회차 컷 나누기"));
    const target = screen.getByLabelText("이 대본으로 만들 컷 수");
    fireEvent.change(target, { target: { value: "8" } });
    fireEvent.click(button("기존 계획 뒤에 추가"));
    const before = read();
    expect(screen.queryByText(/새 회차에 초안을 저장했어요/u)).toBeNull();
    fireEvent.click(button("기존 계획 뒤에 추가"));
    expect(read()).toEqual(before);
    expect(button("한 번 더 추가")).toBeDefined();
    fireEvent.click(button("취소"));

    const revised = "장면 1 — 옥상\n해나가 수신기를 꺼낸다.\n“이제 들려?”";
    fireEvent.change(script(), { target: { value: revised } });
    fireEvent.click(button("이 회차만 다시 나누기"));
    expect(read()).toEqual(before);
    fireEvent.change(target, { target: { value: "4" } });
    expect(screen.queryByRole("button", { name: "이 회차만 교체" })).toBeNull();
    fireEvent.click(button("이 회차만 다시 나누기"));
    expect(screen.getByRole("group", { name: "컷 계획 교체 확인" }).textContent).toContain("8컷을 4컷으로");
    fireEvent.click(button("이 회차만 교체"));
    const after = read();
    expect(after.slice(0, previous.length)).toEqual(previous);
    expect(after).toHaveLength(previous.length + 4);
    expect(after.map(item => item.dialogue)).toContain("이제 들려?");
    fireEvent.click(button("다시 나누기 취소"));
    expect(read()).toEqual(before);
    expect(script().value).toBe(revised);
  });

  it("2화를 붙인 뒤 1화로 돌아가면 기본 컷과 손으로 더한 컷을 1화에서만 다시 나눈다", async () => {
    const panel = <StudioProjectFeatureSuitePanel projectId={projectId} section="story" view="script" locale="ko" focusedStory />;
    const view = render(panel);
    await screen.findByRole("button", { name: "컷 수 조절" });
    const read = () => readStudioProjectFeatureSuite(localStorage, projectId)?.storyBeats ?? [];
    const initialCount = read().length;
    await preview();
    fireEvent.click(button("새 회차로 추가"));
    fireEvent.click(button("이 회차 컷 나누기"));
    fireEvent.change(screen.getByLabelText("이 대본으로 만들 컷 수"), { target: { value: "6" } });
    fireEvent.click(button("기존 계획 뒤에 추가"));
    const other = read().slice(initialCount);
    expect(other).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: /^1화 · 불빛/u }));
    expect(screen.queryByRole("button", { name: "이 회차 컷 나누기" })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("장면에서 일어나는 핵심 사건"), { target: { value: "불빛이 다시 나타난다." } });
    fireEvent.click(button("추가"));
    const before = read();
    expect(before[initialCount]?.summary).toBe("불빛이 다시 나타난다.");
    expect(before.slice(0, initialCount + 1).every(beat => beat.sourceChapterId === original.id)).toBe(true);
    const withoutOrder = (beats: ReturnType<typeof read>) => beats.map(beat => ({ ...beat, order: 0 }));
    expect(withoutOrder(before.slice(initialCount + 1))).toEqual(withoutOrder(other));
    view.unmount();
    render(panel);
    fireEvent.click(await screen.findByRole("button", { name: "컷 수 조절" }));
    expect(screen.getByLabelText<HTMLInputElement>("현재 계획의 목표 컷 수").value).toBe(String(initialCount + 1));
    fireEvent.click(screen.getByText("대본을 새 컷 계획으로 나누기 (선택)"));
    fireEvent.change(screen.getByLabelText("이 대본으로 만들 컷 수"), { target: { value: "5" } });
    fireEvent.click(button("이 회차만 다시 나누기"));
    fireEvent.click(button("이 회차만 교체"));
    expect(read()).toHaveLength(11);
    expect(withoutOrder(read().slice(5))).toEqual(withoutOrder(other));
    fireEvent.click(button("다시 나누기 취소"));
    expect(read()).toEqual(before);
  });

  it("회차를 정하지 않은 작품 컷을 1화에 넣지 않고 직접 만든 컷에는 선택한 시즌 기획을 남긴다", async () => {
    const second = { ...original, title: "2화 · 기척", id: "selected", episodeId: "season-episode", status: "draft" };
    localStorage.setItem(key, JSON.stringify({ ...initial, chapters: [original, second] }));
    updateStudioProjectFeatureSuite(localStorage, projectId, current => {
      const outside = { ...current.storyBeats[0]!, id: "outside", order: current.storyBeats.length, sourceChapterId: undefined };
      return { ...current, storyBeats: [...current.storyBeats, outside] };
    });
    render(<StudioProjectFeatureSuitePanel projectId={projectId} section="story" view="script" locale="ko" focusedStory />);
    fireEvent.click(await screen.findByRole("button", { name: "컷 수 조절" }));
    expect(screen.getByLabelText<HTMLInputElement>("현재 계획의 목표 컷 수").value).toBe("3");
    fireEvent.click(screen.getByText("대본을 새 컷 계획으로 나누기 (선택)"));
    fireEvent.click(button("이 회차만 다시 나누기"));
    const warning = screen.getByRole("group", { name: "컷 계획 교체 확인" });
    expect(warning.textContent).toContain("이 회차의 3컷");
    fireEvent.click(button("이 회차만 교체"));
    fireEvent.click(screen.getByRole("button", { name: /^2화 · 기척/u }));
    fireEvent.change(screen.getByLabelText("컷에 담을 사건"), { target: { value: "숲이 흔들린다." } });
    fireEvent.click(button("추가"));
    const beats = readStudioProjectFeatureSuite(localStorage, projectId)?.storyBeats;
    expect(beats?.at(-2)?.id).toBe("outside");
    expect(beats?.at(-2)?.sourceChapterId).toBeUndefined();
    expect(beats?.at(-1)).toMatchObject({ sourceChapterId: second.id, episodeId: second.episodeId, summary: "숲이 흔들린다." });
  });

  it("컷이 없는 2화에 직접 쓴 컷과 대본에서 나눈 컷을 3화 앞에 넣는다", async () => {
    const second = { ...original, title: "2화 · 손전등", id: "second", status: "draft" };
    const third = { ...second, title: "3화 · 귀환", id: "third" };
    localStorage.setItem(key, JSON.stringify({ ...initial, chapters: [original, second, third] }));
    updateStudioProjectFeatureSuite(localStorage, projectId, current => ({
      ...current,
      storyBeats: current.storyBeats.map((beat, index) => index === 2 ? { ...beat, sourceChapterId: third.id } : beat),
    }));
    const read = () => readStudioProjectFeatureSuite(localStorage, projectId)!.storyBeats;
    const first = read().slice(0, 2), ending = read()[2]!;
    render(<StudioProjectFeatureSuitePanel projectId={projectId} section="story" view="script" locale="ko" focusedStory />);
    fireEvent.click(await screen.findByRole("button", { name: /^2화 · 손전등/u }));
    fireEvent.change(screen.getByLabelText("컷에 담을 사건"), { target: { value: "두 번째 신호" } });
    fireEvent.click(button("추가"));
    expect(read()[2]).toMatchObject({ sourceChapterId: second.id, summary: "두 번째 신호", order: 2 });
    expect(read().at(-1)).toEqual({ ...ending, order: 3 });
    fireEvent.click(button("3컷 삭제"));
    fireEvent.click(button("이 회차 컷 나누기"));
    fireEvent.change(screen.getByLabelText("이 대본으로 만들 컷 수"), { target: { value: "5" } });
    fireEvent.click(button("회차 순서대로 추가"));
    expect(read().slice(0, 2)).toEqual(first);
    expect(read().slice(2, 7).map(beat => beat.sourceChapterId)).toEqual(Array(5).fill(second.id));
    expect(read().at(-1)).toEqual({ ...ending, order: 7 });
    fireEvent.click(button("회차 순서대로 추가"));
    fireEvent.click(button("한 번 더 추가"));
    expect(read().slice(2, 12).every(beat => beat.sourceChapterId === second.id)).toBe(true);
    expect(read().at(-1)).toEqual({ ...ending, order: 12 });
    expect(new Set(read().map(beat => beat.id)).size).toBe(13);
  });

  it("연결되지 않은 컷은 직접 고른 범위만 현재 회차에 연결하고 취소와 재열기를 지원한다", async () => {
    const chapter = { ...original, episodeId: "season-a" };
    localStorage.setItem(key, JSON.stringify({ ...initial, chapters: [chapter] }));
    updateStudioProjectFeatureSuite(localStorage, projectId, current => ({
      ...current, storyBeats: current.storyBeats.map(beat => ({ ...beat, sourceChapterId: undefined })),
    }));
    const read = () => readStudioProjectFeatureSuite(localStorage, projectId)!.storyBeats;
    const before = read();
    const mount = () => render(<StudioProjectFeatureSuitePanel projectId={projectId} section="story" view="script" locale="ko" focusedStory />);
    const view = mount();
    fireEvent.click(await screen.findByRole("button", { name: "이 회차 컷 나누기" }));
    fireEvent.click(button("기존 계획 뒤에 추가"));
    expect(screen.getByRole("group", { name: "회차 중복 추가 확인" }).textContent).toContain("기존 3컷");
    fireEvent.click(button("취소"));
    fireEvent.click(screen.getByText("회차에 연결할 수 있는 컷 3개"));
    fireEvent.change(screen.getByLabelText("시작 컷"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("마지막 컷"), { target: { value: "2" } });
    expect(read()).toEqual(before);
    fireEvent.click(button("이 회차에 2컷 연결"));
    expect(read()[0]).toEqual(before[0]);
    const linked = before.slice(1).map(beat => ({ ...beat, sourceChapterId: original.id, episodeId: chapter.episodeId }));
    expect(read().slice(1)).toEqual(linked);
    fireEvent.click(button("컷 연결 취소"));
    expect(read()).toEqual(before);
    fireEvent.click(button("이 회차에 3컷 연결"));
    expect(read().every(beat => beat.sourceChapterId === original.id)).toBe(true);
    fireEvent.click(button("컷 연결 취소"));
    fireEvent.change(screen.getByLabelText("시작 컷"), { target: { value: "1" } });
    fireEvent.click(button("이 회차에 2컷 연결"));
    view.unmount();
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "컷 수 조절" }));
    expect(screen.getByLabelText<HTMLInputElement>("현재 계획의 목표 컷 수").value).toBe("2");
    expect(read()).toEqual([before[0], ...linked]);
    expect(script().value).toBe(original.body);
  });

  it("다른 시즌의 컷을 건너뛰어 묶지 않고 중간에 바뀐 컷 계획과 대본을 보호한다", async () => {
    updateStudioProjectFeatureSuite(localStorage, projectId, current => ({
      ...current, storyBeats: current.storyBeats.map((beat, i) => ({
        ...beat, sourceChapterId: undefined, episodeId: i === 1 ? "elsewhere" : null,
      })),
    }));
    const read = () => readStudioProjectFeatureSuite(localStorage, projectId)!.storyBeats;
    render(<StudioProjectFeatureSuitePanel projectId={projectId} section="story" view="script" locale="ko" focusedStory />);
    fireEvent.click(await screen.findByText("회차에 연결할 수 있는 컷 2개"));
    expect(screen.getByLabelText<HTMLSelectElement>("마지막 컷").options).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("시작 컷"), { target: { value: "2" } });
    act(() => {
      updateStudioProjectFeatureSuite(localStorage, projectId, current => ({
        ...current, storyBeats: current.storyBeats.map(beat => ({ ...beat, summary: "다른 창에서 수정" })),
      }), window);
    });
    fireEvent.click(button("컷 계획이 바뀌었어요. 구간 다시 선택"));
    const before = read();
    localStorage.setItem(key, JSON.stringify({ ...initial, chapters: [{ ...original, id: "new-chapter" }] }));
    fireEvent.click(button("이 회차에 1컷 연결"));
    expect(read()).toEqual(before);
    expect(screen.getByText(/연결을 저장하지 못했어요/u)).toBeDefined();
    fireEvent.change(screen.getByLabelText("컷에 담을 사건"), { target: { value: "작성 중인 사건" } });
    fireEvent.click(button("추가"));
    expect(read()).toEqual(before);
    expect(screen.getByLabelText<HTMLInputElement>("컷에 담을 사건").value).toBe("작성 중인 사건");
  });

  it("대본만 삭제하기 전에 남는 컷 수를 확인하고 재열기 뒤 연결과 취소를 지원한다", async () => {
    const second = { ...original, title: "2화 · 작은 배", id: "boat", status: "draft" };
    localStorage.setItem(key, JSON.stringify({ ...initial, chapters: [original, second] }));
    updateStudioProjectFeatureSuite(localStorage, projectId, current => ({
      ...current, storyBeats: current.storyBeats.map((beat, index) => index ? { ...beat, sourceChapterId: second.id } : beat),
    }));
    const read = () => readStudioProjectFeatureSuite(localStorage, projectId)!.storyBeats;
    const before = read();
    const mount = () => render(<StudioProjectFeatureSuitePanel projectId={projectId} section="story" view="script" locale="ko" focusedStory />);
    const view = mount();
    fireEvent.click(await screen.findByRole("button", { name: /^2화 · 작은 배/u }));
    fireEvent.click(button("회차 삭제"));
    expect(screen.getByRole("group", { name: "회차 삭제 확인" }).textContent).toContain("2컷");
    fireEvent.click(button("취소"));
    expect(JSON.parse(localStorage.getItem(key) ?? "null").chapters).toEqual([original, second]);
    fireEvent.click(button("회차 삭제"));
    fireEvent.click(button("대본만 삭제"));
    expect(JSON.parse(localStorage.getItem(key) ?? "null").chapters).toEqual([original]);
    expect(read()).toEqual(before);
    view.unmount();
    mount();
    fireEvent.click(await screen.findByText("회차에 연결할 수 있는 컷 2개"));
    expect(screen.getByLabelText<HTMLSelectElement>("시작 컷").value).toBe("1");
    fireEvent.click(button("이 회차에 2컷 연결"));
    expect(read()).toEqual(before.map(beat => ({ ...beat, sourceChapterId: original.id })));
    fireEvent.click(button("컷 연결 취소"));
    expect(read()).toEqual(before);
  });

  it("삭제된 대본의 컷에도 시즌 기획을 지키고 현재 회차나 다른 회차의 컷은 가져오지 않는다", async () => {
    const second = { ...original, title: "2화 · 호수", id: "lake", episodeId: "episode-2", status: "draft" };
    localStorage.setItem(key, JSON.stringify({ ...initial, chapters: [original, second] }));
    updateStudioProjectFeatureSuite(localStorage, projectId, current => ({
      ...current, storyBeats: current.storyBeats.map((beat, index) =>
        index === 2 ? { ...beat, sourceChapterId: "removed", episodeId: second.episodeId } : beat),
    }));
    render(<StudioProjectFeatureSuitePanel projectId={projectId} section="story" view="script" locale="ko" focusedStory />);
    const select = await screen.findByRole("button", { name: /^2화 · 호수/u });
    expect(screen.queryByText(/회차에 연결할 수 있는 컷/u)).toBeNull();
    fireEvent.click(select);
    fireEvent.click(screen.getByText("회차에 연결할 수 있는 컷 1개"));
    fireEvent.click(button("이 회차에 1컷 연결"));
    expect(readStudioProjectFeatureSuite(localStorage, projectId)!.storyBeats.map(beat => beat.sourceChapterId))
      .toEqual([original.id, original.id, second.id]);
    expect(screen.queryByText(/회차에 연결할 수 있는 컷/u)).toBeNull();
  });

  it("삭제 확인 도중 회차가 바뀌면 취소하고 다른 탭이 먼저 저장한 대본도 지킨다", () => {
    const second = { ...original, title: "2화 · 강", id: "river", status: "draft" };
    localStorage.setItem(key, JSON.stringify({ ...initial, chapters: [original, second] }));
    show();
    fireEvent.click(screen.getByRole("button", { name: /^2화 · 강/u }));
    fireEvent.click(button("회차 삭제"));
    fireEvent.click(screen.getByRole("button", { name: /^1화 · 불빛/u }));
    expect(screen.queryByRole("group", { name: "회차 삭제 확인" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^2화 · 강/u }));
    expect(screen.queryByRole("group", { name: "회차 삭제 확인" })).toBeNull();
    fireEvent.click(button("회차 삭제"));
    const remote = JSON.stringify({ ...initial, chapters: [original, { ...second, body: "고친 대본" }] });
    localStorage.setItem(key, remote);
    fireEvent.click(button("대본만 삭제"));
    expect(localStorage.getItem(key)).toBe(remote);
    expect(screen.getByLabelText<HTMLInputElement>("회차 제목").value).toBe(second.title);
    expect(screen.getByText("이 기기 저장 실패")).toBeDefined();
  });

  it("기존 프로젝트 컷 계획을 한 번에 늘리고 되돌린 뒤 줄여 저장한다", async () => {
    render(<StudioProjectFeatureSuitePanel projectId={projectId} section="story" view="script" locale="ko" />);
    fireEvent.click(await screen.findByRole("button", { name: "컷 수 조절" }));
    const read = () => readStudioProjectFeatureSuite(localStorage, projectId)?.storyBeats;
    const before = read();
    const count = screen.getByLabelText("현재 계획의 목표 컷 수");
    fireEvent.change(count, { target: { value: "6" } });
    expect(read()).toEqual(before);
    fireEvent.click(button("컷 수 적용"));
    expect(read()).toHaveLength(6);
    fireEvent.click(button("컷 수 조절 취소"));
    expect(read()).toEqual(before);
    fireEvent.change(count, { target: { value: "2" } });
    fireEvent.click(button("컷 수 적용"));
    expect(read()).toHaveLength(2);
    expect(read()?.map(item => item.dialogue).filter(Boolean)).toEqual(before?.map(item => item.dialogue).filter(Boolean));
    expect(script().value).toBe(original.body);
  });
});
