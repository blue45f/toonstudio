// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as authSession from "@/domains/auth/public/session/auth-session-state";

import { studioAutosaveKey } from "../studio-autosave";
import { createStudioProjectWithInitialDocument } from "../project/project-creation";
import { updateStudioProjectStory } from "../project/project-feature-adapters";
import { archiveStudioProjectDocument, createStudioProjectDocument, readStudioProjectDocuments } from "../project/project-document-store";
import { readStudioProjectLibrary } from "../project/project-library-store";
import { StudioProjectStoryPlanning } from "./StudioProjectStoryPlanning";
import { StudioProjectFeatureSuitePanel } from "../studio-shell/StudioProjectFeatureSuitePanel";
import { StudioSeasonScriptHandoff } from "./StudioSeasonScriptHandoff";
import { createStudioStoryDevelopmentDocument, storyDevelopmentStorageKey } from "./story-adaptation";
import { ensureStudioProjectPlanning, readStudioProjectPlanning, saveStudioEpisodePlan, studioPlanningStorageKey } from "./studio-planning-store";
import { StudioStorySeedPlanningHandoffBar, type StudioStorySeedPlanningHandoffBarProps } from "./StudioStorySeedPlanningHandoffBar";
import * as plotrDeviceStore from "./story-beats/story-beat-device-store";
import type { PlotrDocumentState } from "./story-beats/story-beat-types";
import { storyImageTrashRepository } from "./story-beats/story-image-trash-storage";
import type { StoryImageTrashListing } from "./story-beats/story-image-trash";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "../editorial-remix/lenses/source-thesis-deconstruct";
import { generateFiveOrthogonalLenses } from "../editorial-remix/lenses/orthogonal-lenses";
import { buildThreeCutStoryboardSeedPacket } from "../editorial-remix/storyboard/cut-seed-packet";
import { buildFreshIdeasStorySeedPayload } from "../editorial-remix/storyboard/story-seed-bridge";

vi.mock("@/platform/use-api-resource", () => ({ useApiResource: () => ({ data: null, loading: false, error: null }) }));

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); window.dispatchEvent(new Event("pagehide")); vi.restoreAllMocks(); });

function fixture() {
  const result = createStudioProjectWithInitialDocument(localStorage, {
    title: "같은 원고로 잇는 단편", kind: "webtoon", createdAt: "2026-11-05T00:00:00.000Z",
  });
  const initial = ensureStudioProjectPlanning(localStorage, result.project.id);
  const plan = initial.plans[0];
  if (!plan) throw new Error("첫 회차 기획이 필요합니다.");
  saveStudioEpisodePlan(localStorage, result.project.id, {
    ...plan, synopsis: "저장된 줄거리", turningPoints: ["발견", "이름", "추적", "대면", "수선", "귀가"],
  });
  return { ...result, episodeId: plan.episodeId };
}

function Harness({ projectId }: { projectId: string }) {
  const location = useLocation();
  return <>
    <output aria-label="현재 경로">{location.pathname}{location.search}</output>
    <StudioProjectStoryPlanning projectId={projectId} view="episodes" />
  </>;
}

function open(projectId: string) {
  render(<MemoryRouter initialEntries={[`/studio/p/${projectId}/story?view=episodes`]}><Harness projectId={projectId} /></MemoryRouter>);
}

