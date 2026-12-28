import { describe, expect, it, vi } from "vitest";

import type { PageState } from "../../project/page-state";
import type { StudioAiComicDirectorApiClient } from "../studio-ai-comic-director-api";
import type { StudioAiComicDirectorSessionDocument } from "../studio-ai-comic-director-session";

import { createStudioAgentAccountTransport } from "./studio-agent-account-transport";
import { extractStoryboardPreview, extractStoryboardResult } from "./studio-agent-storyboard-step";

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

describe("studio-agent-account-transport generate_text & assemble_storyboard_cuts", () => {
  it("generate_text 성공 시 실제 생성 본문을 민감정보 가림·길이 상한과 함께 output.content에 보존한다", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          content: "서준: 010-1234-5678로 연락해.\n유나: 지금 옥상으로 갈게요.",
          billing: { version: 1, maxCredits: 0, reservedCredits: 0, chargedCredits: 0, status: "not_charged" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const transport = createStudioAgentAccountTransport({ fetchImpl: fetchMock });

    const result = await transport.invoke({
      toolName: "studio.account.generate_text",
      args: {
        presetId: "webtoon-dialogue",
        language: "ko",
        values: { scene: "옥상에서 급하게 연락한다." },
        maxCredits: 0,
      },
      operationId: "agent-op-0123456789abcdef",
      dryRun: false,
      signal: new AbortController().signal,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const output = result.output as { content: string; charCount: number; redactedCount: number; truncated: boolean };
    expect(output.content).toContain("지금 옥상으로 갈게요.");
    expect(output.content).not.toContain("010-1234-5678");
    expect(output.redactedCount).toBeGreaterThan(0);
    expect(output.charCount).toBe(output.content.length);
    expect(output.truncated).toBe(false);
  });

  it("generate_text 응답이 12,000자를 넘으면 안전하게 잘라내고 truncated를 표시한다", async () => {
    const huge = "가".repeat(13_500);
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ content: huge }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const transport = createStudioAgentAccountTransport({ fetchImpl: fetchMock });
    const result = await transport.invoke({
      toolName: "studio.account.generate_text",
      args: { presetId: "webtoon-dialogue", language: "ko", values: { scene: "긴 대본" }, maxCredits: 0 },
      operationId: "agent-op-0123456789abcdef",
      dryRun: false,
      signal: new AbortController().signal,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const output = result.output as { content: string; charCount: number; truncated: boolean };
    expect(output.content.length).toBe(12_000);
    expect(output.charCount).toBe(12_000);
    expect(output.truncated).toBe(true);
  });

  it("assemble_storyboard_cuts는 네트워크 호출 없이 dryRun 미리보기와 승인 후 조립 결과를 반환한다", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const basePage: PageState = {
      id: "page-local-1",
      bg: "#ffffff",
      bgGrad: null,
      canvasW: 720,
      canvasH: 1080,
      elements: [],
    };
    const transport = createStudioAgentAccountTransport({
      fetchImpl: fetchMock,
      activePage: basePage,
      storyboardContext: {
        listLocations: async () => [],
        listPosePresets: async () => [],
        listSerialMetadata: async () => [],
        loadWorldviewCharacters: () => [{ name: "서준", dominantRegister: "반말" }],
      },
    });

    const dryRes = await transport.invoke({
      toolName: "studio.local.assemble_storyboard_cuts",
      args: {
        operationId: "agent-op-0123456789abcdef",
        scriptText: "1컷\n서준: 출발하자.\n\n2컷\n유나: 네, 알겠어요.",
        mode: "append",
      },
      operationId: "agent-op-0123456789abcdef",
      dryRun: true,
      signal: new AbortController().signal,
    });
    expect(dryRes.ok).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    if (!dryRes.ok) return;
    expect(dryRes.diffLines?.length).toBeGreaterThan(0);
    const preview = extractStoryboardPreview(dryRes.output);
    expect(preview?.addedFrameCount).toBe(2);

    const execRes = await transport.invoke({
      toolName: "studio.local.assemble_storyboard_cuts",
      args: {
        operationId: "agent-op-0123456789abcdef",
        scriptText: "1컷\n서준: 출발하자.\n\n2컷\n유나: 네, 알겠어요.",
        mode: "append",
      },
      operationId: "agent-op-0123456789abcdef",
      dryRun: false,
      signal: new AbortController().signal,
    });
    expect(execRes.ok).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    if (!execRes.ok) return;
    const assembled = extractStoryboardResult(execRes.output);
    expect(assembled?.addedFrameCount).toBe(2);
    expect(assembled?.previousPageSnapshot).toEqual(basePage);
  });
});
