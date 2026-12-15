import { describe, expect, it, vi } from "vitest";
import { createStudioAiComicDirectorSession, hydrateStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { buildStudioComicCoverTextElements } from "./studio-comic-cover-text";
import { validateStudioComicCoverText } from "./studio-comic-cover-export";
import { createStudioComicCoverSession, createStudioNextEpisodeSession } from "./studio-comic-derived-session";
import { planStudioComicDraft } from "./studio-comic-draft-planning";
import { hydrateStudioComicCoverText, STUDIO_COMIC_CONTEXT_LIMITS } from "./studio-comic-session-context";
import type { completeAutomaticFreeText } from "../workspace/server-ai-client";

const source = () => createStudioAiComicDirectorSession({
  id: "original", title: "밤의 서점", storyText: "Page 1\nPanel 1\nScene: 달빛이 드는 서점.\nDialogue: 다온: 기다렸어.",
});
const nextInput = { title: "두 번째 회차", recap: "서점에 도착했다.", endingState: "책을 찾았다.", opening: "책이 열린다.", storyText: "새로운 이야기가 시작된다." };
const coverInput = { title: "새 표지", subtitle: "달빛 아래에서", brief: "서점 앞의 두 사람", bibleEntryIds: [] };

describe("제작 전 세션 제목 저장 가능 여부", () => {
  it.each(["가".repeat(160), "㍿".repeat(40)])("허용된 제목은 원문을 유지하며 컷과 파생 세션을 만든다", async title => {
    const original = { ...source(), title };
    const before = structuredClone(original);
    const complete = vi.fn<typeof completeAutomaticFreeText>();
    const plan = await planStudioComicDraft(original, new AbortController().signal, complete);
    expect(plan.kind).toBe("authored-script");
    expect(complete).not.toHaveBeenCalled();
    expect(original).toEqual(before);
    expect(createStudioNextEpisodeSession(original, { ...nextInput, title }, "next").title).toBe(title);
    const cover = createStudioComicCoverSession(original, { ...coverInput, title }, "cover");
    expect(cover.title).toBe(title);
    expect(cover.scenes[0]?.coverText?.title).toBe(title);
  });

  it.each(["가".repeat(161), "㍿".repeat(41), " \u3000 "])("저장할 수 없는 제목은 생성 전에 거절하고 원고와 후보를 보존한다", async title => {
    const original = { ...source(), title };
    const before = structuredClone(original);
    const complete = vi.fn<typeof completeAutomaticFreeText>();
    await expect(planStudioComicDraft(original, new AbortController().signal, complete)).rejects.toThrow("160");
    await expect(planStudioComicDraft({ ...original, storyText: "아직 컷으로 나누지 않은 이야기" }, new AbortController().signal, complete)).rejects.toThrow("160");
    expect(complete).not.toHaveBeenCalled();
    expect(() => createStudioNextEpisodeSession(original, { ...nextInput, title }, "next")).toThrow("160");
    expect(() => createStudioComicCoverSession(original, { ...coverInput, title }, "cover")).toThrow("160");
    expect(original).toEqual(before);
  });

  it("이미 저장된 240자 제목은 이전 회차 참고 원문으로 계속 보존한다", () => {
    const original = { ...source(), title: "가".repeat(240) };
    const next = createStudioNextEpisodeSession(original, nextInput, "next");
    expect(next.title).toBe(nextInput.title);
    expect(next.previousEpisodeContext?.sourceTitle).toBe(original.title);
    expect(hydrateStudioAiComicDirectorSession(JSON.parse(JSON.stringify(next)))?.previousEpisodeContext?.sourceTitle).toBe(original.title);
  });

  it("기존 표지의 240자 문구는 복원·텍스트 적용·내보내기 검증에서 유지한다", () => {
    const cover = createStudioComicCoverSession(source(), coverInput, "cover");
    const first = cover.scenes[0];
    if (!first) throw new Error("표지 컷 누락");
    const coverText = { title: "가".repeat(240), subtitle: coverInput.subtitle };
    const scene = { ...first, coverText };
    const restored = hydrateStudioAiComicDirectorSession(JSON.parse(JSON.stringify({ ...cover, title: coverText.title, scenes: [scene] })));
    expect(STUDIO_COMIC_CONTEXT_LIMITS.sessionTitle).toBe(160);
    expect(STUDIO_COMIC_CONTEXT_LIMITS.title).toBe(240);
    expect(hydrateStudioComicCoverText(coverText)).toEqual(coverText);
    expect(restored?.scenes[0]?.coverText).toEqual(coverText);
    expect(() => validateStudioComicCoverText(scene)).not.toThrow();
    expect(buildStudioComicCoverTextElements(scene, () => "cover-text")[0]?.text).toBe(coverText.title);
  });
});