describe("회차 기획에서 기존 원고로 이어가기", () => {
  it.each(["다음 화 초안 만들기", "여러 화 미리 짜기"])("%s 중에는 시즌 보드에서도 회차를 바꾸지 않고 취소 후 쓰던 내용을 남긴다", async action => {
    const { project } = fixture();
    const first = ensureStudioProjectPlanning(localStorage, project.id).plans[0];
    if (!first) throw new Error("첫 기획이 필요해요.");
    const saved = saveStudioEpisodePlan(localStorage, project.id, {
      ...first, id: "plan-2", episodeId: "ep-2", episodeNumber: 2, title: "파도", characterRefs: ["lead"],
    });
    updateStudioProjectStory(localStorage, project.id, {
      bible: { projectId: project.id, locations: [], facts: [], characters: [
        { id: "lead", name: "서연", aliases: [], defaultCostumeId: null, defaultAppearanceId: null },
      ] },
      states: [], transitions: [],
    });
    open(project.id);
    const season = within(await screen.findByRole("region", { name: "이야기 짜기" }));
    const board = within(screen.getByRole("table", { name: "회차별 캐릭터 비트" }));
    const cast = within(screen.getByRole("table", { name: "회차별 등장 히트맵" }));
    const other = () => board.queryByRole("button", { name: /^2화/u });
    const column = () => cast.queryByRole("button", { name: "2화" });
    expect(board.getByRole("button", { name: /^2화/u })).toBeTruthy();
    expect(cast.getByRole("button", { name: "2화" })).toBeTruthy();
    fireEvent.change(season.getByLabelText("줄거리"), { target: { value: "파도가 편지를 덮친다." } });
    fireEvent.change(season.getByLabelText("이번 화 목표 컷 수"), { target: { value: "12" } });
    fireEvent.click(season.getByRole("button", { name: action }));
    const cancel = await season.findByRole("button", { name: "취소" });
    const list = within(season.getByRole("list", { name: "회차 목록" }));
    expect(list.getByRole<HTMLButtonElement>("button", { name: "2화 파도" }).disabled).toBe(true);
    expect(other()).toBeNull();
    expect(column()).toBeNull();
    fireEvent.click(cancel);
    const form = within(season.getByRole("form", { name: "1화 줄거리" }));
    expect(form.getByLabelText<HTMLTextAreaElement>("줄거리").value).toBe("파도가 편지를 덮친다.");
    expect(form.getByLabelText<HTMLInputElement>("이번 화 목표 컷 수").value).toBe("12");
    expect(readStudioProjectPlanning(localStorage, project.id)).toEqual(saved);
    expect(other()).toBeTruthy();
    fireEvent.click(cast.getByRole("button", { name: "2화" }));
    expect(season.getByRole("form", { name: "2화 줄거리" })).toBeTruthy();
  });

  it("접힌 내 대본에 저장하지 않은 목표나 본문이 있으면 이동 대신 쓰던 곳으로 안내한다", async () => {
    const { project } = fixture();
    const first = ensureStudioProjectPlanning(localStorage, project.id).plans[0];
    if (!first) throw new Error("첫 기획이 필요해요.");
    saveStudioEpisodePlan(localStorage, project.id, { ...first, id: "plan-2", episodeId: "ep-2", episodeNumber: 2, title: "파도" });
    const key = storyDevelopmentStorageKey(project.id);
    const doc = createStudioStoryDevelopmentDocument();
    const chapter = doc.chapters[0];
    if (!chapter) throw new Error("첫 대본이 필요해요.");
    localStorage.setItem(key, JSON.stringify({ ...doc, chapters: [{ ...chapter, body: "방파제에 앉는다.", targetCutCount: 6 }] }));
    render(<MemoryRouter><StudioSeasonScriptHandoff>
      <StudioProjectStoryPlanning projectId={project.id} view="episodes" />
      <details open>
        <summary>도구 더 보기</summary>
        <StudioProjectFeatureSuitePanel projectId={project.id} section="story" view="episodes" locale="ko" />
      </details>
    </StudioSeasonScriptHandoff></MemoryRouter>);
    const season = within(await screen.findByRole("region", { name: "이야기 짜기" }));
    fireEvent.click(season.getByRole("button", { name: "2화 파도" }));
    const choose = () => season.queryByRole("link", { name: "내 대본에서 2화까지 기획 고르기" });
    expect(choose()).toBeTruthy();
    const script = await screen.findByRole("region", { name: "내 대본" });
    const panel = within(script);
    const count = panel.getByLabelText<HTMLInputElement>("이 대본으로 만들 컷 수");
    fireEvent.change(count, { target: { value: "8" } });
    const fold = screen.getByText("도구 더 보기").closest("details");
    if (!fold) throw new Error("도구 목록이 필요해요.");
    fold.open = false;
    expect(choose()).toBeNull();
    fireEvent.click(season.getByRole("button", { name: "내 대본에서 쓰던 내용 확인" }));
    expect(fold.open).toBe(true);
    expect(document.activeElement).toBe(script);
    expect(count.value).toBe("8");
    fireEvent.click(panel.getByText("목표 컷 수 저장"));
    expect(choose()).toBeTruthy();
    fireEvent.change(count, { target: { value: "11" } });
    fireEvent.change(panel.getByLabelText("대본"), { target: { value: "" } });
    expect(choose()).toBeNull();
    fireEvent.click(panel.getByText("저장한 8컷으로 되돌리기"));
    expect(choose()).toBeTruthy();
    expect(panel.getByLabelText<HTMLTextAreaElement>("대본").value).toBe("");
    expect(JSON.parse(localStorage.getItem(key) ?? "null")).toMatchObject({ chapters: [{ targetCutCount: 8, body: "" }] });
    const other = JSON.stringify({ ...doc, title: "다른 탭의 대본" });
    localStorage.setItem(key, other);
    fireEvent.change(panel.getByLabelText("대본"), { target: { value: "저장에 실패한 대사도 그대로 둔다." } });
    expect(choose()).toBeNull();
    expect(panel.getByText("이 기기 저장 실패")).toBeTruthy();
    expect(panel.getByDisplayValue("저장에 실패한 대사도 그대로 둔다.")).toBeTruthy();
    expect(localStorage.getItem(key)).toBe(other);
  });

  it("세로로 붙인 다섯 화를 모두 보여 주고 잘못된 목표만 선택해 고치게 한다", async () => {
    const { project } = fixture();
    open(project.id);
    const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    fireEvent.click(await screen.findByRole("button", { name: "여러 화 미리 짜기" }));
    fireEvent.click(await screen.findByRole("button", { name: "5화" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "한 화 기본 컷 수" }), { target: { value: "10" } });
    click("전개와 대본 미리보기");
    click("여러 화 컷 수 한 번에 입력");
    const field = screen.getByLabelText<HTMLTextAreaElement>("2~6화 목표 컷 수");
    const paste = (value: string) => fireEvent.change(field, { target: { value } });
    expect(field.rows).toBe(3);
    paste("10\n".repeat(100));
    expect(field.rows).toBe(6);
    paste("9\n-\n181컷\n10\n10");
    expect(field.rows).toBe(5);
    click("바뀔 컷 수 확인");
    expect(document.activeElement).toBe(field);
    expect(field.value.slice(field.selectionStart, field.selectionEnd)).toBe("181컷");
    expect(screen.getByRole("textbox", { description: /4화는 .*180/u })).toBe(field);
    paste(field.value.slice(0, field.selectionStart) + "13" + field.value.slice(field.selectionEnd));
    expect(screen.queryByRole("textbox", { description: /4화는/u })).toBeNull();
    click("바뀔 컷 수 확인");
    expect(screen.getByText("2편 변경 예정 · 총 52컷")).toBeTruthy();
    click("입력 취소");
    expect(screen.getByText("5편 · 총 50컷")).toBeTruthy();
  });

  it("직접 맞춘 4화는 고정하고 남은 컷만 나눠 본 뒤 대본과 함께 저장한다", async () => {
    const { project } = fixture();
    const before = readStudioProjectPlanning(localStorage, project.id);
    open(project.id);
    const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    const fill = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
    fireEvent.click(await screen.findByRole("button", { name: "여러 화 미리 짜기" }));
    fireEvent.click(await screen.findByRole("button", { name: "5화" }));
    fill("한 화 기본 컷 수", "10");
    click("전개와 대본 미리보기");
    const body = "유리: “지금 출발하자.”";
    fill("회차별 대본", body);
    fill("4화 목표 컷 수", "14");
    click("총 컷 수로 나누기");
    fireEvent.keyDown(screen.getByLabelText("4화 컷 수 고정"), { key: "Escape" });
    expect(screen.getByText("5편 · 총 54컷")).toBeTruthy();
    click("총 컷 수로 나누기");
    expect(document.activeElement).toBe(screen.getByLabelText("5편 총 컷 수"));
    expect(screen.getByLabelText<HTMLInputElement>("4화 컷 수 고정").checked).toBe(true);
    fireEvent.click(screen.getByLabelText("2화 컷 수 고정"));
    click("고정 모두 풀기");
    expect(screen.getByLabelText<HTMLInputElement>("4화 컷 수 고정").checked).toBe(false);
    click("처음 고정으로 복원");
    expect(screen.getByLabelText<HTMLInputElement>("4화 컷 수 고정").checked).toBe(true);
    fill("5편 총 컷 수", "60");
    fireEvent.click(screen.getByLabelText("지금 분량 비율 유지"));
    click("바뀔 컷 수 확인");
    expect(screen.getByText("4편 변경 예정 · 총 60컷")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("4화 컷 수 고정"));
    expect(screen.queryByRole("button", { name: "목차에 반영" })).toBeNull();
    fireEvent.click(screen.getByLabelText("4화 컷 수 고정"));
    click("바뀔 컷 수 확인");
    click("목차에 반영");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "총 컷 수로 나누기" }));
    expect(screen.getByText("5편 · 총 60컷")).toBeTruthy();
    expect(readStudioProjectPlanning(localStorage, project.id)).toEqual(before);
    click("기획 5편 추가");
    const plans = readStudioProjectPlanning(localStorage, project.id)?.plans;
    expect(plans?.[0]).toEqual(before?.plans[0]);
    expect(plans?.[1]?.synopsis).toBe(body);
    expect(plans?.slice(1).map(plan => plan.targetCutCount)).toEqual([12, 12, 14, 11, 11]);
  });

  it("시즌의 목표를 한꺼번에 확인하고 취소하거나 되돌린 뒤 고른 분량만 저장한다", async () => {
    const { project } = fixture();
    const before = readStudioProjectPlanning(localStorage, project.id);
    open(project.id);
    const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    const fill = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
    const targets = () => [2, 3, 4].map(n => screen.getByLabelText<HTMLInputElement>(`${n}화 목표 컷 수`).value);
    const enter = "여러 화 컷 수 한 번에 입력";
    const field = "2~4화 목표 컷 수";
    fireEvent.click(await screen.findByRole("button", { name: "여러 화 미리 짜기" }));
    fireEvent.change(await screen.findByRole("spinbutton", { name: "한 화 기본 컷 수" }), { target: { value: "10" } });
    click("전개와 대본 미리보기");
    const body = "기차가 멈춘다.\n유리: “표를 다시 봐.”";
    fill("회차별 대본", body);
    click("초안 3개 모아 보기");
    click("컷 계획 함께 보기");
    const collected = () => screen.getByLabelText<HTMLTextAreaElement>("모아 둔 초안").value;
    const copy = collected();
    click(enter);
    expect(document.activeElement).toBe(screen.getByLabelText(field));
    expect(screen.queryByRole("button", { name: "기획 3편 추가" })).toBeNull();
    fill(field, "9,,11");
    click("바뀔 컷 수 확인");
    expect(screen.getByText(/3화는 .* 사이의 정수/u)).toBeTruthy();
    const empty = screen.getByLabelText<HTMLTextAreaElement>(field);
    expect([empty.selectionStart, empty.selectionEnd]).toEqual([2, 2]);
    expect(screen.queryByRole("button", { name: "목차에 반영" })).toBeNull();
    fireEvent.keyDown(screen.getByLabelText(field), { key: "Escape", isComposing: true });
    expect(screen.getByRole("button", { name: "입력 취소" })).toBeTruthy();
    fireEvent.keyDown(screen.getByLabelText(field), { key: "Escape" });
    expect(targets()).toEqual(["10", "10", "10"]);
    expect(collected()).toBe(copy);
    click(enter);
    fill(field, "9\n-\n14");
    click("바뀔 컷 수 확인");
    expect(screen.getByText("2편 변경 예정 · 총 33컷")).toBeTruthy();
    fill(field, "12\t-\t14");
    expect(screen.queryByRole("button", { name: "목차에 반영" })).toBeNull();
    click("바뀔 컷 수 확인");
    click("목차에 반영");
    expect(targets()).toEqual(["12", "10", "14"]);
    expect(collected()).toContain("4화 · 14컷");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: enter }));
    click("컷 수 일괄 변경 취소");
    expect(collected()).toBe(copy);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: enter }));
    expect(targets()).toEqual(["10", "10", "10"]);
    click(enter);
    fill(field, "-,13,14");
    click("바뀔 컷 수 확인");
    click("목차에 반영");
    fill("4화 목표 컷 수", "15");
    expect(screen.queryByRole("button", { name: "컷 수 일괄 변경 취소" })).toBeNull();
    expect(screen.getByLabelText<HTMLTextAreaElement>("회차별 대본").value).toBe(body);
    expect(readStudioProjectPlanning(localStorage, project.id)).toEqual(before);
    click("기획 3편 추가");
    const plans = readStudioProjectPlanning(localStorage, project.id)?.plans;
    expect(plans?.[0]).toEqual(before?.plans[0]);
    expect(plans?.[1]?.synopsis).toBe(body);
    expect(plans?.slice(1).map(plan => plan.targetCutCount)).toEqual([10, 13, 15]);
  });

  it("시즌 기획에서도 한 화만 다른 전개로 바꾸고 선택한 대사와 목표를 함께 저장한다", async () => {
    const { project } = fixture();
    const before = readStudioProjectPlanning(localStorage, project.id);
    open(project.id);
    const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    const body = () => screen.getByLabelText<HTMLTextAreaElement>("회차별 대본").value;
    fireEvent.click(await screen.findByRole("button", { name: "여러 화 미리 짜기" }));
    fireEvent.change(await screen.findByLabelText("회차별 사건"), { target: { value: "\n서연이 편지 봉투를 펼친다." } });
    fireEvent.change(screen.getByLabelText("중심인물"), { target: { value: "서연" } });
    click("전개와 대본 미리보기");
    const second = body();
    click("3화 편집");
    fireEvent.change(screen.getByLabelText("이 화의 목표 컷 수"), { target: { value: "19" } });
    click("3화 다른 전개 보기");
    click("반전");
    expect(readStudioProjectPlanning(localStorage, project.id)).toEqual(before);
    click("3화에 적용");
    const third = body();
    expect(third).toContain("서연: “잠깐, 이거 내 글씨잖아.”");
    click("4화 편집");
    const fourth = body();
    click("초안 3개 모아 보기");
    click("컷 계획 함께 보기");
    const collected = screen.getByLabelText<HTMLTextAreaElement>("모아 둔 초안").value;
    const episode = collected.split("\n\n────────\n\n")[1];
    expect(episode).toContain(`\n\n${third}\n\n컷 계획\n`);
    expect(episode?.match(/^\d+컷 /gmu)).toHaveLength(19);
    expect(readStudioProjectPlanning(localStorage, project.id)).toEqual(before);
    click("기획 3편 추가");
    const plans = readStudioProjectPlanning(localStorage, project.id)?.plans;
    expect(plans?.[0]).toEqual(before?.plans[0]);
    expect(plans?.slice(1).map(p => p.synopsis)).toEqual([second, third, fourth]);
    expect(plans?.[2]?.targetCutCount).toBe(19);
  });

  it("여러 화 편집 중에는 회차를 고정하고 현재 줄거리와 각 화의 목표 컷 수를 함께 저장한다", async () => {
    const { project } = fixture();
    const first = ensureStudioProjectPlanning(localStorage, project.id).plans[0];
    if (!first) throw new Error("첫 기획이 필요해요.");
    saveStudioEpisodePlan(localStorage, project.id, { ...first, readerReactionMemo: "수선 장면 유지", characterRefs: ["서연"] });
    const before = saveStudioEpisodePlan(localStorage, project.id, {
      ...first, id: "plan-two", episodeId: "second", episodeNumber: 2, title: "돌아온 편지",
    });
    const source = before.plans[0];
    if (!source) throw new Error("저장된 기획이 필요해요.");
    open(project.id);
    fireEvent.change(await screen.findByRole("textbox", { name: "줄거리" }), { target: { value: "수선한 편지를 읽는다." } });
    fireEvent.click(screen.getByRole("button", { name: "여러 화 미리 짜기" }));
    fireEvent.change(await screen.findByRole("spinbutton", { name: "한 화 기본 컷 수" }), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "전개와 대본 미리보기" }));
    const body = "문을 연다.\n서연이 편지를 숨긴다.\n벨이 울린다.";
    fireEvent.change(screen.getByRole("textbox", { name: "회차별 대본" }), { target: { value: body } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "이 화의 목표 컷 수" }), { target: { value: "6" } });
    const list = within(screen.getByRole("list", { name: "회차 목록" }));
    const other = list.getByRole<HTMLButtonElement>("button", { name: "2화 돌아온 편지" });
    expect(other.disabled).toBe(true);
    fireEvent.click(other);
    expect(screen.getByRole("form", { name: "1화 줄거리" })).toBeTruthy();
    expect(readStudioProjectPlanning(localStorage, project.id)).toEqual(before);
    fireEvent.click(screen.getByRole("button", { name: "현재 화 저장하고 기획 3편 추가" }));
    const saved = readStudioProjectPlanning(localStorage, project.id);
    if (!saved) throw new Error("기획이 사라졌어요.");
    expect(saved.plans[0]).toEqual({ ...source, synopsis: "수선한 편지를 읽는다.", revision: source.revision + 1 });
    expect(saved.plans[1]).toEqual(before.plans[1]);
    expect(saved.plans[2]).toMatchObject({ synopsis: body, turningPoints: ["서연이 편지를 숨긴다."], characterRefs: ["서연"] });
    expect(saved.plans.slice(2).map(p => p.targetCutCount)).toEqual([6, 10, 10]);
    expect(saved.season.episodeOrder).toEqual(saved.plans.map(p => p.episodeId));
    const choose = () => screen.queryByRole("link", { name: "내 대본에서 5화까지 기획 고르기" });
    expect(choose()?.getAttribute("href")).toBe(`/studio/p/${encodeURIComponent(project.id)}/story?uiMode=focus&view=script#episode-plans-5`);
    const latest = within(screen.getByRole("form", { name: "5화 줄거리" }));
    const target = latest.getByLabelText<HTMLInputElement>("이번 화 목표 컷 수");
    expect(target.value).toBe("10");
    fireEvent.change(target, { target: { value: "1" } });
    expect(choose()).toBeNull();
    expect(latest.getByRole<HTMLButtonElement>("button", { name: "저장" }).disabled).toBe(true);
    fireEvent.change(target, { target: { value: "12" } });
    fireEvent.change(latest.getByLabelText("기획 제목"), { target: { value: "편지 한 장" } });
    expect(choose()).toBeNull();
    fireEvent.click(latest.getByRole("button", { name: "저장" }));
    expect(choose()).toBeTruthy();
    const updated = readStudioProjectPlanning(localStorage, project.id);
    expect(updated?.plans[4]).toMatchObject({ title: "편지 한 장", targetCutCount: 12, synopsis: saved.plans[4]?.synopsis });
    expect(updated?.plans[4]?.targetScrollHeightPx).not.toBe(saved.plans[4]?.targetScrollHeightPx);
    expect(updated?.plans.slice(0, 4)).toEqual(saved.plans.slice(0, 4));
  });

  it("긴 줄거리는 가져오기 한도를 알려 주되 기획 원문과 기존 목표는 그대로 저장한다", async () => {
    const { project } = fixture();
    const plan = ensureStudioProjectPlanning(localStorage, project.id).plans[0];
    if (!plan) throw new Error("첫 기획이 필요합니다.");
    saveStudioEpisodePlan(localStorage, project.id, { ...plan, targetCutCount: 180, targetScrollHeightPx: 43210 });
    open(project.id);
    const synopsis = await screen.findByRole("textbox", { name: "줄거리" });
    const form = within(screen.getByRole("form", { name: "1화 줄거리" }));
    const warning = /한 화로 작업하려면 12만 자/u;
    fireEvent.change(synopsis, { target: { value: "걸어간다. ".repeat(181) } });
    expect(form.getByText(warning)).toBeTruthy();
    fireEvent.change(synopsis, { target: { value: "걸어간다. ".repeat(180) } });
    expect(form.queryByText(warning)).toBeNull();
    const long = "장".repeat(120_000) + "끝";
    fireEvent.change(synopsis, { target: { value: long } });
    expect(form.getByText(warning)).toBeTruthy();
    fireEvent.click(form.getByRole("button", { name: "저장" }));
    const saved = readStudioProjectPlanning(localStorage, project.id)?.plans[0];
    expect(saved?.synopsis === long).toBe(true);
    expect(saved).toMatchObject({ targetCutCount: 180, targetScrollHeightPx: 43210 });
  });

  it("묶음에서 뒤 두 편을 빼면 현재 화의 수정도 함께 저장한다고 안내한 뒤에만 적용한다", async () => {
    const { project } = fixture();
    const before = readStudioProjectPlanning(localStorage, project.id);
    open(project.id);
    fireEvent.change(await screen.findByRole("textbox", { name: "줄거리" }), { target: { value: "항구에서 편지를 읽는다." } });
    fireEvent.click(screen.getByRole("button", { name: "여러 화 미리 짜기" }));
    fireEvent.click(await screen.findByRole("button", { name: "전개와 대본 미리보기" }));
    fireEvent.click(screen.getByText("편수 조절"));
    fireEvent.change(screen.getByLabelText("전체 편수"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "편수 적용" }));
    fireEvent.click(screen.getByRole("button", { name: "현재 화 저장하고 기획 1편 추가" }));
    expect(readStudioProjectPlanning(localStorage, project.id)).toEqual(before);
    fireEvent.click(screen.getByRole("button", { name: "현재 화와 앞 1편 저장하고 2편 버리기" }));
    const latest = readStudioProjectPlanning(localStorage, project.id);
    expect(latest?.plans).toHaveLength(2);
    expect(latest?.plans[0]?.synopsis).toBe("항구에서 편지를 읽는다.");
  });

  it.each(["저장 공간 부족", "다른 탭 수정", "변경 통지"])("%s 시 여러 화를 일부만 저장하지 않고 편집을 남긴다", async reason => {
    const { project } = fixture();
    const key = studioPlanningStorageKey(project.id);
    const first = ensureStudioProjectPlanning(localStorage, project.id).plans[0];
    if (!first) throw new Error("첫 기획이 필요해요.");
    open(project.id);
    fireEvent.change(await screen.findByRole("textbox", { name: "줄거리" }), { target: { value: "아직 고치는 첫 화" } });
    fireEvent.click(screen.getByRole("button", { name: "여러 화 미리 짜기" }));
    fireEvent.click(await screen.findByRole("button", { name: "전개와 대본 미리보기" }));
    fireEvent.click(screen.getByRole("button", { name: "3화 편집" }));
    fireEvent.change(screen.getByRole("textbox", { name: "회차별 대본" }), { target: { value: "서연이 다시 돌아온다." } });
    if (reason !== "저장 공간 부족") {
      saveStudioEpisodePlan(localStorage, project.id, { ...first, readerReactionMemo: "새 메모" });
      if (reason === "변경 통지") fireEvent(window, new StorageEvent("storage", { key, storageArea: localStorage }));
    } else {
      const original = Storage.prototype.setItem;
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, value: string) {
        if (k === key) throw new DOMException("가득 참", "QuotaExceededError");
        original.call(this, k, value);
      });
    }
    const before = localStorage.getItem(key);
    const add = screen.getByRole<HTMLButtonElement>("button", { name: "현재 화 저장하고 기획 3편 추가" });
    fireEvent.click(add);
    if (reason === "변경 통지") expect(add.disabled).toBe(true);
    else expect(screen.getByText(/이 초안은 남아 있어요/u)).toBeTruthy();
    expect(localStorage.getItem(key)).toBe(before);
    expect(screen.getByDisplayValue("아직 고치는 첫 화")).toBeTruthy();
    expect(screen.getByDisplayValue("서연이 다시 돌아온다.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /내 대본에서 .*기획 고르기/u })).toBeNull();
  });

  it("읽지 못한 기획은 새 1화로 바꾸지 않고 작가에게 알린다", async () => {
    const { project } = fixture();
    const key = studioPlanningStorageKey(project.id);
    const unreadable = '{"schemaVersion":1,"plans":[';
    localStorage.setItem(key, unreadable);
    open(project.id);
    expect((await screen.findByRole("alert")).textContent).toContain("회차 기획을 열지 못했어요");
    expect(screen.queryByRole("button", { name: "다음 화 초안 만들기" })).toBeNull();
    expect(localStorage.getItem(key)).toBe(unreadable);
  });

  it("다른 창에서 회차 메모만 바꿔도 다음 화 추가와 원고 이동을 막고 두 입력을 남긴다", async () => {
    const { project } = fixture();
    const key = studioPlanningStorageKey(project.id);
    const current = readStudioProjectPlanning(localStorage, project.id);
    if (!current) throw new Error("기획이 필요합니다.");
    open(project.id);
    const link = await screen.findByRole("link", { name: "이 회차 콘티 시작하기" });
    fireEvent.change(screen.getByRole("textbox", { name: "줄거리" }), { target: { value: "현재 화에서 고친 줄거리" } });
    fireEvent.click(screen.getByRole("button", { name: "다음 화 초안 만들기" }));
    fireEvent.click(await screen.findByRole("button", { name: "초안 미리보기" }));
    const preview = await screen.findByRole("textbox", { name: "초안 줄거리" });
    fireEvent.change(preview, { target: { value: "내가 고친 다음 화" } });
    const other = JSON.stringify({
      ...current, plans: current.plans.map(plan => ({ ...plan, readerReactionMemo: "다른 창의 메모" })),
    });
    localStorage.setItem(key, other);
    fireEvent.click(screen.getByRole("button", { name: "현재 화 저장하고 새 회차 추가" }));
    expect(screen.getByText(/새 회차를 저장하지 못했어요/u)).toBeTruthy();
    expect(localStorage.getItem(key)).toBe(other);
    fireEvent.click(link);
    expect(localStorage.getItem(key)).toBe(other);
    expect(screen.getByLabelText("현재 경로").textContent).toBe(`/studio/p/${project.id}/story?view=episodes`);
    expect(screen.getByDisplayValue("현재 화에서 고친 줄거리")).toBeTruthy();
    expect(screen.getByDisplayValue("내가 고친 다음 화")).toBeTruthy();
  });

  it("같은 화면의 다른 도구에서 줄거리를 바꾸면 직접 고친 목표를 유지하고 새 내용으로 이어 쓴다", async () => {
    const { project } = fixture();
    open(project.id);
    const goal = await screen.findByRole("textbox", { name: "이번 화의 목표" });
    fireEvent.change(goal, { target: { value: "직접 적은 목표" } });
    const current = readStudioProjectPlanning(localStorage, project.id)?.plans[0];
    if (!current) throw new Error("기획이 필요합니다.");
    act(() => {
      saveStudioEpisodePlan(localStorage, project.id, { ...current, synopsis: "다른 도구에서 반영한 줄거리" }, window);
    });
    fireEvent.click(screen.getByRole("button", { name: "다음 화 초안 만들기" }));
    fireEvent.click(await screen.findByRole("button", { name: "초안 미리보기" }));
    fireEvent.click(screen.getByRole("button", { name: "현재 화 저장하고 새 회차 추가" }));
    const saved = readStudioProjectPlanning(localStorage, project.id);
    expect(saved?.plans).toHaveLength(2);
    expect(saved?.plans[0]).toMatchObject({ goal: "직접 적은 목표", synopsis: "다른 도구에서 반영한 줄거리" });
  });

  it("같은 입력란이 서로 다르게 수정되면 화면과 저장소 양쪽을 보존한다", async () => {
    const { project } = fixture();
    open(project.id);
    const link = await screen.findByRole("link", { name: "이 회차 콘티 시작하기" });
    fireEvent.change(screen.getByRole("textbox", { name: "줄거리" }), { target: { value: "편집 중인 줄거리" } });
    const current = readStudioProjectPlanning(localStorage, project.id)?.plans[0];
    if (!current) throw new Error("기획이 필요합니다.");
    act(() => {
      saveStudioEpisodePlan(localStorage, project.id, { ...current, synopsis: "다른 도구에서 반영한 줄거리" }, window);
    });
    fireEvent.click(link);
    expect(readStudioProjectPlanning(localStorage, project.id)?.plans[0]?.synopsis).toBe("다른 도구에서 반영한 줄거리");
    expect(screen.getByDisplayValue("편집 중인 줄거리")).toBeTruthy();
    expect(screen.getByLabelText("현재 경로").textContent).toBe(`/studio/p/${project.id}/story?view=episodes`);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "다음 화 초안 만들기" }).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("다른 도구에서 반영한 줄거리");
    const saved = localStorage.getItem(studioPlanningStorageKey(project.id));
    fireEvent.change(screen.getByRole("textbox", { name: "줄거리" }), { target: { value: "양쪽을 합친 줄거리" } });
    const form = screen.getByRole("form", { name: "1화 줄거리" });
    fireEvent.submit(form);
    expect(localStorage.getItem(studioPlanningStorageKey(project.id))).toBe(saved);
    fireEvent.click(screen.getByRole("button", { name: "저장본 확인 후 계속 편집" }));
    expect(localStorage.getItem(studioPlanningStorageKey(project.id))).toBe(saved);
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.submit(form);
    expect(readStudioProjectPlanning(localStorage, project.id)?.plans[0]?.synopsis).toBe("양쪽을 합친 줄거리");
  });

  it("미리보기를 연 뒤에 같은 항목이 바뀌면 초안을 유지하고 확인 전에는 추가할 수 없다", async () => {
    const { project } = fixture();
    open(project.id);
    fireEvent.change(await screen.findByRole("textbox", { name: "줄거리" }), { target: { value: "직접 쓴 줄거리" } });
    fireEvent.click(screen.getByRole("button", { name: "다음 화 초안 만들기" }));
    fireEvent.click(await screen.findByRole("button", { name: "초안 미리보기" }));
    const preview = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "초안 줄거리" });
    fireEvent.change(preview, { target: { value: "다음 화에서 편집한 초안" } });
    const current = readStudioProjectPlanning(localStorage, project.id)?.plans[0];
    if (!current) throw new Error("기획이 필요합니다.");
    act(() => {
      saveStudioEpisodePlan(localStorage, project.id, { ...current, synopsis: "방금 저장한 줄거리" }, window);
    });
    const add = screen.getByRole<HTMLButtonElement>("button", { name: "현재 화 저장하고 새 회차 추가" });
    expect(add.disabled).toBe(true);
    expect(preview.value).toBe("다음 화에서 편집한 초안");
    fireEvent.click(screen.getByRole("button", { name: "저장본 확인 후 계속 편집" }));
    expect(add.disabled).toBe(false);
    const plans = readStudioProjectPlanning(localStorage, project.id)?.plans;
    expect(plans).toHaveLength(1);
    expect(plans?.[0]?.synopsis).toBe("방금 저장한 줄거리");
    fireEvent.click(add);
    expect(readStudioProjectPlanning(localStorage, project.id)?.plans.map(plan => plan.synopsis))
      .toEqual(["직접 쓴 줄거리", "다음 화에서 편집한 초안"]);
  });

  it("직접 저장한 입력은 다음 변경을 가리지 않고 사건 공백을 정리해도 충돌로 보지 않는다", async () => {
    const { project } = fixture();
    open(project.id);
    const synopsis = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "줄거리" });
    const events = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "핵심 사건 (한 줄에 하나씩)" });
    fireEvent.change(synopsis, { target: { value: "처음 저장한 줄거리" } });
    fireEvent.change(events, { target: { value: "  첫눈  \n\n 약속 " } });
    fireEvent.submit(screen.getByRole("form", { name: "1화 줄거리" }));
    const current = readStudioProjectPlanning(localStorage, project.id)?.plans[0];
    if (!current) throw new Error("기획이 필요합니다.");
    expect(current).toMatchObject({ synopsis: "처음 저장한 줄거리", turningPoints: ["첫눈", "약속"] });
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => {
      saveStudioEpisodePlan(localStorage, project.id, { ...current, synopsis: "추가로 저장한 줄거리", turningPoints: ["귀가"] }, window);
    });
    expect(synopsis.value).toBe("추가로 저장한 줄거리");
    expect(events.value).toBe("귀가");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("현재 입력을 저장하고 같은 작품·문서·회차를 열며 원고 복구본을 교체하지 않는다", async () => {
    const { project, document, episodeId } = fixture();
    const recoveryKey = studioAutosaveKey({ userId: "owner", workId: document.id });
    localStorage.setItem(recoveryKey, "기존 여섯 페이지의 복구 데이터");
    const documentsBefore = localStorage.getItem(`toonspectrum:studio-project-documents:v1:${encodeURIComponent(project.id)}`);
    open(project.id);
    await screen.findByRole("link", { name: "이 회차 콘티 시작하기" });
    fireEvent.change(screen.getByRole("textbox", { name: "줄거리" }), { target: { value: "이동 직전 수정한 줄거리" } });
    fireEvent.click(screen.getByRole("link", { name: "이 회차 콘티 시작하기" }));
    await waitFor(() => expect(screen.getByLabelText("현재 경로").textContent).toContain(`/studio/p/${project.id}/d/${document.id}?`));
    const href = new URL(screen.getByLabelText("현재 경로").textContent ?? "", "https://example.test");
    expect(href.searchParams.get("episode")).toBe(episodeId);
    expect(href.searchParams.get("workspace")).toBe("comic");
    expect(readStudioProjectPlanning(localStorage, project.id)?.plans[0]?.synopsis).toBe("이동 직전 수정한 줄거리");
    expect(readStudioProjectLibrary(localStorage).projects).toHaveLength(1);
    expect(readStudioProjectDocuments(localStorage, project.id).documents).toHaveLength(1);
    expect(localStorage.getItem(recoveryKey)).toBe("기존 여섯 페이지의 복구 데이터");
    expect(localStorage.getItem(`toonspectrum:studio-project-documents:v1:${encodeURIComponent(project.id)}`)).toBe(documentsBefore);
  });

  it("기획 저장이 실패하면 이동을 막고 입력과 이전 저장본을 남긴다", async () => {
    const { project } = fixture();
    open(project.id);
    await screen.findByRole("link", { name: "이 회차 콘티 시작하기" });
    fireEvent.change(screen.getByRole("textbox", { name: "줄거리" }), { target: { value: "아직 저장하지 못한 입력" } });
    const key = studioPlanningStorageKey(project.id);
    const before = localStorage.getItem(key);
    const originalSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, targetKey: string, value: string) {
      if (targetKey === key) throw new DOMException("가득 참", "QuotaExceededError");
      originalSetItem.call(this, targetKey, value);
    });
    fireEvent.click(screen.getByRole("link", { name: "이 회차 콘티 시작하기" }));
    expect((await screen.findByRole("alert")).textContent).toContain("저장하지 못해 원고를 열지 않았어요");
    expect(screen.getByLabelText("현재 경로").textContent).toBe(`/studio/p/${project.id}/story?view=episodes`);
    expect(screen.getByDisplayValue("아직 저장하지 못한 입력")).toBeTruthy();
    expect(localStorage.getItem(key)).toBe(before);
    expect(readStudioProjectLibrary(localStorage).projects).toHaveLength(1);
  });

  it("여러 문서는 유효한 최근 원고가 있어도 명시 선택을 요구하고 선택한 원고만 연다", async () => {
    const { project, document } = fixture();
    const second = createStudioProjectDocument(localStorage, project.id, { title: "두 번째 원고", kind: "webtoon" });
    open(project.id);
    await screen.findByRole("combobox", { name: "콘티·작화 대상 원고" });
    expect(screen.queryByRole("link", { name: "이 회차 콘티 시작하기" })).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "콘티·작화 대상 원고" }), { target: { value: second.id } });
    const link = await screen.findByRole("link", { name: "이 회차 콘티 시작하기" });
    expect(link.getAttribute("href")).toContain(`/studio/p/${project.id}/d/${second.id}?`);
    expect(link.getAttribute("href")).not.toContain(`/d/${document.id}?`);
    fireEvent.click(link);
    await waitFor(() => expect(screen.getByLabelText("현재 경로").textContent).toContain(`/d/${second.id}?`));
    expect(readStudioProjectLibrary(localStorage).projects).toHaveLength(1);
  });

  it("선택한 원고가 보관되면 남은 단일 원고로 자동 전환하지 않는다", async () => {
    const { project, document } = fixture();
    const second = createStudioProjectDocument(localStorage, project.id, { title: "선택할 원고", kind: "webtoon" });
    open(project.id);
    const picker = await screen.findByRole("combobox", { name: "콘티·작화 대상 원고" });
    fireEvent.change(picker, { target: { value: second.id } });
    expect((await screen.findByRole("link", { name: "이 회차 콘티 시작하기" })).getAttribute("href")).toContain(`/d/${second.id}?`);
    act(() => { archiveStudioProjectDocument(localStorage, project.id, second.id, { target: window }); });
    await waitFor(() => expect(screen.queryByRole("link", { name: "이 회차 콘티 시작하기" })).toBeNull());
    expect(readStudioProjectDocuments(localStorage, project.id).documents.find((entry) => entry.id === document.id)?.status).toBe("active");
    expect(screen.getByLabelText("현재 경로").textContent).toBe(`/studio/p/${project.id}/story?view=episodes`);
  });
});

