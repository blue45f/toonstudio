import { STORY_TOOL_LANGUAGES } from "@toonstudio/contracts/studio-story-tool-input";
import { describe, expect, it, vi } from "vitest";

import { createStudioAiComicDirectorSession, hydrateStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import {
  DEFAULT_STUDIO_COMIC_CREATION_SETTINGS,
  hydrateStudioComicCreationSettings,
  studioComicSettingsEqual,
  type StudioComicCreationSettings,
} from "./studio-comic-creation-settings";
import { createStudioComicCoverSession, createStudioNextEpisodeSession } from "./studio-comic-derived-session";
import { planStudioComicDraft } from "./studio-comic-draft-planning";

import type { completeAutomaticFreeText } from "../workspace/server-ai-client";

describe("만화 생성 대사 언어 설정", () => {
  it("기본 한국어와 공유 17개 언어를 그대로 유지하고 원문 언어 모드를 추가한다", () => {
    expect(DEFAULT_STUDIO_COMIC_CREATION_SETTINGS.dialogueLanguage).toBe("ko");
    expect(STORY_TOOL_LANGUAGES).toHaveLength(17);
    for (const language of [...STORY_TOOL_LANGUAGES.map(entry => entry.id), "auto"]) {
      const stored = { ...DEFAULT_STUDIO_COMIC_CREATION_SETTINGS, dialogueLanguage: language };
      expect(hydrateStudioComicCreationSettings(JSON.parse(JSON.stringify(stored)))).toEqual(stored);
    }
    expect(studioComicSettingsEqual(DEFAULT_STUDIO_COMIC_CREATION_SETTINGS, {
      ...DEFAULT_STUDIO_COMIC_CREATION_SETTINGS, dialogueLanguage: "auto",
    })).toBe(false);
  });

  it.each(["unknown", "AUTO", "", null, 42])("저장된 알 수 없는 언어를 기본값으로 바꾸지 않고 거절한다 (%s)", (dialogueLanguage) => {
    const creationSettings = { ...DEFAULT_STUDIO_COMIC_CREATION_SETTINGS, dialogueLanguage };
    expect(hydrateStudioComicCreationSettings(creationSettings)).toBeUndefined();
    const session = createStudioAiComicDirectorSession({ id: "invalid-settings", storyText: "원문" });
    expect(hydrateStudioAiComicDirectorSession({ ...session, creationSettings })).toBeNull();
  });

  it("원문 언어도 버전과 화풍 검증을 지킨다", () => {
    expect(hydrateStudioComicCreationSettings({ ...DEFAULT_STUDIO_COMIC_CREATION_SETTINGS, version: 2, dialogueLanguage: "auto" })).toBeUndefined();
    expect(hydrateStudioComicCreationSettings({ ...DEFAULT_STUDIO_COMIC_CREATION_SETTINGS, artStyleId: "unknown", dialogueLanguage: "auto" })).toBeUndefined();
  });

  it("직렬화와 다음 회차·표지 파생 뒤에도 원문 언어 선택과 원고를 보존한다", () => {
    const creationSettings: StudioComicCreationSettings = { ...DEFAULT_STUDIO_COMIC_CREATION_SETTINGS, dialogueLanguage: "auto" };
    const source = createStudioAiComicDirectorSession({ id: "source-language", storyText: "ユナ: このまま行こう。", creationSettings });
    const restored = hydrateStudioAiComicDirectorSession(JSON.parse(JSON.stringify(source)));
    expect(restored?.creationSettings).toEqual(creationSettings);
    expect(restored?.storyText).toBe(source.storyText);
    const next = createStudioNextEpisodeSession(source, {
      title: "다음 회차", recap: "문을 열었다", endingState: "도착했다", opening: "발소리", storyText: "ユナ: また会えたね。",
    }, "source-language-next");
    const cover = createStudioComicCoverSession(source, {
      title: "표지", subtitle: "", brief: "열린 문", bibleEntryIds: [],
    }, "source-language-cover");
    for (const derived of [next, cover]) {
      expect(hydrateStudioAiComicDirectorSession(JSON.parse(JSON.stringify(derived)))?.creationSettings).toEqual(creationSettings);
    }
    expect(source.storyText).toBe("ユナ: このまま行こう。");
  });

  it("원문 언어를 실제 생성 요청에 전달하며 번호를 붙인 원고는 AI 없이 그대로 가져온다", async () => {
    const creationSettings: StudioComicCreationSettings = { ...DEFAULT_STUDIO_COMIC_CREATION_SETTINGS, dialogueLanguage: "auto" };
    const complete = vi.fn<typeof completeAutomaticFreeText>().mockResolvedValue({ ok: true, data: {
      provider: "gemini", model: "fixture-model", content: JSON.stringify({ scenes: [{ imagePrompt: "비 오는 역", dialogue: "ユナ: また会えたね。" }] }),
    } });
    const source = createStudioAiComicDirectorSession({ id: "auto-request", storyText: "ユナが雨の駅で再会する。", creationSettings });
    const generated = await planStudioComicDraft(source, new AbortController().signal, complete);
    expect(generated.kind).toBe("ai");
    expect(complete.mock.calls[0]?.[0]).toContain("원문 언어와 말투를 유지");
    expect(complete.mock.calls[0]?.[1]).toContain(source.storyText);
    complete.mockClear();
    const panelText = "**1コマ**\n台詞: ユナ: また会えたね。\n  Mina: Don't give up!";
    const manuscript = { ...source, storyText: `1ページ\n${panelText}` };
    const imported = await planStudioComicDraft(manuscript, new AbortController().signal, complete);
    expect(complete).not.toHaveBeenCalled();
    expect(imported).toMatchObject({ kind: "authored-script", creationSettings, provenance: null });
    expect(imported.scenes[0]).toMatchObject({
      dialogue: "ユナ: また会えたね。\n  Mina: Don't give up!",
      sourceScript: { page: 1, panel: 1, text: panelText },
    });
    expect(manuscript.storyText).toBe(`1ページ\n${panelText}`);
  });
});
