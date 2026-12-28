import { describe, expect, it, vi } from "vitest";

import type { StudioAiComicDirectorApiClient } from "../studio-ai-comic-director-api";
import type { StudioAiComicDirectorSessionDocument } from "../studio-ai-comic-director-session";

import { createStudioAgentAccountTransport } from "./studio-agent-account-transport";

function makeDirectorApi(
  createSessionImpl: StudioAiComicDirectorApiClient["createSession"],
): StudioAiComicDirectorApiClient {
  return {
    knownSessionRevision: () => undefined,
    createSession: createSessionImpl,
    getSession: vi.fn(),
    updateSession: vi.fn(),
    publishVisualBibleRevision: vi.fn(),
    createJob: vi.fn(),
    updateJob: vi.fn(),
    createArtifact: vi.fn(),
    createApproval: vi.fn(),
  };
}

describe("studio-agent-account-transport save_story (expectedRevision === 0)", () => {
  it("초기 세션을 createStudioAiComicDirectorSession 정식 생성기로 구성해 전달한다", async () => {
    let captured: StudioAiComicDirectorSessionDocument | undefined;
    const directorApi = makeDirectorApi(async (session) => {
      captured = session;
      return { ok: true, data: session };
    });
    const transport = createStudioAgentAccountTransport({
      directorApi,
      fetchImpl: vi.fn<typeof fetch>(),
    });

    const result = await transport.invoke({
      toolName: "studio.account.save_story",
      args: {
        sessionId: "sess-init-1",
        expectedRevision: 0,
        title: "첫 화 콘티",
        storyText: "주인공이 옥상 문을 연다.",
        language: "ko",
        artStyleId: "webtoon-clean",
      },
      operationId: "agent-op-0123456789abcdef",
      dryRun: false,
      signal: new AbortController().signal,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.savedRevision).toBe(1);
    expect(captured).toBeDefined();
    expect(captured?.version).toBe(1);
    expect(captured?.id).toBe("sess-init-1");
    expect(captured?.title).toBe("첫 화 콘티");
    expect(captured?.storyText).toBe("주인공이 옥상 문을 연다.");
    expect(captured?.entrySource).toBe("short-story");
    expect(captured?.stage).toBe("brief");
    expect(captured?.status).toBe("draft");
    expect(captured?.revision).toBe(1);
    expect(captured?.creationSettings).toEqual({
      version: 1,
      artStyleId: "webtoon-clean",
      dialogueLanguage: "ko",
    });
    expect(captured?.automation.version).toBe(1);
    expect(captured?.visualBible.version).toBe(1);
    expect(captured?.jobs).toEqual([]);
    expect(captured?.approval).toBeNull();
  });

  it("유효하지 않은 화풍 또는 대사 언어는 createSession 호출 없이 거부한다", async () => {
    const createSession = vi.fn<StudioAiComicDirectorApiClient["createSession"]>();
    const transport = createStudioAgentAccountTransport({
      directorApi: makeDirectorApi(createSession),
      fetchImpl: vi.fn<typeof fetch>(),
    });

    const badStyle = await transport.invoke({
      toolName: "studio.account.save_story",
      args: {
        sessionId: "sess-init-bad-style",
        expectedRevision: 0,
        title: "오류 테스트",
        storyText: "본문",
        language: "ko",
        artStyleId: "non-existent-style",
      },
      operationId: "agent-op-0123456789abcdef",
      dryRun: false,
      signal: new AbortController().signal,
    });
    expect(badStyle.ok).toBe(false);
    if (!badStyle.ok) expect(badStyle.code).toBe("invalid_creation_settings");

    const badLang = await transport.invoke({
      toolName: "studio.account.save_story",
      args: {
        sessionId: "sess-init-bad-lang",
        expectedRevision: 0,
        title: "오류 테스트",
        storyText: "본문",
        language: "xx-invalid",
        artStyleId: "webtoon-clean",
      },
      operationId: "agent-op-0123456789abcdef",
      dryRun: false,
      signal: new AbortController().signal,
    });
    expect(badLang.ok).toBe(false);
    if (!badLang.ok) expect(badLang.code).toBe("invalid_creation_settings");
    expect(createSession).not.toHaveBeenCalled();
  });
});