function handoffGate<Value>() {
  let resolve: (value: Value) => void = () => { throw new Error("인계 대기 fixture가 준비되지 않았어요."); };
  const promise = new Promise<Value>((accept) => { resolve = accept; }); return { promise, resolve };
}

function handoffProps(captureSourceAuthority: StudioStorySeedPlanningHandoffBarProps["captureSourceAuthority"]): StudioStorySeedPlanningHandoffBarProps {
  const projectId = "planning-action-authority";
  const bundle = ingestFreshIdeasSources([{ id: "authority-source", title: "원고 인계", kind: "article", content: "서연이 침수 도서관에서 편지의 진실을 찾는다." }]);
  const lens = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle))[0];
  if (!lens) throw new Error("인계 렌즈 fixture가 필요해요.");
  return { projectId, captureSourceAuthority, targetPlan: ensureStudioProjectPlanning(localStorage, projectId).plans[0],
    bibleCharacters: [], bibleLocations: [], storySeedNotice: buildFreshIdeasStorySeedPayload({ sourceTitle: "원고 인계", lens }),
    storyboardPacketNotice: buildThreeCutStoryboardSeedPacket({ lens, sourceTitle: "원고 인계" }),
    seedAppliedBannerKo: "기존 확인된 응답", activeBindingSource: "empty", activeCutCount: 0,
    onSavePlan: vi.fn(() => true), onReplacePlanningState: vi.fn(), onSetBannerMessage: vi.fn(), onEnqueueLivingSpecBatch: vi.fn(), onPlotrAtelierSynced: vi.fn() };
}

describe("원고 인계 handler의 읽기 권위", () => {
  it.each(["원고 읽기 거부", "렌더 전 계정 변경"])("%s 시 화면 버튼이 활성 상태여도 저장·큐·편집기 인계를 시작하지 않는다", async (boundary) => {
    let ownerId: string | null = null;
    vi.spyOn(authSession, "getAuthUserId").mockImplementation(() => ownerId);
    const capture = vi.fn(() => boundary === "원고 읽기 거부" ? null : () => true); const props = handoffProps(capture);
    const load = vi.spyOn(plotrDeviceStore, "loadPlotrDocument"); const save = vi.spyOn(plotrDeviceStore, "savePlotrDocumentIfUnchanged");
    render(<StudioStorySeedPlanningHandoffBar {...props} />);
    if (boundary === "렌더 전 계정 변경") ownerId = "another-owner";
    const write = vi.spyOn(Storage.prototype, "setItem");
    for (const id of ["story-planning-apply-fresh-ideas-seed-btn", "story-planning-enqueue-seed-living-spec-btn", "story-planning-send-seed-atelier-btn",
      "story-planning-apply-storyboard-packet-btn", "story-planning-enqueue-packet-living-spec-btn", "story-planning-send-packet-atelier-btn"]) {
      const button = screen.getByTestId<HTMLButtonElement>(id); expect(button.disabled).toBe(false); fireEvent.click(button);
    }
    expect(fireEvent.click(screen.getByTestId("story-planning-open-editor-handoff-link"))).toBe(false);
    expect(fireEvent.click(screen.getByTestId("story-planning-open-packet-editor-link"))).toBe(false);
    await act(async () => { await Promise.resolve(); });
    if (boundary === "원고 읽기 거부") expect(capture).toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled(); expect(save).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled();
    for (const callback of [props.onSavePlan, props.onReplacePlanningState, props.onSetBannerMessage, props.onEnqueueLivingSpecBatch, props.onPlotrAtelierSynced]) expect(callback).not.toHaveBeenCalled();
    expect(screen.getByTestId("story-planning-fresh-ideas-apply-notice").textContent).toBe("기존 확인된 응답");
  });

  it("인계 원본을 읽는 await 중 세대가 바뀌면 save를 시작하지 않고 새 명시적 요청만 현재 세대로 저장한다", async () => {
    let generation = 1;
    const props = handoffProps(() => { const expected = generation; return () => expected === generation; });
    const original = plotrDeviceStore.createPlotrDocumentFromTemplate(props.projectId, "rofan");
    const delayed = handoffGate<PlotrDocumentState>();
    const load = vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockImplementationOnce(() => delayed.promise).mockResolvedValue(original);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocumentIfUnchanged").mockImplementation(async (document) => ({ savedToDevice: true, document }));
    render(<StudioStorySeedPlanningHandoffBar {...props} />);
    fireEvent.click(screen.getByTestId("story-planning-send-packet-atelier-btn"));
    await waitFor(() => expect(load).toHaveBeenCalledOnce()); generation += 1;
    await act(async () => { delayed.resolve(original); await delayed.promise; });
    expect(save).not.toHaveBeenCalled(); expect(props.onPlotrAtelierSynced).not.toHaveBeenCalled(); expect(props.onSetBannerMessage).not.toHaveBeenCalled();
    expect(screen.getByTestId("story-planning-fresh-ideas-apply-notice").textContent).toBe("기존 확인된 응답");
    fireEvent.click(screen.getByTestId("story-planning-send-packet-atelier-btn"));
    await waitFor(() => expect(props.onPlotrAtelierSynced).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledOnce(); expect(save.mock.calls[0]?.[0].projectId).toBe(props.projectId);
  });

  it("허용된 저장의 늦은 완료는 재시도 뒤 새 원고 화면이나 성공 안내에 반영되지 않는다", async () => {
    let generation = 1;
    const props = handoffProps(() => { const expected = generation; return () => expected === generation; });
    const original = plotrDeviceStore.createPlotrDocumentFromTemplate(props.projectId, "rofan");
    const delayed = handoffGate<Awaited<ReturnType<typeof plotrDeviceStore.savePlotrDocumentIfUnchanged>>>();
    vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockResolvedValue(original);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocumentIfUnchanged").mockImplementation(() => delayed.promise);
    render(<StudioStorySeedPlanningHandoffBar {...props} />);
    fireEvent.click(screen.getByTestId("story-planning-send-seed-atelier-btn"));
    await waitFor(() => expect(save).toHaveBeenCalledOnce()); generation += 1;
    await act(async () => { delayed.resolve({ savedToDevice: true, document: original }); await delayed.promise; });
    expect(props.onPlotrAtelierSynced).not.toHaveBeenCalled(); expect(props.onSetBannerMessage).not.toHaveBeenCalled();
    expect(screen.getByTestId("story-planning-fresh-ideas-apply-notice").textContent).toBe("기존 확인된 응답");
  });
});

const HANDOFF_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aY9kAAAAASUVORK5CYII=";
const ARCHIVED: StoryImageTrashListing = { entries: [], expiredCount: 0, cleanupPending: false };
function handoffOriginal(projectId: string): PlotrDocumentState {
  const document = plotrDeviceStore.createPlotrDocumentFromTemplate(projectId, "rofan");
  const cut = document.cuts[0]; if (!cut) throw new Error("원본 컷 fixture가 필요해요.");
  const image = { dataUrl: HANDOFF_PNG, width: 1, height: 1, model: "original-model", provider: "original-provider",
    prompt: "보존할 사용자의 프롬프트", inputFingerprint: "original-input", createdAtIso: "2026-12-09T00:00:00.000Z" };
  return { ...document, cuts: [{ ...cut, generatedImage: image, sourceImages: [image] }] };
}

describe("Fresh Ideas 원고 대체의 30일 보관 경계", () => {
  it.each(["seed", "packet"])("%s 인계는 실제 owner/project의 원본 보관과 최신 원고 재확인 뒤에만 저장한다", async (source) => {
    vi.spyOn(authSession, "getAuthUserId").mockReturnValue("archive-owner");
    const props = handoffProps(undefined); const original = handoffOriginal(props.projectId); const bytes = JSON.stringify(original);
    const archived = handoffGate<StoryImageTrashListing>();
    const archive = vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockImplementation(() => archived.promise);
    const load = vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockResolvedValue(original);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocumentIfUnchanged").mockImplementation(async (document) => ({ savedToDevice: true, document }));
    render(<StudioStorySeedPlanningHandoffBar {...props} />);
    fireEvent.click(screen.getByTestId(`story-planning-send-${source}-atelier-btn`));
    await waitFor(() => expect(archive).toHaveBeenCalledOnce());
    expect(archive.mock.calls[0]?.[0]).toEqual({ ownerId: "archive-owner", projectId: props.projectId });
    expect(archive.mock.calls[0]?.[1]).toBe(original); expect(load).toHaveBeenCalledOnce(); expect(save).not.toHaveBeenCalled();
    expect(props.onPlotrAtelierSynced).not.toHaveBeenCalled(); expect(props.onSetBannerMessage).not.toHaveBeenCalled();
    await act(async () => { archived.resolve(ARCHIVED); await archived.promise; });
    await waitFor(() => expect(props.onPlotrAtelierSynced).toHaveBeenCalledOnce());
    expect(load).toHaveBeenCalledTimes(2); expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0]?.[0]).toBe(archive.mock.calls[0]?.[2]);
    expect(JSON.stringify(original)).toBe(bytes); expect(props.onSetBannerMessage).toHaveBeenCalledOnce();
  });

  it.each([new DOMException("OPFS quota full", "QuotaExceededError"), { message: "다른 realm의 CAS 읽기 검증 실패" }])("보관 실패 %s는 원문 오류만 표시하고 기존 원고·성공 배너를 보존한다", async (cause) => {
    const props = handoffProps(undefined); const original = handoffOriginal(props.projectId); const bytes = JSON.stringify(original);
    const load = vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockResolvedValue(original);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocumentIfUnchanged");
    const archive = vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockRejectedValue(cause);
    render(<StudioStorySeedPlanningHandoffBar {...props} />);
    fireEvent.click(screen.getByTestId("story-planning-send-packet-atelier-btn"));
    expect((await screen.findByRole("alert")).textContent).toContain(cause.message);
    expect(archive).toHaveBeenCalledOnce(); expect(load).toHaveBeenCalledOnce(); expect(save).not.toHaveBeenCalled();
    expect(props.onPlotrAtelierSynced).not.toHaveBeenCalled(); expect(props.onSetBannerMessage).not.toHaveBeenCalled();
    expect(JSON.stringify(original)).toBe(bytes);
    expect(screen.getByTestId("story-planning-fresh-ideas-apply-notice").textContent).toBe("기존 확인된 응답");
  });

  it("보관 중 같은 컷 수·원문의 다른 편집이 저장되면 최신 원고를 덮거나 성공을 표시하지 않는다", async () => {
    const props = handoffProps(undefined); const original = handoffOriginal(props.projectId); const bytes = JSON.stringify(original);
    let persisted = original; const archived = handoffGate<StoryImageTrashListing>();
    const archive = vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockImplementation(() => archived.promise);
    const load = vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockImplementation(async () => persisted);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocumentIfUnchanged");
    render(<StudioStorySeedPlanningHandoffBar {...props} />);
    fireEvent.click(screen.getByTestId("story-planning-send-packet-atelier-btn"));
    await waitFor(() => expect(archive).toHaveBeenCalledOnce());
    persisted = { ...original, title: "보관 중 사용자가 저장한 최신 제목", artStyle: { ...original.artStyle, textureGrain: 0.3 } };
    const latestBytes = JSON.stringify(persisted);
    await act(async () => { archived.resolve(ARCHIVED); await archived.promise; });
    expect((await screen.findByRole("alert")).textContent).toContain("원고가 변경되어 인계를 중단");
    expect(load).toHaveBeenCalledTimes(2); expect(save).not.toHaveBeenCalled();
    expect(props.onPlotrAtelierSynced).not.toHaveBeenCalled(); expect(props.onSetBannerMessage).not.toHaveBeenCalled();
    expect(JSON.stringify(original)).toBe(bytes); expect(JSON.stringify(persisted)).toBe(latestBytes);
    expect(screen.getByTestId("story-planning-fresh-ideas-apply-notice").textContent).toBe("기존 확인된 응답");
  });

  it.each(["원고 재시도", "계정 변경", "동일 계정 재로그인"])("보관 await 중 %s가 일어나면 새 읽기·저장·성공 콜백을 시작하지 않는다", async (boundary) => {
    let ownerId = "original-owner"; let revision = 10; let generation = 1;
    vi.spyOn(authSession, "getAuthUserId").mockImplementation(() => ownerId);
    vi.spyOn(authSession, "getAuthSessionRevision").mockImplementation(() => revision);
    const props = handoffProps(() => { const expected = generation; return () => generation === expected; });
    const original = handoffOriginal(props.projectId); const bytes = JSON.stringify(original); const archived = handoffGate<StoryImageTrashListing>();
    const archive = vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockImplementation(() => archived.promise);
    const load = vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockResolvedValue(original);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocumentIfUnchanged");
    render(<StudioStorySeedPlanningHandoffBar {...props} />);
    fireEvent.click(screen.getByTestId("story-planning-send-packet-atelier-btn"));
    await waitFor(() => expect(archive).toHaveBeenCalledOnce());
    // 인증 publication이나 React rerender보다 먼저 실제 읽기 함수를 바꾼다.
    if (boundary === "원고 재시도") generation += 1;
    else { revision += 1; if (boundary === "계정 변경") ownerId = "next-owner"; }
    await act(async () => { archived.resolve(ARCHIVED); await archived.promise; });
    expect(archive.mock.calls[0]?.[0]).toEqual({ ownerId: "original-owner", projectId: props.projectId });
    expect(load).toHaveBeenCalledOnce(); expect(save).not.toHaveBeenCalled(); expect(props.onPlotrAtelierSynced).not.toHaveBeenCalled();
    expect(props.onSetBannerMessage).not.toHaveBeenCalled(); expect(JSON.stringify(original)).toBe(bytes);
    expect(screen.getByTestId("story-planning-fresh-ideas-apply-notice").textContent).toBe("기존 확인된 응답");
  });
});
